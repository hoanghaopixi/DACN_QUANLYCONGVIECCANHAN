package com.taskmanager.entity;

import jakarta.persistence.*;
import lombok.*;
import java.time.LocalTime;
import java.time.OffsetDateTime;

@Entity
@Table(name = "khunggio")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class KhungGio {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "\"id\"")
    private Long id;

    @Column(name = "\"NguoiDungId\"", nullable = false)
    private Long userId;

    @Column(name = "\"TenKhungGio\"", nullable = false, length = 100)
    private String slotName;

    @Column(name = "\"SoThuTu\"", nullable = false)
    private Integer orderIndex;

    @Column(name = "\"GioBatDau\"", nullable = false)
    private LocalTime startTime;

    @Column(name = "\"GioKetThuc\"", nullable = false)
    private LocalTime endTime;

    @Column(name = "\"GhiChu\"", length = 255)
    private String note;

    @Column(name = "\"LoaiKhungGio\"", length = 50)
    @Builder.Default
    private String slotType = "HOC_TAP";

    @Column(name = "\"KichHoat\"")
    @Builder.Default
    private Boolean isActive = true;

    @Column(name = "\"NgayTao\"")
    @Builder.Default
    private OffsetDateTime createdAt = OffsetDateTime.now();

    @Column(name = "\"NgayCapNhat\"")
    @Builder.Default
    private OffsetDateTime updatedAt = OffsetDateTime.now();
}
