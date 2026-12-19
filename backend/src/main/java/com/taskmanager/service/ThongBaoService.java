package com.taskmanager.service;

import com.taskmanager.entity.ThongBao;
import com.taskmanager.exception.ResourceNotFoundException;
import com.taskmanager.repository.NotificationRepository;
import com.taskmanager.repository.TaskRepository;
import com.taskmanager.security.SqlInjectionSecurityGuard;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

/**
 * Dịch vụ nghiệp vụ quản lý Thông báo người dùng (ThongBao).
 * Tách riêng tầng nghiệp vụ & chuẩn hóa dữ liệu đầu vào khỏi NotificationController.
 */
@Service
@RequiredArgsConstructor
public class ThongBaoService {

    private static final Set<String> ALLOWED_NOTIFICATION_TYPES =
            Set.of("reminder", "alert", "ai", "success", "system");

    private final NotificationRepository notificationRepository;
    private final TaskRepository taskRepository;

    @Transactional(readOnly = true)
    public List<ThongBao> getActiveNotifications(Long userId) {
        return notificationRepository.findActiveByUserId(userId);
    }

    @Transactional(readOnly = true)
    public long countUnreadNotifications(Long userId) {
        return notificationRepository.countUnreadActiveByUserId(userId);
    }

    @Transactional
    public Optional<ThongBao> markAsRead(Long userId, Long notificationId) {
        return notificationRepository.findByIdAndUserId(notificationId, userId)
                .map(n -> {
                    n.setIsRead(true);
                    n.setUpdatedAt(OffsetDateTime.now());
                    return notificationRepository.save(n);
                });
    }

    @Transactional
    public void markAllAsRead(Long userId) {
        notificationRepository.markAllAsReadByUserId(userId);
    }

    @Transactional
    public boolean softDeleteNotification(Long userId, Long notificationId) {
        return notificationRepository.findByIdAndUserId(notificationId, userId)
                .map(n -> {
                    n.setIsDeleted(true);
                    n.setIsRead(true);
                    n.setUpdatedAt(OffsetDateTime.now());
                    notificationRepository.save(n);
                    return true;
                })
                .orElse(false);
    }

    @Transactional
    public void softDeleteAllNotifications(Long userId) {
        notificationRepository.clearAllByUserId(userId);
    }

    @Transactional
    public ThongBao createNotification(Long userId, Map<String, Object> body) {
        if (body == null) {
            throw new IllegalArgumentException("Dữ liệu tạo thông báo không hợp lệ.");
        }
        String rawTitle = body.get("title") != null ? String.valueOf(body.get("title")) : "Thông báo mới";
        String title = SqlInjectionSecurityGuard.stripControlCharacters(rawTitle).trim();
        if (title.isEmpty()) {
            title = "Thông báo mới";
        }
        if (title.length() > 250) {
            title = title.substring(0, 250);
        }

        String rawMessage = body.get("message") != null ? String.valueOf(body.get("message")) : "";
        String message = SqlInjectionSecurityGuard.stripControlCharacters(rawMessage).trim();
        if (message.length() > 2000) {
            message = message.substring(0, 2000);
        }

        String rawType = body.get("type") != null ? String.valueOf(body.get("type")).trim().toLowerCase(Locale.ROOT) : "reminder";
        String type = ALLOWED_NOTIFICATION_TYPES.contains(rawType) ? rawType : "reminder";

        Long taskId = parseOptionalTaskId(body.get("taskId"));
        if (taskId != null && taskRepository.findByIdAndUserId(taskId, userId).isEmpty()) {
            throw new ResourceNotFoundException("Không tìm thấy công việc #" + taskId);
        }

        OffsetDateTime now = OffsetDateTime.now();
        ThongBao notification = ThongBao.builder()
                .userId(userId)
                .taskId(taskId)
                .title(title)
                .message(message)
                .type(type)
                .isRead(false)
                .isDeleted(false)
                .createdAt(now)
                .updatedAt(now)
                .build();

        return notificationRepository.save(notification);
    }

    private Long parseOptionalTaskId(Object rawTaskId) {
        if (rawTaskId == null) {
            return null;
        }
        String str = String.valueOf(rawTaskId).trim();
        if (str.isEmpty()) {
            return null;
        }
        try {
            return Long.valueOf(str);
        } catch (NumberFormatException ex) {
            throw new IllegalArgumentException("Mã công việc đính kèm thông báo không hợp lệ.");
        }
    }
}
