package com.taskmanager.dto;

import java.util.List;

public final class AiNoteSummaryDto {
    private AiNoteSummaryDto() {}

    public record Request(Long noteId, Long workspaceId, String prompt) {}

    public record ActionItem(
            String title,
            String priority,
            String categoryType,
            Integer estimatedDurationMinutes
    ) {}

    public record Response(
            String summary,
            List<String> keyPoints,
            List<ActionItem> actionItems,
            int noteCount,
            int skippedLockedCount,
            String modelUsed
    ) {}
}
