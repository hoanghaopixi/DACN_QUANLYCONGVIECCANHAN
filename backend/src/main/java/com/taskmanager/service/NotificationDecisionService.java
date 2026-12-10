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
 * - Tự động đánh dấu đã đọc (auto-resolve) các nhắc nhở hạn/lịch cũ khi công việc đã hoàn thành hoặc bị xóa.
 * - Tôn trọng múi giờ cá nhân, thời gian nhắc trước (NhacNhoTruocPhut) và khung giờ Không làm phiền (DND).
 * - Chỉ cảnh báo trễ hạn / khối thời gian bỏ lỡ trong cửa sổ gần đây, tránh dội lại lịch sử cũ.
 * - Loại trừ hoàn toàn các công việc và khối thời gian đã COMPLETED hoặc CANCELLED.
 * - Khử trùng lặp độc lập theo ngữ cảnh (sắp hạn vs quá hạn vs trùng giờ vs đề xuất AI vs tiến độ ngày).
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class NotificationDecisionService {

    private final TaskRepository taskRepository;
    private final TimeBlockRepository timeBlockRepository;
    private final NotificationRepository notificationRepository;
    private final UserRepository userRepository;
    private final UserPreferenceRepository userPreferenceRepository;

    @Autowired(required = false)
    private RealtimeEventService realtimeEventService;

    private static final ZoneId VN_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final DateTimeFormatter TIME_FORMATTER = DateTimeFormatter.ofPattern("HH:mm");
    private static final DateTimeFormatter DATE_TIME_FORMATTER = DateTimeFormatter.ofPattern("HH:mm 'ngày' dd/MM");

    private String formatTime(OffsetDateTime dt, ZoneId zone) {
        if (dt == null) return "";
        return dt.atZoneSameInstant(zone).format(TIME_FORMATTER);
    }

    private String formatDateTime(OffsetDateTime dt, ZoneId zone) {
        if (dt == null) return "";
        return dt.atZoneSameInstant(zone).format(DATE_TIME_FORMATTER);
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
        // Khung giờ qua đêm (ví dụ: 22:00 – 07:00)
        return !now.isBefore(dndStart) || now.isBefore(dndEnd);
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
        OffsetDateTime startOfToday = todayLocal.atStartOfDay(userZone).toOffsetDateTime();
        OffsetDateTime recent12hCutoff = now.minusHours(12);
        OffsetDateTime recent24hCutoff = now.minusHours(24);
        OffsetDateTime overdueTaskCutoff = now.minusDays(7);
        OffsetDateTime missedBlockCutoff = now.minusHours(18);
        OffsetDateTime conflictHorizon = now.plusHours(48);

        int reminderLeadMinutes = (pref != null && pref.getReminderMinutesBefore() != null)
                ? Math.max(5, Math.min(180, pref.getReminderMinutesBefore()))
                : 15;
        boolean aiAutoFindSlotEnabled = pref == null || !Boolean.FALSE.equals(pref.getAiAutoFindSlot());

        List<CongViec> ownTasks = taskRepository.findByUserId(userId);
        List<CongViec> assignedTeamTasks = taskRepository.findByAssigneeId(userId);
        Map<Long, CongViec> mergedTaskMap = new LinkedHashMap<>();
        if (ownTasks != null) {
            for (CongViec t : ownTasks) {
                if (t != null && t.getId() != null) mergedTaskMap.put(t.getId(), t);
            }
        }
        if (assignedTeamTasks != null) {
            for (CongViec t : assignedTeamTasks) {
                if (t != null && t.getId() != null) mergedTaskMap.putIfAbsent(t.getId(), t);
            }
        }
        List<CongViec> allTasks = new ArrayList<>(mergedTaskMap.values());
        List<KhoiThoiGian> allBlocks = timeBlockRepository.findByUserId(userId);

        Map<Long, CongViec> taskById = new HashMap<>(mergedTaskMap);

        // 0. Auto-resolve unread system alert/reminder notices whose linked task is now done, cancelled, or deleted
        autoResolveStaleNotifications(userId, now, taskById);

        // Nếu đang ở khung giờ Không làm phiền (DND) trong tác vụ quét nền, tạm hoãn phát sinh thông báo mới
        if (respectDnd && pref != null && isWithinDndWindow(now.toLocalTime(), pref.getDndStartTime(), pref.getDndEndTime())) {
            return notificationRepository.findActiveByUserId(userId);
        }

        List<CongViec> pendingTasks = allTasks.stream()
                .filter(t -> !isFinishedOrCancelled(t))
                .toList();

        List<KhoiThoiGian> activePendingBlocks = allBlocks.stream()
                .filter(b -> isPendingBlock(b, taskById))
                .sorted(Comparator.comparing(KhoiThoiGian::getStartTime, Comparator.nullsLast(Comparator.naturalOrder())))
                .toList();

        Map<Long, List<KhoiThoiGian>> activeBlocksByTaskId = new HashMap<>();
        for (KhoiThoiGian b : activePendingBlocks) {
            if (b.getTaskId() != null) {
                activeBlocksByTaskId.computeIfAbsent(b.getTaskId(), ignored -> new ArrayList<>()).add(b);
            }
        }

        List<ThongBao> newlyGenerated = new ArrayList<>();

        // 1. Overdue & Imminent Deadline Alerts (strictly separated dedup keys)
        for (CongViec task : pendingTasks) {
            OffsetDateTime due = task.getDueDate() != null ? task.getDueDate() : task.getFixedEndTime();
            if (due != null) {
                if (due.isBefore(now)) {
                    // Only notify tasks that became overdue within the last 7 days
                    if (!due.isBefore(overdueTaskCutoff)) {
                        boolean alreadyOverdueNotified =
                                notificationRepository.existsByUserIdAndTaskIdAndTitleStartingWith(
                                        userId, task.getId(), "Quá hạn:")
                                        || notificationRepository.existsByUserIdAndTaskIdAndTitleStartingWith(
                                        userId, task.getId(), "⚠️ Quá hạn");
                        if (!alreadyOverdueNotified) {
                            long minsOverdue = Math.max(1, Duration.between(due, now).toMinutes());
                            String overdueText = formatDuration(minsOverdue);
                            newlyGenerated.add(buildNotice(
                                    userId,
                                    task.getId(),
                                    "alert",
                                    "Quá hạn: " + safeTaskTitle(task),
                                    "Đã trễ " + overdueText + " (hạn lúc " + formatDateTime(due, userZone) + "). Hãy xử lý hoặc cập nhật lại lịch.",
                                    now
                            ));
                        }
                    }
                } else {
                    long minsUntil = Math.max(1, Duration.between(now, due).toMinutes());
                    if (minsUntil <= 60) {
                        boolean alreadyUrgentNotified =
                                notificationRepository.existsByUserIdAndTaskIdAndTitleStartingWithAndCreatedAtAfter(
                                        userId, task.getId(), "Gấp:", recent12hCutoff);
                        if (!alreadyUrgentNotified) {
                            String remainingText = formatDuration(minsUntil);
                            newlyGenerated.add(buildNotice(
                                    userId,
                                    task.getId(),
                                    "alert",
                                    "Gấp: " + safeTaskTitle(task),
                                    "Chỉ còn " + remainingText + " là đến hạn (lúc " + formatDateTime(due, userZone) + "). Ưu tiên hoàn tất ngay!",
                                    now
                            ));
                        }
                    } else if (minsUntil <= 12 * 60) {
                        boolean alreadyImminentNotified =
                                notificationRepository.existsByUserIdAndTaskIdAndTitleStartingWithAndCreatedAtAfter(
                                        userId, task.getId(), "Sắp đến hạn:", recent24hCutoff);
                        if (!alreadyImminentNotified) {
                            String remainingText = formatDuration(minsUntil);
                            newlyGenerated.add(buildNotice(
                                    userId,
                                    task.getId(),
                                    "alert",
                                    "Sắp đến hạn: " + safeTaskTitle(task),
                                    "Đến hạn lúc " + formatDateTime(due, userZone) + " (còn " + remainingText + ").",
                                    now
                            ));
                        }
                    }
                }
            } else {
                // Recent missed calendar block (1h to 18h ago) for tasks without explicit dueDate
                List<KhoiThoiGian> blocks = activeBlocksByTaskId.get(task.getId());
                if (blocks != null) {
                    for (KhoiThoiGian b : blocks) {
                        if (b.getEndTime() != null
                                && b.getEndTime().isBefore(now.minusHours(1))
                                && !b.getEndTime().isBefore(missedBlockCutoff)) {
                            boolean alreadyNotified =
                                    notificationRepository.existsByUserIdAndTaskIdAndTitleStartingWithAndCreatedAtAfter(
                                            userId, task.getId(), "Chưa hoàn thành:", recent24hCutoff)
                                            || notificationRepository.existsByUserIdAndTaskIdAndTitleStartingWithAndCreatedAtAfter(
                                            userId, task.getId(), "⚠️ Quá hạn lịch trình:", recent24hCutoff);
                            if (!alreadyNotified) {
                                String windowText = (b.getStartTime() != null ? formatTime(b.getStartTime(), userZone) + "–" : "")
                                        + formatTime(b.getEndTime(), userZone);
                                newlyGenerated.add(buildNotice(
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

        // 2. Upcoming Schedule Reminders (-5m to +reminderLeadMinutes, ONLY pending blocks/tasks)
        for (KhoiThoiGian block : activePendingBlocks) {
            OffsetDateTime start = block.getStartTime();
            if (start == null) continue;
            long minutesUntilStart = Duration.between(now, start).toMinutes();
            if (minutesUntilStart >= -5 && minutesUntilStart <= reminderLeadMinutes) {
                String displayTitle = safeBlockTitle(block, taskById);
                String title = "Sắp diễn ra: " + displayTitle;
                boolean alreadyNotified = block.getTaskId() != null
                        ? notificationRepository.existsByUserIdAndTaskIdAndTitleStartingWithAndCreatedAtAfter(
                                userId, block.getTaskId(), "Sắp diễn ra:", recent12hCutoff)
                        : notificationRepository.existsByUserIdAndTitleAndCreatedAtAfter(
                                userId, title, recent12hCutoff);
                if (!alreadyNotified) {
                    String timeDesc = minutesUntilStart > 0
                            ? "sẽ bắt đầu lúc " + formatTime(start, userZone) + " (còn " + minutesUntilStart + " phút)"
                            : "đang diễn ra (từ " + formatTime(start, userZone) + ")";
                    newlyGenerated.add(buildNotice(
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

        // 3. Active Schedule Conflict Detection (current -> next 48h, ONLY pending blocks)
        List<KhoiThoiGian> upcomingBlocks = activePendingBlocks.stream()
                .filter(b -> b.getStartTime() != null && b.getEndTime() != null)
                .filter(b -> b.getEndTime().isAfter(now.minusMinutes(15)) && b.getStartTime().isBefore(conflictHorizon))
                .toList();

        for (int i = 0; i < upcomingBlocks.size(); i++) {
            KhoiThoiGian b1 = upcomingBlocks.get(i);
            for (int j = i + 1; j < upcomingBlocks.size(); j++) {
                KhoiThoiGian b2 = upcomingBlocks.get(j);
                if (b1.getStartTime().isBefore(b2.getEndTime()) && b2.getStartTime().isBefore(b1.getEndTime())) {
                    String firstTitle = safeBlockTitle(b1, taskById);
                    String secondTitle = safeBlockTitle(b2, taskById);
                    if (firstTitle.compareToIgnoreCase(secondTitle) > 0) {
                        String tmp = firstTitle;
                        firstTitle = secondTitle;
                        secondTitle = tmp;
                    }
                    String conflictTitle = "Trùng lịch: " + firstTitle + " & " + secondTitle;
                    boolean alreadyNotified = notificationRepository.existsByUserIdAndTitleAndCreatedAtAfter(
                            userId, conflictTitle, recent24hCutoff);
                    if (!alreadyNotified) {
                        OffsetDateTime overlapStart = b1.getStartTime().isAfter(b2.getStartTime())
                                ? b1.getStartTime()
                                : b2.getStartTime();
                        OffsetDateTime overlapEnd = b1.getEndTime().isBefore(b2.getEndTime())
                                ? b1.getEndTime()
                                : b2.getEndTime();
                        newlyGenerated.add(buildNotice(
                                userId,
                                b1.getTaskId(),
                                "alert",
                                conflictTitle,
                                "Hai khung giờ bị trùng nhau lúc " + formatTime(overlapStart, userZone) + "–" + formatDateTime(overlapEnd, userZone) + ". Hãy điều chỉnh để tránh chồng chéo.",
                                now
                        ));
                    }
                }
            }
        }

        // 4. Smart AI Scheduling Suggestion (max 1 per 24h, strictly for active unscheduled high-priority tasks)
        Set<Long> scheduledTaskIds = new HashSet<>();
        for (KhoiThoiGian tb : allBlocks) {
            if (tb.getTaskId() != null && !"CANCELLED".equalsIgnoreCase(tb.getStatus())) {
                scheduledTaskIds.add(tb.getTaskId());
            }
        }

        long unscheduledHighPriority = pendingTasks.stream()
                .filter(t -> "URGENT".equalsIgnoreCase(t.getPriority()) || "HIGH".equalsIgnoreCase(t.getPriority()))
                .filter(t -> t.getId() != null && !scheduledTaskIds.contains(t.getId()))
                .filter(t -> t.getDueDate() == null || !t.getDueDate().isBefore(overdueTaskCutoff))
                .count();

        if (aiAutoFindSlotEnabled && unscheduledHighPriority > 0) {
            boolean alreadyNotifiedAi = notificationRepository.existsByUserIdAndTitleStartingWithAndCreatedAtAfter(
                    userId, "Đề xuất xếp lịch", recent24hCutoff);
            if (!alreadyNotifiedAi) {
                newlyGenerated.add(buildNotice(
                        userId,
                        null,
                        "ai",
                        "Đề xuất xếp lịch thông minh",
                        "Bạn có " + unscheduledHighPriority + " công việc ưu tiên cao chưa có khung giờ. Hãy thử Tự động xếp lịch để sắp xếp tối ưu.",
                        now
                ));
            }
        }

        // 5. Daily Progress Milestone (computed ONLY for today in Asia/Ho_Chi_Minh, never lifetime totals)
        List<KhoiThoiGian> todayBlocks = allBlocks.stream()
                .filter(b -> b.getStartTime() != null
                        && !"CANCELLED".equalsIgnoreCase(b.getStatus())
                        && !"CANCELED".equalsIgnoreCase(b.getStatus())
                        && !"DELETED".equalsIgnoreCase(b.getStatus()))
                .filter(b -> b.getStartTime().atZoneSameInstant(userZone).toLocalDate().isEqual(todayLocal))
                .toList();

        Set<Long> todayTaskIds = new LinkedHashSet<>();
        Set<Long> doneTodayTaskIds = new LinkedHashSet<>();
        for (KhoiThoiGian b : todayBlocks) {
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
            if (t.getId() == null || "CANCELLED".equalsIgnoreCase(t.getStatus())) continue;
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
                boolean alreadyNotifiedToday = notificationRepository.existsByUserIdAndTitleStartingWithAndCreatedAtAfter(
                        userId, "Tiến độ hôm nay:", startOfToday);
                if (!alreadyNotifiedToday) {
                    newlyGenerated.add(buildNotice(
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

        if (!newlyGenerated.isEmpty()) {
            notificationRepository.saveAll(newlyGenerated);
            log.info("Notification Decision Engine created {} new notifications for user {}", newlyGenerated.size(), userId);
            if (realtimeEventService != null) {
                realtimeEventService.publishToUser(userId, "NOTIFICATIONS", "CREATED", null, null);
            }
        }

        return notificationRepository.findActiveByUserId(userId);
    }

    private void autoResolveStaleNotifications(Long userId, OffsetDateTime now, Map<Long, CongViec> taskById) {
        List<ThongBao> active = notificationRepository.findActiveByUserId(userId);
        List<ThongBao> toUpdate = new ArrayList<>();
        for (ThongBao n : active) {
            if (Boolean.TRUE.equals(n.getIsRead()) || n.getTaskId() == null) continue;
            if (!"alert".equalsIgnoreCase(n.getType()) && !"reminder".equalsIgnoreCase(n.getType())) continue;

            // Only auto-resolve system deadline/schedule alerts (not manual team comment/assignment alerts)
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
            if (!isScheduleSystemNotice) continue;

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

    private boolean isFinishedOrCancelled(CongViec task) {
        if (task == null) return false;
        String status = task.getStatus();
        String boardStatus = task.getBoardStatus();
        return "COMPLETED".equalsIgnoreCase(status)
                || "CANCELLED".equalsIgnoreCase(status)
                || "CANCELED".equalsIgnoreCase(status)
                || "DONE".equalsIgnoreCase(boardStatus)
                || "ARCHIVED".equalsIgnoreCase(boardStatus);
    }

    private boolean isPendingBlock(KhoiThoiGian block, Map<Long, CongViec> taskById) {
        if (block == null) return false;
        String bs = block.getStatus();
        if ("COMPLETED".equalsIgnoreCase(bs)
                || "CANCELLED".equalsIgnoreCase(bs)
                || "CANCELED".equalsIgnoreCase(bs)
                || "DELETED".equalsIgnoreCase(bs)) {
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
        if (title == null || title.isBlank()) return "Công việc";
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
