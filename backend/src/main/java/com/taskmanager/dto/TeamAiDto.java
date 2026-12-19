package com.taskmanager.dto;

import java.util.List;

/**
 * DTO riêng biệt cho Trợ lý AI Đội nhóm (Team AI Engine).
 * Hoàn toàn độc lập với lịch trình & ghi chú cá nhân.
 */
public final class TeamAiDto {
    private TeamAiDto() {}

    public record AssistRequest(
            String prompt,
            Boolean autoAssign,
            String language
    ) {
        public AssistRequest(String prompt, Boolean autoAssign) {
            this(prompt, autoAssign, null);
        }
    }

    public record ProposedIssue(
            String title,
            String description,
            String issueType,
            String priority,
            Integer storyPoints,
            Long suggestedAssigneeId,
            String suggestedAssigneeName,
            String assigneeReason,
            String dueDate,
            List<String> subtasks
    ) {}

    public record MemberWorkload(
            Long userId,
            String fullName,
            String role,
            int activeTasks,
            int doneTasks,
            int activeStoryPoints,
            String loadStatus
    ) {}

    public record AssistResponse(
            String intent,
            String aiMessage,
            List<ProposedIssue> proposedIssues,
            List<MemberWorkload> workloads,
            List<String> riskAlerts,
            String modelUsed
    ) {}
}
