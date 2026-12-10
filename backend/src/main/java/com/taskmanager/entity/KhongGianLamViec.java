package com.taskmanager.entity;

import jakarta.persistence.*;
import lombok.*;
import java.time.OffsetDateTime;

@Entity
@Table(name = "khonggianlamviec")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class KhongGianLamViec {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "\"id\"")
    private Long id;

    @Column(name = "\"NguoiDungId\"", nullable = false)
    private Long userId;

    @Column(name = "\"TenKhongGian\"", nullable = false, length = 100)
    private String name;

    @Column(name = "\"MacDinh\"")
    @Builder.Default
    private Boolean isDefault = false;

    @Column(name = "\"LoaiKhongGian\"", nullable = false, length = 20)
    @Builder.Default
    private String workspaceType = "PERSONAL"; // PERSONAL | TEAM

    @Column(name = "\"MaDuAn\"", length = 16)
    private String projectKey;

    @Column(name = "\"MoTa\"", columnDefinition = "TEXT")
    private String description;

    @Column(name = "\"ChoPhepAi\"", nullable = false)
    @Builder.Default
    private Boolean aiAllowed = true;

    @Column(name = "\"MaMoi\"", length = 32, unique = true)
    private String inviteCode;

    @Column(name = "\"VaiTroMoiMacDinh\"", nullable = false, length = 20)
    @Builder.Default
    private String inviteDefaultRole = "MEMBER";

    @Column(name = "\"NgayTao\"")
    @Builder.Default
    private OffsetDateTime createdAt = OffsetDateTime.now();

    @Column(name = "\"NgayCapNhat\"")
    @Builder.Default
    private OffsetDateTime updatedAt = OffsetDateTime.now();
}
