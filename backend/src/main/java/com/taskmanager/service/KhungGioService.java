package com.taskmanager.service;

import com.taskmanager.dto.KhungGioDto;
import com.taskmanager.entity.KhungGio;
import com.taskmanager.repository.KhungGioRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;

@Slf4j
@Service
@RequiredArgsConstructor
public class KhungGioService {

    private final KhungGioRepository repository;
    private static final DateTimeFormatter TIME_FMT = DateTimeFormatter.ofPattern("HH:mm");

    public record DefaultSlot(int order, String name, String start, String end, String note, String slotType) {}

    public static final List<DefaultSlot> DEFAULT_SLOTS = List.of(
            // Khung giờ ví dụ mẫu nhẹ nhàng cho tài khoản mới (học tập, làm việc, thể thao)
            new DefaultSlot(1, "Ca sáng (Tiết 1 - 3)", "07:30", "10:00", "Đi học / làm việc ca sáng", "Học tập"),
            new DefaultSlot(2, "Ca chiều", "13:30", "17:00", "Làm việc / thực hành ca chiều", "Công việc"),
            new DefaultSlot(3, "Tập thể thao", "17:30", "18:30", "Rèn luyện thể lực, chạy bộ, gym", "Sức khỏe"),
            new DefaultSlot(4, "Tự học / Đọc sách", "20:00", "21:30", "Tự học, đọc sách buổi tối", "Học tập")
    );

    private final java.util.concurrent.ConcurrentHashMap<Long, Object> slotInitLocks =
            new java.util.concurrent.ConcurrentHashMap<>();

    @Transactional
    public List<KhungGioDto.TimeSlotItem> getSlots(Long userId) {
        if (!repository.existsByUserId(userId)) {
            Object lock = slotInitLocks.computeIfAbsent(userId, ignored -> new Object());
            synchronized (lock) {
                if (!repository.existsByUserId(userId)) {
                    initDefaultSlots(userId);
                }
            }
        }
        return repository.findByUserIdOrderByOrderIndexAsc(userId).stream()
                .map(this::toDto)
                .toList();
    }

    @Transactional
    public List<KhungGioDto.TimeSlotItem> resetToDefault(Long userId) {
        repository.deleteByUserId(userId);
        repository.flush();
        initDefaultSlots(userId);
        return getSlots(userId);
    }

    @Transactional
    public List<KhungGioDto.TimeSlotItem> bulkUpdate(Long userId, List<KhungGioDto.TimeSlotItem> items) {
        if (items == null) {
            return getSlots(userId);
        }
        if (items.size() > 30) {
            throw new IllegalArgumentException("Tối đa 30 khung giờ cố định cho mỗi tài khoản.");
        }
        if (items.isEmpty()) {
            repository.deleteByUserId(userId);
            repository.flush();
            return List.of();
        }

        List<KhungGio> entities = new ArrayList<>();
        int idx = 1;
        for (KhungGioDto.TimeSlotItem item : items) {
            String name = (item.slotName() != null && !item.slotName().isBlank())
                    ? item.slotName().trim()
                    : "Khung giờ " + idx;
            if (name.length() > 100) {
                throw new IllegalArgumentException("Tên khung giờ '" + name.substring(0, 30) + "...' vượt quá 100 ký tự.");
            }
            LocalTime start = parseStrictTime(item.startTime(), "giờ bắt đầu của '" + name + "'");
            LocalTime end = parseStrictTime(item.endTime(), "giờ kết thúc của '" + name + "'");
            if (!end.isAfter(start)) {
                throw new IllegalArgumentException(
                        "Khung giờ '" + name + "' có giờ kết thúc phải lớn hơn giờ bắt đầu.");
            }
            String note = (item.note() != null && !item.note().isBlank())
                    ? item.note().trim()
                    : name;
            if (note.length() > 500) {
                throw new IllegalArgumentException("Ghi chú của khung giờ '" + name + "' không được vượt quá 500 ký tự.");
            }
            String slotType = (item.slotType() != null && !item.slotType().isBlank())
                    ? item.slotType().trim()
                    : "Học tập";
            if (slotType.length() > 100) {
                slotType = slotType.substring(0, 100);
            }

            entities.add(KhungGio.builder()
                    .userId(userId)
                    .slotName(name)
                    .orderIndex(idx)
                    .startTime(start)
                    .endTime(end)
                    .note(note)
                    .slotType(slotType)
                    .isActive(item.isActive() != null ? item.isActive() : true)
                    .createdAt(OffsetDateTime.now())
                    .updatedAt(OffsetDateTime.now())
                    .build());
            idx++;
        }

        repository.deleteByUserId(userId);
        repository.flush();
        repository.saveAll(entities);
        repository.flush();
        return repository.findByUserIdOrderByOrderIndexAsc(userId).stream()
                .map(this::toDto)
                .toList();
    }

    @Transactional(readOnly = true)
    public String getFormattedKhungGioForAiPrompt(Long userId) {
        List<KhungGio> list = repository.findByUserIdAndIsActiveTrueOrderByOrderIndexAsc(userId);
        if (list.isEmpty()) {
            StringBuilder sb = new StringBuilder();
            for (DefaultSlot slot : DEFAULT_SLOTS) {
                sb.append(String.format("- [%s - %s] | Tên: %s | Ghi chú: %s | Loại: %s\n",
                        slot.start(), slot.end(), slot.name(), slot.note(), slot.slotType()));
            }
            return sb.toString();
        }

        StringBuilder sb = new StringBuilder();
        for (KhungGio item : list) {
            sb.append(String.format("- [%s - %s] | Tên: %s | Ghi chú: %s | Loại: %s\n",
                    item.getStartTime().format(TIME_FMT),
                    item.getEndTime().format(TIME_FMT),
                    item.getSlotName(),
                    item.getNote() != null ? item.getNote() : "",
                    item.getSlotType() != null ? item.getSlotType() : "Học tập"));
        }
        return sb.toString();
    }

    private void initDefaultSlots(Long userId) {
        List<KhungGio> defaults = new ArrayList<>();
        for (DefaultSlot slot : DEFAULT_SLOTS) {
            defaults.add(KhungGio.builder()
                    .userId(userId)
                    .slotName(slot.name())
                    .orderIndex(slot.order())
                    .startTime(LocalTime.parse(slot.start()))
                    .endTime(LocalTime.parse(slot.end()))
                    .note(slot.note())
                    .slotType(slot.slotType())
                    .isActive(true)
                    .createdAt(OffsetDateTime.now())
                    .updatedAt(OffsetDateTime.now())
                    .build());
        }
        repository.saveAll(defaults);
        log.info("Da tao mau {} khung gio mac dinh cho user ID: {}", defaults.size(), userId);
    }

    private KhungGioDto.TimeSlotItem toDto(KhungGio entity) {
        String slotType = entity.getSlotType();
        if ("HOC_TAP".equalsIgnoreCase(slotType)) slotType = "Học tập";
        else if ("CONG_VIEC".equalsIgnoreCase(slotType)) slotType = "Công việc";
        else if ("SUC_KHOE".equalsIgnoreCase(slotType)) slotType = "Sức khỏe";
        else if ("GIAI_TRI".equalsIgnoreCase(slotType)) slotType = "Giải trí";
        else if (slotType == null || slotType.isBlank()) slotType = "Học tập";

        return new KhungGioDto.TimeSlotItem(
                entity.getId(),
                entity.getSlotName(),
                entity.getOrderIndex(),
                entity.getStartTime().format(TIME_FMT),
                entity.getEndTime().format(TIME_FMT),
                entity.getNote(),
                slotType,
                entity.getIsActive()
        );
    }

    private LocalTime parseStrictTime(String timeStr, String label) {
        if (timeStr == null || timeStr.isBlank()) {
            throw new IllegalArgumentException("Vui lòng nhập " + label + " theo định dạng HH:mm.");
        }
        try {
            String clean = timeStr.trim();
            if (clean.length() == 4 && clean.charAt(1) == ':') clean = "0" + clean;
            if (clean.length() == 5) return LocalTime.parse(clean, TIME_FMT);
            return LocalTime.parse(clean);
        } catch (Exception e) {
            throw new IllegalArgumentException("Định dạng " + label + " không hợp lệ: " + timeStr);
        }
    }
}
