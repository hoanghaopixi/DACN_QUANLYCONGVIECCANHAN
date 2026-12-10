package com.taskmanager.controller;

import com.taskmanager.dto.TeamWorkspaceDto;
import com.taskmanager.service.TeamWorkspaceService;
import com.taskmanager.util.UserResolver;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/team-workspaces")
@RequiredArgsConstructor
public class TeamWorkspaceController {

    private final TeamWorkspaceService teamWorkspaceService;
    private final UserResolver userResolver;

    @GetMapping
    public ResponseEntity<List<TeamWorkspaceDto.WorkspaceSummary>> getMyTeamWorkspaces(HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(teamWorkspaceService.getMyTeamWorkspaces(userId));
    }

    @PostMapping
    public ResponseEntity<TeamWorkspaceDto.WorkspaceSummary> createTeamWorkspace(
            @RequestBody TeamWorkspaceDto.CreateWorkspaceRequest req,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(teamWorkspaceService.createTeamWorkspace(userId, req));
    }

    @PutMapping("/{id}")
    public ResponseEntity<TeamWorkspaceDto.WorkspaceSummary> updateTeamWorkspace(
            @PathVariable Long id,
            @RequestBody TeamWorkspaceDto.UpdateWorkspaceRequest req,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(teamWorkspaceService.updateTeamWorkspace(userId, id, req));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> deleteTeamWorkspace(@PathVariable Long id, HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        teamWorkspaceService.deleteTeamWorkspace(userId, id);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/{id}/members")
    public ResponseEntity<List<TeamWorkspaceDto.MemberInfo>> getMembers(
            @PathVariable Long id,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(teamWorkspaceService.getMembers(userId, id));
    }

    @PostMapping("/{id}/members")
    public ResponseEntity<TeamWorkspaceDto.MemberInfo> inviteMember(
            @PathVariable Long id,
            @RequestBody TeamWorkspaceDto.InviteMemberRequest req,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(teamWorkspaceService.inviteMember(userId, id, req));
    }

    @PutMapping("/{id}/members/{memberUserId}")
    public ResponseEntity<TeamWorkspaceDto.MemberInfo> updateMemberRole(
            @PathVariable Long id,
            @PathVariable Long memberUserId,
            @RequestBody TeamWorkspaceDto.UpdateMemberRoleRequest req,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(teamWorkspaceService.updateMemberRole(userId, id, memberUserId, req));
    }

    @DeleteMapping("/{id}/members/{memberUserId}")
    public ResponseEntity<Void> removeMember(
            @PathVariable Long id,
            @PathVariable Long memberUserId,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        teamWorkspaceService.removeMember(userId, id, memberUserId);
        return ResponseEntity.noContent().build();
    }

    @PutMapping("/{id}/invite-link")
    public ResponseEntity<TeamWorkspaceDto.WorkspaceSummary> configureInviteLink(
            @PathVariable Long id,
            @RequestBody TeamWorkspaceDto.InviteLinkConfigRequest req,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(teamWorkspaceService.configureInviteLink(userId, id, req));
    }

    @PutMapping("/{id}/ai-permission")
    public ResponseEntity<TeamWorkspaceDto.WorkspaceSummary> updateAiPermission(
            @PathVariable Long id,
            @RequestBody Map<String, Boolean> body,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        boolean aiAllowed = body != null && Boolean.TRUE.equals(body.get("aiAllowed"));
        return ResponseEntity.ok(teamWorkspaceService.updateAiPermission(userId, id, aiAllowed));
    }

    @GetMapping("/join/{inviteCode}")
    public ResponseEntity<TeamWorkspaceDto.JoinPreviewResponse> previewJoinByCode(
            @PathVariable String inviteCode,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(teamWorkspaceService.previewJoinByCode(userId, inviteCode));
    }

    @PostMapping("/join/{inviteCode}")
    public ResponseEntity<TeamWorkspaceDto.WorkspaceSummary> joinByInviteCode(
            @PathVariable String inviteCode,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(teamWorkspaceService.joinByInviteCode(userId, inviteCode));
    }

    @PostMapping("/{id}/transfer-ownership")
    public ResponseEntity<TeamWorkspaceDto.WorkspaceSummary> transferOwnership(
            @PathVariable Long id,
            @RequestBody TeamWorkspaceDto.TransferOwnershipRequest req,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(teamWorkspaceService.transferOwnership(userId, id, req));
    }

    @GetMapping("/{id}/issues")
    public ResponseEntity<List<TeamWorkspaceDto.IssueItem>> getIssues(
            @PathVariable Long id,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(teamWorkspaceService.getIssues(userId, id));
    }

    @PostMapping("/{id}/issues")
    public ResponseEntity<TeamWorkspaceDto.IssueItem> createIssue(
            @PathVariable Long id,
            @RequestBody TeamWorkspaceDto.UpsertIssueRequest req,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(teamWorkspaceService.createIssue(userId, id, req));
    }

    @PutMapping("/{id}/issues/{issueId}")
    public ResponseEntity<TeamWorkspaceDto.IssueItem> updateIssue(
            @PathVariable Long id,
            @PathVariable Long issueId,
            @RequestBody TeamWorkspaceDto.UpsertIssueRequest req,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(teamWorkspaceService.updateIssue(userId, id, issueId, req));
    }

    @DeleteMapping("/{id}/issues/{issueId}")
    public ResponseEntity<Void> deleteIssue(
            @PathVariable Long id,
            @PathVariable Long issueId,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        teamWorkspaceService.deleteIssue(userId, id, issueId);
        return ResponseEntity.noContent().build();
    }
}
