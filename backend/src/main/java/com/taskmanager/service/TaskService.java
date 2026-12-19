package com.taskmanager.service;

import com.taskmanager.dto.TaskDto;
import com.taskmanager.entity.ChiaSeLich;
import com.taskmanager.entity.CongViec;
import com.taskmanager.entity.CongViecCon;
import com.taskmanager.entity.DanhMuc;
import com.taskmanager.entity.KhoiThoiGian;
import com.taskmanager.entity.KhongGianLamViec;
import com.taskmanager.entity.NguoiDung;
import com.taskmanager.entity.NhatKyThoiQuen;
import com.taskmanager.exception.ResourceNotFoundException;
import com.taskmanager.repository.CategoryRepository;
import com.taskmanager.repository.HabitLogRepository;
import com.taskmanager.repository.NotificationRepository;
import com.taskmanager.repository.ScheduleShareRepository;
import com.taskmanager.repository.SubtaskRepository;
import com.taskmanager.repository.TaskRepository;
import com.taskmanager.repository.TeamMemberRepository;
import com.taskmanager.repository.TimeBlockRepository;
import com.taskmanager.repository.UserRepository;
import com.taskmanager.repository.WorkspaceRepository;
import com.taskmanager.security.SqlInjectionSecurityGuard;
import com.taskmanager.util.EisenhowerClassifier;
import com.taskmanager.util.TaskStreakMatcher;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.*;

@Slf4j
@Service
@RequiredArgsConstructor
public class TaskService {

    private static final ZoneId VIETNAM_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    private final TaskRepository taskRepository;
    private final TimeBlockRepository timeBlockRepository;
    private final CategoryRepository categoryRepository;
    private final SubtaskRepository subtaskRepository;
    private final WorkspaceRepository workspaceRepository;
    private final HabitLogRepository habitLogRepository;
    private final ScheduleShareRepository scheduleShareRepository;
    private final UserRepository userRepository;
    private final TeamMemberRepository teamMemberRepository;
    private final NotificationRepository notificationRepository;

    private static final java.util.regex.Pattern HEX_COLOR_PATTERN = java.util.regex.Pattern
            .compile("^#[0-9A-Fa-f]{6}$");

    /** Bảng ánh xạ O(1) tên danh mục <-> loại danh mục & màu dự phòng (thay thế chuỗi if-else lặp lại). */
    private static final Map<String, String> CATEGORY_NAME_TO_TYPE = Map.of(
            "học tập", "STUDY",
            "sức khỏe", "HEALTH",
            "giải trí", "ENTERTAINMENT",
            "công việc", "WORK"
    );

    private static final Map<String, String> CATEGORY_TYPE_TO_NAME = Map.of(
            "STUDY", "Học tập",
            "HEALTH", "Sức khỏe",
            "ENTERTAINMENT", "Giải trí",
            "WORK", "Công việc"
    );

    private static final Map<String, String> CATEGORY_TYPE_FALLBACK_COLORS = Map.of(
            "STUDY", "#527CA0",
            "HEALTH", "#4F806B",
            "ENTERTAINMENT", "#A47743",
            "WORK", "#74678D"
    );

    private void ensurePasswordLinkedBeforeLock(Long userId, Boolean isLocked) {
        if (!Boolean.TRUE.equals(isLocked) || userId == null) {
            return;
        }
        userRepository.findById(userId).ifPresent(user -> {
            if ("GOOGLE".equalsIgnoreCase(user.getAuthProvider())) {
                throw new IllegalArgumentException(
                        "Tài khoản Google chưa tạo tên đăng nhập và mật khẩu SmartTask. Vui lòng thiết lập tài khoản liên kết trước khi khóa lịch trình.");
            }
        });
    }

    @Transactional(readOnly = true)
    public List<TaskDto> getTasks(Long userId, Long workspaceId) {
        List<CongViec> ownedTasks;
        if (workspaceId != null) {
            ownedTasks = taskRepository.findByUserIdAndWorkspaceId(userId, workspaceId);
        } else {
            List<Long> teamWsIds = workspaceRepository.findByUserIdAndWorkspaceTypeOrderByIdAsc(userId, "TEAM")
                    .stream().map(KhongGianLamViec::getId).toList();
            Set<Long> memberTeamWsIds = new HashSet<>(teamWsIds);
            teamMemberRepository.findByUserIdOrderByIdAsc(userId)
                    .forEach(m -> memberTeamWsIds.add(m.getWorkspaceId()));
            List<CongViec> rawOwned = taskRepository.findByUserId(userId);
            if (memberTeamWsIds.isEmpty()) {
                ownedTasks = rawOwned;
            } else {
                ownedTasks = rawOwned.stream()
                        .filter(t -> t.getWorkspaceId() == null || !memberTeamWsIds.contains(t.getWorkspaceId()))
                        .toList();
            }
        }

        boolean isTeamScope = workspaceId != null && workspaceRepository.findById(workspaceId)
                .map(ws -> "TEAM".equalsIgnoreCase(ws.getWorkspaceType()))
                .orElse(false);

        List<CongViec> tasks = new ArrayList<>(ownedTasks);
        Map<Long, ChiaSeLich> myShareByTaskId = new HashMap<>();
        if (!isTeamScope) {
            List<ChiaSeLich> acceptedShares = scheduleShareRepository
                    .findByInviteeIdAndStatusOrderByCreatedAtDesc(userId, "ACCEPTED");
            if (!acceptedShares.isEmpty()) {
                Set<Long> ownedIds = ownedTasks.stream().map(CongViec::getId).filter(Objects::nonNull)
                        .collect(java.util.stream.Collectors.toSet());
                List<Long> sharedTaskIds = new ArrayList<>();
                for (ChiaSeLich s : acceptedShares) {
                    myShareByTaskId.put(s.getTaskId(), s);
                    if (!ownedIds.contains(s.getTaskId())) {
                        sharedTaskIds.add(s.getTaskId());
                    }
                }
                if (!sharedTaskIds.isEmpty()) {
                    tasks.addAll(taskRepository.findAllById(sharedTaskIds));
                }
            }
        }

        List<Long> allTaskIds = tasks.stream().map(CongViec::getId).filter(Objects::nonNull).distinct().toList();
        List<KhoiThoiGian> blocks = timeBlockRepository.findByUserId(userId);
        Map<Long, KhoiThoiGian> blockMap = new HashMap<>();
        for (KhoiThoiGian b : blocks) {
            if (b.getTaskId() != null) {
                blockMap.put(b.getTaskId(), b);
            }
        }
        if (!allTaskIds.isEmpty()) {
            for (KhoiThoiGian sb : timeBlockRepository.findByTaskIdIn(allTaskIds)) {
                if (sb.getTaskId() != null && !blockMap.containsKey(sb.getTaskId())) {
                    blockMap.put(sb.getTaskId(), sb);
                }
            }
        }

        Map<Long, Long> acceptedCountByTaskId = new HashMap<>();
        if (!allTaskIds.isEmpty()) {
            for (ChiaSeLich cs : scheduleShareRepository.findByTaskIdInAndStatus(allTaskIds, "ACCEPTED")) {
                acceptedCountByTaskId.merge(cs.getTaskId(), 1L, Long::sum);
            }
        }

        Set<Long> ownerIds = tasks.stream()
                .map(CongViec::getUserId)
                .filter(id -> id != null && !Objects.equals(id, userId))
                .collect(java.util.stream.Collectors.toSet());
        Map<Long, NguoiDung> ownerMap = ownerIds.isEmpty() ? Map.of()
                : userRepository.findAllById(ownerIds).stream()
                        .collect(java.util.stream.Collectors.toMap(NguoiDung::getId, u -> u));

        Map<Long, DanhMuc> categoryMap = new HashMap<>();
        for (DanhMuc c : categoryRepository.findByUserId(userId)) {
            categoryMap.put(c.getId(), c);
        }

        Map<Long, List<CongViecCon>> subtasksByTaskId = new HashMap<>();
        List<Long> taskIds = tasks.stream().map(CongViec::getId).filter(Objects::nonNull).toList();
        if (!taskIds.isEmpty()) {
            for (CongViecCon subtask : subtaskRepository.findByTaskIdInOrderByOrderIndexAsc(taskIds)) {
                subtasksByTaskId.computeIfAbsent(subtask.getTaskId(), ignored -> new ArrayList<>()).add(subtask);
            }
        }

        List<CongViec> allUserTasks = workspaceId != null ? taskRepository.findByUserId(userId) : tasks;
        List<NhatKyThoiQuen> userHabitLogs = habitLogRepository.findByUserIdOrderByCheckInDateDesc(userId);
        Map<Long, Set<LocalDate>> habitCompletedDatesByTaskId = new HashMap<>();
        for (NhatKyThoiQuen habitLog : userHabitLogs) {
            if ("COMPLETED".equalsIgnoreCase(habitLog.getStatus())
                    && habitLog.getTaskId() != null
                    && habitLog.getCheckInDate() != null) {
                habitCompletedDatesByTaskId
                        .computeIfAbsent(habitLog.getTaskId(), ignored -> new HashSet<>())
                        .add(habitLog.getCheckInDate());
            }
        }

        LocalDate todayVn = LocalDate.now(VIETNAM_ZONE);
        Map<String, Set<LocalDate>> exactCoreCompletedDates = buildCompletedDatesByCoreTitle(
                allUserTasks, blockMap, habitCompletedDatesByTaskId, todayVn);
        Map<String, Set<LocalDate>> fuzzyDatesCache = new HashMap<>(exactCoreCompletedDates.size() * 2);

        List<TaskDto> dtos = new ArrayList<>(tasks.size());
        for (CongViec t : tasks) {
            KhoiThoiGian b = blockMap.get(t.getId());
            DanhMuc c = t.getCategoryId() != null ? categoryMap.get(t.getCategoryId()) : null;

            String categoryType = resolveCategoryType(c);

            OffsetDateTime start = (b != null) ? b.getStartTime()
                    : (t.getFixedStartTime() != null ? t.getFixedStartTime() : OffsetDateTime.now());
            OffsetDateTime end = (b != null) ? b.getEndTime()
                    : (t.getFixedEndTime() != null ? t.getFixedEndTime() : start.plusHours(1));

            String colorCode = (c != null && c.getColorCode() != null && !c.getColorCode().isBlank())
                    ? c.getColorCode()
                    : (b != null && b.getColorCode() != null && !b.getColorCode().isBlank()
                            && !"#6C5CE7".equalsIgnoreCase(b.getColorCode().trim())
                                    ? b.getColorCode()
                                    : resolveFallbackCategoryColor(categoryType));

            String effectiveNote = (t.getNote() != null && !t.getNote().trim().isEmpty())
                    ? t.getNote().trim()
                    : (b != null && b.getNote() != null && !b.getNote().trim().isEmpty())
                            ? b.getNote().trim()
                            : t.getDescription();

            // Calculate subtasks progress
            List<CongViecCon> subtasks = subtasksByTaskId.getOrDefault(t.getId(), List.of());
            int subtasksCount = subtasks.size();
            int completedSubtasks = (int) subtasks.stream().filter(s -> Boolean.TRUE.equals(s.getIsCompleted()))
                    .count();

            // Tính chuỗi ngày liên tiếp có bộ nhớ đệm HashMap theo tên lõi đã chuẩn hóa
            int streak = calculateFuzzyStreak(
                    t, b, exactCoreCompletedDates, fuzzyDatesCache, habitCompletedDatesByTaskId, todayVn);

            dtos.add(TaskDto.builder()
                    .id(t.getId())
                    .userId(t.getUserId())
                    .workspaceId(t.getWorkspaceId())
                    .categoryId(t.getCategoryId())
                    .categoryType(categoryType)
                    .title(t.getTitle())
                    .description(effectiveNote)
                    .note(effectiveNote)
                    .priority(t.getPriority())
                    .status(t.getStatus())
                    .eisenhowerQuadrant(t.getEisenhowerQuadrant() != null
                            ? t.getEisenhowerQuadrant()
                            : resolveDefaultQuadrant(t.getTitle(), effectiveNote, categoryType, t.getPriority(), start,
                                    Boolean.TRUE.equals(t.getIsRecurring())))
                    .startTime(start)
                    .endTime(end)
                    .estimatedDurationMinutes(t.getEstimatedDurationMinutes())
                    .actualDurationMinutes(t.getActualDurationMinutes() != null ? t.getActualDurationMinutes() : 0)
                    .isRecurring(t.getIsRecurring())
                    .recurrenceRule(t.getRecurrenceRule() != null ? t.getRecurrenceRule() : "DAILY")
                    .streakCount(streak)
                    .colorCode(colorCode)
                    .isAutoScheduled(b != null && Boolean.TRUE.equals(b.getIsAutoScheduled()))
                    .subtext("COMPLETED".equalsIgnoreCase(t.getStatus()) ? "✓ Đã hoàn thành"
                            : "IN_PROGRESS".equalsIgnoreCase(t.getStatus()) ? "• Đang làm" : "Cần làm")
                    .subtasksCount(subtasksCount)
                    .completedSubtasksCount(completedSubtasks)
                    .isLocked(Objects.equals(t.getUserId(), userId) ? Boolean.TRUE.equals(t.getIsLocked()) : false)
                    .locationName(t.getLocationName() != null ? t.getLocationName()
                            : (b != null ? b.getLocationName() : null))
                    .latitude(t.getLatitude() != null ? t.getLatitude() : (b != null ? b.getLatitude() : null))
                    .longitude(t.getLongitude() != null ? t.getLongitude() : (b != null ? b.getLongitude() : null))
                    .mapUrl(t.getMapUrl() != null ? t.getMapUrl() : (b != null ? b.getMapUrl() : null))
                    .enableNearbySuggestion(Boolean.TRUE.equals(t.getEnableNearbySuggestion())
                            || (b != null && Boolean.TRUE.equals(b.getEnableNearbySuggestion())))
                    .isShared(!Objects.equals(t.getUserId(), userId))
                    .sharePermission(Objects.equals(t.getUserId(), userId)
                            ? "OWNER"
                            : (myShareByTaskId.containsKey(t.getId()) ? myShareByTaskId.get(t.getId()).getPermission()
                                    : "VIEWER"))
                    .sharedByName(!Objects.equals(t.getUserId(), userId) && ownerMap.containsKey(t.getUserId())
                            ? ownerMap.get(t.getUserId()).getFullName()
                            : null)
                    .sharedByEmail(!Objects.equals(t.getUserId(), userId) && ownerMap.containsKey(t.getUserId())
                            ? ownerMap.get(t.getUserId()).getEmail()
                            : null)
                    .shareCode(Objects.equals(t.getUserId(), userId) ? t.getShareCode() : null)
                    .participantCount(acceptedCountByTaskId.getOrDefault(t.getId(), 0L) > 0
                            ? acceptedCountByTaskId.get(t.getId()).intValue() + 1
                            : 0)
                    .build());
        }
        return dtos;
    }

    @Transactional
    public TaskDto createTask(Long userId, TaskDto dto) {
        Long workspaceId = dto.getWorkspaceId();
        if (workspaceId == null) {
            workspaceId = workspaceRepository.findByUserIdAndWorkspaceTypeOrderByIdAsc(userId, "PERSONAL")
                    .stream()
                    .findFirst()
                    .or(() -> workspaceRepository.findFirstByUserIdOrderByIdAsc(userId))
                    .map(KhongGianLamViec::getId)
                    .orElseThrow(() -> new ResourceNotFoundException("Tài khoản chưa có không gian làm việc."));
        }
        if (!workspaceRepository.existsByIdAndUserId(workspaceId, userId)) {
            throw new ResourceNotFoundException("Không tìm thấy không gian làm việc.");
        }
        if (dto.getTitle() == null || dto.getTitle().isBlank() || dto.getTitle().trim().length() > 255) {
            throw new IllegalArgumentException("Tên công việc không được để trống.");
        }

        // Find matching category by type name (O(1) HashMap lookup)
        Long categoryId = dto.getCategoryId();
        if (categoryId == null && dto.getCategoryType() != null) {
            String catName = CATEGORY_TYPE_TO_NAME.getOrDefault(
                    dto.getCategoryType().trim().toUpperCase(Locale.ROOT), "Công việc");

            for (DanhMuc c : categoryRepository.findByUserIdAndWorkspaceId(userId, workspaceId)) {
                if (c.getName() != null && c.getName().equalsIgnoreCase(catName)) {
                    categoryId = c.getId();
                    break;
                }
            }
        }
        String resolvedCategoryColor = resolveFallbackCategoryColor(dto.getCategoryType());
        DanhMuc loadedCategory = null;
        if (categoryId != null) {
            DanhMuc category = categoryRepository.findByIdAndUserId(categoryId, userId)
                    .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy nhóm công việc."));
            if (category.getWorkspaceId() != null && !workspaceId.equals(category.getWorkspaceId())) {
                throw new IllegalArgumentException("Nhóm công việc không thuộc không gian đã chọn.");
            }
            loadedCategory = category;
            if (category.getColorCode() != null && !category.getColorCode().isBlank()) {
                resolvedCategoryColor = category.getColorCode();
            }
        }

        String taskNote = dto.getNote() != null && !dto.getNote().trim().isEmpty()
                ? dto.getNote().trim()
                : (dto.getDescription() != null ? dto.getDescription().trim() : null);
        validateTaskMetadataBounds(taskNote, dto.getLocationName(), dto.getMapUrl(), dto.getLatitude(),
                dto.getLongitude(), dto.getColorCode());

        String priority = dto.getPriority() != null
                ? normalizeChoice(dto.getPriority(), Set.of("LOW", "MEDIUM", "HIGH", "URGENT"), "Mức độ ưu tiên")
                : "MEDIUM";
        String effectiveCategoryType = dto.getCategoryType() != null && !dto.getCategoryType().isBlank()
                ? dto.getCategoryType()
                : resolveCategoryType(loadedCategory);
        String quadrant = dto.getEisenhowerQuadrant() != null
                ? normalizeChoice(dto.getEisenhowerQuadrant(), Set.of("DO_FIRST", "SCHEDULE", "DELEGATE", "DONT_DO"),
                        "Phân loại ưu tiên")
                : resolveDefaultQuadrant(
                        dto.getTitle(),
                        taskNote,
                        effectiveCategoryType,
                        priority,
                        dto.getStartTime(),
                        Boolean.TRUE.equals(dto.getIsRecurring()));
        String status = dto.getStatus() != null
                ? normalizeChoice(dto.getStatus(), Set.of("TODO", "IN_PROGRESS", "COMPLETED", "CANCELLED", "OVERDUE"),
                        "Trạng thái công việc")
                : "TODO";
        if (dto.getRecurrenceRule() != null) {
            dto.setRecurrenceRule(normalizeChoice(dto.getRecurrenceRule(),
                    Set.of("DAILY", "WEEKDAYS", "WEEKLY", "MONTHLY"), "Quy tắc lặp lại"));
        }
        if (dto.getCategoryType() != null) {
            normalizeChoice(dto.getCategoryType(), Set.of("WORK", "STUDY", "HEALTH", "ENTERTAINMENT"),
                    "Nhóm công việc");
        }
        if (dto.getEstimatedDurationMinutes() != null
                && (dto.getEstimatedDurationMinutes() < 1 || dto.getEstimatedDurationMinutes() > 1440)) {
            throw new IllegalArgumentException("Thời lượng ước tính phải từ 1 đến 1440 phút.");
        }
        if (dto.getActualDurationMinutes() != null && dto.getActualDurationMinutes() < 0) {
            throw new IllegalArgumentException("Thời lượng thực tế không hợp lệ.");
        }
        String candidateNote = dto.getNote() != null ? dto.getNote().trim()
                : (dto.getDescription() != null ? dto.getDescription().trim() : null);
        validateTaskMetadataBounds(candidateNote, dto.getLocationName(), dto.getMapUrl(), dto.getLatitude(),
                dto.getLongitude(), dto.getColorCode());
        ensurePasswordLinkedBeforeLock(userId, dto.getIsLocked());

        String detectedRecurrence = dto.getIsRecurring() == null
                ? TaskStreakMatcher.detectRecurrenceRule(dto.getTitle(), taskNote)
                : null;
        boolean effectiveIsRecurring = dto.getIsRecurring() != null
                ? Boolean.TRUE.equals(dto.getIsRecurring())
                : detectedRecurrence != null;
        String effectiveRecurrenceRule = dto.getRecurrenceRule() != null
                ? dto.getRecurrenceRule().trim().toUpperCase(Locale.ROOT)
                : (effectiveIsRecurring ? (detectedRecurrence != null ? detectedRecurrence : "DAILY") : null);

        CongViec task = CongViec.builder()
                .userId(userId)
                .workspaceId(workspaceId)
                .categoryId(categoryId)
                .title(dto.getTitle().trim())
                .description(taskNote)
                .note(taskNote)
                .priority(priority)
                .status(status)
                .completedAt("COMPLETED".equalsIgnoreCase(status) ? OffsetDateTime.now() : null)
                .eisenhowerQuadrant(quadrant.trim().toUpperCase(Locale.ROOT))
                .isRecurring(effectiveIsRecurring)
                .recurrenceRule(effectiveRecurrenceRule)
                .estimatedDurationMinutes(
                        dto.getEstimatedDurationMinutes() != null ? dto.getEstimatedDurationMinutes() : 60)
                .actualDurationMinutes(dto.getActualDurationMinutes() != null ? dto.getActualDurationMinutes() : 0)
                .isLocked(Boolean.TRUE.equals(dto.getIsLocked()))
                .locationName(trimToNull(dto.getLocationName()))
                .latitude(dto.getLatitude())
                .longitude(dto.getLongitude())
                .mapUrl(trimToNull(dto.getMapUrl()))
                .enableNearbySuggestion(Boolean.TRUE.equals(dto.getEnableNearbySuggestion()))
                .build();

        CongViec savedTask = taskRepository.save(task);

        OffsetDateTime start = dto.getStartTime() != null ? dto.getStartTime() : OffsetDateTime.now();
        OffsetDateTime end = dto.getEndTime() != null ? dto.getEndTime() : start.plusHours(1);
        if (!end.isAfter(start)) {
            throw new IllegalArgumentException("Giờ kết thúc phải sau giờ bắt đầu.");
        }

        String effectiveBlockColor = (dto.getColorCode() != null && !dto.getColorCode().isBlank())
                ? dto.getColorCode().trim()
                : resolvedCategoryColor;

        KhoiThoiGian block = KhoiThoiGian.builder()
                .userId(userId)
                .taskId(savedTask.getId())
                .title(savedTask.getTitle())
                .startTime(start)
                .endTime(end)
                .colorCode(effectiveBlockColor)
                .isAutoScheduled(Boolean.TRUE.equals(dto.getIsAutoScheduled()))
                .note(taskNote)
                .isLocked(Boolean.TRUE.equals(dto.getIsLocked()))
                .locationName(savedTask.getLocationName())
                .latitude(savedTask.getLatitude())
                .longitude(savedTask.getLongitude())
                .mapUrl(savedTask.getMapUrl())
                .enableNearbySuggestion(savedTask.getEnableNearbySuggestion())
                .build();

        timeBlockRepository.save(block);

        dto.setId(savedTask.getId());
        dto.setUserId(userId);
        dto.setWorkspaceId(workspaceId);
        dto.setColorCode(effectiveBlockColor);
        dto.setNote(taskNote);
        dto.setDescription(taskNote);
        dto.setEisenhowerQuadrant(quadrant);
        dto.setActualDurationMinutes(savedTask.getActualDurationMinutes());
        dto.setIsLocked(savedTask.getIsLocked());
        dto.setLocationName(savedTask.getLocationName());
        dto.setLatitude(savedTask.getLatitude());
        dto.setLongitude(savedTask.getLongitude());
        dto.setMapUrl(savedTask.getMapUrl());
        dto.setEnableNearbySuggestion(savedTask.getEnableNearbySuggestion());
        return dto;
    }

    @Transactional
    public TaskDto updateTask(Long userId, Long taskId, TaskDto dto) {
        CongViec task = requireEditableTask(userId, taskId);
        boolean isOwner = Objects.equals(task.getUserId(), userId);
        Long ownerId = task.getUserId();

        if (dto.getTitle() != null && (dto.getTitle().isBlank() || dto.getTitle().trim().length() > 255)) {
            throw new IllegalArgumentException("Tên công việc phải có từ 1 đến 255 ký tự.");
        }
        String priority = dto.getPriority() != null
                ? normalizeChoice(dto.getPriority(), Set.of("LOW", "MEDIUM", "HIGH", "URGENT"), "Mức độ ưu tiên")
                : null;
        String quadrant = dto.getEisenhowerQuadrant() != null
                ? normalizeChoice(dto.getEisenhowerQuadrant(), Set.of("DO_FIRST", "SCHEDULE", "DELEGATE", "DONT_DO"),
                        "Phân loại ưu tiên")
                : null;
        String status = dto.getStatus() != null
                ? normalizeChoice(dto.getStatus(), Set.of("TODO", "IN_PROGRESS", "COMPLETED", "CANCELLED", "OVERDUE"),
                        "Trạng thái công việc")
                : null;
        String recurrenceRule = dto.getRecurrenceRule() != null
                ? normalizeChoice(dto.getRecurrenceRule(), Set.of("DAILY", "WEEKDAYS", "WEEKLY", "MONTHLY"),
                        "Quy tắc lặp lại")
                : null;
        if (dto.getCategoryType() != null) {
            normalizeChoice(dto.getCategoryType(), Set.of("WORK", "STUDY", "HEALTH", "ENTERTAINMENT"),
                    "Nhóm công việc");
        }
        if (dto.getEstimatedDurationMinutes() != null
                && (dto.getEstimatedDurationMinutes() < 1 || dto.getEstimatedDurationMinutes() > 1440)) {
            throw new IllegalArgumentException("Thời lượng ước tính phải từ 1 đến 1440 phút.");
        }
        if (dto.getActualDurationMinutes() != null && dto.getActualDurationMinutes() < 0) {
            throw new IllegalArgumentException("Thời lượng thực tế không hợp lệ.");
        }
        String candidateNote = dto.getNote() != null ? dto.getNote().trim()
                : (dto.getDescription() != null ? dto.getDescription().trim() : null);
        validateTaskMetadataBounds(candidateNote, dto.getLocationName(), dto.getMapUrl(), dto.getLatitude(),
                dto.getLongitude(), dto.getColorCode());

        String oldStatus = task.getStatus();

        if (dto.getTitle() != null && !dto.getTitle().trim().isEmpty()) {
            task.setTitle(dto.getTitle().trim());
        }
        if (dto.getNote() != null) {
            task.setNote(dto.getNote().trim());
            task.setDescription(dto.getNote().trim());
        } else if (dto.getDescription() != null) {
            task.setNote(dto.getDescription().trim());
            task.setDescription(dto.getDescription().trim());
        }
        if (priority != null) {
            task.setPriority(priority);
        }
        if (quadrant != null) {
            task.setEisenhowerQuadrant(quadrant);
        }
        if (status != null) {
            task.setStatus(status);
            if ("COMPLETED".equals(status) && !"COMPLETED".equalsIgnoreCase(oldStatus)) {
                task.setCompletedAt(OffsetDateTime.now());
            } else if (!"COMPLETED".equals(status) && "COMPLETED".equalsIgnoreCase(oldStatus)) {
                task.setCompletedAt(null);
            }
            if (task.getBoardStatus() != null) {
                if ("COMPLETED".equals(status)) {
                    task.setBoardStatus("DONE");
                } else if ("DONE".equalsIgnoreCase(task.getBoardStatus())) {
                    task.setBoardStatus("IN_PROGRESS".equals(status) ? "IN_PROGRESS" : "TODO");
                }
            }
        }
        if (dto.getIsRecurring() != null) {
            task.setIsRecurring(dto.getIsRecurring());
        }
        if (recurrenceRule != null) {
            task.setRecurrenceRule(recurrenceRule);
        }
        if (dto.getEstimatedDurationMinutes() != null) {
            task.setEstimatedDurationMinutes(dto.getEstimatedDurationMinutes());
        }
        if (dto.getActualDurationMinutes() != null) {
            task.setActualDurationMinutes(dto.getActualDurationMinutes());
        }
        if (isOwner && dto.getCategoryId() != null) {
            DanhMuc category = categoryRepository.findByIdAndUserId(dto.getCategoryId(), ownerId)
                    .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy nhóm công việc."));
            Long targetWorkspaceId = dto.getWorkspaceId() != null ? dto.getWorkspaceId() : task.getWorkspaceId();
            if (category.getWorkspaceId() != null && targetWorkspaceId != null
                    && !category.getWorkspaceId().equals(targetWorkspaceId)) {
                throw new IllegalArgumentException("Nhóm công việc không thuộc không gian hiện tại.");
            }
            task.setCategoryId(dto.getCategoryId());
        } else if (isOwner && dto.getCategoryType() != null) {
            String catName = "Công việc";
            if ("STUDY".equalsIgnoreCase(dto.getCategoryType()))
                catName = "Học tập";
            else if ("HEALTH".equalsIgnoreCase(dto.getCategoryType()))
                catName = "Sức khỏe";
            else if ("ENTERTAINMENT".equalsIgnoreCase(dto.getCategoryType()))
                catName = "Giải trí";

            Long targetWorkspaceId = dto.getWorkspaceId() != null ? dto.getWorkspaceId() : task.getWorkspaceId();
            List<DanhMuc> categories = targetWorkspaceId != null
                    ? categoryRepository.findByUserIdAndWorkspaceId(ownerId, targetWorkspaceId)
                    : categoryRepository.findByUserId(ownerId);
            for (DanhMuc c : categories) {
                if (c.getName().equalsIgnoreCase(catName)) {
                    task.setCategoryId(c.getId());
                    break;
                }
            }
        }
        if (isOwner && dto.getWorkspaceId() != null) {
            if (!workspaceRepository.existsByIdAndUserId(dto.getWorkspaceId(), ownerId)) {
                throw new ResourceNotFoundException("Không tìm thấy không gian làm việc.");
            }
            if (task.getCategoryId() != null) {
                DanhMuc existingCategory = categoryRepository.findByIdAndUserId(task.getCategoryId(), ownerId)
                        .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy nhóm công việc."));
                if (existingCategory.getWorkspaceId() != null
                        && !existingCategory.getWorkspaceId().equals(dto.getWorkspaceId())) {
                    throw new IllegalArgumentException("Hãy chọn nhóm thuộc không gian làm việc mới.");
                }
            }
            task.setWorkspaceId(dto.getWorkspaceId());
        }
        List<KhoiThoiGian> userBlocks = timeBlockRepository.findByUserId(ownerId);
        KhoiThoiGian existingTaskBlock = timeBlockRepository.findFirstByTaskId(taskId)
                .orElseGet(() -> userBlocks.stream()
                        .filter(block -> taskId.equals(block.getTaskId())).findFirst().orElse(null));
        OffsetDateTime resultingStart = dto.getStartTime();
        OffsetDateTime resultingEnd = dto.getEndTime();
        if (existingTaskBlock != null) {
            resultingStart = resultingStart != null ? resultingStart : existingTaskBlock.getStartTime();
            resultingEnd = resultingEnd != null ? resultingEnd : existingTaskBlock.getEndTime();
        } else if (resultingStart != null || resultingEnd != null) {
            resultingStart = resultingStart != null ? resultingStart : OffsetDateTime.now();
            resultingEnd = resultingEnd != null ? resultingEnd : resultingStart.plusHours(1);
        }
        if (resultingStart != null && resultingEnd != null && !resultingEnd.isAfter(resultingStart)) {
            throw new IllegalArgumentException("Giờ kết thúc phải sau giờ bắt đầu.");
        }
        if (priority != null && quadrant == null) {
            String effectiveCategoryType = dto.getCategoryType();
            if ((effectiveCategoryType == null || effectiveCategoryType.isBlank()) && task.getCategoryId() != null) {
                effectiveCategoryType = categoryRepository.findByIdAndUserId(task.getCategoryId(), ownerId)
                        .map(this::resolveCategoryType)
                        .orElse("WORK");
            }
            task.setEisenhowerQuadrant(resolveDefaultQuadrant(
                    task.getTitle(),
                    task.getNote(),
                    effectiveCategoryType,
                    priority,
                    resultingStart != null ? resultingStart : task.getDueDate(),
                    Boolean.TRUE.equals(task.getIsRecurring())));
        }
        if (dto.getIsLocked() != null) {
            if (!isOwner && !Objects.equals(dto.getIsLocked(), Boolean.TRUE.equals(task.getIsLocked()))) {
                throw new IllegalArgumentException("Chỉ chủ sở hữu mới có quyền khóa riêng tư lịch trình này.");
            }
            if (isOwner) {
                if (Boolean.TRUE.equals(dto.getIsLocked()) && !Boolean.TRUE.equals(task.getIsLocked())) {
                    ensurePasswordLinkedBeforeLock(ownerId, true);
                }
                task.setIsLocked(dto.getIsLocked());
            }
        }
        if (dto.getLocationName() != null) {
            String trimmedLoc = dto.getLocationName().trim();
            task.setLocationName(trimmedLoc.isEmpty() ? null : trimmedLoc);
            if (trimmedLoc.isEmpty()) {
                task.setLatitude(null);
                task.setLongitude(null);
                task.setMapUrl(null);
            }
        }
        if (dto.getLatitude() != null) {
            task.setLatitude(dto.getLatitude());
        }
        if (dto.getLongitude() != null) {
            task.setLongitude(dto.getLongitude());
        }
        if (dto.getMapUrl() != null) {
            String trimmedUrl = dto.getMapUrl().trim();
            task.setMapUrl(trimmedUrl.isEmpty() ? null : trimmedUrl);
        }
        if (dto.getEnableNearbySuggestion() != null) {
            task.setEnableNearbySuggestion(dto.getEnableNearbySuggestion());
        }
        CongViec updatedTask = taskRepository.save(task);

        String updatedCategoryColor = null;
        if (updatedTask.getCategoryId() != null) {
            updatedCategoryColor = categoryRepository.findByIdAndUserId(updatedTask.getCategoryId(), ownerId)
                    .map(DanhMuc::getColorCode)
                    .filter(col -> col != null && !col.isBlank())
                    .orElse(null);
        }

        // Update corresponding TimeBlock if time or title changed
        boolean foundBlock = false;
        OffsetDateTime currentBlockStart = null;
        OffsetDateTime currentBlockEnd = null;

        if (existingTaskBlock != null) {
            if (dto.getTitle() != null && !dto.getTitle().trim().isEmpty()) {
                existingTaskBlock.setTitle(dto.getTitle().trim());
            } else {
                existingTaskBlock.setTitle(updatedTask.getTitle());
            }
            if (dto.getStartTime() != null)
                existingTaskBlock.setStartTime(dto.getStartTime());
            if (dto.getEndTime() != null)
                existingTaskBlock.setEndTime(dto.getEndTime());
            if (updatedCategoryColor != null) {
                existingTaskBlock.setColorCode(updatedCategoryColor);
            } else if (dto.getColorCode() != null && !dto.getColorCode().isBlank()) {
                existingTaskBlock.setColorCode(dto.getColorCode().trim());
            }
            if (dto.getIsLocked() != null)
                existingTaskBlock.setIsLocked(dto.getIsLocked());
            existingTaskBlock.setLocationName(updatedTask.getLocationName());
            existingTaskBlock.setLatitude(updatedTask.getLatitude());
            existingTaskBlock.setLongitude(updatedTask.getLongitude());
            existingTaskBlock.setMapUrl(updatedTask.getMapUrl());
            existingTaskBlock.setEnableNearbySuggestion(updatedTask.getEnableNearbySuggestion());
            if (dto.getNote() != null) {
                existingTaskBlock.setNote(dto.getNote().trim());
            } else if (dto.getDescription() != null) {
                existingTaskBlock.setNote(dto.getDescription().trim());
            }
            timeBlockRepository.save(existingTaskBlock);
            currentBlockStart = existingTaskBlock.getStartTime();
            currentBlockEnd = existingTaskBlock.getEndTime();
            foundBlock = true;
        }

        // If no TimeBlock exists yet, create one if startTime is specified
        if (!foundBlock && (dto.getStartTime() != null || dto.getEndTime() != null)) {
            OffsetDateTime start = dto.getStartTime() != null ? dto.getStartTime() : OffsetDateTime.now();
            OffsetDateTime end = dto.getEndTime() != null ? dto.getEndTime() : start.plusHours(1);
            KhoiThoiGian newBlock = KhoiThoiGian.builder()
                    .userId(ownerId)
                    .taskId(taskId)
                    .title(updatedTask.getTitle())
                    .startTime(start)
                    .endTime(end)
                    .colorCode(dto.getColorCode() != null ? dto.getColorCode() : "#6C5CE7")
                    .isAutoScheduled(false)
                    .note(updatedTask.getNote())
                    .isLocked(updatedTask.getIsLocked())
                    .locationName(updatedTask.getLocationName())
                    .latitude(updatedTask.getLatitude())
                    .longitude(updatedTask.getLongitude())
                    .mapUrl(updatedTask.getMapUrl())
                    .enableNearbySuggestion(updatedTask.getEnableNearbySuggestion())
                    .build();
            timeBlockRepository.save(newBlock);
            currentBlockStart = start;
            currentBlockEnd = end;
        }

        // Đồng bộ check-in vào bảng nhatkythoiquen khi hoàn thành (hoặc hủy hoàn thành)
        // công việc lặp lại
        // hoặc công việc nối tiếp chuỗi hoạt động tương đồng trong những ngày liên tiếp
        if (status != null && ("COMPLETED".equals(status) || "COMPLETED".equalsIgnoreCase(oldStatus))) {
            KhoiThoiGian syncedBlock = userBlocks.stream()
                    .filter(b -> taskId.equals(b.getTaskId()))
                    .findFirst()
                    .orElse(null);
            LocalDate todayVn = LocalDate.now(VIETNAM_ZONE);
            LocalDate effectiveCheckInDate = currentBlockStart != null
                    ? currentBlockStart.atZoneSameInstant(VIETNAM_ZONE).toLocalDate()
                    : resolveEffectiveDate(updatedTask, syncedBlock, todayVn);
            syncHabitLogForStreak(ownerId, updatedTask, syncedBlock, userBlocks, status, effectiveCheckInDate);
        }

        // Feature 6: Recurring Task Handling
        // If the task was just completed and is recurring, spawn the next recurrence
        // instance!
        if ("COMPLETED".equals(status) && !"COMPLETED".equalsIgnoreCase(oldStatus)
                && Boolean.TRUE.equals(updatedTask.getIsRecurring())) {
            String blockColor = userBlocks.stream()
                    .filter(b -> taskId.equals(b.getTaskId()) && b.getColorCode() != null)
                    .map(KhoiThoiGian::getColorCode)
                    .findFirst()
                    .orElse(dto.getColorCode() != null ? dto.getColorCode() : "#426C67");
            spawnNextRecurrence(ownerId, updatedTask, currentBlockStart, currentBlockEnd, blockColor, userBlocks);
        }

        OffsetDateTime resolvedStart = currentBlockStart != null
                ? currentBlockStart
                : (dto.getStartTime() != null ? dto.getStartTime() : updatedTask.getFixedStartTime());
        OffsetDateTime resolvedEnd = currentBlockEnd != null
                ? currentBlockEnd
                : (dto.getEndTime() != null ? dto.getEndTime() : updatedTask.getFixedEndTime());

        String resolvedCategoryType = dto.getCategoryType();
        if ((resolvedCategoryType == null || resolvedCategoryType.isBlank()) && updatedTask.getCategoryId() != null) {
            DanhMuc updatedCat = categoryRepository.findByIdAndUserId(updatedTask.getCategoryId(), ownerId)
                    .orElse(null);
            if (updatedCat != null && updatedCat.getName() != null) {
                if ("Học tập".equalsIgnoreCase(updatedCat.getName()))
                    resolvedCategoryType = "STUDY";
                else if ("Sức khỏe".equalsIgnoreCase(updatedCat.getName()))
                    resolvedCategoryType = "HEALTH";
                else if ("Giải trí".equalsIgnoreCase(updatedCat.getName()))
                    resolvedCategoryType = "ENTERTAINMENT";
                else
                    resolvedCategoryType = "WORK";
            }
        }
        String resolvedBlockColor = updatedCategoryColor != null
                ? updatedCategoryColor
                : (dto.getColorCode() != null && !dto.getColorCode().isBlank() ? dto.getColorCode().trim() : null);

        return TaskDto.builder()
                .id(updatedTask.getId())
                .userId(ownerId)
                .workspaceId(updatedTask.getWorkspaceId())
                .categoryId(updatedTask.getCategoryId())
                .categoryType(resolvedCategoryType)
                .title(updatedTask.getTitle())
                .description(updatedTask.getDescription())
                .note(updatedTask.getNote())
                .priority(updatedTask.getPriority())
                .status(updatedTask.getStatus())
                .eisenhowerQuadrant(updatedTask.getEisenhowerQuadrant())
                .startTime(resolvedStart)
                .endTime(resolvedEnd)
                .colorCode(resolvedBlockColor)
                .estimatedDurationMinutes(updatedTask.getEstimatedDurationMinutes())
                .actualDurationMinutes(updatedTask.getActualDurationMinutes())
                .isRecurring(updatedTask.getIsRecurring())
                .recurrenceRule(updatedTask.getRecurrenceRule())
                .isLocked(updatedTask.getIsLocked())
                .locationName(updatedTask.getLocationName())
                .latitude(updatedTask.getLatitude())
                .longitude(updatedTask.getLongitude())
                .mapUrl(updatedTask.getMapUrl())
                .enableNearbySuggestion(updatedTask.getEnableNearbySuggestion())
                .build();
    }

    /**
     * Tự động tạo lần lặp tiếp theo cho thói quen / công việc lặp lại
     */
    private void spawnNextRecurrence(
            Long userId,
            CongViec completedTask,
            OffsetDateTime baseStart,
            OffsetDateTime baseEnd,
            String colorCode,
            List<KhoiThoiGian> existingBlocks) {
        try {
            OffsetDateTime startRef = baseStart != null ? baseStart : OffsetDateTime.now();
            OffsetDateTime endRef = baseEnd != null ? baseEnd : startRef.plusHours(1);

            String rule = completedTask.getRecurrenceRule() != null ? completedTask.getRecurrenceRule().toUpperCase()
                    : "DAILY";
            OffsetDateTime nextStart;
            OffsetDateTime nextEnd;

            if ("WEEKDAYS".equals(rule)) {
                nextStart = startRef.plusDays(1);
                while (nextStart.getDayOfWeek() == DayOfWeek.SATURDAY || nextStart.getDayOfWeek() == DayOfWeek.SUNDAY) {
                    nextStart = nextStart.plusDays(1);
                }
                long duration = java.time.Duration.between(startRef, endRef).toMinutes();
                nextEnd = nextStart.plusMinutes(Math.max(duration, 30));
            } else if ("WEEKLY".equals(rule)) {
                nextStart = startRef.plusDays(7);
                nextEnd = endRef.plusDays(7);
            } else if ("MONTHLY".equals(rule)) {
                nextStart = startRef.plusMonths(1);
                nextEnd = endRef.plusMonths(1);
            } else {
                nextStart = startRef.plusDays(1);
                nextEnd = endRef.plusDays(1);
            }

            Long rootParentId = completedTask.getParentTaskId() != null ? completedTask.getParentTaskId()
                    : completedTask.getId();
            LocalDate nextLocalDate = nextStart.atZoneSameInstant(VIETNAM_ZONE).toLocalDate();

            // Chống sinh trùng bản lặp nếu người dùng bật/tắt hoàn thành nhiều lần
            Map<Long, KhoiThoiGian> blockByTask = new HashMap<>();
            for (KhoiThoiGian b : existingBlocks) {
                if (b.getTaskId() != null) {
                    blockByTask.put(b.getTaskId(), b);
                }
            }
            for (CongViec candidate : taskRepository.findByUserId(userId)) {
                if (Objects.equals(candidate.getId(), completedTask.getId())
                        || "CANCELLED".equalsIgnoreCase(candidate.getStatus())) {
                    continue;
                }
                boolean sameSeries = Objects.equals(candidate.getParentTaskId(), rootParentId)
                        || (Boolean.TRUE.equals(candidate.getIsRecurring())
                                && completedTask.getTitle() != null
                                && completedTask.getTitle().trim().equalsIgnoreCase(
                                        candidate.getTitle() != null ? candidate.getTitle().trim() : ""));
                if (!sameSeries)
                    continue;
                KhoiThoiGian cb = blockByTask.get(candidate.getId());
                if (cb != null && cb.getStartTime() != null
                        && cb.getStartTime().atZoneSameInstant(VIETNAM_ZONE).toLocalDate().equals(nextLocalDate)) {
                    return;
                }
            }

            CongViec nextTask = CongViec.builder()
                    .userId(userId)
                    .workspaceId(completedTask.getWorkspaceId())
                    .categoryId(completedTask.getCategoryId())
                    .title(completedTask.getTitle())
                    .description(completedTask.getDescription())
                    .note(completedTask.getNote())
                    .priority(completedTask.getPriority())
                    .status("TODO")
                    .eisenhowerQuadrant(completedTask.getEisenhowerQuadrant())
                    .isRecurring(true)
                    .recurrenceRule(completedTask.getRecurrenceRule())
                    .parentTaskId(rootParentId)
                    .estimatedDurationMinutes(completedTask.getEstimatedDurationMinutes())
                    .actualDurationMinutes(0)
                    .isLocked(completedTask.getIsLocked())
                    .locationName(completedTask.getLocationName())
                    .latitude(completedTask.getLatitude())
                    .longitude(completedTask.getLongitude())
                    .mapUrl(completedTask.getMapUrl())
                    .enableNearbySuggestion(completedTask.getEnableNearbySuggestion())
                    .build();

            CongViec savedNext = taskRepository.save(nextTask);

            KhoiThoiGian nextBlock = KhoiThoiGian.builder()
                    .userId(userId)
                    .taskId(savedNext.getId())
                    .title(savedNext.getTitle())
                    .startTime(nextStart)
                    .endTime(nextEnd)
                    .colorCode(colorCode != null ? colorCode : "#426C67")
                    .isAutoScheduled(false)
                    .note(savedNext.getNote())
                    .isLocked(savedNext.getIsLocked())
                    .locationName(savedNext.getLocationName())
                    .latitude(savedNext.getLatitude())
                    .longitude(savedNext.getLongitude())
                    .mapUrl(savedNext.getMapUrl())
                    .enableNearbySuggestion(savedNext.getEnableNearbySuggestion())
                    .build();
            timeBlockRepository.save(nextBlock);

            log.info("Da tu dong tao lan lap ke tiep cho cong viec #{} vao {}", savedNext.getId(), nextStart);
        } catch (Exception e) {
            log.error("Loi khi tao lan lap ke tiep: {}", e.getMessage());
        }
    }

    /**
     * Gom nhóm các ngày hoàn thành theo tên công việc lõi đã chuẩn hóa vào HashMap (1 lượt O(N)).
     */
    private Map<String, Set<LocalDate>> buildCompletedDatesByCoreTitle(
            List<CongViec> allUserTasks,
            Map<Long, KhoiThoiGian> blockMap,
            Map<Long, Set<LocalDate>> habitCompletedDatesByTaskId,
            LocalDate todayVn) {
        Map<String, Set<LocalDate>> datesByCore = new HashMap<>(allUserTasks.size() * 2);
        for (CongViec candidate : allUserTasks) {
            if ("CANCELLED".equalsIgnoreCase(candidate.getStatus())) {
                continue;
            }
            KhoiThoiGian candidateBlock = blockMap.get(candidate.getId());
            String candidateLocation = resolveEffectiveLocation(candidate, candidateBlock);
            String coreTitle = TaskStreakMatcher.normalizeCoreTitle(candidate.getTitle(), candidateLocation);
            if (coreTitle.isEmpty()) {
                continue;
            }
            boolean completed = "COMPLETED".equalsIgnoreCase(candidate.getStatus());
            Set<LocalDate> habitDates = habitCompletedDatesByTaskId.get(candidate.getId());
            if (!completed && (habitDates == null || habitDates.isEmpty())) {
                continue;
            }
            Set<LocalDate> bucket = datesByCore.computeIfAbsent(coreTitle, ignored -> new HashSet<>());
            if (completed) {
                LocalDate effectiveDate = resolveEffectiveDate(candidate, candidateBlock, todayVn);
                if (effectiveDate != null) {
                    bucket.add(effectiveDate);
                }
            }
            if (habitDates != null && !habitDates.isEmpty()) {
                bucket.addAll(habitDates);
            }
        }
        return datesByCore;
    }

    /**
     * Tính chuỗi ngày liên tiếp (Streak) bằng bộ quy tắc so khớp tên công việc gần giống nhau,
     * sử dụng HashMap memoization theo tên lõi để tránh lặp so khớp mờ O(N^2).
     */
    private int calculateFuzzyStreak(
            CongViec target,
            KhoiThoiGian targetBlock,
            Map<String, Set<LocalDate>> exactCoreCompletedDates,
            Map<String, Set<LocalDate>> fuzzyDatesCache,
            Map<Long, Set<LocalDate>> habitCompletedDatesByTaskId,
            LocalDate todayVn) {
        if ("CANCELLED".equalsIgnoreCase(target.getStatus())) {
            return 0;
        }
        String targetLocation = resolveEffectiveLocation(target, targetBlock);
        String targetCore = TaskStreakMatcher.normalizeCoreTitle(target.getTitle(), targetLocation);
        LocalDate targetDate = resolveEffectiveDate(target, targetBlock, todayVn);
        boolean targetCompleted = "COMPLETED".equalsIgnoreCase(target.getStatus());
        boolean isRecurring = Boolean.TRUE.equals(target.getIsRecurring());
        String recurrenceRule = target.getRecurrenceRule();

        Set<LocalDate> matchedCompletedDates;
        if (!targetCore.isEmpty()) {
            matchedCompletedDates = fuzzyDatesCache.computeIfAbsent(targetCore, key -> {
                Set<LocalDate> merged = new HashSet<>();
                Set<LocalDate> exact = exactCoreCompletedDates.get(key);
                if (exact != null) {
                    merged.addAll(exact);
                }
                for (Map.Entry<String, Set<LocalDate>> entry : exactCoreCompletedDates.entrySet()) {
                    if (!key.equals(entry.getKey())
                            && TaskStreakMatcher.areNormalizedCoresSimilar(key, entry.getKey())) {
                        merged.addAll(entry.getValue());
                    }
                }
                return merged;
            });
        } else {
            matchedCompletedDates = new HashSet<>();
            if (targetCompleted && targetDate != null) {
                matchedCompletedDates.add(targetDate);
            }
            Set<LocalDate> selfHabitDates = habitCompletedDatesByTaskId.get(target.getId());
            if (selfHabitDates != null) {
                matchedCompletedDates.addAll(selfHabitDates);
            }
        }

        // Bảo toàn lịch sử check-in riêng của bản thân task lặp lại dù tên phiên bản khác đôi chút
        Set<LocalDate> ownHabitDates = target.getId() != null ? habitCompletedDatesByTaskId.get(target.getId()) : null;
        if (ownHabitDates != null && !ownHabitDates.isEmpty()) {
            matchedCompletedDates = new HashSet<>(matchedCompletedDates);
            matchedCompletedDates.addAll(ownHabitDates);
        }

        int consecutiveDays = TaskStreakMatcher.computeConsecutiveStreak(
                matchedCompletedDates,
                targetDate,
                targetCompleted,
                todayVn,
                isRecurring,
                recurrenceRule);

        if (isRecurring && ownHabitDates != null && !ownHabitDates.isEmpty()
                && targetDate != null && targetDate.isBefore(todayVn)) {
            int todayStreak = TaskStreakMatcher.computeConsecutiveStreak(
                    matchedCompletedDates,
                    todayVn,
                    ownHabitDates.contains(todayVn) || targetCompleted,
                    todayVn,
                    true,
                    recurrenceRule);
            consecutiveDays = Math.max(consecutiveDays, todayStreak);
        }

        if (isRecurring) {
            return Math.max(consecutiveDays, targetCompleted ? 1 : 0);
        }
        // Công việc thường không tick lặp lại: tự động tính là chuỗi khi đạt từ 2 ngày liên tiếp trở lên
        return consecutiveDays >= 2 ? consecutiveDays : 0;
    }

    private void syncHabitLogForStreak(
            Long userId,
            CongViec task,
            KhoiThoiGian taskBlock,
            List<KhoiThoiGian> userBlocks,
            String newStatus,
            LocalDate checkInDate) {
        boolean isRecurring = Boolean.TRUE.equals(task.getIsRecurring());
        if ("COMPLETED".equals(newStatus)) {
            boolean continuesFuzzyChain = !isRecurring
                    && hasAdjacentSimilarCompletedActivity(userId, task, taskBlock, userBlocks, checkInDate);
            if (!isRecurring && !continuesFuzzyChain) {
                return;
            }
            NhatKyThoiQuen habitEntry = habitLogRepository
                    .findByUserIdAndTaskIdAndCheckInDate(userId, task.getId(), checkInDate)
                    .orElseGet(() -> NhatKyThoiQuen.builder()
                            .userId(userId)
                            .taskId(task.getId())
                            .checkInDate(checkInDate)
                            .build());
            habitEntry.setStatus("COMPLETED");
            habitEntry.setNote(isRecurring
                    ? "Tự động ghi nhận khi hoàn thành công việc lặp lại"
                    : "Tự động ghi nhận chuỗi hoạt động tương đồng");
            habitLogRepository.save(habitEntry);
        } else {
            habitLogRepository.findByUserIdAndTaskIdAndCheckInDate(userId, task.getId(), checkInDate)
                    .ifPresent(existing -> {
                        existing.setStatus("SKIPPED");
                        existing.setNote("Hủy đánh dấu hoàn thành trong ngày");
                        habitLogRepository.save(existing);
                    });
        }
    }

    private boolean hasAdjacentSimilarCompletedActivity(
            Long userId,
            CongViec target,
            KhoiThoiGian targetBlock,
            List<KhoiThoiGian> userBlocks,
            LocalDate checkInDate) {
        String targetCore = TaskStreakMatcher.normalizeCoreTitle(
                target.getTitle(),
                resolveEffectiveLocation(target, targetBlock));
        if (targetCore.isEmpty()) {
            return false;
        }
        Map<Long, KhoiThoiGian> blockByTaskId = new HashMap<>();
        for (KhoiThoiGian block : userBlocks) {
            if (block.getTaskId() != null) {
                blockByTaskId.put(block.getTaskId(), block);
            }
        }
        LocalDate prevDay = checkInDate.minusDays(1);
        LocalDate nextDay = checkInDate.plusDays(1);
        LocalDate todayVn = LocalDate.now(VIETNAM_ZONE);

        for (CongViec other : taskRepository.findByUserId(userId)) {
            if (Objects.equals(other.getId(), target.getId())
                    || !"COMPLETED".equalsIgnoreCase(other.getStatus())) {
                continue;
            }
            KhoiThoiGian otherBlock = blockByTaskId.get(other.getId());
            LocalDate otherDate = resolveEffectiveDate(other, otherBlock, todayVn);
            if (!otherDate.equals(prevDay) && !otherDate.equals(nextDay)) {
                continue;
            }
            String otherCore = TaskStreakMatcher.normalizeCoreTitle(
                    other.getTitle(),
                    resolveEffectiveLocation(other, otherBlock));
            if (TaskStreakMatcher.areNormalizedCoresSimilar(targetCore, otherCore)) {
                return true;
            }
        }
        return false;
    }

    private String resolveEffectiveLocation(CongViec task, KhoiThoiGian block) {
        if (task.getLocationName() != null && !task.getLocationName().isBlank()) {
            return task.getLocationName();
        }
        if (block != null && block.getLocationName() != null && !block.getLocationName().isBlank()) {
            return block.getLocationName();
        }
        return null;
    }

    private LocalDate resolveEffectiveDate(CongViec task, KhoiThoiGian block, LocalDate fallback) {
        if (block != null && block.getStartTime() != null) {
            return block.getStartTime().atZoneSameInstant(VIETNAM_ZONE).toLocalDate();
        }
        if (task.getFixedStartTime() != null) {
            return task.getFixedStartTime().atZoneSameInstant(VIETNAM_ZONE).toLocalDate();
        }
        if (task.getDueDate() != null) {
            return task.getDueDate().atZoneSameInstant(VIETNAM_ZONE).toLocalDate();
        }
        if (task.getCompletedAt() != null) {
            return task.getCompletedAt().atZoneSameInstant(VIETNAM_ZONE).toLocalDate();
        }
        if (task.getUpdatedAt() != null) {
            return task.getUpdatedAt().atZoneSameInstant(VIETNAM_ZONE).toLocalDate();
        }
        if (task.getCreatedAt() != null) {
            return task.getCreatedAt().atZoneSameInstant(VIETNAM_ZONE).toLocalDate();
        }
        return fallback;
    }

    /**
     * Phân loại góc phần tư Eisenhower 2 trục (Khẩn cấp × Quan trọng) theo tên, ghi
     * chú, nhóm, độ ưu tiên và thời điểm.
     */
    private String resolveDefaultQuadrant(
            String title,
            String note,
            String categoryTypeOrName,
            String priority,
            OffsetDateTime scheduledOrDueAt,
            boolean isRecurring) {
        return EisenhowerClassifier.classify(
                title,
                note,
                categoryTypeOrName,
                priority,
                scheduledOrDueAt,
                isRecurring,
                OffsetDateTime.now(VIETNAM_ZONE));
    }

    private String resolveCategoryType(DanhMuc category) {
        if (category == null || category.getName() == null) {
            return "WORK";
        }
        return CATEGORY_NAME_TO_TYPE.getOrDefault(category.getName().trim().toLowerCase(Locale.ROOT), "WORK");
    }

    private String resolveFallbackCategoryColor(String categoryType) {
        if (categoryType == null) {
            return "#74678D";
        }
        return CATEGORY_TYPE_FALLBACK_COLORS.getOrDefault(categoryType.trim().toUpperCase(Locale.ROOT), "#74678D");
    }

    private String trimToNull(String value) {
        if (value == null)
            return null;
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private String normalizeChoice(String value, Set<String> allowed, String fieldName) {
        String normalized = value != null ? value.trim().toUpperCase(Locale.ROOT) : "";
        if (!allowed.contains(normalized)) {
            throw new IllegalArgumentException(fieldName + " không hợp lệ.");
        }
        return normalized;
    }

    private void validateTaskMetadataBounds(
            String note,
            String locationName,
            String mapUrl,
            Double latitude,
            Double longitude,
            String colorCode) {
        if (note != null && note.length() > 5000) {
            throw new IllegalArgumentException("Mô tả / ghi chú công việc không được vượt quá 5.000 ký tự.");
        }
        if (locationName != null && locationName.trim().length() > 255) {
            throw new IllegalArgumentException("Tên địa điểm không được vượt quá 255 ký tự.");
        }
        if (mapUrl != null && mapUrl.trim().length() > 1000) {
            throw new IllegalArgumentException("Đường dẫn bản đồ không được vượt quá 1.000 ký tự.");
        }
        SqlInjectionSecurityGuard.assertSafeHttpUrl(mapUrl, "Đường dẫn bản đồ");
        if (latitude != null && (Double.isNaN(latitude) || latitude < -90.0 || latitude > 90.0)) {
            throw new IllegalArgumentException("Vĩ độ địa điểm không hợp lệ.");
        }
        if (longitude != null && (Double.isNaN(longitude) || longitude < -180.0 || longitude > 180.0)) {
            throw new IllegalArgumentException("Kinh độ địa điểm không hợp lệ.");
        }
        if (colorCode != null && !colorCode.isBlank() && !HEX_COLOR_PATTERN.matcher(colorCode.trim()).matches()) {
            throw new IllegalArgumentException("Mã màu công việc không hợp lệ (định dạng #RRGGBB).");
        }
    }

    @Transactional
    public void deleteTask(Long userId, Long taskId) {
        requireOwnedTask(userId, taskId);
        notificationRepository.detachTaskReferences(taskId);
        habitLogRepository.deleteByTaskId(taskId);
        scheduleShareRepository.deleteByTaskId(taskId);
        subtaskRepository.deleteByTaskId(taskId);
        timeBlockRepository.deleteByTaskId(taskId);
        taskRepository.deleteById(taskId);
    }

    @Transactional
    public TaskDto updateQuadrant(Long userId, Long taskId, String quadrant) {
        CongViec task = requireOwnedTask(userId, taskId);
        if (quadrant == null || !Set.of("DO_FIRST", "SCHEDULE", "DELEGATE", "DONT_DO")
                .contains(quadrant.trim().toUpperCase(Locale.ROOT))) {
            throw new IllegalArgumentException("Phân loại ưu tiên không hợp lệ");
        }
        task.setEisenhowerQuadrant(quadrant.trim().toUpperCase(Locale.ROOT));
        taskRepository.save(task);

        return TaskDto.builder()
                .id(task.getId())
                .userId(userId)
                .title(task.getTitle())
                .eisenhowerQuadrant(task.getEisenhowerQuadrant())
                .priority(task.getPriority())
                .status(task.getStatus())
                .build();
    }

    @Transactional(readOnly = true)
    public Map<String, List<TaskDto>> getEisenhowerMatrix(Long userId, Long workspaceId) {
        List<TaskDto> allTasks = getTasks(userId, workspaceId);

        List<TaskDto> doFirst = new ArrayList<>();
        List<TaskDto> schedule = new ArrayList<>();
        List<TaskDto> delegate = new ArrayList<>();
        List<TaskDto> dontDo = new ArrayList<>();

        for (TaskDto t : allTasks) {
            String q = t.getEisenhowerQuadrant() != null ? t.getEisenhowerQuadrant().toUpperCase() : "SCHEDULE";
            switch (q) {
                case "DO_FIRST":
                    doFirst.add(t);
                    break;
                case "DELEGATE":
                    delegate.add(t);
                    break;
                case "DONT_DO":
                    dontDo.add(t);
                    break;
                case "SCHEDULE":
                default:
                    schedule.add(t);
                    break;
            }
        }

        Map<String, List<TaskDto>> matrix = new HashMap<>();
        matrix.put("doFirst", doFirst);
        matrix.put("schedule", schedule);
        matrix.put("delegate", delegate);
        matrix.put("dontDo", dontDo);
        return matrix;
    }

    private CongViec requireOwnedTask(Long userId, Long taskId) {
        CongViec task = taskRepository.findById(taskId)
                .orElseThrow(() -> new com.taskmanager.exception.ResourceNotFoundException(
                        "Không tìm thấy công việc #" + taskId));
        if (task.getWorkspaceId() != null) {
            KhongGianLamViec ws = workspaceRepository.findById(task.getWorkspaceId()).orElse(null);
            if (ws != null && "TEAM".equalsIgnoreCase(ws.getWorkspaceType())) {
                boolean isWsOwner = Objects.equals(ws.getUserId(), userId);
                var memberOpt = teamMemberRepository.findByWorkspaceIdAndUserId(ws.getId(), userId);
                boolean isAdminOrOwner = isWsOwner || memberOpt
                        .map(m -> "OWNER".equalsIgnoreCase(m.getRole()) || "ADMIN".equalsIgnoreCase(m.getRole()))
                        .orElse(false);
                boolean isActiveCreator = memberOpt.isPresent() && Objects.equals(task.getUserId(), userId);
                if (!isAdminOrOwner && !isActiveCreator) {
                    throw new com.taskmanager.exception.ResourceNotFoundException(
                            "Không tìm thấy công việc #" + taskId);
                }
                return task;
            }
        }
        if (!Objects.equals(task.getUserId(), userId)) {
            // Respond as if the task does not exist so IDs cannot be used to probe other
            // accounts.
            throw new com.taskmanager.exception.ResourceNotFoundException(
                    "Không tìm thấy công việc #" + taskId);
        }
        return task;
    }

    private CongViec requireEditableTask(Long userId, Long taskId) {
        CongViec task = taskRepository.findById(taskId)
                .orElseThrow(() -> new com.taskmanager.exception.ResourceNotFoundException(
                        "Không tìm thấy công việc #" + taskId));
        if (task.getWorkspaceId() != null) {
            KhongGianLamViec ws = workspaceRepository.findById(task.getWorkspaceId()).orElse(null);
            if (ws != null && "TEAM".equalsIgnoreCase(ws.getWorkspaceType())) {
                if (Objects.equals(ws.getUserId(), userId)
                        || teamMemberRepository.existsByWorkspaceIdAndUserId(ws.getId(), userId)) {
                    return task;
                }
                throw new com.taskmanager.exception.ResourceNotFoundException("Không tìm thấy công việc #" + taskId);
            }
        }
        if (Objects.equals(task.getUserId(), userId)) {
            return task;
        }
        var shareOpt = scheduleShareRepository.findByTaskIdAndInviteeId(taskId, userId);
        if (shareOpt.isPresent() && "ACCEPTED".equalsIgnoreCase(shareOpt.get().getStatus())) {
            if ("EDITOR".equalsIgnoreCase(shareOpt.get().getPermission())) {
                return task;
            }
            throw new IllegalArgumentException(
                    "Bạn đang có quyền Chỉ xem, không thể chỉnh sửa lịch trình được chia sẻ này.");
        }
        throw new com.taskmanager.exception.ResourceNotFoundException("Không tìm thấy công việc #" + taskId);
    }

    @Transactional(readOnly = true)
    public Map<String, Object> getStats(Long userId, Long workspaceId) {
        java.time.ZoneId zone = java.time.ZoneId.of("Asia/Ho_Chi_Minh");
        java.time.OffsetDateTime now = java.time.OffsetDateTime.now(zone);
        java.time.DayOfWeek currentDow = now.getDayOfWeek();
        java.time.OffsetDateTime monday = now.minusDays(currentDow.getValue() - 1)
                .withHour(0).withMinute(0).withSecond(0).withNano(0);
        java.time.OffsetDateTime sunday = monday.plusDays(7).minusNanos(1);

        List<CongViec> scopedTasks = workspaceId != null
                ? taskRepository.findByUserIdAndWorkspaceId(userId, workspaceId)
                : taskRepository.findByUserId(userId);
        Map<Long, CongViec> tasksById = new HashMap<>();
        for (CongViec task : scopedTasks) {
            tasksById.put(task.getId(), task);
        }

        List<KhoiThoiGian> blocksInWeek = timeBlockRepository.findByUserId(userId).stream()
                .filter(block -> block.getStartTime() != null && block.getEndTime() != null)
                .filter(block -> !block.getStartTime().isAfter(sunday) && !block.getEndTime().isBefore(monday))
                .filter(block -> workspaceId == null
                        ? block.getTaskId() == null || tasksById.containsKey(block.getTaskId())
                        : block.getTaskId() != null && tasksById.containsKey(block.getTaskId()))
                .toList();

        long totalTasksThisWeek = blocksInWeek.size();
        long completedTasks = 0;
        double totalDurationMinutes = 0;

        for (KhoiThoiGian b : blocksInWeek) {
            if (b.getTaskId() != null) {
                CongViec t = tasksById.get(b.getTaskId());
                if (t != null && "COMPLETED".equalsIgnoreCase(t.getStatus())) {
                    completedTasks++;
                }
            }
            if (b.getStartTime() != null && b.getEndTime() != null) {
                long dur = java.time.Duration.between(b.getStartTime(), b.getEndTime()).toMinutes();
                totalDurationMinutes += Math.max(dur, 0);
            }
        }

        double focusHours = Math.round((totalDurationMinutes / 60.0) * 10.0) / 10.0;
        long freeSlots = Math.max(63 - totalTasksThisWeek, 0);

        Map<String, Object> map = new HashMap<>();
        map.put("totalTasksThisWeek", totalTasksThisWeek);
        map.put("completedTasks", completedTasks);
        map.put("focusHours", focusHours);
        map.put("focusLabel", totalTasksThisWeek > 0 ? "Học tập & Công việc" : "Chưa có lịch tuần này");
        map.put("freeSlots", freeSlots);
        return map;
    }
}
