package com.taskmanager.repository;

import com.taskmanager.entity.ThanhVienNhom;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

@Repository
public interface TeamMemberRepository extends JpaRepository<ThanhVienNhom, Long> {
    List<ThanhVienNhom> findByWorkspaceIdOrderByIdAsc(Long workspaceId);
    List<ThanhVienNhom> findByWorkspaceIdInOrderByIdAsc(Collection<Long> workspaceIds);
    List<ThanhVienNhom> findByUserIdOrderByIdAsc(Long userId);
    Optional<ThanhVienNhom> findByWorkspaceIdAndUserId(Long workspaceId, Long userId);
    boolean existsByWorkspaceIdAndUserId(Long workspaceId, Long userId);
    long countByWorkspaceId(Long workspaceId);
    void deleteByWorkspaceId(Long workspaceId);
    void deleteByWorkspaceIdAndUserId(Long workspaceId, Long userId);
}
