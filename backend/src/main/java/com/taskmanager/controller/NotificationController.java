package com.taskmanager.controller;

import com.taskmanager.entity.ThongBao;
import com.taskmanager.service.NotificationDecisionService;
import com.taskmanager.service.ThongBaoService;
import com.taskmanager.util.UserResolver;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

/**
 * REST Controller quản lý Thông báo người dùng (/api/notifications).
 */
@RestController
@RequestMapping("/notifications")
@RequiredArgsConstructor
public class NotificationController {

    private final ThongBaoService thongBaoService;
    private final NotificationDecisionService notificationDecisionService;
    private final UserResolver userResolver;

    /** Lấy danh sách toàn bộ thông báo còn hiệu lực (chưa bị xóa) của người dùng hiện tại. */
    @GetMapping
    public ResponseEntity<List<ThongBao>> getNotifications(HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(thongBaoService.getActiveNotifications(userId));
    }

    /** Kích hoạt chạy thuật toán quyết định thông báo chủ động. */
    @PostMapping("/evaluate")
    public ResponseEntity<List<ThongBao>> evaluateNotifications(HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(notificationDecisionService.evaluateAndGenerateNotifications(userId));
    }

    /** Lấy số lượng thông báo chưa đọc từ CSDL (idempotent cho chu kỳ đồng bộ giao diện). */
    @GetMapping("/unread-count")
    public ResponseEntity<Map<String, Object>> getUnreadCount(HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(Map.of("unreadCount", thongBaoService.countUnreadNotifications(userId)));
    }

    /** Đánh dấu một thông báo cụ thể đã đọc. */
    @PutMapping("/{id}/read")
    public ResponseEntity<?> markAsRead(@PathVariable Long id, HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return thongBaoService.markAsRead(userId, id)
                .<ResponseEntity<?>>map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.notFound().build());
    }

    /** Đánh dấu toàn bộ thông báo chưa đọc của người dùng là đã đọc. */
    @PutMapping("/read-all")
    public ResponseEntity<?> markAllAsRead(HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        thongBaoService.markAllAsRead(userId);
        return ResponseEntity.ok(Map.of("success", true, "message", "Đã đánh dấu tất cả thông báo là đã đọc"));
    }

    /** Xóa mềm một thông báo để giữ lịch sử khử trùng lặp cho engine thông báo. */
    @DeleteMapping("/{id}")
    public ResponseEntity<?> deleteNotification(@PathVariable Long id, HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        if (!thongBaoService.softDeleteNotification(userId, id)) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok(Map.of("success", true, "message", "Đã xóa thông báo thành công"));
    }

    /** Xóa mềm toàn bộ thông báo của người dùng. */
    @DeleteMapping("/clear-all")
    public ResponseEntity<?> clearAllNotifications(HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        thongBaoService.softDeleteAllNotifications(userId);
        return ResponseEntity.ok(Map.of("success", true, "message", "Đã xóa toàn bộ thông báo thành công"));
    }

    /** Tạo thông báo mới vào CSDL. */
    @PostMapping
    public ResponseEntity<ThongBao> createNotification(
            @RequestBody Map<String, Object> body,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(thongBaoService.createNotification(userId, body));
    }
}
