package com.taskmanager.entity;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.OffsetDateTime;

@Entity
@Table(name = "nhatkyhoatdong")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class NhatKyHoatDong {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "\"id\"")
    private Long id;

    @Column(name = "\"NguoiDungId\"")
    private Long userId;

    @Column(name = "\"EmailNguoiDung\"", length = 120)
    private String userEmail;

    @Column(name = "\"VaiTroThucHien\"", length = 30)
    @Builder.Default
    private String actorRole = "USER";

    @Column(name = "\"LoaiHanhDong\"", nullable = false, length = 60)
    private String actionType;

    @Column(name = "\"PhanHe\"", nullable = false, length = 40)
    private String module;

    @Column(name = "\"PhuongThuc\"", length = 10)
    private String httpMethod;

    @Column(name = "\"DuongDan\"", length = 255)
    private String endpoint;

    @Column(name = "\"MoTa\"", nullable = false, columnDefinition = "TEXT")
    private String description;

    @Column(name = "\"TrangThai\"", nullable = false, length = 20)
    @Builder.Default
    private String status = "SUCCESS";

    @Column(name = "\"DiaChiIp\"", length = 64)
    private String ipAddress;

    @Column(name = "\"ThietBi\"", length = 180)
    private String deviceInfo;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "\"ChiTietJson\"", columnDefinition = "jsonb")
    private String detailsJson;

    @Column(name = "\"NgayTao\"", nullable = false)
    @Builder.Default
    private OffsetDateTime createdAt = OffsetDateTime.now();
}
