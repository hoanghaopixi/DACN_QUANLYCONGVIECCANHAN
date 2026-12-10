package com.taskmanager.controller;

import com.taskmanager.dto.ScheduleShareDto;
import com.taskmanager.service.ScheduleShareService;
import com.taskmanager.util.UserResolver;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/schedule-shares")
@RequiredArgsConstructor
public class ScheduleShareController {

    private final ScheduleShareService scheduleShareService;
    private final UserResolver userResolver;

    @GetMapping("/tasks/{taskId}")
    public ResponseEntity<ScheduleShareDto.TaskShareDetailsResponse> getTaskShareDetails(
            @PathVariable Long taskId,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(scheduleShareService.getTaskShareDetails(userId, taskId));
    }

    @PostMapping("/tasks/{taskId}/invite")
    public ResponseEntity<ScheduleShareDto.ParticipantItem> inviteByEmail(
            @PathVariable Long taskId,
            @Valid @RequestBody ScheduleShareDto.InviteByEmailRequest body,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(scheduleShareService.inviteByEmail(userId, taskId, body));
    }

    @PutMapping("/tasks/{taskId}/participants/{shareId}")
    public ResponseEntity<ScheduleShareDto.ParticipantItem> updatePermission(
            @PathVariable Long taskId,
            @PathVariable Long shareId,
            @Valid @RequestBody ScheduleShareDto.UpdatePermissionRequest body,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(scheduleShareService.updatePermission(userId, taskId, shareId, body));
    }

    @DeleteMapping("/tasks/{taskId}/participants/{shareId}")
    public ResponseEntity<Void> removeParticipant(
            @PathVariable Long taskId,
            @PathVariable Long shareId,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        scheduleShareService.removeShare(userId, taskId, shareId);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/tasks/{taskId}/leave")
    public ResponseEntity<Void> leaveSharedTask(
            @PathVariable Long taskId,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        scheduleShareService.leaveSharedTask(userId, taskId);
        return ResponseEntity.noContent().build();
    }

    @PutMapping("/tasks/{taskId}/link")
    public ResponseEntity<ScheduleShareDto.TaskShareDetailsResponse> configureShareLink(
            @PathVariable Long taskId,
            @RequestBody ScheduleShareDto.ShareLinkConfigRequest body,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(scheduleShareService.configureShareLink(userId, taskId, body));
    }

    @GetMapping("/link/{shareCode}")
    public ResponseEntity<ScheduleShareDto.ShareLinkPreviewResponse> previewShareLink(
            @PathVariable String shareCode,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(scheduleShareService.previewShareLink(userId, shareCode));
    }

    @PostMapping("/link/{shareCode}/join")
    public ResponseEntity<ScheduleShareDto.ScheduleInvitationItem> joinByShareLink(
            @PathVariable String shareCode,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(scheduleShareService.joinByShareLink(userId, shareCode));
    }

    @GetMapping("/invitations")
    public ResponseEntity<List<ScheduleShareDto.ScheduleInvitationItem>> getIncomingInvitations(
            @RequestParam(required = false) String status,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(scheduleShareService.getIncomingInvitations(userId, status));
    }

    @GetMapping("/invitations/pending-count")
    public ResponseEntity<ScheduleShareDto.PendingInvitationCountResponse> getPendingInvitationCount(
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(scheduleShareService.getPendingInvitationCount(userId));
    }

    @PostMapping("/invitations/{shareId}/accept")
    public ResponseEntity<ScheduleShareDto.ScheduleInvitationItem> acceptInvitation(
            @PathVariable Long shareId,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(scheduleShareService.respondToInvitation(userId, shareId, true));
    }

    @PostMapping("/invitations/{shareId}/decline")
    public ResponseEntity<ScheduleShareDto.ScheduleInvitationItem> declineInvitation(
            @PathVariable Long shareId,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(scheduleShareService.respondToInvitation(userId, shareId, false));
    }

    @GetMapping("/tasks/{taskId}/health")
    public ResponseEntity<Map<String, Boolean>> checkAccess(
            @PathVariable Long taskId,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        ScheduleShareDto.TaskShareDetailsResponse details = scheduleShareService.getTaskShareDetails(userId, taskId);
        return ResponseEntity.ok(Map.of("accessible", details != null));
    }
}
