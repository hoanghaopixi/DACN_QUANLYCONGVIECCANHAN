package com.taskmanager.service;

import com.taskmanager.entity.DanhMuc;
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
import java.util.regex.Pattern;

/**
 * Dịch vụ nghiệp vụ quản lý Danh mục công việc (DanhMuc).
 * - Chống Mass Assignment bằng cách tự khởi tạo Entity mới từ các trường hợp lệ.
 * - Dùng HashSet chuẩn hóa tên danh mục để kiểm tra trùng lặp O(1).
 */
@Service
@RequiredArgsConstructor
public class DanhMucService {

    private static final Pattern HEX_COLOR_PATTERN = Pattern.compile("^#[0-9A-Fa-f]{6}$");
    private static final String DEFAULT_COLOR_CODE = "#426C67";
    private static final String DEFAULT_ICON_NAME = "Folder";

    private final CategoryRepository categoryRepository;
    private final TaskRepository taskRepository;
    private final WorkspaceRepository workspaceRepository;

    public record DeleteCategoryOutcome(boolean deleted, String errorMessage, Long taskCount) {
    }

    @Transactional(readOnly = true)
    public List<DanhMuc> getCategoriesByScope(Long userId, Long workspaceId) {
        if (workspaceId != null) {
            return categoryRepository.findByUserIdAndWorkspaceId(userId, workspaceId);
        }
        return categoryRepository.findByUserId(userId);
    }

    @Transactional
    public DanhMuc createCategory(Long userId, DanhMuc input, Long fallbackWorkspaceId) {
        if (input == null || input.getName() == null || input.getName().trim().isEmpty()) {
            throw new IllegalArgumentException("Tên nhóm công việc không được để trống.");
        }
        String trimmedName = SqlInjectionSecurityGuard.stripControlCharacters(input.getName()).trim();
        if (trimmedName.isEmpty()) {
            throw new IllegalArgumentException("Tên nhóm công việc không được để trống.");
        }
        if (trimmedName.length() > 100) {
            throw new IllegalArgumentException("Tên nhóm công việc không được vượt quá 100 ký tự.");
        }

        Long targetWorkspaceId = input.getWorkspaceId() != null ? input.getWorkspaceId() : fallbackWorkspaceId;
        if (targetWorkspaceId != null && !workspaceRepository.existsByIdAndUserId(targetWorkspaceId, userId)) {
            throw new ResourceNotFoundException("Không tìm thấy không gian làm việc");
        }

        Set<String> existingNames = collectNormalizedCategoryNames(userId, targetWorkspaceId, null);
        if (existingNames.contains(trimmedName.toLowerCase(Locale.ROOT))) {
            throw new IllegalArgumentException("Tên nhóm \"" + trimmedName + "\" đã tồn tại trong không gian này.");
        }

        String colorCode = normalizeColorCode(input.getColorCode(), DEFAULT_COLOR_CODE);
        String iconName = normalizeIconName(input.getIconName(), DEFAULT_ICON_NAME);
        OffsetDateTime now = OffsetDateTime.now();

        // Khởi tạo đối tượng mới để chống Mass Assignment (ngăn client tự gán isDefault/userId)
        DanhMuc entity = DanhMuc.builder()
                .userId(userId)
                .workspaceId(targetWorkspaceId)
                .name(trimmedName)
                .colorCode(colorCode)
                .iconName(iconName)
                .isDefault(false)
                .createdAt(now)
                .updatedAt(now)
                .build();
        return categoryRepository.save(entity);
    }

    @Transactional
    public DanhMuc updateCategory(Long userId, Long categoryId, DanhMuc input) {
        if (input == null) {
            throw new IllegalArgumentException("Dữ liệu cập nhật nhóm không hợp lệ.");
        }
        DanhMuc category = categoryRepository.findByIdAndUserId(categoryId, userId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy nhóm #" + categoryId));

        if (input.getName() != null) {
            String trimmedName = SqlInjectionSecurityGuard.stripControlCharacters(input.getName()).trim();
            if (trimmedName.isEmpty() || trimmedName.length() > 100) {
                throw new IllegalArgumentException("Tên nhóm công việc phải từ 1 đến 100 ký tự.");
            }
            Set<String> otherNames = collectNormalizedCategoryNames(userId, category.getWorkspaceId(), categoryId);
            if (otherNames.contains(trimmedName.toLowerCase(Locale.ROOT))) {
                throw new IllegalArgumentException("Tên nhóm \"" + trimmedName + "\" đã tồn tại trong không gian này.");
            }
            category.setName(trimmedName);
        }
        if (input.getColorCode() != null && !input.getColorCode().isBlank()) {
            category.setColorCode(normalizeColorCode(input.getColorCode(), category.getColorCode()));
        }
        if (input.getIconName() != null && !input.getIconName().isBlank()) {
            category.setIconName(normalizeIconName(input.getIconName(), category.getIconName()));
        }
        category.setUpdatedAt(OffsetDateTime.now());
        return categoryRepository.save(category);
    }

    @Transactional
    public DeleteCategoryOutcome deleteCategory(Long userId, Long categoryId) {
        DanhMuc category = categoryRepository.findByIdAndUserId(categoryId, userId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy nhóm #" + categoryId));

        // Kiểm tra ràng buộc: không được xóa khi có công việc đang sử dụng danh mục này
        long taskCount = taskRepository.countByCategoryId(categoryId);
        if (taskCount > 0) {
            return new DeleteCategoryOutcome(false,
                    "Không thể xóa nhóm \"" + category.getName() + "\" vì đang có "
                            + taskCount + " công việc đang sử dụng nhóm này!",
                    taskCount);
        }

        categoryRepository.deleteById(categoryId);
        return new DeleteCategoryOutcome(true, null, 0L);
    }

    private Set<String> collectNormalizedCategoryNames(Long userId, Long workspaceId, Long excludeId) {
        List<DanhMuc> scopeList = workspaceId != null
                ? categoryRepository.findByUserIdAndWorkspaceId(userId, workspaceId)
                : categoryRepository.findByUserId(userId);
        Set<String> names = new HashSet<>(scopeList.size() * 2);
        for (DanhMuc cat : scopeList) {
            if (excludeId != null && excludeId.equals(cat.getId())) {
                continue;
            }
            if (cat.getName() != null) {
                names.add(cat.getName().trim().toLowerCase(Locale.ROOT));
            }
        }
        return names;
    }

    private String normalizeColorCode(String rawColor, String fallback) {
        if (rawColor == null || rawColor.isBlank()) {
            return fallback;
        }
        String cleanColor = rawColor.trim();
        if (!HEX_COLOR_PATTERN.matcher(cleanColor).matches()) {
            throw new IllegalArgumentException("Mã màu nhóm không hợp lệ (định dạng chuẩn: #RRGGBB).");
        }
        return cleanColor.toUpperCase(Locale.ROOT);
    }

    private String normalizeIconName(String rawIcon, String fallback) {
        if (rawIcon == null || rawIcon.isBlank()) {
            return fallback;
        }
        String cleanIcon = SqlInjectionSecurityGuard.stripControlCharacters(rawIcon).trim();
        if (cleanIcon.isEmpty()) {
            return fallback;
        }
        return cleanIcon.length() > 50 ? cleanIcon.substring(0, 50) : cleanIcon;
    }
}
