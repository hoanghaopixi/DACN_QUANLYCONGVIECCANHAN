package com.taskmanager.entity;

import jakarta.persistence.*;
import lombok.*;

import java.time.OffsetDateTime;

@Entity
@Table(name = "ghichu")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class GhiChu {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "\"id\"")
    private Long id;

    @Column(name = "\"NguoiDungId\"", nullable = false)
    private Long userId;

    @Column(name = "\"KhongGianId\"")
    private Long workspaceId;

    @Column(name = "\"TieuDe\"", nullable = false, length = 200)
    @Builder.Default
    private String title = "Ghi chú mới";

    @Column(name = "\"NoiDungHtml\"", nullable = false, columnDefinition = "TEXT")
    @Builder.Default
    private String contentHtml = "";

    @Column(name = "\"NoiDungThuan\"", nullable = false, columnDefinition = "TEXT")
    @Builder.Default
    private String plainText = "";

    @Column(name = "\"FontChu\"", nullable = false, length = 80)
    @Builder.Default
    private String fontFamily = "Inter";

    @Column(name = "\"CoChu\"", nullable = false)
    @Builder.Default
    private Integer fontSize = 15;

    @Column(name = "\"MauNhan\"", length = 20)
    private String colorTag;

    @Column(name = "\"Ghim\"", nullable = false)
    @Builder.Default
    private Boolean isPinned = false;

    @Column(name = "\"KhoaRiengTu\"", nullable = false)
    @Builder.Default
    private Boolean isLocked = false;

    @Column(name = "\"ThuTu\"", nullable = false)
    @Builder.Default
    private Integer sortOrder = 0;

    @Column(name = "\"DaXoa\"", nullable = false)
    @Builder.Default
    private Boolean isDeleted = false;

    @Column(name = "\"NgayTao\"", nullable = false)
    @Builder.Default
    private OffsetDateTime createdAt = OffsetDateTime.now();

    @Column(name = "\"NgayCapNhat\"", nullable = false)
    @Builder.Default
    private OffsetDateTime updatedAt = OffsetDateTime.now();
}
