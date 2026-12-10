package com.taskmanager.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.OffsetDateTime;

public class NoteDto {

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class NoteResponse {
        private Long id;
        private Long workspaceId;
        private String title;
        private String contentHtml;
        private String plainText;
        private String fontFamily;
        private Integer fontSize;
        private String colorTag;
        private Boolean isPinned;
        private Boolean isLocked;
        private Integer sortOrder;
        private OffsetDateTime createdAt;
        private OffsetDateTime updatedAt;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class NoteRequest {
        private Long workspaceId;
        private Boolean clearWorkspace;
        private String title;
        private String contentHtml;
        private String fontFamily;
        private Integer fontSize;
        private String colorTag;
        private Boolean clearColorTag;
        private Boolean isPinned;
        private Boolean isLocked;
        private Integer sortOrder;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ToggleFlagRequest {
        private Boolean value;
        private Boolean isPinned;
        private Boolean isLocked;
    }
}
