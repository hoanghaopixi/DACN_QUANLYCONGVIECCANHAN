package com.taskmanager.service;

import com.taskmanager.client.gemini.GeminiApiClient;
import com.taskmanager.entity.CaiDatHeThong;
import com.taskmanager.repository.AiSchedulingLogRepository;
import com.taskmanager.repository.SystemSettingRepository;
import jakarta.annotation.PostConstruct;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.LinkedHashMap;
import java.util.Map;

@Slf4j
@Service
@RequiredArgsConstructor
public class SystemSettingService {

    private static final ZoneId VIETNAM_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    private final SystemSettingRepository systemSettingRepository;
    private final AiSchedulingLogRepository aiSchedulingLogRepository;
    private final GeminiApiClient geminiApiClient;

    private volatile CaiDatHeThong cached;

    @PostConstruct
    public void initRuntimeFromSettings() {
        try {
            CaiDatHeThong settings = getSettings();
            syncRuntimeConfig(settings);
        } catch (Exception ex) {
            log.debug("Chua the dong bo caidathethong luc khoi dong (bang se duoc khoi tao sau): {}", ex.getMessage());
        }
    }

    public CaiDatHeThong getSettings() {
        CaiDatHeThong current = this.cached;
        if (current != null) {
            return current;
        }
        synchronized (this) {
            if (this.cached != null) {
                return this.cached;
            }
            CaiDatHeThong loaded = systemSettingRepository.findTopByOrderByIdAsc()
                    .orElseGet(this::createDefaultRowSafe);
            this.cached = loaded;
            syncRuntimeConfig(loaded);
            return loaded;
        }
    }

    @Transactional
    public CaiDatHeThong refreshAndGet() {
        CaiDatHeThong loaded = systemSettingRepository.findTopByOrderByIdAsc()
                .orElseGet(this::createDefaultRowSafe);
        this.cached = loaded;
        syncRuntimeConfig(loaded);
        return loaded;
    }

    @Transactional
    public CaiDatHeThong saveSettings(CaiDatHeThong updated) {
        updated.setUpdatedAt(OffsetDateTime.now(VIETNAM_ZONE));
        CaiDatHeThong saved = systemSettingRepository.save(updated);
        this.cached = saved;
        syncRuntimeConfig(saved);
        return saved;
    }

    public Map<String, Object> getPublicStatus() {
        CaiDatHeThong s = getSettings();
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("systemName", s.getSystemName() != null ? s.getSystemName() : "SmartTask AI");
        map.put("maintenanceMode", Boolean.TRUE.equals(s.getMaintenanceMode()));
        map.put("maintenanceMessage", s.getMaintenanceMessage() != null ? s.getMaintenanceMessage() : "");
        map.put("globalAnnouncement", s.getGlobalAnnouncement() != null ? s.getGlobalAnnouncement() : "");
        map.put("allowRegistration", !Boolean.FALSE.equals(s.getAllowRegistration()));
        map.put("allowGoogleLogin", !Boolean.FALSE.equals(s.getAllowGoogleLogin()));
        map.put("aiEnabled", !Boolean.FALSE.equals(s.getAiEnabled()));
        return map;
    }

    public void assertAiAllowed(Long userId) {
        CaiDatHeThong s = getSettings();
        if (Boolean.FALSE.equals(s.getAiEnabled())) {
            throw new IllegalStateException("Tính năng Trợ lý AI toàn hệ thống đang được Quản trị viên tạm tắt.");
        }
        int dailyLimit = s.getAiDailyLimitPerUser() != null ? s.getAiDailyLimitPerUser() : 0;
        if (dailyLimit > 0 && userId != null) {
            OffsetDateTime startOfToday = LocalDate.now(VIETNAM_ZONE)
                    .atStartOfDay(VIETNAM_ZONE)
                    .toOffsetDateTime();
            long usedToday = aiSchedulingLogRepository.countByUserIdAndCreatedAtAfter(userId, startOfToday);
            if (usedToday >= dailyLimit) {
                throw new IllegalStateException(
                        "Bạn đã đạt giới hạn " + dailyLimit + " lượt sử dụng AI trong ngày hôm nay. Vui lòng thử lại vào ngày mai.");
            }
        }
    }

    public void syncRuntimeConfig(CaiDatHeThong settings) {
        if (settings == null) return;
        boolean groqEnabled = !Boolean.FALSE.equals(settings.getGroqFallbackEnabled());
        int rpm = settings.getAiMaxRpmPerModel() != null && settings.getAiMaxRpmPerModel() > 0
                ? settings.getAiMaxRpmPerModel()
                : 15;
        geminiApiClient.setRuntimeConfig(groqEnabled, rpm);
    }

    private CaiDatHeThong createDefaultRowSafe() {
        try {
            CaiDatHeThong def = CaiDatHeThong.builder().build();
            return systemSettingRepository.save(def);
        } catch (Exception ex) {
            return CaiDatHeThong.builder().id(1L).build();
        }
    }
}
