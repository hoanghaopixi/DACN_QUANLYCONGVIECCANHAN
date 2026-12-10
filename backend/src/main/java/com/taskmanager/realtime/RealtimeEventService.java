package com.taskmanager.realtime;

import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * Trung tâm phát sự kiện thời gian thực (Event-Driven SSE Bus).
 * Quản lý kết nối SSE theo từng userId, cho phép phát sự kiện tức thì tới nhiều thiết bị
 * (Web + Android) và nhiều thành viên nhóm mà không cần client polling.
 */
@Service
@Slf4j
public class RealtimeEventService {

    private static final int MAX_EMITTERS_PER_USER = 8;

    private final ConcurrentHashMap<Long, CopyOnWriteArrayList<SseEmitter>> emittersByUser = new ConcurrentHashMap<>();

    public SseEmitter subscribe(Long userId) {
        SseEmitter emitter = new SseEmitter(0L);
        CopyOnWriteArrayList<SseEmitter> list = emittersByUser.computeIfAbsent(
                userId, ignored -> new CopyOnWriteArrayList<>());

        // Giới hạn số kết nối đồng thời trên mỗi user để tránh rò rỉ tài nguyên
        while (list.size() >= MAX_EMITTERS_PER_USER) {
            SseEmitter oldest = list.remove(0);
            safeComplete(oldest);
        }

        list.add(emitter);

        Runnable cleanup = () -> removeEmitter(userId, emitter);
        emitter.onCompletion(cleanup);
        emitter.onTimeout(() -> {
            safeComplete(emitter);
            cleanup.run();
        });
        emitter.onError(err -> cleanup.run());

        // Gửi sự kiện xác nhận kết nối ban đầu để trình duyệt/Android mở luồng ngay lập tức
        try {
            emitter.send(SseEmitter.event()
                    .name("connected")
                    .data(RealtimeEvent.of("SYSTEM", "CONNECTED", null, null)));
        } catch (IOException ex) {
            removeEmitter(userId, emitter);
        }

        return emitter;
    }

    public void publishToUser(Long userId, String domain, String action, Long entityId, Long workspaceId) {
        if (userId == null || domain == null || domain.isBlank()) {
            return;
        }
        List<SseEmitter> emitters = emittersByUser.get(userId);
        if (emitters == null || emitters.isEmpty()) {
            return;
        }
        RealtimeEvent event = RealtimeEvent.of(domain, action != null ? action : "UPDATED", entityId, workspaceId);
        sendToList(userId, emitters, event);
    }

    public void publishToUsers(Collection<Long> userIds, String domain, String action, Long entityId, Long workspaceId) {
        if (userIds == null || userIds.isEmpty() || domain == null || domain.isBlank()) {
            return;
        }
        Set<Long> uniqueIds = new LinkedHashSet<>();
        for (Long id : userIds) {
            if (id != null) {
                uniqueIds.add(id);
            }
        }
        if (uniqueIds.isEmpty()) {
            return;
        }
        RealtimeEvent event = RealtimeEvent.of(domain, action != null ? action : "UPDATED", entityId, workspaceId);
        for (Long uid : uniqueIds) {
            List<SseEmitter> emitters = emittersByUser.get(uid);
            if (emitters != null && !emitters.isEmpty()) {
                sendToList(uid, emitters, event);
            }
        }
    }

    /**
     * Heartbeat giữ kết nối sống qua proxy/NAT và tự dọn các emitter đã ngắt kết nối.
     */
    @Scheduled(fixedRate = 25000)
    public void sendHeartbeat() {
        for (Map.Entry<Long, CopyOnWriteArrayList<SseEmitter>> entry : emittersByUser.entrySet()) {
            Long userId = entry.getKey();
            CopyOnWriteArrayList<SseEmitter> list = entry.getValue();
            if (list == null || list.isEmpty()) {
                emittersByUser.remove(userId, list);
                continue;
            }
            for (SseEmitter emitter : list) {
                try {
                    emitter.send(SseEmitter.event().comment("ping"));
                } catch (Exception ex) {
                    removeEmitter(userId, emitter);
                }
            }
        }
    }

    private void sendToList(Long userId, List<SseEmitter> emitters, RealtimeEvent event) {
        for (SseEmitter emitter : emitters) {
            try {
                emitter.send(SseEmitter.event()
                        .name("sync")
                        .data(event));
            } catch (Exception ex) {
                removeEmitter(userId, emitter);
            }
        }
    }

    private void removeEmitter(Long userId, SseEmitter emitter) {
        CopyOnWriteArrayList<SseEmitter> list = emittersByUser.get(userId);
        if (list != null) {
            list.remove(emitter);
            if (list.isEmpty()) {
                emittersByUser.remove(userId, list);
            }
        }
    }

    private void safeComplete(SseEmitter emitter) {
        try {
            emitter.complete();
        } catch (Exception ignored) {
        }
    }
}
