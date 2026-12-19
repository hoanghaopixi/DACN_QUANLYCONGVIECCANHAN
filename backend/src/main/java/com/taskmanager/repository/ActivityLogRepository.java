package com.taskmanager.repository;

import com.taskmanager.entity.NhatKyHoatDong;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.OffsetDateTime;
import java.util.List;

@Repository
public interface ActivityLogRepository extends JpaRepository<NhatKyHoatDong, Long> {

    @Query("""
            SELECT a FROM NhatKyHoatDong a
            WHERE (:module = '' OR UPPER(a.module) = UPPER(:module))
              AND (:status = '' OR UPPER(a.status) = UPPER(:status))
              AND (:userIdFilter = -1L OR a.userId = :userIdFilter)
              AND (:search = '' OR
                   LOWER(COALESCE(a.userEmail, '')) LIKE LOWER(CONCAT('%', :search, '%')) ESCAPE '\\' OR
                   LOWER(COALESCE(a.actionType, '')) LIKE LOWER(CONCAT('%', :search, '%')) ESCAPE '\\' OR
                   LOWER(COALESCE(a.description, '')) LIKE LOWER(CONCAT('%', :search, '%')) ESCAPE '\\' OR
                   LOWER(COALESCE(a.endpoint, '')) LIKE LOWER(CONCAT('%', :search, '%')) ESCAPE '\\')
              AND a.createdAt >= :fromDate
              AND a.createdAt <= :toDate
            ORDER BY a.createdAt DESC, a.id DESC
            """)
    Page<NhatKyHoatDong> searchLogs(
            @Param("module") String module,
            @Param("status") String status,
            @Param("userIdFilter") long userIdFilter,
            @Param("search") String search,
            @Param("fromDate") OffsetDateTime fromDate,
            @Param("toDate") OffsetDateTime toDate,
            Pageable pageable
    );

    List<NhatKyHoatDong> findTop15ByOrderByCreatedAtDesc();

    List<NhatKyHoatDong> findTop20ByUserIdOrderByCreatedAtDesc(Long userId);

    long countByCreatedAtAfter(OffsetDateTime after);

    long countByStatusAndCreatedAtAfter(String status, OffsetDateTime after);

    @Modifying
    @Query("DELETE FROM NhatKyHoatDong a WHERE a.createdAt < :before")
    int deleteOlderThan(@Param("before") OffsetDateTime before);
}
