package com.taskmanager.dto;

import jakarta.validation.constraints.*;
import lombok.*;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;

public class AdminDto {

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class OverviewResponse {
        private long totalUsers;
        private long activeUsers;
        private long lockedUsers;
        private long verifiedUsers;
        private long adminCount;
        private long newUsersToday;
        private long newUsersLast7Days;
        private long localUsers;
        private long googleUsers;

        private long activeSessions;
        private long onlineLast15Minutes;
        private long desktopSessions;
        private long mobileSessions;
        private long tabletSessions;

        private long totalTasks;
        private long tasksCreatedLast7Days;
        private long totalTimeBlocks;
        private long totalWorkspaces;
        private long personalWorkspaces;
        private long teamWorkspaces;
        private long totalNotes;
        private long totalNotifications;
        private long unreadNotifications;

        private long totalAiRequests;
        private long aiRequestsLast24h;
        private double aiSuccessRate;
        private long totalAiTokens;

        private long totalActivityLogs;
        private long activityLogsLast24h;
        private long failedActivitiesLast24h;

        private SystemHealthInfo systemHealth;
        private List<DailyTrendPoint> dailyTrends;
        private List<ActivityLogItem> recentActivities;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class SystemHealthInfo {
        private long jvmUsedMemoryMb;
        private long jvmMaxMemoryMb;
        private double jvmMemoryPercent;
        private long systemTotalMemoryMb;
        private long systemFreeMemoryMb;
        private double systemCpuLoadPercent;
        private int availableProcessors;
        private long uptimeSeconds;
        private String javaVersion;
        private String javaVmName;
        private String osName;
        private String hostName;
        private String activeProfile;
        private String serverTimezone;
        private String databaseHost;
        private String databaseVersion;
        private long databaseSizeBytes;
        private String databaseSizeFormatted;
        private long activeDbConnections;
        private long uploadDiskBytes;
        private String uploadDiskFormatted;
        private long diskUsableBytes;
        private long diskTotalBytes;
        private String diskUsableFormatted;
        private String diskTotalFormatted;
        private boolean maintenanceMode;
        private boolean aiEnabled;
        private OffsetDateTime serverTime;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class DailyTrendPoint {
        private String date;
        private String label;
        private long newUsers;
        private long newTasks;
        private long aiRequests;
        private long activities;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class UserSummaryItem {
        private Long id;
        private String email;
        private String fullName;
        private String phone;
        private String avatarUrl;
        private String authProvider;
        private boolean active;
        private boolean emailVerified;
        private boolean admin;
        private List<String> roles;
        private long taskCount;
        private long workspaceCount;
        private long activeSessionCount;
        private long aiRequestCount;
        private OffsetDateTime lastActiveAt;
        private OffsetDateTime createdAt;
        private OffsetDateTime updatedAt;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class UserListResponse {
        private List<UserSummaryItem> items;
        private long totalElements;
        private int totalPages;
        private int page;
        private int size;
        private long totalAll;
        private long activeCount;
        private long lockedCount;
        private long adminCount;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class UserDetailResponse {
        private UserSummaryItem summary;
        private long noteCount;
        private long mediaCount;
        private long mediaBytes;
        private String mediaSizeFormatted;
        private List<AuthDto.UserSessionResponse> activeSessions;
        private List<ActivityLogItem> recentActivities;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class CreateUserRequest {
        @NotBlank(message = "Vui lòng nhập họ và tên")
        @Size(min = 2, max = 100, message = "Họ và tên phải có từ 2 đến 100 ký tự")
        private String fullName;

        @NotBlank(message = "Vui lòng nhập email")
        @Pattern(regexp = "^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}$", message = "Định dạng email không hợp lệ")
        private String email;

        @NotBlank(message = "Vui lòng nhập mật khẩu")
        @Size(min = 8, max = 50, message = "Mật khẩu phải có từ 8 đến 50 ký tự")
        private String password;

        private boolean admin;
        private Boolean active;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class UpdateUserStatusRequest {
        @NotNull(message = "Thiếu trạng thái kích hoạt")
        private Boolean active;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class UpdateUserRoleRequest {
        @NotNull(message = "Thiếu cấu hình quyền quản trị")
        private Boolean admin;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ActivityLogItem {
        private Long id;
        private Long userId;
        private String userEmail;
        private String actorRole;
        private String actionType;
        private String module;
        private String httpMethod;
        private String endpoint;
        private String description;
        private String status;
        private String ipAddress;
        private String deviceInfo;
        private String detailsJson;
        private OffsetDateTime createdAt;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ActivityLogListResponse {
        private List<ActivityLogItem> items;
        private long totalElements;
        private int totalPages;
        private int page;
        private int size;
        private long last24hCount;
        private long failedLast24hCount;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class AiStatsResponse {
        private long totalRequests;
        private long successCount;
        private long failedCount;
        private long partialCount;
        private double successRate;
        private long requestsLast24h;
        private long requestsLast7Days;
        private long totalTokens;
        private long avgTokensPerRequest;
        private long avgExecutionMs;
        private boolean aiEnabled;
        private int aiDailyLimitPerUser;
        private boolean groqFallbackEnabled;
        private List<AiActionBreakdown> byActionType;
        private List<AiTopUserItem> topUsers;
        private List<AiDailyPoint> dailyUsage;
        private Map<String, Object> modelRotationStatus;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class AiActionBreakdown {
        private String actionType;
        private long count;
        private long successCount;
        private long failedCount;
        private long totalTokens;
        private long avgExecutionMs;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class AiTopUserItem {
        private Long userId;
        private String email;
        private String fullName;
        private long requestCount;
        private long totalTokens;
        private OffsetDateTime lastUsedAt;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class AiDailyPoint {
        private String date;
        private String label;
        private long requests;
        private long tokens;
        private long failed;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class AiLogItem {
        private Long id;
        private Long userId;
        private String userEmail;
        private String userFullName;
        private String actionType;
        private String promptInput;
        private String aiResponse;
        private String status;
        private Integer tokenCount;
        private Long executionTimeMs;
        private OffsetDateTime createdAt;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class AiLogListResponse {
        private List<AiLogItem> items;
        private long totalElements;
        private int totalPages;
        private int page;
        private int size;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class StorageOverviewResponse {
        private String databaseName;
        private String databaseVersion;
        private long databaseSizeBytes;
        private String databaseSizeFormatted;
        private long totalTables;
        private long totalRows;
        private List<TableStorageItem> tables;

        private long uploadTotalBytes;
        private String uploadTotalFormatted;
        private int uploadFileCount;
        private long avatarBytes;
        private int avatarFileCount;
        private long backgroundBytes;
        private int backgroundFileCount;
        private int orphanFileCount;
        private long orphanBytes;
        private String orphanSizeFormatted;
        private List<String> orphanFileNames;

        private long softDeletedNotesCount;
        private long softDeletedNotificationsCount;
        private long revokedSessionsCount;

        private List<UserStorageItem> topMediaUsers;
        private List<MediaRecordItem> recentMediaFiles;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class TableStorageItem {
        private String tableName;
        private String displayName;
        private long rowCount;
        private long totalBytes;
        private long dataBytes;
        private long indexBytes;
        private String totalSizeFormatted;
        private double sharePercent;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class UserStorageItem {
        private Long userId;
        private String email;
        private String fullName;
        private long fileCount;
        private long totalBytes;
        private String totalSizeFormatted;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class MediaRecordItem {
        private Long id;
        private Long userId;
        private String userEmail;
        private String mediaType;
        private String url;
        private String fileName;
        private long fileSize;
        private String fileSizeFormatted;
        private boolean fileExistsOnDisk;
        private OffsetDateTime createdAt;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class SystemSettingsResponse {
        private String systemName;
        private boolean maintenanceMode;
        private String maintenanceMessage;
        private String globalAnnouncement;
        private boolean allowRegistration;
        private boolean allowGoogleLogin;
        private boolean requireEmailVerification;
        private int maxUploadSizeMb;
        private int activityLogRetentionDays;
        private boolean aiEnabled;
        private int aiDailyLimitPerUser;
        private boolean groqFallbackEnabled;
        private int aiMaxRpmPerModel;
        private boolean systemEmailEnabled;
        private boolean autoNotificationEnabled;
        private int maxActiveSessionsPerUser;
        private OffsetDateTime updatedAt;
        private Map<String, Object> environmentStatus;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class SystemSettingsUpdateRequest {
        @NotBlank(message = "Tên hệ thống không được để trống")
        @Size(max = 100, message = "Tên hệ thống tối đa 100 ký tự")
        private String systemName;

        private Boolean maintenanceMode;

        @Size(max = 500, message = "Thông báo bảo trì tối đa 500 ký tự")
        private String maintenanceMessage;

        @Size(max = 500, message = "Thông báo toàn hệ thống tối đa 500 ký tự")
        private String globalAnnouncement;

        private Boolean allowRegistration;
        private Boolean allowGoogleLogin;
        private Boolean requireEmailVerification;

        @Min(value = 1, message = "Dung lượng tải lên tối thiểu 1MB")
        @Max(value = 200, message = "Dung lượng tải lên tối đa 200MB")
        private Integer maxUploadSizeMb;

        @Min(value = 7, message = "Thời gian lưu nhật ký tối thiểu 7 ngày")
        @Max(value = 3650, message = "Thời gian lưu nhật ký tối đa 3650 ngày")
        private Integer activityLogRetentionDays;

        private Boolean aiEnabled;

        @Min(value = 0, message = "Giới hạn AI mỗi ngày phải >= 0")
        @Max(value = 10000, message = "Giới hạn AI mỗi ngày tối đa 10000")
        private Integer aiDailyLimitPerUser;

        private Boolean groqFallbackEnabled;

        @Min(value = 1, message = "RPM mỗi model tối thiểu 1")
        @Max(value = 500, message = "RPM mỗi model tối đa 500")
        private Integer aiMaxRpmPerModel;

        private Boolean systemEmailEnabled;
        private Boolean autoNotificationEnabled;

        @Min(value = 1, message = "Số phiên tối đa mỗi người dùng phải >= 1")
        @Max(value = 100, message = "Số phiên tối đa mỗi người dùng <= 100")
        private Integer maxActiveSessionsPerUser;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class BroadcastNotificationRequest {
        @NotBlank(message = "Vui lòng nhập tiêu đề thông báo")
        @Size(min = 2, max = 200, message = "Tiêu đề thông báo phải từ 2 đến 200 ký tự")
        private String title;

        @NotBlank(message = "Vui lòng nhập nội dung thông báo")
        @Size(min = 2, max = 2000, message = "Nội dung thông báo phải từ 2 đến 2000 ký tự")
        private String message;

        @NotBlank(message = "Vui lòng chọn loại thông báo")
        private String type; // system, alert, ai, reminder, success

        @NotBlank(message = "Vui lòng chọn đối tượng nhận")
        private String targetScope; // ALL_ACTIVE, ALL_USERS, ADMINS_ONLY, SPECIFIC_USER

        private Long targetUserId;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class BroadcastNotificationResponse {
        private boolean success;
        private int recipientCount;
        private String title;
        private String type;
        private String targetScope;
        private OffsetDateTime sentAt;
        private String messageText;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class BroadcastHistoryItem {
        private Long id;
        private String senderEmail;
        private String title;
        private String content;
        private String type;
        private String targetScope;
        private int recipientCount;
        private OffsetDateTime sentAt;
    }
}
