package com.taskmanager.realtime;

import java.time.Instant;

/**
 * Sự kiện đồng bộ thời gian thực (Server-Sent Events) gửi từ Backend tới mọi thiết bị Web & Android.
 */
public record RealtimeEvent(
        String domain,
        String action,
        Long entityId,
        Long workspaceId,
        long timestamp
) {
    public static RealtimeEvent of(String domain, String action, Long entityId, Long workspaceId) {
        return new RealtimeEvent(domain, action, entityId, workspaceId, Instant.now().toEpochMilli());
    }
}
