package com.taskmanager.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import java.time.OffsetDateTime;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TaskDto {
    private Long id;
    private Long userId;
    private Long workspaceId;
    private Long categoryId;
    private String categoryType;
    private String title;
    private String description;
    private String note;
    private String priority;
    private String status;
    private String eisenhowerQuadrant; // DO_FIRST, SCHEDULE, DELEGATE, DONT_DO
    private OffsetDateTime startTime;
    private OffsetDateTime endTime;
    private Integer estimatedDurationMinutes;
    private Integer actualDurationMinutes;
    private Boolean isRecurring;
    private String recurrenceRule; // DAILY, WEEKDAYS, WEEKLY, MONTHLY
    private Integer streakCount;
    private String colorCode;
    private Boolean isAutoScheduled;
    private String subtext;
    private Integer subtasksCount;
    private Integer completedSubtasksCount;
    private Boolean isLocked;
    private String locationName;
    private Double latitude;
    private Double longitude;
    private String mapUrl;
    private Boolean enableNearbySuggestion;
    private Boolean isShared;
    private String sharePermission; // OWNER, EDITOR, VIEWER
    private String sharedByName;
    private String sharedByEmail;
    private String shareCode;
    private Integer participantCount;
}
