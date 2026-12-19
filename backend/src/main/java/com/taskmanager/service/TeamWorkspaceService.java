package com.taskmanager.service;

import com.taskmanager.dto.TeamWorkspaceDto;
import com.taskmanager.entity.CongViec;
import com.taskmanager.entity.CongViecCon;
import com.taskmanager.entity.KhoiThoiGian;
import com.taskmanager.entity.KhongGianLamViec;
import com.taskmanager.entity.NguoiDung;
import com.taskmanager.entity.ThanhVienNhom;
import com.taskmanager.entity.ThongBao;
import com.taskmanager.exception.ResourceNotFoundException;
import com.taskmanager.realtime.RealtimeEventService;
import com.taskmanager.repository.CategoryRepository;
import com.taskmanager.repository.NotificationRepository;
import com.taskmanager.repository.ScheduleShareRepository;
import com.taskmanager.repository.SubtaskRepository;
import com.taskmanager.repository.TaskRepository;
import com.taskmanager.repository.TeamMemberRepository;
import com.taskmanager.repository.TimeBlockRepository;
import com.taskmanager.repository.UserRepository;
import com.taskmanager.repository.WorkspaceRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.text.Normalizer;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.*;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class TeamWorkspaceService {

    private static final Set<String> VALID_ISSUE_TYPES = Set.of("TASK", "STORY", "BUG", "MEETING");
    private static final Set<String> VALID_BOARD_STATUSES = Set.of("BACKLOG", "TODO", "IN_PROGRESS", "IN_REVIEW",
            "DONE", "ARCHIVED");
    private static final Set<String> VALID_PRIORITIES = Set.of("LOW", "MEDIUM", "HIGH", "URGENT");
    private static final Set<String> VALID_MEMBER_ROLES = Set.of("ADMIN", "MEMBER");

    private final WorkspaceRepository workspaceRepository;
    private final TeamMemberRepository teamMemberRepository;
    private final TaskRepository taskRepository;
    private final TimeBlockRepository timeBlockRepository;
    private final SubtaskRepository subtaskRepository;
    private final ScheduleShareRepository scheduleShareRepository;
    private final NotificationRepository notificationRepository;
    private final CategoryRepository categoryRepository;
    private final UserRepository userRepository;

    @Autowired(required = false)
    private RealtimeEventService realtimeEventService;

    @Transactional(readOnly = true)
    public List<TeamWorkspaceDto.WorkspaceSummary> getMyTeamWorkspaces(Long userId) {
        List<ThanhVienNhom> memberships = teamMemberRepository.findByUserIdOrderByIdAsc(userId);
        Set<Long> wsIds = new LinkedHashSet<>();
        Map<Long, String> myRoleByWs = new HashMap<>();
        for (ThanhVienNhom m : memberships) {
            wsIds.add(m.getWorkspaceId());
            myRoleByWs.put(m.getWorkspaceId(), m.getRole());
        }

        // Also include any TEAM workspace owned by this user even if membership row
        // wasn't seeded yet
        List<KhongGianLamViec> ownedTeams = workspaceRepository.findByUserIdAndWorkspaceTypeOrderByIdAsc(userId,
                "TEAM");
        for (KhongGianLamViec ws : ownedTeams) {
            wsIds.add(ws.getId());
            myRoleByWs.put(ws.getId(), "OWNER");
        }

        if (wsIds.isEmpty()) {
            return List.of();
        }

        List<KhongGianLamViec> workspaces = workspaceRepository.findByIdInAndWorkspaceTypeOrderByIdAsc(
                new ArrayList<>(wsIds), "TEAM");
        if (workspaces.isEmpty()) {
            return List.of();
        }

        // Batch-fetch thành viên, tài khoản & công việc trong 3 truy vấn cố định + lập chỉ mục HashMap (zero N+1)
        List<Long> resolvedWsIds = workspaces.stream().map(KhongGianLamViec::getId).toList();
        Map<Long, List<ThanhVienNhom>> membersByWs = new HashMap<>(resolvedWsIds.size() * 2);
        Set<Long> allUserIds = new LinkedHashSet<>();
        for (KhongGianLamViec ws : workspaces) {
            if (ws.getUserId() != null) {
                allUserIds.add(ws.getUserId());
            }
        }
        for (ThanhVienNhom row : teamMemberRepository.findByWorkspaceIdInOrderByIdAsc(resolvedWsIds)) {
            membersByWs.computeIfAbsent(row.getWorkspaceId(), ignored -> new ArrayList<>()).add(row);
            if (row.getUserId() != null) {
                allUserIds.add(row.getUserId());
            }
        }

        Map<Long, NguoiDung> userById = allUserIds.isEmpty()
                ? Map.of()
                : userRepository.findAllById(allUserIds).stream()
                        .collect(Collectors.toMap(NguoiDung::getId, u -> u, (a, b) -> a));

        Map<Long, List<CongViec>> issuesByWs = new HashMap<>(resolvedWsIds.size() * 2);
        for (CongViec issue : taskRepository.findByWorkspaceIdInOrderByIdDesc(resolvedWsIds)) {
            if (issue.getWorkspaceId() != null) {
                issuesByWs.computeIfAbsent(issue.getWorkspaceId(), ignored -> new ArrayList<>()).add(issue);
            }
        }

        List<TeamWorkspaceDto.WorkspaceSummary> result = new ArrayList<>(workspaces.size());
        for (KhongGianLamViec ws : workspaces) {
            List<TeamWorkspaceDto.MemberInfo> memberInfos = buildMemberInfosFromPreloaded(
                    ws.getUserId(),
                    membersByWs.getOrDefault(ws.getId(), List.of()),
                    userById);
            List<CongViec> wsIssues = issuesByWs.getOrDefault(ws.getId(), List.of());
            result.add(assembleWorkspaceSummary(
                    ws, myRoleByWs.getOrDefault(ws.getId(), "MEMBER"), memberInfos, wsIssues));
        }
        return result;
    }

    @Transactional
    public TeamWorkspaceDto.WorkspaceSummary createTeamWorkspace(
            Long userId,
            TeamWorkspaceDto.CreateWorkspaceRequest req) {
        if (req == null || req.name() == null || req.name().trim().isEmpty()) {
            throw new IllegalArgumentException("Tên không gian nhóm không được để trống.");
        }
        String name = req.name().trim();
        if (name.length() > 100) {
            throw new IllegalArgumentException("Tên không gian nhóm không được vượt quá 100 ký tự.");
        }

        String key = buildProjectKey(req.projectKey(), name);
        String desc = req.description() != null && !req.description().trim().isEmpty()
                ? req.description().trim()
                : null;
        if (desc != null && desc.length() > 500) {
            throw new IllegalArgumentException("Mô tả không gian nhóm không được vượt quá 500 ký tự.");
        }

        KhongGianLamViec saved = workspaceRepository.save(KhongGianLamViec.builder()
                .userId(userId)
                .name(name)
                .workspaceType("TEAM")
                .projectKey(key)
                .description(desc)
                .isDefault(false)
                .createdAt(OffsetDateTime.now())
                .updatedAt(OffsetDateTime.now())
                .build());

        teamMemberRepository.save(ThanhVienNhom.builder()
                .workspaceId(saved.getId())
                .userId(userId)
                .role("OWNER")
                .joinedAt(OffsetDateTime.now())
                .build());

        return toWorkspaceSummary(saved, "OWNER");
    }

    @Transactional
    public TeamWorkspaceDto.WorkspaceSummary updateTeamWorkspace(
            Long userId,
            Long workspaceId,
            TeamWorkspaceDto.UpdateWorkspaceRequest req) {
        KhongGianLamViec ws = requireTeamWorkspace(workspaceId);
        String myRole = requireAdminOrOwner(workspaceId, userId, ws);
        if (req == null) {
            throw new IllegalArgumentException("Dữ liệu cập nhật không gian nhóm không hợp lệ.");
        }

        if (req.name() != null && !req.name().trim().isEmpty()) {
            String trimmed = req.name().trim();
            if (trimmed.length() > 100) {
                throw new IllegalArgumentException("Tên không gian nhóm tối đa 100 ký tự.");
            }
            ws.setName(trimmed);
        }
        if (req.projectKey() != null && !req.projectKey().trim().isEmpty()) {
            ws.setProjectKey(buildProjectKey(req.projectKey(), ws.getName()));
        }
        if (req.description() != null) {
            String trimmedDesc = req.description().trim();
            if (trimmedDesc.length() > 500) {
                throw new IllegalArgumentException("Mô tả không gian nhóm không được vượt quá 500 ký tự.");
            }
            ws.setDescription(trimmedDesc.isEmpty() ? null : trimmedDesc);
        }
        ws.setUpdatedAt(OffsetDateTime.now());
        KhongGianLamViec saved = workspaceRepository.save(ws);
        return toWorkspaceSummary(saved, myRole);
    }

    @Transactional
    public void deleteTeamWorkspace(Long userId, Long workspaceId) {
        KhongGianLamViec ws = requireTeamWorkspace(workspaceId);
        String myRole = resolveMyRole(workspaceId, userId, ws);
        if (!"OWNER".equals(myRole)) {
            throw new IllegalArgumentException("Chỉ Trưởng nhóm (Owner) mới có quyền xóa không gian nhóm này.");
        }

        List<Long> affectedMemberIds = teamMemberRepository.findByWorkspaceIdOrderByIdAsc(workspaceId).stream()
                .map(ThanhVienNhom::getUserId)
                .filter(Objects::nonNull)
                .collect(Collectors.toCollection(ArrayList::new));
        if (ws.getUserId() != null)
            affectedMemberIds.add(ws.getUserId());

        List<CongViec> tasks = taskRepository.findByWorkspaceIdOrderByIdDesc(workspaceId);
        for (CongViec t : tasks) {
            notificationRepository.detachTaskReferences(t.getId());
            scheduleShareRepository.deleteByTaskId(t.getId());
            subtaskRepository.deleteByTaskId(t.getId());
            timeBlockRepository.deleteByTaskId(t.getId());
        }
        taskRepository.deleteAll(tasks);
        categoryRepository.deleteByWorkspaceId(workspaceId);
        teamMemberRepository.deleteByWorkspaceId(workspaceId);
        workspaceRepository.delete(ws);

        if (realtimeEventService != null) {
            realtimeEventService.publishToUsers(affectedMemberIds, "TEAM", "DELETED", workspaceId, workspaceId);
        }
    }

    @Transactional(readOnly = true)
    public List<TeamWorkspaceDto.MemberInfo> getMembers(Long userId, Long workspaceId) {
        KhongGianLamViec ws = requireTeamWorkspace(workspaceId);
        requireMember(workspaceId, userId, ws);
        return buildMemberInfos(workspaceId, ws.getUserId());
    }

    @Transactional
    public TeamWorkspaceDto.MemberInfo inviteMember(
            Long userId,
            Long workspaceId,
            TeamWorkspaceDto.InviteMemberRequest req) {
        KhongGianLamViec ws = requireTeamWorkspace(workspaceId);
        String callerRole = requireAdminOrOwner(workspaceId, userId, ws);

        if (req == null || req.email() == null || req.email().trim().isEmpty()) {
            throw new IllegalArgumentException("Vui lòng nhập email thành viên cần mời.");
        }
        String email = req.email().trim().toLowerCase(Locale.ROOT);
        NguoiDung targetUser = userRepository.findByEmailIgnoreCase(email)
                .orElseThrow(
                        () -> new ResourceNotFoundException("Không tìm thấy tài khoản SmartTask với email: " + email));

        if (Boolean.FALSE.equals(targetUser.getIsActive())) {
            throw new IllegalArgumentException("Tài khoản này hiện đang bị vô hiệu hóa và không thể thêm vào nhóm.");
        }

        if (teamMemberRepository.existsByWorkspaceIdAndUserId(workspaceId, targetUser.getId())
                || Objects.equals(ws.getUserId(), targetUser.getId())) {
            throw new IllegalArgumentException("Người dùng này đã là thành viên trong nhóm.");
        }

        String role = req.role() != null ? req.role().trim().toUpperCase(Locale.ROOT) : "MEMBER";
        if (!VALID_MEMBER_ROLES.contains(role)) {
            role = "MEMBER";
        }
        if ("ADMIN".equals(role) && !"OWNER".equals(callerRole)) {
            throw new IllegalArgumentException(
                    "Chỉ Trưởng nhóm (Owner) mới có quyền mời thành viên với vai trò Phó nhóm.");
        }

        ThanhVienNhom saved = teamMemberRepository.save(ThanhVienNhom.builder()
                .workspaceId(workspaceId)
                .userId(targetUser.getId())
                .role(role)
                .joinedAt(OffsetDateTime.now())
                .build());

        NguoiDung inviter = userRepository.findById(userId).orElse(null);
        String inviterName = inviter != null && inviter.getFullName() != null ? inviter.getFullName() : "Phó nhóm";
        createNotification(
                targetUser.getId(),
                null,
                "success",
                "Lời mời vào không gian nhóm: " + ws.getName(),
                inviterName + " đã thêm bạn vào dự án nhóm " + ws.getName()
                        + " (" + (ws.getProjectKey() != null ? ws.getProjectKey() : "TEAM") + ") với vai trò "
                        + ("ADMIN".equals(role) ? "Phó nhóm" : "Thành viên") + ".");

        return new TeamWorkspaceDto.MemberInfo(
                targetUser.getId(),
                targetUser.getFullName(),
                targetUser.getEmail(),
                targetUser.getAvatarUrl(),
                saved.getRole(),
                saved.getJoinedAt());
    }

    @Transactional
    public TeamWorkspaceDto.MemberInfo updateMemberRole(
            Long userId,
            Long workspaceId,
            Long memberUserId,
            TeamWorkspaceDto.UpdateMemberRoleRequest req) {
        KhongGianLamViec ws = requireTeamWorkspace(workspaceId);
        String callerRole = requireAdminOrOwner(workspaceId, userId, ws);

        if (Objects.equals(ws.getUserId(), memberUserId)) {
            throw new IllegalArgumentException("Không thể thay đổi vai trò của Trưởng nhóm (Owner).");
        }
        if (Objects.equals(userId, memberUserId)) {
            throw new IllegalArgumentException("Bạn không thể tự thay đổi vai trò của chính mình.");
        }
        if (!"OWNER".equals(callerRole)) {
            throw new IllegalArgumentException(
                    "Chỉ Trưởng nhóm (Owner) mới có quyền phân quyền Phó nhóm hoặc đổi vai trò thành viên.");
        }

        String role = req != null && req.role() != null ? req.role().trim().toUpperCase(Locale.ROOT) : "";
        if (!VALID_MEMBER_ROLES.contains(role)) {
            throw new IllegalArgumentException("Vai trò thành viên không hợp lệ (chỉ hỗ trợ ADMIN hoặc MEMBER).");
        }

        ThanhVienNhom membership = teamMemberRepository.findByWorkspaceIdAndUserId(workspaceId, memberUserId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy thành viên trong nhóm."));
        String previousRole = membership.getRole();
        membership.setRole(role);
        teamMemberRepository.save(membership);

        NguoiDung user = userRepository.findById(memberUserId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy người dùng."));

        if (!Objects.equals(previousRole, role)) {
            createNotification(
                    memberUserId,
                    null,
                    "reminder",
                    "Cập nhật vai trò trong nhóm " + ws.getName(),
                    "Vai trò của bạn trong không gian nhóm \"" + ws.getName() + "\" đã được cập nhật thành "
                            + ("ADMIN".equals(role) ? "Phó nhóm" : "Thành viên") + ".");
        }

        return new TeamWorkspaceDto.MemberInfo(
                user.getId(),
                user.getFullName(),
                user.getEmail(),
                user.getAvatarUrl(),
                membership.getRole(),
                membership.getJoinedAt());
    }

    @Transactional
    public void removeMember(Long userId, Long workspaceId, Long memberUserId) {
        KhongGianLamViec ws = requireTeamWorkspace(workspaceId);
        boolean isSelfLeave = Objects.equals(userId, memberUserId);
        boolean targetIsOwner = Objects.equals(ws.getUserId(), memberUserId);

        if (targetIsOwner && !isSelfLeave) {
            throw new IllegalArgumentException("Không thể gỡ Trưởng nhóm (Owner) khỏi nhóm.");
        }

        if (targetIsOwner) {
            // Owner leaving the workspace: promote next member if any, otherwise delete
            // empty workspace
            List<ThanhVienNhom> others = teamMemberRepository.findByWorkspaceIdOrderByIdAsc(workspaceId).stream()
                    .filter(m -> !Objects.equals(m.getUserId(), memberUserId))
                    .toList();
            if (others.isEmpty()) {
                deleteTeamWorkspace(userId, workspaceId);
                return;
            }
            ThanhVienNhom successor = others.stream()
                    .filter(m -> "ADMIN".equalsIgnoreCase(m.getRole()))
                    .findFirst()
                    .orElse(others.get(0));

            successor.setRole("OWNER");
            teamMemberRepository.save(successor);
            ws.setUserId(successor.getUserId());
            ws.setUpdatedAt(OffsetDateTime.now());
            workspaceRepository.save(ws);

            moveDepartingMemberTasksToBacklog(workspaceId, memberUserId, successor.getUserId());
            teamMemberRepository.deleteByWorkspaceIdAndUserId(workspaceId, memberUserId);
            if (realtimeEventService != null) {
                realtimeEventService.publishToUser(memberUserId, "TEAM", "UPDATED", workspaceId, workspaceId);
            }

            NguoiDung leaver = userRepository.findById(memberUserId).orElse(null);
            String leaverName = leaver != null && leaver.getFullName() != null ? leaver.getFullName()
                    : "Trưởng nhóm cũ";
            createNotification(
                    successor.getUserId(),
                    null,
                    "success",
                    "Bạn đã trở thành Trưởng nhóm " + ws.getName(),
                    leaverName + " đã rời khỏi nhóm \"" + ws.getName()
                            + "\". Quyền Trưởng nhóm đã được tự động chuyển cho bạn và các công việc cũ của họ đã về Backlog.");
            return;
        }

        ThanhVienNhom targetMembership = teamMemberRepository.findByWorkspaceIdAndUserId(workspaceId, memberUserId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy thành viên này trong nhóm."));

        if (!isSelfLeave) {
            String callerRole = requireAdminOrOwner(workspaceId, userId, ws);
            if ("ADMIN".equals(callerRole) && "ADMIN".equalsIgnoreCase(targetMembership.getRole())) {
                throw new IllegalArgumentException(
                        "Chỉ Trưởng nhóm (Owner) mới có quyền gỡ Quản trị viên khác khỏi nhóm.");
            }
        } else {
            requireMember(workspaceId, userId, ws);
        }

        moveDepartingMemberTasksToBacklog(workspaceId, memberUserId, ws.getUserId());
        teamMemberRepository.deleteByWorkspaceIdAndUserId(workspaceId, memberUserId);
        if (realtimeEventService != null) {
            realtimeEventService.publishToUser(memberUserId, "TEAM", "UPDATED", workspaceId, workspaceId);
        }

        if (isSelfLeave) {
            NguoiDung leaver = userRepository.findById(memberUserId).orElse(null);
            String leaverName = leaver != null && leaver.getFullName() != null ? leaver.getFullName()
                    : "Một thành viên";
            createNotification(
                    ws.getUserId(),
                    null,
                    "alert",
                    "Thành viên rời khỏi nhóm " + ws.getName(),
                    leaverName + " đã rời khỏi không gian nhóm \"" + ws.getName()
                            + "\". Các công việc đang giao cho họ đã được chuyển về Backlog.");
        } else {
            createNotification(
                    memberUserId,
                    null,
                    "alert",
                    "Bạn đã bị gỡ khỏi nhóm " + ws.getName(),
                    "Bạn không còn là thành viên của không gian nhóm \"" + ws.getName() + "\".");
        }
    }

    private void moveDepartingMemberTasksToBacklog(Long workspaceId, Long departingUserId, Long fallbackOwnerId) {
        List<CongViec> workspaceTasks = taskRepository.findByWorkspaceIdOrderByIdDesc(workspaceId);
        if (workspaceTasks.isEmpty()) {
            return;
        }
        OffsetDateTime now = OffsetDateTime.now();
        List<CongViec> modifiedTasks = new ArrayList<>();
        List<CongViec> tasksNeedingBlockCheck = new ArrayList<>();

        for (CongViec task : workspaceTasks) {
            boolean wasAssignee = Objects.equals(task.getAssigneeId(), departingUserId);
            boolean wasUnassignedCreator = task.getAssigneeId() == null
                    && Objects.equals(task.getUserId(), departingUserId);
            if (wasAssignee) {
                task.setAssigneeId(null);
                boolean isDone = isCompletedBoardStatus(task.getBoardStatus())
                        || "COMPLETED".equalsIgnoreCase(task.getStatus());
                if (!isDone) {
                    task.setBoardStatus("BACKLOG");
                    task.setStatus("TODO");
                    task.setCompletedAt(null);
                }
                task.setUpdatedAt(now);
                modifiedTasks.add(task);
            }
            if (wasAssignee || wasUnassignedCreator) {
                tasksNeedingBlockCheck.add(task);
            }
        }
        if (!modifiedTasks.isEmpty()) {
            taskRepository.saveAll(modifiedTasks);
        }

        if (!tasksNeedingBlockCheck.isEmpty()) {
            List<Long> affectedTaskIds = tasksNeedingBlockCheck.stream()
                    .map(CongViec::getId)
                    .filter(Objects::nonNull)
                    .toList();
            Map<Long, KhoiThoiGian> blockByTaskId = new HashMap<>(affectedTaskIds.size() * 2);
            for (KhoiThoiGian b : timeBlockRepository.findByTaskIdIn(affectedTaskIds)) {
                if (b.getTaskId() != null) {
                    blockByTaskId.putIfAbsent(b.getTaskId(), b);
                }
            }
            List<KhoiThoiGian> modifiedBlocks = new ArrayList<>();
            for (CongViec task : tasksNeedingBlockCheck) {
                KhoiThoiGian block = blockByTaskId.get(task.getId());
                if (block != null && Objects.equals(block.getUserId(), departingUserId)) {
                    Long fallbackBlockOwnerId = Objects.equals(task.getUserId(), departingUserId)
                            ? fallbackOwnerId
                            : task.getUserId();
                    block.setUserId(fallbackBlockOwnerId);
                    block.setUpdatedAt(now);
                    modifiedBlocks.add(block);
                }
            }
            if (!modifiedBlocks.isEmpty()) {
                timeBlockRepository.saveAll(modifiedBlocks);
            }
        }
    }

    @Transactional(readOnly = true)
    public List<TeamWorkspaceDto.IssueItem> getIssues(Long userId, Long workspaceId) {
        KhongGianLamViec ws = requireTeamWorkspace(workspaceId);
        requireMember(workspaceId, userId, ws);

        List<CongViec> tasks = taskRepository.findByWorkspaceIdOrderByIdDesc(workspaceId);
        if (tasks.isEmpty()) {
            return List.of();
        }

        List<Long> taskIds = tasks.stream().map(CongViec::getId).toList();
        Map<Long, KhoiThoiGian> blockByTaskId = new HashMap<>();
        for (KhoiThoiGian block : timeBlockRepository.findByTaskIdIn(taskIds)) {
            blockByTaskId.putIfAbsent(block.getTaskId(), block);
        }

        Map<Long, long[]> subtaskStatsByTaskId = new HashMap<>();
        for (CongViecCon st : subtaskRepository.findByTaskIdInOrderByOrderIndexAsc(taskIds)) {
            long[] counts = subtaskStatsByTaskId.computeIfAbsent(st.getTaskId(), ignored -> new long[2]);
            counts[0]++;
            if (Boolean.TRUE.equals(st.getIsCompleted())) {
                counts[1]++;
            }
        }

        Set<Long> userIds = new HashSet<>();
        for (CongViec t : tasks) {
            if (t.getUserId() != null)
                userIds.add(t.getUserId());
            if (t.getAssigneeId() != null)
                userIds.add(t.getAssigneeId());
        }
        Map<Long, NguoiDung> userMap = userRepository.findAllById(userIds).stream()
                .collect(Collectors.toMap(NguoiDung::getId, u -> u));

        return tasks.stream()
                .map(t -> {
                    long[] st = subtaskStatsByTaskId.getOrDefault(t.getId(), new long[2]);
                    return toIssueItem(t, blockByTaskId.get(t.getId()), userMap, st[0], st[1], 0L);
                })
                .toList();
    }

    @Transactional
    public TeamWorkspaceDto.IssueItem createIssue(
            Long userId,
            Long workspaceId,
            TeamWorkspaceDto.UpsertIssueRequest req) {
        KhongGianLamViec ws = requireTeamWorkspace(workspaceId);
        requireMember(workspaceId, userId, ws);

        if (req == null || req.title() == null || req.title().trim().isEmpty()) {
            throw new IllegalArgumentException("Tiêu đề công việc không được để trống.");
        }
        String title = req.title().trim();
        if (title.length() > 255) {
            throw new IllegalArgumentException("Tiêu đề công việc tối đa 255 ký tự.");
        }

        String issueType = normalizeEnum(req.issueType(), VALID_ISSUE_TYPES, "TASK");
        String boardStatus = normalizeEnum(req.boardStatus(), VALID_BOARD_STATUSES, "TODO");
        String priority = normalizeEnum(req.priority(), VALID_PRIORITIES, "MEDIUM");
        String taskStatus = mapBoardStatusToTaskStatus(boardStatus);

        Long assigneeId = req.assigneeId();
        if (assigneeId != null && !isMember(workspaceId, assigneeId, ws)) {
            throw new IllegalArgumentException("Người được giao phải là thành viên thuộc nhóm này.");
        }

        Integer storyPoints = req.storyPoints();
        if (storyPoints != null && (storyPoints < 0 || storyPoints > 100)) {
            throw new IllegalArgumentException("Điểm ước lượng phải nằm trong khoảng 0 đến 100.");
        }

        OffsetDateTime start = req.startTime();
        OffsetDateTime end = req.endTime();
        if (start == null && end != null) {
            throw new IllegalArgumentException("Vui lòng chọn giờ bắt đầu khi đặt giờ kết thúc cho công việc nhóm.");
        }
        if (start != null && end != null && !end.isAfter(start)) {
            throw new IllegalArgumentException("Giờ kết thúc phải lớn hơn giờ bắt đầu.");
        }
        if (start != null && end == null) {
            end = start.plusHours(1);
        }

        String issueKey = generateNextIssueKey(ws);
        String desc = req.description() != null && !req.description().trim().isEmpty()
                ? req.description().trim()
                : null;
        if (desc != null && desc.length() > 5000) {
            throw new IllegalArgumentException("Mô tả công việc nhóm không được vượt quá 5.000 ký tự.");
        }
        int estimatedMins = (start != null && end != null)
                ? (int) Math.max(5, Math.min(1440, Duration.between(start, end).toMinutes()))
                : 60;

        CongViec saved = taskRepository.save(CongViec.builder()
                .userId(userId)
                .workspaceId(workspaceId)
                .title(title)
                .description(desc)
                .note(desc)
                .priority(priority)
                .status(taskStatus)
                .eisenhowerQuadrant("SCHEDULE")
                .issueKey(issueKey)
                .issueType(issueType)
                .boardStatus(boardStatus)
                .storyPoints(storyPoints)
                .assigneeId(assigneeId)
                .dueDate(req.dueDate())
                .fixedStartTime(start)
                .fixedEndTime(end)
                .isFixedTime(start != null && end != null)
                .estimatedDurationMinutes(estimatedMins)
                .completedAt(isCompletedBoardStatus(boardStatus) ? OffsetDateTime.now() : null)
                .createdAt(OffsetDateTime.now())
                .updatedAt(OffsetDateTime.now())
                .build());

        KhoiThoiGian savedBlock = null;
        if (start != null && end != null) {
            savedBlock = timeBlockRepository.save(KhoiThoiGian.builder()
                    .userId(assigneeId != null ? assigneeId : userId)
                    .taskId(saved.getId())
                    .title(saved.getTitle())
                    .startTime(start)
                    .endTime(end)
                    .colorCode(colorForIssueType(issueType))
                    .status(isCompletedBoardStatus(boardStatus) ? "COMPLETED" : "SCHEDULED")
                    .note(desc)
                    .isAutoScheduled(false)
                    .isLocked(false)
                    .createdAt(OffsetDateTime.now())
                    .updatedAt(OffsetDateTime.now())
                    .build());
        }

        if (assigneeId != null && !Objects.equals(assigneeId, userId)) {
            NguoiDung actor = userRepository.findById(userId).orElse(null);
            String actorName = actor != null && actor.getFullName() != null ? actor.getFullName() : "Thành viên nhóm";
            createNotification(
                    assigneeId,
                    saved.getId(),
                    "reminder",
                    "Được giao việc " + saved.getIssueKey() + ": " + saved.getTitle(),
                    actorName + " đã giao công việc \"" + saved.getTitle() + "\" trong nhóm " + ws.getName()
                            + " cho bạn.");
        }

        Map<Long, NguoiDung> userMap = loadUserMap(saved.getUserId(), saved.getAssigneeId());
        return toIssueItem(saved, savedBlock, userMap, 0L, 0L, 0L);
    }

    @Transactional
    public TeamWorkspaceDto.IssueItem updateIssue(
            Long userId,
            Long workspaceId,
            Long issueId,
            TeamWorkspaceDto.UpsertIssueRequest req) {
        KhongGianLamViec ws = requireTeamWorkspace(workspaceId);
        requireMember(workspaceId, userId, ws);
        if (req == null) {
            throw new IllegalArgumentException("Dữ liệu cập nhật công việc không hợp lệ.");
        }

        CongViec task = taskRepository.findByIdAndWorkspaceId(issueId, workspaceId)
                .orElseThrow(
                        () -> new ResourceNotFoundException("Không tìm thấy công việc #" + issueId + " trong nhóm."));

        Long previousAssigneeId = task.getAssigneeId();

        if (req.title() != null) {
            String trimmed = req.title().trim();
            if (trimmed.isEmpty() || trimmed.length() > 255) {
                throw new IllegalArgumentException("Tiêu đề công việc phải từ 1 đến 255 ký tự.");
            }
            task.setTitle(trimmed);
        }
        if (req.description() != null) {
            String trimmed = req.description().trim();
            if (trimmed.length() > 5000) {
                throw new IllegalArgumentException("Mô tả công việc nhóm không được vượt quá 5.000 ký tự.");
            }
            task.setDescription(trimmed.isEmpty() ? null : trimmed);
            task.setNote(trimmed.isEmpty() ? null : trimmed);
        }
        if (req.issueType() != null) {
            task.setIssueType(normalizeEnum(req.issueType(), VALID_ISSUE_TYPES, "TASK"));
        }
        if (req.boardStatus() != null) {
            String nextBoardStatus = normalizeEnum(req.boardStatus(), VALID_BOARD_STATUSES, "TODO");
            task.setBoardStatus(nextBoardStatus);
            String mappedStatus = mapBoardStatusToTaskStatus(nextBoardStatus);
            task.setStatus(mappedStatus);
            if (isCompletedBoardStatus(nextBoardStatus)) {
                if (task.getCompletedAt() == null)
                    task.setCompletedAt(OffsetDateTime.now());
            } else {
                task.setCompletedAt(null);
            }
        }
        if (req.priority() != null) {
            task.setPriority(normalizeEnum(req.priority(), VALID_PRIORITIES, "MEDIUM"));
        }
        if (Boolean.TRUE.equals(req.clearStoryPoints())) {
            task.setStoryPoints(null);
        } else if (req.storyPoints() != null) {
            if (req.storyPoints() < 0 || req.storyPoints() > 100) {
                throw new IllegalArgumentException("Điểm ước lượng phải từ 0 đến 100.");
            }
            task.setStoryPoints(req.storyPoints());
        }
        if (Boolean.TRUE.equals(req.clearAssignee())) {
            task.setAssigneeId(null);
        } else if (req.assigneeId() != null) {
            if (!isMember(workspaceId, req.assigneeId(), ws)) {
                throw new IllegalArgumentException("Người được giao phải là thành viên thuộc nhóm này.");
            }
            task.setAssigneeId(req.assigneeId());
        }
        if (Boolean.TRUE.equals(req.clearDueDate())) {
            task.setDueDate(null);
        } else if (req.dueDate() != null) {
            task.setDueDate(req.dueDate());
        }

        KhoiThoiGian existingBlock = timeBlockRepository.findFirstByTaskId(task.getId()).orElse(null);

        if (Boolean.TRUE.equals(req.clearSchedule())) {
            task.setFixedStartTime(null);
            task.setFixedEndTime(null);
            task.setIsFixedTime(false);
            if (existingBlock != null) {
                timeBlockRepository.deleteByTaskId(task.getId());
                existingBlock = null;
            }
        } else if (req.startTime() != null || req.endTime() != null) {
            OffsetDateTime nextStart = req.startTime() != null
                    ? req.startTime()
                    : (existingBlock != null ? existingBlock.getStartTime() : task.getFixedStartTime());
            OffsetDateTime nextEnd = req.endTime() != null
                    ? req.endTime()
                    : (existingBlock != null ? existingBlock.getEndTime() : task.getFixedEndTime());
            if (nextStart != null && nextEnd == null) {
                nextEnd = nextStart.plusHours(1);
            }
            if (nextStart == null || nextEnd == null || !nextEnd.isAfter(nextStart)) {
                throw new IllegalArgumentException("Giờ kết thúc phải lớn hơn giờ bắt đầu.");
            }
            task.setFixedStartTime(nextStart);
            task.setFixedEndTime(nextEnd);
            task.setIsFixedTime(true);
            task.setEstimatedDurationMinutes(
                    (int) Math.max(5, Math.min(1440, Duration.between(nextStart, nextEnd).toMinutes())));

            if (existingBlock == null) {
                existingBlock = KhoiThoiGian.builder()
                        .userId(task.getAssigneeId() != null ? task.getAssigneeId() : task.getUserId())
                        .taskId(task.getId())
                        .title(task.getTitle())
                        .startTime(nextStart)
                        .endTime(nextEnd)
                        .colorCode(colorForIssueType(task.getIssueType()))
                        .status(isCompletedBoardStatus(task.getBoardStatus()) ? "COMPLETED" : "SCHEDULED")
                        .note(task.getDescription())
                        .isAutoScheduled(false)
                        .isLocked(false)
                        .createdAt(OffsetDateTime.now())
                        .updatedAt(OffsetDateTime.now())
                        .build();
            } else {
                existingBlock.setStartTime(nextStart);
                existingBlock.setEndTime(nextEnd);
                existingBlock.setTitle(task.getTitle());
                existingBlock.setColorCode(colorForIssueType(task.getIssueType()));
                existingBlock.setStatus(isCompletedBoardStatus(task.getBoardStatus()) ? "COMPLETED" : "SCHEDULED");
                existingBlock.setUserId(task.getAssigneeId() != null ? task.getAssigneeId() : task.getUserId());
                existingBlock.setNote(task.getDescription());
                existingBlock.setUpdatedAt(OffsetDateTime.now());
            }
            existingBlock = timeBlockRepository.save(existingBlock);
        } else if (existingBlock != null) {
            existingBlock.setTitle(task.getTitle());
            existingBlock.setColorCode(colorForIssueType(task.getIssueType()));
            existingBlock.setStatus("DONE".equals(task.getBoardStatus()) ? "COMPLETED" : "SCHEDULED");
            existingBlock.setUserId(task.getAssigneeId() != null ? task.getAssigneeId() : task.getUserId());
            existingBlock.setNote(task.getDescription());
            existingBlock.setUpdatedAt(OffsetDateTime.now());
            existingBlock = timeBlockRepository.save(existingBlock);
        }

        task.setUpdatedAt(OffsetDateTime.now());
        CongViec saved = taskRepository.save(task);

        if (saved.getAssigneeId() != null
                && !Objects.equals(saved.getAssigneeId(), previousAssigneeId)
                && !Objects.equals(saved.getAssigneeId(), userId)) {
            NguoiDung actor = userRepository.findById(userId).orElse(null);
            String actorName = actor != null && actor.getFullName() != null ? actor.getFullName() : "Thành viên nhóm";
            String issueKey = saved.getIssueKey() != null ? saved.getIssueKey() : "TASK-" + saved.getId();
            createNotification(
                    saved.getAssigneeId(),
                    saved.getId(),
                    "reminder",
                    "Được giao việc " + issueKey + ": " + saved.getTitle(),
                    actorName + " đã phân công bạn phụ trách \"" + saved.getTitle() + "\" trong nhóm " + ws.getName()
                            + ".");
        }

        List<CongViecCon> subtasks = subtaskRepository.findByTaskIdOrderByOrderIndexAsc(saved.getId());
        long stTotal = subtasks.size();
        long stDone = subtasks.stream().filter(st -> Boolean.TRUE.equals(st.getIsCompleted())).count();

        Map<Long, NguoiDung> userMap = loadUserMap(saved.getUserId(), saved.getAssigneeId());
        return toIssueItem(saved, existingBlock, userMap, stTotal, stDone, 0L);
    }

    @Transactional
    public void deleteIssue(Long userId, Long workspaceId, Long issueId) {
        KhongGianLamViec ws = requireTeamWorkspace(workspaceId);
        String myRole = requireMember(workspaceId, userId, ws);

        CongViec task = taskRepository.findByIdAndWorkspaceId(issueId, workspaceId)
                .orElseThrow(
                        () -> new ResourceNotFoundException("Không tìm thấy công việc #" + issueId + " trong nhóm."));

        boolean canDelete = "OWNER".equals(myRole)
                || "ADMIN".equals(myRole)
                || Objects.equals(task.getUserId(), userId);
        if (!canDelete) {
            throw new IllegalArgumentException(
                    "Chỉ Trưởng nhóm, Quản trị viên hoặc người tạo mới có quyền xóa công việc này.");
        }

        notificationRepository.detachTaskReferences(task.getId());
        scheduleShareRepository.deleteByTaskId(task.getId());
        subtaskRepository.deleteByTaskId(task.getId());
        timeBlockRepository.deleteByTaskId(task.getId());
        taskRepository.delete(task);
    }

    @Transactional
    public TeamWorkspaceDto.WorkspaceSummary configureInviteLink(
            Long userId,
            Long workspaceId,
            TeamWorkspaceDto.InviteLinkConfigRequest req) {
        KhongGianLamViec ws = requireTeamWorkspace(workspaceId);
        String myRole = requireAdminOrOwner(workspaceId, userId, ws);

        if (req == null || !Boolean.TRUE.equals(req.enabled())) {
            ws.setInviteCode(null);
            ws.setInviteDefaultRole("MEMBER");
        } else {
            String currentRole = ws.getInviteDefaultRole() != null ? ws.getInviteDefaultRole().toUpperCase(Locale.ROOT)
                    : "MEMBER";
            boolean hasExplicitRole = req.defaultRole() != null && !req.defaultRole().isBlank();
            String requestedRole = hasExplicitRole
                    ? req.defaultRole().trim().toUpperCase(Locale.ROOT)
                    : currentRole;
            if (!VALID_MEMBER_ROLES.contains(requestedRole)) {
                requestedRole = "MEMBER";
            }
            if ("ADMIN".equals(requestedRole) && !"OWNER".equals(myRole)) {
                if (hasExplicitRole) {
                    throw new IllegalArgumentException(
                            "Chỉ Trưởng nhóm (Owner) mới có quyền cấu hình link mời với vai trò Quản trị viên.");
                }
                if (Boolean.TRUE.equals(req.regenerate())) {
                    throw new IllegalArgumentException(
                            "Chỉ Trưởng nhóm (Owner) mới có quyền tạo lại mã mời Quản trị viên.");
                }
            }
            if (Boolean.TRUE.equals(req.regenerate()) || ws.getInviteCode() == null || ws.getInviteCode().isBlank()) {
                ws.setInviteCode(generateUniqueTeamInviteCode(ws.getProjectKey()));
            }
            ws.setInviteDefaultRole(requestedRole);
        }
        ws.setUpdatedAt(OffsetDateTime.now());
        KhongGianLamViec saved = workspaceRepository.save(ws);
        return toWorkspaceSummary(saved, myRole);
    }

    @Transactional(readOnly = true)
    public TeamWorkspaceDto.JoinPreviewResponse previewJoinByCode(Long userId, String inviteCode) {
        String cleanCode = inviteCode != null ? inviteCode.trim().toUpperCase(Locale.ROOT) : "";
        if (cleanCode.isEmpty()) {
            throw new IllegalArgumentException("Mã mời nhóm không hợp lệ.");
        }
        KhongGianLamViec ws = workspaceRepository.findByInviteCode(cleanCode)
                .filter(w -> "TEAM".equalsIgnoreCase(w.getWorkspaceType()))
                .orElseThrow(
                        () -> new ResourceNotFoundException("Liên kết hoặc mã mời nhóm không tồn tại hoặc đã bị tắt."));

        boolean alreadyMember = Objects.equals(ws.getUserId(), userId)
                || teamMemberRepository.existsByWorkspaceIdAndUserId(ws.getId(), userId);
        List<TeamWorkspaceDto.MemberInfo> members = buildMemberInfos(ws.getId(), ws.getUserId());
        long memberCount = members.size();
        String ownerName = members.stream()
                .filter(m -> Objects.equals(m.userId(), ws.getUserId()))
                .map(m -> (m.fullName() != null && !m.fullName().isBlank()) ? m.fullName() : m.email())
                .findFirst()
                .orElseGet(() -> userRepository.findById(ws.getUserId())
                        .map(u -> (u.getFullName() != null && !u.getFullName().isBlank()) ? u.getFullName()
                                : u.getEmail())
                        .orElse("Trưởng nhóm"));

        return new TeamWorkspaceDto.JoinPreviewResponse(
                ws.getId(),
                ws.getName(),
                ws.getProjectKey() != null ? ws.getProjectKey() : buildProjectKey(null, ws.getName()),
                ws.getDescription(),
                memberCount,
                ws.getInviteDefaultRole() != null ? ws.getInviteDefaultRole() : "MEMBER",
                alreadyMember,
                ownerName);
    }

    @Transactional
    public TeamWorkspaceDto.WorkspaceSummary joinByInviteCode(Long userId, String inviteCode) {
        String cleanCode = inviteCode != null ? inviteCode.trim().toUpperCase(Locale.ROOT) : "";
        if (cleanCode.isEmpty()) {
            throw new IllegalArgumentException("Mã mời nhóm không hợp lệ.");
        }
        KhongGianLamViec ws = workspaceRepository.findByInviteCode(cleanCode)
                .filter(w -> "TEAM".equalsIgnoreCase(w.getWorkspaceType()))
                .orElseThrow(
                        () -> new ResourceNotFoundException("Liên kết hoặc mã mời nhóm không tồn tại hoặc đã bị tắt."));

        if (Objects.equals(ws.getUserId(), userId)
                || teamMemberRepository.existsByWorkspaceIdAndUserId(ws.getId(), userId)) {
            throw new IllegalArgumentException("Bạn đã là thành viên của không gian nhóm \"" + ws.getName() + "\".");
        }

        String role = ws.getInviteDefaultRole() != null
                && VALID_MEMBER_ROLES.contains(ws.getInviteDefaultRole().toUpperCase(Locale.ROOT))
                        ? ws.getInviteDefaultRole().toUpperCase(Locale.ROOT)
                        : "MEMBER";

        teamMemberRepository.save(ThanhVienNhom.builder()
                .workspaceId(ws.getId())
                .userId(userId)
                .role(role)
                .joinedAt(OffsetDateTime.now())
                .build());

        NguoiDung joiner = userRepository.findById(userId).orElse(null);
        String joinerName = joiner != null && joiner.getFullName() != null ? joiner.getFullName() : "Thành viên mới";
        createNotification(
                ws.getUserId(),
                null,
                "success",
                "Thành viên mới tham gia nhóm " + ws.getName(),
                joinerName + " đã tham gia không gian nhóm " + ws.getName() + " qua mã mời.");

        if (realtimeEventService != null) {
            List<Long> memberIds = teamMemberRepository.findByWorkspaceIdOrderByIdAsc(ws.getId()).stream()
                    .map(ThanhVienNhom::getUserId)
                    .filter(Objects::nonNull)
                    .toList();
            realtimeEventService.publishToUsers(memberIds, "TEAM", "UPDATED", ws.getId(), ws.getId());
        }

        return toWorkspaceSummary(ws, role);
    }

    @Transactional
    public TeamWorkspaceDto.WorkspaceSummary transferOwnership(
            Long userId,
            Long workspaceId,
            TeamWorkspaceDto.TransferOwnershipRequest req) {
        KhongGianLamViec ws = requireTeamWorkspace(workspaceId);
        String myRole = resolveMyRole(workspaceId, userId, ws);
        if (!"OWNER".equals(myRole)) {
            throw new IllegalArgumentException(
                    "Chỉ Trưởng nhóm (Owner) hiện tại mới có quyền chuyển nhượng quyền sở hữu.");
        }
        if (req == null || req.newOwnerUserId() == null) {
            throw new IllegalArgumentException("Vui lòng chọn thành viên nhận quyền Trưởng nhóm.");
        }
        if (Objects.equals(req.newOwnerUserId(), userId)) {
            throw new IllegalArgumentException("Thành viên này hiện đã là Trưởng nhóm.");
        }
        ThanhVienNhom targetMembership = teamMemberRepository
                .findByWorkspaceIdAndUserId(workspaceId, req.newOwnerUserId())
                .orElseThrow(() -> new ResourceNotFoundException("Thành viên được chọn không thuộc nhóm này."));

        targetMembership.setRole("OWNER");
        teamMemberRepository.save(targetMembership);

        ThanhVienNhom currentOwnerMembership = teamMemberRepository.findByWorkspaceIdAndUserId(workspaceId, userId)
                .orElse(ThanhVienNhom.builder()
                        .workspaceId(workspaceId)
                        .userId(userId)
                        .joinedAt(OffsetDateTime.now())
                        .build());
        currentOwnerMembership.setRole("ADMIN");
        teamMemberRepository.save(currentOwnerMembership);

        ws.setUserId(req.newOwnerUserId());
        ws.setUpdatedAt(OffsetDateTime.now());
        KhongGianLamViec saved = workspaceRepository.save(ws);

        NguoiDung actor = userRepository.findById(userId).orElse(null);
        String actorName = actor != null && actor.getFullName() != null ? actor.getFullName() : "Trưởng nhóm cũ";
        createNotification(
                req.newOwnerUserId(),
                null,
                "success",
                "Bạn đã trở thành Trưởng nhóm " + ws.getName(),
                actorName + " đã chuyển nhượng quyền Trưởng nhóm (Owner) của dự án " + ws.getName() + " cho bạn.");

        return toWorkspaceSummary(saved, "ADMIN");
    }

    private String generateUniqueTeamInviteCode(String projectKey) {
        String prefix = (projectKey != null && !projectKey.isBlank())
                ? projectKey.replaceAll("[^A-Za-z0-9]", "").toUpperCase(Locale.ROOT)
                : "TEAM";
        if (prefix.length() > 6)
            prefix = prefix.substring(0, 6);
        for (int i = 0; i < 10; i++) {
            String candidate = prefix + "-"
                    + UUID.randomUUID().toString().replace("-", "").substring(0, 6).toUpperCase(Locale.ROOT);
            if (workspaceRepository.findByInviteCode(candidate).isEmpty()) {
                return candidate;
            }
        }
        return "TEAM-" + UUID.randomUUID().toString().replace("-", "").substring(0, 8).toUpperCase(Locale.ROOT);
    }

    // ─── Helpers ───

    private KhongGianLamViec requireTeamWorkspace(Long workspaceId) {
        KhongGianLamViec ws = workspaceRepository.findById(workspaceId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy không gian nhóm #" + workspaceId));
        if (!"TEAM".equalsIgnoreCase(ws.getWorkspaceType())) {
            throw new IllegalArgumentException("Không gian #" + workspaceId + " không phải là không gian nhóm.");
        }
        return ws;
    }

    private String resolveMyRole(Long workspaceId, Long userId, KhongGianLamViec ws) {
        if (Objects.equals(ws.getUserId(), userId)) {
            return "OWNER";
        }
        return teamMemberRepository.findByWorkspaceIdAndUserId(workspaceId, userId)
                .map(ThanhVienNhom::getRole)
                .orElse(null);
    }

    private boolean isMember(Long workspaceId, Long userId, KhongGianLamViec ws) {
        return resolveMyRole(workspaceId, userId, ws) != null;
    }

    private String requireMember(Long workspaceId, Long userId, KhongGianLamViec ws) {
        String role = resolveMyRole(workspaceId, userId, ws);
        if (role == null) {
            throw new IllegalArgumentException("Bạn không có quyền truy cập không gian nhóm này.");
        }
        return role;
    }

    private String requireAdminOrOwner(Long workspaceId, Long userId, KhongGianLamViec ws) {
        String role = requireMember(workspaceId, userId, ws);
        if (!"OWNER".equals(role) && !"ADMIN".equals(role)) {
            throw new IllegalArgumentException("Chỉ Trưởng nhóm hoặc Quản trị viên mới được thực hiện thao tác này.");
        }
        return role;
    }

    @Transactional
    public TeamWorkspaceDto.WorkspaceSummary updateAiPermission(Long userId, Long workspaceId, boolean aiAllowed) {
        KhongGianLamViec ws = requireTeamWorkspace(workspaceId);
        String myRole = requireAdminOrOwner(workspaceId, userId, ws);
        ws.setAiAllowed(aiAllowed);
        ws.setUpdatedAt(OffsetDateTime.now());
        workspaceRepository.save(ws);
        if (realtimeEventService != null) {
            List<Long> memberIds = teamMemberRepository.findByWorkspaceIdOrderByIdAsc(workspaceId)
                    .stream()
                    .map(ThanhVienNhom::getUserId)
                    .toList();
            realtimeEventService.publishToUsers(memberIds, "TEAM", "UPDATED", workspaceId, workspaceId);
        }
        return toWorkspaceSummary(ws, myRole);
    }

    private TeamWorkspaceDto.WorkspaceSummary toWorkspaceSummary(KhongGianLamViec ws, String myRole) {
        List<TeamWorkspaceDto.MemberInfo> members = buildMemberInfos(ws.getId(), ws.getUserId());
        List<CongViec> issues = taskRepository.findByWorkspaceIdOrderByIdDesc(ws.getId());
        return assembleWorkspaceSummary(ws, myRole, members, issues);
    }

    private TeamWorkspaceDto.WorkspaceSummary assembleWorkspaceSummary(
            KhongGianLamViec ws,
            String myRole,
            List<TeamWorkspaceDto.MemberInfo> members,
            List<CongViec> issues) {
        long doneCount = issues.stream()
                .filter(t -> "DONE".equalsIgnoreCase(t.getBoardStatus()) || "COMPLETED".equalsIgnoreCase(t.getStatus()))
                .count();

        boolean canViewInviteCode = "OWNER".equals(myRole) || "ADMIN".equals(myRole);
        return new TeamWorkspaceDto.WorkspaceSummary(
                ws.getId(),
                ws.getUserId(),
                ws.getName(),
                ws.getProjectKey() != null ? ws.getProjectKey() : buildProjectKey(null, ws.getName()),
                ws.getDescription(),
                myRole,
                members.size(),
                issues.size(),
                doneCount,
                members,
                canViewInviteCode ? ws.getInviteCode() : null,
                ws.getInviteDefaultRole() != null ? ws.getInviteDefaultRole() : "MEMBER",
                !Boolean.FALSE.equals(ws.getAiAllowed()),
                ws.getCreatedAt());
    }

    private List<TeamWorkspaceDto.MemberInfo> buildMemberInfos(Long workspaceId, Long ownerId) {
        List<ThanhVienNhom> rows = teamMemberRepository.findByWorkspaceIdOrderByIdAsc(workspaceId);
        Set<Long> userIds = new LinkedHashSet<>();
        if (ownerId != null) {
            userIds.add(ownerId);
        }
        for (ThanhVienNhom r : rows) {
            if (r.getUserId() != null) {
                userIds.add(r.getUserId());
            }
        }
        Map<Long, NguoiDung> userMap = userIds.isEmpty()
                ? Map.of()
                : userRepository.findAllById(userIds).stream()
                        .collect(Collectors.toMap(NguoiDung::getId, u -> u, (a, b) -> a));
        return buildMemberInfosFromPreloaded(ownerId, rows, userMap);
    }

    private List<TeamWorkspaceDto.MemberInfo> buildMemberInfosFromPreloaded(
            Long ownerId,
            List<ThanhVienNhom> rows,
            Map<Long, NguoiDung> userMap) {
        List<TeamWorkspaceDto.MemberInfo> result = new ArrayList<>();
        Set<Long> added = new HashSet<>();
        for (ThanhVienNhom r : rows) {
            NguoiDung u = userMap.get(r.getUserId());
            if (u == null) {
                continue;
            }
            added.add(u.getId());
            result.add(new TeamWorkspaceDto.MemberInfo(
                    u.getId(), u.getFullName(), u.getEmail(), u.getAvatarUrl(), r.getRole(), r.getJoinedAt()));
        }
        if (ownerId != null && !added.contains(ownerId) && userMap.containsKey(ownerId)) {
            NguoiDung owner = userMap.get(ownerId);
            result.add(0, new TeamWorkspaceDto.MemberInfo(
                    owner.getId(), owner.getFullName(), owner.getEmail(), owner.getAvatarUrl(), "OWNER",
                    OffsetDateTime.now()));
        }
        return result;
    }

    private TeamWorkspaceDto.IssueItem toIssueItem(
            CongViec t,
            KhoiThoiGian block,
            Map<Long, NguoiDung> userMap,
            long subtasksCount,
            long completedSubtasksCount,
            long commentCount) {
        NguoiDung assignee = t.getAssigneeId() != null ? userMap.get(t.getAssigneeId()) : null;
        NguoiDung reporter = t.getUserId() != null ? userMap.get(t.getUserId()) : null;
        String boardStatus = t.getBoardStatus();
        if (boardStatus == null || boardStatus.isBlank()) {
            boardStatus = "COMPLETED".equalsIgnoreCase(t.getStatus())
                    ? "DONE"
                    : "IN_PROGRESS".equalsIgnoreCase(t.getStatus()) ? "IN_PROGRESS" : "TODO";
        }
        OffsetDateTime start = block != null ? block.getStartTime() : t.getFixedStartTime();
        OffsetDateTime end = block != null ? block.getEndTime() : t.getFixedEndTime();

        return new TeamWorkspaceDto.IssueItem(
                t.getId(),
                t.getWorkspaceId(),
                t.getIssueKey() != null ? t.getIssueKey() : "TASK-" + t.getId(),
                t.getIssueType() != null ? t.getIssueType() : "TASK",
                t.getTitle(),
                t.getDescription() != null ? t.getDescription() : t.getNote(),
                boardStatus,
                t.getPriority() != null ? t.getPriority() : "MEDIUM",
                t.getStoryPoints(),
                t.getAssigneeId(),
                assignee != null ? assignee.getFullName() : null,
                assignee != null ? assignee.getEmail() : null,
                assignee != null ? assignee.getAvatarUrl() : null,
                t.getUserId(),
                reporter != null ? reporter.getFullName() : null,
                start,
                end,
                t.getDueDate(),
                subtasksCount,
                completedSubtasksCount,
                commentCount,
                t.getCreatedAt(),
                t.getUpdatedAt());
    }

    private void createNotification(Long recipientUserId, Long taskId, String type, String title, String message) {
        if (recipientUserId == null || title == null || title.isBlank())
            return;
        String safeTitle = title.length() > 250 ? title.substring(0, 250) : title;
        notificationRepository.save(ThongBao.builder()
                .userId(recipientUserId)
                .taskId(taskId)
                .type(type)
                .title(safeTitle)
                .message(message)
                .isRead(false)
                .isDeleted(false)
                .createdAt(OffsetDateTime.now())
                .updatedAt(OffsetDateTime.now())
                .build());
        if (realtimeEventService != null) {
            realtimeEventService.publishToUser(recipientUserId, "NOTIFICATIONS", "CREATED", taskId, null);
        }
    }

    private Map<Long, NguoiDung> loadUserMap(Long... ids) {
        List<Long> validIds = Arrays.stream(ids).filter(Objects::nonNull).distinct().toList();
        if (validIds.isEmpty())
            return Map.of();
        return userRepository.findAllById(validIds).stream()
                .collect(Collectors.toMap(NguoiDung::getId, u -> u));
    }

    private final java.util.concurrent.ConcurrentHashMap<Long, Object> issueKeyLocks = new java.util.concurrent.ConcurrentHashMap<>();

    private String generateNextIssueKey(KhongGianLamViec ws) {
        Object lock = issueKeyLocks.computeIfAbsent(ws.getId(), ignored -> new Object());
        synchronized (lock) {
            String prefix = (ws.getProjectKey() != null && !ws.getProjectKey().isBlank())
                    ? ws.getProjectKey().trim().toUpperCase(Locale.ROOT)
                    : buildProjectKey(null, ws.getName());
            List<CongViec> existing = taskRepository.findByWorkspaceIdOrderByIdDesc(ws.getId());
            int maxNum = 0;
            for (CongViec t : existing) {
                if (t.getIssueKey() == null)
                    continue;
                int dash = t.getIssueKey().lastIndexOf('-');
                if (dash >= 0 && dash < t.getIssueKey().length() - 1) {
                    try {
                        int n = Integer.parseInt(t.getIssueKey().substring(dash + 1));
                        if (n > maxNum)
                            maxNum = n;
                    } catch (NumberFormatException ignored) {
                    }
                }
            }
            return prefix + "-" + (maxNum + 1);
        }
    }

    private String buildProjectKey(String requestedKey, String name) {
        String raw = (requestedKey != null && !requestedKey.trim().isEmpty()) ? requestedKey.trim() : name;
        String normalized = Normalizer.normalize(raw == null ? "TEAM" : raw, Normalizer.Form.NFD)
                .replaceAll("\\p{InCombiningDiacriticalMarks}+", "")
                .replace('đ', 'd')
                .replace('Đ', 'D');

        if (requestedKey != null && !requestedKey.trim().isEmpty()) {
            String cleaned = normalized.toUpperCase(Locale.ROOT).replaceAll("[^A-Z0-9]", "");
            if (cleaned.length() < 2) {
                throw new IllegalArgumentException("Mã dự án phải gồm ít nhất 2 ký tự chữ hoặc số.");
            }
            return cleaned.substring(0, Math.min(8, cleaned.length()));
        }

        // Auto-build acronym from words of team name (e.g., "Đồ án SmartTask" -> "DAS")
        String[] words = normalized.trim().split("\\s+");
        StringBuilder sb = new StringBuilder();
        for (String w : words) {
            String cleanWord = w.replaceAll("[^A-Za-z0-9]", "");
            if (!cleanWord.isEmpty()) {
                sb.append(Character.toUpperCase(cleanWord.charAt(0)));
            }
            if (sb.length() >= 4)
                break;
        }
        if (sb.length() < 2) {
            String fallback = normalized.toUpperCase(Locale.ROOT).replaceAll("[^A-Z0-9]", "");
            if (fallback.length() >= 2) {
                return fallback.substring(0, Math.min(4, fallback.length()));
            }
            return "TEAM";
        }
        return sb.toString();
    }

    private String normalizeEnum(String val, Set<String> allowed, String fallback) {
        if (val == null || val.isBlank())
            return fallback;
        String upper = val.trim().toUpperCase(Locale.ROOT);
        return allowed.contains(upper) ? upper : fallback;
    }

    private boolean isCompletedBoardStatus(String boardStatus) {
        return "DONE".equalsIgnoreCase(boardStatus) || "ARCHIVED".equalsIgnoreCase(boardStatus);
    }

    private String mapBoardStatusToTaskStatus(String boardStatus) {
        return switch (boardStatus) {
            case "DONE", "ARCHIVED" -> "COMPLETED";
            case "IN_PROGRESS", "IN_REVIEW" -> "IN_PROGRESS";
            default -> "TODO";
        };
    }

    private String colorForIssueType(String issueType) {
        return switch (issueType == null ? "TASK" : issueType.toUpperCase(Locale.ROOT)) {
            case "BUG" -> "#DC2626";
            case "STORY" -> "#4F806B";
            case "MEETING" -> "#A47743";
            default -> "#527CA0";
        };
    }
}
