package com.taskmanager.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.OffsetDateTime;
import java.util.List;

public class ScheduleShareDto {

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ParticipantItem {
        private Long shareId;
        private Long userId;
        private String fullName;
        private String email;
        private String avatarUrl;
        private String permission; // VIEWER | EDITOR
        private String status;     // PENDING | ACCEPTED | DECLINED
        private String message;
        @JsonProperty("isOwner")
        private boolean isOwner;
        private OffsetDateTime createdAt;
        private OffsetDateTime updatedAt;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class TaskShareDetailsResponse {
        private Long taskId;
        private String taskTitle;
        private Long ownerId;
        private String ownerName;
        private String ownerEmail;
        private String ownerAvatarUrl;
        private String shareCode;
        private String shareLinkPermission;
        private boolean canManage;
        private String myPermission; // OWNER | EDITOR | VIEWER | NONE
        private List<ParticipantItem> participants;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class InviteByEmailRequest {
        @NotBlank(message = "Email người nhận không được để trống")
        @Email(message = "Email không đúng định dạng")
        private String email;

        private String permission; // VIEWER | EDITOR

        @Size(max = 255, message = "Lời nhắn tối đa 255 ký tự")
        private String message;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class UpdatePermissionRequest {
        @NotBlank(message = "Quyền truy cập không được để trống")
        private String permission; // VIEWER | EDITOR
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ShareLinkConfigRequest {
        private Boolean enabled;
        private String permission; // VIEWER | EDITOR
        private Boolean regenerate;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ShareLinkPreviewResponse {
        private String shareCode;
        private Long taskId;
        private String taskTitle;
        private String description;
        private OffsetDateTime startTime;
        private OffsetDateTime endTime;
        private OffsetDateTime deadline;
        private String priority;
        private String status;
        private String locationName;
        private String ownerName;
        private String ownerEmail;
        private String ownerAvatarUrl;
        private String shareLinkPermission;
        private int participantCount;
        private boolean alreadyJoined;
        @JsonProperty("isOwner")
        private boolean isOwner;
        private String myStatus;
        private String myPermission;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ScheduleInvitationItem {
        private Long shareId;
        private Long taskId;
        private String taskTitle;
        private String description;
        private OffsetDateTime startTime;
        private OffsetDateTime endTime;
        private OffsetDateTime deadline;
        private String priority;
        private String status; // PENDING | ACCEPTED | DECLINED
        private String permission; // VIEWER | EDITOR
        private String message;
        private String locationName;
        private Long inviterId;
        private String inviterName;
        private String inviterEmail;
        private String inviterAvatarUrl;
        private OffsetDateTime createdAt;
        private OffsetDateTime updatedAt;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class PendingInvitationCountResponse {
        private long pendingCount;
    }
}
