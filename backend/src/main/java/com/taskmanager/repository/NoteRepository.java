package com.taskmanager.repository;

import com.taskmanager.entity.GhiChu;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface NoteRepository extends JpaRepository<GhiChu, Long> {
    List<GhiChu> findByUserIdAndIsDeletedFalseOrderByIsPinnedDescUpdatedAtDesc(Long userId);

    List<GhiChu> findByUserIdAndWorkspaceIdAndIsDeletedFalseOrderByIsPinnedDescUpdatedAtDesc(
            Long userId,
            Long workspaceId
    );

    Optional<GhiChu> findByIdAndUserIdAndIsDeletedFalse(Long id, Long userId);

    long countByUserIdAndIsDeletedFalse(Long userId);
}
