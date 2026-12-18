import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { realtimeService } from '../services/realtimeService';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  ChevronLeft,
  Copy,
  Italic,
  List,
  ListOrdered,
  Loader2,
  Pin,
  Plus,
  Redo2,
  RemoveFormatting,
  Search,
  Sparkles,
  StickyNote,
  Strikethrough,
  Trash2,
  Underline,
  Undo2,
  X,
} from 'lucide-react';
import { NoteItem, noteService } from '../services/noteService';
import { aiService, AiNoteSummaryResponse } from '../services/aiService';
import { authService } from '../services/authService';
import { getSessionVersion } from '../services/api';
import { formatApiErrorMessage } from '../utils/apiErrorHandler';
import { formatDateDDMMYYYY } from '../utils/dateTimeFormat';
import { useModalAnimation } from '../hooks/useModalAnimation';
import ConfirmModal from './ConfirmModal';
import EyeLockIcon from './EyeLockIcon';
import GoogleAccountLinkModal from './GoogleAccountLinkModal';
import HoverSelect from './HoverSelect';
import PrivacyPasswordModal from './PrivacyPasswordModal';
import './NotesView.css';

interface NotesViewProps {
  workspaceId?: number | null;
  workspaceName?: string;
  isPrivacyUnlocked?: boolean;
  onShowToast?: (msg: string) => void;
}

const FONT_FAMILIES = [
  { label: 'Inter (Mặc định)', value: 'Inter' },
  { label: 'Be Vietnam Pro', value: 'Be Vietnam Pro' },
  { label: 'Merriweather', value: 'Merriweather' },
  { label: 'Lora', value: 'Lora' },
  { label: 'JetBrains Mono', value: 'JetBrains Mono' },
  { label: 'Georgia', value: 'Georgia' },
];

const FONT_SIZES = [12, 13, 14, 15, 16, 18, 20, 24, 28];

const TEXT_COLORS = [
  { label: 'Mặc định', value: '#1e293b' },
  { label: 'Xanh ngọc', value: '#0f766e' },
  { label: 'Xanh dương', value: '#2563eb' },
  { label: 'Vàng cam', value: '#d97706' },
  { label: 'Đỏ', value: '#dc2626' },
  { label: 'Tím', value: '#7c3aed' },
];

const NOTE_TAG_COLORS = [
  { label: 'Không nhãn', value: null },
  { label: 'Ngọc', value: '#0f766e' },
  { label: 'Lam', value: '#2563eb' },
  { label: 'Hổ phách', value: '#d97706' },
  { label: 'Hồng', value: '#db2777' },
  { label: 'Tím', value: '#7c3aed' },
];

const ALLOWED_TAGS = new Set([
  'P', 'BR', 'DIV', 'SPAN', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'DEL',
  'OL', 'UL', 'LI', 'H1', 'H2', 'H3', 'H4', 'BLOCKQUOTE', 'HR', 'FONT', 'SUB', 'SUP',
]);

function sanitizeClientHtml(raw: string): string {
  if (!raw || !raw.trim()) return '';
  if (typeof DOMParser === 'undefined') return raw;
  const doc = new DOMParser().parseFromString(raw, 'text/html');
  const cleanNode = (node: Node): Node | null => {
    if (node.nodeType === Node.TEXT_NODE) {
      return document.createTextNode(node.textContent || '');
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return null;
    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();
    if (['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'FORM'].includes(tag)) {
      return null;
    }
    if (!ALLOWED_TAGS.has(tag)) {
      const frag = document.createDocumentFragment();
      Array.from(el.childNodes).forEach((child) => {
        const cleaned = cleanNode(child);
        if (cleaned) frag.appendChild(cleaned);
      });
      return frag;
    }
    const safeEl = document.createElement(tag.toLowerCase());
    const style = el.getAttribute('style');
    if (style && !/(expression|url\(|javascript:|vbscript:)/i.test(style)) {
      const safeProps: string[] = [];
      (['font-family', 'font-size', 'font-weight', 'font-style', 'text-decoration', 'text-align', 'color'] as const).forEach((prop) => {
        const val = el.style.getPropertyValue(prop);
        if (val) safeProps.push(`${prop}: ${val}`);
      });
      if (safeProps.length) safeEl.setAttribute('style', safeProps.join('; '));
    }
    if (tag === 'FONT') {
      const face = el.getAttribute('face');
      const color = el.getAttribute('color');
      const size = el.getAttribute('size');
      if (face) safeEl.setAttribute('face', face.replace(/["<>]/g, ''));
      if (color && /^#[0-9a-f]{3,8}$/i.test(color.trim())) safeEl.setAttribute('color', color.trim());
      if (size && /^\d{1,2}$/.test(size.trim())) safeEl.setAttribute('size', size.trim());
    }
    Array.from(el.childNodes).forEach((child) => {
      const cleaned = cleanNode(child);
      if (cleaned) safeEl.appendChild(cleaned);
    });
    return safeEl;
  };
  const wrapper = document.createElement('div');
  Array.from(doc.body.childNodes).forEach((child) => {
    const cleaned = cleanNode(child);
    if (cleaned) wrapper.appendChild(cleaned);
  });
  return wrapper.innerHTML;
}

function htmlToPlainText(html: string): string {
  if (!html) return '';
  if (typeof DOMParser === 'undefined') return html.replace(/<[^>]+>/g, ' ').trim();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
}

export default function NotesView(props: NotesViewProps) {
  // A workspace change unmounts the old editor (including its pending draft cleanup).
  return <WorkspaceNotes key={props.workspaceId ?? 'all'} {...props} />;
}

function WorkspaceNotes({
  workspaceId,
  workspaceName: _workspaceName,
  isPrivacyUnlocked = false,
  onShowToast,
}: NotesViewProps) {
  const [editorSession] = useState(getSessionVersion);
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [draftTitle, setDraftTitle] = useState('');
  const [draftHtml, setDraftHtml] = useState('');
  const [draftFontFamily, setDraftFontFamily] = useState('Inter');
  const [draftFontSize, setDraftFontSize] = useState(15);
  const [draftColorTag, setDraftColorTag] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'dirty' | 'saving' | 'saved' | 'error'>('idle');
  const [mobileShowEditor, setMobileShowEditor] = useState(false);

  const [unlockedNoteIds, setUnlockedNoteIds] = useState<Set<number>>(() => new Set());
  const [unlockTargetId, setUnlockTargetId] = useState<number | null>(null);
  const [pendingGoogleLockId, setPendingGoogleLockId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<NoteItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const [isSummarizingNote, setIsSummarizingNote] = useState(false);
  const [noteSummaryResult, setNoteSummaryResult] = useState<AiNoteSummaryResponse | null>(null);
  const [showSummaryDrawer, setShowSummaryDrawer] = useState(false);
  const { shouldRender: shouldRenderSummary, isClosing: isClosingSummary } = useModalAnimation(
    showSummaryDrawer,
    200
  );

  const [activeFormats, setActiveFormats] = useState({
    bold: false,
    italic: false,
    underline: false,
    strikeThrough: false,
    unorderedList: false,
    orderedList: false,
  });

  const editorRef = useRef<HTMLDivElement>(null);
  const loadedNoteIdRef = useRef<number | null>(null);
  const wasLockedCurtainRef = useRef<boolean>(false);
  const saveTimerRef = useRef<number | null>(null);
  const dirtyRef = useRef(false);
  const savingRef = useRef<Promise<void> | null>(null);
  const loadSeqRef = useRef(0);
  const selectionSeqRef = useRef(0);
  const draftRef = useRef<{
    id: number | null;
    title: string;
    html: string;
    fontFamily: string;
    fontSize: number;
    colorTag: string | null;
  }>({
    id: null,
    title: '',
    html: '',
    fontFamily: 'Inter',
    fontSize: 15,
    colorTag: null,
  });

  const selectedNote = useMemo(
    () => notes.find((n) => n.id === selectedId) || null,
    [notes, selectedId]
  );

  const isSelectedLocked = Boolean(
    selectedNote?.isLocked && !isPrivacyUnlocked && !unlockedNoteIds.has(selectedNote.id)
  );

  const fetchNotes = useCallback(async (silent = false) => {
    if (silent && (dirtyRef.current || savingRef.current)) return;
    const seq = ++loadSeqRef.current;
    if (!silent) setIsLoading(true);
    try {
      const data = await noteService.listNotes({ workspaceId: workspaceId ?? undefined });
      if (seq !== loadSeqRef.current || dirtyRef.current || savingRef.current) return;
      setLoadError(null);
      setNotes(data);
      setSelectedId((prev) => prev && data.some((n) => n.id === prev) ? prev : data[0]?.id ?? null);
    } catch (err) {
      if (!silent && seq === loadSeqRef.current) {
        setLoadError(formatApiErrorMessage(err, 'Không thể tải danh sách ghi chú.'));
      }
    } finally {
      if (seq === loadSeqRef.current) setIsLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    void fetchNotes();
  }, [fetchNotes]);

  // Event-driven Realtime Sync cho Ghi chú (không ghi đè khi user đang gõ dở)
  useEffect(() => {
    let timer: number | null = null;
    const unsubscribe = realtimeService.subscribe((event) => {
      if (event.domain === 'NOTES') {
        if (timer) window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          timer = null;
          void fetchNotes(true);
        }, 300);
      }
    });
    return () => {
      unsubscribe();
      if (timer) window.clearTimeout(timer);
    };
  }, [fetchNotes]);

  // A snapshot requested before a local write must not revert the edit or privacy lock.
  const commitNotes = useCallback((update: (prev: NoteItem[]) => NoteItem[]) => {
    loadSeqRef.current++;
    setIsLoading(false);
    setNotes(update);
  }, []);

  // Serialize writes for this editor. Never send a newer draft to an old timer's ID.
  const flushSave = useCallback(async (targetId = draftRef.current.id) => {
    while (savingRef.current) await savingRef.current;
    // Chỉ lưu bản nháp khi đổi không gian trong cùng một phiên.
    if (editorSession !== getSessionVersion()) return false;
    const snap = draftRef.current;
    if (snap.id !== targetId) return false;
    if (!targetId || !dirtyRef.current) return true;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    dirtyRef.current = false;
    setSaveState('saving');
    const save = noteService.updateNote(targetId, {
      title: snap.title,
      contentHtml: snap.html,
      fontFamily: snap.fontFamily,
      fontSize: snap.fontSize,
      colorTag: snap.colorTag,
      clearColorTag: snap.colorTag === null,
    }).then((updated) => {
      commitNotes((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));
      if (draftRef.current === snap) setSaveState('saved');
    }).catch((err) => {
      if (draftRef.current !== snap) return;
      dirtyRef.current = true;
      setSaveState('error');
      onShowToast?.(formatApiErrorMessage(err, 'Không thể lưu ghi chú.'));
    });
    savingRef.current = save;
    await save;
    savingRef.current = null;
    return draftRef.current === snap && !dirtyRef.current;
  }, [commitNotes, onShowToast, editorSession]);

  useEffect(() => {
    return () => {
      selectionSeqRef.current++;
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
      if (dirtyRef.current) void flushSave();
    };
  }, []);

  useEffect(() => {
    setShowSummaryDrawer(false);
    setNoteSummaryResult(null);
  }, [selectedId, isSelectedLocked]);

  // Sync editor DOM only when switching note or unlocking privacy curtain
  useEffect(() => {
    if (!selectedNote) {
      loadedNoteIdRef.current = null;
      wasLockedCurtainRef.current = false;
      setDraftTitle('');
      setDraftHtml('');
      draftRef.current = { ...draftRef.current, id: null };
      dirtyRef.current = false;
      setSaveState('idle');
      return;
    }
    const switchedNote = loadedNoteIdRef.current !== selectedNote.id;
    const unlockedCurtain = wasLockedCurtainRef.current && !isSelectedLocked;
    wasLockedCurtainRef.current = isSelectedLocked;

    if (switchedNote || unlockedCurtain) {
      loadedNoteIdRef.current = selectedNote.id;
      const safeHtml = sanitizeClientHtml(selectedNote.contentHtml || '');
      const title = selectedNote.title || '';
      const font = selectedNote.fontFamily || 'Inter';
      const size = selectedNote.fontSize || 15;
      const color = selectedNote.colorTag ?? null;
      setDraftTitle(title);
      setDraftHtml(safeHtml);
      setDraftFontFamily(font);
      setDraftFontSize(size);
      setDraftColorTag(color);
      draftRef.current = {
        id: selectedNote.id,
        title,
        html: safeHtml,
        fontFamily: font,
        fontSize: size,
        colorTag: color,
      };
      dirtyRef.current = false;
      setSaveState('idle');
      if (editorRef.current && !isSelectedLocked) {
        editorRef.current.innerHTML = safeHtml;
      }
    }
  }, [selectedNote, isSelectedLocked]);

  const scheduleAutoSave = useCallback((next: {
    title?: string;
    html?: string;
    fontFamily?: string;
    fontSize?: number;
    colorTag?: string | null;
  }) => {
    if (!draftRef.current.id) return;
    draftRef.current = { ...draftRef.current, ...next };
    dirtyRef.current = true;
    setSaveState('dirty');
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    const targetId = draftRef.current.id;
    saveTimerRef.current = window.setTimeout(() => {
      void flushSave(targetId);
    }, 700);
  }, [flushSave]);

  const syncToolbarStates = useCallback(() => {
    try {
      setActiveFormats({
        bold: document.queryCommandState('bold'),
        italic: document.queryCommandState('italic'),
        underline: document.queryCommandState('underline'),
        strikeThrough: document.queryCommandState('strikeThrough'),
        unorderedList: document.queryCommandState('insertUnorderedList'),
        orderedList: document.queryCommandState('insertOrderedList'),
      });
    } catch {
      // ignore outside contentEditable selection
    }
  }, []);

  const handleSelectNote = async (noteId: number) => {
    const selection = ++selectionSeqRef.current;
    if (noteId === selectedId) {
      setMobileShowEditor(true);
      return;
    }
    if (!await flushSave() || selection !== selectionSeqRef.current) return;
    setSelectedId(noteId);
    setMobileShowEditor(true);
  };

  const handleSummarizeCurrentNote = async () => {
    if (!selectedNote || isSelectedLocked || isSummarizingNote) return;
    const selection = selectionSeqRef.current;
    if (!await flushSave(selectedNote.id) || selection !== selectionSeqRef.current) return;
    setIsSummarizingNote(true);
    try {
      const res = await aiService.summarizeNotes({ noteId: selectedNote.id });
      if (selection !== selectionSeqRef.current || draftRef.current.id !== selectedNote.id || wasLockedCurtainRef.current) return;
      setNoteSummaryResult(res);
      setShowSummaryDrawer(true);
    } catch (err) {
      onShowToast?.(formatApiErrorMessage(err, 'Không thể dùng AI tóm tắt ghi chú này.'));
    } finally {
      setIsSummarizingNote(false);
    }
  };

  const handleInsertSummaryIntoNote = () => {
    if (!noteSummaryResult || !editorRef.current || isSelectedLocked) return;
    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const kpHtml = noteSummaryResult.keyPoints.length
      ? `<ul>${noteSummaryResult.keyPoints.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>`
      : '';
    const block = `<p><br></p><blockquote><p><b>Tóm tắt AI:</b> ${esc(noteSummaryResult.summary)}</p>${kpHtml}</blockquote><p><br></p>`;
    const combined = sanitizeClientHtml(`${editorRef.current.innerHTML}${block}`);
    editorRef.current.innerHTML = combined;
    setDraftHtml(combined);
    scheduleAutoSave({ html: combined });
    onShowToast?.('Đã chèn bản tóm tắt AI vào cuối ghi chú.');
  };

  const handleCreateNote = async () => {
    const selection = ++selectionSeqRef.current;
    if (!await flushSave() || selection !== selectionSeqRef.current) return;
    const previousDraft = draftRef.current;
    try {
      const created = await noteService.createNote({
        workspaceId: workspaceId ?? undefined,
        title: 'Ghi chú mới',
        contentHtml: '',
        fontFamily: draftFontFamily || 'Inter',
        fontSize: draftFontSize || 15,
      });
      commitNotes((prev) => [created, ...prev.filter((n) => n.id !== created.id)]);
      if (isLoading && selection === selectionSeqRef.current) void fetchNotes(true);
      if (selection !== selectionSeqRef.current || previousDraft !== draftRef.current) return;
      setSelectedId(created.id);
      setMobileShowEditor(true);
      window.setTimeout(() => editorRef.current?.focus(), 60);
    } catch (err) {
      onShowToast?.(formatApiErrorMessage(err, 'Không thể tạo ghi chú mới.'));
    }
  };

  const applyFormatCommand = (command: string, value?: string) => {
    if (!editorRef.current || isSelectedLocked) return;
    editorRef.current.focus();
    document.execCommand(command, false, value);
    const nextHtml = sanitizeClientHtml(editorRef.current.innerHTML);
    setDraftHtml(nextHtml);
    scheduleAutoSave({ html: nextHtml });
    syncToolbarStates();
  };

  const applyFontSizeToSelection = (sizePx: number) => {
    setDraftFontSize(sizePx);
    if (editorRef.current && !isSelectedLocked) {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && !sel.isCollapsed && editorRef.current.contains(sel.anchorNode)) {
        const range = sel.getRangeAt(0);
        const span = document.createElement('span');
        span.style.fontSize = `${sizePx}px`;
        try {
          range.surroundContents(span);
        } catch {
          const fragment = range.extractContents();
          span.appendChild(fragment);
          range.insertNode(span);
        }
        const nextHtml = sanitizeClientHtml(editorRef.current.innerHTML);
        setDraftHtml(nextHtml);
        scheduleAutoSave({ html: nextHtml, fontSize: sizePx });
        return;
      }
    }
    scheduleAutoSave({ fontSize: sizePx });
  };

  const applyFontFamily = (family: string) => {
    setDraftFontFamily(family);
    if (editorRef.current && !isSelectedLocked) {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && !sel.isCollapsed && editorRef.current.contains(sel.anchorNode)) {
        document.execCommand('fontName', false, family);
        const nextHtml = sanitizeClientHtml(editorRef.current.innerHTML);
        setDraftHtml(nextHtml);
        scheduleAutoSave({ html: nextHtml, fontFamily: family });
        return;
      }
    }
    scheduleAutoSave({ fontFamily: family });
  };

  const handleTogglePin = async (note: NoteItem) => {
    try {
      const updated = await noteService.togglePinNote(note.id, !note.isPinned);
      commitNotes((prev) => {
        const mapped = prev.map((n) => (n.id === updated.id ? { ...n, isPinned: updated.isPinned, updatedAt: updated.updatedAt } : n));
        return [...mapped].sort((a, b) => Number(b.isPinned) - Number(a.isPinned));
      });
    } catch (err) {
      onShowToast?.(formatApiErrorMessage(err, 'Không thể ghim ghi chú.'));
    }
  };

  const executeToggleLock = async (note: NoteItem) => {
    if (!note.isLocked && authService.needsPasswordSetupForPrivacyLock()) {
      setPendingGoogleLockId(note.id);
      return;
    }
    if (note.isLocked && !isPrivacyUnlocked && !unlockedNoteIds.has(note.id)) {
      setUnlockTargetId(note.id);
      return;
    }
    const selection = selectionSeqRef.current;
    if (!await flushSave(note.id) || selection !== selectionSeqRef.current) return;
    const nextLock = !note.isLocked;
    try {
      const updated = await noteService.toggleLockNote(note.id, nextLock);
      commitNotes((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));
      if (nextLock) {
        setUnlockedNoteIds((prev) => {
          const next = new Set(prev);
          next.delete(note.id);
          return next;
        });
        onShowToast?.('Đã khóa riêng tư ghi chú.');
      } else {
        onShowToast?.('Đã tắt khóa riêng tư ghi chú.');
      }
    } catch (err) {
      onShowToast?.(formatApiErrorMessage(err, 'Không thể thay đổi trạng thái khóa.'));
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await noteService.deleteNote(deleteTarget.id);
      const remaining = notes.filter((n) => n.id !== deleteTarget.id);
      commitNotes((prev) => prev.filter((n) => n.id !== deleteTarget.id));
      if (selectedId === deleteTarget.id) {
        dirtyRef.current = false;
        setSelectedId(remaining[0]?.id ?? null);
        setMobileShowEditor(false);
      }
      setDeleteTarget(null);
      onShowToast?.('Đã xóa ghi chú.');
    } catch (err) {
      onShowToast?.(formatApiErrorMessage(err, 'Không thể xóa ghi chú.'));
    } finally {
      setIsDeleting(false);
    }
  };

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter((n) => {
      if (n.isLocked && !isPrivacyUnlocked && !unlockedNoteIds.has(n.id)) return false;
      const t = (n.title || '').toLowerCase();
      const p = (n.plainText || '').toLowerCase();
      return t.includes(q) || p.includes(q);
    });
  }, [notes, searchQuery, isPrivacyUnlocked, unlockedNoteIds]);

  const plainStats = useMemo(() => {
    const text = htmlToPlainText(draftHtml);
    const words = text ? text.split(/\s+/).filter(Boolean).length : 0;
    return { chars: text.length, words };
  }, [draftHtml]);

  return (
    <div className={`notes-workspace ${mobileShowEditor && selectedNote ? 'is-editing-mobile' : ''}`}>
      {/* Left Notes Rail */}
      <aside className="notes-panel-glass notes-sidebar">
        <div className="notes-sidebar-header">
          <div className="notes-search-box">
            <Search size={14} className="notes-search-icon" />
            <input
              type="text"
              className="notes-search-input"
              placeholder="Tìm ghi chú..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <button
                type="button"
                className="notes-search-clear"
                onClick={() => setSearchQuery('')}
                aria-label="Xóa từ khóa tìm kiếm"
              >
                <X size={13} />
              </button>
            )}
          </div>
        </div>

        <div className="notes-list">
          <button
            type="button"
            className="notes-quick-new-row"
            onClick={handleCreateNote}
          >
            <Plus size={15} />
            <span>Thêm ghi chú mới</span>
          </button>

          {isLoading ? (
            <div className="notes-empty-rail">Đang tải ghi chú...</div>
          ) : loadError ? (
            <div className="notes-empty-rail">
              <span>{loadError}</span>
              <button type="button" className="notes-tool-btn is-active" onClick={() => fetchNotes()}>
                Thử lại
              </button>
            </div>
          ) : filteredNotes.length === 0 ? (
            <div className="notes-empty-rail">
              <span>{searchQuery ? 'Không tìm thấy ghi chú phù hợp.' : 'Chưa có ghi chú nào.'}</span>
            </div>
          ) : (
            filteredNotes.map((note) => {
              const hiddenByLock = note.isLocked && !isPrivacyUnlocked && !unlockedNoteIds.has(note.id);
              const isActive = note.id === selectedId;
              return (
                <div
                  key={note.id}
                  role="button"
                  tabIndex={0}
                  className={`notes-list-item ${isActive ? 'is-active' : ''}`}
                  onClick={() => void handleSelectNote(note.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      void handleSelectNote(note.id);
                    }
                  }}
                >
                  <div className="notes-list-item-top">
                    <div className="notes-list-item-title-wrap">
                      {note.colorTag && (
                        <span className="notes-color-dot" style={{ backgroundColor: note.colorTag }} />
                      )}
                      {note.isLocked && <EyeLockIcon locked={hiddenByLock} size={13} color={hiddenByLock ? '#ef4444' : '#0f766e'} />}
                      <span className="notes-list-item-title">
                        {hiddenByLock ? 'Ghi chú riêng tư' : (note.title || 'Chưa có tiêu đề')}
                      </span>
                    </div>

                    <div className="notes-list-item-actions" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className={`notes-item-icon-btn ${note.isPinned ? 'is-pinned' : ''}`}
                        onClick={() => void handleTogglePin(note)}
                        title={note.isPinned ? 'Bỏ ghim' : 'Ghim ghi chú'}
                        aria-label="Ghim ghi chú"
                      >
                        <Pin size={13} />
                      </button>
                      <button
                        type="button"
                        className="notes-item-icon-btn is-danger"
                        onClick={() => setDeleteTarget(note)}
                        title="Xóa ghi chú"
                        aria-label="Xóa ghi chú"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>

                  <div className={`notes-list-item-snippet ${hiddenByLock ? 'is-locked-text' : ''}`}>
                    {hiddenByLock
                      ? 'Nội dung đang được bảo vệ bằng mật khẩu riêng tư.'
                      : (note.plainText || 'Ghi chú trống...')}
                  </div>

                  <div className="notes-list-item-meta">
                    <span>{formatDateDDMMYYYY(note.updatedAt)}</span>
                    {note.isPinned && <span>Đã ghim</span>}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Main Rich-Text Editor */}
      <section className="notes-panel-glass notes-editor-card">
        {!selectedNote ? (
          <div className="notes-empty-editor">
            <StickyNote size={42} strokeWidth={1.6} />
            <div>
              <strong>Ghi chú cá nhân thông minh</strong>
              <p style={{ marginTop: 6, fontSize: '0.86rem' }}>
                Lưu nhanh ý tưởng của bạn ở đây!
              </p>
            </div>
            <button type="button" className="notes-create-primary-btn" onClick={handleCreateNote}>
              <Plus size={16} />
              <span>Tạo ghi chú đầu tiên</span>
            </button>
          </div>
        ) : (
          <>
            {/* Formatting Toolbar */}
            <div className="notes-toolbar">
              <div className="notes-toolbar-group is-actions">
                {saveState === 'error' ? (
                  <button
                    type="button"
                    className="notes-save-pill is-error"
                    onClick={() => void flushSave(selectedNote.id)}
                  >
                    Lỗi lưu · Thử lại
                  </button>
                ) : (
                  <span className={`notes-save-pill ${saveState === 'saving' || saveState === 'dirty' ? 'is-saving' : ''}`}>
                    {saveState === 'saving' ? 'Đang lưu...' : saveState === 'dirty' ? 'Chờ lưu...' : 'Đã lưu'}
                  </span>
                )}

                <button
                  type="button"
                  className="notes-tool-btn notes-ai-summary-btn"
                  onClick={() => void handleSummarizeCurrentNote()}
                  disabled={isSelectedLocked || isSummarizingNote}
                  title="Dùng SmartTask AI tóm tắt ghi chú này"
                >
                  {isSummarizingNote ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                  <span>AI Tóm tắt</span>
                </button>

                <button
                  type="button"
                  className={`notes-tool-btn ${selectedNote.isPinned ? 'is-active' : ''}`}
                  onClick={() => void handleTogglePin(selectedNote)}
                  title={selectedNote.isPinned ? 'Bỏ ghim' : 'Ghim lên đầu'}
                >
                  <Pin size={15} />
                </button>

                <button
                  type="button"
                  className={`notes-tool-btn ${selectedNote.isLocked ? 'is-active' : ''}`}
                  onClick={() => void executeToggleLock(selectedNote)}
                  title={
                    isSelectedLocked
                      ? 'Nhập mật khẩu để mở khóa'
                      : selectedNote.isLocked
                        ? 'Tắt khóa riêng tư'
                        : 'Khóa riêng tư ghi chú'
                  }
                >
                  <EyeLockIcon locked={isSelectedLocked} size={15} />
                </button>

                <button
                  type="button"
                  className="notes-tool-btn is-danger"
                  onClick={() => setDeleteTarget(selectedNote)}
                  title="Xóa ghi chú"
                >
                  <Trash2 size={15} />
                </button>
              </div>

              <div className="notes-tool-cluster">
                <button
                  type="button"
                  className="notes-tool-btn notes-mobile-back-btn"
                  onClick={() => setMobileShowEditor(false)}
                  title="Quay lại danh sách"
                >
                  <ChevronLeft size={16} />
                </button>

                <HoverSelect
                  className="notes-toolbar-select is-font"
                  style={{ width: 132 }}
                  value={draftFontFamily}
                  onChange={(e) => applyFontFamily(e.target.value)}
                  disabled={isSelectedLocked}
                  title="Chọn font chữ"
                  aria-label="Chọn font chữ"
                >
                  {FONT_FAMILIES.map((f) => (
                    <option key={f.value} value={f.value}>{f.label}</option>
                  ))}
                </HoverSelect>

                <HoverSelect
                  className="notes-toolbar-select is-size"
                  style={{ width: 68 }}
                  value={draftFontSize}
                  onChange={(e) => applyFontSizeToSelection(Number(e.target.value))}
                  disabled={isSelectedLocked}
                  title="Cỡ chữ"
                  aria-label="Cỡ chữ"
                >
                  {FONT_SIZES.map((sz) => (
                    <option key={sz} value={sz}>{sz}px</option>
                  ))}
                </HoverSelect>
              </div>

              <div className="notes-tool-cluster">
                <button
                  type="button"
                  className={`notes-tool-btn ${activeFormats.bold ? 'is-active' : ''}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyFormatCommand('bold')}
                  disabled={isSelectedLocked}
                  title="In đậm (Ctrl+B)"
                >
                  <Bold size={14} />
                </button>
                <button
                  type="button"
                  className={`notes-tool-btn ${activeFormats.italic ? 'is-active' : ''}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyFormatCommand('italic')}
                  disabled={isSelectedLocked}
                  title="In nghiêng (Ctrl+I)"
                >
                  <Italic size={14} />
                </button>
                <button
                  type="button"
                  className={`notes-tool-btn ${activeFormats.underline ? 'is-active' : ''}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyFormatCommand('underline')}
                  disabled={isSelectedLocked}
                  title="Gạch chân (Ctrl+U)"
                >
                  <Underline size={14} />
                </button>
                <button
                  type="button"
                  className={`notes-tool-btn ${activeFormats.strikeThrough ? 'is-active' : ''}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyFormatCommand('strikeThrough')}
                  disabled={isSelectedLocked}
                  title="Gạch ngang"
                >
                  <Strikethrough size={14} />
                </button>

                <span className="notes-toolbar-divider" />

                <button
                  type="button"
                  className={`notes-tool-btn ${activeFormats.unorderedList ? 'is-active' : ''}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyFormatCommand('insertUnorderedList')}
                  disabled={isSelectedLocked}
                  title="Danh sách chấm tròn"
                >
                  <List size={14} />
                </button>
                <button
                  type="button"
                  className={`notes-tool-btn ${activeFormats.orderedList ? 'is-active' : ''}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyFormatCommand('insertOrderedList')}
                  disabled={isSelectedLocked}
                  title="Danh sách đánh số (1, 2, 3)"
                >
                  <ListOrdered size={14} />
                </button>

                <span className="notes-toolbar-divider" />

                <button
                  type="button"
                  className="notes-tool-btn"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyFormatCommand('justifyLeft')}
                  disabled={isSelectedLocked}
                  title="Căn trái"
                >
                  <AlignLeft size={14} />
                </button>
                <button
                  type="button"
                  className="notes-tool-btn"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyFormatCommand('justifyCenter')}
                  disabled={isSelectedLocked}
                  title="Căn giữa"
                >
                  <AlignCenter size={14} />
                </button>
                <button
                  type="button"
                  className="notes-tool-btn"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyFormatCommand('justifyRight')}
                  disabled={isSelectedLocked}
                  title="Căn phải"
                >
                  <AlignRight size={14} />
                </button>
              </div>

              <div className="notes-tool-cluster">
                <div className="notes-color-palette" title="Màu chữ vùng chọn">
                  {TEXT_COLORS.map((c) => (
                    <button
                      key={c.value}
                      type="button"
                      className="notes-swatch-btn"
                      style={{ backgroundColor: c.value }}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => applyFormatCommand('foreColor', c.value)}
                      disabled={isSelectedLocked}
                      title={c.label}
                    />
                  ))}
                </div>

                <span className="notes-toolbar-divider" />

                <button
                  type="button"
                  className="notes-tool-btn"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyFormatCommand('removeFormat')}
                  disabled={isSelectedLocked}
                  title="Xóa định dạng vùng chọn"
                >
                  <RemoveFormatting size={14} />
                </button>
                <button
                  type="button"
                  className="notes-tool-btn"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyFormatCommand('undo')}
                  disabled={isSelectedLocked}
                  title="Hoàn tác"
                >
                  <Undo2 size={14} />
                </button>
                <button
                  type="button"
                  className="notes-tool-btn"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyFormatCommand('redo')}
                  disabled={isSelectedLocked}
                  title="Làm lại"
                >
                  <Redo2 size={14} />
                </button>
              </div>
            </div>

            {!isSelectedLocked && shouldRenderSummary && noteSummaryResult && (
              <div className={`notes-summary-drawer ${isClosingSummary ? 'is-closing' : ''}`}>
                <div className="notes-summary-drawer-head">
                  <div className="notes-summary-drawer-title">
                    <Sparkles size={15} />
                    <span>Tổng hợp AI</span>
                    {noteSummaryResult.modelUsed && noteSummaryResult.modelUsed !== 'none' && (
                      <span className="notes-summary-model-pill">{noteSummaryResult.modelUsed}</span>
                    )}
                  </div>
                  <div className="notes-summary-drawer-actions">
                    <button
                      type="button"
                      className="notes-summary-action-btn is-primary"
                      onClick={handleInsertSummaryIntoNote}
                    >
                      Chèn vào ghi chú
                    </button>
                    <button
                      type="button"
                      className="notes-summary-action-btn"
                      onClick={() => {
                        const text = [
                          noteSummaryResult.summary,
                          ...noteSummaryResult.keyPoints.map((k) => `- ${k}`),
                        ].join('\n');
                        void navigator.clipboard?.writeText(text);
                        onShowToast?.('Đã sao chép bản tóm tắt AI.');
                      }}
                    >
                      <Copy size={13} /> Sao chép
                    </button>
                    <button
                      type="button"
                      className="notes-item-icon-btn"
                      onClick={() => setShowSummaryDrawer(false)}
                      aria-label="Đóng bản tóm tắt AI"
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>
                <p className="notes-summary-text">{noteSummaryResult.summary}</p>
                {noteSummaryResult.keyPoints.length > 0 && (
                  <ul className="notes-summary-points">
                    {noteSummaryResult.keyPoints.map((pt, idx) => (
                      <li key={idx}>{pt}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {isSelectedLocked ? (
              <div className="notes-privacy-curtain">
                <div className="notes-privacy-curtain-icon">
                  <EyeLockIcon locked size={28} />
                </div>
                <strong style={{ fontSize: '1.05rem', color: 'var(--text-primary)' }}>
                  Ghi chú đang được khóa riêng tư
                </strong>
                <p style={{ maxWidth: 360, fontSize: '0.86rem' }}>
                  Nhập mật khẩu tài khoản để xem và chỉnh sửa nội dung ghi chú này.
                </p>
                <button
                  type="button"
                  className="notes-unlock-btn"
                  onClick={() => setUnlockTargetId(selectedNote.id)}
                >
                  <EyeLockIcon locked size={15} color="#ffffff" />
                  <span>Mở khóa ghi chú</span>
                </button>
              </div>
            ) : (
              <div key={selectedNote.id} className="notes-editor-body-wrap">
                <div className="notes-editor-header">
                  <input
                    type="text"
                    className="notes-title-input"
                    placeholder="Tiêu đề ghi chú..."
                    value={draftTitle}
                    maxLength={255}
                    onChange={(e) => {
                      const nextTitle = e.target.value;
                      setDraftTitle(nextTitle);
                      scheduleAutoSave({ title: nextTitle });
                    }}
                  />
                  <div className="notes-editor-subbar">
                    <span>
                      {plainStats.words} từ · {plainStats.chars} ký tự · Cập nhật {formatDateDDMMYYYY(selectedNote.updatedAt)}
                    </span>
                    <div className="notes-tag-dots" title="Màu nhãn ghi chú">
                      {NOTE_TAG_COLORS.map((tag) => (
                        <button
                          key={tag.label}
                          type="button"
                          className={`notes-tag-dot-btn ${draftColorTag === tag.value ? 'is-selected' : ''}`}
                          style={{
                            backgroundColor: tag.value || 'transparent',
                            borderColor: tag.value ? undefined : 'var(--border)',
                          }}
                          onClick={() => {
                            setDraftColorTag(tag.value);
                            scheduleAutoSave({ colorTag: tag.value });
                          }}
                          title={tag.label}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                <div className="notes-editor-scroll">
                  <div
                    ref={editorRef}
                    className="notes-editor-content"
                    contentEditable
                    suppressContentEditableWarning
                    data-placeholder="Viết ghi chú của bạn tại đây... (Hỗ trợ Ctrl+B, Ctrl+I, Ctrl+U, danh sách đánh số)"
                    style={{
                      fontFamily: `'${draftFontFamily}', 'Inter', sans-serif`,
                      fontSize: `${draftFontSize}px`,
                    }}
                    onInput={(e) => {
                      const rawHtml = (e.currentTarget as HTMLDivElement).innerHTML;
                      setDraftHtml(rawHtml);
                      scheduleAutoSave({ html: rawHtml });
                      syncToolbarStates();
                    }}
                    onKeyUp={syncToolbarStates}
                    onMouseUp={syncToolbarStates}
                    onPaste={(e) => {
                      const html = e.clipboardData.getData('text/html');
                      const text = e.clipboardData.getData('text/plain');
                      if (html) {
                        e.preventDefault();
                        const cleaned = sanitizeClientHtml(html);
                        document.execCommand('insertHTML', false, cleaned);
                        if (editorRef.current) {
                          const nextHtml = sanitizeClientHtml(editorRef.current.innerHTML);
                          setDraftHtml(nextHtml);
                          scheduleAutoSave({ html: nextHtml });
                        }
                      } else if (text) {
                        e.preventDefault();
                        document.execCommand('insertText', false, text);
                      }
                    }}
                  />
                </div>
              </div>
            )}
          </>
        )}
      </section>

      <PrivacyPasswordModal
        isOpen={unlockTargetId !== null}
        onClose={() => setUnlockTargetId(null)}
        onSuccess={() => {
          if (unlockTargetId !== null) {
            setUnlockedNoteIds((prev) => new Set(prev).add(unlockTargetId));
          }
          setUnlockTargetId(null);
        }}
      />

      <GoogleAccountLinkModal
        isOpen={pendingGoogleLockId !== null}
        onClose={() => setPendingGoogleLockId(null)}
        onSuccess={async () => {
          const targetId = pendingGoogleLockId;
          setPendingGoogleLockId(null);
          if (targetId !== null) {
            try {
              const updated = await noteService.toggleLockNote(targetId, true);
              commitNotes((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));
              onShowToast?.('Đã liên kết mật khẩu SmartTask và khóa ghi chú!');
            } catch (err) {
              onShowToast?.(formatApiErrorMessage(err, 'Không thể khóa ghi chú.'));
            }
          }
        }}
      />

      <ConfirmModal
        isOpen={deleteTarget !== null}
        title="Xóa ghi chú"
        message={`Bạn có chắc muốn xóa ghi chú "${deleteTarget?.title || 'Chưa có tiêu đề'}"?`}
        confirmText="Xóa ghi chú"
        cancelText="Hủy bỏ"
        isDanger
        isLoading={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => !isDeleting && setDeleteTarget(null)}
      />
    </div>
  );
}
