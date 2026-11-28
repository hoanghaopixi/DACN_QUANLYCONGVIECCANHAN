package com.taskmanager.controller;

import com.taskmanager.dto.AutoScheduleDto;
import com.taskmanager.dto.SubtaskDto;
import com.taskmanager.dto.request.AiParseTaskRequest;
import com.taskmanager.dto.response.AiParseTaskResponse;
import com.taskmanager.service.AiService;
import com.taskmanager.service.ScheduleImportService;
import com.taskmanager.util.UserResolver;
import jakarta.servlet.http.HttpServletRequest;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.ResponseEntity;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@Slf4j
@RestController
@RequestMapping("/ai")
public class AiController {

    private final AiService aiService;
    private final UserResolver userResolver;
    private final ScheduleImportService scheduleImportService;

    public AiController(AiService aiService, UserResolver userResolver, ScheduleImportService scheduleImportService) {
        this.aiService = aiService;
        this.userResolver = userResolver;
        this.scheduleImportService = scheduleImportService;
    }

    @PostMapping("/parse-task")
    public ResponseEntity<AiParseTaskResponse> parseTask(
            @RequestBody AiParseTaskRequest request,
            HttpServletRequest servletRequest) {

        Long userId = userResolver.resolveUserId(servletRequest);
        request.setUserId(userId);
        log.info("Nhận yêu cầu bóc tách câu lệnh AI từ user {}", userId);
        AiParseTaskResponse response = aiService.parseTaskFromNaturalLanguage(request);
        return ResponseEntity.ok(response);
    }

    @PostMapping("/tasks/{taskId}/breakdown")
    public ResponseEntity<List<SubtaskDto>> breakdownTask(
            @PathVariable Long taskId,
            HttpServletRequest servletRequest) {
        Long userId = userResolver.resolveUserId(servletRequest);
        log.info("Nhận yêu cầu phân rã công việc #{} bằng AI từ user {}", taskId, userId);
        return ResponseEntity.ok(aiService.breakdownTask(userId, taskId));
    }

    @PostMapping("/breakdown")
    public ResponseEntity<List<SubtaskDto>> breakdownTaskByPrompt(
            @RequestBody com.taskmanager.dto.request.AiBreakdownRequest request,
            HttpServletRequest servletRequest) {
        Long userId = userResolver.resolveUserId(servletRequest);
        log.info("Nhận yêu cầu phân rã công việc trực tiếp bằng Gemini AI từ user {}", userId);
        return ResponseEntity.ok(aiService.breakdownTaskByPrompt(userId, request));
    }

    @PostMapping("/auto-schedule")
    public ResponseEntity<AutoScheduleDto.Response> autoSchedule(
            @RequestBody(required = false) AutoScheduleDto request,
            HttpServletRequest servletRequest) {
        Long userId = userResolver.resolveUserId(servletRequest);
        if (request == null) {
            request = new AutoScheduleDto();
        }
        log.info("Nhận yêu cầu tự động xếp lịch AI từ user {}", userId);
        return ResponseEntity.ok(aiService.autoSchedule(userId, request));
    }

    @PostMapping(value = "/import-schedule/preview", consumes = "multipart/form-data")
    public ResponseEntity<com.taskmanager.dto.ScheduleImportDto.Preview> previewScheduleImport(
            @RequestParam("files") List<MultipartFile> files,
            @RequestParam(value = "prompt", required = false) String prompt,
            HttpServletRequest servletRequest) {
        Long userId = userResolver.resolveUserId(servletRequest);
        return ResponseEntity.ok(scheduleImportService.preview(userId, files, prompt));
    }

    @PostMapping("/import-schedule/apply")
    public ResponseEntity<com.taskmanager.dto.ScheduleImportDto.ApplyResult> applyScheduleImport(
            @RequestBody com.taskmanager.dto.ScheduleImportDto.ApplyRequest request,
            HttpServletRequest servletRequest) {
        Long userId = userResolver.resolveUserId(servletRequest);
        return ResponseEntity.ok(scheduleImportService.apply(userId, request));
    }
}
