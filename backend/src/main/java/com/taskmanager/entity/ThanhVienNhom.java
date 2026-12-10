package com.taskmanager.entity;

import jakarta.persistence.*;
import lombok.*;

import java.time.OffsetDateTime;

@Entity
@Table(
        name = "thanhviennhom",
        uniqueConstraints = @UniqueConstraint(
                name = "uq_thanhviennhom_kg_nd",
                columnNames = {"\"KhongGianId\"", "\"NguoiDungId\""}
        )
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class ThanhVienNhom {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "\"id\"")
    private Long id;

    @Column(name = "\"KhongGianId\"", nullable = false)
    private Long workspaceId;

    @Column(name = "\"NguoiDungId\"", nullable = false)
    private Long userId;

    @Column(name = "\"VaiTro\"", nullable = false, length = 20)
    @Builder.Default
    private String role = "MEMBER"; // OWNER, ADMIN, MEMBER

    @Column(name = "\"NgayThamGia\"")
    @Builder.Default
    private OffsetDateTime joinedAt = OffsetDateTime.now();
}
