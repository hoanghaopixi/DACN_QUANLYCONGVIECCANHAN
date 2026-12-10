package com.taskmanager.repository;

import com.taskmanager.entity.PhienDangNhap;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface UserSessionRepository extends JpaRepository<PhienDangNhap, Long> {

    List<PhienDangNhap> findByUserIdAndIsRevokedFalseOrderByLastActiveAtDesc(Long userId);

    Optional<PhienDangNhap> findBySessionTokenId(String sessionTokenId);

    Optional<PhienDangNhap> findByIdAndUserId(Long id, Long userId);

    @Modifying
    @Query("UPDATE PhienDangNhap s SET s.isRevoked = true WHERE s.userId = :userId AND s.isRevoked = false AND (:currentSid IS NULL OR s.sessionTokenId <> :currentSid)")
    int revokeOtherSessions(@Param("userId") Long userId, @Param("currentSid") String currentSid);
}
