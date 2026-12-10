package com.taskmanager.controller;

import com.taskmanager.entity.DanhMuc;
import com.taskmanager.repository.CategoryRepository;
import com.taskmanager.repository.WorkspaceRepository;
import com.taskmanager.util.UserResolver;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/categories")
@RequiredArgsConstructor
public class CategoryController {

    private final CategoryRepository categoryRepository;
    private final com.taskmanager.repository.TaskRepository taskRepository;
    private final WorkspaceRepository workspaceRepository;
    private final UserResolver userResolver;

    @GetMapping
    public ResponseEntity<List<DanhMuc>> getCategories(
            @RequestParam(required = false) Long workspaceId,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        if (workspaceId != null) {
            return ResponseEntity.ok(categoryRepository.findByUserIdAndWorkspaceId(userId, workspaceId));
        }
        return ResponseEntity.ok(categoryRepository.findByUserId(userId));
    }

    private static final java.util.regex.Pattern HEX_COLOR_PATTERN =
            java.util.regex.Pattern.compile("^#[0-9A-Fa-f]{6}$");

    @PostMapping
    @org.springframework.transaction.annotation.Transactional
    public ResponseEntity<DanhMuc> createCategory(
            @RequestBody DanhMuc category,
            @RequestParam(required = false) Long workspaceId,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        if (category == null || category.getName() == null || category.getName().trim().isEmpty()) {
            throw new IllegalArgumentException("Tên nhóm công việc không được để trống.");
        }
        String trimmedName = category.getName().trim();
        if (trimmedName.length() > 100) {
            throw new IllegalArgumentException("Tên nhóm công việc không được vượt quá 100 ký tự.");
        }
        category.setId(null);
        category.setUserId(userId);
        category.setName(trimmedName);
        if (category.getWorkspaceId() == null && workspaceId != null) {
            category.setWorkspaceId(workspaceId);
        }
        if (category.getWorkspaceId() != null
                && !workspaceRepository.existsByIdAndUserId(category.getWorkspaceId(), userId)) {
            throw new com.taskmanager.exception.ResourceNotFoundException("Không tìm thấy không gian làm việc");
        }
        List<DanhMuc> existingInScope = category.getWorkspaceId() != null
                ? categoryRepository.findByUserIdAndWorkspaceId(userId, category.getWorkspaceId())
                : categoryRepository.findByUserId(userId);
        boolean duplicate = existingInScope.stream()
                .anyMatch(c -> c.getName() != null && c.getName().trim().equalsIgnoreCase(trimmedName));
        if (duplicate) {
            throw new IllegalArgumentException("Tên nhóm \"" + trimmedName + "\" đã tồn tại trong không gian này.");
        }
        if (category.getColorCode() == null || category.getColorCode().isBlank()) {
            category.setColorCode("#426C67");
        } else {
            String cleanColor = category.getColorCode().trim();
            if (!HEX_COLOR_PATTERN.matcher(cleanColor).matches()) {
                throw new IllegalArgumentException("Mã màu nhóm không hợp lệ (định dạng chuẩn: #RRGGBB).");
            }
            category.setColorCode(cleanColor.toUpperCase());
        }
        if (category.getIconName() == null || category.getIconName().isBlank()) {
            category.setIconName("Folder");
        } else {
            String trimmedIcon = category.getIconName().trim();
            category.setIconName(trimmedIcon.length() > 50 ? trimmedIcon.substring(0, 50) : trimmedIcon);
        }
        category.setCreatedAt(java.time.OffsetDateTime.now());
        category.setUpdatedAt(java.time.OffsetDateTime.now());
        return ResponseEntity.ok(categoryRepository.save(category));
    }

    @PutMapping("/{id}")
    @org.springframework.transaction.annotation.Transactional
    public ResponseEntity<DanhMuc> updateCategory(
            @PathVariable Long id,
            @RequestBody DanhMuc dto,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        if (dto == null) {
            throw new IllegalArgumentException("Dữ liệu cập nhật nhóm không hợp lệ.");
        }
        DanhMuc category = categoryRepository.findByIdAndUserId(id, userId)
                .orElseThrow(() -> new com.taskmanager.exception.ResourceNotFoundException("Không tìm thấy nhóm #" + id));
        if (dto.getName() != null) {
            String trimmedName = dto.getName().trim();
            if (trimmedName.isEmpty() || trimmedName.length() > 100) {
                throw new IllegalArgumentException("Tên nhóm công việc phải từ 1 đến 100 ký tự.");
            }
            List<DanhMuc> existingInScope = category.getWorkspaceId() != null
                    ? categoryRepository.findByUserIdAndWorkspaceId(userId, category.getWorkspaceId())
                    : categoryRepository.findByUserId(userId);
            boolean duplicate = existingInScope.stream()
                    .anyMatch(c -> !c.getId().equals(id)
                            && c.getName() != null
                            && c.getName().trim().equalsIgnoreCase(trimmedName));
            if (duplicate) {
                throw new IllegalArgumentException("Tên nhóm \"" + trimmedName + "\" đã tồn tại trong không gian này.");
            }
            category.setName(trimmedName);
        }
        if (dto.getColorCode() != null && !dto.getColorCode().isBlank()) {
            String cleanColor = dto.getColorCode().trim();
            if (!HEX_COLOR_PATTERN.matcher(cleanColor).matches()) {
                throw new IllegalArgumentException("Mã màu nhóm không hợp lệ (định dạng chuẩn: #RRGGBB).");
            }
            category.setColorCode(cleanColor.toUpperCase());
        }
        if (dto.getIconName() != null && !dto.getIconName().isBlank()) {
            String trimmedIcon = dto.getIconName().trim();
            category.setIconName(trimmedIcon.length() > 50 ? trimmedIcon.substring(0, 50) : trimmedIcon);
        }
        category.setUpdatedAt(java.time.OffsetDateTime.now());
        return ResponseEntity.ok(categoryRepository.save(category));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<?> deleteCategory(@PathVariable Long id, HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        DanhMuc category = categoryRepository.findByIdAndUserId(id, userId)
                .orElseThrow(() -> new com.taskmanager.exception.ResourceNotFoundException("Không tìm thấy nhóm #" + id));

        // Kiểm tra ràng buộc: KHÔNG ĐƯỢC XÓA khi có task đang dùng tag/nhóm này
        long taskCount = taskRepository.countByCategoryId(id);
        if (taskCount > 0) {
            return ResponseEntity.badRequest().body(java.util.Map.of(
                "message", "Không thể xóa nhóm \"" + category.getName() + "\" vì đang có " + taskCount + " công việc đang sử dụng nhóm này!",
                "taskCount", taskCount
            ));
        }

        categoryRepository.deleteById(id);
        return ResponseEntity.noContent().build();
    }
}
