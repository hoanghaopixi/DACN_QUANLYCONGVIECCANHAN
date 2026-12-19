package com.taskmanager.service.impl;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import com.taskmanager.client.gemini.GeminiApiClient;
import com.taskmanager.dto.AiNoteSummaryDto;
import com.taskmanager.dto.AutoScheduleDto;
import com.taskmanager.dto.SubtaskDto;
import com.taskmanager.dto.request.AiParseTaskRequest;
import com.taskmanager.dto.response.AiParseTaskResponse;
import com.taskmanager.entity.CaiDatNguoiDung;
import com.taskmanager.entity.CongViec;
import com.taskmanager.entity.CongViecCon;
import com.taskmanager.entity.GhiChu;
import com.taskmanager.entity.KhoiThoiGian;
import com.taskmanager.entity.KhongGianLamViec;
import com.taskmanager.repository.*;
import com.taskmanager.service.AiMemoryService;
import com.taskmanager.service.AiService;
import com.taskmanager.util.NoteHtmlSanitizer;
import com.taskmanager.util.RequestLanguageResolver;
import com.taskmanager.util.ScheduleSlotOptimizer;
import com.taskmanager.util.TaskStreakMatcher;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.*;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

@Slf4j
@Service
public class AiServiceImpl implements AiService {

    private final GeminiApiClient geminiApiClient;
    private final TimeBlockRepository timeBlockRepository;
    private final TaskRepository taskRepository;
    private final CategoryRepository categoryRepository;
    private final SubtaskRepository subtaskRepository;
    private final UserPreferenceRepository userPreferenceRepository;
    private final WorkspaceRepository workspaceRepository;
    private final TeamMemberRepository teamMemberRepository;
    private final AiMemoryService aiMemoryService;
    private final JsonMapper objectMapper;
    private final ScheduleShareRepository scheduleShareRepository;
    private final NoteRepository noteRepository;

    public AiServiceImpl(GeminiApiClient geminiApiClient,
                         TimeBlockRepository timeBlockRepository,
                         TaskRepository taskRepository,
                         CategoryRepository categoryRepository,
                         SubtaskRepository subtaskRepository,
                         UserPreferenceRepository userPreferenceRepository,
                         WorkspaceRepository workspaceRepository,
                         TeamMemberRepository teamMemberRepository,
                         AiMemoryService aiMemoryService,
                         JsonMapper objectMapper) {
        this(geminiApiClient, timeBlockRepository, taskRepository, categoryRepository,
                subtaskRepository, userPreferenceRepository, workspaceRepository,
                teamMemberRepository, aiMemoryService, objectMapper, null, null);
    }

    public AiServiceImpl(GeminiApiClient geminiApiClient,
                         TimeBlockRepository timeBlockRepository,
                         TaskRepository taskRepository,
                         CategoryRepository categoryRepository,
                         SubtaskRepository subtaskRepository,
                         UserPreferenceRepository userPreferenceRepository,
                         WorkspaceRepository workspaceRepository,
                         TeamMemberRepository teamMemberRepository,
                         AiMemoryService aiMemoryService,
                         JsonMapper objectMapper,
                         ScheduleShareRepository scheduleShareRepository) {
        this(geminiApiClient, timeBlockRepository, taskRepository, categoryRepository,
                subtaskRepository, userPreferenceRepository, workspaceRepository,
                teamMemberRepository, aiMemoryService, objectMapper, scheduleShareRepository, null);
    }

    @Autowired
    public AiServiceImpl(GeminiApiClient geminiApiClient,
                         TimeBlockRepository timeBlockRepository,
                         TaskRepository taskRepository,
                         CategoryRepository categoryRepository,
                         SubtaskRepository subtaskRepository,
                         UserPreferenceRepository userPreferenceRepository,
                         WorkspaceRepository workspaceRepository,
                         TeamMemberRepository teamMemberRepository,
                         AiMemoryService aiMemoryService,
                         JsonMapper objectMapper,
                         ScheduleShareRepository scheduleShareRepository,
                         NoteRepository noteRepository) {
        this.geminiApiClient = geminiApiClient;
        this.timeBlockRepository = timeBlockRepository;
        this.taskRepository = taskRepository;
        this.categoryRepository = categoryRepository;
        this.subtaskRepository = subtaskRepository;
        this.userPreferenceRepository = userPreferenceRepository;
        this.workspaceRepository = workspaceRepository;
        this.teamMemberRepository = teamMemberRepository;
        this.aiMemoryService = aiMemoryService;
        this.objectMapper = objectMapper;
        this.scheduleShareRepository = scheduleShareRepository;
        this.noteRepository = noteRepository;
    }

    private static final ZoneId VIETNAM_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final DateTimeFormatter ISO_FORMATTER = DateTimeFormatter.ISO_OFFSET_DATE_TIME;
    private static final int MAX_AI_TASKS = 50;
    private static final int MAX_AI_SUBTASKS = 20;

    private record ScheduleSlot(OffsetDateTime start, OffsetDateTime end) {}

    // 1. Nhận diện từ ngữ thô tục / nói bậy / chửi bậy / xúc phạm
    private static final Pattern PROFANITY_PATTERN = Pattern.compile(
            "(?iU)\\b(" +
            "đụ|địt|dit|đm|dm|dcm|đcm|vcl|vcll|clgt|vl|đéo|deo|đếch|dech|đệch|" +
            "chó chết|cho chet|mẹ mày|me may|mẹ kiếp|me kiep|khốn nạn|khon nan|" +
            "cặc|cac|lồn|lon|buồi|buoi|dái|dai|dâm|dam|hãm lồn|ham lon|" +
            "bitch|fuck|fucking|shit|asshole|pussy|dick|bastard" +
            ")\\b"
    );

    // 2. Nhận diện câu chào hỏi / nói chơi / thử mic / small talk vô nghĩa
    private static final Pattern CASUAL_GREETING_PATTERN = Pattern.compile(
            "(?iU)^(?:alo+|a\\s*lô+|hello+|hi+|hey+|ê+|ơi+|ê\\s+ơi|chào|xin\\s+chào|chào\\s+bạn|chào\\s+em|chào\\s+bot|chào\\s+trợ\\s+lý|" +
            "test|thử|thử\\s+mic|thu\\s+mic|1\\s*2\\s*3|123|haha+|hihi+|hehe+|huhu+|" +
            "ừ|uk|uh|ok|oke|okie|được\\s+rồi|bạn\\s+là\\s+ai|bạn\\s+tên\\s+gì|có\\s+ai\\s+ở\\s+đây\\s+không)[\\s!?,.~-]*$"
    );

    private boolean isEnglishRequest(Long userId, String payloadLanguage) {
        CaiDatNguoiDung pref = (userId != null && userPreferenceRepository != null)
                ? userPreferenceRepository.findByUserId(userId).orElse(null)
                : null;
        return RequestLanguageResolver.resolveIsEnglish(payloadLanguage, pref);
    }

    /**
     * Kiểm tra nội dung câu lệnh: chặn nói bậy, câu chào hỏi, chuỗi vô nghĩa
     */
    private AiParseTaskResponse validatePromptContent(String prompt, boolean isEnglish) {
        if (prompt == null || prompt.isBlank()) {
            return AiParseTaskResponse.builder()
                    .isValidTask(false)
                    .validationType("NONSENSE")
                    .validationMessage(isEnglish
                            ? "Please enter or speak the task you want to schedule (e.g. 'Study English tomorrow at 8 PM')."
                            : "Vui lòng nhập hoặc nói công việc bạn muốn lên lịch (ví dụ: 'Học tiếng Anh lúc 8h tối mai').")
                    .build();
        }

        String trimmed = prompt.trim();

        // Kiểm tra từ ngữ thô tục / nói bậy / chửi thề (Lớp bảo vệ trực tiếp để phản hồi siêu tốc)
        if (PROFANITY_PATTERN.matcher(trimmed).find()) {
            return AiParseTaskResponse.builder()
                    .isValidTask(false)
                    .validationType("INAPPROPRIATE")
                    .validationMessage(isEnglish
                            ? "This message contains inappropriate language for a personal schedule. Please use respectful wording and enter the task you want to plan."
                            : "Nội dung chứa từ ngữ không phù hợp chuẩn mực để đưa vào lịch trình cá nhân. Vui lòng sử dụng ngôn từ lịch sự và nhập công việc bạn muốn thực hiện.")
                    .build();
        }

        // Không chặn các câu chào hỏi/nói chuyện ("Hello", "Bạn khỏe không",...) ở đây
        // để chuyển tiếp đến Gemini phân tích và trả lời tự nhiên theo đúng ngữ cảnh!

        // Kiểm tra chuỗi toàn ký tự đặc biệt vô nghĩa
        if (isGibberish(trimmed)) {
            return AiParseTaskResponse.builder()
                    .isValidTask(false)
                    .validationType("CHAT")
                    .validationMessage(isEnglish
                            ? "Hello! SmartTask AI is ready to help. Enter or speak a specific task to schedule (e.g. 'Study English tomorrow at 8 PM')."
                            : "Chào bạn! SmartTask AI đã sẵn sàng hỗ trợ. Hãy nhập hoặc nói cụ thể công việc cần lên lịch nhé (ví dụ: 'Học tiếng Anh lúc 8h tối mai').")
                    .build();
        }

        return null; // Tiếp tục gửi Gemini hoặc bộ bóc tách heuristic
    }

    private boolean isGibberish(String text) {
        if (text.matches("^[\\s!?,.~@#$%^&*()_+=\\-\\[\\]{};:'\"/\\\\|<>]+$")) {
            return true;
        }
        String lower = text.toLowerCase();
        boolean hasVowel = lower.matches(".*[aeiouyáàảãạăắằẳẵặâấầẩẫậéèẻẽẹêếềểễệíìỉĩịóòỏõọôốồổỗộơớờởỡợúùủũụưứừửữựýỳỷỹỵ].*");
        if (!hasVowel && text.length() > 3) {
            return true;
        }
        return false;
    }

    @Override
    public AiParseTaskResponse parseTaskFromNaturalLanguage(AiParseTaskRequest request) {
        long startTimeMs = System.currentTimeMillis();
        String prompt = request.getPrompt() != null ? request.getPrompt().trim() : "";
        Long userId = request.getUserId();
        if (userId == null) {
            throw new IllegalArgumentException("Yêu cầu cần phiên đăng nhập hợp lệ.");
        }
        if (prompt.length() > 4000) {
            throw new IllegalArgumentException("Nội dung yêu cầu AI không được vượt quá 4.000 ký tự.");
        }
        if (request.getWorkspaceId() != null) {
            KhongGianLamViec requestedWs = workspaceRepository.findById(request.getWorkspaceId()).orElse(null);
            if (requestedWs != null && Boolean.FALSE.equals(requestedWs.getAiAllowed())) {
                throw new AccessDeniedException("Không gian này đang tắt quyền trợ lý AI để bảo vệ dữ liệu riêng tư.");
            }
        }

        boolean isEnglish = isEnglishRequest(userId, request.getLanguage());

        // 0. Kiểm tra tính hợp lệ trước (Chặn nói bậy, nói chơi, câu chào, chuỗi vô nghĩa)
        AiParseTaskResponse preCheck = validatePromptContent(prompt, isEnglish);
        if (preCheck != null) {
            log.info("Yeu cau AI bi chan: type={}", preCheck.getValidationType());
            aiMemoryService.recordLog(
                    userId,
                    "INAPPROPRIATE".equalsIgnoreCase(preCheck.getValidationType()) ? "AI_MODERATION" : "AI_CHAT",
                    prompt,
                    Map.of(
                            "isValidTask", false,
                            "validationType", String.valueOf(preCheck.getValidationType()),
                            "validationMessage", String.valueOf(preCheck.getValidationMessage())
                    ),
                    "INAPPROPRIATE".equalsIgnoreCase(preCheck.getValidationType()) ? "BLOCKED" : "SUCCESS",
                    System.currentTimeMillis() - startTimeMs
            );
            return preCheck;
        }

        // 1. Xác định thời điểm tham chiếu hiện tại
        OffsetDateTime refDateTime = parseReferenceDateTime(request.getCurrentDateTime());

        AiParseTaskResponse response = null;
        boolean usedGemini = false;

        // 2. Thử gọi Google Gemini kèm trí nhớ cá nhân từ nhatkyai
        if (geminiApiClient.isConfigured() && !prompt.isBlank()) {
            response = tryGeminiParse(prompt, refDateTime, userId, isEnglish);
            if (response != null) {
                usedGemini = true;
            }
        }

        // 3. Fallback Heuristic Parser nếu Gemini chưa cấu hình hoặc gọi API thất bại
        if (response == null) {
            log.info("Su dung Heuristic Fallback Parser cho yeu cau AI.");
            response = fallbackHeuristicParse(prompt, refDateTime, isEnglish);
        }

        // Nếu response xác định không phải task hợp lệ thì lưu nhật ký CHAT/MODERATION và trả về ngay
        if (response != null && Boolean.FALSE.equals(response.getIsValidTask())) {
            aiMemoryService.recordLog(
                    userId,
                    "INAPPROPRIATE".equalsIgnoreCase(response.getValidationType()) ? "AI_MODERATION" : "AI_CHAT",
                    prompt,
                    Map.of(
                            "isValidTask", false,
                            "validationType", String.valueOf(response.getValidationType()),
                            "validationMessage", String.valueOf(response.getValidationMessage())
                    ),
                    "INAPPROPRIATE".equalsIgnoreCase(response.getValidationType()) ? "BLOCKED" : "SUCCESS",
                    System.currentTimeMillis() - startTimeMs
            );
            return response;
        }

        // Đảm bảo tiêu đề luôn sạch, không chứa thứ/giờ/ngày tháng thừa & kiểm tra xung đột
        if (response != null) {
            if (response.getTasks() != null && !response.getTasks().isEmpty()) {
                for (AiParseTaskResponse t : response.getTasks()) {
                    if (t.getTitle() != null) {
                        t.setTitle(usedGemini
                                ? t.getTitle().trim().replaceAll("\\s+", " ")
                                : cleanTitle(t.getTitle(), isEnglish));
                    }
                    checkAndResolveConflicts(t, userId, isEnglish);
                }
                // Kiểm tra xung đột chéo giữa các công việc được bóc tách trong cùng câu lệnh
                if (response.getTasks().size() > 1) {
                    List<AiParseTaskResponse> tasks = response.getTasks();
                    for (int i = 0; i < tasks.size(); i++) {
                        AiParseTaskResponse t1 = tasks.get(i);
                        for (int j = i + 1; j < tasks.size(); j++) {
                            AiParseTaskResponse t2 = tasks.get(j);
                            if (t1.getStartTime() != null && t1.getEndTime() != null && t2.getStartTime() != null && t2.getEndTime() != null) {
                                try {
                                    OffsetDateTime s1 = OffsetDateTime.parse(t1.getStartTime()).atZoneSameInstant(VIETNAM_ZONE).toOffsetDateTime();
                                    OffsetDateTime e1 = OffsetDateTime.parse(t1.getEndTime()).atZoneSameInstant(VIETNAM_ZONE).toOffsetDateTime();
                                    OffsetDateTime s2 = OffsetDateTime.parse(t2.getStartTime()).atZoneSameInstant(VIETNAM_ZONE).toOffsetDateTime();
                                    OffsetDateTime e2 = OffsetDateTime.parse(t2.getEndTime()).atZoneSameInstant(VIETNAM_ZONE).toOffsetDateTime();
                                    if (s1.toInstant().isBefore(e2.toInstant()) && e1.toInstant().isAfter(s2.toInstant())) {
                                        t2.setHasConflict(true);
                                        String timeRange = s1.format(DateTimeFormatter.ofPattern("HH:mm")) + "–" + e1.format(DateTimeFormatter.ofPattern("HH:mm"));
                                        t2.setConflictMessage(isEnglish
                                                ? "Overlaps with '" + t1.getTitle() + "' (" + timeRange + ")."
                                                : "Trùng khung giờ với '" + t1.getTitle() + "' (" + timeRange + ").");
                                    }
                                } catch (Exception ignored) {}
                            }
                        }
                    }
                }
            } else if (response.getTitle() != null) {
                response.setTitle(usedGemini
                        ? response.getTitle().trim().replaceAll("\\s+", " ")
                        : cleanTitle(response.getTitle(), isEnglish));
                if ("Việc".equalsIgnoreCase(response.getTitle())
                        || "Công việc mới".equalsIgnoreCase(response.getTitle())
                        || "New task".equalsIgnoreCase(response.getTitle())
                        || response.getTitle().length() < 2) {
                    response.setIsValidTask(false);
                    response.setValidationType("GREETING");
                    response.setValidationMessage(isEnglish
                            ? "SmartTask AI could not identify a specific task yet. Enter what you need to do (e.g. 'Study English tomorrow at 8 PM')."
                            : "SmartTask AI chưa nhận diện được công việc cụ thể. Hãy nhập tên việc bạn muốn làm (ví dụ: 'Học tiếng Anh lúc 8h tối mai').");
                    aiMemoryService.recordLog(
                            userId,
                            "AI_CHAT",
                            prompt,
                            Map.of("isValidTask", false, "validationType", "GREETING"),
                            "SUCCESS",
                            System.currentTimeMillis() - startTimeMs
                    );
                    return response;
                }
                checkAndResolveConflicts(response, userId, isEnglish);
            }
        }

        // Lưu kết quả bóc tách đầy đủ vào bảng nhatkyai để AI học thói quen của tài khoản này
        aiMemoryService.recordLog(
                userId,
                "NATURAL_PARSING",
                prompt,
                response,
                response != null ? "SUCCESS" : "FAILED",
                System.currentTimeMillis() - startTimeMs
        );

        return response;
    }

    /**
     * Gọi Gemini Flash bằng WebClient với JSON schema hỗ trợ 1 hoặc nhiều công việc + trí nhớ nhatkyai
     */
    private AiParseTaskResponse tryGeminiParse(String prompt, OffsetDateTime refDateTime, Long userId, boolean isEnglish) {
        try {
            String dayOfWeekName = isEnglish
                    ? refDateTime.getDayOfWeek().getDisplayName(java.time.format.TextStyle.FULL, Locale.ENGLISH)
                    : getVietnameseDayOfWeek(refDateTime.getDayOfWeek());
            String dateStr = refDateTime.format(DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm:ss"));

            // Lấy danh sách các ngày trong tuần hiện tại để Gemini tham chiếu chính xác
            DayOfWeek currentDow = refDateTime.getDayOfWeek();
            String weekCalendar = buildWeekCalendarReference(refDateTime, isEnglish);
            String userMemoryContext = aiMemoryService.buildPersonalizedMemoryContext(userId);

            String systemInstruction = isEnglish
                    ? String.format(
                            "Role: You are SmartTask Scheduler — an intelligent personal task & schedule assistant.\n"
                                    + "\n"
                                    + "=== CURRENT TIME CONTEXT ===\n"
                                    + "• Now: %s, %s (UTC+07:00, Asia/Ho_Chi_Minh)\n"
                                    + "• Day of week: %s (ISO DayOfWeek = %d, 1=Monday, 7=Sunday)\n"
                                    + "• Current week reference:\n%s\n"
                                    + "\n"
                                    + "=== INTENT CLASSIFICATION (MANDATORY) ===\n"
                                    + "Analyze the user input (which may be in English or Vietnamese) and set `validationType`:\n"
                                    + "1) 'INAPPROPRIATE': Contains profanity, insults, or offensive wording. Set `isValidTask: false`, `validationType: 'INAPPROPRIATE'`, `tasks: []`, `validationMessage: 'This message contains inappropriate language for a personal schedule. Please use respectful wording and enter the task you want to plan.'`.\n"
                                    + "2) 'CHAT': Greetings ('Hello', 'Hi', 'Xin chào'), small talk, or non-scheduling questions. Set `isValidTask: false`, `validationType: 'CHAT'`, `tasks: []`, and reply naturally and warmly in English in `validationMessage`.\n"
                                    + "3) 'VALID': Contains 1 or more actionable tasks/events to schedule. Set `isValidTask: true`, `validationType: 'VALID'`, `validationMessage: null`, `tasks: [...]`.\n"
                                    + "\n"
                                    + "=== MULTI-TASK SPLITTING ===\n"
                                    + "• NEVER merge multiple distinct tasks/times into a single item. Split each one into its own entry in `tasks`.\n"
                                    + "• Inherit relative dates when chained (e.g. 'Tomorrow morning 8am study English, then 10am team meeting').\n"
                                    + "\n"
                                    + "=== REQUIRED ENGLISH OUTPUT RULE ===\n"
                                    + "The user's active UI is ENGLISH. Even if the user input or personal memory contains Vietnamese, ALWAYS write every `title` and `note` and `validationMessage` in clean, natural ENGLISH.\n"
                                    + "\n"
                                    + "=== TASK FIELDS ===\n"
                                    + "   ▸ title (string, REQUIRED): Concise action title in English, capitalized, WITHOUT dates/weekdays/times/durations.\n"
                                    + "   ▸ categoryType (string, REQUIRED): one of 'WORK' | 'STUDY' | 'HEALTH' | 'ENTERTAINMENT'.\n"
                                    + "   ▸ startTime (ISO-8601 string, REQUIRED): YYYY-MM-DDTHH:mm:ss+07:00.\n"
                                    + "   ▸ estimatedDurationMinutes (integer, REQUIRED): default HEALTH->45, STUDY->90, WORK->60, ENTERTAINMENT->60.\n"
                                    + "   ▸ priority (string, REQUIRED): 'URGENT' | 'HIGH' | 'MEDIUM' | 'LOW'.\n"
                                    + "   ▸ isFixedTime (boolean): true if an explicit time is stated, false if flexible.\n"
                                    + "   ▸ note (string): 1 brief English sentence explaining context and timing.\n"
                                    + "\n"
                                    + "=== OUTPUT JSON ONLY (NO MARKDOWN) ===\n"
                                    + "{\n"
                                    + "  \"isValidTask\": boolean,\n"
                                    + "  \"validationType\": \"VALID\" | \"INAPPROPRIATE\" | \"CHAT\",\n"
                                    + "  \"validationMessage\": string or null,\n"
                                    + "  \"tasks\": [ ... ]\n"
                                    + "}%s",
                            dayOfWeekName, dateStr, dayOfWeekName, currentDow.getValue(), weekCalendar,
                            userMemoryContext != null ? userMemoryContext : "")
                    : String.format(
                            "Vai trò: Bạn là SmartTask Scheduler — trợ lý AI lập lịch công việc cá nhân thông minh hàng đầu cho người Việt Nam.\n"
                                    + "\n"
                                    + "═══ NGỮ CẢNH THỜI GIAN HIỆN TẠI ═══\n"
                                    + "• Bây giờ: %s, ngày %s (UTC+07:00, Asia/Ho_Chi_Minh)\n"
                                    + "• Thứ hiện tại: %s (ISO DayOfWeek = %d, trong đó 1=Thứ Hai, 7=Chủ Nhật)\n"
                                    + "• Bản đồ tuần hiện tại:\n%s\n"
                                    + "\n"
                                    + "═══ PHÂN LOẠI CÂU LỆNH & QUYẾT ĐỊNH CỜ FLAG (BẮT BUỘC) ═══\n"
                                    + "Bạn hãy phân tích câu lệnh của người dùng và quyết định cờ flag `validationType`:\n"
                                    + "1) 'INAPPROPRIATE': Nếu câu lệnh chứa từ ngữ thô tục, chửi thề, tục tĩu, lăng mạ, khiếm nhã. Đặt `isValidTask: false`, `validationType: 'INAPPROPRIATE'`, `tasks: []`, `validationMessage: 'Nội dung chứa từ ngữ không phù hợp chuẩn mực để đưa vào lịch trình cá nhân. Vui lòng sử dụng ngôn từ lịch sự và nhập công việc bạn muốn thực hiện.'`.\n"
                                    + "2) 'CHAT': Nếu câu lệnh là câu chào ('Hello', 'Xin chào', 'Hi', 'Alo'), hỏi thăm ('Bạn khỏe không?', 'Hôm nay thế nào?'), nói chuyện phiếm hoặc câu hỏi không liên quan đến lên lịch ('Thời tiết hôm nay', 'Bạn tên là gì', 'Bạn làm được gì', 'Cảm ơn nhé', v.v.). Đặt `isValidTask: false`, `validationType: 'CHAT'`, `tasks: []`. Trong `validationMessage`: Trả lời tự nhiên, thân thiện theo ngữ cảnh.\n"
                                    + "3) 'VALID': Nếu câu lệnh chứa 1 hoặc nhiều công việc cụ thể cần lên lịch. Đặt `isValidTask: true`, `validationType: 'VALID'`, `validationMessage: null`, `tasks: [danh sách các công việc]`.\n"
                                    + "\n"
                                    + "═══ NGUYÊN TẮC BÓC TÁCH MỘT LÈO NHIỀU CÔNG VIỆC (CỰC KỲ QUAN TRỌNG) ═══\n"
                                    + "Khi người dùng nói hoặc gõ MỘT LÈO NHIỀU CÔNG VIỆC TRONG CÙNG MỘT CÂU (ngăn cách bằng dấu phẩy ',', từ 'và', 'rồi', 'sau đó', 'tiếp theo', 'xong rồi', 'xong thì', 'chiều', 'tối', hoặc liệt kê các mốc giờ 8h..., 10h..., 15h...):\n"
                                    + "• TUYỆT ĐỐI KHÔNG ĐƯỢC GỘP TẤT CẢ THÀNH 1 CÔNG VIỆC DUY NHẤT!\n"
                                    + "• BẮT BUỘC PHẢI TÁCH RỜI TỪNG CÔNG VIỆC THÀNH TỪNG PHẦN TỬ RIÊNG BIỆT TRONG MẢNG `tasks`. Bao nhiêu công việc người dùng kể thì trả về bấy nhiêu khung tương ứng!\n"
                                    + "• Kế thừa ngày: Nếu đầu câu nói 'Sáng mai...' rồi kể 1 lèo các việc thì TOÀN BỘ các việc sau đó đều kế thừa ngày MAI (trừ khi có việc nói rõ ngày khác).\n"
                                    + "• Tiêu đề từng việc: Chỉ lấy phần hành động bản chất (Ví dụ: 'Học tiếng Anh', 'Họp nhóm đồ án', 'Đi bơi', 'Tập gym'). Tuyệt đối không chứa ngày, thứ, mốc giờ trong tiêu đề.\n"
                                    + "\n"
                                    + "═══ VÍ DỤ BÓC TÁCH NHIỀU VIỆC CHUẨN XÁC (FEW-SHOT EXAMPLES) ═══\n"
                                    + "• Ví dụ 1: Người dùng nói: 'Sáng mai 8h học Tiếng Anh 1 tiếng, sau đó 10h họp nhóm đồ án 2 tiếng, chiều 15h đi bơi'\n"
                                    + "  -> tasks gồm 3 phần tử riêng biệt:\n"
                                    + "     1. title: 'Học Tiếng Anh', categoryType: 'STUDY', startTime: '<ngày_mai>T08:00:00+07:00', estimatedDurationMinutes: 60, priority: 'MEDIUM'\n"
                                    + "     2. title: 'Họp nhóm đồ án', categoryType: 'WORK', startTime: '<ngày_mai>T10:00:00+07:00', estimatedDurationMinutes: 120, priority: 'HIGH'\n"
                                    + "     3. title: 'Đi bơi', categoryType: 'HEALTH', startTime: '<ngày_mai>T15:00:00+07:00', estimatedDurationMinutes: 60, priority: 'MEDIUM'\n"
                                    + "• Ví dụ 2: Người dùng nói: 'Hôm nay 9h làm báo cáo, chiều 2h gặp khách hàng, 5h chiều tập gym, tối 8h xem phim'\n"
                                    + "  -> tasks gồm ĐỦ 4 phần tử riêng biệt cho từng khung giờ 09:00, 14:00, 17:00, 20:00.\n"
                                    + "• Ví dụ 3: Người dùng nói: 'Mai 8h học bài rồi 10h đi đá bóng'\n"
                                    + "  -> tasks gồm ĐỦ 2 phần tử riêng biệt cho 08:00 và 10:00 ngày mai.\n"
                                    + "\n"
                                    + "═══ CẤU TRÚC CHO MỖI CÔNG VIỆC TRONG `tasks` ═══\n"
                                    + "   ▸ title (string, BẮT BUỘC): Tiêu đề ngắn gọn, bản chất công việc. Viết hoa chữ cái đầu. TUYỆT ĐỐI KHÔNG chứa: ngày/tháng, thứ, giờ, thời lượng.\n"
                                    + "   ▸ categoryType (string, BẮT BUỘC): chỉ 1 trong 4: 'WORK' | 'STUDY' | 'HEALTH' | 'ENTERTAINMENT'.\n"
                                    + "   ▸ startTime (string ISO-8601, BẮT BUỘC): YYYY-MM-DDTHH:mm:ss+07:00 theo đúng ngày và giờ suy luận từ câu lệnh.\n"
                                    + "   ▸ estimatedDurationMinutes (integer, BẮT BUỘC): Số phút ước tính. Nếu không nói rõ: HEALTH->45, STUDY->90, WORK->60, ENTERTAINMENT->60.\n"
                                    + "   ▸ priority (string, BẮT BUỘC): 'URGENT' | 'HIGH' | 'MEDIUM' | 'LOW'.\n"
                                    + "   ▸ isFixedTime (boolean): true nếu có giờ chỉ định cụ thể, false nếu linh hoạt.\n"
                                    + "   ▸ note (string): 1 câu giải thích ngắn gọn ngữ cảnh và thời gian.\n"
                                    + "\n"
                                    + "═══ ĐẦU RA JSON BẮT BUỘC (KHÔNG MARKDOWN) ═══\n"
                                    + "{\n"
                                    + "  \"isValidTask\": boolean,\n"
                                    + "  \"validationType\": \"VALID\" | \"INAPPROPRIATE\" | \"CHAT\",\n"
                                    + "  \"validationMessage\": string hoặc null,\n"
                                    + "  \"tasks\": [ ... ]\n"
                                    + "}%s",
                            dayOfWeekName, dateStr, dayOfWeekName, currentDow.getValue(), weekCalendar,
                            userMemoryContext != null ? userMemoryContext : "");

            Optional<String> geminiResult = geminiApiClient.generateJsonResponse(
                    GeminiApiClient.AiTask.PARSE, systemInstruction, prompt);
            if (geminiResult.isPresent()) {
                String jsonText = geminiResult.get().trim();
                if (jsonText.startsWith("```json")) {
                    jsonText = jsonText.substring(7);
                } else if (jsonText.startsWith("```")) {
                    jsonText = jsonText.substring(3);
                }
                if (jsonText.endsWith("```")) {
                    jsonText = jsonText.substring(0, jsonText.length() - 3);
                }
                jsonText = jsonText.trim();

                JsonNode node = objectMapper.readTree(jsonText);
                boolean isValidTask = node.has("isValidTask") ? node.path("isValidTask").asBoolean(true) : true;
                String valType = node.path("validationType").asString("").trim().toUpperCase();
                String validationMsg = node.path("validationMessage").asString(null);

                if (!isValidTask || "INAPPROPRIATE".equals(valType) || "CHAT".equals(valType) || "GREETING".equals(valType)) {
                    String finalValType = "INAPPROPRIATE".equals(valType) ? "INAPPROPRIATE" : "CHAT";
                    return AiParseTaskResponse.builder()
                            .isValidTask(false)
                            .validationType(finalValType)
                            .validationMessage(validationMsg != null && !validationMsg.isBlank()
                                    ? validationMsg
                                    : ("INAPPROPRIATE".equals(finalValType)
                                            ? "Nội dung chứa từ ngữ không phù hợp chuẩn mực để đưa vào lịch trình cá nhân. Vui lòng sử dụng ngôn từ lịch sự và nhập công việc bạn muốn thực hiện."
                                            : "Chào bạn! SmartTask AI rất vui được hỗ trợ bạn. Bạn có công việc gì cần lên lịch hôm nay không?"))
                            .build();
                }

                List<AiParseTaskResponse> taskList = new ArrayList<>();
                JsonNode tasksNode = node.path("tasks");
                if (tasksNode.isArray() && !tasksNode.isEmpty()) {
                    int taskLimit = Math.min(tasksNode.size(), MAX_AI_TASKS);
                    for (int taskIndex = 0; taskIndex < taskLimit; taskIndex++) {
                        JsonNode tNode = tasksNode.get(taskIndex);
                        String tTitle = tNode.path("title").asString("").trim().replaceAll("\\s+", " ");
                        if (tTitle.length() < 2 || tTitle.length() > 255 || "Việc".equalsIgnoreCase(tTitle) || "Công việc mới".equalsIgnoreCase(tTitle)
                                || "Alo".equalsIgnoreCase(tTitle) || "Alo alo".equalsIgnoreCase(tTitle)) {
                            continue;
                        }
                        String catType = normalizeAiCategory(tNode.path("categoryType").asString("WORK"));
                        String startStr = tNode.path("startTime").asString("");
                        int duration = tNode.path("estimatedDurationMinutes").asInt(60);
                        if (duration < 1 || duration > 1440) {
                            continue;
                        }
                        String priority = normalizeAiPriority(tNode.path("priority").asString("MEDIUM"));
                        boolean isFixed = tNode.path("isFixedTime").asBoolean(true);
                        String note = limitText(
                                tNode.path("note").asString(isEnglish ? "Parsed automatically by Gemini AI" : "Được phân tích tự động bởi Gemini AI"),
                                1000);

                        OffsetDateTime startTime = parseIsoDateTimeOrFallback(startStr,
                                refDateTime.plusDays(1).withHour(9).withMinute(0));
                        OffsetDateTime endTime = startTime.plusMinutes(duration);

                        taskList.add(AiParseTaskResponse.builder()
                                .isValidTask(true)
                                .title(tTitle)
                                .categoryType(catType)
                                .startTime(startTime.format(ISO_FORMATTER))
                                .endTime(endTime.format(ISO_FORMATTER))
                                .estimatedDurationMinutes(duration)
                                .priority(priority)
                                .isFixedTime(isFixed)
                                .formattedDateLabel(formatDateLabel(startTime, endTime, isEnglish))
                                .note(note)
                                .hasConflict(false)
                                .build());
                    }
                } else if (node.has("title")) {
                    String tTitle = node.path("title").asString("").trim().replaceAll("\\s+", " ");
                    if (tTitle.length() >= 2 && tTitle.length() <= 255 && !"Việc".equalsIgnoreCase(tTitle) && !"Công việc mới".equalsIgnoreCase(tTitle)
                            && !"Alo".equalsIgnoreCase(tTitle)) {
                        String catType = normalizeAiCategory(node.path("categoryType").asString("WORK"));
                        String startStr = node.path("startTime").asString("");
                        int duration = node.path("estimatedDurationMinutes").asInt(60);
                        if (duration < 1 || duration > 1440) {
                            return null;
                        }
                        String priority = normalizeAiPriority(node.path("priority").asString("MEDIUM"));
                        boolean isFixed = node.path("isFixedTime").asBoolean(true);
                        String note = limitText(
                                node.path("note").asString(isEnglish ? "Parsed automatically by Gemini AI" : "Được phân tích tự động bởi Gemini AI"),
                                1000);

                        OffsetDateTime startTime = parseIsoDateTimeOrFallback(startStr,
                                refDateTime.plusDays(1).withHour(9).withMinute(0));
                        OffsetDateTime endTime = startTime.plusMinutes(duration);

                        taskList.add(AiParseTaskResponse.builder()
                                .isValidTask(true)
                                .title(tTitle)
                                .categoryType(catType)
                                .startTime(startTime.format(ISO_FORMATTER))
                                .endTime(endTime.format(ISO_FORMATTER))
                                .estimatedDurationMinutes(duration)
                                .priority(priority)
                                .isFixedTime(isFixed)
                                .formattedDateLabel(formatDateLabel(startTime, endTime, isEnglish))
                                .note(note)
                                .hasConflict(false)
                                .build());
                    }
                }

                if (taskList.isEmpty()) {
                    return AiParseTaskResponse.builder()
                            .isValidTask(false)
                            .validationType("GREETING")
                            .validationMessage(isEnglish
                                    ? "SmartTask AI could not identify a specific task yet. Enter what you need to do."
                                    : "SmartTask AI chưa nhận diện được công việc cụ thể. Hãy nhập tên việc cần làm nhé.")
                            .build();
                }

                AiParseTaskResponse primary = taskList.get(0);
                return AiParseTaskResponse.builder()
                        .isValidTask(true)
                        .tasks(taskList)
                        .title(primary.getTitle())
                        .categoryType(primary.getCategoryType())
                        .startTime(primary.getStartTime())
                        .endTime(primary.getEndTime())
                        .estimatedDurationMinutes(primary.getEstimatedDurationMinutes())
                        .priority(primary.getPriority())
                        .isFixedTime(primary.getIsFixedTime())
                        .formattedDateLabel(primary.getFormattedDateLabel())
                        .note(primary.getNote())
                        .hasConflict(false)
                        .build();
            }
        } catch (Exception e) {
            log.warn("Gemini parse failed ({}). Se chuyen sang Heuristic.", e.getClass().getSimpleName());
        }
        return null;
    }

    /**
     * Thuật toán Heuristic nội bộ (Rule-based & Regex) khi không có mạng hoặc Gemini key chưa nhập
     */
    private AiParseTaskResponse fallbackHeuristicParse(String prompt, OffsetDateTime refDateTime, boolean isEnglish) {
        List<String> clauses = splitMultiTaskPrompt(prompt);
        if (clauses.size() > 1) {
            List<AiParseTaskResponse> multi = new ArrayList<>();
            OffsetDateTime inheritedDate = null;
            for (String clause : clauses) {
                String trimmed = clause.trim();
                if (trimmed.length() >= 3) {
                    AiParseTaskResponse res = parseSingleHeuristic(trimmed, refDateTime, inheritedDate, isEnglish);
                    if (res != null && Boolean.TRUE.equals(res.getIsValidTask())
                            && res.getTitle() != null && !"Việc".equalsIgnoreCase(res.getTitle())
                            && !"Công việc mới".equalsIgnoreCase(res.getTitle())
                            && !"New task".equalsIgnoreCase(res.getTitle())) {
                        multi.add(res);
                        if (inheritedDate == null && res.getStartTime() != null) {
                            try {
                                inheritedDate = OffsetDateTime.parse(res.getStartTime());
                            } catch (Exception ignored) {}
                        }
                    }
                }
            }
            if (multi.size() > 1) {
                AiParseTaskResponse primary = multi.get(0);
                return AiParseTaskResponse.builder()
                        .isValidTask(true)
                        .tasks(multi)
                        .title(primary.getTitle())
                        .categoryType(primary.getCategoryType())
                        .startTime(primary.getStartTime())
                        .endTime(primary.getEndTime())
                        .estimatedDurationMinutes(primary.getEstimatedDurationMinutes())
                        .priority(primary.getPriority())
                        .isFixedTime(primary.getIsFixedTime())
                        .formattedDateLabel(primary.getFormattedDateLabel())
                        .note(primary.getNote())
                        .hasConflict(false)
                        .build();
            }
        }
        return parseSingleHeuristic(prompt, refDateTime, null, isEnglish);
    }

    /**
     * Tách thông minh câu lệnh chứa một lèo nhiều công việc
     */
    private List<String> splitMultiTaskPrompt(String prompt) {
        if (prompt == null || prompt.isBlank()) return List.of();
        String text = prompt.trim();

        // Loại bỏ phần mở đầu như "Mai có 3 việc:", "Tôi có các việc sau:"
        text = text.replaceAll("(?iU)^(?:hôm nay|ngày mai|mai)?\\s*(?:tôi có|mình có|em có|có|cần làm)?\\s*\\d*\\s*(?:công việc|việc|tác vụ|kế hoạch|lịch trình)?\\s*(?:sau|cần làm|cần xếp|như sau)?\\s*[:;-]\\s*", "");

        // Tách theo dấu chấm phẩy, xuống dòng, từ nối, dấu phẩy/và trước mốc thời gian
        String splitRegex = "(?iU)(?:\\s*;\\s*|\\r?\\n+|\\s+(?:rồi đi|roi di|sau đó|sau do|tiếp theo|tiep theo|tiếp đến|tiep den|kế tiếp|ke tiep|xong rồi|xong roi|xong thì|xong thi)\\s+|\\s*,\\s*(?=(?:sau đó|tiếp|xong|rồi|lúc|từ|vào|sáng|trưa|chiều|tối|đêm|mai|hôm nay|thứ|thu|chủ nhật|cn|\\d{1,2}(?:h|:\\d{2}|\\s*giờ)))|\\s+(?:và|va|với|voi)\\s+(?=(?:sau đó|tiếp|xong|rồi|lúc|từ|vào|sáng|trưa|chiều|tối|đêm|mai|hôm nay|thứ|thu|chủ nhật|cn|\\d{1,2}(?:h|:\\d{2}|\\s*giờ)))|\\s*(?:^|\\s+)(?:\\d+[\\.\\)-]|việc\\s*\\d+\\s*[:;-]?)\\s*)";

        String[] rawClauses = text.split(splitRegex);
        List<String> result = new ArrayList<>();
        for (String c : rawClauses) {
            String trimmed = c.trim();
            if (trimmed.length() >= 3) {
                // Tách thêm nếu bên trong clause còn chứa "rồi" hoặc "xong" trước giờ
                String[] subClauses = trimmed.split("(?iU)\\s+(?:rồi|roi|xong)\\s+(?=\\d{1,2}(?:h|:\\d{2}|\\s*giờ)|lúc|vào|chiều|sáng|tối)");
                for (String sc : subClauses) {
                    String scTrimmed = sc.trim();
                    if (scTrimmed.length() >= 3) {
                        result.add(scTrimmed);
                    }
                }
            }
        }
        return result.isEmpty() ? List.of(text) : result;
    }

    private AiParseTaskResponse parseSingleHeuristic(String prompt, OffsetDateTime refDateTime, OffsetDateTime inheritedTargetDate, boolean isEnglish) {
        String normalized = prompt;
        // Chuẩn hóa từ số nói "một" -> "1"
        normalized = normalized.replaceAll("(?i)\\b(?:một|mốt)\\s*(?:giờ|gio|h)\\b", "1h");
        normalized = normalized.replaceAll("(?i)\\b(?:một|mốt)\\s*(?:tiếng|tieng)\\b", "1 tiếng");
        normalized = normalized.replaceAll("(?i)\\b(?:một|mốt)\\s*(?:lịch|lich)\\b", "1 lịch");
        normalized = normalized.replaceAll("(?i)\\b(?:một|mốt)\\s*(?:ngày|ngay)\\b", "1 ngày");
        normalized = normalized.replaceAll("(?i)\\b(?:một|mốt)\\s*(?:phút|phut|p)\\b", "1 phút");
        normalized = normalized.replaceAll("(?i)\\b(vào lúc|lúc|từ|đến|tới|khoảng|tầm)\\s+(?:một|mốt)\\b", "$1 1");
        normalized = normalized.replaceAll("(?i)\\b(?:một|mốt)\\b", "1");

        // Chuẩn hóa các số khác trong ngữ cảnh thời gian:
        normalized = normalized.replaceAll("(?i)\\bhai\\s*(?:giờ|gio|h)\\b", "2h");
        normalized = normalized.replaceAll("(?i)\\bhai\\s*(?:tiếng|tieng)\\b", "2 tiếng");
        normalized = normalized.replaceAll("(?i)\\bba\\s*(?:giờ|gio|h)\\b", "3h");
        normalized = normalized.replaceAll("(?i)\\bbốn\\s*(?:giờ|gio|h)\\b", "4h");
        normalized = normalized.replaceAll("(?i)\\bnăm\\s*(?:giờ|gio|h)\\b", "5h");
        normalized = normalized.replaceAll("(?i)\\bsáu\\s*(?:giờ|gio|h)\\b", "6h");
        normalized = normalized.replaceAll("(?i)\\bbảy\\s*(?:giờ|gio|h)\\b", "7h");
        normalized = normalized.replaceAll("(?i)\\btám\\s*(?:giờ|gio|h)\\b", "8h");
        normalized = normalized.replaceAll("(?i)\\bchín\\s*(?:giờ|gio|h)\\b", "9h");
        normalized = normalized.replaceAll("(?i)\\bmười\\s*(?:giờ|gio|h)\\b", "10h");

        // Chuẩn hóa cách viết liền/rời thời lượng và giờ phút:
        normalized = normalized.replaceAll("(?i)\\b(\\d+)tiếng\\b", "$1 tiếng");
        normalized = normalized.replaceAll("(?i)\\b(\\d+)h(\\d{1,2})p(?:h|hút)?\\b", "$1h$2");

        String lower = normalized.toLowerCase();

        // Kiểm tra câu chào hỏi / trò chuyện thông thường trong fallback heuristic
        if (CASUAL_GREETING_PATTERN.matcher(prompt.trim()).matches()
                || lower.matches("^(?:hello|hi|xin chào|chào|bạn khỏe không|ban khoe khong|bạn tên gì|alo|alo alo)[\\s!?,.~-]*$")) {
            String chatReply = isEnglish
                    ? "Hello! SmartTask AI is happy to help. What task would you like to schedule today?"
                    : "Chào bạn! SmartTask AI rất vui được hỗ trợ bạn. Bạn có công việc gì cần mình xếp lịch hôm nay không?";
            if (lower.contains("khỏe") || lower.contains("khoe") || lower.contains("how are you")) {
                chatReply = isEnglish
                        ? "I'm doing great and ready to help you stay organized! What plan or task should we add to your calendar?"
                        : "Mình là trợ lý ảo nên luôn tràn đầy năng lượng để đồng hành cùng bạn nè! Hôm nay bạn có kế hoạch hay công việc gì cần xếp lịch không?";
            } else if (lower.contains("bạn là ai") || lower.contains("ban la ai") || lower.contains("bạn tên gì") || lower.contains("ban ten gi") || lower.contains("who are you")) {
                chatReply = isEnglish
                        ? "I'm SmartTask AI — your smart assistant for planning and optimizing your schedule! What task would you like to add?"
                        : "Mình là SmartTask AI — trợ lý thông minh giúp bạn phân tích và xếp lịch trình cá nhân tối ưu nhất! Bạn muốn thêm công việc gì nào?";
            }
            return AiParseTaskResponse.builder()
                    .isValidTask(false)
                    .validationType("CHAT")
                    .validationMessage(chatReply)
                    .build();
        }

        // 1. Phân loại Category thông minh toàn diện
        String categoryType = "WORK";
        if (lower.contains("học") || lower.contains("hoc")
                || lower.contains("tiếng anh") || lower.contains("tieng anh")
                || lower.contains("anh văn") || lower.contains("anh van")
                || lower.contains("english") || lower.contains("ielts") || lower.contains("toeic") || lower.contains("toefl")
                || lower.contains("toán") || lower.contains("toan")
                || lower.contains("văn") || lower.contains("van")
                || lower.contains("lý") || lower.contains("ly")
                || lower.contains("hóa") || lower.contains("hoa")
                || lower.contains("sinh học") || lower.contains("ngoại ngữ")
                || lower.contains("đồ án") || lower.contains("do an")
                || lower.contains("bài tập") || lower.contains("bai tap") || lower.contains("bài") || lower.contains("bai")
                || lower.contains("thi") || lower.contains("ôn") || lower.contains("on")
                || lower.contains("lập trình") || lower.contains("lap trinh")
                || lower.contains("nhập môn") || lower.contains("nhap mon")
                || lower.contains("kỹ thuật") || lower.contains("ky thuat")
                || lower.contains("môn") || lower.contains("mon")
                || lower.contains("sách") || lower.contains("sach")
                || lower.contains("khóa học") || lower.contains("khoa hoc")
                || lower.contains("workshop") || lower.contains("seminar")) {
            categoryType = "STUDY";
        } else if (lower.contains("tập") || lower.contains("tap")
                || lower.contains("gym") || lower.contains("chạy bộ") || lower.contains("chay bo")
                || lower.contains("thể dục") || lower.contains("the duc")
                || lower.contains("thể thao") || lower.contains("the thao")
                || lower.contains("đá bóng") || lower.contains("da bong") || lower.contains("bóng đá") || lower.contains("bong da")
                || lower.contains("cầu lông") || lower.contains("cau long") || lower.contains("bóng rổ") || lower.contains("bong ro")
                || lower.contains("bơi") || lower.contains("boi") || lower.contains("yoga") || lower.contains("thiền") || lower.contains("thien")
                || lower.contains("thuốc") || lower.contains("thuoc") || lower.contains("khám") || lower.contains("kham")
                || lower.contains("bác sĩ") || lower.contains("bac si") || lower.contains("nha khoa") || lower.contains("tiêm")
                || lower.contains("ngủ") || lower.contains("ngu") || lower.contains("dinh dưỡng") || lower.contains("sức khỏe") || lower.contains("suc khoe")) {
            categoryType = "HEALTH";
        } else if (lower.contains("chơi") || lower.contains("choi")
                || lower.contains("ăn") || lower.contains("an") || lower.contains("uống") || lower.contains("uong")
                || lower.contains("tắm biển") || lower.contains("tam bien") || lower.contains("biển") || lower.contains("bien")
                || lower.contains("phim") || lower.contains("game")
                || lower.contains("cà phê") || lower.contains("ca phe") || lower.contains("cafe") || lower.contains("trà sữa") || lower.contains("tra sua")
                || lower.contains("nghỉ") || lower.contains("nghi") || lower.contains("du lịch") || lower.contains("du lich")
                || lower.contains("dã ngoại") || lower.contains("da ngoai") || lower.contains("picnic") || lower.contains("camping")
                || lower.contains("mua sắm") || lower.contains("mua sam") || lower.contains("shopping")
                || lower.contains("hẹn hò") || lower.contains("hen ho") || lower.contains("tiệc") || lower.contains("tiec")
                || lower.contains("nhậu") || lower.contains("nhau") || lower.contains("liên hoan") || lower.contains("lien hoan")
                || lower.contains("hát") || lower.contains("karaoke") || lower.contains("dạo") || lower.contains("dao phố") || lower.contains("hóng gió")) {
            categoryType = "ENTERTAINMENT";
        }

        // 2. Độ ưu tiên
        String priority = "MEDIUM";
        if (lower.contains("khẩn cấp") || lower.contains("gấp")) {
            priority = "URGENT";
        } else if (lower.contains("ưu tiên cao") || lower.contains("quan trọng") || lower.contains("rất quan trọng")) {
            priority = "HIGH";
        } else if (lower.contains("ưu tiên thấp") || lower.contains("thong thả") || lower.contains("khi nào rảnh")) {
            priority = "LOW";
        }

        // 3. Ngày tháng (Date & Day of Week)
        OffsetDateTime targetDate = inheritedTargetDate != null ? inheritedTargetDate : refDateTime;

        // Bóc tách thứ trong tuần: thứ 2 -> thứ 7, chủ nhật / cn
        Integer targetDayOfWeek = null; // 1 = Monday, ..., 7 = Sunday
        if (Pattern.compile("\\b((?:thứ|thu)\\s*(?:hai|2)|t2)\\b").matcher(lower).find()) {
            targetDayOfWeek = DayOfWeek.MONDAY.getValue();
        } else if (Pattern.compile("\\b((?:thứ|thu)\\s*(?:ba|3)|t3)\\b").matcher(lower).find()) {
            targetDayOfWeek = DayOfWeek.TUESDAY.getValue();
        } else if (Pattern.compile("\\b((?:thứ|thu)\\s*(?:tư|tu|bốn|bon|4)|t4)\\b").matcher(lower).find()) {
            targetDayOfWeek = DayOfWeek.WEDNESDAY.getValue();
        } else if (Pattern.compile("\\b((?:thứ|thu)\\s*(?:năm|nam|5)|t5)\\b").matcher(lower).find()) {
            targetDayOfWeek = DayOfWeek.THURSDAY.getValue();
        } else if (Pattern.compile("\\b((?:thứ|thu)\\s*(?:sáu|sau|6)|t6)\\b").matcher(lower).find()) {
            targetDayOfWeek = DayOfWeek.FRIDAY.getValue();
        } else if (Pattern.compile("\\b((?:thứ|thu)\\s*(?:bảy|bay|7)|t7)\\b").matcher(lower).find()) {
            targetDayOfWeek = DayOfWeek.SATURDAY.getValue();
        } else if (Pattern.compile("\\b((?:chủ|chu)\\s*(?:nhật|nhat)|cn)\\b").matcher(lower).find()) {
            targetDayOfWeek = DayOfWeek.SUNDAY.getValue();
        }

        // 3.1 Bóc tách ngày cụ thể: ngày 17, ngày 17/10, ngày 17 tháng 10
        Pattern exactDatePattern = Pattern.compile("(?:vào\\s*)?ngày\\s*(\\d{1,2})(?:(?:/|\\s*tháng\\s*)(\\d{1,2}))?(?:(?:/|\\s*năm\\s*)(\\d{4}))?");
        Matcher exactDateMatcher = exactDatePattern.matcher(lower);

        if (exactDateMatcher.find()) {
            int d = Integer.parseInt(exactDateMatcher.group(1));
            int m = exactDateMatcher.group(2) != null ? Integer.parseInt(exactDateMatcher.group(2)) : refDateTime.getMonthValue();
            int y = exactDateMatcher.group(3) != null ? Integer.parseInt(exactDateMatcher.group(3)) : refDateTime.getYear();
            try {
                targetDate = targetDate.withYear(y).withMonth(m).withDayOfMonth(d);
            } catch (Exception ignored) {}
        } else if (targetDayOfWeek != null) {
            int currentDow = refDateTime.getDayOfWeek().getValue(); // 1 = Monday, ..., 7 = Sunday
            int dayDiff = targetDayOfWeek - currentDow;
            // CẢI TIẾN: Nếu thứ đã qua trong tuần hiện tại (dayDiff <= 0), tự động chuyển sang tuần tiếp theo
            if (dayDiff <= 0) {
                dayDiff += 7;
            }
            if (lower.contains("tuần sau")) {
                dayDiff += 7;
            }
            targetDate = refDateTime.plusDays(dayDiff);
        } else if (lower.contains("ngày hôm sau") || lower.contains("hôm sau")) {
            targetDate = refDateTime.plusDays(1);
        } else if (lower.contains("ngày mai") || lower.contains("chiều mai") || lower.contains("sáng mai")
                || lower.contains("tối mai") || Pattern.compile("\\bmai\\b").matcher(lower).find()) {
            targetDate = refDateTime.plusDays(1);
        } else if (lower.contains("ngày mốt") || lower.contains("hôm kia")) {
            targetDate = refDateTime.plusDays(2);
        } else if (lower.contains("tuần sau")) {
            targetDate = refDateTime.plusDays(7);
        } else if (lower.contains("hôm nay") || lower.contains("sáng nay") || lower.contains("chiều nay") || lower.contains("tối nay")) {
            targetDate = refDateTime;
        }

        // 4. Giờ giấc & Khoảng thời gian (Start Hour, End Hour, Duration)
        int targetHour = 15;
        int targetMinute = 0;
        int duration = 60;
        boolean hasExplicitHour = false;

        // Ưu tiên 1: Nhận diện khoảng giờ dạng "vào lúc 20 giờ đến 21 giờ", "1h đến 2h30p", "7h to 8h", "từ 7h đến 8h", "7h - 8h"
        Pattern rangePattern = Pattern.compile(
                "(?:(?:từ|tu|vào lúc|vao luc|lúc|luc|vào|vao|tầm|tam|khoảng|khoang)\\s*)?(\\d{1,2})(?:\\s*(?:h|giờ|gio)(?:\\s*(\\d{1,2})(?:p|ph|phút|phut)?)?|:(\\d{2}))?\\s*(?:to|đến|den|tới|toi|-)\\s*(?:(?:lúc|luc|vào|vao)\\s*)?(\\d{1,2})(?:\\s*(?:h|giờ|gio)(?:\\s*(\\d{1,2})(?:p|ph|phút|phut)?)?|:(\\d{2}))?");
        Matcher rangeMatcher = rangePattern.matcher(lower);

        if (rangeMatcher.find()) {
            hasExplicitHour = true;
            int startH = Integer.parseInt(rangeMatcher.group(1));
            int startM = 0;
            if (rangeMatcher.group(2) != null) {
                startM = Integer.parseInt(rangeMatcher.group(2));
            } else if (rangeMatcher.group(3) != null) {
                startM = Integer.parseInt(rangeMatcher.group(3));
            }

            int endH = Integer.parseInt(rangeMatcher.group(4));
            int endM = 0;
            if (rangeMatcher.group(5) != null) {
                endM = Integer.parseInt(rangeMatcher.group(5));
            } else if (rangeMatcher.group(6) != null) {
                endM = Integer.parseInt(rangeMatcher.group(6));
            }

            // Xử lý phân biệt sáng / chiều / tối
            if ((lower.contains("tối") || lower.contains("toi") || lower.contains("chiều") || lower.contains("chieu")) && startH < 12) {
                startH += 12;
                if (endH < 12)
                    endH += 12;
            } else if (startH >= 1 && startH <= 6 && !lower.contains("sáng") && !lower.contains("sang") && !lower.contains("am")) {
                // CẢI TIẾN: Giờ 1-6 không nói sáng/chiều thì mặc định hiểu là chiều/tối
                startH += 12;
                if (endH < 12) endH += 12;
            }

            targetHour = startH;
            targetMinute = startM;
            int totalStartMin = startH * 60 + startM;
            int totalEndMin = endH * 60 + endM;
            if (totalEndMin > totalStartMin) {
                duration = totalEndMin - totalStartMin;
            }
        } else {
            // Ưu tiên 2: Bóc tách thời lượng riêng nếu không có range
            Pattern durMinutePattern = Pattern.compile("(?:trong|khoảng|khoang|kéo dài|keo dai|tầm|tam)?\\s*(\\d+)\\s*(phút|phut|p)\\b");
            Matcher durMinuteMatcher = durMinutePattern.matcher(lower);
            if (durMinuteMatcher.find()) {
                duration = Integer.parseInt(durMinuteMatcher.group(1));
            } else if (lower.contains("tiếng rưỡi") || lower.contains("tieng ruoi") || lower.contains("1h30")) {
                duration = 90;
            } else if (lower.contains("nửa tiếng") || lower.contains("nua tieng") || lower.contains("30 phút") || lower.contains("30 phut")) {
                duration = 30;
            } else {
                Pattern durHourPattern = Pattern
                        .compile("(?:trong|khoảng|khoang|kéo dài|keo dai|tầm|tam)\\s*(\\d+)\\s*(?:tiếng|tieng|giờ|gio|h)\\b");
                Matcher durHourMatcher = durHourPattern.matcher(lower);
                if (durHourMatcher.find()) {
                    duration = Integer.parseInt(durHourMatcher.group(1)) * 60;
                } else {
                    Pattern standaloneHourPattern = Pattern.compile("(\\d+)\\s*(?:tiếng|tieng|giờ|gio)\\b");
                    Matcher standaloneHourMatcher = standaloneHourPattern.matcher(lower);
                    if (standaloneHourMatcher.find()) {
                        duration = Integer.parseInt(standaloneHourMatcher.group(1)) * 60;
                    }
                }
            }

            // Bóc tách mốc giờ bắt đầu đơn lẻ: "lúc 15h", "vào 7h", "15h", "vào lúc 20 giờ"
            String timeSearchText = lower.replaceAll("(?i)\\blần\\s*(?:thứ\\s*)?\\d+\\b", "");

            Pattern hourPattern = Pattern.compile(
                    "(?:(?:vào lúc|vao luc|lúc|luc|vào|vao|tầm|tam|khoảng|khoang)\\s+(\\d{1,2})(?:\\s*(?:h|giờ|gio)(?:\\s*(\\d{1,2}))?|:(\\d{2}))?|\\b(\\d{1,2})(?:\\s*(?:h|giờ|gio)(?:\\s*(\\d{1,2}))?|:(\\d{2})))(?:\\s*(?:sáng|sang|chiều|chieu|tối|toi))?");
            Matcher hourMatcher = hourPattern.matcher(timeSearchText);
            if (hourMatcher.find()) {
                hasExplicitHour = true;
                String matchedHourStr = hourMatcher.group(1) != null ? hourMatcher.group(1) : hourMatcher.group(4);
                targetHour = Integer.parseInt(matchedHourStr);
                String minuteStr = hourMatcher.group(2) != null ? hourMatcher.group(2) : (hourMatcher.group(3) != null ? hourMatcher.group(3) : (hourMatcher.group(5) != null ? hourMatcher.group(5) : hourMatcher.group(6)));
                if (minuteStr != null) {
                    try {
                        targetMinute = Integer.parseInt(minuteStr);
                    } catch (Exception ignored) {}
                }
                if ((lower.contains("chiều") || lower.contains("chieu") || lower.contains("tối") || lower.contains("toi")) && targetHour < 12) {
                    targetHour += 12;
                } else if (targetHour >= 1 && targetHour <= 6 && !lower.contains("sáng") && !lower.contains("sang") && !lower.contains("am")) {
                    // CẢI TIẾN: Giờ 1-6 tự động chuyển thành chiều nếu không có từ 'sáng'
                    targetHour += 12;
                }
            } else if (lower.contains("sáng") || lower.contains("sang")) {
                // Buổi sáng: phân loại thông minh
                if ("HEALTH".equals(categoryType)) {
                    targetHour = 6;
                    targetMinute = 30; // Thể dục / chạy bộ sáng sớm
                } else if ("URGENT".equals(priority)) {
                    targetHour = 8;
                    targetMinute = 0; // Việc khẩn cấp xử lý ngay đầu ngày
                } else if ("STUDY".equals(categoryType) || "WORK".equals(categoryType)) {
                    targetHour = 8;
                    targetMinute = 30; // Giờ vàng làm việc & học tập
                } else {
                    targetHour = 9;
                    targetMinute = 0;
                }
            } else if (lower.contains("chiều") || lower.contains("chieu")) {
                // Buổi chiều: phân loại thông minh
                if ("HEALTH".equals(categoryType)) {
                    targetHour = 17;
                    targetMinute = 30; // Tập gym, thể thao cuối chiều
                } else if ("URGENT".equals(priority)) {
                    targetHour = 13;
                    targetMinute = 30; // Việc gấp làm ngay đầu giờ chiều
                } else if ("ENTERTAINMENT".equals(categoryType)) {
                    targetHour = 16;
                    targetMinute = 0; // Giải trí, cà phê xả hơi
                } else {
                    targetHour = 14;
                    targetMinute = 0; // Công việc / học tập buổi chiều
                }
            } else if (lower.contains("tối") || lower.contains("toi")) {
                // Buổi tối: phân loại thông minh
                if ("ENTERTAINMENT".equals(categoryType)) {
                    targetHour = 20;
                    targetMinute = 0; // Xem phim, chơi game, thư giãn
                } else if ("STUDY".equals(categoryType)) {
                    targetHour = 19;
                    targetMinute = 30; // Tự học buổi tối
                } else {
                    targetHour = 19;
                    targetMinute = 0;
                }
            } else {
                // Không chỉ định mốc buổi: TỰ ĐỘNG LẬP LỊCH THÔNG MINH theo độ ưu tiên & thể loại
                if ("URGENT".equals(priority)) {
                    targetHour = 8;
                    targetMinute = 0; // KHẨN CẤP: Đặt ngay đầu ngày
                } else if ("HIGH".equals(priority)) {
                    targetHour = 9;
                    targetMinute = 0; // ƯU TIÊN CAO: Khung giờ vàng năng suất cao
                } else if ("HEALTH".equals(categoryType)) {
                    targetHour = 17;
                    targetMinute = 30; // SỨC KHỎE: Cuối chiều 17:30
                } else if ("ENTERTAINMENT".equals(categoryType)) {
                    targetHour = 19;
                    targetMinute = 30; // GIẢI TRÍ: Buổi tối 19:30
                } else if ("STUDY".equals(categoryType)) {
                    targetHour = 8;
                    targetMinute = 30; // HỌC TẬP: Buổi sáng 08:30
                } else if ("LOW".equals(priority)) {
                    targetHour = 16;
                    targetMinute = 0; // ƯU TIÊN THẤP: Cuối giờ chiều
                } else {
                    targetHour = 9;
                    targetMinute = 30; // CÔNG VIỆC TIÊU CHUẨN: 09:30
                }
            }
        }

        OffsetDateTime startTime = targetDate.withHour(Math.min(targetHour, 23)).withMinute(targetMinute).withSecond(0)
                .withNano(0);
        OffsetDateTime endTime = startTime.plusMinutes(duration);

        // 5. Làm sạch Tiêu đề hoàn toàn (Loại bỏ thứ, dải giờ, thời lượng, mốc giờ khỏi tên task)
        String cleanTitle = cleanTitle(normalized, isEnglish);

        if (cleanTitle == null || cleanTitle.isBlank() || "Việc".equalsIgnoreCase(cleanTitle)
                || "Công việc mới".equalsIgnoreCase(cleanTitle) || "New task".equalsIgnoreCase(cleanTitle)
                || "Alo".equalsIgnoreCase(cleanTitle)
                || "Alo alo".equalsIgnoreCase(cleanTitle) || cleanTitle.length() < 2) {
            return AiParseTaskResponse.builder()
                    .isValidTask(false)
                    .validationType("GREETING")
                    .validationMessage(isEnglish
                            ? "SmartTask AI could not identify a specific task yet. Enter or speak a task name (e.g. 'Study English vocabulary tomorrow at 8 PM' or 'Go running 30 minutes')."
                            : "SmartTask AI chưa nhận diện được công việc cụ thể. Bạn hãy nhập hoặc nói tên việc cần làm nhé (ví dụ: 'Học từ vựng tiếng Anh 8h tối mai' hoặc 'Chạy bộ 30 phút').")
                    .build();
        }

        return AiParseTaskResponse.builder()
                .isValidTask(true)
                .title(cleanTitle)
                .categoryType(categoryType)
                .startTime(startTime.format(ISO_FORMATTER))
                .endTime(endTime.format(ISO_FORMATTER))
                .estimatedDurationMinutes(duration)
                .priority(priority)
                .isFixedTime(hasExplicitHour)
                .formattedDateLabel(formatDateLabel(startTime, endTime, isEnglish))
                .note(isEnglish ? "Parsed automatically by SmartTask AI" : "Phân tích tự động bởi SmartTask AI")
                .hasConflict(false)
                .build();
    }

    /**
     * Làm sạch hoàn toàn tiêu đề công việc, loại bỏ các tiền tố mệnh lệnh và cụm ngày/giờ/thứ thừa
     */
    private String cleanTitle(String text, boolean isEnglish) {
        if (text == null || text.isBlank())
            return isEnglish ? "New task" : "Công việc mới";
        String clean = text;

        // 0. Chuẩn hóa từ số nói "một" -> "1"
        clean = clean.replaceAll("(?iU)\\b(?:một|mốt)\\b", "1");

        // 1. Loại bỏ các tiền tố mệnh lệnh
        clean = clean.replaceAll(
                "(?iU)^(?:hãy|hay)?\\s*(?:lặp|lap|lập|tao|tạo|lên|len|đặt|dat|xếp|xep|nhắc|nhac|sắp xếp|sap xep)\\s*(?:cho tôi|cho toi|cho em|cho mình|cho minh|tôi|toi|giúp tôi|giup toi)?\\s*(?:một|mot|1)?\\s*(?:lịch trình|lich trinh|công việc|cong viec|tác vụ|tac vu|lịch|lich|buổi|buoi)?\\s*",
                "");
        clean = clean.replaceAll("(?iU)^(nhắc tôi|nhac toi|nhắc em|nhac em|nhắc mình|nhac minh|hãy nhớ|hay nho|nhớ|nho|lên lịch|len lich|tạo lịch|tao lich|đặt lịch|dat lich|sắp xếp cho tôi|sap xep cho toi|sắp xếp|sap xep|làm ơn|lam on)\\s*", "");

        // 1.1 Loại bỏ số rác đứng trước "vào lúc", "lúc", "từ" (trừ trường hợp thứ 2, thứ 3... thứ 7)
        clean = clean.replaceAll("(?iU)(?<!(?:thứ|thu)\\s*)\\b\\d+\\s+(?=(?:vào lúc|vao luc|lúc|luc|từ|tu|đến|den|tới|toi|khoảng|khoang|tầm|tam)\\b)", "");
        clean = clean.replaceAll("(?iU)\\blần\\s*(?:thứ\\s*)?\\d+\\b", "");

        // 2. Loại bỏ dải giờ
        clean = clean.replaceAll(
                "(?iU)(?:(?:từ|tu|vào lúc|vao luc|lúc|luc|tầm|tam|khoảng|khoang)\\s*)?\\d{1,2}(?:\\s*(?:h|giờ|gio)(?:\\s*\\d{1,2}(?:p|ph|phút|phut)?)?|:\\d{2})?\\s*(?:to|đến|den|tới|toi|-)\\s*(?:(?:lúc|luc|vào|vao)\\s*)?\\d{1,2}(?:\\s*(?:h|giờ|gio)(?:\\s*\\d{1,2}(?:p|ph|phút|phut)?)?|:\\d{2})?(?:\\s*(?:sáng|sang|chiều|chieu|tối|toi))?",
                "");

        // 3. Loại bỏ mốc giờ đơn lẻ
        clean = clean.replaceAll(
                "(?iU)\\b(?:vào lúc|vao luc|lúc|luc|vào|vao|tầm|tam|khoảng|khoang)\\s*\\d{1,2}(?:\\s*(?:h|giờ|gio)(?:\\s*\\d{1,2}(?:p|ph|phút|phut)?)?|:\\d{2})?(?:\\s*(?:sáng|sang|chiều|chieu|tối|toi))?\\b",
                "");
        clean = clean.replaceAll("(?iU)\\b\\d{1,2}\\s*(?:h|giờ|gio)(?:\\s*\\d{1,2}(?:p|ph|phút|phut)?)?\\b", "");

        // 4. Loại bỏ thời lượng
        clean = clean.replaceAll("(?iU)\\b(?:trong|khoảng|khoang|kéo dài|keo dai|tầm|tam)?\\s*\\d+\\s*(?:phút|phut|p|tiếng|tieng|giờ|gio)(?:\\s*(?:rưỡi|ruoi|30))?\\b", "");
        clean = clean.replaceAll("(?iU)\\b(?:khoảng|khoang|tầm|tam)?\\s*(?:\\d+\\s*)?(?:tiếng rưỡi|tieng ruoi|nửa tiếng|nua tieng)\\b", "");
        clean = clean.replaceAll("(?iU)\\b(?:khoảng|khoang|tầm|tam)\\s+(?:rưỡi|ruoi)\\b", "");
        clean = clean.replaceAll("(?iU)\\b(?:rưỡi|ruoi)\\b", "");

        // 5. Loại bỏ ngày cụ thể & từ chỉ ngày (chỉ xóa khi đứng với cấu trúc thời gian)
        clean = clean.replaceAll("(?iU)\\b(?:vào\\s*|vao\\s*)?(?:ngày|ngay)\\s*\\d{1,2}(?:[/\\-]\\d{1,2})?(?:[/\\-]\\d{4})?\\b", "");
        clean = clean.replaceAll("(?iU)\\b(?:vào\\s*|vao\\s*)?(?:ngày|ngay)\\s*\\d{1,2}\\s*(?:tháng|thang)\\s*\\d{1,2}\\b", "");
        clean = clean.replaceAll("(?iU)\\b(ngày hôm sau|ngay hom sau|hôm sau|hom sau)\\b", "");

        // 6. Loại bỏ thứ trong tuần
        clean = clean.replaceAll(
                "(?iU)(?:\\b|(?<=\\s|^))((?:thứ|thu)\\s*(?:hai|ba|tư|tu|bốn|bon|năm|nam|sáu|sau|bảy|bay|[2-7])|(?:chủ|chu)\\s*(?:nhật|nhat)|cn|t[2-7])(?:\\b|(?=\\s|$))",
                "");
        clean = clean.replaceAll("(?iU)\\b(?:thứ|thu)\\b", "");

        // 7. Loại bỏ từ chỉ mốc thời gian tương đối & buổi
        clean = clean.replaceAll(
                "(?iU)\\b(hôm nay|hom nay|hôm qua|hom qua|ngày mai|ngay mai|ngày mốt|ngay mot|ngày kia|ngay kia|hôm kia|hom kia|tuần này|tuan nay|tuần sau|tuan sau|tháng này|thang nay|tháng sau|thang sau|mai)\\b",
                "");
        clean = clean.replaceAll(
                "(?iU)\\b(sáng nay|sang nay|chiều nay|chieu nay|tối nay|toi nay|sáng mai|sang mai|chiều mai|chieu mai|tối mai|toi mai|sáng|sang|chiều|chieu|tối|toi|trưa|trua|đêm|dem)\\b",
                "");

        // 8. Loại bỏ độ ưu tiên
        clean = clean.replaceAll("(?iU)\\b(ưu tiên|uu tien)\\s*(?:cao|thấp|thap|trung bình|trung binh|khẩn cấp|khan cap)\\b", "");
        clean = clean.replaceAll("(?iU)\\b(khẩn cấp|khan cap|quan trọng|quan trong|rất quan trọng|rat quan trong|gấp|gap)\\b", "");

        // 9. Dọn sạch các từ nối còn sót và dấu câu thừa
        clean = clean.replaceAll("(?iU)\\b(vào lúc|vao luc|vào|vao|lúc|luc|từ|tu|đến|den|tới|toi|khoảng|khoang|tầm|tam)\\b", "");
        clean = clean.replaceAll("(?iU)^(?:sau đó|sau do|tiếp theo|tiep theo|tiếp đến|tiep den|kế tiếp|ke tiep|xong rồi|xong roi|xong thì|xong thi|rồi|roi|xong|tiếp|và|va|với|voi)\\s+", "");
        clean = clean.replaceAll("[\\.,;:!\\?~\\-_]+$", "").trim();
        clean = clean.replaceAll("^[\\.,;:!\\?~\\-_]+", "").trim();
        clean = clean.replaceAll("(?iU)^(?:sau đó|sau do|tiếp theo|tiep theo|tiếp đến|tiep den|kế tiếp|ke tiep|xong rồi|xong roi|xong thì|xong thi|rồi|roi|xong|tiếp|và|va|với|voi)\\s+", "");
        clean = clean.replaceAll("\\s+", " ").trim();

        if (clean.length() > 1) {
            clean = clean.substring(0, 1).toUpperCase() + clean.substring(1);
        } else if (clean.isEmpty()) {
            clean = isEnglish ? "New task" : "Công việc mới";
        }
        return clean;
    }

    private String normalizeAiCategory(String value) {
        String normalized = value != null ? value.trim().toUpperCase(Locale.ROOT) : "";
        return Set.of("WORK", "STUDY", "HEALTH", "ENTERTAINMENT").contains(normalized) ? normalized : "WORK";
    }

    private String normalizeAiPriority(String value) {
        String normalized = value != null ? value.trim().toUpperCase(Locale.ROOT) : "";
        return Set.of("LOW", "MEDIUM", "HIGH", "URGENT").contains(normalized) ? normalized : "MEDIUM";
    }

    private String limitText(String value, int maxLength) {
        if (value == null) {
            return "";
        }
        String trimmed = value.trim();
        return trimmed.length() <= maxLength ? trimmed : trimmed.substring(0, maxLength);
    }

    /**
     * Kiểm tra xung đột với các TimeBlock đã có trong DB và đề xuất giờ trống tiếp theo
     */
    private void checkAndResolveConflicts(AiParseTaskResponse response, Long userId, boolean isEnglish) {
        if (response == null || response.getStartTime() == null || userId == null)
            return;

        try {
            OffsetDateTime start = OffsetDateTime.parse(response.getStartTime());
            OffsetDateTime end = OffsetDateTime.parse(response.getEndTime());

            // Lấy các timeblocks đang hoạt động trong khoảng +- 2 ngày
            OffsetDateTime windowStart = start.minusDays(2);
            OffsetDateTime windowEnd = end.plusDays(2);

            List<KhoiThoiGian> existingBlocks = new ArrayList<>(timeBlockRepository
                    .findByUserIdAndStartTimeBetween(userId, windowStart, windowEnd)
                    .stream()
                    .filter(this::isActiveTimeBlock)
                    .toList());

            CaiDatNguoiDung userPref = userPreferenceRepository.findByUserId(userId).orElse(null);
            int bufferMinutes = (userPref != null && userPref.getBufferMinutes() != null
                    && userPref.getBufferMinutes() >= 0 && userPref.getBufferMinutes() <= 120)
                    ? userPref.getBufferMinutes()
                    : 15;
            LocalTime workStart = (userPref != null && userPref.getWorkStartTime() != null)
                    ? userPref.getWorkStartTime()
                    : LocalTime.of(8, 0);
            LocalTime workEnd = (userPref != null && userPref.getWorkEndTime() != null)
                    ? userPref.getWorkEndTime()
                    : LocalTime.of(20, 0);
            if (!workEnd.isAfter(workStart)) {
                workStart = LocalTime.of(8, 0);
                workEnd = LocalTime.of(20, 0);
            }

            Set<Long> blockedTaskIds = collectLockedOrAiBlockedTaskIds(existingBlocks, userId);
            if (!existingBlocks.isEmpty()) {
                existingBlocks.sort(Comparator.comparing(KhoiThoiGian::getStartTime));

                for (KhoiThoiGian b : existingBlocks) {
                    if (b.getStartTime() != null && b.getEndTime() != null) {
                        // CẢI TIẾN: Dùng toInstant() để so sánh chuẩn xác tuyệt đối bất kể offset
                        if (start.toInstant().isBefore(b.getEndTime().toInstant())
                                && end.toInstant().isAfter(b.getStartTime().toInstant())) {
                            String conflictTitle = blockedTaskIds.contains(b.getId())
                                    ? (isEnglish ? "Private schedule" : "Lịch trình riêng tư")
                                    : b.getTitle();
                            response.setHasConflict(true);
                            response.setConflictingTaskTitle(conflictTitle);

                            // Chuyển đổi múi giờ sang GMT+7 chuẩn để hiển thị cho người dùng
                            OffsetDateTime bStartVn = b.getStartTime().atZoneSameInstant(VIETNAM_ZONE).toOffsetDateTime();
                            OffsetDateTime bEndVn = b.getEndTime().atZoneSameInstant(VIETNAM_ZONE).toOffsetDateTime();

                            String bStartStr = bStartVn.format(DateTimeFormatter.ofPattern("HH:mm"));
                            String bEndStr = bEndVn.format(DateTimeFormatter.ofPattern("HH:mm"));

                            int dur = response.getEstimatedDurationMinutes() != null
                                    ? response.getEstimatedDurationMinutes()
                                    : 60;

                            // Tìm khung giờ trống tiếp theo hợp lệ (tôn trọng giờ làm việc + thời gian đệm cá nhân)
                            OffsetDateTime altStart = findNextAvailableFreeSlot(
                                    existingBlocks,
                                    ScheduleSlotOptimizer.snapUp(bEndVn.plusMinutes(bufferMinutes)),
                                    dur,
                                    workStart,
                                    workEnd,
                                    bufferMinutes);
                            OffsetDateTime altEnd = altStart.plusMinutes(dur);

                            String altStartStr = altStart.format(DateTimeFormatter.ofPattern("HH:mm"));
                            String altEndStr = altEnd.format(DateTimeFormatter.ofPattern("HH:mm"));

                            response.setConflictMessage(isEnglish
                                    ? String.format(
                                            "Overlaps with %s (%s–%s). Suggested open slot: %s–%s.",
                                            conflictTitle, bStartStr, bEndStr, altStartStr, altEndStr)
                                    : String.format(
                                            "Trùng với %s (%s–%s). Hệ thống đề xuất dời sang giờ trống: %s–%s.",
                                            conflictTitle, bStartStr, bEndStr, altStartStr, altEndStr));

                            response.setSuggestedAlternativeStartTime(altStart.format(ISO_FORMATTER));
                            response.setSuggestedAlternativeEndTime(altEnd.format(ISO_FORMATTER));
                            break;
                        }
                    }
                }
            }

            // Kiểm tra gợi ý cảnh báo thời gian đặc biệt (sớm trước 6h sáng hoặc sau 22h khuya)
            OffsetDateTime startVn = start.atZoneSameInstant(VIETNAM_ZONE).toOffsetDateTime();
            OffsetDateTime endVn = end.atZoneSameInstant(VIETNAM_ZONE).toOffsetDateTime();
            int endH = endVn.getHour();
            int endM = endVn.getMinute();
            int startH = startVn.getHour();

            String warningNote = null;
            if (startH < 5) {
                warningNote = isEnglish
                        ? "This schedule starts very early (before 05:00)."
                        : "Lịch diễn ra vào sáng rất sớm (trước 05:00 sáng).";
            } else if (endH > 22 || (endH == 22 && endM > 30)) {
                warningNote = isEnglish
                        ? "This schedule runs late at night (after 22:30). Remember to get enough rest."
                        : "Lịch kết thúc khá muộn (sau 22:00 đêm). Bạn nhớ dành thời gian nghỉ ngơi nhé.";
            }

            if (warningNote != null) {
                if (response.getNote() == null || response.getNote().isBlank()) {
                    response.setNote(warningNote);
                } else if (!response.getNote().contains(warningNote)) {
                    response.setNote(response.getNote() + " · " + warningNote);
                }
            }
        } catch (Exception e) {
            log.warn("Loi kiem tra xung dot lich: {}", e.getMessage());
        }
    }

    /**
     * Tìm khung giờ trống kế tiếp tôn trọng giờ làm việc & thời gian đệm cá nhân (tránh nghỉ trưa 12:00 - 13:00)
     */
    private OffsetDateTime findNextAvailableFreeSlot(
            List<KhoiThoiGian> existingBlocks,
            OffsetDateTime candidateStart,
            int durationMinutes,
            LocalTime workStart,
            LocalTime workEnd,
            int bufferMinutes) {
        OffsetDateTime candidate = ScheduleSlotOptimizer.snapUp(
                candidateStart.atZoneSameInstant(VIETNAM_ZONE).toOffsetDateTime());
        LocalTime effectiveWorkEnd = workEnd.isBefore(LocalTime.of(20, 0)) ? LocalTime.of(20, 0) : workEnd;

        // Nếu sớm hơn giờ bắt đầu làm việc, nâng lên workStart
        if (candidate.toLocalTime().isBefore(workStart)) {
            candidate = candidate.withHour(workStart.getHour()).withMinute(workStart.getMinute());
        }

        // Đảm bảo không rơi vào giờ nghỉ trưa (12:00 - 13:00)
        int h = candidate.getHour();
        if (h >= 12 && h < 13) {
            candidate = candidate.withHour(13).withMinute(0);
        }

        // Lặp kiểm tra xem candidate có bị trùng với block nào khác không
        boolean hasConflict = true;
        int maxAttempts = 20;
        while (hasConflict && maxAttempts-- > 0) {
            hasConflict = false;
            OffsetDateTime candidateEnd = candidate.plusMinutes(durationMinutes);

            // Nếu vượt quá khung giờ cuối ngày, chuyển sang sáng hôm sau lúc workStart
            OffsetDateTime dayLimit = candidate.withHour(effectiveWorkEnd.getHour()).withMinute(effectiveWorkEnd.getMinute());
            if (candidateEnd.isAfter(dayLimit)) {
                candidate = candidate.plusDays(1).withHour(workStart.getHour()).withMinute(workStart.getMinute());
                candidateEnd = candidate.plusMinutes(durationMinutes);
            }

            // Nếu rơi vào nghỉ trưa 12:00 - 13:00
            if ((candidate.getHour() < 13 && candidateEnd.getHour() > 12) || (candidate.getHour() == 12)) {
                candidate = candidate.withHour(13).withMinute(0);
                candidateEnd = candidate.plusMinutes(durationMinutes);
            }

            if (existingBlocks != null) {
                for (KhoiThoiGian b : existingBlocks) {
                    if (b.getStartTime() != null && b.getEndTime() != null) {
                        OffsetDateTime bStartVn = b.getStartTime().atZoneSameInstant(VIETNAM_ZONE).toOffsetDateTime();
                        OffsetDateTime bEndVn = b.getEndTime().atZoneSameInstant(VIETNAM_ZONE).toOffsetDateTime();

                        if (candidate.isBefore(bEndVn) && candidateEnd.isAfter(bStartVn)) {
                            // Bị trùng! Dời candidate sang sau khi block b kết thúc + bufferMinutes (làm tròn mốc 5 phút)
                            candidate = ScheduleSlotOptimizer.snapUp(bEndVn.plusMinutes(bufferMinutes));
                            hasConflict = true;
                            break;
                        }
                    }
                }
            }
        }

        return candidate;
    }

    private Set<Long> collectLockedOrAiBlockedTaskIds(List<KhoiThoiGian> blocks, Long userId) {
        if (blocks == null || blocks.isEmpty()) {
            return Set.of();
        }
        Set<Long> blockedWsIds = workspaceRepository.findByUserIdOrderByIdAsc(userId).stream()
                .filter(ws -> Boolean.FALSE.equals(ws.getAiAllowed()))
                .map(KhongGianLamViec::getId)
                .collect(Collectors.toSet());
        List<Long> linkedTaskIds = blocks.stream()
                .map(KhoiThoiGian::getTaskId)
                .filter(Objects::nonNull)
                .distinct()
                .toList();
        Map<Long, CongViec> tasksById = linkedTaskIds.isEmpty()
                ? Map.of()
                : taskRepository.findByIdInAndUserId(linkedTaskIds, userId).stream()
                        .collect(Collectors.toMap(CongViec::getId, t -> t, (a, b) -> a));
        Set<Long> maskedBlockIds = new HashSet<>();
        for (KhoiThoiGian block : blocks) {
            if (block.getId() == null) continue;
            if (Boolean.TRUE.equals(block.getIsLocked())) {
                maskedBlockIds.add(block.getId());
                continue;
            }
            CongViec linked = block.getTaskId() != null ? tasksById.get(block.getTaskId()) : null;
            if (linked != null && (Boolean.TRUE.equals(linked.getIsLocked())
                    || (linked.getWorkspaceId() != null && blockedWsIds.contains(linked.getWorkspaceId())))) {
                maskedBlockIds.add(block.getId());
            }
        }
        return maskedBlockIds;
    }

    private OffsetDateTime parseReferenceDateTime(String clientDateTime) {
        if (clientDateTime != null && !clientDateTime.isBlank()) {
            String trimmed = clientDateTime.trim();
            try {
                return OffsetDateTime.parse(trimmed).atZoneSameInstant(VIETNAM_ZONE).toOffsetDateTime();
            } catch (Exception ignored) {
            }
            try {
                return LocalDateTime.parse(trimmed).atZone(VIETNAM_ZONE).toOffsetDateTime();
            } catch (Exception ignored) {
            }
            try {
                return Instant.parse(trimmed).atZone(VIETNAM_ZONE).toOffsetDateTime();
            } catch (Exception ignored) {
            }
        }
        return OffsetDateTime.now(VIETNAM_ZONE);
    }

    private OffsetDateTime parseIsoDateTimeOrFallback(String str, OffsetDateTime fallback) {
        if (str != null && !str.isBlank()) {
            String trimmed = str.trim();
            try {
                return OffsetDateTime.parse(trimmed).atZoneSameInstant(VIETNAM_ZONE).toOffsetDateTime();
            } catch (Exception ignored) {
            }
            try {
                return LocalDateTime.parse(trimmed).atZone(VIETNAM_ZONE).toOffsetDateTime();
            } catch (Exception ignored) {
            }
            try {
                return Instant.parse(trimmed).atZone(VIETNAM_ZONE).toOffsetDateTime();
            } catch (Exception ignored) {
            }
        }
        return fallback;
    }

    private String formatDateLabel(OffsetDateTime start, OffsetDateTime end, boolean isEnglish) {
        String startH = start.format(DateTimeFormatter.ofPattern("HH:mm"));
        String endH = end.format(DateTimeFormatter.ofPattern("HH:mm"));
        if (isEnglish) {
            String dayDate = start.format(DateTimeFormatter.ofPattern("EEE, MMM d", Locale.ENGLISH));
            return String.format("%s · %s–%s", dayDate, startH, endH);
        }
        String dayOfWeek = getVietnameseDayOfWeek(start.getDayOfWeek());
        String date = start.format(DateTimeFormatter.ofPattern("dd/MM"));
        return String.format("%s, %s · %s–%s", dayOfWeek, date, startH, endH);
    }

    private String getVietnameseDayOfWeek(DayOfWeek day) {
        switch (day) {
            case MONDAY:
                return "Thứ Hai";
            case TUESDAY:
                return "Thứ Ba";
            case WEDNESDAY:
                return "Thứ Tư";
            case THURSDAY:
                return "Thứ Năm";
            case FRIDAY:
                return "Thứ Sáu";
            case SATURDAY:
                return "Thứ Bảy";
            case SUNDAY:
                return "Chủ Nhật";
            default:
                return "Hôm nay";
        }
    }

    private String buildWeekCalendarReference(OffsetDateTime refDateTime, boolean isEnglish) {
        StringBuilder sb = new StringBuilder();
        int currentDowVal = refDateTime.getDayOfWeek().getValue(); // 1 = Monday ... 7 = Sunday
        OffsetDateTime monday = refDateTime.minusDays(currentDowVal - 1);

        DateTimeFormatter dtf = DateTimeFormatter.ofPattern("dd/MM/yyyy");
        DateTimeFormatter isoDate = DateTimeFormatter.ofPattern("yyyy-MM-dd");

        for (int i = 0; i < 7; i++) {
            OffsetDateTime day = monday.plusDays(i);
            DayOfWeek dow = day.getDayOfWeek();
            String dowLabel = isEnglish
                    ? dow.getDisplayName(java.time.format.TextStyle.FULL, Locale.ENGLISH)
                    : getVietnameseDayOfWeek(dow);
            String status;
            if (i + 1 < currentDowVal) {
                status = isEnglish ? "[PAST this week]" : "[ĐÃ QUA trong tuần này]";
            } else if (i + 1 == currentDowVal) {
                status = isEnglish ? "[TODAY]" : "[HÔM NAY]";
            } else {
                status = isEnglish ? "[UPCOMING this week]" : "[SẮP TỚI trong tuần này]";
            }
            sb.append(String.format("   • %s (%s): %s %s\n",
                    dowLabel, dtf.format(day), isoDate.format(day), status));
        }
        return sb.toString().trim();
    }

    @Override
    public List<SubtaskDto> breakdownTask(Long userId, Long taskId) {
        long startTime = System.currentTimeMillis();
        CongViec task = taskRepository.findById(taskId)
                .filter(item -> canAccessTask(userId, item))
                .orElseThrow(() -> new com.taskmanager.exception.ResourceNotFoundException("Không tìm thấy công việc #" + taskId));
        if (Boolean.TRUE.equals(task.getIsLocked())) {
            throw new AccessDeniedException("Không thể dùng AI phân rã công việc đang khóa riêng tư.");
        }
        if (task.getWorkspaceId() != null) {
            KhongGianLamViec ws = workspaceRepository.findById(task.getWorkspaceId()).orElse(null);
            if (ws != null && Boolean.FALSE.equals(ws.getAiAllowed())) {
                throw new AccessDeniedException("Không gian này đang tắt quyền trợ lý AI để bảo vệ dữ liệu riêng tư.");
            }
        }
        int existingSubtaskCount = subtaskRepository.findByTaskIdOrderByOrderIndexAsc(taskId).size();
        boolean isEnglish = isEnglishRequest(userId, null);

        String prompt = isEnglish
                ? String.format("Task: '%s'. Description: '%s'. Estimated duration: %d minutes.",
                        task.getTitle(), task.getDescription() != null ? task.getDescription() : "",
                        task.getEstimatedDurationMinutes() != null ? task.getEstimatedDurationMinutes() : 60)
                : String.format("Công việc: '%s'. Mô tả: '%s'. Thời lượng dự kiến: %d phút.",
                        task.getTitle(), task.getDescription() != null ? task.getDescription() : "",
                        task.getEstimatedDurationMinutes() != null ? task.getEstimatedDurationMinutes() : 60);

        String systemInstruction = isEnglish
                ? "Role: You are SmartTask AI Productivity & Task Breakdown Expert.\n"
                        + "Task: Break the user's task into 3 to 5 sequential, actionable, realistic subtasks.\n"
                        + "Each item must have: 'title' (concise action step starting with an English action verb, even if the input task is in Vietnamese) and 'durationMinutes' (10 to 45).\n"
                        + "Return ONLY JSON:\n"
                        + "{\n"
                        + "  \"subtasks\": [\n"
                        + "     {\"title\": \"string\", \"durationMinutes\": number}\n"
                        + "  ]\n"
                        + "}"
                : "Vai trò: Bạn là Chuyên gia Quản lý Năng suất và Phân rã Công việc SmartTask AI.\n"
                        + "Nhiệm vụ: Hãy phân tích công việc của người dùng và chia nhỏ nó thành 3 đến 5 bước công việc con (subtasks) tuần tự, khả thi, rõ ràng.\n"
                        + "Mỗi bước phải có: 'title' (tiêu đề hành động ngắn gọn, bắt đầu bằng động từ tiếng Việt) và 'durationMinutes' (thời lượng phút ước tính cho bước đó, từ 10 đến 45 phút).\n"
                        + "Định dạng JSON trả về bắt buộc:\n"
                        + "{\n"
                        + "  \"subtasks\": [\n"
                        + "     {\"title\": \"string\", \"durationMinutes\": number}\n"
                        + "  ]\n"
                        + "}";

        List<SubtaskDto> result = new ArrayList<>();
        String rawResponse = null;

        if (geminiApiClient.isConfigured()) {
            Optional<String> geminiResult = geminiApiClient.generateJsonResponse(
                    GeminiApiClient.AiTask.BREAKDOWN, systemInstruction, prompt);
            if (geminiResult.isPresent()) {
                rawResponse = geminiResult.get().trim();
                try {
                    String cleanJson = rawResponse;
                    if (cleanJson.startsWith("```json")) cleanJson = cleanJson.substring(7);
                    if (cleanJson.startsWith("```")) cleanJson = cleanJson.substring(3);
                    if (cleanJson.endsWith("```")) cleanJson = cleanJson.substring(0, cleanJson.length() - 3);
                    cleanJson = cleanJson.trim();

                    JsonNode root = objectMapper.readTree(cleanJson);
                    JsonNode array = root.path("subtasks");
                    if (array.isArray() && !array.isEmpty()) {
                        int order = existingSubtaskCount;
                        List<CongViecCon> toSave = new ArrayList<>();
                        int subtaskLimit = Math.min(array.size(), MAX_AI_SUBTASKS);
                        for (int subtaskIndex = 0; subtaskIndex < subtaskLimit; subtaskIndex++) {
                            JsonNode n = array.get(subtaskIndex);
                            String stTitle = n.path("title").asString("").trim();
                            int dur = n.path("durationMinutes").asInt(15);
                            if (!stTitle.isEmpty() && stTitle.length() <= 255 && dur >= 1 && dur <= 1440) {
                                toSave.add(CongViecCon.builder()
                                        .taskId(taskId)
                                        .title(stTitle)
                                        .isCompleted(false)
                                        .durationMinutes(dur)
                                        .orderIndex(order++)
                                        .build());
                            }
                        }
                        if (!toSave.isEmpty()) {
                            for (CongViecCon saved : subtaskRepository.saveAll(toSave)) {
                                result.add(SubtaskDto.builder()
                                        .id(saved.getId())
                                        .taskId(taskId)
                                        .title(saved.getTitle())
                                        .isCompleted(saved.getIsCompleted())
                                        .durationMinutes(saved.getDurationMinutes())
                                        .orderIndex(saved.getOrderIndex())
                                        .createdAt(saved.getCreatedAt())
                                        .build());
                            }
                        }
                    }
                } catch (Exception e) {
                    log.warn("Loi phan tich JSON subtasks tu Gemini ({}).", e.getClass().getSimpleName());
                }
            }
        }

        // Heuristic fallback if Gemini is offline or didn't return valid subtasks
        if (result.isEmpty()) {
            log.info("Su dung Heuristic Subtask Breakdown cho task #{}", task.getId());
            List<String> defaultTitles;
            String lower = task.getTitle().toLowerCase();
            if (lower.contains("ôn") || lower.contains("thi") || lower.contains("học") || lower.contains("bài")
                    || lower.contains("study") || lower.contains("exam") || lower.contains("review")) {
                defaultTitles = isEnglish
                        ? List.of(
                                "Review core concepts and summarize key points",
                                "Work through practice exercises and sample questions",
                                "Take a timed mock practice test",
                                "Note mistakes and areas to reinforce"
                        )
                        : List.of(
                                "Đọc lại lý thuyết & tổng hợp đề cương trọng tâm",
                                "Làm bài tập ví dụ và các dạng câu hỏi mẫu",
                                "Tự bấm giờ giải đề thi thử",
                                "Ghi chú lại các lỗi sai cần khắc phục"
                        );
            } else if (lower.contains("đồ án") || lower.contains("báo cáo") || lower.contains("nghiên cứu")
                    || lower.contains("project") || lower.contains("report") || lower.contains("research")) {
                defaultTitles = isEnglish
                        ? List.of(
                                "Define goals and outline the structure",
                                "Gather references and supporting data",
                                "Draft the core content and implementation",
                                "Proofread, format, and run final review"
                        )
                        : List.of(
                                "Xác định mục tiêu & lập dàn ý chi tiết",
                                "Thu thập tài liệu và số liệu tham khảo",
                                "Thực hiện nội dung cốt lõi và lập trình/viết bản thảo",
                                "Kiểm tra, định dạng lại văn bản và tổng duyệt"
                        );
            } else {
                defaultTitles = isEnglish
                        ? List.of(
                                "Prepare required materials and tools",
                                "Execute the main action steps",
                                "Review quality and finalize outcomes"
                        )
                        : List.of(
                                "Chuẩn bị tài liệu & công cụ cần thiết",
                                "Tiến hành thực hiện các bước chính",
                                "Kiểm tra chất lượng và hoàn thiện kết quả"
                        );
            }

            int stepDur = Math.max((task.getEstimatedDurationMinutes() != null ? task.getEstimatedDurationMinutes() : 60) / defaultTitles.size(), 15);
            int order = existingSubtaskCount;
            List<CongViecCon> fallbackToSave = new ArrayList<>();
            for (String title : defaultTitles) {
                fallbackToSave.add(CongViecCon.builder()
                        .taskId(taskId)
                        .title(title)
                        .isCompleted(false)
                        .durationMinutes(stepDur)
                        .orderIndex(order++)
                        .build());
            }
            for (CongViecCon saved : subtaskRepository.saveAll(fallbackToSave)) {
                result.add(SubtaskDto.builder()
                        .id(saved.getId())
                        .taskId(taskId)
                        .title(saved.getTitle())
                        .isCompleted(saved.getIsCompleted())
                        .durationMinutes(saved.getDurationMinutes())
                        .orderIndex(saved.getOrderIndex())
                        .createdAt(saved.getCreatedAt())
                        .build());
            }
        }

        // Log to nhatkyai with full structured subtasks & estimated tokens
        aiMemoryService.recordLog(
                userId,
                "TASK_BREAKDOWN",
                "Phân rã công việc #" + taskId + ": " + task.getTitle(),
                Map.of("taskId", taskId, "title", task.getTitle(), "subtasks", result),
                "SUCCESS",
                System.currentTimeMillis() - startTime
        );

        return result;
    }

    private boolean canAccessTask(Long userId, CongViec task) {
        if (task.getWorkspaceId() != null) {
            KhongGianLamViec ws = workspaceRepository.findById(task.getWorkspaceId()).orElse(null);
            if (ws != null && "TEAM".equalsIgnoreCase(ws.getWorkspaceType())) {
                return Objects.equals(ws.getUserId(), userId)
                        || teamMemberRepository.existsByWorkspaceIdAndUserId(ws.getId(), userId);
            }
        }
        if (Objects.equals(task.getUserId(), userId)) {
            return true;
        }
        if (scheduleShareRepository != null && task.getId() != null) {
            return scheduleShareRepository.findByTaskIdAndInviteeId(task.getId(), userId)
                    .map(share -> "ACCEPTED".equalsIgnoreCase(share.getStatus())
                            && "EDITOR".equalsIgnoreCase(share.getPermission()))
                    .orElse(false);
        }
        return false;
    }

    @Override
    @Transactional
    public List<SubtaskDto> breakdownTaskByPrompt(Long userId, com.taskmanager.dto.request.AiBreakdownRequest request) {
        if (request == null) {
            throw new IllegalArgumentException("Dữ liệu phân rã công việc không hợp lệ.");
        }
        if (request.getTaskId() != null && request.getTaskId() > 0) {
            return breakdownTask(userId, request.getTaskId());
        }

        long startTime = System.currentTimeMillis();
        String title = request.getTitle() != null ? request.getTitle().trim() : "Công việc mới";
        String description = request.getDescription() != null ? request.getDescription().trim() : "";
        if (title.length() > 255 || description.length() > 4000) {
            throw new IllegalArgumentException("Tiêu đề tối đa 255 ký tự, mô tả tối đa 4.000 ký tự.");
        }
        if (request.getDurationMinutes() != null
                && (request.getDurationMinutes() < 1 || request.getDurationMinutes() > 1440)) {
            throw new IllegalArgumentException("Thời lượng ước tính phải từ 1 đến 1.440 phút.");
        }
        int estimatedDuration = request.getDurationMinutes() != null ? request.getDurationMinutes() : 60;
        boolean isEnglish = isEnglishRequest(userId, request.getLanguage());

        String prompt = isEnglish
                ? String.format("Task: '%s'. Description: '%s'. Estimated duration: %d minutes.",
                        title, description, estimatedDuration)
                : String.format("Công việc: '%s'. Mô tả: '%s'. Thời lượng dự kiến: %d phút.",
                        title, description, estimatedDuration);

        String systemInstruction = isEnglish
                ? "Role: You are SmartTask AI Productivity & Task Breakdown Expert.\n"
                        + "Task: Break the user's task into 3 to 5 sequential, actionable, realistic subtasks.\n"
                        + "Each item must have: 'title' (concise action step starting with an English action verb, even if the input task is in Vietnamese) and 'durationMinutes' (10 to 45).\n"
                        + "Return ONLY JSON:\n"
                        + "{\n"
                        + "  \"subtasks\": [\n"
                        + "     {\"title\": \"string\", \"durationMinutes\": number}\n"
                        + "  ]\n"
                        + "}"
                : "Vai trò: Bạn là Chuyên gia Quản lý Năng suất và Phân rã Công việc SmartTask AI.\n"
                        + "Nhiệm vụ: Hãy phân tích công việc của người dùng và chia nhỏ nó thành 3 đến 5 bước công việc con (subtasks) tuần tự, khả thi, rõ ràng.\n"
                        + "Mỗi bước phải có: 'title' (tiêu đề hành động ngắn gọn, bắt đầu bằng động từ tiếng Việt) và 'durationMinutes' (thời lượng phút ước tính cho bước đó, từ 10 đến 45 phút).\n"
                        + "Định dạng JSON trả về bắt buộc:\n"
                        + "{\n"
                        + "  \"subtasks\": [\n"
                        + "     {\"title\": \"string\", \"durationMinutes\": number}\n"
                        + "  ]\n"
                        + "}";

        List<SubtaskDto> result = new ArrayList<>();
        String rawResponse = null;

        if (geminiApiClient.isConfigured()) {
            Optional<String> geminiResult = geminiApiClient.generateJsonResponse(
                    GeminiApiClient.AiTask.BREAKDOWN, systemInstruction, prompt);
            if (geminiResult.isPresent()) {
                rawResponse = geminiResult.get().trim();
                try {
                    String cleanJson = rawResponse;
                    if (cleanJson.startsWith("```json")) cleanJson = cleanJson.substring(7);
                    if (cleanJson.startsWith("```")) cleanJson = cleanJson.substring(3);
                    if (cleanJson.endsWith("```")) cleanJson = cleanJson.substring(0, cleanJson.length() - 3);
                    cleanJson = cleanJson.trim();

                    JsonNode root = objectMapper.readTree(cleanJson);
                    JsonNode array = root.path("subtasks");
                    if (array.isArray() && !array.isEmpty()) {
                        int order = 0;
                        long fakeId = -System.currentTimeMillis();
                        int subtaskLimit = Math.min(array.size(), MAX_AI_SUBTASKS);
                        for (int subtaskIndex = 0; subtaskIndex < subtaskLimit; subtaskIndex++) {
                            JsonNode n = array.get(subtaskIndex);
                            String stTitle = n.path("title").asString("").trim();
                            int dur = n.path("durationMinutes").asInt(15);
                            if (!stTitle.isEmpty() && stTitle.length() <= 255 && dur >= 1 && dur <= 1440) {
                                result.add(SubtaskDto.builder()
                                        .id(fakeId--)
                                        .taskId(0L)
                                        .title(stTitle)
                                        .isCompleted(false)
                                        .durationMinutes(dur)
                                        .orderIndex(order++)
                                        .createdAt(OffsetDateTime.now())
                                        .build());
                            }
                        }
                    }
                } catch (Exception e) {
                    log.warn("Loi phan tich JSON subtasks tu Gemini cho preview ({}).", e.getClass().getSimpleName());
                }
            }
        }

        // Fallback heuristic if Gemini API key is offline or limit reached
        if (result.isEmpty()) {
            List<String> defaultTitles;
            String lower = title.toLowerCase();
            if (lower.contains("ôn") || lower.contains("thi") || lower.contains("học") || lower.contains("bài")
                    || lower.contains("study") || lower.contains("exam") || lower.contains("review")) {
                defaultTitles = isEnglish
                        ? List.of(
                                "Review core concepts and summarize key points",
                                "Work through practice exercises and sample questions",
                                "Take a timed mock practice test",
                                "Note mistakes and areas to reinforce"
                        )
                        : List.of(
                                "Đọc lại lý thuyết & tổng hợp đề cương trọng tâm",
                                "Làm bài tập ví dụ và các dạng câu hỏi mẫu",
                                "Tự bấm giờ giải đề thi thử",
                                "Ghi chú lại các lỗi sai cần khắc phục"
                        );
            } else if (lower.contains("đồ án") || lower.contains("báo cáo") || lower.contains("nghiên cứu")
                    || lower.contains("project") || lower.contains("report") || lower.contains("research")) {
                defaultTitles = isEnglish
                        ? List.of(
                                "Define goals and outline the structure",
                                "Gather references and supporting data",
                                "Draft the core content and implementation",
                                "Proofread, format, and run final review"
                        )
                        : List.of(
                                "Xác định mục tiêu & lập dàn ý chi tiết",
                                "Thu thập tài liệu và số liệu tham khảo",
                                "Thực hiện nội dung cốt lõi và hoàn thiện bản thảo",
                                "Kiểm tra, định dạng lại văn bản và tổng duyệt"
                        );
            } else {
                defaultTitles = isEnglish
                        ? List.of(
                                limitText("Prepare materials and tools for: " + title, 255),
                                limitText("Complete core steps for: " + title, 255),
                                "Review quality and finalize results"
                        )
                        : List.of(
                                limitText("Chuẩn bị tài liệu & công cụ cho: " + title, 255),
                                limitText("Thực hiện các bước trọng tâm của việc: " + title, 255),
                                "Kiểm tra chất lượng và hoàn thiện kết quả"
                        );
            }

            long fakeId = -System.currentTimeMillis();
            int order = 0;
            for (String dt : defaultTitles) {
                result.add(SubtaskDto.builder()
                        .id(fakeId--)
                        .taskId(0L)
                        .title(dt)
                        .isCompleted(false)
                        .durationMinutes(20)
                        .orderIndex(order++)
                        .createdAt(OffsetDateTime.now())
                        .build());
            }
        }

        // Log to nhatkyai with actual breakdown prompt & steps
        String breakdownPromptSummary = request.getTitle() != null && !request.getTitle().isBlank()
                ? "Phân rã công việc: " + request.getTitle().trim()
                : "Phân rã công việc trực tiếp";
        aiMemoryService.recordLog(
                userId,
                "TASK_BREAKDOWN",
                breakdownPromptSummary,
                Map.of("title", request.getTitle() != null ? request.getTitle() : "", "subtasks", result),
                "SUCCESS",
                System.currentTimeMillis() - startTime
        );

        return result;
    }

    @Override
    @Transactional
    public AutoScheduleDto.Response autoSchedule(Long userId, AutoScheduleDto request) {
        long startTime = System.currentTimeMillis();
        if (userId == null) {
            throw new IllegalArgumentException("Yêu cầu cần phiên đăng nhập hợp lệ.");
        }
        if (request == null) {
            request = new AutoScheduleDto();
        }
        if (request.getTaskIds() != null && request.getTaskIds().size() > 500) {
            throw new IllegalArgumentException("Chỉ có thể xếp lịch tối đa 500 công việc mỗi lần.");
        }

        // null means "all eligible tasks"; an explicitly empty list means "schedule none".
        boolean restrictToTaskIds = request.getTaskIds() != null;
        List<Long> requestedTaskIds = request.getTaskIds() == null ? List.of() : request.getTaskIds().stream()
                .filter(Objects::nonNull)
                .distinct()
                .toList();

        CaiDatNguoiDung pref = userPreferenceRepository.findByUserId(userId).orElse(null);
        ZoneId scheduleZone = resolveScheduleZone(pref);
        LocalDate today = LocalDate.now(scheduleZone);
        LocalDate targetDate;
        if (request.getTargetDate() != null && !request.getTargetDate().isBlank()) {
            try {
                targetDate = LocalDate.parse(request.getTargetDate().trim());
            } catch (Exception e) {
                throw new IllegalArgumentException("Ngày cần xếp lịch không hợp lệ.");
            }
        } else {
            targetDate = today;
        }
        if (targetDate.isBefore(today)) {
            throw new IllegalArgumentException("Không thể tự động xếp lịch vào ngày đã qua.");
        }

        LocalTime workStart = (pref != null && pref.getWorkStartTime() != null) ? pref.getWorkStartTime() : LocalTime.of(8, 0);
        LocalTime workEnd = (pref != null && pref.getWorkEndTime() != null) ? pref.getWorkEndTime() : LocalTime.of(18, 0);
        int bufferMinutes = (pref != null && pref.getBufferMinutes() != null) ? pref.getBufferMinutes() : 15;
        if (!workEnd.isAfter(workStart) || bufferMinutes < 0 || bufferMinutes > 240) {
            throw new IllegalArgumentException("Khung giờ làm việc hoặc thời gian nghỉ giữa phiên chưa hợp lệ.");
        }

        OffsetDateTime dayStart = targetDate.atTime(workStart).atZone(scheduleZone).toOffsetDateTime();
        OffsetDateTime dayEnd = targetDate.atTime(workEnd).atZone(scheduleZone).toOffsetDateTime();
        if (!dayEnd.isAfter(dayStart)) {
            throw new IllegalArgumentException("Khung giờ làm việc trong ngày không hợp lệ.");
        }

        OffsetDateTime scheduleNow = OffsetDateTime.now(scheduleZone);
        OffsetDateTime nextWholeMinute = scheduleNow.truncatedTo(ChronoUnit.MINUTES);
        if (scheduleNow.getSecond() != 0 || scheduleNow.getNano() != 0) {
            nextWholeMinute = nextWholeMinute.plusMinutes(1);
        }
        if (targetDate.equals(today) && nextWholeMinute.isAfter(dayStart)) {
            dayStart = nextWholeMinute.isBefore(dayEnd) ? nextWholeMinute : dayEnd;
        }

        ScheduleSlot breakWindow = resolveBreakWindow(request, pref, targetDate, scheduleZone, dayStart, dayEnd);
        Set<DayOfWeek> workDays = parseWorkingDays(pref != null ? pref.getWorkDays() : null);
        boolean isWeekend = targetDate.getDayOfWeek() == DayOfWeek.SATURDAY || targetDate.getDayOfWeek() == DayOfWeek.SUNDAY;
        boolean allowWeekendTasks = pref == null || !Boolean.FALSE.equals(pref.getAllowWeekendTasks());
        boolean isWorkDay = workDays.contains(targetDate.getDayOfWeek());
        boolean isWeekendLeisureMode = !isWorkDay && isWeekend && allowWeekendTasks;
        boolean canScheduleDay = isWorkDay || isWeekendLeisureMode;

        boolean aiAutoFindSlot = pref == null || !Boolean.FALSE.equals(pref.getAiAutoFindSlot());

        // Query only time blocks intersecting this day; fetch task IDs separately to prevent
        // duplicate schedules across dates without loading the user's full calendar into memory.
        OffsetDateTime calendarDayStart = targetDate.atStartOfDay(scheduleZone).toOffsetDateTime();
        OffsetDateTime calendarDayEnd = targetDate.plusDays(1).atStartOfDay(scheduleZone).toOffsetDateTime();
        List<KhoiThoiGian> existingBlocks = timeBlockRepository
                .findByUserIdAndStartTimeBeforeAndEndTimeAfter(userId,
                        calendarDayEnd.plusMinutes(bufferMinutes), calendarDayStart.minusMinutes(bufferMinutes))
                .stream()
                .filter(this::isActiveTimeBlock)
                .sorted(Comparator.comparing(KhoiThoiGian::getStartTime))
                .toList();

        // Enforce server-side workspace AI privacy (ChoPhepAi in khonggianlamviec) and exclude TEAM workspaces on personal auto-schedule
        List<KhongGianLamViec> userWorkspaces = workspaceRepository.findByUserIdOrderByIdAsc(userId);
        Set<Long> blockedWorkspaceIds = userWorkspaces.stream()
                .filter(ws -> Boolean.FALSE.equals(ws.getAiAllowed()))
                .map(KhongGianLamViec::getId)
                .collect(Collectors.toSet());
        Set<Long> teamWorkspaceIds = userWorkspaces.stream()
                .filter(ws -> "TEAM".equalsIgnoreCase(ws.getWorkspaceType()))
                .map(KhongGianLamViec::getId)
                .collect(Collectors.toCollection(HashSet::new));
        if (teamMemberRepository != null) {
            teamMemberRepository.findByUserIdOrderByIdAsc(userId).forEach(member -> {
                if (member.getWorkspaceId() != null) {
                    teamWorkspaceIds.add(member.getWorkspaceId());
                }
            });
        }
        final Long requestedWorkspaceId = request.getWorkspaceId();
        if (requestedWorkspaceId != null) {
            KhongGianLamViec targetWs = userWorkspaces.stream()
                    .filter(ws -> Objects.equals(ws.getId(), requestedWorkspaceId))
                    .findFirst()
                    .orElse(null);
            if (targetWs == null) {
                throw new AccessDeniedException("Bạn không có quyền xếp lịch cho không gian làm việc này.");
            }
            if ("TEAM".equalsIgnoreCase(targetWs.getWorkspaceType())) {
                throw new AccessDeniedException("Lập lịch tự động cá nhân không áp dụng cho không gian đội nhóm.");
            }
            if (Boolean.FALSE.equals(targetWs.getAiAllowed())) {
                throw new AccessDeniedException("Không gian này đang bị khóa quyền truy cập AI để bảo vệ dữ liệu riêng tư.");
            }
        }

        // Get candidate tasks
        List<CongViec> candidateTasks;
        if (restrictToTaskIds && requestedTaskIds.isEmpty()) {
            candidateTasks = List.of();
        } else if (restrictToTaskIds) {
            candidateTasks = taskRepository.findByIdInAndUserId(requestedTaskIds, userId).stream()
                    .filter(task -> task.getWorkspaceId() == null || !teamWorkspaceIds.contains(task.getWorkspaceId()))
                    .toList();
        } else if (requestedWorkspaceId != null) {
            candidateTasks = taskRepository.findByUserIdAndWorkspaceId(userId, requestedWorkspaceId);
        } else {
            candidateTasks = taskRepository.findByUserId(userId).stream()
                    .filter(task -> task.getWorkspaceId() == null || !teamWorkspaceIds.contains(task.getWorkspaceId()))
                    .toList();
        }
        if (restrictToTaskIds && requestedWorkspaceId != null) {
            candidateTasks = candidateTasks.stream()
                    .filter(task -> Objects.equals(task.getWorkspaceId(), requestedWorkspaceId))
                    .toList();
        }
        if (!blockedWorkspaceIds.isEmpty()) {
            candidateTasks = candidateTasks.stream()
                    .filter(task -> task.getWorkspaceId() == null || !blockedWorkspaceIds.contains(task.getWorkspaceId()))
                    .toList();
        }

        Map<Long, String> categoryTypesById = new HashMap<>();
        Map<Long, String> categoryColorsById = new HashMap<>();
        categoryRepository.findByUserId(userId).forEach(category -> {
            categoryTypesById.put(category.getId(), normalizeCategoryType(category.getName()));
            if (category.getColorCode() != null && !category.getColorCode().isBlank()) {
                categoryColorsById.put(category.getId(), category.getColorCode().trim());
            }
        });

        // Build full map of scheduled dates per task & per core activity so we can:
        // (1) detect natural recurring routines (appeared on >= 2 distinct dates),
        // (2) avoid duplicating an activity already present on targetDate,
        // (3) know whether a representative task already owns a TimeBlock on another day.
        List<KhoiThoiGian> allActiveUserBlocks = timeBlockRepository.findByUserId(userId).stream()
                .filter(this::isActiveTimeBlock)
                .toList();
        Set<Long> alreadyScheduledTaskIds = allActiveUserBlocks.stream()
                .map(KhoiThoiGian::getTaskId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());
        Map<Long, LocalDate> latestBlockDateByTaskId = new HashMap<>();
        for (KhoiThoiGian b : allActiveUserBlocks) {
            if (b.getTaskId() == null) continue;
            LocalDate d = b.getStartTime().atZoneSameInstant(scheduleZone).toLocalDate();
            latestBlockDateByTaskId.merge(b.getTaskId(), d, (a, c) -> a.isAfter(c) ? a : c);
        }

        // Activities already on targetDate (by taskId or similar core title)
        Set<Long> scheduledOnTargetDateTaskIds = existingBlocks.stream()
                .map(KhoiThoiGian::getTaskId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());
        List<String> targetDateBlockCores = existingBlocks.stream()
                .map(b -> TaskStreakMatcher.normalizeCoreTitle(b.getTitle(), b.getLocationName()))
                .filter(c -> !c.isEmpty())
                .toList();

        // Analyze the past 30 days of actual calendar & completion history (excluding locked/team/blocked items)
        LocalDate historyStart = targetDate.minusDays(30);
        LocalDate historyEnd = targetDate.minusDays(1);
        Map<Long, CongViec> candidateById = candidateTasks.stream()
                .filter(t -> t.getId() != null)
                .collect(Collectors.toMap(CongViec::getId, t -> t, (a, b) -> a));
        Map<String, RoutineHistory30d> history30dByCore = build30DayRoutineHistory(
                allActiveUserBlocks, candidateById, historyStart, historyEnd, scheduleZone);

        // Count distinct active dates per normalized activity across user history (30-day window + all blocks)
        Map<String, Set<LocalDate>> datesByCore = new HashMap<>();
        history30dByCore.forEach((core, stats) -> datesByCore.put(core, new HashSet<>(stats.activeDates())));
        for (CongViec t : candidateTasks) {
            if ("CANCELLED".equalsIgnoreCase(t.getStatus())) continue;
            String core = TaskStreakMatcher.normalizeCoreTitle(t.getTitle(), t.getLocationName());
            if (core.isEmpty()) continue;
            LocalDate d = latestBlockDateByTaskId.get(t.getId());
            if (d == null && t.getFixedStartTime() != null) {
                d = t.getFixedStartTime().atZoneSameInstant(scheduleZone).toLocalDate();
            }
            if (d == null && t.getCreatedAt() != null) {
                d = t.getCreatedAt().atZoneSameInstant(scheduleZone).toLocalDate();
            }
            if (d != null && !d.isBefore(historyStart)) {
                datesByCore.computeIfAbsent(core, ignored -> new HashSet<>()).add(d);
            }
        }

        // Filter strictly to DAILY ROUTINE / RECURRING activities, deduplicated by activity core,
        // and never duplicating anything already scheduled on targetDate.
        List<CongViec> eligibleRoutines = new ArrayList<>();
        List<String> pickedCores = new ArrayList<>();
        DayOfWeek targetDow = targetDate.getDayOfWeek();
        List<CongViec> sortedPool = candidateTasks.stream()
                .filter(task -> !Boolean.TRUE.equals(task.getIsLocked()))
                .filter(task -> !"CANCELLED".equalsIgnoreCase(task.getStatus()))
                .filter(task -> !scheduledOnTargetDateTaskIds.contains(task.getId()))
                .filter(task -> isEligibleDailyRoutine(task, targetDate, latestBlockDateByTaskId, datesByCore, scheduleZone))
                .sorted(Comparator
                        .comparing((CongViec t) -> {
                            RoutineHistory30d h = history30dByCore.get(TaskStreakMatcher.normalizeCoreTitle(t.getTitle(), t.getLocationName()));
                            return h == null || !h.weekdays().contains(targetDow);
                        })
                        .thenComparing(Comparator.comparingInt((CongViec t) -> {
                            RoutineHistory30d h = history30dByCore.get(TaskStreakMatcher.normalizeCoreTitle(t.getTitle(), t.getLocationName()));
                            return h != null ? h.activeDates().size() : 0;
                        }).reversed())
                        .thenComparing((CongViec t) -> !Boolean.TRUE.equals(t.getIsRecurring()))
                        .thenComparing(t -> "COMPLETED".equalsIgnoreCase(t.getStatus()))
                        .thenComparing(buildTaskPriorityComparator(targetDate, scheduleZone)))
                .toList();

        for (CongViec task : sortedPool) {
            String core = TaskStreakMatcher.normalizeCoreTitle(task.getTitle(), task.getLocationName());
            boolean alreadyOnTargetDay = !core.isEmpty() && targetDateBlockCores.stream()
                    .anyMatch(existingCore -> existingCore.equals(core)
                            || TaskStreakMatcher.areNormalizedCoresSimilar(existingCore, core));
            if (alreadyOnTargetDay) {
                continue;
            }
            boolean alreadyPicked = !core.isEmpty() && pickedCores.stream()
                    .anyMatch(picked -> picked.equals(core)
                            || TaskStreakMatcher.areNormalizedCoresSimilar(picked, core));
            if (alreadyPicked) {
                continue;
            }
            if (!core.isEmpty()) {
                pickedCores.add(core);
            }
            eligibleRoutines.add(task);
        }

        int effectiveBuffer = Math.max(bufferMinutes, 15);
        int recoveryBuffer = Math.max(effectiveBuffer, 30);

        // Anti-burnout daily workload budget
        long totalWindowMinutes = Math.max(0, Duration.between(dayStart, dayEnd).toMinutes());
        long breakMinutes = breakWindow != null ? Math.max(0, Duration.between(breakWindow.start(), breakWindow.end()).toMinutes()) : 0;
        long availableDayCapacity = Math.max(0, totalWindowMinutes - breakMinutes);
        long existingOccupiedMinutes = computeOccupiedMinutesInWindow(existingBlocks, dayStart, dayEnd, breakWindow);

        int maxRoutineCount = isWeekendLeisureMode ? 3 : 4;
        int maxAddedMinutes = isWeekendLeisureMode ? 150 : 180;
        double maxDayLoadRatio = isWeekendLeisureMode ? 0.60 : 0.75;
        long maxTotalDayMinutes = Math.round(availableDayCapacity * maxDayLoadRatio);
        long remainingBurnoutBudget = Math.max(0, Math.min(maxAddedMinutes, maxTotalDayMinutes - existingOccupiedMinutes));

        List<AutoScheduleDto.ScheduledTaskProposal> proposals = new ArrayList<>();
        List<ScheduleSlot> freeSlots = canScheduleDay
                ? buildFreeSlots(dayStart, dayEnd, breakWindow, existingBlocks, effectiveBuffer)
                : new ArrayList<>();

        ScheduleSlot peakWindow = canScheduleDay
                ? resolvePeakWindow(pref, targetDate, scheduleZone, workStart, workEnd)
                : null;
        Map<String, Integer> learnedHoursByCategory = aiMemoryService.getLearnedPreferredHoursByCategory(userId);

        int addedMinutes = 0;
        boolean pausedForBurnoutGuard = false;
        String aiSummaryFromModel = null;
        String modelUsed = "optimizer";

        boolean hasPlannedSlotsToApply = Boolean.TRUE.equals(request.getApplyImmediately())
                && request.getPlannedSlots() != null && !request.getPlannedSlots().isEmpty();

        if (canScheduleDay && hasPlannedSlotsToApply) {
            Map<Long, CongViec> eligibleById = eligibleRoutines.stream()
                    .filter(t -> t.getId() != null)
                    .collect(Collectors.toMap(CongViec::getId, t -> t, (a, b) -> a));
            Set<Long> usedIds = new HashSet<>();
            for (AutoScheduleDto.PlannedSlot ps : request.getPlannedSlots()) {
                if (ps == null || ps.getTaskId() == null || ps.getStartTime() == null || ps.getEndTime() == null) {
                    continue;
                }
                if (usedIds.contains(ps.getTaskId()) || proposals.size() >= maxRoutineCount) continue;
                CongViec task = eligibleById.get(ps.getTaskId());
                if (task == null) continue;
                OffsetDateTime s = ps.getStartTime().atZoneSameInstant(scheduleZone).toOffsetDateTime();
                OffsetDateTime e = ps.getEndTime().atZoneSameInstant(scheduleZone).toOffsetDateTime();
                long dur = Duration.between(s, e).toMinutes();
                if (dur < 15 || dur > 90 || !s.toLocalDate().equals(targetDate) || !e.toLocalDate().equals(targetDate)) {
                    continue;
                }
                if (addedMinutes + dur > remainingBurnoutBudget) {
                    pausedForBurnoutGuard = true;
                    continue;
                }
                int slotIdx = findContainingFreeSlotIndex(freeSlots, s, e);
                if (slotIdx < 0) continue;
                usedIds.add(task.getId());
                String rationale = (ps.getSlotRationale() != null && !ps.getSlotRationale().isBlank())
                        ? ps.getSlotRationale().trim()
                        : buildRoutineRationale(task, s, scheduleZone, false, null, null, peakWindow, e);
                proposals.add(buildScheduleProposal(task, s, e, categoryTypesById, rationale));
                addedMinutes += (int) dur;
                int appliedBuffer = (proposals.size() % 2 == 0 || dur >= 60) ? recoveryBuffer : effectiveBuffer;
                reserveSlot(freeSlots, slotIdx, s, e, appliedBuffer);
            }
            modelUsed = "ai-preview-apply";
        } else if (canScheduleDay && (aiAutoFindSlot || restrictToTaskIds) && !eligibleRoutines.isEmpty() && !freeSlots.isEmpty() && remainingBurnoutBudget >= 15) {
            // 1. Primary path: Invoke Gemini AI API with 30-day history & free slots
            if (geminiApiClient.isConfigured()) {
                AiAutoSchedulePlan aiPlan = planDailyRoutinesWithGeminiAi(
                        pref, targetDate, isWeekendLeisureMode, scheduleZone,
                        eligibleRoutines, history30dByCore, categoryTypesById,
                        freeSlots, dayStart, effectiveBuffer, recoveryBuffer,
                        maxRoutineCount, remainingBurnoutBudget, existingOccupiedMinutes);
                if (aiPlan != null && !aiPlan.proposals().isEmpty()) {
                    proposals.addAll(aiPlan.proposals());
                    addedMinutes = aiPlan.totalMinutes();
                    pausedForBurnoutGuard = aiPlan.pausedForBurnoutGuard();
                    aiSummaryFromModel = aiPlan.summary();
                    modelUsed = aiPlan.modelUsed();
                }
            }

            // 2. Deterministic fallback using 30-day typical hours + ScheduleSlotOptimizer
            if (proposals.isEmpty()) {
                for (CongViec task : eligibleRoutines) {
                    if (proposals.size() >= maxRoutineCount) {
                        pausedForBurnoutGuard = true;
                        break;
                    }
                    String core = TaskStreakMatcher.normalizeCoreTitle(task.getTitle(), task.getLocationName());
                    RoutineHistory30d h30 = history30dByCore.get(core);
                    int duration = resolveRoutineDurationMinutes(task, h30);
                    if (addedMinutes + duration > remainingBurnoutBudget) {
                        pausedForBurnoutGuard = true;
                        continue;
                    }
                    if (freeSlots.isEmpty()) {
                        break;
                    }

                    String catType = task.getCategoryId() != null
                            ? categoryTypesById.getOrDefault(task.getCategoryId(), "WORK")
                            : "WORK";
                    Integer preferredHour = (h30 != null && h30.typicalHour() != null)
                            ? h30.typicalHour()
                            : learnedHoursByCategory.get(catType);
                    ScheduleSlot preferredWindow = peakWindow;
                    boolean usedHistoryWindow = false;
                    if (preferredHour != null) {
                        LocalTime prefStart = LocalTime.of(Math.max(workStart.getHour(), Math.min(workEnd.getHour() - 1, preferredHour)), 0);
                        LocalTime prefEnd = prefStart.plusHours(2).isAfter(workEnd) ? workEnd : prefStart.plusHours(2);
                        if (prefEnd.isAfter(prefStart)) {
                            preferredWindow = new ScheduleSlot(
                                    targetDate.atTime(prefStart).atZone(scheduleZone).toOffsetDateTime(),
                                    targetDate.atTime(prefEnd).atZone(scheduleZone).toOffsetDateTime());
                            usedHistoryWindow = true;
                        }
                    }

                    boolean wantsPreferredWindow = isFocusTask(task) || usedHistoryWindow;
                    ScheduleSlotOptimizer.TaskRequirement requirement = new ScheduleSlotOptimizer.TaskRequirement(
                            duration,
                            null,
                            wantsPreferredWindow && preferredWindow != null
                                    ? new ScheduleSlotOptimizer.Slot(preferredWindow.start(), preferredWindow.end())
                                    : null,
                            resolveUrgencyWeight(task, targetDate, scheduleZone));
                    List<ScheduleSlotOptimizer.Slot> optimizerSlots = freeSlots.stream()
                            .map(slot -> new ScheduleSlotOptimizer.Slot(slot.start(), slot.end()))
                            .toList();
                    ScheduleSlotOptimizer.Choice choice = ScheduleSlotOptimizer.findBestSlot(
                            optimizerSlots, requirement, dayStart, effectiveBuffer);
                    if (choice == null) {
                        continue;
                    }

                    OffsetDateTime slotStart = choice.start();
                    OffsetDateTime slotEnd = slotStart.plusMinutes(duration);
                    String rationale = buildRoutineRationale(task, slotStart, scheduleZone, usedHistoryWindow, preferredHour, preferredWindow, peakWindow, slotEnd);
                    proposals.add(buildScheduleProposal(task, slotStart, slotEnd, categoryTypesById, rationale));
                    addedMinutes += duration;

                    int appliedBuffer = (proposals.size() % 2 == 0 || duration >= 60) ? recoveryBuffer : effectiveBuffer;
                    reserveSlot(freeSlots, choice.slotIndex(), slotStart, slotEnd, appliedBuffer);
                }
            }
        } else if (canScheduleDay && !eligibleRoutines.isEmpty() && remainingBurnoutBudget < 15) {
            pausedForBurnoutGuard = true;
        }

        proposals.sort(Comparator.comparing(AutoScheduleDto.ScheduledTaskProposal::getStartTime));

        if (Boolean.TRUE.equals(request.getApplyImmediately())) {
            Map<Long, CongViec> tasksById = eligibleRoutines.stream().collect(Collectors.toMap(
                    CongViec::getId, task -> task, (first, ignored) -> first));
            for (AutoScheduleDto.ScheduledTaskProposal proposal : proposals) {
                CongViec template = tasksById.get(proposal.getTaskId());
                if (template == null) continue;

                Long targetTaskId = template.getId();
                // If template already owns a TimeBlock on another day, spawn a fresh daily instance so history & streaks stay intact.
                if (alreadyScheduledTaskIds.contains(template.getId())) {
                    Long rootParentId = template.getParentTaskId() != null ? template.getParentTaskId() : template.getId();
                    String effRule = template.getRecurrenceRule() != null && !template.getRecurrenceRule().isBlank()
                            ? template.getRecurrenceRule()
                            : "DAILY";
                    CongViec spawned = CongViec.builder()
                            .userId(userId)
                            .workspaceId(template.getWorkspaceId())
                            .categoryId(template.getCategoryId())
                            .title(template.getTitle())
                            .description(template.getDescription())
                            .note(template.getNote())
                            .priority(template.getPriority())
                            .status("TODO")
                            .eisenhowerQuadrant(template.getEisenhowerQuadrant())
                            .isRecurring(true)
                            .recurrenceRule(effRule)
                            .parentTaskId(rootParentId)
                            .estimatedDurationMinutes(proposal.getDurationMinutes())
                            .actualDurationMinutes(0)
                            .isLocked(false)
                            .locationName(template.getLocationName())
                            .latitude(template.getLatitude())
                            .longitude(template.getLongitude())
                            .mapUrl(template.getMapUrl())
                            .enableNearbySuggestion(template.getEnableNearbySuggestion())
                            .build();
                    targetTaskId = taskRepository.save(spawned).getId();
                }

                timeBlockRepository.save(KhoiThoiGian.builder()
                        .userId(userId)
                        .taskId(targetTaskId)
                        .title(template.getTitle())
                        .startTime(proposal.getStartTime())
                        .endTime(proposal.getEndTime())
                        .isAutoScheduled(true)
                        .colorCode(template.getCategoryId() != null
                                ? categoryColorsById.getOrDefault(template.getCategoryId(), "#426C67")
                                : "#426C67")
                        .note("Tự động xếp lịch thường ngày: " + proposal.getSlotRationale())
                        .isLocked(false)
                        .locationName(template.getLocationName())
                        .latitude(template.getLatitude())
                        .longitude(template.getLongitude())
                        .mapUrl(template.getMapUrl())
                        .enableNearbySuggestion(template.getEnableNearbySuggestion())
                        .build());
            }
        }

        Set<Long> scheduledTaskIds = proposals.stream()
                .map(AutoScheduleDto.ScheduledTaskProposal::getTaskId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());
        int remainingUnscheduled = Math.max(0, eligibleRoutines.size() - scheduledTaskIds.size());
        String summary = (aiSummaryFromModel != null && !aiSummaryFromModel.isBlank())
                ? aiSummaryFromModel
                : buildRoutineScheduleSummary(
                        targetDate, isWorkDay, isWeekendLeisureMode, proposals.size(),
                        addedMinutes, remainingUnscheduled, effectiveBuffer, pausedForBurnoutGuard);

        aiMemoryService.recordLog(
                userId,
                Boolean.TRUE.equals(request.getApplyImmediately()) ? "AUTO_SCHEDULE_APPLY" : "AUTO_SCHEDULE",
                "Tự động xếp lịch ngày " + targetDate + " (" + proposals.size() + " công việc, model=" + modelUsed + ")",
                Map.of(
                        "targetDate", targetDate.toString(),
                        "modelUsed", modelUsed,
                        "historyWindowDays", 30,
                        "applied", Boolean.TRUE.equals(request.getApplyImmediately()) && !proposals.isEmpty(),
                        "scheduledCount", proposals.size(),
                        "remainingUnscheduled", remainingUnscheduled,
                        "proposals", proposals
                ),
                "SUCCESS",
                System.currentTimeMillis() - startTime
        );

        return AutoScheduleDto.Response.builder()
                .targetDate(targetDate.toString())
                .scheduledCount(proposals.size())
                .remainingUnscheduled(remainingUnscheduled)
                .proposals(proposals)
                .aiStrategySummary(summary)
                .applied(Boolean.TRUE.equals(request.getApplyImmediately()) && !proposals.isEmpty())
                .build();
    }

    private ZoneId resolveScheduleZone(CaiDatNguoiDung preference) {
        if (preference != null && preference.getTimeZone() != null && !preference.getTimeZone().isBlank()) {
            try {
                return ZoneId.of(preference.getTimeZone().trim());
            } catch (DateTimeException ignored) {
                log.warn("Mui gio trong thiet lap khong hop le; dung Asia/Ho_Chi_Minh cho lich tu dong.");
            }
        }
        return VIETNAM_ZONE;
    }

    private Set<DayOfWeek> parseWorkingDays(String configuredDays) {
        if (configuredDays == null) {
            return EnumSet.range(DayOfWeek.MONDAY, DayOfWeek.FRIDAY);
        }
        if (configuredDays.isBlank()) {
            return EnumSet.noneOf(DayOfWeek.class);
        }

        Set<DayOfWeek> days = EnumSet.noneOf(DayOfWeek.class);
        for (String rawDay : configuredDays.split("[,;\\s]+")) {
            String token = rawDay.trim().toUpperCase(Locale.ROOT);
            if (token.length() > 3) token = token.substring(0, 3);
            switch (token) {
                case "MON" -> days.add(DayOfWeek.MONDAY);
                case "TUE" -> days.add(DayOfWeek.TUESDAY);
                case "WED" -> days.add(DayOfWeek.WEDNESDAY);
                case "THU" -> days.add(DayOfWeek.THURSDAY);
                case "FRI" -> days.add(DayOfWeek.FRIDAY);
                case "SAT" -> days.add(DayOfWeek.SATURDAY);
                case "SUN" -> days.add(DayOfWeek.SUNDAY);
                default -> { }
            }
        }
        return days.isEmpty() ? EnumSet.range(DayOfWeek.MONDAY, DayOfWeek.FRIDAY) : days;
    }

    private ScheduleSlot resolveBreakWindow(
            AutoScheduleDto request,
            CaiDatNguoiDung pref,
            LocalDate targetDate,
            ZoneId zone,
            OffsetDateTime dayStart,
            OffsetDateTime dayEnd) {
        String startText = request.getBreakStartTime();
        String endText = request.getBreakEndTime();
        if ((startText == null || startText.isBlank()) && (endText == null || endText.isBlank())) {
            LocalTime prefStart = (pref != null && pref.getLunchBreakStart() != null)
                    ? pref.getLunchBreakStart() : LocalTime.of(12, 0);
            LocalTime prefEnd = (pref != null && pref.getLunchBreakEnd() != null)
                    ? pref.getLunchBreakEnd() : LocalTime.of(13, 0);
            startText = String.format("%02d:%02d", prefStart.getHour(), prefStart.getMinute());
            endText = String.format("%02d:%02d", prefEnd.getHour(), prefEnd.getMinute());
        } else if (startText == null || startText.isBlank() || endText == null || endText.isBlank()) {
            throw new IllegalArgumentException("Cần chọn đầy đủ giờ bắt đầu và kết thúc giờ nghỉ.");
        }

        LocalTime breakStart;
        LocalTime breakEnd;
        try {
            breakStart = LocalTime.parse(startText.trim());
            breakEnd = LocalTime.parse(endText.trim());
        } catch (DateTimeException e) {
            throw new IllegalArgumentException("Giờ nghỉ không đúng định dạng HH:mm.");
        }
        if (!breakEnd.isAfter(breakStart)) {
            throw new IllegalArgumentException("Giờ kết thúc nghỉ phải sau giờ bắt đầu nghỉ.");
        }

        OffsetDateTime requestedStart = targetDate.atTime(breakStart).atZone(zone).toOffsetDateTime();
        OffsetDateTime requestedEnd = targetDate.atTime(breakEnd).atZone(zone).toOffsetDateTime();
        OffsetDateTime clippedStart = requestedStart.isAfter(dayStart) ? requestedStart : dayStart;
        OffsetDateTime clippedEnd = requestedEnd.isBefore(dayEnd) ? requestedEnd : dayEnd;
        return clippedEnd.isAfter(clippedStart) ? new ScheduleSlot(clippedStart, clippedEnd) : null;
    }

    private boolean isActiveTimeBlock(KhoiThoiGian block) {
        if (block.getStartTime() == null || block.getEndTime() == null
                || !block.getEndTime().isAfter(block.getStartTime())) {
            return false;
        }
        String status = block.getStatus() != null ? block.getStatus().trim().toUpperCase(Locale.ROOT) : "";
        return !Set.of("CANCELLED", "CANCELED", "DELETED").contains(status);
    }

    private boolean isFixedTask(CongViec task) {
        return Boolean.TRUE.equals(task.getIsFixedTime())
                || task.getFixedStartTime() != null
                || task.getFixedEndTime() != null;
    }

    private Comparator<CongViec> buildTaskPriorityComparator(LocalDate targetDate, ZoneId zone) {
        return Comparator.comparingInt((CongViec task) -> deadlineRank(task, targetDate, zone))
                .thenComparingInt(task -> getQuadrantRank(task.getEisenhowerQuadrant(), task.getPriority()))
                .thenComparingInt(task -> priorityRank(task.getPriority()))
                .thenComparing(task -> task.getDueDate() != null ? task.getDueDate().toInstant() : Instant.MAX)
                .thenComparing(Comparator.comparingInt(this::normalizedTaskDuration).reversed())
                .thenComparing(CongViec::getCreatedAt, Comparator.nullsLast(Comparator.naturalOrder()))
                .thenComparing(CongViec::getId, Comparator.nullsLast(Comparator.naturalOrder()));
    }

    private int deadlineRank(CongViec task, LocalDate targetDate, ZoneId zone) {
        if ("OVERDUE".equalsIgnoreCase(task.getStatus())) return 0;
        if (task.getDueDate() == null) return 6;
        long daysUntilDeadline = ChronoUnit.DAYS.between(
                targetDate,
                task.getDueDate().atZoneSameInstant(zone).toLocalDate());
        if (daysUntilDeadline < 0) return 0;
        if (daysUntilDeadline == 0) return 1;
        if (daysUntilDeadline == 1) return 2;
        if (daysUntilDeadline <= 3) return 3;
        if (daysUntilDeadline <= 7) return 4;
        return 5;
    }

    private int priorityRank(String priority) {
        if ("URGENT".equalsIgnoreCase(priority)) return 0;
        if ("HIGH".equalsIgnoreCase(priority)) return 1;
        if ("LOW".equalsIgnoreCase(priority)) return 3;
        return 2;
    }

    private int normalizedTaskDuration(CongViec task) {
        Integer duration = task.getEstimatedDurationMinutes();
        return duration != null && duration > 0 && duration <= 1440 ? duration : 45;
    }

    private boolean isFocusTask(CongViec task) {
        return getQuadrantRank(task.getEisenhowerQuadrant(), task.getPriority()) <= 2
                || "URGENT".equalsIgnoreCase(task.getPriority())
                || "HIGH".equalsIgnoreCase(task.getPriority());
    }

    private ScheduleSlot resolvePeakWindow(
            CaiDatNguoiDung preference,
            LocalDate date,
            ZoneId zone,
            LocalTime workStart,
            LocalTime workEnd) {
        String peak = preference != null && preference.getPeakProductivityTime() != null
                ? preference.getPeakProductivityTime().trim().toUpperCase(Locale.ROOT)
                : "MORNING";
        LocalTime preferredStart;
        LocalTime preferredEnd;
        switch (peak) {
            case "AFTERNOON" -> {
                preferredStart = LocalTime.of(13, 0);
                preferredEnd = LocalTime.of(17, 0);
            }
            case "EVENING" -> {
                preferredStart = LocalTime.of(17, 0);
                preferredEnd = workEnd;
            }
            case "ALL_DAY" -> {
                preferredStart = workStart;
                preferredEnd = workEnd;
            }
            default -> {
                preferredStart = workStart;
                preferredEnd = LocalTime.NOON;
            }
        }
        LocalTime clippedStart = preferredStart.isAfter(workStart) ? preferredStart : workStart;
        LocalTime clippedEnd = preferredEnd.isBefore(workEnd) ? preferredEnd : workEnd;
        if (!clippedEnd.isAfter(clippedStart)) return null;
        return new ScheduleSlot(date.atTime(clippedStart).atZone(zone).toOffsetDateTime(),
                date.atTime(clippedEnd).atZone(zone).toOffsetDateTime());
    }

    private List<ScheduleSlot> buildFreeSlots(
            OffsetDateTime dayStart,
            OffsetDateTime dayEnd,
            ScheduleSlot breakWindow,
            List<KhoiThoiGian> existingBlocks,
            int bufferMinutes) {
        List<ScheduleSlot> occupied = new ArrayList<>();
        for (KhoiThoiGian block : existingBlocks) {
            OffsetDateTime paddedStart = block.getStartTime().minusMinutes(bufferMinutes);
            OffsetDateTime blockStart = paddedStart.isAfter(dayStart) ? paddedStart : dayStart;
            OffsetDateTime bufferedEnd = block.getEndTime().plusMinutes(bufferMinutes);
            OffsetDateTime blockEnd = bufferedEnd.isBefore(dayEnd) ? bufferedEnd : dayEnd;
            if (blockEnd.isAfter(blockStart)) occupied.add(new ScheduleSlot(blockStart, blockEnd));
        }
        if (breakWindow != null) occupied.add(breakWindow);
        occupied.sort(Comparator.comparing(ScheduleSlot::start));

        List<ScheduleSlot> merged = new ArrayList<>();
        for (ScheduleSlot slot : occupied) {
            if (merged.isEmpty() || slot.start().isAfter(merged.get(merged.size() - 1).end())) {
                merged.add(slot);
            } else {
                ScheduleSlot previous = merged.remove(merged.size() - 1);
                OffsetDateTime end = slot.end().isAfter(previous.end()) ? slot.end() : previous.end();
                merged.add(new ScheduleSlot(previous.start(), end));
            }
        }

        List<ScheduleSlot> free = new ArrayList<>();
        OffsetDateTime cursor = dayStart;
        for (ScheduleSlot slot : merged) {
            if (slot.start().isAfter(cursor)) free.add(new ScheduleSlot(cursor, slot.start()));
            if (slot.end().isAfter(cursor)) cursor = slot.end();
        }
        if (dayEnd.isAfter(cursor)) free.add(new ScheduleSlot(cursor, dayEnd));
        return free;
    }

    /** Hệ số kéo việc về sớm: quá hạn / hạn hôm nay rất gấp, Q3/Q4 thoải mái để nhường giờ đẹp. */
    private double resolveUrgencyWeight(CongViec task, LocalDate targetDate, ZoneId zone) {
        int deadline = deadlineRank(task, targetDate, zone);
        if (deadline <= 1) return 3.0;
        if (deadline == 2) return 1.6;
        int quadrant = getQuadrantRank(task.getEisenhowerQuadrant(), task.getPriority());
        if (quadrant == 1) return 1.4;
        if (quadrant == 2) return 0.8;
        if (quadrant == 3) return 0.5;
        return 0.25;
    }

    private void reserveSlot(
            List<ScheduleSlot> freeSlots,
            int slotIndex,
            OffsetDateTime start,
            OffsetDateTime end,
            int bufferMinutes) {
        ScheduleSlot original = freeSlots.remove(slotIndex);
        OffsetDateTime previousAvailableEnd = start.minusMinutes(bufferMinutes);
        if (previousAvailableEnd.isAfter(original.start())) freeSlots.add(new ScheduleSlot(original.start(), previousAvailableEnd));
        OffsetDateTime nextAvailable = end.plusMinutes(bufferMinutes);
        if (original.end().isAfter(nextAvailable)) freeSlots.add(new ScheduleSlot(nextAvailable, original.end()));
        freeSlots.sort(Comparator.comparing(ScheduleSlot::start));
    }

    private boolean overlaps(OffsetDateTime firstStart, OffsetDateTime firstEnd,
                             OffsetDateTime secondStart, OffsetDateTime secondEnd) {
        return firstStart.isBefore(secondEnd) && firstEnd.isAfter(secondStart);
    }

    private AutoScheduleDto.ScheduledTaskProposal buildScheduleProposal(
            CongViec task,
            OffsetDateTime start,
            OffsetDateTime end,
            Map<Long, String> categoryTypesById,
            String rationale) {
        return AutoScheduleDto.ScheduledTaskProposal.builder()
                .taskId(task.getId())
                .title(task.getTitle())
                .categoryType(categoryTypesById.getOrDefault(task.getCategoryId(), "WORK"))
                .priority(task.getPriority())
                .eisenhowerQuadrant(task.getEisenhowerQuadrant())
                .startTime(start)
                .endTime(end)
                .durationMinutes((int) Duration.between(start, end).toMinutes())
                .slotRationale(rationale)
                .build();
    }

    private boolean isEligibleDailyRoutine(
            CongViec task,
            LocalDate targetDate,
            Map<Long, LocalDate> latestBlockDateByTaskId,
            Map<String, Set<LocalDate>> datesByCore,
            ZoneId zone) {
        boolean explicitRecurring = Boolean.TRUE.equals(task.getIsRecurring());
        if (explicitRecurring) {
            String rule = task.getRecurrenceRule() != null
                    ? task.getRecurrenceRule().trim().toUpperCase(Locale.ROOT)
                    : "DAILY";
            if ("WEEKDAYS".equals(rule)) {
                DayOfWeek dow = targetDate.getDayOfWeek();
                return dow != DayOfWeek.SATURDAY && dow != DayOfWeek.SUNDAY;
            }
            if ("WEEKLY".equals(rule)) {
                LocalDate ref = latestBlockDateByTaskId.get(task.getId());
                return ref == null || ref.getDayOfWeek() == targetDate.getDayOfWeek();
            }
            if ("MONTHLY".equals(rule)) {
                LocalDate ref = latestBlockDateByTaskId.get(task.getId());
                return ref == null || ref.getDayOfMonth() == targetDate.getDayOfMonth();
            }
            return true;
        }

        // Không xếp tự động các việc dự án / hạn chót một lần hoặc lịch hẹn cố định một lần
        if (isFixedTask(task) || TaskStreakMatcher.hasOneOffProjectKeywords(task.getTitle(), task.getNote())) {
            return false;
        }

        String core = TaskStreakMatcher.normalizeCoreTitle(task.getTitle(), task.getLocationName());
        if (!core.isEmpty()) {
            Set<LocalDate> activeDates = datesByCore.get(core);
            if (activeDates != null && activeDates.size() >= 2) {
                return true;
            }
        }
        return TaskStreakMatcher.isDailyRoutineActivity(task.getTitle(), task.getLocationName());
    }

    private long computeOccupiedMinutesInWindow(
            List<KhoiThoiGian> blocks,
            OffsetDateTime dayStart,
            OffsetDateTime dayEnd,
            ScheduleSlot breakWindow) {
        List<ScheduleSlot> intervals = new ArrayList<>();
        for (KhoiThoiGian b : blocks) {
            OffsetDateTime s = b.getStartTime().isAfter(dayStart) ? b.getStartTime() : dayStart;
            OffsetDateTime e = b.getEndTime().isBefore(dayEnd) ? b.getEndTime() : dayEnd;
            if (!e.isAfter(s)) continue;
            if (breakWindow != null && overlaps(s, e, breakWindow.start(), breakWindow.end())) {
                if (s.isBefore(breakWindow.start())) {
                    intervals.add(new ScheduleSlot(s, breakWindow.start()));
                }
                if (e.isAfter(breakWindow.end())) {
                    intervals.add(new ScheduleSlot(breakWindow.end(), e));
                }
            } else {
                intervals.add(new ScheduleSlot(s, e));
            }
        }
        if (intervals.isEmpty()) return 0;
        intervals.sort(Comparator.comparing(ScheduleSlot::start));
        long total = 0;
        OffsetDateTime curStart = intervals.get(0).start();
        OffsetDateTime curEnd = intervals.get(0).end();
        for (int i = 1; i < intervals.size(); i++) {
            ScheduleSlot next = intervals.get(i);
            if (!next.start().isAfter(curEnd)) {
                if (next.end().isAfter(curEnd)) curEnd = next.end();
            } else {
                total += Duration.between(curStart, curEnd).toMinutes();
                curStart = next.start();
                curEnd = next.end();
            }
        }
        total += Duration.between(curStart, curEnd).toMinutes();
        return total;
    }

    private record RoutineHistory30d(
            Set<LocalDate> activeDates,
            int completedCount,
            Integer typicalHour,
            Integer typicalDurationMinutes,
            Set<DayOfWeek> weekdays) {}

    private record AiAutoSchedulePlan(
            String summary,
            List<AutoScheduleDto.ScheduledTaskProposal> proposals,
            int totalMinutes,
            boolean pausedForBurnoutGuard,
            String modelUsed) {}

    private Map<String, RoutineHistory30d> build30DayRoutineHistory(
            List<KhoiThoiGian> allActiveUserBlocks,
            Map<Long, CongViec> candidateById,
            LocalDate historyStart,
            LocalDate historyEnd,
            ZoneId zone) {
        Map<String, Set<LocalDate>> datesMap = new HashMap<>();
        Map<String, Integer> completedMap = new HashMap<>();
        Map<String, List<Integer>> hoursMap = new HashMap<>();
        Map<String, List<Integer>> durationsMap = new HashMap<>();
        Map<String, Set<DayOfWeek>> dowMap = new HashMap<>();

        for (KhoiThoiGian block : allActiveUserBlocks) {
            if (Boolean.TRUE.equals(block.getIsLocked())) continue;
            LocalDate bDate = block.getStartTime().atZoneSameInstant(zone).toLocalDate();
            if (bDate.isBefore(historyStart) || bDate.isAfter(historyEnd)) continue;

            CongViec task = block.getTaskId() != null ? candidateById.get(block.getTaskId()) : null;
            if (task != null && Boolean.TRUE.equals(task.getIsLocked())) continue;

            String title = task != null && task.getTitle() != null ? task.getTitle() : block.getTitle();
            String loc = task != null && task.getLocationName() != null ? task.getLocationName() : block.getLocationName();
            String core = TaskStreakMatcher.normalizeCoreTitle(title, loc);
            if (core.isEmpty()) continue;

            datesMap.computeIfAbsent(core, ignored -> new HashSet<>()).add(bDate);
            dowMap.computeIfAbsent(core, ignored -> EnumSet.noneOf(DayOfWeek.class)).add(bDate.getDayOfWeek());
            hoursMap.computeIfAbsent(core, ignored -> new ArrayList<>())
                    .add(block.getStartTime().atZoneSameInstant(zone).getHour());
            int dur = (int) Math.max(15, Math.min(90, Duration.between(block.getStartTime(), block.getEndTime()).toMinutes()));
            durationsMap.computeIfAbsent(core, ignored -> new ArrayList<>()).add(dur);

            boolean isDone = "COMPLETED".equalsIgnoreCase(block.getStatus())
                    || (task != null && "COMPLETED".equalsIgnoreCase(task.getStatus()));
            if (isDone) {
                completedMap.merge(core, 1, Integer::sum);
            }
        }

        Map<String, RoutineHistory30d> result = new HashMap<>();
        for (Map.Entry<String, Set<LocalDate>> entry : datesMap.entrySet()) {
            String core = entry.getKey();
            List<Integer> hours = hoursMap.getOrDefault(core, List.of());
            List<Integer> durs = durationsMap.getOrDefault(core, List.of());
            Integer typicalHour = hours.isEmpty() ? null : medianInt(hours);
            Integer typicalDur = durs.isEmpty() ? null : medianInt(durs);
            result.put(core, new RoutineHistory30d(
                    entry.getValue(),
                    completedMap.getOrDefault(core, 0),
                    typicalHour,
                    typicalDur,
                    dowMap.getOrDefault(core, EnumSet.noneOf(DayOfWeek.class))));
        }
        return result;
    }

    private int medianInt(List<Integer> values) {
        List<Integer> sorted = new ArrayList<>(values);
        Collections.sort(sorted);
        return sorted.get(sorted.size() / 2);
    }

    private int findContainingFreeSlotIndex(List<ScheduleSlot> freeSlots, OffsetDateTime start, OffsetDateTime end) {
        for (int i = 0; i < freeSlots.size(); i++) {
            ScheduleSlot slot = freeSlots.get(i);
            if (!start.isBefore(slot.start()) && !end.isAfter(slot.end())) {
                return i;
            }
        }
        return -1;
    }

    private AiAutoSchedulePlan planDailyRoutinesWithGeminiAi(
            CaiDatNguoiDung pref,
            LocalDate targetDate,
            boolean isWeekend,
            ZoneId zone,
            List<CongViec> eligibleRoutines,
            Map<String, RoutineHistory30d> history30dByCore,
            Map<Long, String> categoryTypesById,
            List<ScheduleSlot> freeSlots,
            OffsetDateTime dayStart,
            int effectiveBuffer,
            int recoveryBuffer,
            int maxRoutineCount,
            long remainingBurnoutBudget,
            long existingOccupiedMinutes) {
        try {
            boolean english = RequestLanguageResolver.resolveIsEnglish(null, pref);
            DateTimeFormatter hmFmt = DateTimeFormatter.ofPattern("HH:mm");
            String slotsDesc = freeSlots.stream()
                    .map(s -> s.start().atZoneSameInstant(zone).format(hmFmt) + "-" + s.end().atZoneSameInstant(zone).format(hmFmt))
                    .collect(Collectors.joining(", "));

            StringBuilder candidatesDesc = new StringBuilder();
            int limit = Math.min(eligibleRoutines.size(), 15);
            for (int i = 0; i < limit; i++) {
                CongViec t = eligibleRoutines.get(i);
                String core = TaskStreakMatcher.normalizeCoreTitle(t.getTitle(), t.getLocationName());
                RoutineHistory30d h = history30dByCore.get(core);
                int dur = resolveRoutineDurationMinutes(t, h);
                String cat = t.getCategoryId() != null ? categoryTypesById.getOrDefault(t.getCategoryId(), "WORK") : "WORK";
                String histInfo = h != null
                        ? String.format("30d_days=%d, completed=%d, typical_hour=%s, weekdays=%s",
                                h.activeDates().size(), h.completedCount(),
                                h.typicalHour() != null ? String.format("%02d:00", h.typicalHour()) : "unknown",
                                h.weekdays().stream().map(d -> d.name().substring(0, 3)).collect(Collectors.joining(",")))
                        : "30d_days=0";
                candidatesDesc.append(String.format(
                        "- taskId=%d | title=\"%s\" | cat=%s | recurring=%s(%s) | dur=%dmin | %s\n",
                        t.getId(),
                        t.getTitle() != null ? t.getTitle().replace("\"", "'") : "",
                        cat,
                        Boolean.TRUE.equals(t.getIsRecurring()),
                        t.getRecurrenceRule() != null ? t.getRecurrenceRule() : "NONE",
                        dur,
                        histInfo));
            }

            String systemPrompt = english
                    ? """
                      You are SmartTask AI, a personal routine & anti-burnout scheduler.
                      Analyze the user's past 30 days of habit/routine history and pick a realistic, sustainable set of DAILY ROUTINES for the target day.
                      STRICT RULES:
                      1. Schedule ONLY from the provided candidate taskIds (never invent taskIds).
                      2. Respect anti-burnout limits: max %d routines, max %d total added minutes, at least %d minutes gap between sessions (%d min after 2 sessions or >=60m session).
                      3. Every slot MUST fit strictly inside one of the provided open time windows (HH:mm).
                      4. Prefer the user's 30-day typical_hour and matching weekday habits; skip routines that look unsuited for this weekday or would overload the day.
                      5. Respond in concise natural English as strict JSON ONLY:
                         {"summary":"1-2 concise sentences explaining the 30-day habit analysis & workload balance","schedule":[{"taskId":123,"startTime":"07:00","endTime":"07:45","rationale":"1 concise sentence referencing 30-day habit pattern or energy balance"}]}
                      """.formatted(maxRoutineCount, remainingBurnoutBudget, effectiveBuffer, recoveryBuffer)
                    : """
                      Bạn là SmartTask AI, chuyên gia lập lịch thói quen thường ngày và phòng chống quá tải (anti-burnout).
                      Hãy phân tích lịch sử 30 ngày gần nhất của người dùng và chọn lịch trình HOẠT ĐỘNG THƯỜNG NGÀY thật hợp lý, bền bỉ cho ngày mục tiêu.
                      QUY TẮC BẮT BUỘC:
                      1. CHỈ chọn từ danh sách taskId ứng viên được cung cấp (tuyệt đối không bịa taskId).
                      2. Tuân thủ nghiêm giới hạn chống đuối việc: tối đa %d hoạt động, tổng thời lượng thêm tối đa %d phút, nghỉ tối thiểu %d phút giữa các phiên (%d phút sau mỗi 2 phiên hoặc phiên >=60p).
                      3. Mọi khung giờ (HH:mm) BẮT BUỘC nằm trọn trong các khoảng trống khả dụng đã cho.
                      4. Ưu tiên giờ quen làm (typical_hour) và thói quen theo thứ trong 30 ngày qua; không nhồi nhét nếu ngày đã bận.
                      5. Trả lời hoàn toàn bằng tiếng Việt tự nhiên dưới dạng JSON thuần duy nhất:
                         {"summary":"1-2 câu súc tích giải thích phân tích lịch sử 30 ngày qua & cân bằng tải","schedule":[{"taskId":123,"startTime":"07:00","endTime":"07:45","rationale":"1 câu ngắn gọn nêu lý do theo thói quen 30 ngày qua hoặc cân bằng năng lượng"}]}
                      """.formatted(maxRoutineCount, remainingBurnoutBudget, effectiveBuffer, recoveryBuffer);

            String userPrompt = String.format(
                    "Target date: %s (%s, weekend=%s)\nAlready occupied today: %d min\nOpen windows: %s\nAnti-burnout cap: max %d routines, max %d added min\n\nEligible daily routines with 30-day history:\n%s",
                    targetDate, targetDate.getDayOfWeek(), isWeekend,
                    existingOccupiedMinutes, slotsDesc, maxRoutineCount, remainingBurnoutBudget, candidatesDesc);

            Optional<GeminiApiClient.GeneratedContent> aiRespOpt = geminiApiClient.generateJson(
                    GeminiApiClient.AiTask.GENERAL, systemPrompt, userPrompt);
            if (aiRespOpt.isEmpty() || aiRespOpt.get().text() == null || aiRespOpt.get().text().isBlank()) {
                return null;
            }

            String rawJson = GeminiApiClient.extractJsonString(aiRespOpt.get().text());
            JsonNode root = objectMapper.readTree(rawJson);
            JsonNode scheduleNode = root.path("schedule");
            if (!scheduleNode.isArray()) {
                return null;
            }

            Map<Long, CongViec> eligibleById = eligibleRoutines.stream()
                    .filter(t -> t.getId() != null)
                    .collect(Collectors.toMap(CongViec::getId, t -> t, (a, b) -> a));
            List<ScheduleSlot> workingSlots = new ArrayList<>(freeSlots);
            List<AutoScheduleDto.ScheduledTaskProposal> accepted = new ArrayList<>();
            Set<Long> usedIds = new HashSet<>();
            int totalMins = 0;
            boolean paused = false;

            for (JsonNode item : scheduleNode) {
                if (accepted.size() >= maxRoutineCount) {
                    paused = true;
                    break;
                }
                long tid = item.path("taskId").asLong(-1);
                CongViec task = eligibleById.get(tid);
                if (task == null || usedIds.contains(tid) || workingSlots.isEmpty()) continue;

                String startStr = item.path("startTime").asString("").trim();
                String endStr = item.path("endTime").asString("").trim();
                String core = TaskStreakMatcher.normalizeCoreTitle(task.getTitle(), task.getLocationName());
                RoutineHistory30d h30 = history30dByCore.get(core);
                int fallbackDur = resolveRoutineDurationMinutes(task, h30);

                OffsetDateTime chosenStart = null;
                OffsetDateTime chosenEnd = null;
                int chosenSlotIdx = -1;
                int duration = fallbackDur;

                try {
                    if (!startStr.isEmpty() && !endStr.isEmpty()) {
                        LocalTime ltStart = LocalTime.parse(startStr);
                        LocalTime ltEnd = LocalTime.parse(endStr);
                        if (ltEnd.isAfter(ltStart)) {
                            int parsedDur = (int) Duration.between(ltStart, ltEnd).toMinutes();
                            if (parsedDur >= 15 && parsedDur <= 90) {
                                OffsetDateTime s = targetDate.atTime(ltStart).atZone(zone).toOffsetDateTime();
                                OffsetDateTime e = targetDate.atTime(ltEnd).atZone(zone).toOffsetDateTime();
                                int idx = findContainingFreeSlotIndex(workingSlots, s, e);
                                if (idx >= 0) {
                                    chosenStart = s;
                                    chosenEnd = e;
                                    chosenSlotIdx = idx;
                                    duration = parsedDur;
                                }
                            }
                        }
                    }
                } catch (Exception ignored) {
                    // Fall through to nearest valid free slot below
                }

                if (chosenSlotIdx < 0) {
                    ScheduleSlotOptimizer.TaskRequirement req = new ScheduleSlotOptimizer.TaskRequirement(
                            fallbackDur, null, null, resolveUrgencyWeight(task, targetDate, zone));
                    List<ScheduleSlotOptimizer.Slot> optSlots = workingSlots.stream()
                            .map(sl -> new ScheduleSlotOptimizer.Slot(sl.start(), sl.end()))
                            .toList();
                    ScheduleSlotOptimizer.Choice choice = ScheduleSlotOptimizer.findBestSlot(
                            optSlots, req, dayStart, effectiveBuffer);
                    if (choice == null) continue;
                    chosenStart = choice.start();
                    chosenEnd = chosenStart.plusMinutes(fallbackDur);
                    chosenSlotIdx = choice.slotIndex();
                    duration = fallbackDur;
                }

                if (totalMins + duration > remainingBurnoutBudget) {
                    paused = true;
                    continue;
                }

                String rationale = item.path("rationale").asString("").trim();
                if (rationale.isEmpty()) {
                    rationale = buildRoutineRationale(task, chosenStart, zone, false, null, null, null, chosenEnd);
                }

                usedIds.add(tid);
                accepted.add(buildScheduleProposal(task, chosenStart, chosenEnd, categoryTypesById, rationale));
                totalMins += duration;
                int appliedBuffer = (accepted.size() % 2 == 0 || duration >= 60) ? recoveryBuffer : effectiveBuffer;
                reserveSlot(workingSlots, chosenSlotIdx, chosenStart, chosenEnd, appliedBuffer);
            }

            if (accepted.isEmpty()) {
                return null;
            }
            if (eligibleRoutines.size() > accepted.size() && (accepted.size() >= maxRoutineCount || totalMins + 30 > remainingBurnoutBudget)) {
                paused = true;
            }
            String aiSummary = root.path("summary").asString("").trim();
            return new AiAutoSchedulePlan(
                    aiSummary.isEmpty() ? null : aiSummary,
                    accepted,
                    totalMins,
                    paused,
                    aiRespOpt.get().model());
        } catch (Exception ex) {
            log.warn("Gemini AI auto-schedule fallback sang bo toi uu 30 ngay: {}", ex.getMessage());
            return null;
        }
    }

    private int resolveRoutineDurationMinutes(CongViec task, RoutineHistory30d history) {
        if (history != null && history.typicalDurationMinutes() != null
                && history.typicalDurationMinutes() >= 15 && history.typicalDurationMinutes() <= 90) {
            return history.typicalDurationMinutes();
        }
        Integer configured = task.getEstimatedDurationMinutes();
        if (configured == null || configured <= 0) return 45;
        if (configured < 15) return 15;
        if (configured > 90) return 60;
        return configured;
    }

    private String buildRoutineRationale(
            CongViec task,
            OffsetDateTime slotStart,
            ZoneId zone,
            boolean usedLearnedWindow,
            Integer learnedHour,
            ScheduleSlot preferredWindow,
            ScheduleSlot peakWindow,
            OffsetDateTime slotEnd) {
        int hour = slotStart.atZoneSameInstant(zone).getHour();
        String timeOfDay = (hour < 12) ? "buổi sáng" : (hour < 17) ? "buổi chiều" : "buổi tối";
        StringBuilder sb = new StringBuilder();
        if (Boolean.TRUE.equals(task.getIsRecurring())) {
            sb.append("Duy trì thói quen định kỳ vào khung ").append(timeOfDay).append(".");
        } else {
            sb.append("Xếp hoạt động thường ngày vào khung ").append(timeOfDay).append(" cân bằng tải.");
        }
        if (usedLearnedWindow && preferredWindow != null && !slotStart.isBefore(preferredWindow.start())
                && slotEnd.compareTo(preferredWindow.end()) <= 0) {
            sb.append(String.format(" Khớp thói quen lịch sử AI (~%02d:00).", learnedHour));
        } else if (isFocusTask(task) && peakWindow != null && !slotStart.isBefore(peakWindow.start())
                && slotEnd.compareTo(peakWindow.end()) <= 0) {
            sb.append(" Ưu tiên khung giờ hiệu suất cao đã cài đặt.");
        }
        return sb.toString();
    }

    private String buildRoutineScheduleSummary(
            LocalDate date,
            boolean workDay,
            boolean weekendLeisureMode,
            int scheduledCount,
            int totalMinutes,
            int remainingCount,
            int bufferMinutes,
            boolean pausedForBurnoutGuard) {
        String dateText = date.format(DateTimeFormatter.ofPattern("dd/MM/yyyy"));
        if (!workDay && !weekendLeisureMode) {
            return String.format("Ngày %s không nằm trong ngày làm việc đã cài đặt và tùy chọn cuối tuần đang tắt, nên chưa xếp thêm hoạt động thường ngày.", dateText);
        }
        if (scheduledCount == 0) {
            if (pausedForBurnoutGuard) {
                return String.format("Lịch ngày %s đã đủ tải nên AI không xếp thêm hoạt động thường ngày để tránh quá sức.", dateText);
            }
            return String.format("Không còn hoạt động thường ngày nào cần xếp thêm cho ngày %s (các thói quen đã có lịch hoặc chưa có thói quen lặp lại).", dateText);
        }
        if (pausedForBurnoutGuard && remainingCount > 0) {
            return String.format("Đã xếp %d hoạt động thường ngày (%d phút) cho ngày %s với khoảng nghỉ tối thiểu %d phút; tạm dừng xếp thêm %d hoạt động để tránh quá sức.",
                    scheduledCount, totalMinutes, dateText, bufferMinutes, remainingCount);
        }
        return String.format("Đã xếp %d hoạt động thường ngày (%d phút) cho ngày %s với khoảng nghỉ tối thiểu %d phút giữa các phiên để giữ nhịp bền bỉ.",
                scheduledCount, totalMinutes, dateText, bufferMinutes);
    }

    private String normalizeCategoryType(String categoryName) {
        String normalized = categoryName != null ? categoryName.trim().toLowerCase(Locale.ROOT) : "";
        if (normalized.contains("học") || normalized.contains("study")) return "STUDY";
        if (normalized.contains("sức khỏe") || normalized.contains("health")) return "HEALTH";
        if (normalized.contains("giải trí") || normalized.contains("entertainment")) return "ENTERTAINMENT";
        return "WORK";
    }

    private int getQuadrantRank(String quadrant, String priority) {
        if (quadrant != null && !quadrant.isBlank()) {
            return switch (quadrant.trim().toUpperCase(Locale.ROOT)) {
                case "DO_FIRST" -> 1;
                case "SCHEDULE" -> 2;
                case "DELEGATE" -> 3;
                case "DONT_DO" -> 4;
                default -> rankFromPriority(priority);
            };
        }
        return rankFromPriority(priority);
    }

    private int rankFromPriority(String priority) {
        if ("URGENT".equalsIgnoreCase(priority)) return 1;
        if ("HIGH".equalsIgnoreCase(priority)) return 2;
        if ("LOW".equalsIgnoreCase(priority)) return 4;
        return 2;
    }

    @Override
    public AiNoteSummaryDto.Response summarizeNotes(Long userId, AiNoteSummaryDto.Request request) {
        long startMs = System.currentTimeMillis();
        if (userId == null) {
            throw new IllegalArgumentException("Yêu cầu cần phiên đăng nhập hợp lệ.");
        }
        String customPrompt = request != null && request.prompt() != null ? request.prompt().trim() : "";
        if (customPrompt.length() > 2000) {
            throw new IllegalArgumentException("Yêu cầu tổng hợp ghi chú không được vượt quá 2.000 ký tự.");
        }
        boolean isEnglish = isEnglishRequest(userId, request != null ? request.language() : null);
        if (noteRepository == null) {
            return new AiNoteSummaryDto.Response(
                    isEnglish ? "No note data available yet." : "Chưa có dữ liệu ghi chú khả dụng.",
                    List.of(),
                    List.of(),
                    0,
                    0,
                    "none"
            );
        }

        List<KhongGianLamViec> userWorkspaces = workspaceRepository.findByUserIdOrderByIdAsc(userId);
        Set<Long> blockedWorkspaceIds = userWorkspaces.stream()
                .filter(ws -> Boolean.FALSE.equals(ws.getAiAllowed()) || "TEAM".equalsIgnoreCase(ws.getWorkspaceType()))
                .map(KhongGianLamViec::getId)
                .collect(Collectors.toSet());

        if (request != null && request.workspaceId() != null) {
            Long reqWsId = request.workspaceId();
            KhongGianLamViec targetWs = userWorkspaces.stream()
                    .filter(ws -> Objects.equals(ws.getId(), reqWsId))
                    .findFirst()
                    .orElse(null);
            if (targetWs == null) {
                throw new AccessDeniedException("Bạn không có quyền truy cập không gian làm việc này.");
            }
            if (blockedWorkspaceIds.contains(reqWsId)) {
                throw new AccessDeniedException("Không gian này đang tắt quyền trợ lý AI để bảo vệ dữ liệu riêng tư.");
            }
        }

        List<GhiChu> eligibleNotes = new ArrayList<>();
        int skippedLockedCount = 0;

        if (request != null && request.noteId() != null) {
            GhiChu single = noteRepository.findByIdAndUserIdAndIsDeletedFalse(request.noteId(), userId)
                    .orElseThrow(() -> new com.taskmanager.exception.ResourceNotFoundException(
                            "Không tìm thấy ghi chú #" + request.noteId()));
            if (Boolean.TRUE.equals(single.getIsLocked())) {
                throw new AccessDeniedException("Không thể dùng AI tổng hợp ghi chú đang khóa riêng tư.");
            }
            if (single.getWorkspaceId() != null && blockedWorkspaceIds.contains(single.getWorkspaceId())) {
                throw new AccessDeniedException("Không gian chứa ghi chú này đang tắt quyền trợ lý AI để bảo vệ dữ liệu riêng tư.");
            }
            eligibleNotes.add(single);
        } else {
            List<GhiChu> rawNotes = (request != null && request.workspaceId() != null)
                    ? noteRepository.findByUserIdAndWorkspaceIdAndIsDeletedFalseOrderByIsPinnedDescUpdatedAtDesc(
                            userId, request.workspaceId())
                    : noteRepository.findByUserIdAndIsDeletedFalseOrderByIsPinnedDescUpdatedAtDesc(userId);

            for (GhiChu note : rawNotes) {
                if (note.getWorkspaceId() != null && blockedWorkspaceIds.contains(note.getWorkspaceId())) {
                    continue;
                }
                if (Boolean.TRUE.equals(note.getIsLocked())) {
                    skippedLockedCount++;
                    continue;
                }
                String body = resolveNoteBodyText(note);
                String title = note.getTitle() != null ? note.getTitle().trim() : "";
                if (title.isEmpty() && body.isEmpty()) {
                    continue;
                }
                eligibleNotes.add(note);
                if (eligibleNotes.size() >= 15) {
                    break;
                }
            }
        }

        if (eligibleNotes.isEmpty()) {
            String emptyMsg = skippedLockedCount > 0
                    ? (isEnglish
                            ? String.format("No unlocked notes available to summarize (%d privacy-locked %s skipped).",
                                    skippedLockedCount, skippedLockedCount == 1 ? "note was" : "notes were")
                            : String.format("Không có ghi chú công khai nào để tổng hợp (đã bỏ qua %d ghi chú đang khóa riêng tư).", skippedLockedCount))
                    : (isEnglish
                            ? "You do not have any notes with content in this workspace yet."
                            : "Bạn chưa có ghi chú nào có nội dung trong không gian này để tổng hợp.");
            return new AiNoteSummaryDto.Response(emptyMsg, List.of(), List.of(), 0, skippedLockedCount, "none");
        }

        StringBuilder noteCorpus = new StringBuilder();
        for (int i = 0; i < eligibleNotes.size(); i++) {
            GhiChu n = eligibleNotes.get(i);
            String title = (n.getTitle() != null && !n.getTitle().isBlank())
                    ? n.getTitle().trim()
                    : (isEnglish ? "Untitled" : "Không tiêu đề");
            String body = limitText(resolveNoteBodyText(n), 1200);
            String entry = String.format("%d) [%s%s] %s\n",
                    i + 1,
                    title,
                    Boolean.TRUE.equals(n.getIsPinned()) ? (isEnglish ? " · Pinned" : " · Ghim") : "",
                    body.isEmpty() ? (isEnglish ? "(Empty)" : "(Chưa có nội dung)") : body);
            if (noteCorpus.length() + entry.length() > 12_000) {
                break;
            }
            noteCorpus.append(entry);
        }

        String systemInstruction = isEnglish
                ? """
                        Role: You are SmartTask AI Knowledge Summarizer.
                        Task: Carefully read the personal notes provided and synthesize a concise, practical summary in natural English (even if the notes contain Vietnamese).
                        Return ONLY valid JSON (no extra commentary):
                        {
                          "summary": "2-4 sentence overview highlighting the main theme across the notes in English.",
                          "keyPoints": ["Concise key point 1", "Concise key point 2"],
                          "actionItems": [
                            {
                              "title": "Actionable task extracted from the notes in English (up to 5 items)",
                              "priority": "LOW|MEDIUM|HIGH|URGENT",
                              "categoryType": "WORK|STUDY|HEALTH|ENTERTAINMENT",
                              "estimatedDurationMinutes": 30
                            }
                          ]
                        }
                        If the notes have no clear action items, return "actionItems": [].
                        """
                : """
                        Vai trò: Bạn là Trợ lý tổng hợp kiến thức SmartTask AI.
                        Nhiệm vụ: Đọc kỹ các ghi chú cá nhân được cung cấp và tổng hợp ngắn gọn, súc tích, thực tế bằng tiếng Việt.
                        Trả về đúng định dạng JSON (không giải thích ngoài JSON):
                        {
                          "summary": "Đoạn tóm tắt tổng quan 2-4 câu nêu rõ bức tranh chung hoặc chủ đề chính của ghi chú.",
                          "keyPoints": ["Ý chính ngắn gọn 1", "Ý chính ngắn gọn 2"],
                          "actionItems": [
                            {
                              "title": "Việc cần làm rút ra từ ghi chú (nếu có, tối đa 5 mục)",
                              "priority": "LOW|MEDIUM|HIGH|URGENT",
                              "categoryType": "WORK|STUDY|HEALTH|ENTERTAINMENT",
                              "estimatedDurationMinutes": 30
                            }
                          ]
                        }
                        Nếu ghi chú không có việc cần làm rõ ràng, trả về "actionItems": [].
                        """;

        String userPrompt = (!customPrompt.isEmpty()
                ? (isEnglish ? "User focus question: " : "Trọng tâm người dùng hỏi: ") + customPrompt + "\n\n"
                : "")
                + (isEnglish
                        ? "Notes (" + eligibleNotes.size() + " items):\n"
                        : "Danh sách ghi chú (" + eligibleNotes.size() + " mục):\n")
                + noteCorpus;

        AiNoteSummaryDto.Response finalResponse = null;
        if (geminiApiClient.isConfigured()) {
            Optional<GeminiApiClient.GeneratedContent> aiOut = geminiApiClient.generateJson(
                    GeminiApiClient.AiTask.GENERAL, systemInstruction, userPrompt);
            if (aiOut.isPresent()) {
                try {
                    String jsonText = GeminiApiClient.extractJsonString(aiOut.get().text());
                    JsonNode root = objectMapper.readTree(jsonText);
                    String summary = root.path("summary").asString("").trim();
                    List<String> keyPoints = new ArrayList<>();
                    JsonNode kpNode = root.path("keyPoints");
                    if (kpNode.isArray()) {
                        for (JsonNode kp : kpNode) {
                            String txt = kp.asString("").trim();
                            if (!txt.isEmpty() && keyPoints.size() < 8) {
                                keyPoints.add(txt);
                            }
                        }
                    }
                    List<AiNoteSummaryDto.ActionItem> actionItems = new ArrayList<>();
                    JsonNode aiNode = root.path("actionItems");
                    if (aiNode.isArray()) {
                        for (JsonNode act : aiNode) {
                            String actTitle = act.path("title").asString("").trim();
                            if (actTitle.length() < 2 || actionItems.size() >= 6) continue;
                            int dur = act.path("estimatedDurationMinutes").asInt(45);
                            if (dur < 10 || dur > 480) dur = 45;
                            actionItems.add(new AiNoteSummaryDto.ActionItem(
                                    limitText(actTitle, 200),
                                    normalizeAiPriority(act.path("priority").asString("MEDIUM")),
                                    normalizeAiCategory(act.path("categoryType").asString("WORK")),
                                    dur
                            ));
                        }
                    }
                    if (!summary.isEmpty()) {
                        finalResponse = new AiNoteSummaryDto.Response(
                                summary,
                                keyPoints,
                                actionItems,
                                eligibleNotes.size(),
                                skippedLockedCount,
                                aiOut.get().model()
                        );
                    }
                } catch (Exception e) {
                    log.warn("Loi phan tich JSON tong hop ghi chu ({}).", e.getClass().getSimpleName());
                }
            }
        }

        if (finalResponse == null) {
            finalResponse = buildHeuristicNoteSummary(eligibleNotes, skippedLockedCount, isEnglish);
        }

        aiMemoryService.recordLog(
                userId,
                "NOTE_SUMMARY",
                customPrompt.isEmpty()
                        ? String.format("Tổng hợp %d ghi chú", eligibleNotes.size())
                        : customPrompt,
                Map.of(
                        "noteCount", eligibleNotes.size(),
                        "skippedLockedCount", skippedLockedCount,
                        "modelUsed", finalResponse.modelUsed(),
                        "summary", limitText(finalResponse.summary(), 500)
                ),
                "SUCCESS",
                System.currentTimeMillis() - startMs
        );
        log.info("Da tong hop {} ghi chu bang AI (bo qua {} ghi chu khoa) cho user {}.",
                eligibleNotes.size(), skippedLockedCount, userId);

        return finalResponse;
    }

    private String resolveNoteBodyText(GhiChu note) {
        if (note == null) return "";
        if (note.getPlainText() != null && !note.getPlainText().isBlank()) {
            return note.getPlainText().trim();
        }
        return NoteHtmlSanitizer.extractPlainText(note.getContentHtml());
    }

    private AiNoteSummaryDto.Response buildHeuristicNoteSummary(List<GhiChu> notes, int skippedLockedCount, boolean isEnglish) {
        List<String> keyPoints = new ArrayList<>();
        for (int i = 0; i < Math.min(notes.size(), 6); i++) {
            GhiChu n = notes.get(i);
            String title = (n.getTitle() != null && !n.getTitle().isBlank())
                    ? n.getTitle().trim()
                    : (isEnglish ? "Note" : "Ghi chú");
            String body = resolveNoteBodyText(n).replaceAll("\\s+", " ").trim();
            String preview = body.isEmpty()
                    ? (isEnglish ? "No detailed content yet." : "Chưa có nội dung chi tiết.")
                    : limitText(body, 110);
            keyPoints.add(title + ": " + preview);
        }
        String summary = isEnglish
                ? String.format(
                        "Reviewed your %d latest %s%s. Review the key points below or let AI extract concrete tasks.",
                        notes.size(),
                        notes.size() == 1 ? "note" : "notes",
                        skippedLockedCount > 0 ? " (skipped " + skippedLockedCount + " private notes)" : "")
                : String.format(
                        "Đã rà soát %d ghi chú gần nhất%s. Bạn có thể xem lại các ý trọng tâm bên dưới hoặc nhờ AI bóc tách thành việc cụ thể.",
                        notes.size(),
                        skippedLockedCount > 0 ? " (đã bỏ qua " + skippedLockedCount + " ghi chú riêng tư)" : "");
        return new AiNoteSummaryDto.Response(
                summary,
                keyPoints,
                List.of(),
                notes.size(),
                skippedLockedCount,
                "heuristic-fallback"
        );
    }

}

