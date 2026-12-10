package com.taskmanager.dto;

import java.util.List;

public final class ScheduleImportDto {
    private ScheduleImportDto() {}

    public record Conflict(Long id, String title, String startTime, String endTime) {}
    public record Entry(String key, String title, String startTime, String endTime,
                        String note, double confidence, List<Conflict> conflicts, String categoryType) {
        public Entry(String key, String title, String startTime, String endTime,
                     String note, double confidence, List<Conflict> conflicts) {
            this(key, title, startTime, endTime, note, confidence, conflicts, null);
        }
    }
    public record Preview(List<Entry> entries, String sourceName, String message, String modelUsed) {}
    public record Decision(String key, String action, String title, String startTime,
                           String endTime, String note, String categoryType) {
        public Decision(String key, String action, String title, String startTime,
                        String endTime, String note) {
            this(key, action, title, startTime, endTime, note, null);
        }
    }
    public record ApplyRequest(Long workspaceId, List<Decision> decisions) {}
    public record ApplyResult(int imported, int skipped, int movedExisting) {}
}
