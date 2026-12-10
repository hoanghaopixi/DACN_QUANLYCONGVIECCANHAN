package com.taskmanager.entity;

import jakarta.persistence.*;
import lombok.*;
import java.time.OffsetDateTime;

@Entity
@Table(name = "lichsudiadiem")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class LichSuDiaDiem {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "\"id\"")
    private Long id;

    @Column(name = "\"NguoiDungId\"", nullable = false)
    private Long userId;

    @Column(name = "\"LoaiHoatDong\"", nullable = false, length = 80)
    private String activityKey;

    @Column(name = "\"TenDiaDiem\"", nullable = false, length = 255)
    private String placeName;

    @Column(name = "\"DiaChi\"", length = 500)
    private String address;

    @Column(name = "\"PlaceId\"", length = 150)
    private String placeId;

    @Column(name = "\"Cid\"", length = 80)
    private String cid;

    @Column(name = "\"ViDo\"")
    private Double latitude;

    @Column(name = "\"KinhDo\"")
    private Double longitude;

    @Column(name = "\"DanhGiaSao\"")
    private Double rating;

    @Column(name = "\"SoLuotDanhGia\"")
    private Integer ratingCount;

    @Column(name = "\"LinkBanDo\"", length = 500)
    private String mapUrl;

    @Column(name = "\"SoLanChon\"", nullable = false)
    @Builder.Default
    private Integer visitCount = 1;

    @Column(name = "\"LanCuoiChon\"")
    @Builder.Default
    private OffsetDateTime lastSelectedAt = OffsetDateTime.now();

    @Column(name = "\"NgayTao\"")
    @Builder.Default
    private OffsetDateTime createdAt = OffsetDateTime.now();

    @Column(name = "\"NgayCapNhat\"")
    @Builder.Default
    private OffsetDateTime updatedAt = OffsetDateTime.now();
}
