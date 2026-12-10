package com.taskmanager.controller;

import com.taskmanager.dto.UserPreferenceDto;
import com.taskmanager.service.DailyDigestSchedulerService;
import com.taskmanager.service.UserPreferenceService;
import com.taskmanager.util.UserResolver;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@Slf4j
@RestController
@RequestMapping("/preferences")
@RequiredArgsConstructor
public class UserPreferenceController {

    private final UserPreferenceService userPreferenceService;
    private final DailyDigestSchedulerService dailyDigestSchedulerService;
    private final UserResolver userResolver;

    @GetMapping
    public ResponseEntity<UserPreferenceDto> getPreferences(HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(userPreferenceService.getPreference(userId));
    }

    @PutMapping
    public ResponseEntity<UserPreferenceDto> updatePreferences(
            @RequestBody UserPreferenceDto dto,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        log.info("Cap nhat cai dat so thich thoi gian lam viec cho user {}", userId);
        return ResponseEntity.ok(userPreferenceService.updatePreference(userId, dto));
    }

    @PostMapping(value = "/upload-background", consumes = org.springframework.http.MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<java.util.Map<String, Object>> uploadBackground(
            @RequestParam("file") org.springframework.web.multipart.MultipartFile file,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        log.info("Tai hinh nen/video ca nhan hoa cho user {}", userId);
        return ResponseEntity.ok(userPreferenceService.uploadBackground(userId, file));
    }

    @PostMapping("/daily-digest/send-now")
    public ResponseEntity<java.util.Map<String, Object>> sendDailyDigestNow(HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        log.info("Gui thu email tong hop lich trinh cho user {}", userId);
        return ResponseEntity.ok(dailyDigestSchedulerService.sendDailyDigestNow(userId));
    }
}
