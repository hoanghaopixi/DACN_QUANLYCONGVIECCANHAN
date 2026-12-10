package com.taskmanager.repository;

import com.taskmanager.entity.ChiaSeLich;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface ScheduleShareRepository extends JpaRepository<ChiaSeLich, Long> {
    List<ChiaSeLich> findByTaskIdOrderByCreatedAtDesc(Long taskId);
    List<ChiaSeLich> findByTaskIdInAndStatus(List<Long> taskIds, String status);
    List<ChiaSeLich> findByInviteeIdOrderByCreatedAtDesc(Long inviteeId);
    List<ChiaSeLich> findByInviteeIdAndStatusOrderByCreatedAtDesc(Long inviteeId, String status);
    Optional<ChiaSeLich> findByTaskIdAndInviteeId(Long taskId, Long inviteeId);
    long countByTaskIdAndStatus(Long taskId, String status);
    long countByInviteeIdAndStatus(Long inviteeId, String status);
    void deleteByTaskId(Long taskId);
}
