package com.taskmanager.service;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import com.taskmanager.client.gemini.GeminiApiClient;
import com.taskmanager.dto.ProductivityReportDto;
import com.taskmanager.dto.ProductivityReportDto.DailySummaryDto;
import com.taskmanager.dto.ProductivityReportDto.TaskItemDto;
import com.taskmanager.entity.DanhMuc;
import com.taskmanager.entity.NhatKyNangSuat;
import com.taskmanager.entity.NhatKyThoiQuen;
import com.taskmanager.entity.CongViec;
import com.taskmanager.entity.KhoiThoiGian;
import com.taskmanager.repository.CategoryRepository;
import com.taskmanager.repository.HabitLogRepository;
import com.taskmanager.repository.ProductivityLogRepository;
import com.taskmanager.repository.TaskRepository;
import com.taskmanager.repository.TimeBlockRepository;
import com.taskmanager.repository.UserPreferenceRepository;
import com.taskmanager.util.RequestLanguageResolver;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Collectors;

@Slf4j
@Service
@RequiredArgsConstructor
public class ProductivityService {

    private final TaskRepository taskRepository;
    private final ProductivityLogRepository productivityLogRepository;
    private final CategoryRepository categoryRepository;
    private final TimeBlockRepository timeBlockRepository;
    private final HabitLogRepository habitLogRepository;
    private final GeminiApiClient geminiApiClient;
    private final JsonMapper objectMapper;
    private final AiMemoryService aiMemoryService;
    private final UserPreferenceRepository userPreferenceRepository;

    private static final ZoneId VIETNAM_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final DateTimeFormatter TIME_FMT = DateTimeFormatter.ofPattern("HH:mm");
    private static final long COACH_CACHE_TTL_MS = 6 * 60 * 60_000L;

    /** Bộ nhớ đệm nhận xét AI Coach theo "chữ ký số liệu": chỉ gọi lại AI khi số liệu trong ngày thay đổi. */
    private record CachedCoachFeedback(String feedback, String strengths, String tips, long createdAtMs) {}
    private final Map<String, CachedCoachFeedback> coachCache = new ConcurrentHashMap<>();

    /**
     * Không giữ @Transactional bao trùm toàn hàm vì bên trong có gọi HTTP AI bên ngoài;
     * tránh giữ kết nối DB PostgreSQL khi mạng chậm.
     */
    public ProductivityReportDto getDailyReport(Long userId, String dateStr) {
        return getDailyReport(userId, dateStr, false);
    }

    public ProductivityReportDto getDailyReport(Long userId, String dateStr, boolean forceRefresh) {
        LocalDate todayVn = LocalDate.now(VIETNAM_ZONE);
        LocalDate reportDate;
        if (dateStr != null && !dateStr.isBlank()) {
            try {
                reportDate = LocalDate.parse(dateStr.trim());
            } catch (java.time.format.DateTimeParseException ex) {
                throw new IllegalArgumentException("Định dạng ngày báo cáo không hợp lệ (cần YYYY-MM-DD).");
            }
        } else {
            reportDate = todayVn;
        }
        OffsetDateTime nowVn = OffsetDateTime.now(VIETNAM_ZONE);

        // Fetch user tasks, categories, and active time blocks
        List<CongViec> allUserTasks = taskRepository.findByUserId(userId).stream()
                .filter(t -> !"CANCELLED".equalsIgnoreCase(t.getStatus()))
                .toList();
        List<DanhMuc> allCategories = categoryRepository.findByUserId(userId);
        Map<Long, DanhMuc> categoryMap = allCategories.stream()
                .collect(Collectors.toMap(DanhMuc::getId, c -> c, (a, b) -> a));

        List<KhoiThoiGian> allActiveBlocks = timeBlockRepository.findByUserId(userId).stream()
                .filter(this::isActiveBlock)
                .toList();

        Map<Long, List<KhoiThoiGian>> blocksByTaskId = new HashMap<>();
        for (KhoiThoiGian b : allActiveBlocks) {
            if (b.getTaskId() != null) {
                blocksByTaskId.computeIfAbsent(b.getTaskId(), ignored -> new ArrayList<>()).add(b);
            }
        }
        blocksByTaskId.values().forEach(list -> list.sort(Comparator.comparing(KhoiThoiGian::getStartTime)));

        // 1. Separate tasks accurately for reportDate (using both KhoiThoiGian blocks & CongViec dates)
        List<CongViec> completedTodayList = allUserTasks.stream()
                .filter(t -> isCompletedOnDate(t, reportDate, blocksByTaskId))
                .toList();

        List<CongViec> scheduledTodayList = allUserTasks.stream()
                .filter(t -> isScheduledOrDueOnDate(t, reportDate, blocksByTaskId))
                .toList();

        List<CongViec> overdueList = allUserTasks.stream()
                .filter(t -> isOverdueOnDate(t, reportDate, todayVn, nowVn, blocksByTaskId))
                .toList();

        int completedCount = completedTodayList.size();
        int overdueCount = overdueList.size();

        Set<Long> completedTaskIds = completedTodayList.stream()
                .map(CongViec::getId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());

        // Total tasks for the day: tasks scheduled/due today or completed today + standalone calendar blocks
        Set<Long> todayTaskIds = new HashSet<>(completedTaskIds);
        for (CongViec t : scheduledTodayList) {
            if (t.getId() != null) todayTaskIds.add(t.getId());
        }

        // Unlinked KhoiThoiGian blocks on reportDate (e.g. direct time blocks not backed by CongViec row)
        Set<Long> knownTaskIds = allUserTasks.stream()
                .map(CongViec::getId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());
        List<KhoiThoiGian> todayBlocks = allActiveBlocks.stream()
                .filter(tb -> tb.getStartTime().atZoneSameInstant(VIETNAM_ZONE).toLocalDate().isEqual(reportDate))
                .toList();
        List<KhoiThoiGian> standaloneTodayBlocks = todayBlocks.stream()
                .filter(tb -> tb.getTaskId() == null || !knownTaskIds.contains(tb.getTaskId()))
                .toList();

        int standaloneCompletedCount = (int) standaloneTodayBlocks.stream()
                .filter(tb -> "COMPLETED".equalsIgnoreCase(tb.getStatus()))
                .count();
        completedCount += standaloneCompletedCount;
        int totalTasksToday = Math.max(todayTaskIds.size() + standaloneTodayBlocks.size(), completedCount);

        // 2. Focus minutes & focus sessions calculation
        int taskFocusMins = completedTodayList.stream()
                .mapToInt(t -> resolveTaskDurationMinutes(t, blocksByTaskId, reportDate))
                .sum();

        int completedBlockFocusMins = (int) todayBlocks.stream()
                .filter(tb -> "COMPLETED".equalsIgnoreCase(tb.getStatus())
                        || (tb.getTaskId() != null && completedTaskIds.contains(tb.getTaskId())))
                .mapToLong(tb -> Math.max(0, Duration.between(tb.getStartTime(), tb.getEndTime()).toMinutes()))
                .sum();

        int totalFocusMinutes = Math.max(taskFocusMins, completedBlockFocusMins);
        int totalFocusSessions = Math.max(completedCount,
                (int) todayBlocks.stream().filter(tb -> "COMPLETED".equalsIgnoreCase(tb.getStatus())).count());

        // 3. On-time rate (0 when no completed & no overdue tasks on that day)
        BigDecimal onTimeRate = BigDecimal.ZERO;
        if (completedCount + overdueCount > 0) {
            double rate = ((double) completedCount / (completedCount + overdueCount)) * 100.0;
            onTimeRate = BigDecimal.valueOf(Math.min(100.0, Math.max(0.0, rate))).setScale(1, RoundingMode.HALF_UP);
        }

        // 4. Productivity score (0 - 100)
        int score = calculateScore(
                totalTasksToday, completedCount, totalFocusMinutes,
                onTimeRate.doubleValue(), overdueCount, !reportDate.isBefore(todayVn));

        // 5. Streak calculation (unified with block dates & habit check-in logs)
        int streak = calculateStreak(userId, allUserTasks, blocksByTaskId, reportDate, todayVn);

        // 6. Map completed and pending task items (including standalone blocks)
        List<TaskItemDto> completedItems = new ArrayList<>(completedTodayList.stream()
                .map(t -> mapToTaskItemDto(t, categoryMap, blocksByTaskId, reportDate))
                .toList());
        for (KhoiThoiGian sb : standaloneTodayBlocks) {
            if ("COMPLETED".equalsIgnoreCase(sb.getStatus())) {
                completedItems.add(mapStandaloneBlockToItemDto(sb));
            }
        }

        List<TaskItemDto> pendingItems = new ArrayList<>(scheduledTodayList.stream()
                .filter(t -> !completedTaskIds.contains(t.getId()) && !"COMPLETED".equalsIgnoreCase(t.getStatus()))
                .map(t -> mapToTaskItemDto(t, categoryMap, blocksByTaskId, reportDate))
                .toList());
        for (KhoiThoiGian sb : standaloneTodayBlocks) {
            if (!"COMPLETED".equalsIgnoreCase(sb.getStatus())) {
                pendingItems.add(mapStandaloneBlockToItemDto(sb));
            }
        }

        // 7. Build 7-day trend & category distribution early so AI Coach sees weekly + upcoming context
        List<DailySummaryDto> trends = buildWeekTrends(allUserTasks, allActiveBlocks, blocksByTaskId, reportDate, todayVn, nowVn);
        int weeklyCompleted = trends.stream().mapToInt(DailySummaryDto::getCompletedTasks).sum();
        int weeklyFocusMins = trends.stream().mapToInt(DailySummaryDto::getFocusMinutes).sum();
        long upcomingNext7DaysCount = allUserTasks.stream()
                .filter(t -> !"COMPLETED".equalsIgnoreCase(t.getStatus()))
                .filter(t -> {
                    for (int offset = 1; offset <= 7; offset++) {
                        if (isScheduledOrDueOnDate(t, reportDate.plusDays(offset), blocksByTaskId)) return true;
                    }
                    return false;
                })
                .count();

        // 8. AI Coach Insights (always invoke Gemini AI when configured; bypass cache if forceRefresh=true)
        boolean isEnglish = RequestLanguageResolver.resolveIsEnglish(
                null, userPreferenceRepository.findByUserId(userId).orElse(null));
        String aiFeedback = generateFallbackFeedback(score, completedCount, totalTasksToday, totalFocusMinutes);
        String aiStrengths = generateFallbackStrengths(onTimeRate.doubleValue(), completedCount, totalFocusMinutes);
        String aiTips = generateFallbackTips(overdueCount, totalFocusMinutes, totalTasksToday);
        boolean aiFeedbackGenerated = false;

        if (geminiApiClient.isConfigured()) {
            String metricsSignature = String.join("|",
                    String.valueOf(userId), reportDate.toString(),
                    isEnglish ? "en" : "vi",
                    String.valueOf(completedCount), String.valueOf(totalTasksToday),
                    String.valueOf(totalFocusMinutes), String.valueOf(overdueCount),
                    String.valueOf(score), String.valueOf(streak),
                    String.valueOf(weeklyCompleted), String.valueOf(upcomingNext7DaysCount));
            CachedCoachFeedback cached = forceRefresh ? null : coachCache.get(metricsSignature);
            if (cached != null && System.currentTimeMillis() - cached.createdAtMs() < COACH_CACHE_TTL_MS) {
                aiFeedback = cached.feedback();
                aiStrengths = cached.strengths();
                aiTips = cached.tips();
                aiFeedbackGenerated = true;
            } else try {
                String completedTitles = completedTodayList.stream()
                        .map(t -> Boolean.TRUE.equals(t.getIsLocked()) ? (isEnglish ? "private task" : "công việc riêng tư") : t.getTitle())
                        .filter(Objects::nonNull)
                        .limit(5)
                        .collect(Collectors.joining(", "));
                String pendingTitles = pendingItems.stream()
                        .map(item -> Boolean.TRUE.equals(item.getIsLocked()) ? (isEnglish ? "private task" : "công việc riêng tư") : item.getTitle())
                        .filter(Objects::nonNull)
                        .limit(3)
                        .collect(Collectors.joining(", "));
                String prompt = isEnglish
                        ? String.format(
                                "Productivity metrics for %s: completed %d/%d tasks (%s); remaining: %s; focused %d minutes across %d sessions; overdue %d; on-time rate %s%%; score %d/100; streak %d days. Last 7 days: %d tasks completed, %d focus minutes. Next 7 days: %d upcoming tasks.",
                                reportDate, completedCount, totalTasksToday,
                                completedTitles.isBlank() ? "none" : completedTitles,
                                pendingTitles.isBlank() ? "none" : pendingTitles,
                                totalFocusMinutes, totalFocusSessions, overdueCount, onTimeRate, score, streak,
                                weeklyCompleted, weeklyFocusMins, upcomingNext7DaysCount)
                        : String.format(
                                "Số liệu năng suất ngày %s: hoàn thành %d/%d công việc (%s); còn lại: %s; tập trung %d phút qua %d phiên; trễ hạn %d; đúng hạn %s%%; điểm %d/100; chuỗi %d ngày. Tổng 7 ngày qua: %d việc xong, %d phút tập trung. Lịch 7 ngày tới: %d việc sắp tới.",
                                reportDate, completedCount, totalTasksToday,
                                completedTitles.isBlank() ? "không có" : completedTitles,
                                pendingTitles.isBlank() ? "không có" : pendingTitles,
                                totalFocusMinutes, totalFocusSessions, overdueCount, onTimeRate, score, streak,
                                weeklyCompleted, weeklyFocusMins, upcomingNext7DaysCount);
                String systemInstruction = isEnglish
                        ? "You are SmartTask's personal productivity coach. Based on the metrics, return ONLY valid JSON: {\"feedback\": string, \"strengths\": string, \"tips\": string}. Keep feedback <= 2 sentences, strengths = 1 sentence, tips = 1-2 concrete actions. Write natural, encouraging English without emojis or invented numbers."
                        : "Bạn là huấn luyện viên năng suất cá nhân của SmartTask. "
                                + "Dựa trên số liệu, trả về duy nhất JSON hợp lệ dạng {\"feedback\": string, \"strengths\": string, \"tips\": string}. "
                                + "feedback tối đa 2 câu, strengths 1 câu, tips 1-2 gợi ý hành động cụ thể. "
                                + "Viết tiếng Việt tự nhiên, khích lệ, không dùng emoji, không bịa thêm dữ liệu.";

                long aiStart = System.currentTimeMillis();
                Optional<GeminiApiClient.GeneratedContent> generated = geminiApiClient.generateJson(
                        GeminiApiClient.AiTask.REPORT, systemInstruction, prompt);
                if (generated.isPresent()) {
                    JsonNode node = objectMapper.readTree(stripJsonCodeFence(generated.get().text()));
                    String feedback = readAiText(node, "feedback", "", 600);
                    if (!feedback.isBlank()) {
                        aiFeedback = feedback;
                        aiStrengths = readAiText(node, "strengths", aiStrengths, 300);
                        aiTips = readAiText(node, "tips", aiTips, 500);
                        aiFeedbackGenerated = true;
                        if (coachCache.size() > 500) {
                            coachCache.clear();
                        }
                        coachCache.put(metricsSignature, new CachedCoachFeedback(
                                aiFeedback, aiStrengths, aiTips, System.currentTimeMillis()));
                        if (aiMemoryService != null) {
                            aiMemoryService.recordLog(
                                    userId,
                                    "PRODUCTIVITY_COACH",
                                    prompt,
                                    Map.of("reportDate", reportDate.toString(), "score", score,
                                            "feedback", aiFeedback, "tips", aiTips,
                                            "model", generated.get().model()),
                                    "SUCCESS",
                                    System.currentTimeMillis() - aiStart
                            );
                        }
                    }
                }
            } catch (Exception e) {
                log.warn("Khong the tao nhan xet AI Coach ({}).", e.getClass().getSimpleName());
            }
        }

        // 8. Save or update ProductivityLog in PostgreSQL
        try {
            NhatKyNangSuat logEntity = productivityLogRepository.findByUserIdAndReportDate(userId, reportDate)
                    .orElse(NhatKyNangSuat.builder()
                            .userId(userId)
                            .reportDate(reportDate)
                            .build());

            logEntity.setTotalCompletedTasks(completedCount);
            logEntity.setTotalFocusMinutes(totalFocusMinutes);
            logEntity.setOnTimeRate(onTimeRate);
            logEntity.setOverdueTaskCount(overdueCount);
            logEntity.setAiFeedback(aiFeedback);
            productivityLogRepository.save(logEntity);
        } catch (Exception e) {
            log.warn("Khong the luu ProductivityLog ({}).", e.getClass().getSimpleName());
        }

        // 10. Dynamic category distribution (unified with blocks)
        Map<String, Integer> catDist = buildCategoryDistribution(allUserTasks, blocksByTaskId, categoryMap, reportDate);

        return ProductivityReportDto.builder()
                .reportDate(reportDate)
                .totalCompletedTasks(completedCount)
                .totalTasks(totalTasksToday)
                .totalFocusMinutes(totalFocusMinutes)
                .totalFocusSessions(totalFocusSessions)
                .onTimeRate(onTimeRate)
                .overdueTaskCount(overdueCount)
                .productivityScore(score)
                .aiFeedbackGenerated(aiFeedbackGenerated)
                .currentStreakDays(streak)
                .completedTaskItems(completedItems)
                .pendingTaskItems(pendingItems)
                .aiFeedback(aiFeedback)
                .aiStrengths(aiStrengths)
                .aiImprovementTips(aiTips)
                .pastWeekTrends(trends)
                .categoryDistribution(catDist)
                .build();
    }

    private boolean isActiveBlock(KhoiThoiGian block) {
        if (block == null || block.getStartTime() == null || block.getEndTime() == null
                || !block.getEndTime().isAfter(block.getStartTime())) {
            return false;
        }
        String status = block.getStatus() != null ? block.getStatus().trim().toUpperCase(Locale.ROOT) : "";
        return !Set.of("CANCELLED", "CANCELED", "DELETED").contains(status);
    }

    private boolean hasBlockOnDate(CongViec t, LocalDate date, Map<Long, List<KhoiThoiGian>> blocksByTaskId) {
        if (t.getId() == null) return false;
        List<KhoiThoiGian> blocks = blocksByTaskId.get(t.getId());
        if (blocks == null || blocks.isEmpty()) return false;
        return blocks.stream()
                .anyMatch(b -> b.getStartTime().atZoneSameInstant(VIETNAM_ZONE).toLocalDate().isEqual(date));
    }

    private String stripJsonCodeFence(String text) {
        String clean = text == null ? "" : text.trim();
        if (clean.startsWith("```json")) clean = clean.substring(7);
        else if (clean.startsWith("```")) clean = clean.substring(3);
        if (clean.endsWith("```")) clean = clean.substring(0, clean.length() - 3);
        return clean.trim();
    }

    private String readAiText(JsonNode node, String field, String fallback, int maxLength) {
        String value = node.path(field).asString("").trim();
        if (value.isBlank()) return fallback;
        return value.length() <= maxLength ? value : value.substring(0, maxLength).trim();
    }

    private boolean isCompletedOnDate(CongViec t, LocalDate date, Map<Long, List<KhoiThoiGian>> blocksByTaskId) {
        if (!"COMPLETED".equalsIgnoreCase(t.getStatus())) {
            return false;
        }
        if (t.getCompletedAt() != null) {
            return t.getCompletedAt().atZoneSameInstant(VIETNAM_ZONE).toLocalDate().isEqual(date);
        }
        List<KhoiThoiGian> blocks = t.getId() != null ? blocksByTaskId.get(t.getId()) : null;
        if (blocks != null && !blocks.isEmpty()) {
            return blocks.stream()
                    .anyMatch(b -> b.getStartTime().atZoneSameInstant(VIETNAM_ZONE).toLocalDate().isEqual(date));
        }
        if (t.getDueDate() != null && t.getDueDate().atZoneSameInstant(VIETNAM_ZONE).toLocalDate().isEqual(date)) {
            return true;
        }
        if (t.getFixedStartTime() != null && t.getFixedStartTime().atZoneSameInstant(VIETNAM_ZONE).toLocalDate().isEqual(date)) {
            return true;
        }
        if (t.getUpdatedAt() != null && t.getUpdatedAt().atZoneSameInstant(VIETNAM_ZONE).toLocalDate().isEqual(date)) {
            return true;
        }
        return false;
    }

    private boolean isScheduledOrDueOnDate(CongViec t, LocalDate date, Map<Long, List<KhoiThoiGian>> blocksByTaskId) {
        if ("CANCELLED".equalsIgnoreCase(t.getStatus())) {
            return false;
        }
        if (hasBlockOnDate(t, date, blocksByTaskId)) {
            return true;
        }
        if (t.getDueDate() != null && t.getDueDate().atZoneSameInstant(VIETNAM_ZONE).toLocalDate().isEqual(date)) {
            return true;
        }
        if (t.getFixedStartTime() != null && t.getFixedStartTime().atZoneSameInstant(VIETNAM_ZONE).toLocalDate().isEqual(date)) {
            return true;
        }
        // Chỉ fallback theo createdAt nếu công việc chưa gắn khối thời gian hay hạn chót nào
        boolean hasAnySchedule = (t.getId() != null && blocksByTaskId.containsKey(t.getId()))
                || t.getDueDate() != null
                || t.getFixedStartTime() != null;
        return !hasAnySchedule
                && t.getCreatedAt() != null
                && t.getCreatedAt().atZoneSameInstant(VIETNAM_ZONE).toLocalDate().isEqual(date);
    }

    private boolean isOverdueOnDate(
            CongViec t,
            LocalDate reportDate,
            LocalDate todayVn,
            OffsetDateTime nowVn,
            Map<Long, List<KhoiThoiGian>> blocksByTaskId) {
        if ("COMPLETED".equalsIgnoreCase(t.getStatus()) || "CANCELLED".equalsIgnoreCase(t.getStatus())) {
            return false;
        }
        if ("OVERDUE".equalsIgnoreCase(t.getStatus())) {
            return true;
        }
        if (t.getDueDate() != null) {
            LocalDate dueLocalDate = t.getDueDate().atZoneSameInstant(VIETNAM_ZONE).toLocalDate();
            if (dueLocalDate.isBefore(reportDate)) {
                return true;
            }
            if (reportDate.isEqual(todayVn) && dueLocalDate.isEqual(todayVn) && t.getDueDate().isBefore(nowVn)) {
                return true;
            }
        }
        List<KhoiThoiGian> blocks = t.getId() != null ? blocksByTaskId.get(t.getId()) : null;
        if (blocks != null && !blocks.isEmpty()) {
            KhoiThoiGian latest = blocks.get(blocks.size() - 1);
            LocalDate blockDate = latest.getStartTime().atZoneSameInstant(VIETNAM_ZONE).toLocalDate();
            if (reportDate.isEqual(todayVn)) {
                return !blockDate.isAfter(todayVn) && latest.getEndTime().isBefore(nowVn);
            }
            return blockDate.isEqual(reportDate);
        }
        return false;
    }

    private int resolveTaskDurationMinutes(
            CongViec t,
            Map<Long, List<KhoiThoiGian>> blocksByTaskId,
            LocalDate reportDate) {
        if (t.getActualDurationMinutes() != null && t.getActualDurationMinutes() > 0) {
            return t.getActualDurationMinutes();
        }
        KhoiThoiGian block = findBestBlockForDate(t, blocksByTaskId, reportDate);
        if (block != null) {
            long mins = Duration.between(block.getStartTime(), block.getEndTime()).toMinutes();
            if (mins > 0) return (int) mins;
        }
        if (t.getEstimatedDurationMinutes() != null && t.getEstimatedDurationMinutes() > 0) {
            return t.getEstimatedDurationMinutes();
        }
        return 30;
    }

    private KhoiThoiGian findBestBlockForDate(
            CongViec t,
            Map<Long, List<KhoiThoiGian>> blocksByTaskId,
            LocalDate reportDate) {
        if (t.getId() == null) return null;
        List<KhoiThoiGian> blocks = blocksByTaskId.get(t.getId());
        if (blocks == null || blocks.isEmpty()) return null;
        for (KhoiThoiGian b : blocks) {
            if (b.getStartTime().atZoneSameInstant(VIETNAM_ZONE).toLocalDate().isEqual(reportDate)) {
                return b;
            }
        }
        return blocks.get(0);
    }

    private int calculateScore(
            int total,
            int completed,
            int focusMinutes,
            double onTimeRate,
            int overdue,
            boolean isCurrentOrFutureDay) {
        if (total == 0 && completed == 0 && focusMinutes == 0 && overdue == 0) {
            return 75; // Ngày trống lịch giữ điểm nền trung tính
        }
        if (completed == 0 && focusMinutes == 0 && overdue == 0 && total > 0 && isCurrentOrFutureDay) {
            return 65; // Đã có kế hoạch cho hôm nay và chưa trễ hạn công việc nào
        }
        double baseFloor = (overdue == 0) ? 40.0 : 25.0;
        double completionPart = Math.min(1.0, (double) completed / Math.max(total, 1)) * 35.0;
        double focusPart = Math.min(focusMinutes / 6.0, 15.0);
        double effectiveOnTime = (completed + overdue > 0)
                ? onTimeRate
                : (isCurrentOrFutureDay ? 100.0 : 50.0);
        double punctualityPart = (effectiveOnTime / 100.0) * 10.0;
        double totalScore = baseFloor + completionPart + focusPart + punctualityPart;
        if (overdue > 0) {
            totalScore -= Math.min(overdue * 5.0, 15.0);
        }
        return (int) Math.max(20, Math.min(100, Math.round(totalScore)));
    }

    /**
     * Thu thập toàn bộ ngày có công việc hoàn thành vào HashSet trong 1 lượt duyệt O(N)
     * thay cho vòng lặp quét lại toàn bộ danh sách công việc tối đa 365 lần (O(365 * N)).
     */
    private Set<LocalDate> collectCompletedDates(
            Long userId,
            List<CongViec> allTasks,
            Map<Long, List<KhoiThoiGian>> blocksByTaskId) {
        Set<LocalDate> completedDates = new HashSet<>(allTasks.size() * 2);
        for (CongViec t : allTasks) {
            if (!"COMPLETED".equalsIgnoreCase(t.getStatus())) {
                continue;
            }
            if (t.getCompletedAt() != null) {
                completedDates.add(t.getCompletedAt().atZoneSameInstant(VIETNAM_ZONE).toLocalDate());
                continue;
            }
            List<KhoiThoiGian> blocks = t.getId() != null ? blocksByTaskId.get(t.getId()) : null;
            if (blocks != null && !blocks.isEmpty()) {
                for (KhoiThoiGian b : blocks) {
                    completedDates.add(b.getStartTime().atZoneSameInstant(VIETNAM_ZONE).toLocalDate());
                }
                continue;
            }
            if (t.getDueDate() != null) {
                completedDates.add(t.getDueDate().atZoneSameInstant(VIETNAM_ZONE).toLocalDate());
            }
            if (t.getFixedStartTime() != null) {
                completedDates.add(t.getFixedStartTime().atZoneSameInstant(VIETNAM_ZONE).toLocalDate());
            }
            if (t.getUpdatedAt() != null) {
                completedDates.add(t.getUpdatedAt().atZoneSameInstant(VIETNAM_ZONE).toLocalDate());
            }
        }
        if (userId != null) {
            for (NhatKyThoiQuen h : habitLogRepository.findByUserIdOrderByCheckInDateDesc(userId)) {
                if ("COMPLETED".equalsIgnoreCase(h.getStatus()) && h.getCheckInDate() != null) {
                    completedDates.add(h.getCheckInDate());
                }
            }
        }
        return completedDates;
    }

    private int calculateStreak(
            Long userId,
            List<CongViec> allTasks,
            Map<Long, List<KhoiThoiGian>> blocksByTaskId,
            LocalDate anchorDate,
            LocalDate todayVn) {
        Set<LocalDate> completedDates = collectCompletedDates(userId, allTasks, blocksByTaskId);
        int streak = 0;
        LocalDate cur = anchorDate;
        if (!completedDates.contains(anchorDate) && cur.isEqual(todayVn)) {
            cur = cur.minusDays(1);
        }

        while (streak < 365 && completedDates.contains(cur)) {
            streak++;
            cur = cur.minusDays(1);
        }
        return streak;
    }

    private List<DailySummaryDto> buildWeekTrends(
            List<CongViec> allTasks,
            List<KhoiThoiGian> allActiveBlocks,
            Map<Long, List<KhoiThoiGian>> blocksByTaskId,
            LocalDate anchorDate,
            LocalDate todayVn,
            OffsetDateTime nowVn) {
        List<DailySummaryDto> list = new ArrayList<>(7);
        String[] dayNames = {"CN", "T2", "T3", "T4", "T5", "T6", "T7"};
        LocalDate windowStart = anchorDate.minusDays(6);

        Set<Long> knownTaskIds = allTasks.stream()
                .map(CongViec::getId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());

        // Lập chỉ mục khối thời gian 7 ngày vào HashMap<LocalDate, List<KhoiThoiGian>> trong 1 lượt O(B)
        Map<LocalDate, List<KhoiThoiGian>> blocksByDate = new HashMap<>(16);
        for (KhoiThoiGian tb : allActiveBlocks) {
            LocalDate blockDate = tb.getStartTime().atZoneSameInstant(VIETNAM_ZONE).toLocalDate();
            if (!blockDate.isBefore(windowStart) && !blockDate.isAfter(anchorDate)) {
                blocksByDate.computeIfAbsent(blockDate, ignored -> new ArrayList<>()).add(tb);
            }
        }

        for (int i = 6; i >= 0; i--) {
            LocalDate d = anchorDate.minusDays(i);
            int dayOfWeekIdx = d.getDayOfWeek().getValue() % 7;
            String dayName = dayNames[dayOfWeekIdx];

            List<CongViec> dayCompletedTasks = new ArrayList<>();
            Set<Long> dayCompletedIds = new HashSet<>();
            int dayTaskTotal = 0;
            int dayOverdue = 0;
            for (CongViec t : allTasks) {
                boolean completedOnDay = isCompletedOnDate(t, d, blocksByTaskId);
                if (completedOnDay) {
                    dayCompletedTasks.add(t);
                    if (t.getId() != null) {
                        dayCompletedIds.add(t.getId());
                    }
                    dayTaskTotal++;
                } else if (isScheduledOrDueOnDate(t, d, blocksByTaskId)) {
                    dayTaskTotal++;
                }
                if (isOverdueOnDate(t, d, todayVn, nowVn, blocksByTaskId)) {
                    dayOverdue++;
                }
            }

            List<KhoiThoiGian> dayBlocks = blocksByDate.getOrDefault(d, List.of());
            int standaloneTotal = 0;
            int standaloneCompleted = 0;
            int dayBlockFocus = 0;
            for (KhoiThoiGian tb : dayBlocks) {
                boolean isStandalone = tb.getTaskId() == null || !knownTaskIds.contains(tb.getTaskId());
                boolean isBlockCompleted = "COMPLETED".equalsIgnoreCase(tb.getStatus());
                if (isStandalone) {
                    standaloneTotal++;
                    if (isBlockCompleted) {
                        standaloneCompleted++;
                    }
                }
                if (isBlockCompleted || (tb.getTaskId() != null && dayCompletedIds.contains(tb.getTaskId()))) {
                    dayBlockFocus += (int) Math.max(0, Duration.between(tb.getStartTime(), tb.getEndTime()).toMinutes());
                }
            }

            int dayCompleted = dayCompletedTasks.size() + standaloneCompleted;
            int dayTotal = Math.max(dayTaskTotal + standaloneTotal, dayCompleted);

            int dayTaskFocus = 0;
            for (CongViec t : dayCompletedTasks) {
                dayTaskFocus += resolveTaskDurationMinutes(t, blocksByTaskId, d);
            }

            int actualFocus = Math.max(dayTaskFocus, dayBlockFocus);
            double dayOnTime = (dayCompleted + dayOverdue > 0)
                    ? ((double) dayCompleted / (dayCompleted + dayOverdue)) * 100.0
                    : 0.0;
            int dayScore = calculateScore(
                    dayTotal, dayCompleted, actualFocus, dayOnTime, dayOverdue, !d.isBefore(todayVn));

            list.add(DailySummaryDto.builder()
                    .date(d)
                    .dayOfWeek(dayName)
                    .completedTasks(dayCompleted)
                    .focusMinutes(actualFocus)
                    .score(dayScore)
                    .build());
        }
        return list;
    }

    private TaskItemDto mapStandaloneBlockToItemDto(KhoiThoiGian block) {
        String startFmt = block.getStartTime().atZoneSameInstant(VIETNAM_ZONE).format(TIME_FMT);
        String endFmt = block.getEndTime().atZoneSameInstant(VIETNAM_ZONE).format(TIME_FMT);
        int mins = (int) Math.max(15, Duration.between(block.getStartTime(), block.getEndTime()).toMinutes());
        String color = (block.getColorCode() != null && !block.getColorCode().isBlank())
                ? block.getColorCode().trim()
                : "#74678D";
        return TaskItemDto.builder()
                .id(block.getId())
                .title(block.getTitle() != null && !block.getTitle().isBlank() ? block.getTitle() : "Lịch trình")
                .priority("MEDIUM")
                .durationMinutes(mins)
                .categoryName("Lịch trình")
                .categoryColor(color)
                .status(block.getStatus() != null ? block.getStatus() : "SCHEDULED")
                .dueTimeStr(startFmt + " – " + endFmt)
                .isLocked(Boolean.TRUE.equals(block.getIsLocked()))
                .build();
    }

    private Map<String, Integer> buildCategoryDistribution(
            List<CongViec> allTasks,
            Map<Long, List<KhoiThoiGian>> blocksByTaskId,
            Map<Long, DanhMuc> categoryMap,
            LocalDate reportDate) {
        Map<String, Integer> catDist = new LinkedHashMap<>();

        List<CongViec> targetTasks = allTasks.stream()
                .filter(t -> isCompletedOnDate(t, reportDate, blocksByTaskId)
                        || isScheduledOrDueOnDate(t, reportDate, blocksByTaskId))
                .toList();

        if (targetTasks.isEmpty()) {
            // Fallback to tasks within 7-day window ending on reportDate (avoid arbitrary empty-day mismatch)
            Set<CongViec> weeklyTasks = new LinkedHashSet<>();
            for (int i = 6; i >= 0; i--) {
                LocalDate d = reportDate.minusDays(i);
                for (CongViec t : allTasks) {
                    if (isCompletedOnDate(t, d, blocksByTaskId) || isScheduledOrDueOnDate(t, d, blocksByTaskId)) {
                        weeklyTasks.add(t);
                    }
                }
            }
            targetTasks = new ArrayList<>(weeklyTasks);
        }

        for (CongViec t : targetTasks) {
            String catName = "Chung";
            if (t.getCategoryId() != null && categoryMap.containsKey(t.getCategoryId())) {
                catName = categoryMap.get(t.getCategoryId()).getName();
            }
            catDist.put(catName, catDist.getOrDefault(catName, 0) + 1);
        }

        if (catDist.isEmpty()) {
            catDist.put("Công việc", 0);
            catDist.put("Học tập", 0);
            catDist.put("Sức khỏe", 0);
            catDist.put("Giải trí", 0);
        }

        return catDist;
    }

    private TaskItemDto mapToTaskItemDto(
            CongViec t,
            Map<Long, DanhMuc> categoryMap,
            Map<Long, List<KhoiThoiGian>> blocksByTaskId,
            LocalDate reportDate) {
        String catName = "Chung";
        String catColor = "#426C67";
        if (t.getCategoryId() != null && categoryMap.containsKey(t.getCategoryId())) {
            DanhMuc c = categoryMap.get(t.getCategoryId());
            catName = c.getName();
            if (c.getColorCode() != null && !c.getColorCode().isBlank()) {
                catColor = c.getColorCode();
            }
        }

        KhoiThoiGian block = findBestBlockForDate(t, blocksByTaskId, reportDate);
        String dueStr = "Chưa đặt giờ";
        if (block != null) {
            String startFmt = block.getStartTime().atZoneSameInstant(VIETNAM_ZONE).format(TIME_FMT);
            String endFmt = block.getEndTime().atZoneSameInstant(VIETNAM_ZONE).format(TIME_FMT);
            dueStr = startFmt + " – " + endFmt;
        } else if (t.getFixedStartTime() != null) {
            dueStr = t.getFixedStartTime().atZoneSameInstant(VIETNAM_ZONE).format(TIME_FMT);
        } else if (t.getDueDate() != null) {
            dueStr = t.getDueDate().atZoneSameInstant(VIETNAM_ZONE).format(TIME_FMT);
        }

        int duration = resolveTaskDurationMinutes(t, blocksByTaskId, reportDate);

        return TaskItemDto.builder()
                .id(t.getId())
                .title(t.getTitle())
                .priority(t.getPriority() != null ? t.getPriority() : "MEDIUM")
                .durationMinutes(duration)
                .categoryName(catName)
                .categoryColor(catColor)
                .status(t.getStatus())
                .dueTimeStr(dueStr)
                .isLocked(Boolean.TRUE.equals(t.getIsLocked()))
                .build();
    }

    private String generateFallbackFeedback(int score, int completed, int total, int focusMins) {
        if (score >= 85) {
            return "Bạn đang duy trì nhịp độ làm việc ổn định với điểm năng suất " + score + "/100, kiểm soát tốt thời gian tập trung và tiến độ công việc.";
        } else if (completed > 0) {
            return "Bạn đã hoàn thành " + completed + " công việc với tổng cộng " + focusMins + " phút tập trung. Tiếp tục giữ nhịp làm việc đều đặn trong các khung giờ tiếp theo.";
        } else if (total > 0) {
            return "Trong ngày có " + total + " công việc trong kế hoạch. Hãy ưu tiên hoàn thành dứt điểm một đầu việc quan trọng nhất để tạo đà.";
        } else {
            return "Ngày này chưa ghi nhận công việc nào trong lịch. Bạn có thể dùng thời gian để nghỉ ngơi hoặc lên kế hoạch cho các ngày tới.";
        }
    }

    private String generateFallbackStrengths(double onTimeRate, int completed, int focusMins) {
        if (onTimeRate >= 95.0 && completed > 0) {
            return "Kỷ luật thời gian tốt, duy trì tỷ lệ đúng hạn " + onTimeRate + "%.";
        } else if (focusMins >= 60) {
            return "Duy trì thời lượng tập trung ổn định với " + focusMins + " phút ghi nhận.";
        } else if (completed > 0) {
            return "Chủ động hoàn thành các mục tiêu đã lên lịch trong ngày.";
        } else {
            return "Lịch trình còn nhiều khoảng trống linh hoạt cho kế hoạch mới.";
        }
    }

    private String generateFallbackTips(int overdue, int focusMins, int total) {
        if (overdue > 0) {
            return "Rà soát và dời lịch hoặc xử lý gọn " + overdue + " công việc quá hạn để tránh dồn việc.";
        } else if (focusMins < 45 && total > 0) {
            return "Chia công việc thành các khối tập trung 25–45 phút để dễ khởi động và theo dõi tiến độ.";
        } else {
            return "Giữ khoảng đệm 10–15 phút giữa các phiên làm việc để duy trì sự tỉnh táo.";
        }
    }
}
