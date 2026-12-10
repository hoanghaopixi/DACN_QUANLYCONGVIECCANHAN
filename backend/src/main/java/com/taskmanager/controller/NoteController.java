package com.taskmanager.controller;

import com.taskmanager.dto.NoteDto;
import com.taskmanager.service.NoteService;
import com.taskmanager.util.UserResolver;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/notes")
@RequiredArgsConstructor
public class NoteController {

    private final NoteService noteService;
    private final UserResolver userResolver;

    @GetMapping
    public ResponseEntity<List<NoteDto.NoteResponse>> listNotes(
            @RequestParam(required = false) Long workspaceId,
            @RequestParam(required = false) String search,
            HttpServletRequest request
    ) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(noteService.listNotes(userId, workspaceId, search));
    }

    @GetMapping("/{id}")
    public ResponseEntity<NoteDto.NoteResponse> getNote(
            @PathVariable Long id,
            HttpServletRequest request
    ) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(noteService.getNote(userId, id));
    }

    @PostMapping
    public ResponseEntity<NoteDto.NoteResponse> createNote(
            @RequestBody(required = false) NoteDto.NoteRequest body,
            HttpServletRequest request
    ) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(noteService.createNote(userId, body));
    }

    @PutMapping("/{id}")
    public ResponseEntity<NoteDto.NoteResponse> updateNote(
            @PathVariable Long id,
            @RequestBody NoteDto.NoteRequest body,
            HttpServletRequest request
    ) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(noteService.updateNote(userId, id, body));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> deleteNote(
            @PathVariable Long id,
            HttpServletRequest request
    ) {
        Long userId = userResolver.resolveUserId(request);
        noteService.deleteNote(userId, id);
        return ResponseEntity.noContent().build();
    }

    @PatchMapping("/{id}/pin")
    public ResponseEntity<NoteDto.NoteResponse> togglePin(
            @PathVariable Long id,
            @RequestBody(required = false) NoteDto.ToggleFlagRequest body,
            HttpServletRequest request
    ) {
        Long userId = userResolver.resolveUserId(request);
        Boolean value = body == null ? null : (body.getIsPinned() != null ? body.getIsPinned() : body.getValue());
        return ResponseEntity.ok(noteService.togglePin(userId, id, value));
    }

    @PatchMapping("/{id}/lock")
    public ResponseEntity<NoteDto.NoteResponse> toggleLock(
            @PathVariable Long id,
            @RequestBody(required = false) NoteDto.ToggleFlagRequest body,
            HttpServletRequest request
    ) {
        Long userId = userResolver.resolveUserId(request);
        Boolean value = body == null ? null : (body.getIsLocked() != null ? body.getIsLocked() : body.getValue());
        return ResponseEntity.ok(noteService.toggleLock(userId, id, value));
    }
}
