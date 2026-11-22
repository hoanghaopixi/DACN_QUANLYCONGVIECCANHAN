package com.taskmanager.controller;

import com.taskmanager.dto.KhungGioDto;
import com.taskmanager.service.KhungGioService;
import com.taskmanager.util.UserResolver;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/schedule")
@RequiredArgsConstructor
public class KhungGioController {

    private final KhungGioService khungGioService;
    private final UserResolver userResolver;

    @GetMapping({"/time-slots", "/khung-gio", "/period-configs"})
    public ResponseEntity<List<KhungGioDto.TimeSlotItem>> getTimeSlots(HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        List<KhungGioDto.TimeSlotItem> slots = khungGioService.getSlots(userId);
        return ResponseEntity.ok(slots);
    }

    @PutMapping({"/time-slots", "/khung-gio", "/period-configs"})
    public ResponseEntity<List<KhungGioDto.TimeSlotItem>> updateTimeSlots(
            HttpServletRequest request,
            @RequestBody KhungGioDto.BulkUpdateRequest body) {
        Long userId = userResolver.resolveUserId(request);
        List<KhungGioDto.TimeSlotItem> updated = khungGioService.bulkUpdate(
                userId, body != null ? body.slots() : List.of());
        return ResponseEntity.ok(updated);
    }

    @PostMapping({"/time-slots/reset-default", "/khung-gio/reset-default", "/period-configs/reset-default"})
    public ResponseEntity<List<KhungGioDto.TimeSlotItem>> resetDefault(HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        List<KhungGioDto.TimeSlotItem> reset = khungGioService.resetToDefault(userId);
        return ResponseEntity.ok(reset);
    }
}
