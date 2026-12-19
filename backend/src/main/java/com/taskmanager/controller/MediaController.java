package com.taskmanager.controller;

import com.taskmanager.entity.LichSuMedia;
import com.taskmanager.service.MediaHistoryService;
import com.taskmanager.util.UserResolver;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

/**
 * REST Controller quản lý lịch sử tệp phương tiện đã tải lên (/api/media).
 */
@RestController
@RequestMapping("/media")
@RequiredArgsConstructor
public class MediaController {

    private final MediaHistoryService mediaHistoryService;
    private final UserResolver userResolver;

    @GetMapping("/history")
    public ResponseEntity<List<LichSuMedia>> getMediaHistory(
            @RequestParam(value = "type", required = false) String type,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(mediaHistoryService.getMediaHistory(userId, type));
    }

    @DeleteMapping("/history/{id}")
    public ResponseEntity<Map<String, Object>> deleteMediaHistory(
            @PathVariable Long id,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        MediaHistoryService.DeleteMediaStatus status = mediaHistoryService.deleteMediaRecord(userId, id);
        return switch (status) {
            case DELETED -> ResponseEntity.ok(Map.of(
                    "success", true,
                    "message", "Đã xóa phương tiện khỏi lịch sử"
            ));
            case FORBIDDEN -> ResponseEntity.status(403).body(Map.of(
                    "success", false,
                    "message", "Bạn không có quyền xóa tệp phương tiện này"
            ));
            case NOT_FOUND -> ResponseEntity.notFound().build();
        };
    }
}
