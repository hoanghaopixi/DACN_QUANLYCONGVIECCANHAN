package com.taskmanager.service;

import com.taskmanager.dto.HabitLogDto;
import com.taskmanager.entity.CongViec;
import com.taskmanager.entity.NhatKyThoiQuen;
import com.taskmanager.exception.ResourceNotFoundException;
import com.taskmanager.repository.HabitLogRepository;
import com.taskmanager.repository.TaskRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Collectors;

@Slf4j
@Service
@RequiredArgsConstructor
public class HabitLogService {

    private final HabitLogRepository habitLogRepository;
    private final TaskRepository taskRepository;
    private static final ZoneId VIETNAM_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    @Transactional(readOnly = true)
    public List<HabitLogDto> getHabitLogs(Long userId) {
        List<NhatKyThoiQuen> logs = habitLogRepository.findByUserIdOrderByCheckInDateDesc(userId);
        if (logs.isEmpty()) {
            return List.of();
        }
        Map<Long, CongViec> taskMap = taskRepository.findByUserId(userId).stream()
                .filter(t -> t.getId() != null)
                .collect(Collectors.toMap(CongViec::getId, t -> t, (a, b) -> a));
        return logs.stream()
                .map(h -> toDto(h, h.getTaskId() != null ? taskMap.get(h.getTaskId()) : null))
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public List<HabitLogDto> getTaskHabitLogs(Long userId, Long taskId) {
        CongViec task = requireOwnedTask(userId, taskId);
        return habitLogRepository.findByUserIdAndTaskIdOrderByCheckInDateDesc(userId, taskId)
                .stream().map(h -> toDto(h, task)).collect(Collectors.toList());
    }

    @Transactional
    public HabitLogDto checkInHabit(Long userId, HabitLogDto dto) {
        if (dto == null || dto.getTaskId() == null) {
            throw new IllegalArgumentException("Công việc cần check-in không hợp lệ.");
        }
        CongViec task = requireOwnedTask(userId, dto.getTaskId());
        LocalDate checkInDate = dto.getCheckInDate() != null ? dto.getCheckInDate() : LocalDate.now(VIETNAM_ZONE);
        if (checkInDate.isAfter(LocalDate.now(VIETNAM_ZONE).plusDays(1))) {
            throw new IllegalArgumentException("Không thể check-in thói quen cho ngày trong tương lai.");
        }

        String normalizedStatus = dto.getStatus() != null ? dto.getStatus().trim().toUpperCase() : "COMPLETED";
        if (!java.util.Set.of("COMPLETED", "SKIPPED").contains(normalizedStatus)) {
            throw new IllegalArgumentException("Trạng thái check-in thói quen không hợp lệ.");
        }
        String sanitizedNote = dto.getNote() != null ? dto.getNote().trim() : null;
        if (sanitizedNote != null && sanitizedNote.length() > 1000) {
            throw new IllegalArgumentException("Ghi chú thói quen không được vượt quá 1.000 ký tự.");
        }

        Optional<NhatKyThoiQuen> existing = habitLogRepository.findByUserIdAndTaskIdAndCheckInDate(userId, dto.getTaskId(), checkInDate);
        NhatKyThoiQuen logEntry;

        if (existing.isPresent()) {
            logEntry = existing.get();
            logEntry.setStatus(normalizedStatus);
            if (sanitizedNote != null) logEntry.setNote(sanitizedNote);
        } else {
            logEntry = NhatKyThoiQuen.builder()
                    .userId(userId)
                    .taskId(dto.getTaskId())
                    .checkInDate(checkInDate)
                    .status(normalizedStatus)
                    .note(sanitizedNote)
                    .build();
        }

        NhatKyThoiQuen saved = habitLogRepository.save(logEntry);

        // Update task status and completion timestamp
        boolean isCompleted = "COMPLETED".equalsIgnoreCase(saved.getStatus());
        OffsetDateTime nowVn = OffsetDateTime.now(VIETNAM_ZONE);
        task.setStatus(isCompleted ? "COMPLETED" : "TODO");
        task.setCompletedAt(isCompleted ? nowVn : null);
        task.setUpdatedAt(nowVn);
        taskRepository.save(task);

        return toDto(saved, task);
    }

    private HabitLogDto toDto(NhatKyThoiQuen h, CongViec task) {
        String taskTitle = task != null ? task.getTitle() : null;

        return HabitLogDto.builder()
                .id(h.getId())
                .userId(h.getUserId())
                .taskId(h.getTaskId())
                .taskTitle(taskTitle)
                .checkInDate(h.getCheckInDate())
                .status(h.getStatus())
                .note(h.getNote())
                .createdAt(h.getCreatedAt())
                .build();
    }

    private CongViec requireOwnedTask(Long userId, Long taskId) {
        return taskRepository.findByIdAndUserId(taskId, userId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy công việc #" + taskId));
    }
}
