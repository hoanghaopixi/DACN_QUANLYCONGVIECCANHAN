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
import { useLanguage } from '../i18n/LanguageContext';
import { isEnglishActive } from '../i18n/locale';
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

const activeText = (vi: string, en: string) => isEnglishActive() ? en : vi;
const englishNoteCount = new Intl.NumberFormat('en-GB');
const englishNoteDate = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric',
});

const FONT_FAMILIES = [
  { label: 'Inter (Mặc định)', value: 'Inter', css: "'Inter', sans-serif" },
  { label: 'Times New Roman', value: 'Times New Roman', css: "'Times New Roman', Times, serif" },
  { label: 'Arial', value: 'Arial', css: 'Arial, Helvetica, sans-serif' },
  { label: 'Georgia', value: 'Georgia', css: "Georgia, 'Times New Roman', serif" },
  { label: 'Verdana', value: 'Verdana', css: 'Verdana, Geneva, sans-serif' },
  { label: 'Be Vietnam Pro', value: 'Be Vietnam Pro', css: "'Be Vietnam Pro', sans-serif" },
  { label: 'Merriweather', value: 'Merriweather', css: "'Merriweather', Georgia, serif" },
  { label: 'Lora', value: 'Lora', css: "'Lora', Georgia, serif" },
  { label: 'JetBrains Mono', value: 'JetBrains Mono', css: "'JetBrains Mono', Consolas, monospace" },
];

function getFontCssStack(family: string): string {
  const found = FONT_FAMILIES.find((f) => f.value.toLowerCase() === family.trim().toLowerCase());
  return found ? found.css : `'${family.replace(/['"<>]/g, '')}', 'Inter', sans-serif`;
}

function matchKnownFontFamily(computedFamily: string, fallback: string): string {
  const lower = computedFamily.toLowerCase();
  for (const font of FONT_FAMILIES) {
    if (lower.includes(font.value.toLowerCase())) {
      return font.value;
    }
  }
  return fallback;
}

const FONT_SIZES = [11, 12, 13, 14, 15, 16, 18, 20, 24, 28, 32, 36];

const TEXT_COLORS = [
  { label: 'Mặc định', englishLabel: 'Default', value: '#1e293b' },
  { label: 'Xanh ngọc', englishLabel: 'Teal', value: '#0f766e' },
  { label: 'Xanh dương', englishLabel: 'Blue', value: '#2563eb' },
  { label: 'Vàng cam', englishLabel: 'Orange', value: '#d97706' },
  { label: 'Đỏ', englishLabel: 'Red', value: '#dc2626' },
  { label: 'Tím', englishLabel: 'Purple', value: '#7c3aed' },
];

const NOTE_TAG_COLORS = [
  { label: 'Không nhãn', englishLabel: 'No label', value: null },
  { label: 'Ngọc', englishLabel: 'Teal', value: '#0f766e' },
  { label: 'Lam', englishLabel: 'Blue', value: '#2563eb' },
  { label: 'Hổ phách', englishLabel: 'Amber', value: '#d97706' },
  { label: 'Hồng', englishLabel: 'Pink', value: '#db2777' },
  { label: 'Tím', englishLabel: 'Purple', value: '#7c3aed' },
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
  const { isEnglish } = useLanguage();
  const tr = (vi: string, en: string) => isEnglish ? en : vi;
  const formatNoteDate = (value: string) => {
    if (!isEnglish) return formatDateDDMMYYYY(value);
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? englishNoteDate.format(date) : '';
  };
  const [editorSession] = useState(getSessionVersion);
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<{ cause: unknown } | null>(null);

  const [draftTitle, setDraftTitle] = useState('');
  const [draftHtml, setDraftHtml] = useState('');
  const [draftFontFamily, setDraftFontFamily] = useState('Inter');
  const [draftFontSize, setDraftFontSize] = useState(15);
  const [activeFontFamily, setActiveFontFamily] = useState('Inter');
  const [activeFontSize, setActiveFontSize] = useState(15);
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
  const savedRangeRef = useRef<Range | null>(null);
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
        setLoadError({ cause: err });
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
      onShowToast?.(formatApiErrorMessage(err, activeText('Không thể lưu ghi chú.', 'Could not save the note.')));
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
      setActiveFontFamily(font);
      setActiveFontSize(size);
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
      const editor = editorRef.current;
      const sel = window.getSelection();
      if (editor && sel && sel.rangeCount > 0 && editor.contains(sel.anchorNode)) {
        savedRangeRef.current = sel.getRangeAt(0).cloneRange();
        const anchorEl = sel.anchorNode?.nodeType === Node.TEXT_NODE
          ? sel.anchorNode.parentElement
          : (sel.anchorNode as HTMLElement | null);
        if (anchorEl && editor.contains(anchorEl)) {
          const computed = window.getComputedStyle(anchorEl);
          const matchedFont = matchKnownFontFamily(computed.fontFamily || '', draftRef.current.fontFamily);
          setActiveFontFamily(matchedFont);
          const parsedSize = Math.round(parseFloat(computed.fontSize || ''));
          if (Number.isFinite(parsedSize) && parsedSize >= 8 && parsedSize <= 72) {
            setActiveFontSize(parsedSize);
          }
        }
      }
    } catch {
      // ignore outside contentEditable selection
    }
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onSelectionChange = () => {
      const editor = editorRef.current;
      const sel = window.getSelection();
      if (editor && sel && sel.rangeCount > 0 && editor.contains(sel.anchorNode)) {
        syncToolbarStates();
      }
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => document.removeEventListener('selectionchange', onSelectionChange);
  }, [syncToolbarStates]);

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
      onShowToast?.(formatApiErrorMessage(err, activeText('Không thể dùng AI tóm tắt ghi chú này.', 'Could not summarize this note with AI.')));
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
    const block = `<p><br></p><blockquote><p><b>${tr('Tóm tắt AI:', 'AI summary:')}</b> ${esc(noteSummaryResult.summary)}</p>${kpHtml}</blockquote><p><br></p>`;
    const combined = sanitizeClientHtml(`${editorRef.current.innerHTML}${block}`);
    editorRef.current.innerHTML = combined;
    setDraftHtml(combined);
    scheduleAutoSave({ html: combined });
    onShowToast?.(activeText('Đã chèn bản tóm tắt AI vào cuối ghi chú.', 'AI summary added to the end of the note.'));
  };

  const handleCreateNote = async () => {
    const selection = ++selectionSeqRef.current;
    if (!await flushSave() || selection !== selectionSeqRef.current) return;
    const previousDraft = draftRef.current;
    try {
      const created = await noteService.createNote({
        workspaceId: workspaceId ?? undefined,
        title: activeText('Ghi chú mới', 'New note'),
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
      onShowToast?.(formatApiErrorMessage(err, activeText('Không thể tạo ghi chú mới.', 'Could not create a note.')));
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

  const applyWordStyle = (kind: 'fontFamily' | 'fontSize', value: string | number) => {
    const editor = editorRef.current;
    if (kind === 'fontFamily') {
      setActiveFontFamily(String(value));
    } else {
      setActiveFontSize(Number(value));
    }
    if (!editor || isSelectedLocked) return;

    const sel = window.getSelection();
    let range: Range | null = null;
    if (sel && sel.rangeCount > 0 && editor.contains(sel.anchorNode)) {
      range = sel.getRangeAt(0);
    } else if (savedRangeRef.current && editor.contains(savedRangeRef.current.startContainer)) {
      range = savedRangeRef.current.cloneRange();
      sel?.removeAllRanges();
      sel?.addRange(range);
    }

    const cssProp = kind === 'fontFamily' ? 'font-family' : 'font-size';
    const cssVal = kind === 'fontFamily' ? getFontCssStack(String(value)) : `${Number(value)}px`;

    // Case 1: Text is highlighted -> apply style strictly to selected text (like MS Word)
    if (range && !range.collapsed) {
      editor.focus();
      const span = document.createElement('span');
      if (kind === 'fontFamily') {
        span.style.fontFamily = cssVal;
      } else {
        span.style.fontSize = cssVal;
      }

      const fragment = range.extractContents();
      // Remove conflicting inline font-family / font-size on inner elements so new choice always wins
      const descendants = fragment.querySelectorAll<HTMLElement>('*');
      descendants.forEach((el) => {
        el.style.removeProperty(cssProp);
        if (kind === 'fontFamily' && el.tagName === 'FONT') {
          el.removeAttribute('face');
        }
        if (kind === 'fontSize' && el.tagName === 'FONT') {
          el.removeAttribute('size');
        }
      });
      span.appendChild(fragment);
      range.insertNode(span);

      // Keep the newly styled text highlighted so user can chain bold/size/color immediately
      const newRange = document.createRange();
      newRange.selectNodeContents(span);
      sel?.removeAllRanges();
      sel?.addRange(newRange);
      savedRangeRef.current = newRange.cloneRange();

      const nextHtml = sanitizeClientHtml(editor.innerHTML);
      setDraftHtml(nextHtml);
      scheduleAutoSave({ html: nextHtml });
      return;
    }

    // Case 2: No text selected -> if note is empty, update whole note default font/size
    const hasText = htmlToPlainText(editor.innerHTML).replace(/\u200B/g, '').length > 0;
    if (!hasText) {
      if (kind === 'fontFamily') {
        setDraftFontFamily(String(value));
        scheduleAutoSave({ fontFamily: String(value) });
      } else {
        setDraftFontSize(Number(value));
        scheduleAutoSave({ fontSize: Number(value) });
      }
      editor.focus();
      return;
    }

    // Case 3: Note has text and caret is collapsed -> start typing from caret in new font/size (like MS Word)
    editor.focus();
    const activeSel = window.getSelection();
    if (!range) {
      range = document.createRange();
      range.selectNodeContents(editor);
      range.collapse(false);
      activeSel?.removeAllRanges();
      activeSel?.addRange(range);
    }
    const typingSpan = document.createElement('span');
    if (kind === 'fontFamily') {
      typingSpan.style.fontFamily = cssVal;
    } else {
      typingSpan.style.fontSize = cssVal;
    }
    const zwsp = document.createTextNode('\u200B');
    typingSpan.appendChild(zwsp);
    range.insertNode(typingSpan);

    const caretRange = document.createRange();
    caretRange.setStart(zwsp, 1);
    caretRange.collapse(true);
    activeSel?.removeAllRanges();
    activeSel?.addRange(caretRange);
    savedRangeRef.current = caretRange.cloneRange();
  };

  const applyFontSizeToSelection = (sizePx: number) => {
    applyWordStyle('fontSize', sizePx);
  };

  const applyFontFamily = (family: string) => {
    applyWordStyle('fontFamily', family);
  };

  const handleTogglePin = async (note: NoteItem) => {
    try {
      const updated = await noteService.togglePinNote(note.id, !note.isPinned);
      commitNotes((prev) => {
        const mapped = prev.map((n) => (n.id === updated.id ? { ...n, isPinned: updated.isPinned, updatedAt: updated.updatedAt } : n));
        return [...mapped].sort((a, b) => Number(b.isPinned) - Number(a.isPinned));
      });
    } catch (err) {
      onShowToast?.(formatApiErrorMessage(err, activeText('Không thể ghim ghi chú.', 'Could not change the note pin.')));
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
        onShowToast?.(activeText('Đã khóa riêng tư ghi chú.', 'Note locked for privacy.'));
      } else {
        onShowToast?.(activeText('Đã tắt khóa riêng tư ghi chú.', 'Privacy lock turned off for this note.'));
      }
    } catch (err) {
      onShowToast?.(formatApiErrorMessage(err, activeText('Không thể thay đổi trạng thái khóa.', 'Could not change the privacy lock.')));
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
      onShowToast?.(activeText('Đã xóa ghi chú.', 'Note deleted.'));
    } catch (err) {
      onShowToast?.(formatApiErrorMessage(err, activeText('Không thể xóa ghi chú.', 'Could not delete the note.')));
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
              placeholder={tr('Tìm ghi chú...', 'Search notes…')}
              aria-label={tr('Tìm ghi chú', 'Search notes')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <button
                type="button"
                className="notes-search-clear"
                onClick={() => setSearchQuery('')}
                aria-label={tr('Xóa từ khóa tìm kiếm', 'Clear search')}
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
            <span>{tr('Thêm ghi chú mới', 'Add a note')}</span>
          </button>

          {isLoading ? (
            <div className="notes-empty-rail">{tr('Đang tải ghi chú...', 'Loading notes…')}</div>
          ) : loadError ? (
            <div className="notes-empty-rail">
              <span role="alert">{formatApiErrorMessage(loadError.cause, tr('Không thể tải danh sách ghi chú.', 'Could not load notes.'))}</span>
              <button type="button" className="notes-tool-btn is-active" onClick={() => fetchNotes()}>
                {tr('Thử lại', 'Try again')}
              </button>
            </div>
          ) : filteredNotes.length === 0 ? (
            <div className="notes-empty-rail">
              <span>{searchQuery ? tr('Không tìm thấy ghi chú phù hợp.', 'No matching notes.') : tr('Chưa có ghi chú nào.', 'No notes yet.')}</span>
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
                        {hiddenByLock ? tr('Ghi chú riêng tư', 'Private note') : (note.title || tr('Chưa có tiêu đề', 'Untitled'))}
                      </span>
                    </div>

                    <div className="notes-list-item-actions" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className={`notes-item-icon-btn ${note.isPinned ? 'is-pinned' : ''}`}
                        onClick={() => void handleTogglePin(note)}
                        title={note.isPinned ? tr('Bỏ ghim', 'Unpin note') : tr('Ghim ghi chú', 'Pin note')}
                        aria-label={note.isPinned ? tr('Bỏ ghim', 'Unpin note') : tr('Ghim ghi chú', 'Pin note')}
                      >
                        <Pin size={13} />
                      </button>
                      <button
                        type="button"
                        className="notes-item-icon-btn is-danger"
                        onClick={() => setDeleteTarget(note)}
                        title={tr('Xóa ghi chú', 'Delete note')}
                        aria-label={tr('Xóa ghi chú', 'Delete note')}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>

                  <div className={`notes-list-item-snippet ${hiddenByLock ? 'is-locked-text' : ''}`}>
                    {hiddenByLock
                      ? tr('Nội dung đang được bảo vệ bằng mật khẩu riêng tư.', 'This content is protected by a privacy password.')
                      : (note.plainText || tr('Ghi chú trống...', 'Empty note…'))}
                  </div>

                  <div className="notes-list-item-meta">
                    <span>{formatNoteDate(note.updatedAt)}</span>
                    {note.isPinned && <span>{tr('Đã ghim', 'Pinned')}</span>}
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
              <strong>{tr('Ghi chú cá nhân thông minh', 'Smart personal notes')}</strong>
              <p style={{ marginTop: 6, fontSize: '0.86rem' }}>
                {tr('Lưu nhanh ý tưởng của bạn ở đây!', 'Capture your ideas here.')}
              </p>
            </div>
            <button type="button" className="notes-create-primary-btn" onClick={handleCreateNote}>
              <Plus size={16} />
              <span>{tr('Tạo ghi chú đầu tiên', 'Create your first note')}</span>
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
                    {tr('Lỗi lưu · Thử lại', 'Save failed · Try again')}
                  </button>
                ) : (
                  <span className={`notes-save-pill ${saveState === 'saving' || saveState === 'dirty' ? 'is-saving' : ''}`}>
                    {saveState === 'saving' ? tr('Đang lưu...', 'Saving…') : saveState === 'dirty' ? tr('Chờ lưu...', 'Waiting to save…') : tr('Đã lưu', 'Saved')}
                  </span>
                )}

                <button
                  type="button"
                  className="notes-tool-btn notes-ai-summary-btn"
                  onClick={() => void handleSummarizeCurrentNote()}
                  disabled={isSelectedLocked || isSummarizingNote}
                  title={tr('Dùng SmartTask AI tóm tắt ghi chú này', 'Summarize this note with SmartTask AI')}
                >
                  {isSummarizingNote ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                  <span>{isSummarizingNote && isEnglish ? 'Summarizing…' : tr('AI Tóm tắt', 'AI summary')}</span>
                </button>

                <button
                  type="button"
                  className={`notes-tool-btn ${selectedNote.isPinned ? 'is-active' : ''}`}
                  onClick={() => void handleTogglePin(selectedNote)}
                  title={selectedNote.isPinned ? tr('Bỏ ghim', 'Unpin note') : tr('Ghim lên đầu', 'Pin to top')}
                >
                  <Pin size={15} />
                </button>

                <button
                  type="button"
                  className={`notes-tool-btn ${selectedNote.isLocked ? 'is-active' : ''}`}
                  onClick={() => void executeToggleLock(selectedNote)}
                  title={
                    isSelectedLocked
                      ? tr('Nhập mật khẩu để mở khóa', 'Enter password to unlock')
                      : selectedNote.isLocked
                        ? tr('Tắt khóa riêng tư', 'Turn off privacy lock')
                        : tr('Khóa riêng tư ghi chú', 'Lock note for privacy')
                  }
                >
                  <EyeLockIcon locked={isSelectedLocked} size={15} />
                </button>

                <button
                  type="button"
                  className="notes-tool-btn is-danger"
                  onClick={() => setDeleteTarget(selectedNote)}
                  title={tr('Xóa ghi chú', 'Delete note')}
                >
                  <Trash2 size={15} />
                </button>
              </div>

              <div className="notes-tool-cluster">
                <button
                  type="button"
                  className="notes-tool-btn notes-mobile-back-btn"
                  onClick={() => setMobileShowEditor(false)}
                  title={tr('Quay lại danh sách', 'Back to notes')}
                >
                  <ChevronLeft size={16} />
                </button>

                <HoverSelect
                  className="notes-toolbar-select is-font"
                  style={{ width: 146 }}
                  value={activeFontFamily}
                  preserveFocus
                  onChange={(e) => applyFontFamily(e.target.value)}
                  disabled={isSelectedLocked}
                  title={tr('Chọn font chữ (bôi đen để đổi từng đoạn như Word)', 'Choose font (select text to format like Word)')}
                  aria-label={tr('Chọn font chữ', 'Choose a font')}
                >
                  {FONT_FAMILIES.map((f) => (
                    <option
                      key={f.value}
                      value={f.value}
                      className="notes-font-preview"
                      style={{ fontFamily: f.css }}
                    >
                      {f.value === 'Inter' ? tr(f.label, 'Inter (Default)') : f.label}
                    </option>
                  ))}
                </HoverSelect>

                <HoverSelect
                  className="notes-toolbar-select is-size"
                  style={{ width: 68 }}
                  value={activeFontSize}
                  preserveFocus
                  onChange={(e) => applyFontSizeToSelection(Number(e.target.value))}
                  disabled={isSelectedLocked}
                  title={tr('Cỡ chữ (bôi đen để đổi từng đoạn như Word)', 'Font size (select text to format like Word)')}
                  aria-label={tr('Cỡ chữ', 'Font size')}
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
                  title={tr('In đậm (Ctrl+B)', 'Bold (Ctrl+B)')}
                >
                  <Bold size={14} />
                </button>
                <button
                  type="button"
                  className={`notes-tool-btn ${activeFormats.italic ? 'is-active' : ''}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyFormatCommand('italic')}
                  disabled={isSelectedLocked}
                  title={tr('In nghiêng (Ctrl+I)', 'Italic (Ctrl+I)')}
                >
                  <Italic size={14} />
                </button>
                <button
                  type="button"
                  className={`notes-tool-btn ${activeFormats.underline ? 'is-active' : ''}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyFormatCommand('underline')}
                  disabled={isSelectedLocked}
                  title={tr('Gạch chân (Ctrl+U)', 'Underline (Ctrl+U)')}
                >
                  <Underline size={14} />
                </button>
                <button
                  type="button"
                  className={`notes-tool-btn ${activeFormats.strikeThrough ? 'is-active' : ''}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyFormatCommand('strikeThrough')}
                  disabled={isSelectedLocked}
                  title={tr('Gạch ngang', 'Strikethrough')}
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
                  title={tr('Danh sách chấm tròn', 'Bulleted list')}
                >
                  <List size={14} />
                </button>
                <button
                  type="button"
                  className={`notes-tool-btn ${activeFormats.orderedList ? 'is-active' : ''}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyFormatCommand('insertOrderedList')}
                  disabled={isSelectedLocked}
                  title={tr('Danh sách đánh số (1, 2, 3)', 'Numbered list (1, 2, 3)')}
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
                  title={tr('Căn trái', 'Align left')}
                >
                  <AlignLeft size={14} />
                </button>
                <button
                  type="button"
                  className="notes-tool-btn"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyFormatCommand('justifyCenter')}
                  disabled={isSelectedLocked}
                  title={tr('Căn giữa', 'Align center')}
                >
                  <AlignCenter size={14} />
                </button>
                <button
                  type="button"
                  className="notes-tool-btn"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyFormatCommand('justifyRight')}
                  disabled={isSelectedLocked}
                  title={tr('Căn phải', 'Align right')}
                >
                  <AlignRight size={14} />
                </button>
              </div>

              <div className="notes-tool-cluster">
                <div className="notes-color-palette" title={tr('Màu chữ vùng chọn', 'Selected text color')}>
                  {TEXT_COLORS.map((c) => (
                    <button
                      key={c.value}
                      type="button"
                      className="notes-swatch-btn"
                      style={{ backgroundColor: c.value }}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => applyFormatCommand('foreColor', c.value)}
                      disabled={isSelectedLocked}
                      title={tr(c.label, c.englishLabel)}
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
                  title={tr('Xóa định dạng vùng chọn', 'Clear selected text formatting')}
                >
                  <RemoveFormatting size={14} />
                </button>
                <button
                  type="button"
                  className="notes-tool-btn"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyFormatCommand('undo')}
                  disabled={isSelectedLocked}
                  title={tr('Hoàn tác', 'Undo')}
                >
                  <Undo2 size={14} />
                </button>
                <button
                  type="button"
                  className="notes-tool-btn"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyFormatCommand('redo')}
                  disabled={isSelectedLocked}
                  title={tr('Làm lại', 'Redo')}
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
                    <span>{tr('Tổng hợp AI', 'AI summary')}</span>
                  </div>
                  <div className="notes-summary-drawer-actions">
                    <button
                      type="button"
                      className="notes-summary-action-btn is-primary"
                      onClick={handleInsertSummaryIntoNote}
                    >
                      {tr('Chèn vào ghi chú', 'Insert into note')}
                    </button>
                    <button
                      type="button"
                      className="notes-summary-action-btn"
                      onClick={async () => {
                        const text = [
                          noteSummaryResult.summary,
                          ...noteSummaryResult.keyPoints.map((k) => `- ${k}`),
                        ].join('\n');
                        try {
                          await navigator.clipboard.writeText(text);
                          onShowToast?.(activeText('Đã sao chép bản tóm tắt AI.', 'AI summary copied.'));
                        } catch {
                          onShowToast?.(activeText('Không thể sao chép bản tóm tắt AI.', 'Could not copy the AI summary.'));
                        }
                      }}
                    >
                      <Copy size={13} /> {tr('Sao chép', 'Copy')}
                    </button>
                    <button
                      type="button"
                      className="notes-item-icon-btn"
                      onClick={() => setShowSummaryDrawer(false)}
                      aria-label={tr('Đóng bản tóm tắt AI', 'Close AI summary')}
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
                  {tr('Ghi chú đang được khóa riêng tư', 'This note is locked for privacy')}
                </strong>
                <p style={{ maxWidth: 360, fontSize: '0.86rem' }}>
                  {tr('Nhập mật khẩu tài khoản để xem và chỉnh sửa nội dung ghi chú này.', 'Enter your account password to view and edit this note.')}
                </p>
                <button
                  type="button"
                  className="notes-unlock-btn"
                  onClick={() => setUnlockTargetId(selectedNote.id)}
                >
                  <EyeLockIcon locked size={15} color="#ffffff" />
                  <span>{tr('Mở khóa ghi chú', 'Unlock note')}</span>
                </button>
              </div>
            ) : (
              <div key={selectedNote.id} className="notes-editor-body-wrap">
                <div className="notes-editor-header">
                  <input
                    type="text"
                    className="notes-title-input"
                    placeholder={tr('Tiêu đề ghi chú...', 'Note title…')}
                    aria-label={tr('Tiêu đề ghi chú', 'Note title')}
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
                      {isEnglish
                        ? `${englishNoteCount.format(plainStats.words)} ${plainStats.words === 1 ? 'word' : 'words'} · ${englishNoteCount.format(plainStats.chars)} ${plainStats.chars === 1 ? 'character' : 'characters'} · Updated ${formatNoteDate(selectedNote.updatedAt)}`
                        : `${plainStats.words} từ · ${plainStats.chars} ký tự · Cập nhật ${formatNoteDate(selectedNote.updatedAt)}`}
                    </span>
                    <div className="notes-tag-dots" title={tr('Màu nhãn ghi chú', 'Note label color')}>
                      {NOTE_TAG_COLORS.map((tag) => (
                        <button
                          key={tag.value ?? 'none'}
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
                          title={tr(tag.label, tag.englishLabel)}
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
                    role="textbox"
                    aria-multiline="true"
                    aria-label={tr('Nội dung ghi chú', 'Note content')}
                    suppressContentEditableWarning
                    data-placeholder={tr('Viết ghi chú của bạn tại đây... (Hỗ trợ Ctrl+B, Ctrl+I, Ctrl+U, danh sách đánh số)', 'Write your note here… (Supports Ctrl+B, Ctrl+I, Ctrl+U, and numbered lists)')}
                    style={{
                      fontFamily: getFontCssStack(draftFontFamily),
                      fontSize: `${draftFontSize}px`,
                    }}
                    onInput={(e) => {
                      const rawHtml = (e.currentTarget as HTMLDivElement).innerHTML.replace(/\u200B/g, '');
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
              onShowToast?.(activeText('Đã liên kết mật khẩu SmartTask và khóa ghi chú!', 'SmartTask password linked and note locked!'));
            } catch (err) {
              onShowToast?.(formatApiErrorMessage(err, activeText('Không thể khóa ghi chú.', 'Could not lock the note.')));
            }
          }
        }}
      />

      <ConfirmModal
        isOpen={deleteTarget !== null}
        title={tr('Xóa ghi chú', 'Delete note')}
        message={tr(
          `Bạn có chắc muốn xóa ghi chú "${deleteTarget?.title || 'Chưa có tiêu đề'}"?`,
          `Are you sure you want to delete the note "${deleteTarget?.title || 'Untitled'}"?`
        )}
        confirmText={tr('Xóa ghi chú', 'Delete note')}
        cancelText={tr('Hủy bỏ', 'Cancel')}
        isDanger
        isLoading={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => !isDeleting && setDeleteTarget(null)}
      />
    </div>
  );
}
