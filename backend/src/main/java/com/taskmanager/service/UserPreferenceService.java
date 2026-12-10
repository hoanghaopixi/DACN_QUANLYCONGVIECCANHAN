package com.taskmanager.service;

import com.taskmanager.dto.UserPreferenceDto;
import com.taskmanager.entity.LichSuMedia;
import com.taskmanager.entity.CaiDatNguoiDung;
import com.taskmanager.repository.MediaHistoryRepository;
import com.taskmanager.repository.UserPreferenceRepository;
import com.taskmanager.util.UploadedMediaValidator;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.DateTimeException;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;

@Slf4j
@Service
@RequiredArgsConstructor
public class UserPreferenceService {

    private final UserPreferenceRepository userPreferenceRepository;
    private final MediaHistoryRepository mediaHistoryRepository;
    private final com.taskmanager.repository.UserRepository userRepository;

    @Transactional(readOnly = true)
    public UserPreferenceDto getPreference(Long userId) {
        CaiDatNguoiDung pref = userPreferenceRepository.findByUserId(userId)
                .orElseGet(() -> CaiDatNguoiDung.builder()
                        .userId(userId)
                        .workStartTime(LocalTime.of(8, 0))
                        .workEndTime(LocalTime.of(18, 0))
                        .workDays("MON,TUE,WED,THU,FRI")
                        .bufferMinutes(15)
                        .peakProductivityTime("MORNING")
                        .autoReschedule(true)
                        .timeZone("Asia/Ho_Chi_Minh")
                        .theme("LIGHT")
                        .backgroundUrl(null)
                        .backgroundType("NONE")
                        .overlayDarkness(50)
                        .lunchBreakStart(LocalTime.of(12, 0))
                        .lunchBreakEnd(LocalTime.of(13, 0))
                        .allowWeekendTasks(true)
                        .aiAutoFindSlot(true)
                        .aiAlwaysAskBeforeChange(true)
                        .aiAllowSplitLongTasks(true)
                        .aiAutoMoveFixedTasks(false)
                        .reminderMinutesBefore(15)
                        .dndStartTime(LocalTime.of(22, 0))
                        .dndEndTime(LocalTime.of(7, 0))
                        .enableDeviceNotifications(true)
                        .enableMorningSummaryEmail(false)
                        .morningSummaryTime(LocalTime.of(7, 30))
                        .language("Tiếng Việt")
                        .build());

        return toDto(pref);
    }

    private static final java.util.Set<String> VALID_PEAK_TIMES =
            java.util.Set.of("MORNING", "AFTERNOON", "EVENING", "ALL_DAY");
    private static final java.util.Set<String> VALID_THEMES =
            java.util.Set.of("LIGHT", "DARK", "SYSTEM");
    private static final java.util.Set<String> VALID_BG_TYPES =
            java.util.Set.of("NONE", "IMAGE", "VIDEO");

    private LocalTime parsePreferenceTime(String raw, String fieldLabel) {
        String clean = raw.trim();
        try {
            if (clean.length() == 4 && clean.charAt(1) == ':') clean = "0" + clean;
            return LocalTime.parse(clean);
        } catch (Exception e) {
            throw new IllegalArgumentException(fieldLabel + " không đúng định dạng HH:mm.");
        }
    }

    @Transactional
    public UserPreferenceDto updatePreference(Long userId, UserPreferenceDto dto) {
        if (dto == null) {
            throw new IllegalArgumentException("Dữ liệu thiết lập không hợp lệ.");
        }
        CaiDatNguoiDung pref = userPreferenceRepository.findByUserId(userId)
                .orElseGet(() -> CaiDatNguoiDung.builder().userId(userId).build());

        if (dto.getWorkStartTime() != null && !dto.getWorkStartTime().isBlank()) {
            pref.setWorkStartTime(parsePreferenceTime(dto.getWorkStartTime(), "Giờ bắt đầu làm việc"));
        }
        if (dto.getWorkEndTime() != null && !dto.getWorkEndTime().isBlank()) {
            pref.setWorkEndTime(parsePreferenceTime(dto.getWorkEndTime(), "Giờ kết thúc làm việc"));
        }
        if (dto.getWorkDays() != null) {
            String trimmedDays = dto.getWorkDays().trim().toUpperCase();
            if (trimmedDays.isEmpty() || trimmedDays.length() > 64) {
                throw new IllegalArgumentException("Ngày làm việc trong tuần không hợp lệ.");
            }
            pref.setWorkDays(trimmedDays);
        }
        if (dto.getBufferMinutes() != null) {
            int buf = dto.getBufferMinutes();
            if (buf < 0 || buf > 180) {
                throw new IllegalArgumentException("Thời gian đệm giữa các công việc phải từ 0 đến 180 phút.");
            }
            pref.setBufferMinutes(buf);
        }
        if (dto.getPeakProductivityTime() != null && !dto.getPeakProductivityTime().isBlank()) {
            String peak = dto.getPeakProductivityTime().trim().toUpperCase();
            if (!VALID_PEAK_TIMES.contains(peak)) {
                throw new IllegalArgumentException("Khung giờ tập trung cao nhất không hợp lệ.");
            }
            pref.setPeakProductivityTime(peak);
        }
        if (dto.getAutoReschedule() != null) {
            pref.setAutoReschedule(dto.getAutoReschedule());
        }
        if (dto.getTimeZone() != null && !dto.getTimeZone().isBlank()) {
            String tz = dto.getTimeZone().trim();
            try {
                ZoneId.of(tz);
                pref.setTimeZone(tz);
            } catch (DateTimeException e) {
                throw new IllegalArgumentException("Múi giờ không hợp lệ: " + tz);
            }
        }
        if (dto.getTheme() != null && !dto.getTheme().isBlank()) {
            String th = dto.getTheme().trim().toUpperCase();
            if (!VALID_THEMES.contains(th)) {
                throw new IllegalArgumentException("Chế độ giao diện không hợp lệ.");
            }
            pref.setTheme(th);
        }
        if (dto.getBackgroundUrl() != null) {
            String trimmed = dto.getBackgroundUrl().trim();
            if (trimmed.length() > 2000) {
                throw new IllegalArgumentException("Đường dẫn hình nền quá dài.");
            }
            pref.setBackgroundUrl(trimmed.isEmpty() ? null : trimmed);
        }
        if (dto.getBackgroundType() != null && !dto.getBackgroundType().isBlank()) {
            String bgType = dto.getBackgroundType().trim().toUpperCase();
            if (!VALID_BG_TYPES.contains(bgType)) {
                throw new IllegalArgumentException("Loại hình nền không hợp lệ.");
            }
            pref.setBackgroundType(bgType);
        }
        if (dto.getOverlayDarkness() != null) {
            pref.setOverlayDarkness(Math.max(0, Math.min(100, dto.getOverlayDarkness())));
        }
        if (dto.getLunchBreakStart() != null && !dto.getLunchBreakStart().isBlank()) {
            pref.setLunchBreakStart(parsePreferenceTime(dto.getLunchBreakStart(), "Giờ bắt đầu nghỉ trưa"));
        }
        if (dto.getLunchBreakEnd() != null && !dto.getLunchBreakEnd().isBlank()) {
            pref.setLunchBreakEnd(parsePreferenceTime(dto.getLunchBreakEnd(), "Giờ kết thúc nghỉ trưa"));
        }
        if (dto.getAllowWeekendTasks() != null) {
            pref.setAllowWeekendTasks(dto.getAllowWeekendTasks());
        }
        if (dto.getAiAutoFindSlot() != null) {
            pref.setAiAutoFindSlot(dto.getAiAutoFindSlot());
        }
        if (dto.getAiAlwaysAskBeforeChange() != null) {
            pref.setAiAlwaysAskBeforeChange(dto.getAiAlwaysAskBeforeChange());
        }
        if (dto.getAiAllowSplitLongTasks() != null) {
            pref.setAiAllowSplitLongTasks(dto.getAiAllowSplitLongTasks());
        }
        if (dto.getAiAutoMoveFixedTasks() != null) {
            pref.setAiAutoMoveFixedTasks(dto.getAiAutoMoveFixedTasks());
        }
        if (dto.getReminderMinutesBefore() != null) {
            int rem = dto.getReminderMinutesBefore();
            if (rem < 1 || rem > 240) {
                throw new IllegalArgumentException("Thời gian nhắc trước phải nằm trong khoảng 1 đến 240 phút.");
            }
            pref.setReminderMinutesBefore(rem);
        }
        if (dto.getDndStartTime() != null && !dto.getDndStartTime().isBlank()) {
            pref.setDndStartTime(parsePreferenceTime(dto.getDndStartTime(), "Giờ bắt đầu Không làm phiền"));
        }
        if (dto.getDndEndTime() != null && !dto.getDndEndTime().isBlank()) {
            pref.setDndEndTime(parsePreferenceTime(dto.getDndEndTime(), "Giờ kết thúc Không làm phiền"));
        }
        if (dto.getDndStartTime() != null && dto.getDndEndTime() != null
                && pref.getDndStartTime() != null && pref.getDndStartTime().equals(pref.getDndEndTime())) {
            throw new IllegalArgumentException("Giờ bắt đầu và kết thúc Không làm phiền không được trùng nhau.");
        }
        if (dto.getEnableDeviceNotifications() != null) {
            pref.setEnableDeviceNotifications(dto.getEnableDeviceNotifications());
        }
        if (dto.getEnableMorningSummaryEmail() != null) {
            if (Boolean.TRUE.equals(dto.getEnableMorningSummaryEmail())) {
                boolean verified = userRepository.findById(userId)
                        .map(u -> Boolean.TRUE.equals(u.getIsEmailVerified()))
                        .orElse(false);
                if (!verified) {
                    throw new IllegalArgumentException("Vui lòng xác minh địa chỉ email trước khi bật gửi email tổng hợp mỗi ngày.");
                }
            }
            pref.setEnableMorningSummaryEmail(dto.getEnableMorningSummaryEmail());
        }
        if (dto.getMorningSummaryTime() != null && !dto.getMorningSummaryTime().isBlank()) {
            try {
                LocalTime parsedSummaryTime = LocalTime.parse(dto.getMorningSummaryTime().trim());
                if (pref.getMorningSummaryTime() == null || !pref.getMorningSummaryTime().equals(parsedSummaryTime)) {
                    pref.setMorningSummaryTime(parsedSummaryTime);
                    // Cho phép gửi lại trong hôm nay nếu người dùng đổi sang khung giờ tương lai mới
                    ZoneId userZone = ZoneId.of("Asia/Ho_Chi_Minh");
                    try {
                        if (pref.getTimeZone() != null) userZone = ZoneId.of(pref.getTimeZone());
                    } catch (Exception ignored) {}
                    if (parsedSummaryTime.isAfter(LocalTime.now(userZone))) {
                        pref.setLastMorningSummaryDate(null);
                    }
                }
            } catch (Exception e) {
                throw new IllegalArgumentException("Giờ gửi email tổng hợp không đúng định dạng HH:mm.");
            }
        }
        if (dto.getLanguage() != null && !dto.getLanguage().isBlank()) {
            pref.setLanguage(dto.getLanguage().trim());
        }
        if (dto.getAllowLocation() != null) {
            pref.setAllowLocation(dto.getAllowLocation());
        }
        if (dto.getCurrentLatitude() != null) {
            if (Double.isNaN(dto.getCurrentLatitude()) || dto.getCurrentLatitude() < -90.0 || dto.getCurrentLatitude() > 90.0) {
                throw new IllegalArgumentException("Vĩ độ hiện tại không hợp lệ.");
            }
            pref.setCurrentLatitude(dto.getCurrentLatitude());
        }
        if (dto.getCurrentLongitude() != null) {
            if (Double.isNaN(dto.getCurrentLongitude()) || dto.getCurrentLongitude() < -180.0 || dto.getCurrentLongitude() > 180.0) {
                throw new IllegalArgumentException("Kinh độ hiện tại không hợp lệ.");
            }
            pref.setCurrentLongitude(dto.getCurrentLongitude());
        }
        if (dto.getCurrentAreaName() != null) {
            String trimmedArea = dto.getCurrentAreaName().trim();
            if (trimmedArea.length() > 255) {
                trimmedArea = trimmedArea.substring(0, 255);
            }
            pref.setCurrentAreaName(trimmedArea.isEmpty() ? null : trimmedArea);
        }

        if (pref.getWorkStartTime() != null && pref.getWorkEndTime() != null
                && !pref.getWorkEndTime().isAfter(pref.getWorkStartTime())) {
            throw new IllegalArgumentException("Giờ kết thúc làm việc phải lớn hơn giờ bắt đầu.");
        }
        if (pref.getLunchBreakStart() != null && pref.getLunchBreakEnd() != null
                && !pref.getLunchBreakEnd().isAfter(pref.getLunchBreakStart())) {
            throw new IllegalArgumentException("Giờ kết thúc nghỉ trưa phải lớn hơn giờ bắt đầu.");
        }

        pref.setUpdatedAt(OffsetDateTime.now());

        // Đồng bộ họ tên, số điện thoại và ảnh đại diện vào bảng nguoidung nếu có gửi kèm
        if (dto.getFullName() != null || dto.getPhone() != null || dto.getAvatarUrl() != null) {
            userRepository.findById(userId).ifPresent(user -> {
                boolean changed = false;
                if (dto.getFullName() != null && !dto.getFullName().isBlank()) {
                    String trimmedName = dto.getFullName().trim();
                    if (trimmedName.length() < 2 || trimmedName.length() > 100) {
                        throw new IllegalArgumentException("Họ và tên phải có từ 2 đến 100 ký tự.");
                    }
                    user.setFullName(trimmedName);
                    changed = true;
                }
                if (dto.getPhone() != null) {
                    String trimmedPhone = dto.getPhone().trim();
                    if (trimmedPhone.length() > 20 || !trimmedPhone.matches("^[0-9+() .-]*$")) {
                        throw new IllegalArgumentException("Số điện thoại không hợp lệ (tối đa 20 ký tự số).");
                    }
                    user.setPhoneNumber(trimmedPhone);
                    changed = true;
                }
                if (dto.getAvatarUrl() != null) {
                    String trimmedAvatar = dto.getAvatarUrl().trim();
                    if (trimmedAvatar.length() > 2000) {
                        throw new IllegalArgumentException("Đường dẫn ảnh đại diện quá dài.");
                    }
                    user.setAvatarUrl(trimmedAvatar.isEmpty() ? null : trimmedAvatar);
                    changed = true;
                }
                if (changed) {
                    user.setUpdatedAt(OffsetDateTime.now());
                    userRepository.save(user);
                }
            });
        }

        CaiDatNguoiDung saved = userPreferenceRepository.save(pref);
        return toDto(saved);
    }

    @org.springframework.beans.factory.annotation.Value("${app.upload.dir:uploads}")
    private String uploadDir = "uploads";

    @Transactional
    public java.util.Map<String, Object> uploadBackground(Long userId, org.springframework.web.multipart.MultipartFile file) {
        UploadedMediaValidator.DetectedMedia detectedMedia;
        try {
            detectedMedia = UploadedMediaValidator.detectBackground(file);
        } catch (java.io.IOException e) {
            throw new IllegalArgumentException("Không đọc được tệp hình nền/video tải lên.", e);
        }
        String originalFilename = file.getOriginalFilename();
        String extension = detectedMedia.extension();
        String bgType = detectedMedia.type();

        try {
            java.nio.file.Path bgDir = java.nio.file.Paths.get(uploadDir, "backgrounds").toAbsolutePath().normalize();
            if (!java.nio.file.Files.exists(bgDir)) {
                java.nio.file.Files.createDirectories(bgDir);
            }

            String fileName = java.util.UUID.randomUUID() + extension;
            java.nio.file.Path targetPath = bgDir.resolve(fileName);

            java.nio.file.Files.copy(file.getInputStream(), targetPath, java.nio.file.StandardCopyOption.REPLACE_EXISTING);

            CaiDatNguoiDung pref = userPreferenceRepository.findByUserId(userId)
                    .orElseGet(() -> CaiDatNguoiDung.builder().userId(userId).build());

            String publicUrl = "/api/uploads/backgrounds/" + fileName;
            pref.setBackgroundUrl(publicUrl);
            pref.setBackgroundType(bgType);
            if (pref.getOverlayDarkness() == null) {
                pref.setOverlayDarkness(50);
            }
            pref.setUpdatedAt(OffsetDateTime.now());
            userPreferenceRepository.save(pref);

            // Lưu lịch sử hình nền/video vào CSDL để qua máy khác vẫn đồng bộ
            try {
                mediaHistoryRepository.save(LichSuMedia.builder()
                        .userId(userId)
                        .mediaType("BACKGROUND_" + bgType)
                        .url(publicUrl)
                        .fileName(originalFilename != null ? originalFilename.substring(0, Math.min(originalFilename.length(), 255)) : fileName)
                        .fileSize(file.getSize())
                        .createdAt(OffsetDateTime.now())
                        .build());
            } catch (Exception historyEx) {
                // Log and continue
            }

            return java.util.Map.of(
                    "success", true,
                    "message", "Tải hình nền cá nhân hóa thành công",
                    "backgroundUrl", publicUrl,
                    "backgroundType", bgType,
                    "overlayDarkness", pref.getOverlayDarkness()
            );
        } catch (java.io.IOException e) {
            throw new RuntimeException("Không thể lưu tệp hình nền lúc này. Vui lòng thử lại.", e);
        }
    }

    private UserPreferenceDto toDto(CaiDatNguoiDung p) {
        com.taskmanager.entity.NguoiDung user = userRepository.findById(p.getUserId()).orElse(null);
        return UserPreferenceDto.builder()
                .id(p.getId())
                .userId(p.getUserId())
                .fullName(user != null ? user.getFullName() : null)
                .phone(user != null ? user.getPhoneNumber() : null)
                .avatarUrl(user != null ? user.getAvatarUrl() : null)
                .language(p.getLanguage() != null ? p.getLanguage() : "Tiếng Việt")
                .workStartTime(p.getWorkStartTime() != null ? String.format("%02d:%02d", p.getWorkStartTime().getHour(), p.getWorkStartTime().getMinute()) : "08:00")
                .workEndTime(p.getWorkEndTime() != null ? String.format("%02d:%02d", p.getWorkEndTime().getHour(), p.getWorkEndTime().getMinute()) : "18:00")
                .lunchBreakStart(p.getLunchBreakStart() != null ? String.format("%02d:%02d", p.getLunchBreakStart().getHour(), p.getLunchBreakStart().getMinute()) : "12:00")
                .lunchBreakEnd(p.getLunchBreakEnd() != null ? String.format("%02d:%02d", p.getLunchBreakEnd().getHour(), p.getLunchBreakEnd().getMinute()) : "13:00")
                .workDays(p.getWorkDays() != null ? p.getWorkDays() : "MON,TUE,WED,THU,FRI")
                .bufferMinutes(p.getBufferMinutes() != null ? p.getBufferMinutes() : 15)
                .allowWeekendTasks(p.getAllowWeekendTasks() != null ? p.getAllowWeekendTasks() : true)
                .peakProductivityTime(p.getPeakProductivityTime() != null ? p.getPeakProductivityTime() : "MORNING")
                .autoReschedule(p.getAutoReschedule() != null ? p.getAutoReschedule() : true)
                .aiAutoFindSlot(p.getAiAutoFindSlot() != null ? p.getAiAutoFindSlot() : true)
                .aiAlwaysAskBeforeChange(p.getAiAlwaysAskBeforeChange() != null ? p.getAiAlwaysAskBeforeChange() : true)
                .aiAllowSplitLongTasks(p.getAiAllowSplitLongTasks() != null ? p.getAiAllowSplitLongTasks() : true)
                .aiAutoMoveFixedTasks(p.getAiAutoMoveFixedTasks() != null ? p.getAiAutoMoveFixedTasks() : false)
                .timeZone(p.getTimeZone() != null ? p.getTimeZone() : "Asia/Ho_Chi_Minh")
                .theme(p.getTheme() != null ? p.getTheme() : "LIGHT")
                .backgroundUrl(p.getBackgroundUrl())
                .backgroundType(p.getBackgroundType() != null ? p.getBackgroundType() : "NONE")
                .overlayDarkness(p.getOverlayDarkness() != null ? p.getOverlayDarkness() : 50)
                .reminderMinutesBefore(p.getReminderMinutesBefore() != null ? p.getReminderMinutesBefore() : 15)
                .dndStartTime(p.getDndStartTime() != null ? String.format("%02d:%02d", p.getDndStartTime().getHour(), p.getDndStartTime().getMinute()) : "22:00")
                .dndEndTime(p.getDndEndTime() != null ? String.format("%02d:%02d", p.getDndEndTime().getHour(), p.getDndEndTime().getMinute()) : "07:00")
                .enableDeviceNotifications(p.getEnableDeviceNotifications() != null ? p.getEnableDeviceNotifications() : true)
                .enableMorningSummaryEmail(p.getEnableMorningSummaryEmail() != null ? p.getEnableMorningSummaryEmail() : false)
                .morningSummaryTime(p.getMorningSummaryTime() != null
                        ? String.format("%02d:%02d", p.getMorningSummaryTime().getHour(), p.getMorningSummaryTime().getMinute())
                        : "07:30")
                .lastMorningSummaryDate(p.getLastMorningSummaryDate() != null ? p.getLastMorningSummaryDate().toString() : null)
                .allowLocation(p.getAllowLocation() != null ? p.getAllowLocation() : false)
                .currentLatitude(p.getCurrentLatitude())
                .currentLongitude(p.getCurrentLongitude())
                .currentAreaName(p.getCurrentAreaName())
                .build();
    }
}
