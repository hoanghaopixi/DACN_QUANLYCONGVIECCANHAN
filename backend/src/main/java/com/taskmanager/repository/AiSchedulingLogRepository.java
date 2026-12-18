package com.taskmanager.repository;

import com.taskmanager.entity.NhatKyAi;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.OffsetDateTime;
import java.util.List;

@Repository
public interface AiSchedulingLogRepository extends JpaRepository<NhatKyAi, Long> {
    List<NhatKyAi> findByUserIdOrderByCreatedAtDesc(Long userId);
    List<NhatKyAi> findTop30ByUserIdOrderByCreatedAtDesc(Long userId);
    List<NhatKyAi> findTop20ByUserIdAndStatusOrderByCreatedAtDesc(Long userId, String status);
    long countByUserId(Long userId);
    long countByUserIdAndCreatedAtAfter(Long userId, OffsetDateTime after);
    long countByCreatedAtAfter(OffsetDateTime after);
    long countByStatus(String status);

    @Query("""
            SELECT n FROM NhatKyAi n
            WHERE (:actionType = '' OR UPPER(n.actionType) = UPPER(:actionType))
              AND (:status = '' OR UPPER(n.status) = UPPER(:status))
              AND (:userIdFilter = -1L OR n.userId = :userIdFilter)
              AND (:search = '' OR LOWER(n.promptInput) LIKE LOWER(CONCAT('%', :search, '%')) ESCAPE '\\')
            ORDER BY n.createdAt DESC, n.id DESC
            """)
    Page<NhatKyAi> searchAiLogs(
            @Param("actionType") String actionType,
            @Param("status") String status,
            @Param("userIdFilter") long userIdFilter,
            @Param("search") String search,
            Pageable pageable
    );
}
