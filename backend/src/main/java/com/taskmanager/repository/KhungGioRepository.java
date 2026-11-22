package com.taskmanager.repository;

import com.taskmanager.entity.KhungGio;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface KhungGioRepository extends JpaRepository<KhungGio, Long> {
    List<KhungGio> findByUserIdOrderByOrderIndexAsc(Long userId);
    List<KhungGio> findByUserIdAndIsActiveTrueOrderByOrderIndexAsc(Long userId);
    Optional<KhungGio> findByUserIdAndOrderIndex(Long userId, Integer orderIndex);
    boolean existsByUserId(Long userId);
    void deleteByUserId(Long userId);
}
