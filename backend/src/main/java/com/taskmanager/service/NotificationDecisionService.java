package com.taskmanager.service;

import com.taskmanager.entity.CaiDatNguoiDung;
import com.taskmanager.entity.CongViec;
import com.taskmanager.entity.KhoiThoiGian;
import com.taskmanager.entity.NguoiDung;
import com.taskmanager.entity.ThongBao;
import com.taskmanager.realtime.RealtimeEventService;
import com.taskmanager.repository.NotificationRepository;
import com.taskmanager.repository.TaskRepository;
import com.taskmanager.repository.TimeBlockRepository;
import com.taskmanager.repository.UserPreferenceRepository;
import com.taskmanager.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.DateTimeException;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.*;

/**
 * Động cơ Quyết định Thông báo Thông minh (Smart Notification Decision Engine):
 * - Tải lịch sử thông báo của từng tài khoản 1 lần duy nhất và lập chỉ mục bằng HashMap (NotificationDedupIndex)
 *   để loại bỏ hoàn toàn truy vấn N+1 trong vòng lặp quét định kỳ mỗi 30 giây.
 * - Tự động đánh dấu đã đọc (auto-resolve) các nhắc nhở hạn/lịch cũ khi công việc đã hoàn thành hoặc bị xóa.
 * - Tôn trọng múi giờ cá nhân, thời gian nhắc trước (NhacNhoTruocPhut) và khung giờ Không làm phiền (DND).
 * - Loại trừ hoàn toàn các công việc và khối thời gian đã COMPLETED hoặc CANCELLED.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class NotificationDecisionService {

    private static final ZoneId VN_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final DateTimeFormatter TIME_FORMATTER = DateTimeFormatter.ofPattern("HH:mm");
    private static final DateTimeFormatter DATE_TIME_FORMATTER = DateTimeFormatter.ofPattern("HH:mm 'ngày' dd/MM");

    private static final Set<String> FINISHED_TASK_STATUSES = Set.of("COMPLETED", "CANCELLED", "CANCELED");
    private static final Set<String> FINISHED_BOARD_STATUSES = Set.of("DONE", "ARCHIVED");
    private static final Set<String> INACTIVE_BLOCK_STATUSES = Set.of("COMPLETED", "CANCELLED", "CANCELED", "DELETED");
    private static final Set<String> CANCELLED_BLOCK_STATUSES = Set.of("CANCELLED", "CANCELED", "DELETED");
    private static final Set<String> HIGH_PRIORITIES = Set.of("URGENT", "HIGH");

    private final TaskRepository taskRepository;
    private final TimeBlockRepository timeBlockRepository;
    private final NotificationRepository notificationRepository;
    private final UserRepository userRepository;
    private final UserPreferenceRepository userPreferenceRepository;

    @Autowired(required = false)
    private RealtimeEventService realtimeEventService;

    /**
     * Chỉ mục khử trùng lặp trong bộ nhớ sử dụng HashMap (O(1) lookup) thay cho hàng chục truy vấn EXISTS/user.
     */
    private static final class NotificationDedupIndex {
        private final Map<Long, List<ThongBao>> byTaskId = new HashMap<>();
        private final Map<String, OffsetDateTime> latestCreatedByExactTitle = new HashMap<>();
        private OffsetDateTime latestAiSuggestionAt;
        private OffsetDateTime latestDailyProgressAt;

        static NotificationDedupIndex fromAllUserNotifications(List<ThongBao> notifications) {
            NotificationDedupIndex index = new NotificationDedupIndex();
            if (notifications != null) {
                for (ThongBao n : notifications) {
                    index.register(n);
                }
            }
            return index;
        }

        void register(ThongBao n) {
            if (n == null) {
                return;
            }
            if (n.getTaskId() != null) {
                byTaskId.computeIfAbsent(n.getTaskId(), ignored -> new ArrayList<>()).add(n);
            }
            String title = n.getTitle();
            OffsetDateTime createdAt = n.getCreatedAt();
            if (title != null && createdAt != null) {
                latestCreatedByExactTitle.merge(title, createdAt, (a, b) -> a.isAfter(b) ? a : b);
                if (title.startsWith("Đề xuất xếp lịch")
                        && (latestAiSuggestionAt == null || createdAt.isAfter(latestAiSuggestionAt))) {
                    latestAiSuggestionAt = createdAt;
                }
                if (title.startsWith("Tiến độ hôm nay:")
                        && (latestDailyProgressAt == null || createdAt.isAfter(latestDailyProgressAt))) {
                    latestDailyProgressAt = createdAt;
                }
            }
        }

        boolean hasTaskNoticeStartingWith(Long taskId, String prefix) {
            if (taskId == null || prefix == null) {
                return false;
            }
            List<ThongBao> list = byTaskId.get(taskId);
            if (list == null) {
                return false;
            }
            for (ThongBao n : list) {
                if (n.getTitle() != null && n.getTitle().startsWith(prefix)) {
                    return true;
                }
            }
            return false;
        }

        boolean hasTaskNoticeStartingWithAfter(Long taskId, String prefix, OffsetDateTime after) {
            if (taskId == null || prefix == null) {
                return false;
            }
            List<ThongBao> list = byTaskId.get(taskId);
            if (list == null) {
                return false;
            }
            for (ThongBao n : list) {
                if (n.getTitle() != null
                        && n.getTitle().startsWith(prefix)
                        && n.getCreatedAt() != null
                        && n.getCreatedAt().isAfter(after)) {
                    return true;
                }
            }
            return false;
        }

        boolean hasExactTitleAfter(String exactTitle, OffsetDateTime after) {
            if (exactTitle == null) {
                return false;
            }
            OffsetDateTime latest = latestCreatedByExactTitle.get(exactTitle);
            return latest != null && latest.isAfter(after);
        }

        boolean hasAiSuggestionAfter(OffsetDateTime after) {
            return latestAiSuggestionAt != null && latestAiSuggestionAt.isAfter(after);
        }

        boolean hasDailyProgressAfter(OffsetDateTime after) {
            return latestDailyProgressAt != null && latestDailyProgressAt.isAfter(after);
        }
    }

    @Scheduled(fixedDelay = 30000)
    public void scheduledEvaluationForAllUsers() {
        try {
            List<NguoiDung> users = userRepository.findAll();
            for (NguoiDung u : users) {
                if (u == null || u.getId() == null || Boolean.FALSE.equals(u.getIsActive())) {
                    continue;
                }
                try {
                    evaluateAndGenerateNotifications(u.getId(), true);
                } catch (Exception userEx) {
                    log.warn("Loi quet thong bao cho user {}: {}", u.getId(), userEx.getMessage());
                }
            }
        } catch (Exception e) {
            log.error("Loi khi chay quet dinh ky thuat toan thong bao: {}", e.getMessage());
        }
    }

    @Transactional
    public List<ThongBao> evaluateAndGenerateNotifications(Long userId) {
        return evaluateAndGenerateNotifications(userId, false);
    }

    @Transactional
    public List<ThongBao> evaluateAndGenerateNotifications(Long userId, boolean respectDnd) {
        CaiDatNguoiDung pref = userPreferenceRepository.findByUserId(userId).orElse(null);
        ZoneId userZone = resolveUserZone(pref);
        OffsetDateTime now = OffsetDateTime.now(userZone);
        LocalDate todayLocal = now.toLocalDate();

        int reminderLeadMinutes = (pref != null && pref.getReminderMinutesBefore() != null)
                ? Math.max(5, Math.min(180, pref.getReminderMinutesBefore()))
                : 15;
        boolean aiAutoFindSlotEnabled = pref == null || !Boolean.FALSE.equals(pref.getAiAutoFindSlot());

        Map<Long, CongViec> taskById = loadMergedTasksById(userId);
        List<CongViec> allTasks = new ArrayList<>(taskById.values());
        List<KhoiThoiGian> allBlocks = timeBlockRepository.findByUserId(userId);

        // Tải toàn bộ thông báo của user 1 lần duy nhất để lập chỉ mục HashMap (zero N+1)
        List<ThongBao> allUserNotifications = notificationRepository.findByUserId(userId);
        List<ThongBao> activeNotifications = extractSortedActiveNotifications(allUserNotifications);
        NotificationDedupIndex dedupIndex = NotificationDedupIndex.fromAllUserNotifications(allUserNotifications);

        // 0. Tự động đánh dấu đã đọc các cảnh báo hạn/lịch lỗi thời của công việc đã xong hoặc bị xóa
        autoResolveStaleNotifications(userId, now, taskById, activeNotifications);

        // Tôn trọng khung giờ Không làm phiền (DND) khi quét nền
        if (respectDnd && pref != null && isWithinDndWindow(now.toLocalTime(), pref.getDndStartTime(), pref.getDndEndTime())) {
            return activeNotifications;
        }

        List<CongViec> pendingTasks = allTasks.stream()
                .filter(t -> !isFinishedOrCancelled(t))
                .toList();

        List<KhoiThoiGian> activePendingBlocks = allBlocks.stream()
                .filter(b -> isPendingBlock(b, taskById))
                .sorted(Comparator.comparing(KhoiThoiGian::getStartTime, Comparator.nullsLast(Comparator.naturalOrder())))
                .toList();

        Map<Long, List<KhoiThoiGian>> activeBlocksByTaskId = groupBlocksByTaskId(activePendingBlocks);
        List<ThongBao> newlyGenerated = new ArrayList<>();

        // 1. Cảnh báo quá hạn, sắp đến hạn & khung giờ bỏ lỡ
        evaluateDeadlineAndMissedBlockAlerts(
                userId, now, userZone, pendingTasks, activeBlocksByTaskId, dedupIndex, newlyGenerated);

        // 2. Nhắc nhở lịch trình sắp diễn ra
        evaluateUpcomingScheduleReminders(
                userId, now, userZone, reminderLeadMinutes, activePendingBlocks, taskById, dedupIndex, newlyGenerated);

        // 3. Phát hiện xung đột / trùng lịch trong 48 giờ tới
        evaluateScheduleConflictAlerts(
                userId, now, userZone, activePendingBlocks, taskById, dedupIndex, newlyGenerated);

        // 4. Đề xuất AI tự động xếp lịch cho công việc ưu tiên cao chưa có khung giờ
        evaluateAiSchedulingSuggestion(
                userId, now, aiAutoFindSlotEnabled, pendingTasks, allBlocks, dedupIndex, newlyGenerated);

        // 5. Ghi nhận mốc tiến độ hoàn thành trong ngày
        evaluateDailyProgressMilestone(
                userId, now, userZone, todayLocal, allTasks, allBlocks, taskById, dedupIndex, newlyGenerated);

        if (!newlyGenerated.isEmpty()) {
            notificationRepository.saveAll(newlyGenerated);
            log.info("Notification Decision Engine created {} new notifications for user {}", newlyGenerated.size(), userId);
            if (realtimeEventService != null) {
                realtimeEventService.publishToUser(userId, "NOTIFICATIONS", "CREATED", null, null);
            }
            return notificationRepository.findActiveByUserId(userId);
        }

        return activeNotifications;
    }

    private void evaluateDeadlineAndMissedBlockAlerts(
            Long userId,
            OffsetDateTime now,
            ZoneId userZone,
            List<CongViec> pendingTasks,
            Map<Long, List<KhoiThoiGian>> activeBlocksByTaskId,
            NotificationDedupIndex dedupIndex,
            List<ThongBao> newlyGenerated) {
        OffsetDateTime recent12hCutoff = now.minusHours(12);
        OffsetDateTime recent24hCutoff = now.minusHours(24);
        OffsetDateTime overdueTaskCutoff = now.minusDays(7);
        OffsetDateTime missedBlockCutoff = now.minusHours(18);

        for (CongViec task : pendingTasks) {
            OffsetDateTime due = task.getDueDate() != null ? task.getDueDate() : task.getFixedEndTime();
            if (due != null) {
                if (due.isBefore(now)) {
                    if (!due.isBefore(overdueTaskCutoff)) {
                        boolean alreadyOverdueNotified =
                                dedupIndex.hasTaskNoticeStartingWith(task.getId(), "Quá hạn:")
                                        || dedupIndex.hasTaskNoticeStartingWith(task.getId(), "⚠️ Quá hạn");
                        if (!alreadyOverdueNotified) {
                            long minsOverdue = Math.max(1, Duration.between(due, now).toMinutes());
                            appendNotice(newlyGenerated, dedupIndex, buildNotice(
                                    userId,
                                    task.getId(),
                                    "alert",
                                    "Quá hạn: " + safeTaskTitle(task),
                                    "Đã trễ " + formatDuration(minsOverdue) + " (hạn lúc " + formatDateTime(due, userZone)
                                            + "). Hãy xử lý hoặc cập nhật lại lịch.",
                                    now
                            ));
                        }
                    }
                } else {
                    long minsUntil = Math.max(1, Duration.between(now, due).toMinutes());
                    if (minsUntil <= 60) {
                        if (!dedupIndex.hasTaskNoticeStartingWithAfter(task.getId(), "Gấp:", recent12hCutoff)) {
                            appendNotice(newlyGenerated, dedupIndex, buildNotice(
                                    userId,
                                    task.getId(),
                                    "alert",
                                    "Gấp: " + safeTaskTitle(task),
                                    "Chỉ còn " + formatDuration(minsUntil) + " là đến hạn (lúc " + formatDateTime(due, userZone)
                                            + "). Ưu tiên hoàn tất ngay!",
                                    now
                            ));
                        }
                    } else if (minsUntil <= 12 * 60) {
                        if (!dedupIndex.hasTaskNoticeStartingWithAfter(task.getId(), "Sắp đến hạn:", recent24hCutoff)) {
                            appendNotice(newlyGenerated, dedupIndex, buildNotice(
                                    userId,
                                    task.getId(),
                                    "alert",
                                    "Sắp đến hạn: " + safeTaskTitle(task),
                                    "Đến hạn lúc " + formatDateTime(due, userZone) + " (còn " + formatDuration(minsUntil) + ").",
                                    now
                            ));
                        }
                    }
                }
            } else {
                List<KhoiThoiGian> blocks = activeBlocksByTaskId.get(task.getId());
                if (blocks != null) {
                    for (KhoiThoiGian b : blocks) {
                        if (b.getEndTime() != null
                                && b.getEndTime().isBefore(now.minusHours(1))
                                && !b.getEndTime().isBefore(missedBlockCutoff)) {
                            boolean alreadyNotified =
                                    dedupIndex.hasTaskNoticeStartingWithAfter(task.getId(), "Chưa hoàn thành:", recent24hCutoff)
                                            || dedupIndex.hasTaskNoticeStartingWithAfter(task.getId(), "⚠️ Quá hạn lịch trình:", recent24hCutoff);
                            if (!alreadyNotified) {
                                String windowText = (b.getStartTime() != null ? formatTime(b.getStartTime(), userZone) + "–" : "")
                                        + formatTime(b.getEndTime(), userZone);
                                appendNotice(newlyGenerated, dedupIndex, buildNotice(
                                        userId,
                                        task.getId(),
                                        "alert",
                                        "Chưa hoàn thành: " + safeTaskTitle(task),
                                        "Khung giờ " + windowText + " đã kết thúc nhưng công việc vẫn chưa được đánh dấu xong.",
                                        now
                                ));
                            }
                            break;
                        }
                    }
                }
            }
        }
    }

    private void evaluateUpcomingScheduleReminders(
            Long userId,
            OffsetDateTime now,
            ZoneId userZone,
            int reminderLeadMinutes,
            List<KhoiThoiGian> activePendingBlocks,
            Map<Long, CongViec> taskById,
            NotificationDedupIndex dedupIndex,
            List<ThongBao> newlyGenerated) {
        OffsetDateTime recent12hCutoff = now.minusHours(12);
        for (KhoiThoiGian block : activePendingBlocks) {
            OffsetDateTime start = block.getStartTime();
            if (start == null) {
                continue;
            }
            long minutesUntilStart = Duration.between(now, start).toMinutes();
            if (minutesUntilStart >= -5 && minutesUntilStart <= reminderLeadMinutes) {
                String displayTitle = safeBlockTitle(block, taskById);
                String title = "Sắp diễn ra: " + displayTitle;
                boolean alreadyNotified = block.getTaskId() != null
                        ? dedupIndex.hasTaskNoticeStartingWithAfter(block.getTaskId(), "Sắp diễn ra:", recent12hCutoff)
                        : dedupIndex.hasExactTitleAfter(title, recent12hCutoff);
                if (!alreadyNotified) {
                    String timeDesc = minutesUntilStart > 0
                            ? "sẽ bắt đầu lúc " + formatTime(start, userZone) + " (còn " + minutesUntilStart + " phút)"
                            : "đang diễn ra (từ " + formatTime(start, userZone) + ")";
                    appendNotice(newlyGenerated, dedupIndex, buildNotice(
                            userId,
                            block.getTaskId(),
                            "reminder",
                            title,
                            "\"" + displayTitle + "\" " + timeDesc + ".",
                            now
                    ));
                }
            }
        }
    }

    private void evaluateScheduleConflictAlerts(
            Long userId,
            OffsetDateTime now,
            ZoneId userZone,
            List<KhoiThoiGian> activePendingBlocks,
            Map<Long, CongViec> taskById,
            NotificationDedupIndex dedupIndex,
            List<ThongBao> newlyGenerated) {
        OffsetDateTime recent24hCutoff = now.minusHours(24);
        OffsetDateTime conflictHorizon = now.plusHours(48);

        List<KhoiThoiGian> upcomingBlocks = activePendingBlocks.stream()
                .filter(b -> b.getStartTime() != null && b.getEndTime() != null)
                .filter(b -> b.getEndTime().isAfter(now.minusMinutes(15)) && b.getStartTime().isBefore(conflictHorizon))
                .toList();

        for (int i = 0; i < upcomingBlocks.size(); i++) {
            KhoiThoiGian b1 = upcomingBlocks.get(i);
            for (int j = i + 1; j < upcomingBlocks.size(); j++) {
                KhoiThoiGian b2 = upcomingBlocks.get(j);
                // Vì danh sách đã sắp xếp theo startTime tăng dần, có thể dừng sớm khi b2 bắt đầu sau khi b1 kết thúc
                if (!b2.getStartTime().isBefore(b1.getEndTime())) {
                    break;
                }
                if (b1.getStartTime().isBefore(b2.getEndTime())) {
                    String firstTitle = safeBlockTitle(b1, taskById);
                    String secondTitle = safeBlockTitle(b2, taskById);
                    if (firstTitle.compareToIgnoreCase(secondTitle) > 0) {
                        String tmp = firstTitle;
                        firstTitle = secondTitle;
                        secondTitle = tmp;
                    }
                    String conflictTitle = "Trùng lịch: " + firstTitle + " & " + secondTitle;
                    if (!dedupIndex.hasExactTitleAfter(conflictTitle, recent24hCutoff)) {
                        OffsetDateTime overlapStart = b1.getStartTime().isAfter(b2.getStartTime())
                                ? b1.getStartTime()
                                : b2.getStartTime();
                        OffsetDateTime overlapEnd = b1.getEndTime().isBefore(b2.getEndTime())
                                ? b1.getEndTime()
                                : b2.getEndTime();
                        appendNotice(newlyGenerated, dedupIndex, buildNotice(
                                userId,
                                b1.getTaskId(),
                                "alert",
                                conflictTitle,
                                "Hai khung giờ bị trùng nhau lúc " + formatTime(overlapStart, userZone) + "–"
                                        + formatDateTime(overlapEnd, userZone) + ". Hãy điều chỉnh để tránh chồng chéo.",
                                now
                        ));
                    }
                }
            }
        }
    }

    private void evaluateAiSchedulingSuggestion(
            Long userId,
            OffsetDateTime now,
            boolean aiAutoFindSlotEnabled,
            List<CongViec> pendingTasks,
            List<KhoiThoiGian> allBlocks,
            NotificationDedupIndex dedupIndex,
            List<ThongBao> newlyGenerated) {
        if (!aiAutoFindSlotEnabled) {
            return;
        }
        OffsetDateTime recent24hCutoff = now.minusHours(24);
        if (dedupIndex.hasAiSuggestionAfter(recent24hCutoff)) {
            return;
        }

        OffsetDateTime overdueTaskCutoff = now.minusDays(7);
        Set<Long> scheduledTaskIds = new HashSet<>(allBlocks.size() * 2);
        for (KhoiThoiGian tb : allBlocks) {
            if (tb.getTaskId() != null && !"CANCELLED".equalsIgnoreCase(tb.getStatus())) {
                scheduledTaskIds.add(tb.getTaskId());
            }
        }

        long unscheduledHighPriority = pendingTasks.stream()
                .filter(t -> t.getPriority() != null && HIGH_PRIORITIES.contains(t.getPriority().toUpperCase(Locale.ROOT)))
                .filter(t -> t.getId() != null && !scheduledTaskIds.contains(t.getId()))
                .filter(t -> t.getDueDate() == null || !t.getDueDate().isBefore(overdueTaskCutoff))
                .count();

        if (unscheduledHighPriority > 0) {
            appendNotice(newlyGenerated, dedupIndex, buildNotice(
                    userId,
                    null,
                    "ai",
                    "Đề xuất xếp lịch thông minh",
                    "Bạn có " + unscheduledHighPriority
                            + " công việc ưu tiên cao chưa có khung giờ. Hãy thử Tự động xếp lịch để sắp xếp tối ưu.",
                    now
            ));
        }
    }

    private void evaluateDailyProgressMilestone(
            Long userId,
            OffsetDateTime now,
            ZoneId userZone,
            LocalDate todayLocal,
            List<CongViec> allTasks,
            List<KhoiThoiGian> allBlocks,
            Map<Long, CongViec> taskById,
            NotificationDedupIndex dedupIndex,
            List<ThongBao> newlyGenerated) {
        OffsetDateTime startOfToday = todayLocal.atStartOfDay(userZone).toOffsetDateTime();
        if (dedupIndex.hasDailyProgressAfter(startOfToday)) {
            return;
        }

        Set<Long> todayTaskIds = new LinkedHashSet<>();
        Set<Long> doneTodayTaskIds = new LinkedHashSet<>();

        for (KhoiThoiGian b : allBlocks) {
            if (b.getStartTime() == null) {
                continue;
            }
            String st = b.getStatus() != null ? b.getStatus().toUpperCase(Locale.ROOT) : "";
            if (CANCELLED_BLOCK_STATUSES.contains(st)) {
                continue;
            }
            if (!b.getStartTime().atZoneSameInstant(userZone).toLocalDate().isEqual(todayLocal)) {
                continue;
            }
            if (b.getTaskId() != null) {
                todayTaskIds.add(b.getTaskId());
                CongViec linked = taskById.get(b.getTaskId());
                if ("COMPLETED".equalsIgnoreCase(b.getStatus())
                        || (linked != null && "COMPLETED".equalsIgnoreCase(linked.getStatus()))) {
                    doneTodayTaskIds.add(b.getTaskId());
                }
            }
        }

        for (CongViec t : allTasks) {
            if (t.getId() == null || "CANCELLED".equalsIgnoreCase(t.getStatus())) {
                continue;
            }
            boolean dueToday = t.getDueDate() != null
                    && t.getDueDate().atZoneSameInstant(userZone).toLocalDate().isEqual(todayLocal);
            boolean completedToday = "COMPLETED".equalsIgnoreCase(t.getStatus())
                    && t.getCompletedAt() != null
                    && t.getCompletedAt().atZoneSameInstant(userZone).toLocalDate().isEqual(todayLocal);
            if (dueToday || completedToday) {
                todayTaskIds.add(t.getId());
                if ("COMPLETED".equalsIgnoreCase(t.getStatus())) {
                    doneTodayTaskIds.add(t.getId());
                }
            }
        }

        if (todayTaskIds.size() >= 2 && doneTodayTaskIds.size() >= 2) {
            int pct = (int) Math.round(((double) doneTodayTaskIds.size() / todayTaskIds.size()) * 100.0);
            if (pct >= 60) {
                appendNotice(newlyGenerated, dedupIndex, buildNotice(
                        userId,
                        null,
                        "success",
                        "Tiến độ hôm nay: Đạt " + pct + "%",
                        "Bạn đã hoàn thành " + doneTodayTaskIds.size() + "/" + todayTaskIds.size()
                                + " công việc trong ngày hôm nay. Tiếp tục phát huy nhé!",
                        now
                ));
            }
        }
    }

    private void autoResolveStaleNotifications(
            Long userId,
            OffsetDateTime now,
            Map<Long, CongViec> taskById,
            List<ThongBao> activeNotifications) {
        List<ThongBao> toUpdate = new ArrayList<>();
        for (ThongBao n : activeNotifications) {
            if (Boolean.TRUE.equals(n.getIsRead()) || n.getTaskId() == null) {
                continue;
            }
            if (!"alert".equalsIgnoreCase(n.getType()) && !"reminder".equalsIgnoreCase(n.getType())) {
                continue;
            }

            String t = n.getTitle() != null ? n.getTitle() : "";
            boolean isOverdueNotice = t.startsWith("Quá hạn") || t.startsWith("⚠️");
            boolean isScheduleSystemNotice = isOverdueNotice
                    || t.startsWith("Gấp:")
                    || t.startsWith("Sắp đến hạn")
                    || t.startsWith("Chưa hoàn thành")
                    || t.startsWith("Sắp diễn ra")
                    || t.startsWith("Trùng lịch")
                    || t.startsWith("⏳")
                    || t.startsWith("🔔");
            if (!isScheduleSystemNotice) {
                continue;
            }

            CongViec task = taskById.get(n.getTaskId());
            boolean rescheduledToFuture = false;
            if (task != null && isOverdueNotice) {
                OffsetDateTime due = task.getDueDate() != null ? task.getDueDate() : task.getFixedEndTime();
                if (due != null && due.isAfter(now)) {
                    rescheduledToFuture = true;
                }
            }
            if (task == null || isFinishedOrCancelled(task) || rescheduledToFuture) {
                n.setIsRead(true);
                n.setUpdatedAt(now);
                toUpdate.add(n);
            }
        }
        if (!toUpdate.isEmpty()) {
            notificationRepository.saveAll(toUpdate);
            if (realtimeEventService != null) {
                realtimeEventService.publishToUser(userId, "NOTIFICATIONS", "UPDATED", null, null);
            }
        }
    }

    private Map<Long, CongViec> loadMergedTasksById(Long userId) {
        List<CongViec> ownTasks = taskRepository.findByUserId(userId);
        List<CongViec> assignedTeamTasks = taskRepository.findByAssigneeId(userId);
        Map<Long, CongViec> mergedTaskMap = new LinkedHashMap<>();
        if (ownTasks != null) {
            for (CongViec t : ownTasks) {
                if (t != null && t.getId() != null) {
                    mergedTaskMap.put(t.getId(), t);
                }
            }
        }
        if (assignedTeamTasks != null) {
            for (CongViec t : assignedTeamTasks) {
                if (t != null && t.getId() != null) {
                    mergedTaskMap.putIfAbsent(t.getId(), t);
                }
            }
        }
        return mergedTaskMap;
    }

    private List<ThongBao> extractSortedActiveNotifications(List<ThongBao> allNotifications) {
        List<ThongBao> active = new ArrayList<>();
        if (allNotifications != null) {
            for (ThongBao n : allNotifications) {
                if (n != null && !Boolean.TRUE.equals(n.getIsDeleted())) {
                    active.add(n);
                }
            }
        }
        active.sort(Comparator.comparing(ThongBao::getCreatedAt, Comparator.nullsLast(Comparator.reverseOrder())));
        return active;
    }

    private Map<Long, List<KhoiThoiGian>> groupBlocksByTaskId(List<KhoiThoiGian> blocks) {
        Map<Long, List<KhoiThoiGian>> map = new HashMap<>(blocks.size() * 2);
        for (KhoiThoiGian b : blocks) {
            if (b.getTaskId() != null) {
                map.computeIfAbsent(b.getTaskId(), ignored -> new ArrayList<>()).add(b);
            }
        }
        return map;
    }

    private void appendNotice(List<ThongBao> buffer, NotificationDedupIndex dedupIndex, ThongBao notice) {
        buffer.add(notice);
        dedupIndex.register(notice);
    }

    private String formatTime(OffsetDateTime dt, ZoneId zone) {
        return dt == null ? "" : dt.atZoneSameInstant(zone).format(TIME_FORMATTER);
    }

    private String formatDateTime(OffsetDateTime dt, ZoneId zone) {
        return dt == null ? "" : dt.atZoneSameInstant(zone).format(DATE_TIME_FORMATTER);
    }

    private ZoneId resolveUserZone(CaiDatNguoiDung pref) {
        if (pref != null && pref.getTimeZone() != null && !pref.getTimeZone().isBlank()) {
            try {
                return ZoneId.of(pref.getTimeZone().trim());
            } catch (DateTimeException ignored) {
                return VN_ZONE;
            }
        }
        return VN_ZONE;
    }

    private boolean isWithinDndWindow(LocalTime now, LocalTime dndStart, LocalTime dndEnd) {
        if (now == null || dndStart == null || dndEnd == null || dndStart.equals(dndEnd)) {
            return false;
        }
        if (dndStart.isBefore(dndEnd)) {
            return !now.isBefore(dndStart) && now.isBefore(dndEnd);
        }
        return !now.isBefore(dndStart) || now.isBefore(dndEnd);
    }

    private boolean isFinishedOrCancelled(CongViec task) {
        if (task == null) {
            return false;
        }
        String status = task.getStatus() != null ? task.getStatus().toUpperCase(Locale.ROOT) : "";
        String boardStatus = task.getBoardStatus() != null ? task.getBoardStatus().toUpperCase(Locale.ROOT) : "";
        return FINISHED_TASK_STATUSES.contains(status) || FINISHED_BOARD_STATUSES.contains(boardStatus);
    }

    private boolean isPendingBlock(KhoiThoiGian block, Map<Long, CongViec> taskById) {
        if (block == null) {
            return false;
        }
        String bs = block.getStatus() != null ? block.getStatus().toUpperCase(Locale.ROOT) : "";
        if (INACTIVE_BLOCK_STATUSES.contains(bs)) {
            return false;
        }
        if (block.getTaskId() != null) {
            CongViec linked = taskById.get(block.getTaskId());
            if (linked == null || isFinishedOrCancelled(linked)) {
                return false;
            }
        }
        return true;
    }

    private String formatDuration(long totalMinutes) {
        if (totalMinutes < 60) {
            return totalMinutes + " phút";
        }
        long hours = totalMinutes / 60;
        if (hours < 24) {
            return hours + " giờ";
        }
        long days = hours / 24;
        return days + " ngày";
    }

    private String safeTaskTitle(CongViec task) {
        if (task != null && Boolean.TRUE.equals(task.getIsLocked())) {
            return "Lịch trình riêng tư";
        }
        return safeTitle(task != null ? task.getTitle() : null);
    }

    private String safeBlockTitle(KhoiThoiGian block, Map<Long, CongViec> taskById) {
        if (block != null && Boolean.TRUE.equals(block.getIsLocked())) {
            return "Lịch trình riêng tư";
        }
        if (block != null && block.getTaskId() != null) {
            CongViec linked = taskById.get(block.getTaskId());
            if (linked != null && Boolean.TRUE.equals(linked.getIsLocked())) {
                return "Lịch trình riêng tư";
            }
        }
        return safeTitle(block != null ? block.getTitle() : null);
    }

    private String safeTitle(String title) {
        if (title == null || title.isBlank()) {
            return "Công việc";
        }
        String cleaned = title.trim();
        return cleaned.length() > 140 ? cleaned.substring(0, 140) + "..." : cleaned;
    }

    private ThongBao buildNotice(
            Long userId,
            Long taskId,
            String type,
            String title,
            String message,
            OffsetDateTime now) {
        return ThongBao.builder()
                .userId(userId)
                .taskId(taskId)
                .type(type)
                .title(title.length() > 250 ? title.substring(0, 250) : title)
                .message(message)
                .isRead(false)
                .isDeleted(false)
                .createdAt(now)
                .updatedAt(now)
                .build();
    }
}
