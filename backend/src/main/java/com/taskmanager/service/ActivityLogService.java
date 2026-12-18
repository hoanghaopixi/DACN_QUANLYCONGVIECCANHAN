package com.taskmanager.service;

import com.taskmanager.entity.NguoiDung;
import com.taskmanager.entity.NhatKyHoatDong;
import com.taskmanager.repository.ActivityLogRepository;
import com.taskmanager.repository.UserRepository;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import tools.jackson.databind.json.JsonMapper;

import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.Locale;
import java.util.concurrent.CompletableFuture;

@Slf4j
@Service
@RequiredArgsConstructor
public class ActivityLogService {

    private static final ZoneId VIETNAM_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    private final ActivityLogRepository activityLogRepository;
    private final UserRepository userRepository;
    private final JsonMapper objectMapper;

    public void logAdminAction(
            Long adminUserId,
            String adminEmail,
            String actionType,
            String description,
            String status,
            HttpServletRequest request,
            Object details
    ) {
        String ip = extractIp(request);
        String device = extractDeviceSummary(request);
        String endpoint = request != null ? extractPath(request) : "/admin";
        String method = request != null ? request.getMethod() : "POST";
        saveAsync(adminUserId, adminEmail, "ADMIN", actionType, "ADMIN", method, endpoint, description, status, ip, device, details);
    }

    public void logAuthEvent(
            Long userId,
            String email,
            String actorRole,
            String actionType,
            String description,
            String status,
            HttpServletRequest request
    ) {
        String ip = extractIp(request);
        String device = extractDeviceSummary(request);
        String endpoint = request != null ? extractPath(request) : "/auth";
        String method = request != null ? request.getMethod() : "POST";
        saveAsync(userId, email, actorRole, actionType, "AUTH", method, endpoint, description, status, ip, device, null);
    }

    public void logHttpMutation(
            Long userId,
            String method,
            String path,
            int statusCode,
            String ipAddress,
            String deviceSummary
    ) {
        if (path == null || path.isBlank()) return;
        // Các luồng đăng nhập/đăng ký/đăng xuất và admin CRUD đã tự ghi nhật ký chi tiết riêng
        if (path.startsWith("/admin")
                || path.equals("/auth/login")
                || path.equals("/auth/register")
                || path.equals("/auth/google")
                || path.equals("/auth/logout")
                || path.equals("/auth/reset-password")
                || path.equals("/auth/change-password")
                || path.startsWith("/realtime")) {
            return;
        }

        ResolvedAction resolved = resolveAction(method, path);
        if (resolved == null) return;

        String status = (statusCode >= 200 && statusCode < 300) ? "SUCCESS" : "FAILED";
        CompletableFuture.runAsync(() -> {
            try {
                String email = null;
                String role = "USER";
                if (userId != null) {
                    NguoiDung user = userRepository.findById(userId).orElse(null);
                    if (user != null) {
                        email = user.getEmail();
                        boolean isAdmin = user.getRoles().stream()
                                .anyMatch(r -> "ROLE_ADMIN".equals(r.getName()));
                        role = isAdmin ? "ADMIN" : "USER";
                    }
                }
                NhatKyHoatDong entity = NhatKyHoatDong.builder()
                        .userId(userId)
                        .userEmail(email)
                        .actorRole(role)
                        .actionType(resolved.actionType())
                        .module(resolved.module())
                        .httpMethod(method != null ? method.toUpperCase(Locale.ROOT) : "POST")
                        .endpoint(truncate(path, 250))
                        .description(resolved.description())
                        .status(status)
                        .ipAddress(truncate(ipAddress, 64))
                        .deviceInfo(truncate(deviceSummary, 180))
                        .createdAt(OffsetDateTime.now(VIETNAM_ZONE))
                        .build();
                activityLogRepository.save(entity);
            } catch (Exception ex) {
                log.debug("Khong the ghi nhatkyhoatdong cho {}: {}", path, ex.getMessage());
            }
        });
    }

    private void saveAsync(
            Long userId,
            String email,
            String actorRole,
            String actionType,
            String module,
            String method,
            String endpoint,
            String description,
            String status,
            String ipAddress,
            String deviceInfo,
            Object details
    ) {
        CompletableFuture.runAsync(() -> {
            try {
                String finalEmail = email;
                String finalRole = actorRole;
                if ((finalEmail == null || finalEmail.isBlank()) && userId != null) {
                    NguoiDung u = userRepository.findById(userId).orElse(null);
                    if (u != null) {
                        finalEmail = u.getEmail();
                        if (finalRole == null) {
                            finalRole = u.getRoles().stream().anyMatch(r -> "ROLE_ADMIN".equals(r.getName()))
                                    ? "ADMIN" : "USER";
                        }
                    }
                }
                String detailsJson = null;
                if (details != null) {
                    try {
                        detailsJson = objectMapper.writeValueAsString(details);
                    } catch (Exception ignored) {
                    }
                }
                NhatKyHoatDong entry = NhatKyHoatDong.builder()
                        .userId(userId)
                        .userEmail(truncate(finalEmail, 120))
                        .actorRole(finalRole != null ? finalRole : "USER")
                        .actionType(truncate(actionType, 60))
                        .module(truncate(module, 40))
                        .httpMethod(method != null ? method.toUpperCase(Locale.ROOT) : "POST")
                        .endpoint(truncate(endpoint, 250))
                        .description(description != null ? description : actionType)
                        .status(status != null ? status : "SUCCESS")
                        .ipAddress(truncate(ipAddress, 64))
                        .deviceInfo(truncate(deviceInfo, 180))
                        .detailsJson(detailsJson)
                        .createdAt(OffsetDateTime.now(VIETNAM_ZONE))
                        .build();
                activityLogRepository.save(entry);
            } catch (Exception ex) {
                log.debug("Khong the luu nhatkyhoatdong: {}", ex.getMessage());
            }
        });
    }

    public static String extractIp(HttpServletRequest request) {
        if (request == null) return "127.0.0.1";
        String forwarded = request.getHeader("X-Forwarded-For");
        if (forwarded != null && !forwarded.isBlank()) {
            return forwarded.split(",")[0].trim();
        }
        String realIp = request.getHeader("X-Real-IP");
        if (realIp != null && !realIp.isBlank()) {
            return realIp.trim();
        }
        String remote = request.getRemoteAddr();
        if ("0:0:0:0:0:0:0:1".equals(remote) || "::1".equals(remote)) {
            return "127.0.0.1";
        }
        return remote != null ? remote : "127.0.0.1";
    }

    public static String extractDeviceSummary(HttpServletRequest request) {
        if (request == null) return "Web Browser";
        String ua = request.getHeader("User-Agent");
        if (ua == null || ua.isBlank()) return "Unknown Client";
        String browser = "Browser";
        if (ua.contains("Edg/")) browser = "Microsoft Edge";
        else if (ua.contains("Chrome/") && !ua.contains("Edg/")) browser = "Chrome";
        else if (ua.contains("Firefox/")) browser = "Firefox";
        else if (ua.contains("Safari/") && !ua.contains("Chrome/")) browser = "Safari";
        else if (ua.contains("okhttp") || ua.contains("Android")) browser = "Android App";
        else if (ua.contains("curl")) browser = "cURL";

        String os = "Desktop";
        if (ua.contains("Windows")) os = "Windows";
        else if (ua.contains("Mac OS X")) os = "macOS";
        else if (ua.contains("Android")) os = "Android";
        else if (ua.contains("iPhone") || ua.contains("iPad")) os = "iOS";
        else if (ua.contains("Linux")) os = "Linux";

        return browser + " · " + os;
    }

    private static String extractPath(HttpServletRequest request) {
        String uri = request.getRequestURI();
        String ctx = request.getContextPath();
        if (ctx != null && !ctx.isEmpty() && uri != null && uri.startsWith(ctx)) {
            return uri.substring(ctx.length());
        }
        return uri != null ? uri : "";
    }

    private record ResolvedAction(String module, String actionType, String description) {}

    private ResolvedAction resolveAction(String method, String path) {
        String m = method == null ? "POST" : method.toUpperCase(Locale.ROOT);
        if (path.startsWith("/tasks") || path.startsWith("/subtasks") || path.startsWith("/timeblocks")) {
            String act = switch (m) {
                case "POST" -> "TASK_CREATE";
                case "DELETE" -> "TASK_DELETE";
                default -> "TASK_UPDATE";
            };
            String desc = switch (m) {
                case "POST" -> "Tạo mới công việc / khối thời gian";
                case "DELETE" -> "Xóa công việc / khối thời gian";
                default -> "Cập nhật công việc / trạng thái lịch";
            };
            return new ResolvedAction("TASKS", act, desc);
        }
        if (path.startsWith("/notes")) {
            String act = switch (m) {
                case "POST" -> "NOTE_CREATE";
                case "DELETE" -> "NOTE_DELETE";
                default -> "NOTE_UPDATE";
            };
            String desc = switch (m) {
                case "POST" -> "Tạo ghi chú cá nhân mới";
                case "DELETE" -> "Xóa ghi chú cá nhân";
                default -> "Cập nhật / ghim / khóa ghi chú";
            };
            return new ResolvedAction("NOTES", act, desc);
        }
        if (path.startsWith("/team-workspaces")) {
            return new ResolvedAction("TEAM", "TEAM_ACTION", "Thao tác trên không gian làm việc nhóm");
        }
        if (path.startsWith("/workspaces")) {
            return new ResolvedAction("WORKSPACES", "WORKSPACE_" + mapVerb(m), "Thao tác không gian làm việc cá nhân");
        }
        if (path.startsWith("/categories")) {
            return new ResolvedAction("TASKS", "CATEGORY_" + mapVerb(m), "Quản lý danh mục công việc");
        }
        if (path.startsWith("/ai/")) {
            String action = path.contains("auto-schedule") ? "AI_AUTO_SCHEDULE"
                    : path.contains("breakdown") ? "AI_TASK_BREAKDOWN"
                    : path.contains("parse-task") ? "AI_PARSE_TASK"
                    : path.contains("import-schedule") ? "AI_IMPORT_SCHEDULE"
                    : path.contains("summarize-notes") ? "AI_SUMMARIZE_NOTES"
                    : "AI_REQUEST";
            return new ResolvedAction("AI", action, "Sử dụng trợ lý Gemini AI (" + action + ")");
        }
        if (path.startsWith("/preferences") || path.startsWith("/user-preferences") || path.startsWith("/schedule/time-slots")) {
            return new ResolvedAction("SETTINGS", "PREFERENCE_UPDATE", "Cập nhật tùy chọn cá nhân / khung giờ");
        }
        if (path.startsWith("/media") || path.startsWith("/auth/upload-avatar") || path.startsWith("/auth/avatar")) {
            return new ResolvedAction("MEDIA", "MEDIA_" + mapVerb(m), "Tải lên hoặc xóa tệp phương tiện");
        }
        if (path.startsWith("/schedule-shares")) {
            return new ResolvedAction("SHARES", "SHARE_" + mapVerb(m), "Chia sẻ / phản hồi lời mời lịch trình");
        }
        if (path.startsWith("/habit-logs")) {
            return new ResolvedAction("TASKS", "HABIT_CHECKIN", "Ghi nhận check-in chuỗi thói quen");
        }
        if (path.startsWith("/notifications")) {
            return new ResolvedAction("SYSTEM", "NOTIFICATION_" + mapVerb(m), "Cập nhật trạng thái thông báo");
        }
        if (path.startsWith("/auth/")) {
            return new ResolvedAction("AUTH", "AUTH_UPDATE", "Cập nhật thông tin bảo mật hoặc phiên đăng nhập");
        }
        return new ResolvedAction("SYSTEM", "API_" + mapVerb(m), "Thao tác hệ thống (" + path + ")");
    }

    private String mapVerb(String method) {
        return switch (method) {
            case "POST" -> "CREATE";
            case "DELETE" -> "DELETE";
            default -> "UPDATE";
        };
    }

    private static String truncate(String val, int max) {
        if (val == null) return null;
        return val.length() <= max ? val : val.substring(0, max);
    }
}
