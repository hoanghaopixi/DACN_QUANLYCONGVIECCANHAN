package com.taskmanager.entity;

import jakarta.persistence.*;
import lombok.*;

import java.time.OffsetDateTime;

@Entity
@Table(name = "caidathethong")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CaiDatHeThong {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "\"id\"")
    private Long id;

    @Column(name = "\"TenHeThong\"", nullable = false, length = 100)
    @Builder.Default
    private String systemName = "SmartTask AI";

    @Column(name = "\"CheDoBaoTri\"", nullable = false)
    @Builder.Default
    private Boolean maintenanceMode = false;

    @Column(name = "\"ThongBaoBaoTri\"", length = 500)
    @Builder.Default
    private String maintenanceMessage = "Hệ thống đang được bảo trì định kỳ. Vui lòng quay lại sau ít phút.";

    @Column(name = "\"ThongBaoToanHeThong\"", length = 500)
    @Builder.Default
    private String globalAnnouncement = "";

    @Column(name = "\"ChoPhepDangKy\"", nullable = false)
    @Builder.Default
    private Boolean allowRegistration = true;

    @Column(name = "\"ChoPhepDangNhapGoogle\"", nullable = false)
    @Builder.Default
    private Boolean allowGoogleLogin = true;

    @Column(name = "\"YeuCauXacThucEmail\"", nullable = false)
    @Builder.Default
    private Boolean requireEmailVerification = true;

    @Column(name = "\"DungLuongUploadToiDaMb\"", nullable = false)
    @Builder.Default
    private Integer maxUploadSizeMb = 50;

    @Column(name = "\"LuuNhatKyHoatDongNgay\"", nullable = false)
    @Builder.Default
    private Integer activityLogRetentionDays = 90;

    @Column(name = "\"BatTinhNangAi\"", nullable = false)
    @Builder.Default
    private Boolean aiEnabled = true;

    @Column(name = "\"GioiHanAiMoiNgay\"", nullable = false)
    @Builder.Default
    private Integer aiDailyLimitPerUser = 100;

    @Column(name = "\"ChoPhepGroqFallback\"", nullable = false)
    @Builder.Default
    private Boolean groqFallbackEnabled = true;

    @Column(name = "\"GioiHanRpmAi\"", nullable = false)
    @Builder.Default
    private Integer aiMaxRpmPerModel = 15;

    @Column(name = "\"BatEmailHeThong\"", nullable = false)
    @Builder.Default
    private Boolean systemEmailEnabled = true;

    @Column(name = "\"BatThongBaoTuDong\"", nullable = false)
    @Builder.Default
    private Boolean autoNotificationEnabled = true;

    @Column(name = "\"SoPhienToiDaMoiUser\"", nullable = false)
    @Builder.Default
    private Integer maxActiveSessionsPerUser = 10;

    @Column(name = "\"NguoiCapNhatId\"")
    private Long updatedByUserId;

    @Column(name = "\"NgayTao\"", nullable = false)
    @Builder.Default
    private OffsetDateTime createdAt = OffsetDateTime.now();

    @Column(name = "\"NgayCapNhat\"", nullable = false)
    @Builder.Default
    private OffsetDateTime updatedAt = OffsetDateTime.now();
}
