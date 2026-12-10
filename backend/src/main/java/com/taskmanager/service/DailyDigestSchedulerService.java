package com.taskmanager.service;

import com.taskmanager.entity.CaiDatNguoiDung;
import com.taskmanager.entity.CongViec;
import com.taskmanager.entity.KhoiThoiGian;
import com.taskmanager.entity.NguoiDung;
import com.taskmanager.entity.ThongBao;
import com.taskmanager.repository.NotificationRepository;
import com.taskmanager.repository.TaskRepository;
import com.taskmanager.repository.TimeBlockRepository;
import com.taskmanager.repository.UserPreferenceRepository;
import com.taskmanager.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Bộ lập lịch tự động gửi Email Tổng hợp Lịch trình mỗi ngày theo đúng múi giờ
 * & giờ hẹn của từng người dùng.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class DailyDigestSchedulerService {

    private static final ZoneId DEFAULT_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final DateTimeFormatter TIME_FMT = DateTimeFormatter.ofPattern("HH:mm");
    private static final DateTimeFormatter DATE_FMT = DateTimeFormatter.ofPattern("dd/MM/yyyy");

    private final UserPreferenceRepository userPreferenceRepository;
    private final UserRepository userRepository;
    private final TimeBlockRepository timeBlockRepository;
    private final TaskRepository taskRepository;
    private final NotificationRepository notificationRepository;
    private final EmailService emailService;

    /**
     * Quét mỗi 60 giây để kiểm tra các tài khoản đã bật "Tổng hợp gửi mail mỗi
     * ngày" và đến giờ hẹn theo múi giờ riêng.
     */
    @Scheduled(fixedDelay = 60000)
    public void processScheduledDailyDigests() {
        List<CaiDatNguoiDung> subscribedPrefs;
        try {
            subscribedPrefs = userPreferenceRepository.findByEnableMorningSummaryEmailTrue();
        } catch (Exception e) {
            log.warn("Khong the truy van danh sach dang ky email tong hop hang ngay: {}", e.getMessage());
            return;
        }

        for (CaiDatNguoiDung pref : subscribedPrefs) {
            try {
                ZoneId zone = resolveZone(pref.getTimeZone());
                ZonedDateTime nowZoned = ZonedDateTime.now(zone);
                LocalDate today = nowZoned.toLocalDate();
                LocalTime nowTime = nowZoned.toLocalTime();
                LocalTime targetTime = pref.getMorningSummaryTime() != null
                        ? pref.getMorningSummaryTime()
                        : LocalTime.of(7, 30);

                // Đã gửi trong hôm nay rồi -> bỏ qua
                if (pref.getLastMorningSummaryDate() != null && !pref.getLastMorningSummaryDate().isBefore(today)) {
                    continue;
                }

                // Kiểm tra cửa sổ gửi tự động: từ đúng phút targetTime đến +59 phút sau đó
                int nowMinuteOfDay = nowTime.getHour() * 60 + nowTime.getMinute();
                int targetMinuteOfDay = targetTime.getHour() * 60 + targetTime.getMinute();
                int diffMinutes = nowMinuteOfDay - targetMinuteOfDay;
                if (diffMinutes < 0 || diffMinutes > 59) {
                    continue;
                }

                sendDailyDigestInternal(pref.getUserId(), false);
            } catch (Exception ex) {
                log.error("Loi khi gui email tong hop tu dong cho user {}: {}", pref.getUserId(), ex.getMessage());
            }
        }
    }

    /**
     * Gửi thủ công email tổng hợp ngay lập tức (dùng cho nút "Gửi thử ngay" trong
     * Cài đặt).
     */
    @Transactional
    public Map<String, Object> sendDailyDigestNow(Long userId) {
        return sendDailyDigestInternal(userId, true);
    }

    @Transactional
    protected Map<String, Object> sendDailyDigestInternal(Long userId, boolean manualTrigger) {
        NguoiDung user = userRepository.findById(userId).orElse(null);
        if (user == null || Boolean.FALSE.equals(user.getIsActive())) {
            throw new IllegalArgumentException("Tài khoản không tồn tại hoặc đang bị tạm khóa.");
        }
        if (!Boolean.TRUE.equals(user.getIsEmailVerified())) {
            if (manualTrigger) {
                throw new IllegalArgumentException(
                        "Vui lòng xác minh địa chỉ email trước khi gửi email tổng hợp lịch trình.");
            }
            return Map.of("sent", false, "reason", "EMAIL_NOT_VERIFIED");
        }

        CaiDatNguoiDung pref = userPreferenceRepository.findByUserId(userId)
                .orElseGet(() -> CaiDatNguoiDung.builder().userId(userId).build());
        ZoneId zone = resolveZone(pref.getTimeZone());
        ZonedDateTime nowZoned = ZonedDateTime.now(zone);
        LocalDate today = nowZoned.toLocalDate();
        String dateLabel = today.format(DATE_FMT);
        String language = pref.getLanguage() != null ? pref.getLanguage() : "Tiếng Việt";
        boolean isEnglish = language.trim().equalsIgnoreCase("English");

        OffsetDateTime dayStart = today.atStartOfDay(zone).toOffsetDateTime();
        OffsetDateTime dayEnd = today.plusDays(1).atStartOfDay(zone).toOffsetDateTime();

        List<KhoiThoiGian> todayBlocksRaw = timeBlockRepository
                .findByUserIdAndStartTimeBeforeAndEndTimeAfter(userId, dayEnd, dayStart)
                .stream()
                .filter(b -> b.getStartTime() != null && b.getEndTime() != null)
                .filter(b -> !"CANCELLED".equalsIgnoreCase(b.getStatus()) && !"DELETED".equalsIgnoreCase(b.getStatus()))
                .sorted(Comparator.comparing(KhoiThoiGian::getStartTime))
                .toList();

        List<EmailService.DailyDigestBlockItem> digestBlocks = todayBlocksRaw.stream()
                .map(b -> {
                    String range = b.getStartTime().atZoneSameInstant(zone).format(TIME_FMT)
                            + " – " + b.getEndTime().atZoneSameInstant(zone).format(TIME_FMT);
                    String statusLabel = "COMPLETED".equalsIgnoreCase(b.getStatus())
                            ? (isEnglish ? "Done" : "Hoàn tất")
                            : (isEnglish ? "Scheduled" : "Đã xếp lịch");
                    String title = Boolean.TRUE.equals(b.getIsLocked())
                            ? (isEnglish ? "Private event" : "Lịch trình riêng tư")
                            : (b.getTitle() != null ? b.getTitle() : (isEnglish ? "Untitled" : "Công việc"));
                    return new EmailService.DailyDigestBlockItem(range, title, statusLabel);
                })
                .toList();

        List<CongViec> allTasks = taskRepository.findByUserId(userId);
        OffsetDateTime nowOffset = nowZoned.toOffsetDateTime();
        List<CongViec> pendingRaw = allTasks.stream()
                .filter(t -> !"COMPLETED".equalsIgnoreCase(t.getStatus())
                        && !"CANCELLED".equalsIgnoreCase(t.getStatus())
                        && !"DONE".equalsIgnoreCase(t.getBoardStatus()))
                .toList();

        int overdueCount = (int) pendingRaw.stream()
                .filter(t -> t.getDueDate() != null && t.getDueDate().isBefore(nowOffset))
                .count();

        List<EmailService.DailyDigestTaskItem> digestTasks = pendingRaw.stream()
                .sorted(Comparator
                        .comparing((CongViec t) -> t.getDueDate() != null ? t.getDueDate() : OffsetDateTime.MAX)
                        .thenComparing(t -> priorityWeight(t.getPriority())))
                .limit(8)
                .map(t -> {
                    String title = Boolean.TRUE.equals(t.getIsLocked())
                            ? (isEnglish ? "Private task" : "Công việc riêng tư")
                            : (t.getTitle() != null ? t.getTitle() : (isEnglish ? "Untitled task" : "Công việc"));
                    String dueLabel = t.getDueDate() != null
                            ? t.getDueDate().atZoneSameInstant(zone).format(DateTimeFormatter.ofPattern("dd/MM HH:mm"))
                            : "";
                    return new EmailService.DailyDigestTaskItem(title,
                            t.getPriority() != null ? t.getPriority() : "MEDIUM", dueLabel);
                })
                .toList();

        boolean mailSent = emailService.sendDailyScheduleDigestEmail(
                user.getEmail(),
                user.getFullName(),
                dateLabel,
                zone.getId(),
                language,
                digestBlocks,
                digestTasks,
                overdueCount);

        if (!manualTrigger || mailSent) {
            pref.setLastMorningSummaryDate(today);
            pref.setUpdatedAt(OffsetDateTime.now());
            userPreferenceRepository.save(pref);
        }

        // Lưu thông báo xác nhận vào trung tâm thông báo
        if (!manualTrigger) {
            notificationRepository.save(ThongBao.builder()
                    .userId(userId)
                    .type("reminder")
                    .title(isEnglish
                            ? "Daily summary sent (" + dateLabel + ")"
                            : "Đã gửi email tổng hợp ngày " + dateLabel)
                    .message(isEnglish
                            ? String.format("Summary for %d scheduled items and %d pending tasks was dispatched to %s.",
                                    digestBlocks.size(), digestTasks.size(), user.getEmail())
                            : String.format(
                                    "Hệ thống đã tổng hợp %d lịch trình hôm nay và %d công việc cần làm gửi tới %s.",
                                    digestBlocks.size(), digestTasks.size(), user.getEmail()))
                    .isRead(false)
                    .isDeleted(false)
                    .createdAt(OffsetDateTime.now())
                    .updatedAt(OffsetDateTime.now())
                    .build());
        }

        Map<String, Object> result = new HashMap<>();
        result.put("success", true);
        result.put("mailSent", mailSent);
        result.put("email", user.getEmail());
        result.put("date", dateLabel);
        result.put("timeZone", zone.getId());
        result.put("scheduledBlocksCount", digestBlocks.size());
        result.put("pendingTasksCount", digestTasks.size());
        result.put("overdueCount", overdueCount);
        result.put("message", mailSent
                ? (isEnglish
                        ? "Daily schedule summary email has been sent to " + user.getEmail() + "."
                        : "Đã gửi email tổng hợp lịch trình hôm nay tới " + user.getEmail() + "!")
                : (isEnglish
                        ? "Email delivery is not enabled yet — preview summary was generated successfully."
                        : "Tính năng gửi email chưa được kích hoạt — bản tổng hợp thử nghiệm đã được tạo thành công."));
        return result;
    }

    private ZoneId resolveZone(String zoneId) {
        if (zoneId == null || zoneId.isBlank())
            return DEFAULT_ZONE;
        try {
            return ZoneId.of(zoneId.trim());
        } catch (DateTimeException ignored) {
            return DEFAULT_ZONE;
        }
    }

    private int priorityWeight(String p) {
        if ("URGENT".equalsIgnoreCase(p))
            return 0;
        if ("HIGH".equalsIgnoreCase(p))
            return 1;
        if ("MEDIUM".equalsIgnoreCase(p))
            return 2;
        return 3;
    }
}
