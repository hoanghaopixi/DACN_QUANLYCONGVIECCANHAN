package com.taskmanager.service;

import com.taskmanager.entity.DanhMuc;
import com.taskmanager.entity.KhongGianLamViec;
import com.taskmanager.exception.ResourceNotFoundException;
import com.taskmanager.repository.CategoryRepository;
import com.taskmanager.repository.TaskRepository;
import com.taskmanager.repository.WorkspaceRepository;
import com.taskmanager.security.SqlInjectionSecurityGuard;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Dịch vụ nghiệp vụ quản lý Không gian làm việc cá nhân (KhongGianLamViec).
 * - Khởi tạo an toàn đa luồng bằng khóa ConcurrentHashMap theo từng tài khoản.
 * - Dùng HashSet cho kiểm tra trùng tên và cập nhật quyền AI hàng loạt ở độ phức tạp O(1).
 */
@Service
@RequiredArgsConstructor
public class KhongGianLamViecService {

    private static final String WORKSPACE_TYPE_PERSONAL = "PERSONAL";
    private static final String WORKSPACE_TYPE_TEAM = "TEAM";

    private final WorkspaceRepository workspaceRepository;
    private final TaskRepository taskRepository;
    private final CategoryRepository categoryRepository;

    /** Khóa khởi tạo theo userId giúp chống tạo trùng không gian mặc định khi client gọi song song. */
    private final ConcurrentHashMap<Long, Object> userInitLocks = new ConcurrentHashMap<>();

    public record DeleteWorkspaceOutcome(boolean deleted, String errorMessage, Long taskCount) {
    }

    @Transactional
    public List<KhongGianLamViec> getOrInitPersonalWorkspaces(Long userId) {
        List<KhongGianLamViec> list = workspaceRepository.findByUserIdAndWorkspaceTypeOrderByIdAsc(
                userId, WORKSPACE_TYPE_PERSONAL);
        if (!list.isEmpty()) {
            return list;
        }

        Object lock = userInitLocks.computeIfAbsent(userId, ignored -> new Object());
        synchronized (lock) {
            list = workspaceRepository.findByUserIdAndWorkspaceTypeOrderByIdAsc(userId, WORKSPACE_TYPE_PERSONAL);
            if (list.isEmpty()) {
                OffsetDateTime now = OffsetDateTime.now();
                KhongGianLamViec defaultWorkspace = workspaceRepository.save(KhongGianLamViec.builder()
                        .userId(userId)
                        .name("Không gian cá nhân")
                        .workspaceType(WORKSPACE_TYPE_PERSONAL)
                        .isDefault(true)
                        .createdAt(now)
                        .updatedAt(now)
                        .build());
                seedDefaultCategoriesForWorkspace(userId, defaultWorkspace.getId(), now);
                list = workspaceRepository.findByUserIdAndWorkspaceTypeOrderByIdAsc(userId, WORKSPACE_TYPE_PERSONAL);
            }
        }
        return list;
    }

    @Transactional
    public KhongGianLamViec createPersonalWorkspace(Long userId, KhongGianLamViec input) {
        if (input == null || input.getName() == null || input.getName().trim().isEmpty()) {
            throw new IllegalArgumentException("Tên không gian làm việc không được để trống.");
        }
        String trimmedName = SqlInjectionSecurityGuard.stripControlCharacters(input.getName()).trim();
        if (trimmedName.isEmpty()) {
            throw new IllegalArgumentException("Tên không gian làm việc không được để trống.");
        }
        if (trimmedName.length() > 100) {
            throw new IllegalArgumentException("Tên không gian làm việc không được vượt quá 100 ký tự.");
        }

        Set<String> existingNames = collectNormalizedWorkspaceNames(userId, null);
        if (existingNames.contains(trimmedName.toLowerCase(Locale.ROOT))) {
            throw new IllegalArgumentException("Không gian làm việc \"" + trimmedName + "\" đã tồn tại.");
        }

        OffsetDateTime now = OffsetDateTime.now();
        KhongGianLamViec saved = workspaceRepository.save(KhongGianLamViec.builder()
                .userId(userId)
                .name(trimmedName)
                .isDefault(false)
                .workspaceType(WORKSPACE_TYPE_PERSONAL)
                .aiAllowed(input.getAiAllowed() != null ? input.getAiAllowed() : true)
                .inviteDefaultRole("MEMBER")
                .createdAt(now)
                .updatedAt(now)
                .build());

        if (categoryRepository.findByUserIdAndWorkspaceId(userId, saved.getId()).isEmpty()) {
            seedDefaultCategoriesForWorkspace(userId, saved.getId(), now);
        }
        return saved;
    }

    @Transactional
    public KhongGianLamViec updatePersonalWorkspace(Long userId, Long workspaceId, KhongGianLamViec input) {
        if (input == null) {
            throw new IllegalArgumentException("Dữ liệu cập nhật không gian làm việc không hợp lệ.");
        }
        KhongGianLamViec workspace = requireOwnedPersonalWorkspace(
                userId, workspaceId, "Vui lòng quản lý không gian nhóm qua mục Không gian nhóm.");

        if (input.getName() != null) {
            String trimmedName = SqlInjectionSecurityGuard.stripControlCharacters(input.getName()).trim();
            if (trimmedName.isEmpty() || trimmedName.length() > 100) {
                throw new IllegalArgumentException("Tên không gian làm việc phải từ 1 đến 100 ký tự.");
            }
            Set<String> otherNames = collectNormalizedWorkspaceNames(userId, workspaceId);
            if (otherNames.contains(trimmedName.toLowerCase(Locale.ROOT))) {
                throw new IllegalArgumentException("Không gian làm việc \"" + trimmedName + "\" đã tồn tại.");
            }
            workspace.setName(trimmedName);
        }
        if (input.getAiAllowed() != null) {
            workspace.setAiAllowed(input.getAiAllowed());
        }
        workspace.setUpdatedAt(OffsetDateTime.now());
        return workspaceRepository.save(workspace);
    }

    @Transactional
    public KhongGianLamViec updateAiPermission(Long userId, Long workspaceId, boolean allowed) {
        KhongGianLamViec workspace = requireOwnedPersonalWorkspace(
                userId, workspaceId, "Không thể chỉnh quyền AI của không gian nhóm tại đây.");
        workspace.setAiAllowed(allowed);
        workspace.setUpdatedAt(OffsetDateTime.now());
        return workspaceRepository.save(workspace);
    }

    @Transactional
    public List<KhongGianLamViec> updateAiPermissionsBatch(Long userId, List<Long> allowedWorkspaceIds) {
        Set<Long> allowedIdSet = allowedWorkspaceIds == null ? Set.of() : new HashSet<>(allowedWorkspaceIds);
        List<KhongGianLamViec> workspaces = workspaceRepository.findByUserIdAndWorkspaceTypeOrderByIdAsc(
                userId, WORKSPACE_TYPE_PERSONAL);
        OffsetDateTime now = OffsetDateTime.now();
        for (KhongGianLamViec ws : workspaces) {
            ws.setAiAllowed(allowedIdSet.contains(ws.getId()));
            ws.setUpdatedAt(now);
        }
        return workspaceRepository.saveAll(workspaces);
    }

    @Transactional
    public DeleteWorkspaceOutcome deletePersonalWorkspace(Long userId, Long workspaceId) {
        KhongGianLamViec ws = workspaceRepository.findByIdAndUserId(workspaceId, userId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy không gian làm việc #" + workspaceId));
        if (WORKSPACE_TYPE_TEAM.equalsIgnoreCase(ws.getWorkspaceType())) {
            return new DeleteWorkspaceOutcome(false,
                    "Không thể xóa không gian nhóm từ mục không gian cá nhân!", null);
        }

        List<KhongGianLamViec> personalList = workspaceRepository.findByUserIdAndWorkspaceTypeOrderByIdAsc(
                userId, WORKSPACE_TYPE_PERSONAL);
        if (personalList.size() <= 1) {
            return new DeleteWorkspaceOutcome(false,
                    "Bạn cần giữ lại ít nhất một không gian làm việc!", null);
        }

        long taskCount = taskRepository.countByUserIdAndWorkspaceId(userId, workspaceId);
        if (taskCount > 0) {
            return new DeleteWorkspaceOutcome(false,
                    "Không thể xóa không gian làm việc \"" + ws.getName() + "\" vì đang có "
                            + taskCount + " công việc đang thuộc không gian này!",
                    taskCount);
        }

        categoryRepository.deleteByWorkspaceIdAndUserId(workspaceId, userId);
        workspaceRepository.delete(ws);
        return new DeleteWorkspaceOutcome(true, null, 0L);
    }

    private KhongGianLamViec requireOwnedPersonalWorkspace(Long userId, Long workspaceId, String teamErrorMessage) {
        KhongGianLamViec workspace = workspaceRepository.findByIdAndUserId(workspaceId, userId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy không gian làm việc #" + workspaceId));
        if (WORKSPACE_TYPE_TEAM.equalsIgnoreCase(workspace.getWorkspaceType())) {
            throw new IllegalArgumentException(teamErrorMessage);
        }
        return workspace;
    }

    private Set<String> collectNormalizedWorkspaceNames(Long userId, Long excludeWorkspaceId) {
        List<KhongGianLamViec> existing = workspaceRepository.findByUserIdAndWorkspaceTypeOrderByIdAsc(
                userId, WORKSPACE_TYPE_PERSONAL);
        Set<String> names = new HashSet<>(existing.size() * 2);
        for (KhongGianLamViec ws : existing) {
            if (excludeWorkspaceId != null && excludeWorkspaceId.equals(ws.getId())) {
                continue;
            }
            if (ws.getName() != null) {
                names.add(ws.getName().trim().toLowerCase(Locale.ROOT));
            }
        }
        return names;
    }

    private void seedDefaultCategoriesForWorkspace(Long userId, Long workspaceId, OffsetDateTime now) {
        categoryRepository.saveAll(List.of(
                DanhMuc.builder().userId(userId).workspaceId(workspaceId).name("Công việc")
                        .colorCode("#74678D").iconName("Briefcase").isDefault(true).createdAt(now).updatedAt(now).build(),
                DanhMuc.builder().userId(userId).workspaceId(workspaceId).name("Học tập")
                        .colorCode("#527CA0").iconName("GraduationCap").isDefault(false).createdAt(now).updatedAt(now).build(),
                DanhMuc.builder().userId(userId).workspaceId(workspaceId).name("Sức khỏe")
                        .colorCode("#4F806B").iconName("Heart").isDefault(false).createdAt(now).updatedAt(now).build(),
                DanhMuc.builder().userId(userId).workspaceId(workspaceId).name("Giải trí")
                        .colorCode("#A47743").iconName("Smile").isDefault(false).createdAt(now).updatedAt(now).build()
        ));
    }
}
