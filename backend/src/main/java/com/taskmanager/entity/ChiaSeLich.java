package com.taskmanager.entity;

import jakarta.persistence.*;
import lombok.*;

import java.time.OffsetDateTime;

@Entity
@Table(name = "chiaselich")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class ChiaSeLich {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "\"CongViecId\"", nullable = false)
    private Long taskId;

    @Column(name = "\"NguoiMoiId\"", nullable = false)
    private Long inviterId;

    @Column(name = "\"NguoiDuocMoiId\"", nullable = false)
    private Long inviteeId;

    @Column(name = "\"Quyen\"", nullable = false, length = 20)
    @Builder.Default
    private String permission = "VIEWER";

    @Column(name = "\"TrangThai\"", nullable = false, length = 20)
    @Builder.Default
    private String status = "PENDING";

    @Column(name = "\"LoiNhan\"", length = 255)
    private String message;

    @Column(name = "\"NgayTao\"")
    @Builder.Default
    private OffsetDateTime createdAt = OffsetDateTime.now();

    @Column(name = "\"NgayCapNhat\"")
    @Builder.Default
    private OffsetDateTime updatedAt = OffsetDateTime.now();
}
