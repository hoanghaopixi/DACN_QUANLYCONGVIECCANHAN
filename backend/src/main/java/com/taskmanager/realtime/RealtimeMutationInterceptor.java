package com.taskmanager.realtime;

import com.taskmanager.entity.ThanhVienNhom;
import com.taskmanager.repository.TeamMemberRepository;
import com.taskmanager.service.ActivityLogService;
import com.taskmanager.service.NotificationDecisionService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Tự động phát sự kiện SSE cho mọi thao tác thay đổi dữ liệu (POST/PUT/PATCH/DELETE thành công 2xx).
 * Đảm bảo 100% chức năng (Task, Subtask, TimeBlock, Note, Category, Workspace, Habit, Preference,
 * TimeSlot, Notification, Team, Share, AI Apply) đều đồng bộ tức thì giữa Web & Android.
 */
@Component
@RequiredArgsConstructor
public class RealtimeMutationInterceptor implements HandlerInterceptor {

    private static final Set<String> MUTATING_METHODS = Set.of("POST", "PUT", "PATCH", "DELETE");
    private static final Pattern TEAM_WS_ID_PATTERN = Pattern.compile("^/team-workspaces/(\\d+)(?:/.*)?$");

    private final RealtimeEventService realtimeEventService;
    private final TeamMemberRepository teamMemberRepository;
    private final ConcurrentHashMap<Long, AtomicBoolean> evaluatingUsers = new ConcurrentHashMap<>();

    @Autowired(required = false)
    private NotificationDecisionService notificationDecisionService;

    @Autowired(required = false)
    private ActivityLogService activityLogService;

    @Override
    public void afterCompletion(
            HttpServletRequest request,
            HttpServletResponse response,
            Object handler,
            Exception ex) {
        if (ex != null) {
            return;
        }
        String method = request.getMethod();
        if (method == null || !MUTATING_METHODS.contains(method.toUpperCase())) {
            return;
        }
        int status = response.getStatus();
        if (status < 200 || status >= 300) {
            return;
        }

        Long userId = resolveAuthenticatedUserId();
        if (userId == null) {
            return;
        }

        String path = extractNormalizedPath(request);
        String action = mapHttpMethodToAction(method);

        if (activityLogService != null) {
            activityLogService.logHttpMutation(
                    userId,
                    method,
                    path,
                    status,
                    ActivityLogService.extractIp(request),
                    ActivityLogService.extractDeviceSummary(request)
            );
        }

        if (path.startsWith("/team-workspaces")) {
            Long teamWorkspaceId = extractTeamWorkspaceId(path);
            Set<Long> recipients = new LinkedHashSet<>();
            recipients.add(userId);
            if (teamWorkspaceId != null) {
                try {
                    List<ThanhVienNhom> members = teamMemberRepository.findByWorkspaceIdOrderByIdAsc(teamWorkspaceId);
                    for (ThanhVienNhom m : members) {
                        if (m.getUserId() != null) {
                            recipients.add(m.getUserId());
                        }
                    }
                } catch (Exception ignored) {
                }
            }
            realtimeEventService.publishToUsers(recipients, "TEAM", action, null, teamWorkspaceId);
            triggerAsyncNotificationCheck(userId);
            return;
        }

        String domain = resolveDomain(path);
        if (domain != null) {
            realtimeEventService.publishToUser(userId, domain, action, null, null);
            if ("TASKS".equals(domain)) {
                triggerAsyncNotificationCheck(userId);
            }
        }
    }

    private void triggerAsyncNotificationCheck(Long userId) {
        if (notificationDecisionService == null || userId == null) return;
        AtomicBoolean running = evaluatingUsers.computeIfAbsent(userId, ignored -> new AtomicBoolean(false));
        if (!running.compareAndSet(false, true)) {
            return;
        }
        CompletableFuture.runAsync(() -> {
            try {
                notificationDecisionService.evaluateAndGenerateNotifications(userId, true);
            } catch (Exception ignored) {
            } finally {
                running.set(false);
            }
        });
    }

    private Long resolveAuthenticatedUserId() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !auth.isAuthenticated()) {
            return null;
        }
        Object principal = auth.getPrincipal();
        if (principal instanceof Long id) {
            return id;
        }
        if (principal instanceof Number n) {
            return n.longValue();
        }
        return null;
    }

    private String extractNormalizedPath(HttpServletRequest request) {
        String uri = request.getRequestURI();
        String ctx = request.getContextPath();
        if (ctx != null && !ctx.isEmpty() && uri.startsWith(ctx)) {
            uri = uri.substring(ctx.length());
        }
        return uri != null ? uri : "";
    }

    private Long extractTeamWorkspaceId(String path) {
        Matcher m = TEAM_WS_ID_PATTERN.matcher(path);
        if (m.matches()) {
            try {
                return Long.parseLong(m.group(1));
            } catch (NumberFormatException ignored) {
            }
        }
        return null;
    }

    private String resolveDomain(String path) {
        if (path.startsWith("/tasks") || path.startsWith("/subtasks") || path.startsWith("/timeblocks")) {
            return "TASKS";
        }
        if (path.startsWith("/notes")) {
            return "NOTES";
        }
        if (path.startsWith("/workspaces")) {
            return "WORKSPACES";
        }
        if (path.startsWith("/categories")) {
            return "CATEGORIES";
        }
        if (path.startsWith("/habit-logs")) {
            return "HABITS";
        }
        if (path.startsWith("/notifications")) {
            return "NOTIFICATIONS";
        }
        if (path.startsWith("/user-preferences")) {
            return "PREFERENCES";
        }
        if (path.startsWith("/schedule/time-slots")) {
            return "TIME_SLOTS";
        }
        if (path.startsWith("/schedule-shares")) {
            return "SHARES";
        }
        if (path.startsWith("/ai/auto-schedule")
                || path.startsWith("/ai/import-schedule/apply")
                || path.startsWith("/ai/tasks/")) {
            return "TASKS";
        }
        if (path.startsWith("/auth/profile")
                || path.startsWith("/auth/set-password")
                || path.startsWith("/auth/change-password")) {
            return "PROFILE";
        }
        return null;
    }

    private String mapHttpMethodToAction(String method) {
        return switch (method.toUpperCase()) {
            case "POST" -> "CREATED";
            case "DELETE" -> "DELETED";
            default -> "UPDATED";
        };
    }
}
