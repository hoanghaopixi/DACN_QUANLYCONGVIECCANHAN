package com.taskmanager.controller;

import com.taskmanager.entity.DanhMuc;
import com.taskmanager.entity.KhongGianLamViec;
import com.taskmanager.repository.CategoryRepository;
import com.taskmanager.repository.TaskRepository;
import com.taskmanager.repository.WorkspaceRepository;
import com.taskmanager.util.UserResolver;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/workspaces")
@RequiredArgsConstructor
public class WorkspaceController {

    private final WorkspaceRepository workspaceRepository;
    private final TaskRepository taskRepository;
    private final CategoryRepository categoryRepository;
    private final UserResolver userResolver;

    private final java.util.concurrent.ConcurrentHashMap<Long, Object> userInitLocks =
            new java.util.concurrent.ConcurrentHashMap<>();

    @GetMapping
    @Transactional
    public ResponseEntity<List<KhongGianLamViec>> getWorkspaces(HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        List<KhongGianLamViec> list = workspaceRepository.findByUserIdAndWorkspaceTypeOrderByIdAsc(userId, "PERSONAL");

        // Khởi tạo Không gian cá nhân mặc định an toàn đa luồng (chống tạo trùng khi client gọi song song)
        if (list.isEmpty()) {
            Object lock = userInitLocks.computeIfAbsent(userId, ignored -> new Object());
            synchronized (lock) {
                list = workspaceRepository.findByUserIdAndWorkspaceTypeOrderByIdAsc(userId, "PERSONAL");
                if (list.isEmpty()) {
                    KhongGianLamViec ws1 = KhongGianLamViec.builder()
                            .userId(userId)
                            .name("Không gian cá nhân")
                            .workspaceType("PERSONAL")
                            .isDefault(true)
                            .createdAt(OffsetDateTime.now())
                            .updatedAt(OffsetDateTime.now())
                            .build();
                    KhongGianLamViec savedWs = workspaceRepository.save(ws1);

                    DanhMuc cat1 = DanhMuc.builder().userId(userId).workspaceId(savedWs.getId()).name("Công việc").colorCode("#74678D").iconName("Briefcase").isDefault(true).createdAt(OffsetDateTime.now()).updatedAt(OffsetDateTime.now()).build();
                    DanhMuc cat2 = DanhMuc.builder().userId(userId).workspaceId(savedWs.getId()).name("Học tập").colorCode("#527CA0").iconName("GraduationCap").isDefault(false).createdAt(OffsetDateTime.now()).updatedAt(OffsetDateTime.now()).build();
                    DanhMuc cat3 = DanhMuc.builder().userId(userId).workspaceId(savedWs.getId()).name("Sức khỏe").colorCode("#4F806B").iconName("Heart").isDefault(false).createdAt(OffsetDateTime.now()).updatedAt(OffsetDateTime.now()).build();
                    DanhMuc cat4 = DanhMuc.builder().userId(userId).workspaceId(savedWs.getId()).name("Giải trí").colorCode("#A47743").iconName("Smile").isDefault(false).createdAt(OffsetDateTime.now()).updatedAt(OffsetDateTime.now()).build();
                    categoryRepository.saveAll(List.of(cat1, cat2, cat3, cat4));

                    list = workspaceRepository.findByUserIdAndWorkspaceTypeOrderByIdAsc(userId, "PERSONAL");
                }
            }
        }

        return ResponseEntity.ok(list);
    }

    @PostMapping
    @Transactional
    public ResponseEntity<KhongGianLamViec> createWorkspace(@RequestBody KhongGianLamViec workspace, HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        if (workspace == null || workspace.getName() == null || workspace.getName().trim().isEmpty()) {
            throw new IllegalArgumentException("Tên không gian làm việc không được để trống.");
        }
        String trimmedName = workspace.getName().trim();
        if (trimmedName.length() > 100) {
            throw new IllegalArgumentException("Tên không gian làm việc không được vượt quá 100 ký tự.");
        }
        boolean duplicate = workspaceRepository.findByUserIdAndWorkspaceTypeOrderByIdAsc(userId, "PERSONAL")
                .stream()
                .anyMatch(w -> w.getName() != null && w.getName().trim().equalsIgnoreCase(trimmedName));
        if (duplicate) {
            throw new IllegalArgumentException("Không gian làm việc \"" + trimmedName + "\" đã tồn tại.");
        }
        OffsetDateTime now = OffsetDateTime.now();
        KhongGianLamViec toSave = KhongGianLamViec.builder()
                .userId(userId)
                .name(trimmedName)
                .isDefault(false)
                .workspaceType("PERSONAL")
                .aiAllowed(workspace.getAiAllowed() != null ? workspace.getAiAllowed() : true)
                .inviteDefaultRole("MEMBER")
                .createdAt(now)
                .updatedAt(now)
                .build();
        KhongGianLamViec saved = workspaceRepository.save(toSave);

        if (categoryRepository.findByUserIdAndWorkspaceId(userId, saved.getId()).isEmpty()) {
            categoryRepository.saveAll(List.of(
                    DanhMuc.builder().userId(userId).workspaceId(saved.getId()).name("Công việc").colorCode("#74678D").iconName("Briefcase").isDefault(true).createdAt(now).updatedAt(now).build(),
                    DanhMuc.builder().userId(userId).workspaceId(saved.getId()).name("Học tập").colorCode("#527CA0").iconName("GraduationCap").isDefault(false).createdAt(now).updatedAt(now).build(),
                    DanhMuc.builder().userId(userId).workspaceId(saved.getId()).name("Sức khỏe").colorCode("#4F806B").iconName("Heart").isDefault(false).createdAt(now).updatedAt(now).build(),
                    DanhMuc.builder().userId(userId).workspaceId(saved.getId()).name("Giải trí").colorCode("#A47743").iconName("Smile").isDefault(false).createdAt(now).updatedAt(now).build()
            ));
        }
        return ResponseEntity.ok(saved);
    }

    @PutMapping("/{id}")
    @Transactional
    public ResponseEntity<KhongGianLamViec> updateWorkspace(
            @PathVariable Long id,
            @RequestBody KhongGianLamViec dto,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        if (dto == null) {
            throw new IllegalArgumentException("Dữ liệu cập nhật không gian làm việc không hợp lệ.");
        }
        KhongGianLamViec workspace = workspaceRepository.findByIdAndUserId(id, userId)
                .orElseThrow(() -> new com.taskmanager.exception.ResourceNotFoundException("Không tìm thấy không gian làm việc #" + id));
        if ("TEAM".equalsIgnoreCase(workspace.getWorkspaceType())) {
            throw new IllegalArgumentException("Vui lòng quản lý không gian nhóm qua mục Không gian nhóm.");
        }

        if (dto.getName() != null) {
            String trimmedName = dto.getName().trim();
            if (trimmedName.isEmpty() || trimmedName.length() > 100) {
                throw new IllegalArgumentException("Tên không gian làm việc phải từ 1 đến 100 ký tự.");
            }
            boolean duplicate = workspaceRepository.findByUserIdAndWorkspaceTypeOrderByIdAsc(userId, "PERSONAL")
                    .stream()
                    .anyMatch(w -> !w.getId().equals(id)
                            && w.getName() != null
                            && w.getName().trim().equalsIgnoreCase(trimmedName));
            if (duplicate) {
                throw new IllegalArgumentException("Không gian làm việc \"" + trimmedName + "\" đã tồn tại.");
            }
            workspace.setName(trimmedName);
        }
        if (dto.getAiAllowed() != null) {
            workspace.setAiAllowed(dto.getAiAllowed());
        }
        workspace.setUpdatedAt(OffsetDateTime.now());
        return ResponseEntity.ok(workspaceRepository.save(workspace));
    }

    @PutMapping("/{id}/ai-permission")
    @Transactional
    public ResponseEntity<KhongGianLamViec> updateAiPermission(
            @PathVariable Long id,
            @RequestBody Map<String, Boolean> body,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        KhongGianLamViec workspace = workspaceRepository.findByIdAndUserId(id, userId)
                .orElseThrow(() -> new com.taskmanager.exception.ResourceNotFoundException("Không tìm thấy không gian làm việc #" + id));
        if ("TEAM".equalsIgnoreCase(workspace.getWorkspaceType())) {
            throw new IllegalArgumentException("Không thể chỉnh quyền AI của không gian nhóm tại đây.");
        }
        boolean allowed = body != null && Boolean.TRUE.equals(body.get("aiAllowed"));
        workspace.setAiAllowed(allowed);
        workspace.setUpdatedAt(OffsetDateTime.now());
        return ResponseEntity.ok(workspaceRepository.save(workspace));
    }

    @PutMapping("/ai-permissions")
    @Transactional
    public ResponseEntity<List<KhongGianLamViec>> updateAiPermissionsBatch(
            @RequestBody Map<String, List<Long>> body,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        List<Long> allowedIds = body != null && body.get("allowedWorkspaceIds") != null
                ? body.get("allowedWorkspaceIds")
                : List.of();
        List<KhongGianLamViec> list = workspaceRepository.findByUserIdAndWorkspaceTypeOrderByIdAsc(userId, "PERSONAL");
        OffsetDateTime now = OffsetDateTime.now();
        for (KhongGianLamViec ws : list) {
            ws.setAiAllowed(allowedIds.contains(ws.getId()));
            ws.setUpdatedAt(now);
        }
        return ResponseEntity.ok(workspaceRepository.saveAll(list));
    }

    @DeleteMapping("/{id}")
    @Transactional
    public ResponseEntity<?> deleteWorkspace(@PathVariable Long id, HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        KhongGianLamViec ws = workspaceRepository.findByIdAndUserId(id, userId)
                .orElseThrow(() -> new com.taskmanager.exception.ResourceNotFoundException("Không tìm thấy không gian làm việc #" + id));
        if ("TEAM".equalsIgnoreCase(ws.getWorkspaceType())) {
            return ResponseEntity.badRequest().body(Map.of(
                "message", "Không thể xóa không gian nhóm từ mục không gian cá nhân!"
            ));
        }
        List<KhongGianLamViec> list = workspaceRepository.findByUserIdAndWorkspaceTypeOrderByIdAsc(userId, "PERSONAL");

        if (list.size() <= 1) {
            return ResponseEntity.badRequest().body(Map.of(
                "message", "Bạn cần giữ lại ít nhất một không gian làm việc!"
            ));
        }

        // Ràng buộc kiểm tra xóa:
        long taskCount = taskRepository.countByUserIdAndWorkspaceId(userId, id);
        if (taskCount > 0) {
            return ResponseEntity.badRequest().body(Map.of(
                "message", "Không thể xóa không gian làm việc \"" + ws.getName() + "\" vì đang có " + taskCount + " công việc đang thuộc không gian này!",
                "taskCount", taskCount
            ));
        }

        // Xóa các nhóm rỗng thuộc workspace này
        categoryRepository.deleteByWorkspaceIdAndUserId(id, userId);

        workspaceRepository.delete(ws);
        return ResponseEntity.noContent().build();
    }
}
