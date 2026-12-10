package com.taskmanager.repository;

import com.taskmanager.entity.LichSuDiaDiem;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface PlaceHistoryRepository extends JpaRepository<LichSuDiaDiem, Long> {
    List<LichSuDiaDiem> findByUserIdAndActivityKeyOrderByVisitCountDescLastSelectedAtDesc(Long userId, String activityKey);
    List<LichSuDiaDiem> findByUserIdOrderByVisitCountDescLastSelectedAtDesc(Long userId);
}
