package com.taskmanager.service;

import com.taskmanager.dto.ScheduleShareDto;
import com.taskmanager.entity.ChiaSeLich;
import com.taskmanager.entity.CongViec;
import com.taskmanager.entity.KhongGianLamViec;
import com.taskmanager.entity.KhoiThoiGian;
import com.taskmanager.entity.NguoiDung;
import com.taskmanager.entity.ThongBao;
import com.taskmanager.exception.ResourceNotFoundException;
import com.taskmanager.realtime.RealtimeEventService;
import com.taskmanager.repository.NotificationRepository;
import com.taskmanager.repository.ScheduleShareRepository;
import com.taskmanager.repository.TaskRepository;
import com.taskmanager.repository.TeamMemberRepository;
import com.taskmanager.repository.TimeBlockRepository;
import com.taskmanager.repository.UserRepository;
import com.taskmanager.repository.WorkspaceRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.util.*;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class ScheduleShareService {

    public static final String PERM_VIEWER = "VIEWER";
    public static final String PERM_EDITOR = "EDITOR";

    public static final String STATUS_PENDING = "PENDING";
    public static final String STATUS_ACCEPTED = "ACCEPTED";
    public static final String STATUS_DECLINED = "DECLINED";

    private final ScheduleShareRepository scheduleShareRepository;
    private final TaskRepository taskRepository;
    private final UserRepository userRepository;
    private final TimeBlockRepository timeBlockRepository;
    private final NotificationRepository notificationRepository;
    private final WorkspaceRepository workspaceRepository;
    private final TeamMemberRepository teamMemberRepository;

    @Autowired(required = false)
    private RealtimeEventService realtimeEventService;

    @Transactional(readOnly = true)
    public ScheduleShareDto.TaskShareDetailsResponse getTaskShareDetails(Long userId, Long taskId) {
        CongViec task = taskRepository.findById(taskId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy lịch trình #" + taskId));

        boolean canManage = canManageSchedule(userId, task);
        boolean canView = canViewTask(userId, task);

        if (!canManage && !canView) {
            throw new ResourceNotFoundException("Bạn không có quyền xem thông tin chia sẻ của lịch trình này.");
        }

        Optional<ChiaSeLich> myShare = scheduleShareRepository.findByTaskIdAndInviteeId(taskId, userId);
        NguoiDung owner = userRepository.findById(task.getUserId()).orElse(null);
        List<ChiaSeLich> shares = scheduleShareRepository.findByTaskIdOrderByCreatedAtDesc(taskId);
        if (!canManage) {
            shares = shares.stream()
                    .filter(s -> STATUS_ACCEPTED.equalsIgnoreCase(s.getStatus()) || Objects.equals(s.getInviteeId(), userId))
                    .collect(Collectors.toList());
        }
        List<ScheduleShareDto.ParticipantItem> participants = mapParticipants(shares);
        if (!canManage) {
            participants = participants.stream()
                    .map(p -> ScheduleShareDto.ParticipantItem.builder()
                            .shareId(p.getShareId())
                            .userId(p.getUserId())
                            .fullName(p.getFullName())
                            .email(p.getEmail())
                            .avatarUrl(p.getAvatarUrl())
                            .permission(p.getPermission())
                            .status(p.getStatus())
                            .message(Objects.equals(p.getUserId(), userId) ? p.getMessage() : null)
                            .isOwner(p.isOwner())
                            .createdAt(p.getCreatedAt())
                            .updatedAt(p.getUpdatedAt())
                            .build())
                    .collect(Collectors.toList());
        }

        String myPerm = "NONE";
        if (canManage) {
            myPerm = "OWNER";
        } else if (myShare.isPresent() && STATUS_ACCEPTED.equalsIgnoreCase(myShare.get().getStatus())) {
            myPerm = normalizePermission(myShare.get().getPermission());
        }

        return ScheduleShareDto.TaskShareDetailsResponse.builder()
                .taskId(task.getId())
                .taskTitle(task.getTitle())
                .ownerId(task.getUserId())
                .ownerName(owner != null ? owner.getFullName() : "Chủ sở hữu")
                .ownerEmail(owner != null ? owner.getEmail() : null)
                .ownerAvatarUrl(owner != null ? owner.getAvatarUrl() : null)
                .shareCode(canManage ? task.getShareCode() : null)
                .shareLinkPermission(task.getShareLinkPermission() != null ? task.getShareLinkPermission() : PERM_VIEWER)
                .canManage(canManage)
                .myPermission(myPerm)
                .participants(participants)
                .build();
    }

    @Transactional
    public ScheduleShareDto.ParticipantItem inviteByEmail(Long userId, Long taskId, ScheduleShareDto.InviteByEmailRequest req) {
        CongViec task = taskRepository.findById(taskId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy lịch trình #" + taskId));
        if (!canManageSchedule(userId, task)) {
            throw new IllegalArgumentException("Chỉ chủ sở hữu hoặc quản trị viên mới có quyền mời người khác vào lịch trình này.");
        }

        String normalizedEmail = req.getEmail() != null ? req.getEmail().trim().toLowerCase() : "";
        NguoiDung invitee = userRepository.findByEmailIgnoreCase(normalizedEmail)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy tài khoản SmartTask với email \"" + normalizedEmail + "\"."));

        if (Boolean.FALSE.equals(invitee.getIsActive())) {
            throw new IllegalArgumentException("Tài khoản \"" + normalizedEmail + "\" hiện đang bị khóa hoặc chưa kích hoạt.");
        }
        if (Objects.equals(invitee.getId(), task.getUserId()) || Objects.equals(invitee.getId(), userId)) {
            throw new IllegalArgumentException("Không thể gửi lời mời cho chính bạn hoặc chủ sở hữu lịch trình.");
        }

        String permission = normalizePermission(req.getPermission());
        String cleanMessage = req.getMessage() != null && !req.getMessage().isBlank() ? req.getMessage().trim() : null;
        NguoiDung inviter = userRepository.findById(userId).orElse(null);

        ChiaSeLich existing = scheduleShareRepository.findByTaskIdAndInviteeId(taskId, invitee.getId()).orElse(null);
        ChiaSeLich saved;
        boolean shouldSendInviteNotification = true;

        if (existing != null) {
            if (STATUS_ACCEPTED.equalsIgnoreCase(existing.getStatus())) {
                boolean permChanged = !Objects.equals(existing.getPermission(), permission);
                existing.setPermission(permission);
                if (cleanMessage != null) {
                    existing.setMessage(cleanMessage);
                }
                existing.setUpdatedAt(OffsetDateTime.now());
                saved = scheduleShareRepository.save(existing);
                shouldSendInviteNotification = false;
                if (permChanged) {
                    String inviterName = inviter != null ? inviter.getFullName() : "Ai đó";
                    createNotification(
                            invitee.getId(),
                            task.getId(),
                            "schedule_share",
                            "Cập nhật quyền lịch trình: " + task.getTitle(),
                            inviterName + " đã cập nhật quyền của bạn thành " + formatPermVi(permission) + "."
                    );
                }
            } else {
                existing.setInviterId(userId);
                existing.setPermission(permission);
                existing.setStatus(STATUS_PENDING);
                existing.setMessage(cleanMessage);
                existing.setUpdatedAt(OffsetDateTime.now());
                saved = scheduleShareRepository.save(existing);
            }
        } else {
            ChiaSeLich created = ChiaSeLich.builder()
                    .taskId(taskId)
                    .inviterId(userId)
                    .inviteeId(invitee.getId())
                    .permission(permission)
                    .status(STATUS_PENDING)
                    .message(cleanMessage)
                    .createdAt(OffsetDateTime.now())
                    .updatedAt(OffsetDateTime.now())
                    .build();
            saved = scheduleShareRepository.save(created);
        }

        if (shouldSendInviteNotification) {
            String inviterName = inviter != null ? inviter.getFullName() : "Một người dùng";
            String msgSuffix = cleanMessage != null ? " — Lời nhắn: \"" + cleanMessage + "\"" : "";
            createNotification(
                    invitee.getId(),
                    task.getId(),
                    "schedule_invite",
                    "Lời mời tham gia lịch trình: " + task.getTitle(),
                    inviterName + " mời bạn tham gia lịch trình \"" + task.getTitle() + "\" với quyền " + formatPermVi(permission) + msgSuffix
            );
        }

        return mapParticipant(saved, invitee, false);
    }

    @Transactional
    public ScheduleShareDto.ParticipantItem updatePermission(Long userId, Long taskId, Long shareId, ScheduleShareDto.UpdatePermissionRequest req) {
        CongViec task = taskRepository.findById(taskId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy lịch trình #" + taskId));
        if (!canManageSchedule(userId, task)) {
            throw new IllegalArgumentException("Bạn không có quyền thay đổi phân quyền của lịch trình này.");
        }

        ChiaSeLich share = scheduleShareRepository.findById(shareId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy lời mời chia sẻ #" + shareId));
        if (!Objects.equals(share.getTaskId(), taskId)) {
            throw new IllegalArgumentException("Lời mời chia sẻ không thuộc lịch trình này.");
        }

        String nextPerm = normalizePermission(req.getPermission());
        boolean changed = !Objects.equals(share.getPermission(), nextPerm);
        share.setPermission(nextPerm);
        share.setUpdatedAt(OffsetDateTime.now());
        ChiaSeLich saved = scheduleShareRepository.save(share);

        if (changed && STATUS_ACCEPTED.equalsIgnoreCase(saved.getStatus())) {
            NguoiDung actor = userRepository.findById(userId).orElse(null);
            String actorName = actor != null ? actor.getFullName() : "Chủ sở hữu";
            createNotification(
                    saved.getInviteeId(),
                    task.getId(),
                    "schedule_share",
                    "Cập nhật quyền lịch trình: " + task.getTitle(),
                    actorName + " đã đổi quyền của bạn sang " + formatPermVi(nextPerm) + "."
            );
        }

        NguoiDung invitee = userRepository.findById(saved.getInviteeId()).orElse(null);
        return mapParticipant(saved, invitee, false);
    }

    @Transactional
    public void removeShare(Long userId, Long taskId, Long shareId) {
        CongViec task = taskRepository.findById(taskId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy lịch trình #" + taskId));
        ChiaSeLich share = scheduleShareRepository.findById(shareId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy lời mời chia sẻ #" + shareId));
        if (!Objects.equals(share.getTaskId(), taskId)) {
            throw new IllegalArgumentException("Lời mời chia sẻ không thuộc lịch trình này.");
        }

        boolean isManager = canManageSchedule(userId, task);
        boolean isSelf = Objects.equals(share.getInviteeId(), userId);
        if (!isManager && !isSelf) {
            throw new IllegalArgumentException("Bạn không có quyền xóa người tham gia này.");
        }

        scheduleShareRepository.delete(share);

        NguoiDung actor = userRepository.findById(userId).orElse(null);
        String actorName = actor != null ? actor.getFullName() : "Người dùng";

        if (isSelf && STATUS_ACCEPTED.equalsIgnoreCase(share.getStatus())) {
            createNotification(
                    task.getUserId(),
                    task.getId(),
                    "schedule_share",
                    "Thành viên rời lịch trình: " + task.getTitle(),
                    actorName + " đã rời khỏi lịch trình \"" + task.getTitle() + "\"."
            );
        } else if (isManager && !isSelf && STATUS_ACCEPTED.equalsIgnoreCase(share.getStatus())) {
            createNotification(
                    share.getInviteeId(),
                    null,
                    "schedule_share",
                    "Đã kết thúc chia sẻ: " + task.getTitle(),
                    actorName + " đã gỡ bạn khỏi lịch trình \"" + task.getTitle() + "\"."
            );
        }
    }

    @Transactional
    public void leaveSharedTask(Long userId, Long taskId) {
        ChiaSeLich share = scheduleShareRepository.findByTaskIdAndInviteeId(taskId, userId)
                .orElseThrow(() -> new ResourceNotFoundException("Bạn không phải là người tham gia của lịch trình này."));
        removeShare(userId, taskId, share.getId());
    }

    @Transactional
    public ScheduleShareDto.TaskShareDetailsResponse configureShareLink(Long userId, Long taskId, ScheduleShareDto.ShareLinkConfigRequest req) {
        CongViec task = taskRepository.findById(taskId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy lịch trình #" + taskId));
        if (!canManageSchedule(userId, task)) {
            throw new IllegalArgumentException("Bạn không có quyền cấu hình liên kết chia sẻ cho lịch trình này.");
        }

        if (req == null || !Boolean.TRUE.equals(req.getEnabled())) {
            task.setShareCode(null);
            if (task.getShareLinkPermission() == null || task.getShareLinkPermission().isBlank()) {
                task.setShareLinkPermission(PERM_VIEWER);
            }
        } else {
            if (Boolean.TRUE.equals(req.getRegenerate()) || task.getShareCode() == null || task.getShareCode().isBlank()) {
                task.setShareCode(generateUniqueShareCode());
            }
            if (req.getPermission() != null && !req.getPermission().isBlank()) {
                task.setShareLinkPermission(normalizePermission(req.getPermission()));
            } else if (task.getShareLinkPermission() == null || task.getShareLinkPermission().isBlank()) {
                task.setShareLinkPermission(PERM_VIEWER);
            }
        }
        task.setUpdatedAt(OffsetDateTime.now());
        taskRepository.save(task);
        return getTaskShareDetails(userId, taskId);
    }

    @Transactional(readOnly = true)
    public ScheduleShareDto.ShareLinkPreviewResponse previewShareLink(Long userId, String shareCode) {
        String cleanCode = shareCode != null ? shareCode.trim().toUpperCase() : "";
        if (cleanCode.isEmpty()) {
            throw new IllegalArgumentException("Mã chia sẻ không hợp lệ.");
        }
        CongViec task = taskRepository.findByShareCode(cleanCode)
                .orElseThrow(() -> new ResourceNotFoundException("Liên kết chia sẻ lịch trình không tồn tại hoặc đã bị chủ sở hữu tắt."));

        NguoiDung owner = userRepository.findById(task.getUserId()).orElse(null);
        KhoiThoiGian block = findTaskBlock(task);
        long acceptedCount = scheduleShareRepository.countByTaskIdAndStatus(task.getId(), STATUS_ACCEPTED);
        ChiaSeLich existing = scheduleShareRepository.findByTaskIdAndInviteeId(task.getId(), userId).orElse(null);

        boolean isOwner = Objects.equals(task.getUserId(), userId);
        boolean alreadyJoined = isOwner || (existing != null && STATUS_ACCEPTED.equalsIgnoreCase(existing.getStatus()));

        return ScheduleShareDto.ShareLinkPreviewResponse.builder()
                .shareCode(task.getShareCode())
                .taskId(task.getId())
                .taskTitle(task.getTitle())
                .description(task.getDescription())
                .startTime(block != null ? block.getStartTime() : task.getFixedStartTime())
                .endTime(block != null ? block.getEndTime() : task.getFixedEndTime())
                .deadline(task.getDueDate())
                .priority(task.getPriority())
                .status(task.getStatus())
                .locationName(task.getLocationName())
                .ownerName(owner != null ? owner.getFullName() : "Chủ sở hữu")
                .ownerEmail(owner != null ? owner.getEmail() : null)
                .ownerAvatarUrl(owner != null ? owner.getAvatarUrl() : null)
                .shareLinkPermission(task.getShareLinkPermission() != null ? task.getShareLinkPermission() : PERM_VIEWER)
                .participantCount((int) acceptedCount + 1)
                .alreadyJoined(alreadyJoined)
                .isOwner(isOwner)
                .myStatus(existing != null ? existing.getStatus() : null)
                .myPermission(isOwner ? "OWNER" : (existing != null ? existing.getPermission() : null))
                .build();
    }

    @Transactional
    public ScheduleShareDto.ScheduleInvitationItem joinByShareLink(Long userId, String shareCode) {
        String cleanCode = shareCode != null ? shareCode.trim().toUpperCase() : "";
        if (cleanCode.isEmpty()) {
            throw new IllegalArgumentException("Mã chia sẻ không hợp lệ.");
        }
        CongViec task = taskRepository.findByShareCode(cleanCode)
                .orElseThrow(() -> new ResourceNotFoundException("Liên kết chia sẻ lịch trình không tồn tại hoặc đã bị tắt."));

        if (Objects.equals(task.getUserId(), userId)) {
            throw new IllegalArgumentException("Bạn đã là chủ sở hữu của lịch trình này.");
        }

        String linkPerm = normalizePermission(task.getShareLinkPermission());
        ChiaSeLich share = scheduleShareRepository.findByTaskIdAndInviteeId(task.getId(), userId).orElse(null);
        boolean newlyJoined = share == null || !STATUS_ACCEPTED.equalsIgnoreCase(share.getStatus());

        if (share == null) {
            share = ChiaSeLich.builder()
                    .taskId(task.getId())
                    .inviterId(task.getUserId())
                    .inviteeId(userId)
                    .permission(linkPerm)
                    .status(STATUS_ACCEPTED)
                    .createdAt(OffsetDateTime.now())
                    .updatedAt(OffsetDateTime.now())
                    .build();
        } else {
            if (PERM_EDITOR.equalsIgnoreCase(linkPerm) || !STATUS_ACCEPTED.equalsIgnoreCase(share.getStatus())) {
                share.setPermission(PERM_EDITOR.equalsIgnoreCase(share.getPermission()) && STATUS_ACCEPTED.equalsIgnoreCase(share.getStatus())
                        ? PERM_EDITOR
                        : linkPerm);
            }
            share.setStatus(STATUS_ACCEPTED);
            share.setUpdatedAt(OffsetDateTime.now());
        }
        ChiaSeLich saved = scheduleShareRepository.save(share);

        if (newlyJoined) {
            NguoiDung joiner = userRepository.findById(userId).orElse(null);
            String joinerName = joiner != null ? joiner.getFullName() : "Một người dùng";
            createNotification(
                    task.getUserId(),
                    task.getId(),
                    "schedule_share",
                    "Người tham gia mới: " + task.getTitle(),
                    joinerName + " đã tham gia lịch trình \"" + task.getTitle() + "\" qua liên kết chia sẻ."
            );
        }

        return mapInvitationItem(saved, task);
    }

    @Transactional(readOnly = true)
    public List<ScheduleShareDto.ScheduleInvitationItem> getIncomingInvitations(Long userId, String statusFilter) {
        List<ChiaSeLich> shares = (statusFilter != null && !statusFilter.isBlank() && !"ALL".equalsIgnoreCase(statusFilter))
                ? scheduleShareRepository.findByInviteeIdAndStatusOrderByCreatedAtDesc(userId, statusFilter.trim().toUpperCase())
                : scheduleShareRepository.findByInviteeIdOrderByCreatedAtDesc(userId);

        if (shares.isEmpty()) {
            return Collections.emptyList();
        }

        Set<Long> taskIds = shares.stream().map(ChiaSeLich::getTaskId).collect(Collectors.toSet());
        Map<Long, CongViec> taskMap = taskRepository.findAllById(taskIds).stream()
                .collect(Collectors.toMap(CongViec::getId, t -> t));

        Map<Long, KhoiThoiGian> blockByTaskId = new HashMap<>();
        if (!taskIds.isEmpty()) {
            for (KhoiThoiGian b : timeBlockRepository.findByTaskIdIn(new ArrayList<>(taskIds))) {
                if (b.getTaskId() != null) {
                    blockByTaskId.putIfAbsent(b.getTaskId(), b);
                }
            }
        }

        Set<Long> inviterIds = shares.stream().map(ChiaSeLich::getInviterId).collect(Collectors.toSet());
        Map<Long, NguoiDung> userMap = userRepository.findAllById(inviterIds).stream()
                .collect(Collectors.toMap(NguoiDung::getId, u -> u));

        List<ScheduleShareDto.ScheduleInvitationItem> result = new ArrayList<>();
        for (ChiaSeLich share : shares) {
            CongViec task = taskMap.get(share.getTaskId());
            if (task == null) continue;
            result.add(mapInvitationItem(share, task, userMap.get(share.getInviterId()), blockByTaskId.get(task.getId())));
        }
        return result;
    }

    @Transactional(readOnly = true)
    public ScheduleShareDto.PendingInvitationCountResponse getPendingInvitationCount(Long userId) {
        return ScheduleShareDto.PendingInvitationCountResponse.builder()
                .pendingCount(scheduleShareRepository.countByInviteeIdAndStatus(userId, STATUS_PENDING))
                .build();
    }

    @Transactional
    public ScheduleShareDto.ScheduleInvitationItem respondToInvitation(Long userId, Long shareId, boolean accept) {
        ChiaSeLich share = scheduleShareRepository.findById(shareId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy lời mời lịch trình #" + shareId));

        if (!Objects.equals(share.getInviteeId(), userId)) {
            throw new IllegalArgumentException("Bạn không có quyền phản hồi lời mời này.");
        }

        CongViec task = taskRepository.findById(share.getTaskId())
                .orElseThrow(() -> new ResourceNotFoundException("Lịch trình không còn tồn tại."));

        share.setStatus(accept ? STATUS_ACCEPTED : STATUS_DECLINED);
        share.setUpdatedAt(OffsetDateTime.now());
        ChiaSeLich saved = scheduleShareRepository.save(share);

        NguoiDung invitee = userRepository.findById(userId).orElse(null);
        String inviteeName = invitee != null ? invitee.getFullName() : "Người được mời";
        createNotification(
                share.getInviterId(),
                task.getId(),
                "schedule_share",
                (accept ? "Đã chấp nhận lịch trình: " : "Đã từ chối lịch trình: ") + task.getTitle(),
                inviteeName + (accept ? " đã chấp nhận tham gia lịch trình \"" : " đã từ chối lời mời lịch trình \"") + task.getTitle() + "\"."
        );

        return mapInvitationItem(saved, task);
    }

    public boolean canManageSchedule(Long userId, CongViec task) {
        if (task.getWorkspaceId() != null) {
            KhongGianLamViec ws = workspaceRepository.findById(task.getWorkspaceId()).orElse(null);
            if (ws != null && "TEAM".equalsIgnoreCase(ws.getWorkspaceType())) {
                if (Objects.equals(ws.getUserId(), userId)) {
                    return true;
                }
                return teamMemberRepository.findByWorkspaceIdAndUserId(ws.getId(), userId)
                        .map(m -> "OWNER".equalsIgnoreCase(m.getRole()) || "ADMIN".equalsIgnoreCase(m.getRole()))
                        .orElse(false);
            }
        }
        return Objects.equals(task.getUserId(), userId);
    }

    public boolean canEditTask(Long userId, CongViec task) {
        if (canManageSchedule(userId, task)) {
            return true;
        }
        if (task.getWorkspaceId() != null) {
            KhongGianLamViec ws = workspaceRepository.findById(task.getWorkspaceId()).orElse(null);
            if (ws != null && "TEAM".equalsIgnoreCase(ws.getWorkspaceType())) {
                return Objects.equals(ws.getUserId(), userId)
                        || teamMemberRepository.existsByWorkspaceIdAndUserId(ws.getId(), userId);
            }
        }
        return scheduleShareRepository.findByTaskIdAndInviteeId(task.getId(), userId)
                .map(s -> STATUS_ACCEPTED.equalsIgnoreCase(s.getStatus()) && PERM_EDITOR.equalsIgnoreCase(s.getPermission()))
                .orElse(false);
    }

    public boolean canViewTask(Long userId, CongViec task) {
        if (canEditTask(userId, task)) {
            return true;
        }
        return scheduleShareRepository.findByTaskIdAndInviteeId(task.getId(), userId)
                .map(s -> STATUS_ACCEPTED.equalsIgnoreCase(s.getStatus()))
                .orElse(false);
    }

    private List<ScheduleShareDto.ParticipantItem> mapParticipants(List<ChiaSeLich> shares) {
        if (shares.isEmpty()) return Collections.emptyList();
        Set<Long> userIds = shares.stream().map(ChiaSeLich::getInviteeId).collect(Collectors.toSet());
        Map<Long, NguoiDung> userMap = userRepository.findAllById(userIds).stream()
                .collect(Collectors.toMap(NguoiDung::getId, u -> u));
        return shares.stream()
                .map(s -> mapParticipant(s, userMap.get(s.getInviteeId()), false))
                .collect(Collectors.toList());
    }

    private ScheduleShareDto.ParticipantItem mapParticipant(ChiaSeLich s, NguoiDung u, boolean isOwner) {
        return ScheduleShareDto.ParticipantItem.builder()
                .shareId(s.getId())
                .userId(s.getInviteeId())
                .fullName(u != null ? u.getFullName() : "Người dùng #" + s.getInviteeId())
                .email(u != null ? u.getEmail() : null)
                .avatarUrl(u != null ? u.getAvatarUrl() : null)
                .permission(normalizePermission(s.getPermission()))
                .status(s.getStatus())
                .message(s.getMessage())
                .isOwner(isOwner)
                .createdAt(s.getCreatedAt())
                .updatedAt(s.getUpdatedAt())
                .build();
    }

    private ScheduleShareDto.ScheduleInvitationItem mapInvitationItem(ChiaSeLich share, CongViec task) {
        NguoiDung inviter = userRepository.findById(share.getInviterId()).orElse(null);
        return mapInvitationItem(share, task, inviter, findTaskBlock(task));
    }

    private ScheduleShareDto.ScheduleInvitationItem mapInvitationItem(
            ChiaSeLich share, CongViec task, NguoiDung inviter, KhoiThoiGian block) {
        return ScheduleShareDto.ScheduleInvitationItem.builder()
                .shareId(share.getId())
                .taskId(task.getId())
                .taskTitle(task.getTitle())
                .description(task.getDescription())
                .startTime(block != null ? block.getStartTime() : task.getFixedStartTime())
                .endTime(block != null ? block.getEndTime() : task.getFixedEndTime())
                .deadline(task.getDueDate())
                .priority(task.getPriority())
                .status(share.getStatus())
                .permission(normalizePermission(share.getPermission()))
                .message(share.getMessage())
                .locationName(task.getLocationName())
                .inviterId(share.getInviterId())
                .inviterName(inviter != null ? inviter.getFullName() : "Người dùng")
                .inviterEmail(inviter != null ? inviter.getEmail() : null)
                .inviterAvatarUrl(inviter != null ? inviter.getAvatarUrl() : null)
                .createdAt(share.getCreatedAt())
                .updatedAt(share.getUpdatedAt())
                .build();
    }

    private KhoiThoiGian findTaskBlock(CongViec task) {
        if (task == null || task.getId() == null) return null;
        return timeBlockRepository.findFirstByTaskId(task.getId())
                .orElseGet(() -> timeBlockRepository.findByUserId(task.getUserId()).stream()
                        .filter(b -> Objects.equals(b.getTaskId(), task.getId()))
                        .findFirst()
                        .orElse(null));
    }

    private String normalizePermission(String perm) {
        if (perm != null && PERM_EDITOR.equalsIgnoreCase(perm.trim())) {
            return PERM_EDITOR;
        }
        return PERM_VIEWER;
    }

    private String formatPermVi(String perm) {
        return PERM_EDITOR.equalsIgnoreCase(perm) ? "Chỉnh sửa" : "Chỉ xem";
    }

    private String generateUniqueShareCode() {
        for (int i = 0; i < 10; i++) {
            String candidate = "SCH-" + UUID.randomUUID().toString().replace("-", "").substring(0, 8).toUpperCase();
            if (taskRepository.findByShareCode(candidate).isEmpty()) {
                return candidate;
            }
        }
        return "SCH-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12).toUpperCase();
    }

    private void createNotification(Long recipientId, Long taskId, String type, String title, String content) {
        if (recipientId == null || title == null || title.isBlank()) return;
        String safeTitle = title.length() > 250 ? title.substring(0, 250) : title;
        ThongBao tb = ThongBao.builder()
                .userId(recipientId)
                .taskId(taskId)
                .type(type)
                .title(safeTitle)
                .message(content)
                .isRead(false)
                .isDeleted(false)
                .createdAt(OffsetDateTime.now())
                .updatedAt(OffsetDateTime.now())
                .build();
        notificationRepository.save(tb);
        if (realtimeEventService != null) {
            realtimeEventService.publishToUser(recipientId, "NOTIFICATIONS", "CREATED", taskId, null);
            realtimeEventService.publishToUser(recipientId, "SHARES", "UPDATED", taskId, null);
        }
    }
}
