package com.taskmanager.entity;

import jakarta.persistence.*;
import lombok.*;

import java.time.OffsetDateTime;

@Entity
@Table(name = "phiendangnhap")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class PhienDangNhap {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "\"id\"")
    private Long id;

    @Column(name = "\"NguoiDungId\"", nullable = false)
    private Long userId;

    @Column(name = "\"MaPhien\"", nullable = false, unique = true, length = 64)
    private String sessionTokenId;

    @Column(name = "\"TenThietBi\"", length = 120)
    private String deviceName;

    @Column(name = "\"LoaiThietBi\"", nullable = false, length = 20)
    @Builder.Default
    private String deviceType = "DESKTOP"; // DESKTOP, MOBILE, TABLET

    @Column(name = "\"TrinhDuyet\"", length = 60)
    private String browser;

    @Column(name = "\"HeDieuHanh\"", length = 60)
    private String operatingSystem;

    @Column(name = "\"DiaChiIp\"", length = 64)
    private String ipAddress;

    @Column(name = "\"KhuVuc\"", length = 120)
    private String location;

    @Column(name = "\"ThuHoi\"", nullable = false)
    @Builder.Default
    private Boolean isRevoked = false;

    @Column(name = "\"LanHoatDongCuoi\"")
    @Builder.Default
    private OffsetDateTime lastActiveAt = OffsetDateTime.now();

    @Column(name = "\"NgayTao\"")
    @Builder.Default
    private OffsetDateTime createdAt = OffsetDateTime.now();
}
