package com.taskmanager.service;

import com.taskmanager.entity.LichSuMedia;
import com.taskmanager.repository.MediaHistoryRepository;
import com.taskmanager.security.SqlInjectionSecurityGuard;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Dịch vụ nghiệp vụ quản lý lịch sử tệp phương tiện cá nhân hóa (LichSuMedia).
 */
@Service
@RequiredArgsConstructor
public class MediaHistoryService {

    private static final List<String> BACKGROUND_MEDIA_TYPES = List.of("BACKGROUND_IMAGE", "BACKGROUND_VIDEO");
    private static final Set<String> ALLOWED_MEDIA_TYPES =
            Set.of("AVATAR", "BACKGROUND", "BACKGROUND_IMAGE", "BACKGROUND_VIDEO");

    private final MediaHistoryRepository mediaHistoryRepository;

    public enum DeleteMediaStatus {
        DELETED,
        FORBIDDEN,
        NOT_FOUND
    }

    @Transactional(readOnly = true)
    public List<LichSuMedia> getMediaHistory(Long userId, String rawType) {
        if (rawType == null || rawType.isBlank()) {
            return mediaHistoryRepository.findByUserIdOrderByCreatedAtDesc(userId);
        }
        String normalizedType = SqlInjectionSecurityGuard.sanitizeFilterToken(rawType, ALLOWED_MEDIA_TYPES, "");
        if (normalizedType.isEmpty()) {
            // Fallback an toàn cho các loại mở rộng đã được kiểm tra không chứa SQLi
            String safeFallback = SqlInjectionSecurityGuard.sanitizeSearchKeyword(rawType, 40).toUpperCase(Locale.ROOT);
            return mediaHistoryRepository.findByUserIdAndMediaTypeOrderByCreatedAtDesc(userId, safeFallback);
        }
        if ("AVATAR".equals(normalizedType)) {
            return mediaHistoryRepository.findByUserIdAndMediaTypeOrderByCreatedAtDesc(userId, "AVATAR");
        }
        if ("BACKGROUND".equals(normalizedType)) {
            return mediaHistoryRepository.findByUserIdAndMediaTypeInOrderByCreatedAtDesc(userId, BACKGROUND_MEDIA_TYPES);
        }
        return mediaHistoryRepository.findByUserIdAndMediaTypeOrderByCreatedAtDesc(userId, normalizedType);
    }

    @Transactional
    public DeleteMediaStatus deleteMediaRecord(Long userId, Long mediaId) {
        return mediaHistoryRepository.findById(mediaId)
                .map(media -> {
                    if (!media.getUserId().equals(userId)) {
                        return DeleteMediaStatus.FORBIDDEN;
                    }
                    mediaHistoryRepository.delete(media);
                    return DeleteMediaStatus.DELETED;
                })
                .orElse(DeleteMediaStatus.NOT_FOUND);
    }
}
