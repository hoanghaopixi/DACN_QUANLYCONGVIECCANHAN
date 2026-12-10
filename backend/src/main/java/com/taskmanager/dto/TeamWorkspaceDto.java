package com.taskmanager.dto;

import java.time.OffsetDateTime;
import java.util.List;

public class TeamWorkspaceDto {

    public record MemberInfo(
            Long userId,
            String fullName,
            String email,
            String avatarUrl,
            String role,
            OffsetDateTime joinedAt
    ) {}

    public record WorkspaceSummary(
            Long id,
            Long ownerId,
            String name,
            String projectKey,
            String description,
            String myRole,
            long memberCount,
            long totalIssues,
            long doneIssues,
            List<MemberInfo> members,
            String inviteCode,
            String inviteDefaultRole,
            Boolean aiAllowed,
            OffsetDateTime createdAt
    ) {}

    public record InviteLinkConfigRequest(
            Boolean enabled,
            String defaultRole,
            Boolean regenerate
    ) {}

    public record JoinPreviewResponse(
            Long workspaceId,
            String name,
            String projectKey,
            String description,
            long memberCount,
            String inviteDefaultRole,
            boolean alreadyMember,
            String ownerName
    ) {}

    public record TransferOwnershipRequest(
            Long newOwnerUserId
    ) {}

    public record CreateWorkspaceRequest(
            String name,
            String projectKey,
            String description
    ) {}

    public record UpdateWorkspaceRequest(
            String name,
            String projectKey,
            String description
    ) {}

    public record InviteMemberRequest(
            String email,
            String role
    ) {}

    public record UpdateMemberRoleRequest(
            String role
    ) {}

    public record IssueItem(
            Long id,
            Long workspaceId,
            String issueKey,
            String issueType,
            String title,
            String description,
            String boardStatus,
            String priority,
            Integer storyPoints,
            Long assigneeId,
            String assigneeName,
            String assigneeEmail,
            String assigneeAvatarUrl,
            Long reporterId,
            String reporterName,
            OffsetDateTime startTime,
            OffsetDateTime endTime,
            OffsetDateTime dueDate,
            long subtasksCount,
            long completedSubtasksCount,
            long commentCount,
            OffsetDateTime createdAt,
            OffsetDateTime updatedAt
    ) {}

    public record UpsertIssueRequest(
            String title,
            String description,
            String issueType,
            String boardStatus,
            String priority,
            Integer storyPoints,
            Boolean clearStoryPoints,
            Long assigneeId,
            Boolean clearAssignee,
            OffsetDateTime startTime,
            OffsetDateTime endTime,
            Boolean clearSchedule,
            OffsetDateTime dueDate,
            Boolean clearDueDate
    ) {}

    public record CommentItem(
            Long id,
            Long taskId,
            Long userId,
            String authorName,
            String authorEmail,
            String authorAvatarUrl,
            String content,
            OffsetDateTime createdAt
    ) {}

    public record CreateCommentRequest(
            String content
    ) {}
}
