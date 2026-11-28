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

    @Transactional
    public List<KhungGioDto.TimeSlotItem> getSlots(Long userId) {
        if (!repository.existsByUserId(userId)) {
            initDefaultSlots(userId);
        }
        return repository.findByUserIdOrderByOrderIndexAsc(userId).stream()
                .map(this::toDto)
                .toList();
    }

    @Transactional
    public List<KhungGioDto.TimeSlotItem> resetToDefault(Long userId) {
        repository.deleteByUserId(userId);
        initDefaultSlots(userId);
        return getSlots(userId);
    }

    @Transactional
    public List<KhungGioDto.TimeSlotItem> bulkUpdate(Long userId, List<KhungGioDto.TimeSlotItem> items) {
        if (items == null || items.isEmpty()) {
            return getSlots(userId);
        }
        repository.deleteByUserId(userId);

        List<KhungGio> entities = new ArrayList<>();
        int idx = 1;
        for (KhungGioDto.TimeSlotItem item : items) {
            LocalTime start = parseTime(item.startTime(), LocalTime.of(7, 30));
            LocalTime end = parseTime(item.endTime(), LocalTime.of(8, 20));
            String name = (item.slotName() != null && !item.slotName().isBlank())
                    ? item.slotName().trim()
                    : "Khung giờ " + idx;
            String note = (item.note() != null && !item.note().isBlank())
                    ? item.note().trim()
                    : name;

            entities.add(KhungGio.builder()
                    .userId(userId)
                    .slotName(name)
                    .orderIndex(item.orderIndex() != null ? item.orderIndex() : idx)
                    .startTime(start)
                    .endTime(end)
                    .note(note)
                    .slotType(item.slotType() != null && !item.slotType().isBlank() ? item.slotType() : "Học tập")
                    .isActive(item.isActive() != null ? item.isActive() : true)
                    .createdAt(OffsetDateTime.now())
                    .updatedAt(OffsetDateTime.now())
                    .build());
            idx++;
        }
        repository.saveAll(entities);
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
        log.info("Đã tạo mẫu {} khung giờ mặc định cho user ID: {}", defaults.size(), userId);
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

    private LocalTime parseTime(String timeStr, LocalTime fallback) {
        if (timeStr == null || timeStr.isBlank()) return fallback;
        try {
            String clean = timeStr.trim();
            if (clean.length() == 4 && clean.charAt(1) == ':') clean = "0" + clean;
            if (clean.length() == 5) return LocalTime.parse(clean, TIME_FMT);
            return LocalTime.parse(clean);
        } catch (Exception e) {
            return fallback;
        }
    }
}
