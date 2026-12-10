package com.taskmanager.service;

import com.taskmanager.dto.AuthDto;
import com.taskmanager.entity.CaiDatNguoiDung;
import com.taskmanager.entity.PhienDangNhap;
import com.taskmanager.exception.ResourceNotFoundException;
import com.taskmanager.repository.UserPreferenceRepository;
import com.taskmanager.repository.UserSessionRepository;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Slf4j
@Service
@RequiredArgsConstructor
public class UserSessionService {

    private final UserSessionRepository userSessionRepository;
    private final UserPreferenceRepository userPreferenceRepository;

    @Transactional
    public String createSession(Long userId, HttpServletRequest request) {
        String sid = UUID.randomUUID().toString();
        ClientInfo info = parseClientInfo(request, userId);
        OffsetDateTime now = OffsetDateTime.now();

        PhienDangNhap session = PhienDangNhap.builder()
                .userId(userId)
                .sessionTokenId(sid)
                .deviceName(info.browser() + " · " + info.os())
                .deviceType(info.deviceType())
                .browser(info.browser())
                .operatingSystem(info.os())
                .ipAddress(info.ipAddress())
                .location(info.location())
                .isRevoked(false)
                .lastActiveAt(now)
                .createdAt(now)
                .build();
        userSessionRepository.save(session);
        return sid;
    }

    @Transactional
    public boolean validateAndTouchSession(String sessionTokenId) {
        if (sessionTokenId == null || sessionTokenId.isBlank()) {
            return true; // Legacy token without sid remains valid
        }
        PhienDangNhap session = userSessionRepository.findBySessionTokenId(sessionTokenId).orElse(null);
        if (session == null) {
            return true;
        }
        if (Boolean.TRUE.equals(session.getIsRevoked())) {
            return false;
        }
        OffsetDateTime now = OffsetDateTime.now();
        if (session.getLastActiveAt() == null || session.getLastActiveAt().isBefore(now.minusMinutes(2))) {
            try {
                session.setLastActiveAt(now);
                userSessionRepository.save(session);
            } catch (Exception ex) {
                log.debug("Bo qua loi cap nhat lastActiveAt dong thoi cho session {}: {}", sessionTokenId, ex.getMessage());
            }
        }
        return true;
    }

    @Transactional
    public List<AuthDto.UserSessionResponse> listActiveSessions(
            Long userId,
            String currentSessionTokenId,
            HttpServletRequest request) {
        List<PhienDangNhap> active = userSessionRepository.findByUserIdAndIsRevokedFalseOrderByLastActiveAtDesc(userId);
        ClientInfo currentInfo = parseClientInfo(request, userId);
        OffsetDateTime now = OffsetDateTime.now();

        boolean hasCurrentMatch = currentSessionTokenId != null && !currentSessionTokenId.isBlank()
                && active.stream().anyMatch(s -> currentSessionTokenId.equals(s.getSessionTokenId()));

        // Nếu người dùng đang dùng token cũ chưa có sid, hoặc chưa có bản ghi nào -> ghi nhận phiên hiện tại
        PhienDangNhap syntheticCurrent = null;
        if (!hasCurrentMatch) {
            if (currentSessionTokenId != null && !currentSessionTokenId.isBlank()) {
                syntheticCurrent = userSessionRepository.save(PhienDangNhap.builder()
                        .userId(userId)
                        .sessionTokenId(currentSessionTokenId)
                        .deviceName(currentInfo.browser() + " · " + currentInfo.os())
                        .deviceType(currentInfo.deviceType())
                        .browser(currentInfo.browser())
                        .operatingSystem(currentInfo.os())
                        .ipAddress(currentInfo.ipAddress())
                        .location(currentInfo.location())
                        .isRevoked(false)
                        .lastActiveAt(now)
                        .createdAt(now)
                        .build());
                active = new ArrayList<>(active);
                active.add(0, syntheticCurrent);
            } else if (active.isEmpty()) {
                // Legacy token without sid and no sessions yet: create one record representing this active device
                String legacySid = "legacy-" + userId + "-" + Math.abs((currentInfo.browser() + currentInfo.os()).hashCode());
                syntheticCurrent = userSessionRepository.findBySessionTokenId(legacySid)
                        .map(existing -> {
                            existing.setIsRevoked(false);
                            existing.setLastActiveAt(now);
                            existing.setLocation(currentInfo.location());
                            existing.setIpAddress(currentInfo.ipAddress());
                            return userSessionRepository.save(existing);
                        })
                        .orElseGet(() -> userSessionRepository.save(PhienDangNhap.builder()
                                .userId(userId)
                                .sessionTokenId(legacySid)
                                .deviceName(currentInfo.browser() + " · " + currentInfo.os())
                                .deviceType(currentInfo.deviceType())
                                .browser(currentInfo.browser())
                                .operatingSystem(currentInfo.os())
                                .ipAddress(currentInfo.ipAddress())
                                .location(currentInfo.location())
                                .isRevoked(false)
                                .lastActiveAt(now)
                                .createdAt(now)
                                .build()));
                active = List.of(syntheticCurrent);
            }
        }

        final String effectiveCurrentSid = (currentSessionTokenId != null && !currentSessionTokenId.isBlank())
                ? currentSessionTokenId
                : (syntheticCurrent != null ? syntheticCurrent.getSessionTokenId() : null);

        List<AuthDto.UserSessionResponse> responses = new ArrayList<>();
        for (PhienDangNhap s : active) {
            boolean isCurrent = (effectiveCurrentSid != null && effectiveCurrentSid.equals(s.getSessionTokenId()))
                    || (effectiveCurrentSid == null && responses.isEmpty());
            responses.add(AuthDto.UserSessionResponse.builder()
                    .id(s.getId())
                    .deviceName(s.getDeviceName())
                    .deviceType(s.getDeviceType())
                    .browser(s.getBrowser())
                    .operatingSystem(s.getOperatingSystem())
                    .ipAddress(s.getIpAddress())
                    .location(s.getLocation())
                    .createdAt(s.getCreatedAt() != null ? s.getCreatedAt().toString() : null)
                    .lastActiveAt(s.getLastActiveAt() != null ? s.getLastActiveAt().toString() : null)
                    .current(isCurrent)
                    .build());
        }

        // Luôn đưa phiên hiện tại lên đầu danh sách
        responses.sort((a, b) -> {
            if (Boolean.TRUE.equals(a.getCurrent()) && !Boolean.TRUE.equals(b.getCurrent())) return -1;
            if (!Boolean.TRUE.equals(a.getCurrent()) && Boolean.TRUE.equals(b.getCurrent())) return 1;
            return 0;
        });

        return responses;
    }

    @Transactional
    public Map<String, Object> revokeSession(Long userId, Long sessionId, String currentSessionTokenId) {
        PhienDangNhap session = userSessionRepository.findByIdAndUserId(sessionId, userId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy phiên đăng nhập này."));
        if (currentSessionTokenId != null && currentSessionTokenId.equals(session.getSessionTokenId())) {
            throw new IllegalArgumentException("Không thể thu hồi phiên hiện tại tại đây. Hãy dùng nút Đăng xuất.");
        }
        session.setIsRevoked(true);
        userSessionRepository.save(session);
        return Map.of(
                "success", true,
                "revokedId", sessionId,
                "message", "Đã thu hồi phiên đăng nhập của thiết bị \"" + session.getDeviceName() + "\"."
        );
    }

    @Transactional
    public Map<String, Object> revokeAllOtherSessions(Long userId, String currentSessionTokenId) {
        String keepSid = (currentSessionTokenId != null && !currentSessionTokenId.isBlank())
                ? currentSessionTokenId
                : null;
        int count = userSessionRepository.revokeOtherSessions(userId, keepSid);
        return Map.of(
                "success", true,
                "revokedCount", count,
                "message", count > 0
                        ? "Đã đăng xuất khỏi " + count + " thiết bị khác."
                        : "Không có thiết bị nào khác đang hoạt động."
        );
    }

    @Transactional
    public void revokeCurrentSession(String currentSessionTokenId) {
        if (currentSessionTokenId == null || currentSessionTokenId.isBlank()) return;
        userSessionRepository.findBySessionTokenId(currentSessionTokenId).ifPresent(s -> {
            s.setIsRevoked(true);
            userSessionRepository.save(s);
        });
    }

    private record ClientInfo(String browser, String os, String deviceType, String ipAddress, String location) {}

    private ClientInfo parseClientInfo(HttpServletRequest request, Long userId) {
        String ua = request != null && request.getHeader("User-Agent") != null
                ? request.getHeader("User-Agent") : "";

        String browser = "Trình duyệt Web";
        if (ua.contains("Edg/")) browser = "Microsoft Edge";
        else if (ua.contains("OPR/") || ua.contains("Opera")) browser = "Opera";
        else if (ua.contains("Chrome/") && !ua.contains("Edg/")) browser = "Google Chrome";
        else if (ua.contains("Firefox/")) browser = "Firefox";
        else if (ua.contains("Safari/") && !ua.contains("Chrome/")) browser = "Safari";
        else if (ua.toLowerCase().contains("okhttp") || ua.toLowerCase().contains("android")) browser = "SmartTask Mobile";

        String os = "Windows";
        String deviceType = "DESKTOP";
        if (ua.contains("iPad") || (ua.contains("Android") && !ua.contains("Mobile"))) {
            os = ua.contains("iPad") ? "iPadOS" : "Android";
            deviceType = "TABLET";
        } else if (ua.contains("iPhone")) {
            os = "iOS";
            deviceType = "MOBILE";
        } else if (ua.contains("Android")) {
            os = "Android";
            deviceType = "MOBILE";
        } else if (ua.contains("Mac OS X") || ua.contains("Macintosh")) {
            os = "macOS";
        } else if (ua.contains("Linux")) {
            os = "Linux";
        } else if (ua.contains("Windows")) {
            os = "Windows";
        }

        String ip = "127.0.0.1";
        if (request != null) {
            String xff = request.getHeader("X-Forwarded-For");
            if (xff != null && !xff.isBlank()) {
                ip = xff.split(",")[0].trim();
            } else if (request.getRemoteAddr() != null) {
                ip = request.getRemoteAddr();
            }
            if ("0:0:0:0:0:0:0:1".equals(ip) || "::1".equals(ip)) {
                ip = "127.0.0.1";
            }
        }

        CaiDatNguoiDung pref = userPreferenceRepository.findByUserId(userId).orElse(null);
        String location = "Asia/Ho_Chi_Minh";
        if (pref != null) {
            if (pref.getCurrentAreaName() != null && !pref.getCurrentAreaName().isBlank()) {
                location = pref.getCurrentAreaName().trim();
            } else if (pref.getTimeZone() != null && !pref.getTimeZone().isBlank()) {
                location = pref.getTimeZone().trim();
            }
        }

        return new ClientInfo(browser, os, deviceType, ip, location);
    }
}
