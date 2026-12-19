package com.taskmanager.controller;

import com.taskmanager.entity.DanhMuc;
import com.taskmanager.service.DanhMucService;
import com.taskmanager.util.UserResolver;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

/**
 * REST Controller quản lý Danh mục / Nhóm công việc (/api/categories).
 */
@RestController
@RequestMapping("/categories")
@RequiredArgsConstructor
public class CategoryController {

    private final DanhMucService danhMucService;
    private final UserResolver userResolver;

    @GetMapping
    public ResponseEntity<List<DanhMuc>> getCategories(
            @RequestParam(required = false) Long workspaceId,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(danhMucService.getCategoriesByScope(userId, workspaceId));
    }

    @PostMapping
    public ResponseEntity<DanhMuc> createCategory(
            @RequestBody DanhMuc category,
            @RequestParam(required = false) Long workspaceId,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(danhMucService.createCategory(userId, category, workspaceId));
    }

    @PutMapping("/{id}")
    public ResponseEntity<DanhMuc> updateCategory(
            @PathVariable Long id,
            @RequestBody DanhMuc dto,
            HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(danhMucService.updateCategory(userId, id, dto));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<?> deleteCategory(@PathVariable Long id, HttpServletRequest request) {
        Long userId = userResolver.resolveUserId(request);
        DanhMucService.DeleteCategoryOutcome outcome = danhMucService.deleteCategory(userId, id);
        if (!outcome.deleted()) {
            return ResponseEntity.badRequest().body(Map.of(
                    "message", outcome.errorMessage(),
                    "taskCount", outcome.taskCount()
            ));
        }
        return ResponseEntity.noContent().build();
    }
}
