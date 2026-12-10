package com.taskmanager.service;

import com.taskmanager.entity.NhatKyAi;
import com.taskmanager.repository.AiSchedulingLogRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.*;

@Slf4j
@Service
@RequiredArgsConstructor
public class AiMemoryService {

    private static final ZoneId VIETNAM_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final DateTimeFormatter DATE_TIME_FMT = DateTimeFormatter.ofPattern("dd/MM HH:mm");

    private final AiSchedulingLogRepository aiSchedulingLogRepository;
    private final JsonMapper objectMapper;

    public record AiHistoryItem(
            Long id,
            String actionType,
            String promptInput,
            String status,
            Integer tokenCount,
            Long executionTimeMs,
            OffsetDateTime createdAt
    ) {}

    /**
     * Ghi nhận toàn bộ lịch sử tương tác AI vào bảng nhatkyai (kèm JSONB phản hồi và ước lượng token).
     * Dùng REQUIRES_NEW để dù giao dịch ngoài có lỗi vẫn lưu vết trạng thái FAILED/SUCCESS an toàn.
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void recordLog(
            Long userId,
            String actionType,
            String promptInput,
            Object responsePayload,
            String status,
            long executionTimeMs) {
        if (userId == null) return;
        try {
            String safeAction = (actionType != null && !actionType.isBlank())
                    ? actionType.trim().toUpperCase(Locale.ROOT)
                    : "NATURAL_PARSING";
            if (safeAction.length() > 50) safeAction = safeAction.substring(0, 50);

            String safePrompt = (promptInput != null && !promptInput.isBlank())
                    ? truncate(promptInput.trim(), 3500)
                    : safeAction;

            String responseJson = serializeToValidJson(responsePayload);
            int estimatedTokens = estimateTokens(safePrompt, responseJson);
            String safeStatus = (status != null && !status.isBlank())
                    ? status.trim().toUpperCase(Locale.ROOT)
                    : "SUCCESS";

            NhatKyAi entry = NhatKyAi.builder()
                    .userId(userId)
                    .actionType(safeAction)
                    .promptInput(safePrompt)
                    .aiResponse(responseJson)
                    .status(safeStatus)
                    .tokenCount(estimatedTokens)
                    .executionTimeMs(Math.max(1L, executionTimeMs))
                    .createdAt(OffsetDateTime.now(VIETNAM_ZONE))
                    .build();
            aiSchedulingLogRepository.save(entry);
        } catch (Exception e) {
            log.warn("Khong the luu lich su AI vao bang nhatkyai cho user {}: {}", userId, e.getMessage());
        }
    }

    /**
     * Đọc & lọc lịch sử nhatkyai của riêng tài khoản này để tạo ngữ cảnh trí nhớ cá nhân hóa cho Gemini AI.
     * Giúp AI hiểu thói quen thời gian, loại công việc thường làm và phong cách đặt lịch của user.
     */
    @Transactional(readOnly = true)
    public String buildPersonalizedMemoryContext(Long userId) {
        if (userId == null) return "";
        try {
            List<NhatKyAi> recent = aiSchedulingLogRepository.findTop20ByUserIdAndStatusOrderByCreatedAtDesc(userId, "SUCCESS");
            if (recent.isEmpty()) return "";

            Map<String, Integer> categoryFreq = new LinkedHashMap<>();
            Map<String, List<Integer>> categoryDurations = new HashMap<>();
            Map<String, List<Integer>> categoryStartHours = new HashMap<>();
            List<String> recentHighlights = new ArrayList<>();

            for (NhatKyAi item : recent) {
                String action = item.getActionType() != null ? item.getActionType() : "";
                String prompt = item.getPromptInput() != null ? item.getPromptInput().trim() : "";

                // Trích xuất mẫu thói quen từ JSONB PhanHoiAI
                if (item.getAiResponse() != null && !item.getAiResponse().isBlank()) {
                    try {
                        JsonNode root = objectMapper.readTree(item.getAiResponse());
                        JsonNode tasksNode = root.path("tasks");
                        if (tasksNode.isArray()) {
                            for (JsonNode t : tasksNode) {
                                collectTaskPattern(t, categoryFreq, categoryDurations, categoryStartHours);
                            }
                        } else if (root.has("categoryType") || root.has("title")) {
                            collectTaskPattern(root, categoryFreq, categoryDurations, categoryStartHours);
                        }
                        JsonNode proposalsNode = root.path("proposals");
                        if (proposalsNode.isArray()) {
                            for (JsonNode p : proposalsNode) {
                                collectTaskPattern(p, categoryFreq, categoryDurations, categoryStartHours);
                            }
                        }
                    } catch (Exception ignored) {
                        // Bỏ qua JSON cũ không đúng cấu trúc
                    }
                }

                if (recentHighlights.size() < 6
                        && "NATURAL_PARSING".equalsIgnoreCase(action)
                        && !prompt.isBlank()) {
                    String timeTag = item.getCreatedAt() != null
                            ? item.getCreatedAt().atZoneSameInstant(VIETNAM_ZONE).format(DATE_TIME_FMT)
                            : "";
                    recentHighlights.add(String.format("  - [%s | %s] %s", timeTag, action, truncate(prompt, 110)));
                }
            }

            if (categoryFreq.isEmpty() && recentHighlights.isEmpty()) {
                return "";
            }

            StringBuilder sb = new StringBuilder();
            sb.append("\n═══ LỊCH SỬ & THÓI QUEN AI CỦA TÀI KHOẢN NÀY (từ bảng nhatkyai) ═══\n");
            sb.append("Hãy tham khảo thói quen thực tế dưới đây để ước lượng thời lượng, chọn khung giờ và phân loại phù hợp hơn với người dùng (nhưng luôn ưu tiên chỉ thị rõ ràng trong câu lệnh mới):\n");

            if (!categoryFreq.isEmpty()) {
                sb.append("• Xu hướng danh mục & khung giờ ưa thích:\n");
                categoryFreq.entrySet().stream()
                        .sorted(Map.Entry.<String, Integer>comparingByValue().reversed())
                        .limit(4)
                        .forEach(entry -> {
                            String cat = entry.getKey();
                            List<Integer> durs = categoryDurations.getOrDefault(cat, List.of());
                            List<Integer> hours = categoryStartHours.getOrDefault(cat, List.of());
                            String avgDur = durs.isEmpty() ? "" : String.format(", thời lượng TB ~%d phút", Math.round(durs.stream().mapToInt(Integer::intValue).average().orElse(60)));
                            String avgHour = hours.isEmpty() ? "" : String.format(", thường làm khoảng %02d:00", Math.round(hours.stream().mapToInt(Integer::intValue).average().orElse(9)));
                            sb.append(String.format("  - %s (%d lần%s%s)\n", cat, entry.getValue(), avgDur, avgHour));
                        });
            }

            if (!recentHighlights.isEmpty()) {
                sb.append("• Các yêu cầu gần đây của tài khoản này:\n");
                for (String h : recentHighlights) {
                    sb.append(h).append("\n");
                }
            }
            return sb.toString();
        } catch (Exception e) {
            log.warn("Khong the doc ngu canh nhatkyai cho user {}: {}", userId, e.getMessage());
            return "";
        }
    }

    /**
     * Trả về bản đồ khung giờ trung bình (0..23) mà user hay chọn cho từng categoryType dựa trên nhatkyai.
     * Dùng để tối ưu thứ tự chọn slot trong Auto-Schedule.
     */
    @Transactional(readOnly = true)
    public Map<String, Integer> getLearnedPreferredHoursByCategory(Long userId) {
        Map<String, Integer> learned = new HashMap<>();
        if (userId == null) return learned;
        try {
            List<NhatKyAi> recent = aiSchedulingLogRepository.findTop20ByUserIdAndStatusOrderByCreatedAtDesc(userId, "SUCCESS");
            Map<String, List<Integer>> hoursByCat = new HashMap<>();
            Map<String, Integer> dummyFreq = new HashMap<>();
            Map<String, List<Integer>> dummyDur = new HashMap<>();
            for (NhatKyAi item : recent) {
                if (item.getAiResponse() == null || item.getAiResponse().isBlank()) continue;
                try {
                    JsonNode root = objectMapper.readTree(item.getAiResponse());
                    if (root.path("tasks").isArray()) {
                        for (JsonNode t : root.path("tasks")) collectTaskPattern(t, dummyFreq, dummyDur, hoursByCat);
                    }
                    if (root.path("proposals").isArray()) {
                        for (JsonNode p : root.path("proposals")) collectTaskPattern(p, dummyFreq, dummyDur, hoursByCat);
                    }
                    if (!root.path("tasks").isArray() && !root.path("proposals").isArray()
                            && (root.has("categoryType") || root.has("title"))) {
                        collectTaskPattern(root, dummyFreq, dummyDur, hoursByCat);
                    }
                } catch (Exception ignored) {}
            }
            for (Map.Entry<String, List<Integer>> entry : hoursByCat.entrySet()) {
                if (!entry.getValue().isEmpty()) {
                    int avg = (int) Math.round(entry.getValue().stream().mapToInt(Integer::intValue).average().orElse(9));
                    learned.put(entry.getKey(), Math.max(0, Math.min(23, avg)));
                }
            }
        } catch (Exception ignored) {}
        return learned;
    }

    @Transactional(readOnly = true)
    public List<AiHistoryItem> getRecentHistory(Long userId, int limit) {
        int safeLimit = Math.max(1, Math.min(30, limit));
        return aiSchedulingLogRepository.findTop30ByUserIdOrderByCreatedAtDesc(userId).stream()
                .limit(safeLimit)
                .map(logItem -> new AiHistoryItem(
                        logItem.getId(),
                        logItem.getActionType(),
                        logItem.getPromptInput(),
                        logItem.getStatus(),
                        logItem.getTokenCount(),
                        logItem.getExecutionTimeMs(),
                        logItem.getCreatedAt()
                ))
                .toList();
    }

    private void collectTaskPattern(
            JsonNode node,
            Map<String, Integer> freq,
            Map<String, List<Integer>> durations,
            Map<String, List<Integer>> startHours) {
        String cat = node.path("categoryType").asString("").trim().toUpperCase(Locale.ROOT);
        if (cat.isEmpty()) return;
        freq.merge(cat, 1, Integer::sum);

        int dur = node.path("estimatedDurationMinutes").asInt(0);
        if (dur <= 0) dur = node.path("durationMinutes").asInt(0);
        if (dur >= 5 && dur <= 600) {
            durations.computeIfAbsent(cat, k -> new ArrayList<>()).add(dur);
        }

        String startStr = node.path("startTime").asString("");
        if (!startStr.isBlank()) {
            try {
                int hour = OffsetDateTime.parse(startStr).atZoneSameInstant(VIETNAM_ZONE).getHour();
                startHours.computeIfAbsent(cat, k -> new ArrayList<>()).add(hour);
            } catch (Exception ignored) {}
        }
    }

    private String serializeToValidJson(Object payload) {
        if (payload == null) return "{}";
        if (payload instanceof String str) {
            String trimmed = str.trim();
            if ((trimmed.startsWith("{") && trimmed.endsWith("}"))
                    || (trimmed.startsWith("[") && trimmed.endsWith("]"))) {
                try {
                    objectMapper.readTree(trimmed);
                    return truncateJsonSafe(trimmed);
                } catch (Exception ignored) {}
            }
            try {
                return objectMapper.writeValueAsString(Map.of("message", truncate(trimmed, 2000)));
            } catch (Exception e) {
                return "{}";
            }
        }
        try {
            return truncateJsonSafe(objectMapper.writeValueAsString(payload));
        } catch (Exception e) {
            return "{\"serialized\":false}";
        }
    }

    private String truncateJsonSafe(String json) {
        if (json.length() <= 16000) return json;
        try {
            return objectMapper.writeValueAsString(Map.of(
                    "truncated", true,
                    "preview", json.substring(0, 1500)
            ));
        } catch (Exception e) {
            return "{\"truncated\":true}";
        }
    }

    private int estimateTokens(String input, String output) {
        int chars = (input != null ? input.length() : 0) + (output != null ? output.length() : 0);
        return Math.max(1, (int) Math.ceil(chars / 3.5));
    }

    private String truncate(String s, int maxLen) {
        if (s == null) return "";
        return s.length() <= maxLen ? s : s.substring(0, maxLen) + "...";
    }
}
