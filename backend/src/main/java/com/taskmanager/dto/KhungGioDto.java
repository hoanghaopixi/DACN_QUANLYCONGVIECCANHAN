package com.taskmanager.dto;

import java.util.List;

public final class KhungGioDto {
    private KhungGioDto() {}

    public record TimeSlotItem(
            Long id,
            String slotName,
            Integer orderIndex,
            String startTime, // "HH:mm"
            String endTime,   // "HH:mm"
            String note,      // vd: "Đi học - tiết 2"
            String slotType,  // "HOC_TAP", "CONG_VIEC", "SINH_HOAT"
            Boolean isActive
    ) {}

    public record BulkUpdateRequest(List<TimeSlotItem> slots) {}
}
