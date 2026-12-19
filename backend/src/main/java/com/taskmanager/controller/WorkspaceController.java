package com.taskmanager.controller;

import com.taskmanager.entity.KhongGianLamViec;
import com.taskmanager.service.KhongGianLamViecService;
import com.taskmanager.util.UserResolver;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * REST Controller quản lý Không gian làm việc cá nhân (/api/workspaces).
 */
@RestController
@RequestMapping("/workspaces")
@RequiredArgsConstructor
public class WorkspaceController {

    private final KhongGianLamViecService khongGianLamViecService;
    private final UserResolver userResolver;

    @GetMapping
    public ResponseEntity<List<KhongGianLamViec>> getWorkspaces(HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(khongGianLamViecService.getOrInitPersonalWorkspaces(userId));
    }

    @PostMapping
    public ResponseEntity<KhongGianLamViec> createWorkspace(
            @RequestBody KhongGianLamViec workspace,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(khongGianLamViecService.createPersonalWorkspace(userId, workspace));
    }

    @PutMapping("/{id}")
    public ResponseEntity<KhongGianLamViec> updateWorkspace(
            @PathVariable Long id,
            @RequestBody KhongGianLamViec dto,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(khongGianLamViecService.updatePersonalWorkspace(userId, id, dto));
    }

    @PutMapping("/{id}/ai-permission")
    public ResponseEntity<KhongGianLamViec> updateAiPermission(
            @PathVariable Long id,
            @RequestBody Map<String, Boolean> body,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        boolean allowed = body != null && Boolean.TRUE.equals(body.get("aiAllowed"));
        return ResponseEntity.ok(khongGianLamViecService.updateAiPermission(userId, id, allowed));
    }

    @PutMapping("/ai-permissions")
    public ResponseEntity<List<KhongGianLamViec>> updateAiPermissionsBatch(
            @RequestBody Map<String, List<Long>> body,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        List<Long> allowedIds = body != null && body.get("allowedWorkspaceIds") != null
                ? body.get("allowedWorkspaceIds")
                : List.of();
        return ResponseEntity.ok(khongGianLamViecService.updateAiPermissionsBatch(userId, allowedIds));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<?> deleteWorkspace(@PathVariable Long id, HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        KhongGianLamViecService.DeleteWorkspaceOutcome outcome =
                khongGianLamViecService.deletePersonalWorkspace(userId, id);
        if (!outcome.deleted()) {
            Map<String, Object> errorBody = new LinkedHashMap<>();
            errorBody.put("message", outcome.errorMessage());
            if (outcome.taskCount() != null) {
                errorBody.put("taskCount", outcome.taskCount());
            }
            return ResponseEntity.badRequest().body(errorBody);
        }
        return ResponseEntity.noContent().build();
    }
}
