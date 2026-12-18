package com.taskmanager.controller;

import com.taskmanager.client.gemini.GeminiApiClient;
import com.taskmanager.dto.AiNoteSummaryDto;
import com.taskmanager.dto.AutoScheduleDto;
import com.taskmanager.dto.SubtaskDto;
import com.taskmanager.dto.TeamAiDto;
import com.taskmanager.dto.request.AiParseTaskRequest;
import com.taskmanager.dto.response.AiParseTaskResponse;
import com.taskmanager.service.AiMemoryService;
import com.taskmanager.service.AiService;
import com.taskmanager.service.ScheduleImportService;
import com.taskmanager.service.SystemSettingService;
import com.taskmanager.service.TeamAiService;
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
    private final AiMemoryService aiMemoryService;
    private final UserResolver userResolver;
    private final ScheduleImportService scheduleImportService;
    private final GeminiApiClient geminiApiClient;
    private final TeamAiService teamAiService;
    private final SystemSettingService systemSettingService;

    public AiController(AiService aiService,
                        AiMemoryService aiMemoryService,
                        UserResolver userResolver,
                        ScheduleImportService scheduleImportService,
                        GeminiApiClient geminiApiClient,
                        TeamAiService teamAiService,
                        SystemSettingService systemSettingService) {
        this.aiService = aiService;
        this.aiMemoryService = aiMemoryService;
        this.userResolver = userResolver;
        this.scheduleImportService = scheduleImportService;
        this.geminiApiClient = geminiApiClient;
        this.teamAiService = teamAiService;
        this.systemSettingService = systemSettingService;
    }

    /** Trạng thái xoay vòng model Gemini (sức khỏe, cooldown, độ trễ, thứ tự ưu tiên theo tác vụ). */
    @GetMapping("/models/status")
    public ResponseEntity<java.util.Map<String, Object>> getModelRotationStatus(HttpServletRequest servletRequest) {
        userResolver.resolveUserId(servletRequest);
        return ResponseEntity.ok(geminiApiClient.getRotationStatus());
    }

    @GetMapping("/history")
    public ResponseEntity<List<AiMemoryService.AiHistoryItem>> getAiHistory(
            @RequestParam(defaultValue = "20") int limit,
            HttpServletRequest servletRequest) {
        Long userId = userResolver.resolveUserId(servletRequest);
        return ResponseEntity.ok(aiMemoryService.getRecentHistory(userId, limit));
    }

    @PostMapping("/parse-task")
    public ResponseEntity<AiParseTaskResponse> parseTask(
            @RequestBody AiParseTaskRequest request,
            HttpServletRequest servletRequest) {

        Long userId = userResolver.resolveUserId(servletRequest);
        systemSettingService.assertAiAllowed(userId);
        request.setUserId(userId);
        log.info("Nhan yeu cau boc tach cau lenh AI tu user {}", userId);
        AiParseTaskResponse response = aiService.parseTaskFromNaturalLanguage(request);
        return ResponseEntity.ok(response);
    }

    @PostMapping("/tasks/{taskId}/breakdown")
    public ResponseEntity<List<SubtaskDto>> breakdownTask(
            @PathVariable Long taskId,
            HttpServletRequest servletRequest) {
        Long userId = userResolver.resolveUserId(servletRequest);
        systemSettingService.assertAiAllowed(userId);
        log.info("Nhan yeu cau phan ra cong viec #{} bang AI tu user {}", taskId, userId);
        return ResponseEntity.ok(aiService.breakdownTask(userId, taskId));
    }

    @PostMapping("/breakdown")
    public ResponseEntity<List<SubtaskDto>> breakdownTaskByPrompt(
            @RequestBody com.taskmanager.dto.request.AiBreakdownRequest request,
            HttpServletRequest servletRequest) {
        Long userId = userResolver.resolveUserId(servletRequest);
        systemSettingService.assertAiAllowed(userId);
        log.info("Nhan yeu cau phan ra cong viec truc tiep bang Gemini AI tu user {}", userId);
        return ResponseEntity.ok(aiService.breakdownTaskByPrompt(userId, request));
    }

    @PostMapping("/auto-schedule")
    public ResponseEntity<AutoScheduleDto.Response> autoSchedule(
            @RequestBody(required = false) AutoScheduleDto request,
            HttpServletRequest servletRequest) {
        Long userId = userResolver.resolveUserId(servletRequest);
        systemSettingService.assertAiAllowed(userId);
        if (request == null) {
            request = new AutoScheduleDto();
        }
        log.info("Nhan yeu cau tu dong xep lich AI tu user {}", userId);
        return ResponseEntity.ok(aiService.autoSchedule(userId, request));
    }

    @PostMapping("/summarize-notes")
    public ResponseEntity<AiNoteSummaryDto.Response> summarizeNotes(
            @RequestBody(required = false) AiNoteSummaryDto.Request request,
            HttpServletRequest servletRequest) {
        Long userId = userResolver.resolveUserId(servletRequest);
        systemSettingService.assertAiAllowed(userId);
        if (request == null) {
            request = new AiNoteSummaryDto.Request(null, null, null);
        }
        log.info("Nhan yeu cau tong hop ghi chu AI tu user {}", userId);
        return ResponseEntity.ok(aiService.summarizeNotes(userId, request));
    }

    @PostMapping(value = "/import-schedule/preview", consumes = "multipart/form-data")
    public ResponseEntity<com.taskmanager.dto.ScheduleImportDto.Preview> previewScheduleImport(
            @RequestParam("files") List<MultipartFile> files,
            @RequestParam(value = "prompt", required = false) String prompt,
            HttpServletRequest servletRequest) {
        Long userId = userResolver.resolveUserId(servletRequest);
        systemSettingService.assertAiAllowed(userId);
        return ResponseEntity.ok(scheduleImportService.preview(userId, files, prompt));
    }

    /** Trợ lý AI chuyên biệt cho Không gian Đội nhóm (độc lập hoàn toàn với cá nhân). */
    @PostMapping("/team/{workspaceId}/assist")
    public ResponseEntity<TeamAiDto.AssistResponse> teamAssist(
            @PathVariable Long workspaceId,
            @RequestBody(required = false) TeamAiDto.AssistRequest request,
            HttpServletRequest servletRequest) {
        Long userId = userResolver.resolveUserId(servletRequest);
        systemSettingService.assertAiAllowed(userId);
        log.info("Nhan yeu cau Team AI cho workspace #{} tu user {}", workspaceId, userId);
        return ResponseEntity.ok(teamAiService.assist(userId, workspaceId, request));
    }

    /** Phân tích nhanh tiến độ, tải thành viên & rủi ro bottleneck của Đội nhóm. */
    @GetMapping("/team/{workspaceId}/insights")
    public ResponseEntity<TeamAiDto.AssistResponse> teamInsights(
            @PathVariable Long workspaceId,
            HttpServletRequest servletRequest) {
        Long userId = userResolver.resolveUserId(servletRequest);
        systemSettingService.assertAiAllowed(userId);
        return ResponseEntity.ok(teamAiService.quickInsights(userId, workspaceId));
    }

    @PostMapping("/import-schedule/apply")
    public ResponseEntity<com.taskmanager.dto.ScheduleImportDto.ApplyResult> applyScheduleImport(
            @RequestBody com.taskmanager.dto.ScheduleImportDto.ApplyRequest request,
            HttpServletRequest servletRequest) {
        Long userId = userResolver.resolveUserId(servletRequest);
        return ResponseEntity.ok(scheduleImportService.apply(userId, request));
    }
}
