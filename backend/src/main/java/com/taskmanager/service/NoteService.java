package com.taskmanager.service;

import com.taskmanager.dto.NoteDto;
import com.taskmanager.entity.GhiChu;
import com.taskmanager.entity.KhongGianLamViec;
import com.taskmanager.exception.ResourceNotFoundException;
import com.taskmanager.repository.NoteRepository;
import com.taskmanager.repository.WorkspaceRepository;
import com.taskmanager.security.SqlInjectionSecurityGuard;
import com.taskmanager.util.NoteHtmlSanitizer;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Locale;

@Service
@RequiredArgsConstructor
public class NoteService {

    private final NoteRepository noteRepository;
    private final WorkspaceRepository workspaceRepository;

    @Transactional(readOnly = true)
    public List<NoteDto.NoteResponse> listNotes(Long userId, Long workspaceId, String search) {
        List<GhiChu> notes;
        if (workspaceId != null) {
            validatePersonalWorkspace(userId, workspaceId);
            notes = noteRepository.findByUserIdAndWorkspaceIdAndIsDeletedFalseOrderByIsPinnedDescUpdatedAtDesc(
                    userId,
                    workspaceId
            );
        } else {
            notes = noteRepository.findByUserIdAndIsDeletedFalseOrderByIsPinnedDescUpdatedAtDesc(userId);
        }

        String normalizedSearch = SqlInjectionSecurityGuard
                .sanitizeSearchKeyword(search, 160)
                .toLowerCase(Locale.ROOT);
        if (normalizedSearch.isEmpty()) {
            return notes.stream().map(this::toResponse).toList();
        }

        return notes.stream()
                .filter(n -> {
                    // Never expose private locked note content in search results
                    if (Boolean.TRUE.equals(n.getIsLocked())) {
                        return false;
                    }
                    String t = n.getTitle() == null ? "" : n.getTitle().toLowerCase(Locale.ROOT);
                    String p = n.getPlainText() == null ? "" : n.getPlainText().toLowerCase(Locale.ROOT);
                    return t.contains(normalizedSearch) || p.contains(normalizedSearch);
                })
                .map(this::toResponse)
                .toList();
    }

    @Transactional(readOnly = true)
    public NoteDto.NoteResponse getNote(Long userId, Long noteId) {
        GhiChu note = noteRepository.findByIdAndUserIdAndIsDeletedFalse(noteId, userId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy ghi chú #" + noteId));
        return toResponse(note);
    }

    @Transactional
    public NoteDto.NoteResponse createNote(Long userId, NoteDto.NoteRequest req) {
        NoteDto.NoteRequest input = req == null ? new NoteDto.NoteRequest() : req;
        Long workspaceId = input.getWorkspaceId();
        if (workspaceId != null) {
            validatePersonalWorkspace(userId, workspaceId);
        }

        String title = resolveTitle(input.getTitle(), true);
        String sanitizedHtml = NoteHtmlSanitizer.sanitize(input.getContentHtml());
        String plainText = NoteHtmlSanitizer.extractPlainText(sanitizedHtml);
        String fontFamily = NoteHtmlSanitizer.sanitizeFontFamilyValue(input.getFontFamily());
        int fontSize = clampFontSize(input.getFontSize());
        String colorTag = sanitizeColorTag(input.getColorTag());
        OffsetDateTime now = OffsetDateTime.now();

        GhiChu entity = GhiChu.builder()
                .userId(userId)
                .workspaceId(workspaceId)
                .title(title)
                .contentHtml(sanitizedHtml)
                .plainText(plainText)
                .fontFamily(fontFamily)
                .fontSize(fontSize)
                .colorTag(colorTag)
                .isPinned(Boolean.TRUE.equals(input.getIsPinned()))
                .isLocked(Boolean.TRUE.equals(input.getIsLocked()))
                .sortOrder(input.getSortOrder() != null ? input.getSortOrder() : 0)
                .isDeleted(false)
                .createdAt(now)
                .updatedAt(now)
                .build();

        return toResponse(noteRepository.save(entity));
    }

    @Transactional
    public NoteDto.NoteResponse updateNote(Long userId, Long noteId, NoteDto.NoteRequest req) {
        GhiChu note = noteRepository.findByIdAndUserIdAndIsDeletedFalse(noteId, userId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy ghi chú #" + noteId));
        if (req == null) {
            throw new IllegalArgumentException("Dữ liệu cập nhật ghi chú không hợp lệ.");
        }

        if (Boolean.TRUE.equals(req.getClearWorkspace())) {
            note.setWorkspaceId(null);
        } else if (req.getWorkspaceId() != null) {
            validatePersonalWorkspace(userId, req.getWorkspaceId());
            note.setWorkspaceId(req.getWorkspaceId());
        }

        if (req.getTitle() != null) {
            note.setTitle(resolveTitle(req.getTitle(), false));
        }
        if (req.getContentHtml() != null) {
            String sanitized = NoteHtmlSanitizer.sanitize(req.getContentHtml());
            note.setContentHtml(sanitized);
            note.setPlainText(NoteHtmlSanitizer.extractPlainText(sanitized));
        }
        if (req.getFontFamily() != null) {
            note.setFontFamily(NoteHtmlSanitizer.sanitizeFontFamilyValue(req.getFontFamily()));
        }
        if (req.getFontSize() != null) {
            note.setFontSize(clampFontSize(req.getFontSize()));
        }
        if (Boolean.TRUE.equals(req.getClearColorTag())) {
            note.setColorTag(null);
        } else if (req.getColorTag() != null) {
            note.setColorTag(sanitizeColorTag(req.getColorTag()));
        }
        if (req.getIsPinned() != null) {
            note.setIsPinned(req.getIsPinned());
        }
        if (req.getIsLocked() != null) {
            note.setIsLocked(req.getIsLocked());
        }
        if (req.getSortOrder() != null) {
            note.setSortOrder(req.getSortOrder());
        }

        note.setUpdatedAt(OffsetDateTime.now());
        return toResponse(noteRepository.save(note));
    }

    @Transactional
    public void deleteNote(Long userId, Long noteId) {
        GhiChu note = noteRepository.findByIdAndUserIdAndIsDeletedFalse(noteId, userId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy ghi chú #" + noteId));
        note.setIsDeleted(true);
        note.setUpdatedAt(OffsetDateTime.now());
        noteRepository.save(note);
    }

    @Transactional
    public NoteDto.NoteResponse togglePin(Long userId, Long noteId, Boolean pinned) {
        GhiChu note = noteRepository.findByIdAndUserIdAndIsDeletedFalse(noteId, userId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy ghi chú #" + noteId));
        boolean next = pinned != null ? pinned : !Boolean.TRUE.equals(note.getIsPinned());
        note.setIsPinned(next);
        note.setUpdatedAt(OffsetDateTime.now());
        return toResponse(noteRepository.save(note));
    }

    @Transactional
    public NoteDto.NoteResponse toggleLock(Long userId, Long noteId, Boolean locked) {
        GhiChu note = noteRepository.findByIdAndUserIdAndIsDeletedFalse(noteId, userId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy ghi chú #" + noteId));
        boolean next = locked != null ? locked : !Boolean.TRUE.equals(note.getIsLocked());
        note.setIsLocked(next);
        note.setUpdatedAt(OffsetDateTime.now());
        return toResponse(noteRepository.save(note));
    }

    private void validatePersonalWorkspace(Long userId, Long workspaceId) {
        KhongGianLamViec ws = workspaceRepository.findByIdAndUserId(workspaceId, userId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy không gian làm việc #" + workspaceId));
        if (ws.getWorkspaceType() != null && !"PERSONAL".equalsIgnoreCase(ws.getWorkspaceType())) {
            throw new IllegalArgumentException("Ghi chú cá nhân chỉ có thể gắn vào không gian cá nhân.");
        }
    }

    private String resolveTitle(String rawTitle, boolean defaultIfBlank) {
        if (rawTitle == null || rawTitle.trim().isEmpty()) {
            if (defaultIfBlank) {
                return "Ghi chú mới";
            }
            return "Ghi chú không tiêu đề";
        }
        String trimmed = rawTitle.trim();
        if (trimmed.length() > 200) {
            throw new IllegalArgumentException("Tiêu đề ghi chú không được vượt quá 200 ký tự.");
        }
        return trimmed;
    }

    private int clampFontSize(Integer fontSize) {
        if (fontSize == null) return 15;
        return Math.max(10, Math.min(48, fontSize));
    }

    private String sanitizeColorTag(String colorTag) {
        if (colorTag == null || colorTag.isBlank()) return null;
        String t = colorTag.trim();
        if (!t.matches("^#[0-9a-fA-F]{6}$")) {
            throw new IllegalArgumentException("Mã màu nhãn ghi chú phải đúng định dạng #RRGGBB.");
        }
        return t.toUpperCase(Locale.ROOT);
    }

    private NoteDto.NoteResponse toResponse(GhiChu n) {
        return NoteDto.NoteResponse.builder()
                .id(n.getId())
                .workspaceId(n.getWorkspaceId())
                .title(n.getTitle())
                .contentHtml(n.getContentHtml() == null ? "" : n.getContentHtml())
                .plainText(n.getPlainText() == null ? "" : n.getPlainText())
                .fontFamily(n.getFontFamily() == null ? "Inter" : n.getFontFamily())
                .fontSize(n.getFontSize() == null ? 15 : n.getFontSize())
                .colorTag(n.getColorTag())
                .isPinned(Boolean.TRUE.equals(n.getIsPinned()))
                .isLocked(Boolean.TRUE.equals(n.getIsLocked()))
                .sortOrder(n.getSortOrder() == null ? 0 : n.getSortOrder())
                .createdAt(n.getCreatedAt())
                .updatedAt(n.getUpdatedAt())
                .build();
    }
}
