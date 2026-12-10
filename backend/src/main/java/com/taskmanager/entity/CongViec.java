package com.taskmanager.entity;

import jakarta.persistence.*;
import lombok.*;
import java.time.OffsetDateTime;

@Entity
@Table(name = "congviec")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CongViec {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "\"id\"")
    private Long id;

    @Column(name = "\"NguoiDungId\"", nullable = false)
    private Long userId;

    @Column(name = "\"KhongGianId\"")
    private Long workspaceId;

    @Column(name = "\"DanhMucId\"")
    private Long categoryId;

    @Column(name = "\"TieuDe\"", nullable = false, length = 255)
    private String title;

    @Column(name = "\"MoTa\"", columnDefinition = "TEXT")
    private String description;

    @Column(name = "\"GhiChu\"", columnDefinition = "TEXT")
    private String note;

    @Column(name = "\"MucDoUuTien\"", length = 20)
    @Builder.Default
    private String priority = "MEDIUM"; // LOW, MEDIUM, HIGH, URGENT

    @Column(name = "\"GocPhanTu\"", length = 20)
    @Builder.Default
    private String eisenhowerQuadrant = "SCHEDULE"; // DO_FIRST, SCHEDULE, DELEGATE, DONT_DO

    @Column(name = "\"TrangThai\"", length = 20)
    @Builder.Default
    private String status = "TODO"; // Status values: PENDING, IN_PROGRESS, COMPLETED, CANCELLED, OVERDUE

    @Column(name = "\"HanChot\"")
    private OffsetDateTime dueDate;

    @Column(name = "\"ThoiLuongUocTinh\"")
    @Builder.Default
    private Integer estimatedDurationMinutes = 60;

    @Column(name = "\"ThoiLuongThucTe\"")
    @Builder.Default
    private Integer actualDurationMinutes = 0;

    @Column(name = "\"LichCoDinh\"")
    @Builder.Default
    private Boolean isFixedTime = false;

    @Column(name = "\"BatDauCoDinh\"")
    private OffsetDateTime fixedStartTime;

    @Column(name = "\"KetThucCoDinh\"")
    private OffsetDateTime fixedEndTime;

    @Column(name = "\"LapLai\"")
    @Builder.Default
    private Boolean isRecurring = false;

    @Column(name = "\"QuyTacLapLai\"", length = 100)
    private String recurrenceRule;

    @Column(name = "\"CongViecChaId\"")
    private Long parentTaskId;

    @Column(name = "\"KhoaRiengTu\"")
    @Builder.Default
    private Boolean isLocked = false;

    @Column(name = "\"DiaDiem\"", length = 255)
    private String locationName;

    @Column(name = "\"ViDo\"")
    private Double latitude;

    @Column(name = "\"KinhDo\"")
    private Double longitude;

    @Column(name = "\"LinkBanDo\"", length = 500)
    private String mapUrl;

    @Column(name = "\"GoiYDiaDiem\"")
    @Builder.Default
    private Boolean enableNearbySuggestion = false;

    @Column(name = "\"NguoiDuocGiaoId\"")
    private Long assigneeId;

    @Column(name = "\"MaCongViec\"", length = 24)
    private String issueKey;

    @Column(name = "\"LoaiCongViec\"", length = 20)
    @Builder.Default
    private String issueType = "TASK"; // TASK, STORY, BUG, MEETING

    @Column(name = "\"TrangThaiNhom\"", length = 24)
    private String boardStatus; // Trạng thái Kanban nhóm: BACKLOG, Cần làm (to-do), IN_PROGRESS, IN_REVIEW, DONE

    @Column(name = "\"DiemUocLuong\"")
    private Integer storyPoints;

    @Column(name = "\"MaChiaSe\"", length = 32, unique = true)
    private String shareCode;

    @Column(name = "\"QuyenChiaSeLink\"", length = 20)
    @Builder.Default
    private String shareLinkPermission = "VIEWER";

    @Column(name = "\"HoanThanhLuc\"")
    private OffsetDateTime completedAt;

    @Column(name = "\"NgayTao\"")
    @Builder.Default
    private OffsetDateTime createdAt = OffsetDateTime.now();

    @Column(name = "\"NgayCapNhat\"")
    @Builder.Default
    private OffsetDateTime updatedAt = OffsetDateTime.now();
}
