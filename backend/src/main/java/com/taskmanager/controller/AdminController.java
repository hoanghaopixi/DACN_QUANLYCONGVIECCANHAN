package com.taskmanager.controller;

import com.taskmanager.dto.AdminDto;
import com.taskmanager.service.AdminService;
import com.taskmanager.util.UserResolver;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/admin")
@PreAuthorize("hasRole('ADMIN')")
@RequiredArgsConstructor
public class AdminController {

    private final AdminService adminService;
    private final UserResolver userResolver;

    @GetMapping("/overview")
    public ResponseEntity<AdminDto.OverviewResponse> getOverview() {
        return ResponseEntity.ok(adminService.getOverview());
    }

    // ── Account List Management ──
    @GetMapping("/users")
    public ResponseEntity<AdminDto.UserListResponse> listUsers(
            @RequestParam(required = false, defaultValue = "") String search,
            @RequestParam(required = false, defaultValue = "ALL") String status,
            @RequestParam(required = false, defaultValue = "ALL") String role,
            @RequestParam(required = false, defaultValue = "ALL") String provider,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "15") int size) {
        return ResponseEntity.ok(adminService.listUsers(search, status, role, provider, page, size));
    }

    @GetMapping("/users/{id}")
    public ResponseEntity<AdminDto.UserDetailResponse> getUserDetail(@PathVariable Long id) {
        return ResponseEntity.ok(adminService.getUserDetail(id));
    }

    @PostMapping("/users")
    public ResponseEntity<AdminDto.UserSummaryItem> createUser(
            @RequestBody @Valid AdminDto.CreateUserRequest request,
            HttpServletRequest servletRequest) {
        Long adminId = userResolver.resolveUserId(servletRequest);
        return ResponseEntity.ok(adminService.createUser(adminId, request, servletRequest));
    }

    @PatchMapping("/users/{id}/status")
    public ResponseEntity<AdminDto.UserSummaryItem> updateUserStatus(
            @PathVariable Long id,
            @RequestBody @Valid AdminDto.UpdateUserStatusRequest request,
            HttpServletRequest servletRequest) {
        Long adminId = userResolver.resolveUserId(servletRequest);
        return ResponseEntity.ok(adminService.updateUserStatus(adminId, id, Boolean.TRUE.equals(request.getActive()), servletRequest));
    }

    @PatchMapping("/users/{id}/role")
    public ResponseEntity<AdminDto.UserSummaryItem> updateUserRole(
            @PathVariable Long id,
            @RequestBody @Valid AdminDto.UpdateUserRoleRequest request,
            HttpServletRequest servletRequest) {
        Long adminId = userResolver.resolveUserId(servletRequest);
        return ResponseEntity.ok(adminService.updateUserRole(adminId, id, Boolean.TRUE.equals(request.getAdmin()), servletRequest));
    }

    @PostMapping("/users/{id}/revoke-sessions")
    public ResponseEntity<Map<String, Object>> revokeUserSessions(
            @PathVariable Long id,
            HttpServletRequest servletRequest) {
        Long adminId = userResolver.resolveUserId(servletRequest);
        int count = adminService.revokeUserSessions(adminId, id, servletRequest);
        return ResponseEntity.ok(Map.of(
                "success", true,
                "revokedCount", count,
                "message", "Đã thu hồi " + count + " phiên đăng nhập."
        ));
    }

    @DeleteMapping("/users/{id}")
    public ResponseEntity<Map<String, Object>> deleteUser(
            @PathVariable Long id,
            HttpServletRequest servletRequest) {
        Long adminId = userResolver.resolveUserId(servletRequest);
        adminService.deleteUser(adminId, id, servletRequest);
        return ResponseEntity.ok(Map.of("success", true, "message", "Đã xóa tài khoản thành công."));
    }

    // ── Activity Logs Management ──
    @GetMapping("/activity-logs")
    public ResponseEntity<AdminDto.ActivityLogListResponse> getActivityLogs(
            @RequestParam(required = false, defaultValue = "") String module,
            @RequestParam(required = false, defaultValue = "") String status,
            @RequestParam(required = false) Long userId,
            @RequestParam(required = false, defaultValue = "") String search,
            @RequestParam(required = false, defaultValue = "") String fromDate,
            @RequestParam(required = false, defaultValue = "") String toDate,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return ResponseEntity.ok(adminService.getActivityLogs(module, status, userId, search, fromDate, toDate, page, size));
    }

    @DeleteMapping("/activity-logs/{id}")
    public ResponseEntity<Map<String, Object>> deleteActivityLog(
            @PathVariable Long id,
            HttpServletRequest servletRequest) {
        Long adminId = userResolver.resolveUserId(servletRequest);
        adminService.deleteActivityLog(adminId, id, servletRequest);
        return ResponseEntity.ok(Map.of("success", true, "message", "Đã xóa bản ghi nhật ký."));
    }

    @DeleteMapping("/activity-logs/purge")
    public ResponseEntity<Map<String, Object>> purgeActivityLogs(
            @RequestParam(defaultValue = "30") int olderThanDays,
            HttpServletRequest servletRequest) {
        Long adminId = userResolver.resolveUserId(servletRequest);
        int deleted = adminService.purgeOldActivityLogs(adminId, olderThanDays, servletRequest);
        return ResponseEntity.ok(Map.of(
                "success", true,
                "deletedCount", deleted,
                "message", "Đã dọn dẹp " + deleted + " nhật ký cũ hơn " + olderThanDays + " ngày."
        ));
    }

    // ── AI Usage & Model Monitoring ──
    @GetMapping("/ai/stats")
    public ResponseEntity<AdminDto.AiStatsResponse> getAiStats() {
        return ResponseEntity.ok(adminService.getAiStats());
    }

    @GetMapping("/ai/logs")
    public ResponseEntity<AdminDto.AiLogListResponse> getAiLogs(
            @RequestParam(required = false, defaultValue = "") String actionType,
            @RequestParam(required = false, defaultValue = "") String status,
            @RequestParam(required = false) Long userId,
            @RequestParam(required = false, defaultValue = "") String search,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "15") int size) {
        return ResponseEntity.ok(adminService.getAiLogs(actionType, status, userId, search, page, size));
    }

    @PostMapping("/ai/reset-health")
    public ResponseEntity<Map<String, Object>> resetAiModelHealth(HttpServletRequest servletRequest) {
        Long adminId = userResolver.resolveUserId(servletRequest);
        return ResponseEntity.ok(adminService.resetAiModelHealth(adminId, servletRequest));
    }

    // ── System Storage & Data Management ──
    @GetMapping("/storage")
    public ResponseEntity<AdminDto.StorageOverviewResponse> getStorageOverview() {
        return ResponseEntity.ok(adminService.getStorageOverview());
    }

    @PostMapping("/storage/cleanup-orphans")
    public ResponseEntity<Map<String, Object>> cleanupOrphanFiles(HttpServletRequest servletRequest) {
        Long adminId = userResolver.resolveUserId(servletRequest);
        return ResponseEntity.ok(adminService.cleanupOrphanFiles(adminId, servletRequest));
    }

    @PostMapping("/storage/cleanup-records")
    public ResponseEntity<Map<String, Object>> cleanupSoftDeletedRecords(HttpServletRequest servletRequest) {
        Long adminId = userResolver.resolveUserId(servletRequest);
        return ResponseEntity.ok(adminService.cleanupSoftDeletedRecords(adminId, servletRequest));
    }

    @DeleteMapping("/storage/media/{id}")
    public ResponseEntity<Map<String, Object>> deleteMediaRecord(
            @PathVariable Long id,
            HttpServletRequest servletRequest) {
        Long adminId = userResolver.resolveUserId(servletRequest);
        adminService.deleteMediaRecord(adminId, id, servletRequest);
        return ResponseEntity.ok(Map.of("success", true, "message", "Đã xóa tệp phương tiện."));
    }

    // ── System Settings ──
    @GetMapping("/settings")
    public ResponseEntity<AdminDto.SystemSettingsResponse> getSystemSettings() {
        return ResponseEntity.ok(adminService.getSystemSettings());
    }

    @PutMapping("/settings")
    public ResponseEntity<AdminDto.SystemSettingsResponse> updateSystemSettings(
            @RequestBody @Valid AdminDto.SystemSettingsUpdateRequest request,
            HttpServletRequest servletRequest) {
        Long adminId = userResolver.resolveUserId(servletRequest);
        return ResponseEntity.ok(adminService.updateSystemSettings(adminId, request, servletRequest));
    }

    // ── Broadcast Notifications ──
    @PostMapping("/notifications/broadcast")
    public ResponseEntity<AdminDto.BroadcastNotificationResponse> broadcastNotification(
            @RequestBody @Valid AdminDto.BroadcastNotificationRequest request,
            HttpServletRequest servletRequest) {
        Long adminId = userResolver.resolveUserId(servletRequest);
        return ResponseEntity.ok(adminService.broadcastNotification(adminId, request, servletRequest));
    }

    @GetMapping("/notifications/broadcasts")
    public ResponseEntity<java.util.List<AdminDto.BroadcastHistoryItem>> getBroadcastHistory() {
        return ResponseEntity.ok(adminService.getBroadcastHistory());
    }
}
