package com.taskmanager.service;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.taskmanager.client.gemini.GeminiApiClient;
import com.taskmanager.dto.TeamAiDto;
import com.taskmanager.entity.CongViec;
import com.taskmanager.entity.KhongGianLamViec;
import com.taskmanager.entity.NguoiDung;
import com.taskmanager.entity.ThanhVienNhom;
import com.taskmanager.exception.ResourceNotFoundException;
import com.taskmanager.repository.TaskRepository;
import com.taskmanager.repository.TeamMemberRepository;
import com.taskmanager.repository.UserPreferenceRepository;
import com.taskmanager.repository.UserRepository;
import com.taskmanager.repository.WorkspaceRepository;
import com.taskmanager.util.RequestLanguageResolver;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.stream.Collectors;

/**
 * Thuật toán AI chuyên biệt cho Không gian Đội nhóm (Team AI Engine).
 * - Độc lập 100% với công việc, lịch trình, ghi chú và cài đặt cá nhân.
 * - Chỉ đọc dữ liệu trong đúng Team Workspace mà người dùng là thành viên.
 * - Hỗ trợ: phân tích & chia việc thông minh (kèm gợi ý phân công cân bằng tải),
 *   đánh giá tiến độ/rủi ro/bottleneck nhóm, và tư vấn điều phối Sprint.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class TeamAiService {

    private static final ZoneId VN_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final Set<String> VALID_TYPES = Set.of("TASK", "STORY", "BUG", "MEETING");
    private static final Set<String> VALID_PRIORITIES = Set.of("LOW", "MEDIUM", "HIGH", "URGENT");

    private final WorkspaceRepository workspaceRepository;
    private final TeamMemberRepository teamMemberRepository;
    private final TaskRepository taskRepository;
    private final UserRepository userRepository;
    private final UserPreferenceRepository userPreferenceRepository;
    private final GeminiApiClient geminiApiClient;
    private final ObjectMapper objectMapper;

    @Transactional(readOnly = true)
    public TeamAiDto.AssistResponse quickInsights(Long userId, Long workspaceId) {
        boolean isEnglish = RequestLanguageResolver.resolveIsEnglish(
                null, userPreferenceRepository.findByUserId(userId).orElse(null));
        TeamContext ctx = loadTeamContext(userId, workspaceId, isEnglish);
        return buildWorkloadAnalysisFallback(ctx, "team-rule-engine", isEnglish);
    }

    @Transactional(readOnly = true)
    public TeamAiDto.AssistResponse assist(Long userId, Long workspaceId, TeamAiDto.AssistRequest req) {
        boolean isEnglish = RequestLanguageResolver.resolveIsEnglish(
                req != null ? req.language() : null,
                userPreferenceRepository.findByUserId(userId).orElse(null));
        TeamContext ctx = loadTeamContext(userId, workspaceId, isEnglish);
        String prompt = (req != null && req.prompt() != null) ? req.prompt().trim() : "";
        if (prompt.isEmpty()) {
            return buildWorkloadAnalysisFallback(ctx, "team-rule-engine", isEnglish);
        }

        String systemPrompt = buildSystemPrompt(isEnglish);
        boolean autoAssign = !Boolean.FALSE.equals(req != null ? req.autoAssign() : Boolean.TRUE);
        String userPrompt = buildUserPrompt(ctx, prompt, autoAssign, isEnglish);

        try {
            Optional<GeminiApiClient.GeneratedContent> generated = geminiApiClient.generateJson(
                    GeminiApiClient.AiTask.PARSE, systemPrompt, userPrompt);
            if (generated.isPresent() && generated.get().text() != null && !generated.get().text().isBlank()) {
                TeamAiDto.AssistResponse parsed = parseGeminiResponse(generated.get().text(), generated.get().model(), ctx, autoAssign, isEnglish);
                if (parsed != null) {
                    return parsed;
                }
            }
        } catch (Exception ex) {
            log.warn("TeamAiService Gemini call failed for workspace {}: {}", workspaceId, ex.getMessage());
        }

        // Fallback thuật toán nội bộ (deterministic) khi Gemini bận / hết quota
        return buildDeterministicFallback(ctx, prompt, autoAssign, isEnglish);
    }

    private TeamContext loadTeamContext(Long userId, Long workspaceId, boolean isEnglish) {
        KhongGianLamViec ws = workspaceRepository.findById(workspaceId)
                .filter(w -> "TEAM".equalsIgnoreCase(w.getWorkspaceType()))
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy không gian đội nhóm #" + workspaceId));

        if (Boolean.FALSE.equals(ws.getAiAllowed())) {
            throw new IllegalStateException("Trưởng nhóm đã tắt quyền truy cập Trợ lý AI cho không gian làm việc nhóm này.");
        }

        boolean isMember = Objects.equals(ws.getUserId(), userId)
                || teamMemberRepository.existsByWorkspaceIdAndUserId(workspaceId, userId);
        if (!isMember) {
            throw new IllegalArgumentException("Bạn không có quyền truy cập trợ lý AI của không gian nhóm này.");
        }

        List<ThanhVienNhom> memberRows = teamMemberRepository.findByWorkspaceIdOrderByIdAsc(workspaceId);
        Set<Long> memberIds = new LinkedHashSet<>();
        Map<Long, String> roleByUser = new LinkedHashMap<>();
        if (ws.getUserId() != null) {
            memberIds.add(ws.getUserId());
            roleByUser.put(ws.getUserId(), "OWNER");
        }
        for (ThanhVienNhom m : memberRows) {
            if (m.getUserId() != null) {
                memberIds.add(m.getUserId());
                roleByUser.put(m.getUserId(), m.getRole() != null ? m.getRole().toUpperCase(Locale.ROOT) : "MEMBER");
            }
        }

        Map<Long, NguoiDung> users = userRepository.findAllById(memberIds).stream()
                .collect(Collectors.toMap(NguoiDung::getId, u -> u));

        List<CongViec> allIssues = taskRepository.findByWorkspaceIdOrderByIdDesc(workspaceId);
        OffsetDateTime now = OffsetDateTime.now(VN_ZONE);

        // Tính tải công việc thực tế từng thành viên
        Map<Long, Integer> activeCountByUser = new HashMap<>();
        Map<Long, Integer> doneCountByUser = new HashMap<>();
        Map<Long, Integer> activeSpByUser = new HashMap<>();

        int overdueCount = 0;
        int unassignedHighCount = 0;
        int inReviewCount = 0;
        int totalDone = 0;

        for (CongViec t : allIssues) {
            boolean done = isDone(t);
            if (done) totalDone++;
            if ("IN_REVIEW".equalsIgnoreCase(t.getBoardStatus())) inReviewCount++;

            if (!done && t.getDueDate() != null && t.getDueDate().isBefore(now)) {
                overdueCount++;
            }
            if (!done && t.getAssigneeId() == null
                    && ("HIGH".equalsIgnoreCase(t.getPriority()) || "URGENT".equalsIgnoreCase(t.getPriority()))) {
                unassignedHighCount++;
            }

            if (t.getAssigneeId() != null) {
                if (done) {
                    doneCountByUser.merge(t.getAssigneeId(), 1, Integer::sum);
                } else {
                    activeCountByUser.merge(t.getAssigneeId(), 1, Integer::sum);
                    activeSpByUser.merge(t.getAssigneeId(), t.getStoryPoints() != null ? t.getStoryPoints() : 2, Integer::sum);
                }
            }
        }

        List<TeamAiDto.MemberWorkload> workloads = new ArrayList<>();
        for (Long uid : memberIds) {
            NguoiDung u = users.get(uid);
            String name = u != null && u.getFullName() != null && !u.getFullName().isBlank()
                    ? u.getFullName()
                    : (u != null && u.getEmail() != null ? u.getEmail() : "Thành viên #" + uid);
            int active = activeCountByUser.getOrDefault(uid, 0);
            int done = doneCountByUser.getOrDefault(uid, 0);
            int sp = activeSpByUser.getOrDefault(uid, 0);
            String loadStatus = (active >= 5 || sp >= 15) ? "OVERLOADED"
                    : (active >= 2 || sp >= 6) ? "BALANCED" : "LIGHT";
            workloads.add(new TeamAiDto.MemberWorkload(
                    uid, name, roleByUser.getOrDefault(uid, "MEMBER"), active, done, sp, loadStatus));
        }

        List<String> riskAlerts = new ArrayList<>();
        if (overdueCount > 0) {
            riskAlerts.add(isEnglish
                    ? overdueCount + " overdue team " + (overdueCount == 1 ? "task needs" : "tasks need") + " immediate attention."
                    : "Có " + overdueCount + " công việc nhóm đã quá hạn cần xử lý ngay.");
        }
        if (unassignedHighCount > 0) {
            riskAlerts.add(isEnglish
                    ? unassignedHighCount + " High/Urgent " + (unassignedHighCount == 1 ? "task has" : "tasks have") + " no assignee yet."
                    : "Có " + unassignedHighCount + " công việc ưu tiên Cao/Khẩn cấp chưa có người phụ trách.");
        }
        if (inReviewCount >= 3) {
            riskAlerts.add(isEnglish
                    ? inReviewCount + " tasks are waiting In Review and may cause a bottleneck."
                    : "Có " + inReviewCount + " công việc đang chờ duyệt (In Review) có nguy cơ nghẽn cổ chai.");
        }
        for (TeamAiDto.MemberWorkload w : workloads) {
            if ("OVERLOADED".equals(w.loadStatus())) {
                riskAlerts.add(isEnglish
                        ? w.fullName() + " is overloaded (" + w.activeTasks() + " open tasks, " + w.activeStoryPoints() + " SP)."
                        : w.fullName() + " đang quá tải (" + w.activeTasks() + " việc mở, " + w.activeStoryPoints() + " SP).");
            }
        }

        return new TeamContext(ws, workloads, allIssues, riskAlerts, totalDone, now);
    }

    private String buildSystemPrompt(boolean isEnglish) {
        if (isEnglish) {
            return """
                    You are SmartTask Team AI — an expert Agile/Scrum project management & team coordination assistant.
                    MANDATORY RULES:
                    1. Operate strictly within the provided TEAM WORKSPACE. Never mention or suggest personal schedules.
                    2. Return ONLY valid JSON (no markdown, no explanation outside JSON) matching this schema:
                    {
                      "intent": "CREATE_ISSUES" | "WORKLOAD_ANALYSIS" | "DELEGATION_PLAN" | "TEAM_ADVICE",
                      "aiMessage": "Concise summary in natural English (max 3 sentences).",
                      "proposedIssues": [
                        {
                          "title": "Clear task title in English",
                          "description": "Concise description in English",
                          "issueType": "TASK" | "STORY" | "BUG" | "MEETING",
                          "priority": "LOW" | "MEDIUM" | "HIGH" | "URGENT",
                          "storyPoints": 1..13,
                          "suggestedAssigneeId": number or null,
                          "suggestedAssigneeName": "Exact member full name from the list or null",
                          "assigneeReason": "Short assignment rationale in English",
                          "dueDate": "YYYY-MM-DD or null",
                          "subtasks": ["Step 1", "Step 2"]
                        }
                      ],
                      "riskAlerts": ["Risk alert in English if any"]
                    }
                    3. Even if the user prompt or existing task titles contain Vietnamese, write all generated `aiMessage`, `title`, `description`, `assigneeReason`, `subtasks`, and `riskAlerts` in clear, natural English.
                    4. If the user asks to create/split/assign tasks -> intent = "CREATE_ISSUES" and populate proposedIssues. Pick the member with fewest activeTasks/activeStoryPoints when autoAssign=true and no member is explicitly named.
                    5. If the user asks about progress, workload, bottlenecks, or team health -> intent = "WORKLOAD_ANALYSIS", proposedIssues = [], analyze the metrics directly.
                    """;
        }
        return """
                Bạn là SmartTask Team AI — Trợ lý quản lý dự án & điều phối đội nhóm chuyên nghiệp (Agile/Scrum PM).
                NGUYÊN TẮC BẮT BUỘC:
                1. Chỉ hoạt động trong phạm vi KHÔNG GIAN ĐỘI NHÓM được cung cấp. Tuyệt đối KHÔNG nhắc hay gợi ý lịch trình cá nhân.
                2. Trả về DUY NHẤT một JSON hợp lệ (không markdown, không giải thích ngoài JSON) theo schema:
                {
                  "intent": "CREATE_ISSUES" | "WORKLOAD_ANALYSIS" | "DELEGATION_PLAN" | "TEAM_ADVICE",
                  "aiMessage": "Tóm tắt ngắn gọn, súc tích bằng tiếng Việt (tối đa 3 câu).",
                  "proposedIssues": [
                    {
                      "title": "Tên công việc rõ ràng",
                      "description": "Mô tả chi tiết ngắn gọn",
                      "issueType": "TASK" | "STORY" | "BUG" | "MEETING",
                      "priority": "LOW" | "MEDIUM" | "HIGH" | "URGENT",
                      "storyPoints": 1..13,
                      "suggestedAssigneeId": number hoặc null,
                      "suggestedAssigneeName": "Họ tên thành viên khớp danh sách hoặc null",
                      "assigneeReason": "Lý do phân công (VD: đang rảnh nhất / được chỉ định trong lệnh)",
                      "dueDate": "YYYY-MM-DD hoặc null",
                      "subtasks": ["Bước 1", "Bước 2"]
                    }
                  ],
                  "riskAlerts": ["Cảnh báo rủi ro nếu có"]
                }
                3. Nếu người dùng yêu cầu tạo/chia việc/bóc tách công việc nhóm -> intent = "CREATE_ISSUES" và điền proposedIssues.
                   Khi chọn suggestedAssigneeId: ưu tiên người được nêu tên trong yêu cầu; nếu không nêu tên và autoAssign=true, chọn thành viên có activeTasks/activeStoryPoints thấp nhất để cân bằng tải!
                4. Nếu người dùng hỏi về tiến độ, hiệu suất, ai đang quá tải, rủi ro, báo cáo nhóm -> intent = "WORKLOAD_ANALYSIS", proposedIssues = [], phân tích sâu từ số liệu thực tế.
                """;
    }

    private String buildUserPrompt(TeamContext ctx, String prompt, boolean autoAssign, boolean isEnglish) {
        StringBuilder sb = new StringBuilder();
        sb.append(isEnglish ? "Today (GMT+7): " : "Ngày hiện tại (GMT+7): ").append(ctx.now.format(DateTimeFormatter.ISO_LOCAL_DATE)).append("\n");
        sb.append(isEnglish ? "Team workspace: " : "Không gian nhóm: ").append(ctx.workspace.getName())
                .append(" (").append(ctx.workspace.getProjectKey()).append(")\n");
        sb.append("autoAssign=").append(autoAssign).append("\n\n");

        sb.append(isEnglish ? "MEMBERS & CURRENT WORKLOAD:\n" : "DANH SÁCH THÀNH VIÊN & TẢI HIỆN TẠI:\n");
        for (TeamAiDto.MemberWorkload w : ctx.workloads) {
            sb.append("- id=").append(w.userId())
                    .append(" | name=").append(w.fullName())
                    .append(" | role=").append(w.role())
                    .append(" | activeTasks=").append(w.activeTasks())
                    .append(" | doneTasks=").append(w.doneTasks())
                    .append(" | activeSP=").append(w.activeStoryPoints())
                    .append(" | load=").append(w.loadStatus()).append("\n");
        }

        sb.append(isEnglish ? "\nOPEN TEAM TASKS (up to 25 latest):\n" : "\nCÔNG VIỆC ĐANG MỞ TRONG NHÓM (tối đa 25 mục gần nhất):\n");
        int shown = 0;
        for (CongViec t : ctx.issues) {
            if (isDone(t)) continue;
            if (++shown > 25) break;
            sb.append("- [").append(t.getIssueKey()).append("] ")
                    .append(t.getTitle())
                    .append(" | status=").append(t.getBoardStatus())
                    .append(" | priority=").append(t.getPriority())
                    .append(" | assigneeId=").append(t.getAssigneeId())
                    .append(" | sp=").append(t.getStoryPoints())
                    .append(" | due=").append(t.getDueDate() != null ? t.getDueDate().toLocalDate() : "none")
                    .append("\n");
        }

        sb.append(isEnglish ? "\nUSER REQUEST:\n" : "\nYÊU CẦU CỦA NGƯỜI DÙNG:\n").append(prompt);
        return sb.toString();
    }

    private TeamAiDto.AssistResponse parseGeminiResponse(String rawJson, String model, TeamContext ctx, boolean autoAssign, boolean isEnglish) {
        try {
            String cleaned = extractJsonObject(rawJson);
            JsonNode root = objectMapper.readTree(cleaned);
            String intent = root.path("intent").asString("TEAM_ADVICE");
            String aiMessage = root.path("aiMessage").asString("").trim();
            if (aiMessage.isEmpty()) {
                aiMessage = isEnglish
                        ? "Analyzed the request for team workspace " + ctx.workspace.getName() + "."
                        : "Đã phân tích yêu cầu trong không gian nhóm " + ctx.workspace.getName() + ".";
            }

            Map<Long, TeamAiDto.MemberWorkload> memberMap = ctx.workloads.stream()
                    .collect(Collectors.toMap(TeamAiDto.MemberWorkload::userId, w -> w));
            // Theo dõi tải giả lập khi AI đề xuất nhiều việc cùng lúc để không dồn tất cả vào 1 người
            Map<Long, Integer> simulatedActive = new HashMap<>();
            Map<Long, Integer> simulatedSp = new HashMap<>();
            for (TeamAiDto.MemberWorkload w : ctx.workloads) {
                simulatedActive.put(w.userId(), w.activeTasks());
                simulatedSp.put(w.userId(), w.activeStoryPoints());
            }

            List<TeamAiDto.ProposedIssue> proposed = new ArrayList<>();
            JsonNode issuesNode = root.path("proposedIssues");
            if (issuesNode.isArray()) {
                for (JsonNode n : issuesNode) {
                    String title = n.path("title").asString("").trim();
                    if (title.isEmpty()) continue;
                    String desc = n.path("description").asString("").trim();
                    String type = normalizeEnum(n.path("issueType").asString("TASK"), VALID_TYPES, "TASK");
                    String priority = normalizeEnum(n.path("priority").asString("MEDIUM"), VALID_PRIORITIES, "MEDIUM");
                    Integer sp = n.has("storyPoints") && n.get("storyPoints").isInt()
                            ? Math.max(1, Math.min(21, n.get("storyPoints").asInt())) : 3;

                    Long assigneeId = null;
                    String assigneeName = null;
                    JsonNode idNode = n.get("suggestedAssigneeId");
                    if (idNode != null && !idNode.isNull()) {
                        Long candidateId = null;
                        if (idNode.canConvertToLong()) {
                            candidateId = idNode.asLong();
                        } else if (idNode.isString()) {
                            try {
                                candidateId = Long.parseLong(idNode.asString("").trim());
                            } catch (NumberFormatException ignored) {
                            }
                        }
                        if (candidateId != null && memberMap.containsKey(candidateId)) {
                            assigneeId = candidateId;
                            assigneeName = memberMap.get(candidateId).fullName();
                        }
                    }

                    // Fallback khớp theo tên nếu Gemini trả suggestedAssigneeName mà chưa điền đúng ID
                    if (assigneeId == null) {
                        String rawName = n.path("suggestedAssigneeName").asString("").trim();
                        if (!rawName.isEmpty()) {
                            String normTarget = normalizeSearchText(rawName);
                            TeamAiDto.MemberWorkload matched = ctx.workloads.stream()
                                    .filter(w -> {
                                        String normMember = normalizeSearchText(w.fullName());
                                        return normMember.equals(normTarget) || normMember.contains(normTarget) || normTarget.contains(normMember);
                                    })
                                    .findFirst()
                                    .orElse(null);
                            if (matched != null) {
                                assigneeId = matched.userId();
                                assigneeName = matched.fullName();
                            }
                        }
                    }

                    String reason = n.path("assigneeReason").asString("").trim();
                    // Nếu bật autoAssign và chưa có người phụ trách -> tự phân bổ cho người nhẹ tải nhất
                    if (assigneeId == null && autoAssign && !ctx.workloads.isEmpty()) {
                        TeamAiDto.MemberWorkload lightest = ctx.workloads.stream()
                                .min(Comparator.comparingInt((TeamAiDto.MemberWorkload w) -> simulatedActive.getOrDefault(w.userId(), 0))
                                        .thenComparingInt(w -> simulatedSp.getOrDefault(w.userId(), 0)))
                                .orElse(null);
                        if (lightest != null) {
                            assigneeId = lightest.userId();
                            assigneeName = lightest.fullName();
                            if (reason.isEmpty()) {
                                reason = "Đang có khối lượng nhẹ nhất (" + simulatedActive.getOrDefault(lightest.userId(), 0) + " việc mở)";
                            }
                        }
                    }

                    if (assigneeId != null) {
                        simulatedActive.merge(assigneeId, 1, Integer::sum);
                        simulatedSp.merge(assigneeId, sp, Integer::sum);
                    }

                    String dueDate = n.has("dueDate") && !n.get("dueDate").isNull()
                            ? n.get("dueDate").asString("").trim() : null;
                    if (dueDate != null) {
                        if (dueDate.length() >= 10 && dueDate.substring(0, 10).matches("\\d{4}-\\d{2}-\\d{2}")) {
                            dueDate = dueDate.substring(0, 10);
                        } else {
                            dueDate = null;
                        }
                    }

                    List<String> subtasks = new ArrayList<>();
                    JsonNode subNode = n.path("subtasks");
                    if (subNode.isArray()) {
                        for (JsonNode s : subNode) {
                            String st = s.asString("").trim();
                            if (!st.isEmpty()) subtasks.add(st);
                        }
                    }

                    proposed.add(new TeamAiDto.ProposedIssue(
                            title,
                            desc.isEmpty() ? null : desc,
                            type,
                            priority,
                            sp,
                            assigneeId,
                            assigneeName,
                            reason.isEmpty() ? null : reason,
                            dueDate,
                            subtasks
                    ));
                }
            }

            List<String> mergedRisks = new ArrayList<>(ctx.riskAlerts);
            JsonNode risksNode = root.path("riskAlerts");
            if (risksNode.isArray()) {
                for (JsonNode r : risksNode) {
                    String text = r.asString("").trim();
                    if (!text.isEmpty() && !mergedRisks.contains(text)) {
                        mergedRisks.add(text);
                    }
                }
            }

            return new TeamAiDto.AssistResponse(intent, aiMessage, proposed, ctx.workloads, mergedRisks, model);
        } catch (Exception ex) {
            log.warn("Failed to parse TeamAiService JSON: {}", ex.getMessage());
            return null;
        }
    }

    private String extractJsonObject(String raw) {
        String cleaned = raw == null ? "" : raw.trim();
        if (cleaned.startsWith("```")) {
            cleaned = cleaned.replaceFirst("^```(?:json)?\\s*", "").replaceFirst("\\s*```$", "").trim();
        }
        int firstBrace = cleaned.indexOf('{');
        int lastBrace = cleaned.lastIndexOf('}');
        if (firstBrace >= 0 && lastBrace > firstBrace) {
            return cleaned.substring(firstBrace, lastBrace + 1).trim();
        }
        return cleaned;
    }

    private String normalizeSearchText(String text) {
        if (text == null) return "";
        String decomposed = java.text.Normalizer.normalize(text, java.text.Normalizer.Form.NFD);
        return decomposed.replaceAll("\\p{InCombiningDiacriticalMarks}+", "")
                .replace('đ', 'd').replace('Đ', 'D')
                .toLowerCase(Locale.ROOT)
                .trim();
    }

    private TeamAiDto.AssistResponse buildDeterministicFallback(TeamContext ctx, String prompt, boolean autoAssign, boolean isEnglish) {
        String lower = prompt.toLowerCase(Locale.ROOT).trim();
        String normLower = normalizeSearchText(prompt);
        boolean isGreetingOrHelp = normLower.matches("^(xin chao|chao|hello|hi|hey|alo|test|ban la ai|ban lam duoc gi|huong dan|giup toi|tro giup)[!.?\\s]*$")
                || normLower.length() <= 3;
        if (isGreetingOrHelp) {
            return new TeamAiDto.AssistResponse(
                    "TEAM_ADVICE",
                    isEnglish
                            ? "Hi! I'm SmartTask Team AI for " + ctx.workspace.getName()
                                    + ". You can ask me to create or break down team tasks, suggest balanced assignments, or review team progress and bottlenecks."
                            : "Chào bạn! Mình là Trợ lý AI của nhóm " + ctx.workspace.getName()
                                    + ". Bạn có thể yêu cầu tạo/phân rã công việc nhóm, gợi ý phân công cân bằng tải hoặc hỏi tiến độ và rủi ro hiện tại của nhóm.",
                    List.of(),
                    ctx.workloads,
                    ctx.riskAlerts,
                    "team-rule-engine"
            );
        }

        boolean isAnalysisQuery = lower.contains("tiến độ") || lower.contains("hiệu suất")
                || lower.contains("quá tải") || lower.contains("rủi ro")
                || lower.contains("phân tích") || lower.contains("báo cáo")
                || lower.contains("progress") || lower.contains("overload")
                || lower.contains("risk") || lower.contains("workload") || lower.contains("bottleneck");

        if (isAnalysisQuery) {
            return buildWorkloadAnalysisFallback(ctx, "team-rule-engine", isEnglish);
        }

        // Bóc tách tạo công việc nhóm + tự phân công theo thành viên nhẹ tải nhất
        String type = lower.contains("bug") || lower.contains("lỗi") || lower.contains("fix") ? "BUG"
                : lower.contains("họp") || lower.contains("meeting") || lower.contains("review") ? "MEETING"
                : lower.contains("tính năng") || lower.contains("story") ? "STORY" : "TASK";
        String priority = lower.contains("khẩn") || lower.contains("gấp") || lower.contains("urgent") ? "URGENT"
                : lower.contains("cao") || lower.contains("quan trọng") || lower.contains("high") ? "HIGH"
                : lower.contains("thấp") || lower.contains("low") ? "LOW" : "MEDIUM";

        TeamAiDto.MemberWorkload explicitAssignee = ctx.workloads.stream()
                .filter(w -> normLower.contains(normalizeSearchText(w.fullName())))
                .findFirst()
                .orElse(null);

        TeamAiDto.MemberWorkload bestAssignee = explicitAssignee != null
                ? explicitAssignee
                : (autoAssign
                    ? ctx.workloads.stream()
                        .min(Comparator.comparingInt(TeamAiDto.MemberWorkload::activeTasks)
                                .thenComparingInt(TeamAiDto.MemberWorkload::activeStoryPoints))
                        .orElse(null)
                    : null);

        String reason = bestAssignee != null
                ? (explicitAssignee != null
                    ? (isEnglish ? "Directly specified in request" : "Được chỉ định trực tiếp trong yêu cầu")
                    : (isEnglish ? "Lightest current workload (" + bestAssignee.activeTasks() + " open tasks)" : "Đang có khối lượng nhẹ nhất (" + bestAssignee.activeTasks() + " việc mở)"))
                : null;

        TeamAiDto.ProposedIssue issue = new TeamAiDto.ProposedIssue(
                prompt.length() > 120 ? prompt.substring(0, 120) : prompt,
                isEnglish
                        ? "Created by SmartTask Team AI for project " + ctx.workspace.getName()
                        : "Tạo từ SmartTask Team AI cho dự án " + ctx.workspace.getName(),
                type,
                priority,
                3,
                bestAssignee != null ? bestAssignee.userId() : null,
                bestAssignee != null ? bestAssignee.fullName() : null,
                reason,
                null,
                List.of()
        );

        String msg = isEnglish
                ? ("Suggested a team task" + (bestAssignee != null ? " and recommended assigning to " + bestAssignee.fullName() + " (" + reason + ")." : "."))
                : ("Đã đề xuất công việc nhóm" + (bestAssignee != null ? " và gợi ý giao cho " + bestAssignee.fullName() + " (" + reason + ")." : "."));

        return new TeamAiDto.AssistResponse(
                "CREATE_ISSUES",
                msg,
                List.of(issue),
                ctx.workloads,
                ctx.riskAlerts,
                "team-rule-engine"
        );
    }

    private TeamAiDto.AssistResponse buildWorkloadAnalysisFallback(TeamContext ctx, String model, boolean isEnglish) {
        int total = ctx.issues.size();
        int pct = total > 0 ? (int) Math.round((ctx.totalDone * 100.0) / total) : 0;
        TeamAiDto.MemberWorkload lightest = ctx.workloads.stream()
                .min(Comparator.comparingInt(TeamAiDto.MemberWorkload::activeTasks)
                        .thenComparingInt(TeamAiDto.MemberWorkload::activeStoryPoints))
                .orElse(null);

        StringBuilder msg = new StringBuilder();
        if (isEnglish) {
            msg.append("Team ").append(ctx.workspace.getName())
                    .append(" has completed ").append(ctx.totalDone).append("/").append(total)
                    .append(" tasks (").append(pct).append("%). ");
            if (!ctx.riskAlerts.isEmpty()) {
                msg.append("Detected ").append(ctx.riskAlerts.size()).append(" risk alerts to review. ");
            } else {
                msg.append("No bottlenecks or overdue tasks detected. ");
            }
            if (lightest != null) {
                msg.append("Best available member for new work: ").append(lightest.fullName())
                        .append(" (").append(lightest.activeTasks()).append(" open tasks).");
            }
        } else {
            msg.append("Nhóm ").append(ctx.workspace.getName())
                    .append(" hiện đạt ").append(ctx.totalDone).append("/").append(total)
                    .append(" công việc (").append(pct).append("%). ");
            if (!ctx.riskAlerts.isEmpty()) {
                msg.append("Phát hiện ").append(ctx.riskAlerts.size()).append(" điểm cần lưu ý. ");
            } else {
                msg.append("Chưa có điểm nghẽn hoặc công việc quá hạn. ");
            }
            if (lightest != null) {
                msg.append("Thành viên sẵn sàng nhận thêm việc nhất: ").append(lightest.fullName())
                        .append(" (").append(lightest.activeTasks()).append(" việc đang mở).");
            }
        }

        return new TeamAiDto.AssistResponse(
                "WORKLOAD_ANALYSIS",
                msg.toString().trim(),
                List.of(),
                ctx.workloads,
                ctx.riskAlerts,
                model
        );
    }

    private boolean isDone(CongViec t) {
        return "DONE".equalsIgnoreCase(t.getBoardStatus())
                || "ARCHIVED".equalsIgnoreCase(t.getBoardStatus())
                || "COMPLETED".equalsIgnoreCase(t.getStatus());
    }

    private String normalizeEnum(String val, Set<String> allowed, String fallback) {
        if (val == null || val.isBlank()) return fallback;
        String upper = val.trim().toUpperCase(Locale.ROOT);
        return allowed.contains(upper) ? upper : fallback;
    }

    private record TeamContext(
            KhongGianLamViec workspace,
            List<TeamAiDto.MemberWorkload> workloads,
            List<CongViec> issues,
            List<String> riskAlerts,
            int totalDone,
            OffsetDateTime now
    ) {}
}
