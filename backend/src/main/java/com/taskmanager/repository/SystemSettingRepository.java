package com.taskmanager.repository;

import com.taskmanager.entity.CaiDatHeThong;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Optional;

@Repository
public interface SystemSettingRepository extends JpaRepository<CaiDatHeThong, Long> {
    Optional<CaiDatHeThong> findTopByOrderByIdAsc();
}
