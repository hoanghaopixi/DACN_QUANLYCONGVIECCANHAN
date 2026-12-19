import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useLanguage } from '../i18n/LanguageContext';
import {
  Sparkles, Mic, MicOff, ArrowUp, Calendar as CalendarIcon,
  Flag, AlertTriangle, BookOpen, ExternalLink, Loader2, CheckCircle2, Clock,
  Edit3, PlusCircle, ShieldAlert, ShieldCheck, HelpCircle, Check, Bot,
  PanelRightClose, PanelRightOpen, Upload, FileText, X, Plus, StickyNote
} from 'lucide-react';
import { TimeBlock } from '../types';
import { aiService, AiNoteSummaryResponse, AiParseTaskResponse, ScheduleImportPreview, TeamAiProposedIssue } from '../services/aiService';
import { checkWorkHoursConstraint } from '../utils/workHoursConstraint';
import { clampStartTime, ensureValidEndTime, isValidTimeRange } from '../utils/timeRange';
import { WorkspaceItem, workspaceService } from '../services/workspaceService';
import { TeamWorkspaceSummary, teamWorkspaceService } from '../services/teamWorkspaceService';
import { aiPrivacyService } from '../services/aiPrivacyService';
import { preferenceService } from '../services/preferenceService';
import AiPrivacyModal from './AiPrivacyModal';
import { KhungGioModal } from './KhungGioModal';
import { useModalAnimation } from '../hooks/useModalAnimation';
import DateInput from './DateInput';
import Time24Input from './Time24Input';
import HoverSelect from './HoverSelect';
import { formatApiErrorMessage } from '../utils/apiErrorHandler';
import './AIAssistantPanel.css';

const EMPTY_TEAM_WORKSPACES: TeamWorkspaceSummary[] = [];

type Translate = (vi: string, en: string) => string;
type UiMessage = { render: (tr: Translate, isEnglish: boolean) => string };

const englishProposalDate = new Intl.DateTimeFormat('en-US', {
  weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
});

function formatEnglishDate(iso: string): string {
  const date = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? '' : englishProposalDate.format(date);
}

interface AIAssistantPanelProps {
  onScheduleTask: (newTask: Partial<TimeBlock>) => Promise<any> | void;
  onEditTaskDetails: (taskInfo: any) => void;
  currentDate?: Date;
  scope?: 'PERSONAL' | 'TEAM';
  teamWorkspace?: TeamWorkspaceSummary | null;
  teamWorkspaces?: TeamWorkspaceSummary[];
  onTeamWorkspaceUpdated?: (ws: TeamWorkspaceSummary) => void;
  activeWorkspace?: WorkspaceItem | null;
  onShowToast?: (msg: string) => void;
  onImportApplied?: () => Promise<void> | void;
  width?: number;
  onResetWidth?: () => void;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

export default function AIAssistantPanel({
  onScheduleTask,
  onEditTaskDetails,
  currentDate: _currentDate,
  scope = 'PERSONAL',
  teamWorkspace = null,
  teamWorkspaces = EMPTY_TEAM_WORKSPACES,
  onTeamWorkspaceUpdated,
  activeWorkspace,
  onShowToast,
  onImportApplied,
  width = 268,
  onResetWidth: _onResetWidth,
  isCollapsed = false,
  onToggleCollapse,
}: AIAssistantPanelProps) {
  const { isEnglish } = useLanguage();
  const tr = (vi: string, en: string) => isEnglish ? en : vi;
  const isEnglishRef = useRef(isEnglish);
  isEnglishRef.current = isEnglish;
  const trCurrent = (vi: string, en: string) => isEnglishRef.current ? en : vi;
  const isTeamMode = scope === 'TEAM';
  const [inputText, setInputText] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [speechLocale, setSpeechLocale] = useState('vi-VN');
  const [speechError, setSpeechError] = useState<UiMessage | null>(null);
  const [isFocused, setIsFocused] = useState(false);

  // AI Privacy & Workspace Permission State
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [workspaces, setWorkspaces] = useState<WorkspaceItem[]>([]);
  const [allowedWorkspaceIds, setAllowedWorkspaceIds] = useState<number[]>(() =>
    aiPrivacyService.getAllowedWorkspaceIds()
  );
  const [isUnlockingAi, setIsUnlockingAi] = useState(false);

  useEffect(() => {
    const loadWs = () => {
      workspaceService.getWorkspaces().then((list) => {
        if (list && list.length > 0) {
          setWorkspaces(list);
          const synced = aiPrivacyService.syncFromWorkspaces(list);
          setAllowedWorkspaceIds(synced);
        }
      }).catch(() => { });
    };
    loadWs();
    window.addEventListener('smarttask:workspaces-changed', loadWs);

    const unsubscribe = aiPrivacyService.subscribe((ids) => {
      setAllowedWorkspaceIds(ids);
      setWorkspaces((prev) =>
        prev.map((w) => ({
          ...w,
          aiAllowed: ids.includes(Number(w.id)),
        }))
      );
    });
    return () => {
      unsubscribe();
      window.removeEventListener('smarttask:workspaces-changed', loadWs);
    };
  }, [activeWorkspace?.id]);

  const [teamAiAllowedLocal, setTeamAiAllowedLocal] = useState<boolean>(
    teamWorkspace ? teamWorkspace.aiAllowed !== false : true
  );
  useEffect(() => {
    setTeamAiAllowedLocal(teamWorkspace ? teamWorkspace.aiAllowed !== false : true);
  }, [teamWorkspace?.id, teamWorkspace?.aiAllowed]);

  const canManageTeamAi = Boolean(
    isTeamMode && teamWorkspace && (teamWorkspace.myRole === 'OWNER' || teamWorkspace.myRole === 'ADMIN')
  );
  const isCurrentWsAllowed = isTeamMode
    ? (teamWorkspace ? teamAiAllowedLocal : true)
    : activeWorkspace
      ? allowedWorkspaceIds.includes(Number(activeWorkspace.id))
      : true;
  const { shouldRender: showLockBanner, isClosing: isClosingLockBanner } = useModalAnimation(
    !isCurrentWsAllowed && Boolean(isTeamMode ? teamWorkspace : activeWorkspace),
    200
  );

  const handleToggleTeamAiPermission = async () => {
    if (!teamWorkspace || isUnlockingAi) return;
    if (!canManageTeamAi) {
      onShowToast?.(trCurrent('Chỉ Trưởng nhóm hoặc Phó nhóm mới có thể thay đổi quyền AI của nhóm.', "Only the team owner or an admin can change team AI permissions."));
      return;
    }
    const next = !teamAiAllowedLocal;
    setIsUnlockingAi(true);
    setTeamAiAllowedLocal(next);
    try {
      const updated = await teamWorkspaceService.updateAiPermission(teamWorkspace.id, next);
      setTeamAiAllowedLocal(updated.aiAllowed !== false);
      onTeamWorkspaceUpdated?.(updated);
      onShowToast?.(
        next
          ? trCurrent(`Đã mở quyền Trợ lý AI cho nhóm "${teamWorkspace.name}".`, `AI access enabled for team "${teamWorkspace.name}".`)
          : trCurrent(`Đã khóa quyền Trợ lý AI đối với nhóm "${teamWorkspace.name}".`, `AI access disabled for team "${teamWorkspace.name}".`)
      );
    } catch {
      setTeamAiAllowedLocal(!next);
      onShowToast?.(trCurrent('Không thể cập nhật quyền AI của nhóm lúc này.', "Could not update team AI permissions right now."));
    } finally {
      setIsUnlockingAi(false);
    }
  };

  // AI response state
  const [parsedTask, setParsedTask] = useState<(AiParseTaskResponse & { lockedWorkspaceName?: string }) | null>(null);
  const [pendingTeamIssues, setPendingTeamIssues] = useState<TeamAiProposedIssue[]>([]);
  const [noteSummary, setNoteSummary] = useState<AiNoteSummaryResponse | null>(null);
  const [noteSummaryOpen, setNoteSummaryOpen] = useState(false);
  const { shouldRender: showNoteSummary, isClosing: isClosingNoteSummary } = useModalAnimation(
    noteSummaryOpen && Boolean(noteSummary),
    200
  );
  const [isLoading, setIsLoading] = useState(false);
  const [thinkingStep, setThinkingStep] = useState(0); // 0, 1, 2
  const [apiError, setApiError] = useState<UiMessage | null>(null);
  const [isConfirmed, setIsConfirmed] = useState(false);
  const [createdTask, setCreatedTask] = useState<{ id: number; title: string } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [offHoursPendingConfirm, setOffHoursPendingConfirm] = useState<{
    useAlternative: boolean;
    reasonForLanguage: (isEnglish: boolean) => string;
  } | null>(null);
  const [autoSchedule, setAutoSchedule] = useState<boolean>(() => {
    try {
      return localStorage.getItem('smarttask_auto_schedule') === 'true';
    } catch (e) {
      return false;
    }
  });
  // Independent auto-add toggle for Team AI (never touches personal preferences)
  const [teamAutoAdd, setTeamAutoAdd] = useState<boolean>(() => {
    try {
      return localStorage.getItem('smarttask_team_auto_add') === 'true';
    } catch {
      return false;
    }
  });
  const effectiveAutoAdd = isTeamMode ? teamAutoAdd : autoSchedule;
  const handleToggleTeamAutoAdd = (val: boolean) => {
    setTeamAutoAdd(val);
    try {
      localStorage.setItem('smarttask_team_auto_add', String(val));
    } catch {}
  };

  useEffect(() => {
    const syncAutoSchedule = (e: Event) => {
      const detail = (e as CustomEvent<{ alwaysAskBeforeChange?: boolean }>).detail;
      if (detail && typeof detail.alwaysAskBeforeChange === 'boolean') {
        const nextAuto = !detail.alwaysAskBeforeChange;
        setAutoSchedule(nextAuto);
        try {
          localStorage.setItem('smarttask_auto_schedule', String(nextAuto));
        } catch {}
      }
    };
    window.addEventListener('smarttask:ai-prefs-changed', syncAutoSchedule);
    return () => window.removeEventListener('smarttask:ai-prefs-changed', syncAutoSchedule);
  }, []);
  const [justCompletedToast, setJustCompletedToast] = useState<UiMessage | null>(null);
  const [scheduleFiles, setScheduleFiles] = useState<File[]>([]);
  const [scheduleImagePreviews, setScheduleImagePreviews] = useState<Array<{ file: File; url: string }>>([]);
  const [activeImagePreview, setActiveImagePreview] = useState<string | null>(null);
  const [cachedImagePreview, setCachedImagePreview] = useState<string | null>(null);
  const { shouldRender: shouldRenderImagePreview, isClosing: isClosingImagePreview } = useModalAnimation(
    Boolean(activeImagePreview),
    200
  );
  useEffect(() => {
    if (activeImagePreview) setCachedImagePreview(activeImagePreview);
  }, [activeImagePreview]);
  const [schedulePreview, setSchedulePreview] = useState<ScheduleImportPreview | null>(null);
  const [scheduleActions, setScheduleActions] = useState<Record<string, 'IMPORT' | 'SKIP' | 'REPLACE' | 'MOVE_EXISTING'>>({});
  const [scheduleImportLoading, setScheduleImportLoading] = useState(false);
  const [scheduleApplyLoading, setScheduleApplyLoading] = useState(false);
  const [scheduleImportError, setScheduleImportError] = useState<UiMessage | null>(null);
  const scheduleFileInputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const expandedShellRef = useRef<HTMLDivElement>(null);
  const clampedPropWidth = Math.round(Math.min(300, Math.max(190, width || 268)));
  const lastExpandedWidthRef = useRef<number>(width > 56 ? clampedPropWidth : 268);
  if (!isCollapsed && width > 56) {
    lastExpandedWidthRef.current = clampedPropWidth;
  }
  const targetExpandedWidth = !isCollapsed && width > 56 ? clampedPropWidth : lastExpandedWidthRef.current;

  const [measuredWidth, setMeasuredWidth] = useState<number>(targetExpandedWidth);
  const [panelAnimPhase, setPanelAnimPhase] = useState<'idle' | 'opening' | 'closing'>('idle');
  const prevCollapsedRef = useRef<boolean>(isCollapsed);
  const animTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (prevCollapsedRef.current === isCollapsed) return;
    prevCollapsedRef.current = isCollapsed;

    if (animTimerRef.current !== null) {
      window.clearTimeout(animTimerRef.current);
      animTimerRef.current = null;
    }

    const nextPhase = isCollapsed ? 'closing' : 'opening';
    setPanelAnimPhase(nextPhase);
    animTimerRef.current = window.setTimeout(() => {
      setPanelAnimPhase('idle');
      animTimerRef.current = null;
    }, isCollapsed ? 420 : 490);

    return () => {
      if (animTimerRef.current !== null) {
        window.clearTimeout(animTimerRef.current);
        animTimerRef.current = null;
      }
    };
  }, [isCollapsed]);

  const isJustToggled = prevCollapsedRef.current !== isCollapsed;
  const effectiveAnimPhase: 'idle' | 'opening' | 'closing' = isJustToggled
    ? (isCollapsed ? 'closing' : 'opening')
    : panelAnimPhase;
  const isPanelTransitioning = effectiveAnimPhase !== 'idle';

  useEffect(() => {
    if (isCollapsed || isPanelTransitioning) {
      setMeasuredWidth(targetExpandedWidth);
      return;
    }
    const el = expandedShellRef.current;
    if (!el) {
      setMeasuredWidth(targetExpandedWidth);
      return;
    }
    const updateWidth = () => {
      const rectWidth = Math.round(el.getBoundingClientRect().width);
      if (rectWidth > 0) setMeasuredWidth(rectWidth);
    };
    updateWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const nextWidth = Math.round(entry.contentRect.width);
      if (nextWidth > 0) setMeasuredWidth(nextWidth);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [isCollapsed, isPanelTransitioning, targetExpandedWidth]);

  const isScheduleImage = (file: File) =>
    /^image\/(png|jpeg|webp)$/i.test(file.type) || /\.(png|jpe?g|webp)$/i.test(file.name);

  const isMultimodalAttachment = (file: File) =>
    isScheduleImage(file) || file.type === 'application/pdf' || /\.pdf$/i.test(file.name);

  const addScheduleFiles = (incoming: File[]) => {
    if (!incoming.length) return;
    const combined = [...scheduleFiles, ...incoming];
    if (combined.length > 5) {
      setScheduleImportError({ render: (tr) => tr('Mỗi lần có thể đính kèm tối đa 5 tệp.', "You can attach up to 5 files at a time.") });
      return;
    }
    if (combined.some((file) => file.size > 10 * 1024 * 1024)) {
      setScheduleImportError({ render: (tr) => tr('Mỗi tệp không được vượt quá 10 MB.', "Each file must be 10 MB or smaller.") });
      return;
    }
    if (combined.reduce((sum, file) => sum + file.size, 0) > 20 * 1024 * 1024) {
      setScheduleImportError({ render: (tr) => tr('Tổng dung lượng tệp không được vượt quá 20 MB.', "Attachments must be 20 MB or smaller in total.") });
      return;
    }
    const multimodalCount = combined.filter(isMultimodalAttachment).length;
    if (multimodalCount !== combined.length && combined.length > 1) {
      setScheduleImportError({ render: (tr) => tr('Có thể ghép nhiều ảnh/PDF, hoặc đính kèm một tệp DOCX/XLSX/TXT riêng.', "Attach multiple images or PDFs, or a single DOCX, XLSX, or TXT file on its own.") });
      return;
    }
    setScheduleFiles(combined);
    setSchedulePreview(null);
    setScheduleActions({});
    setScheduleImportError(null);
  };

  const [isPeriodModalOpen, setIsPeriodModalOpen] = useState(false);

  const getEntryDatePart = (isoStr: string) => {
    try {
      const d = new Date(isoStr);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    } catch {
      return '';
    }
  };

  const getEntryTimePart = (isoStr: string) => {
    try {
      const d = new Date(isoStr);
      const h = String(d.getHours()).padStart(2, '0');
      const m = String(d.getMinutes()).padStart(2, '0');
      return `${h}:${m}`;
    } catch {
      return '08:00';
    }
  };

  const updateEntryField = (entryKey: string, field: 'title' | 'date' | 'startTime' | 'endTime' | 'note', val: string) => {
    setSchedulePreview((prev) => {
      if (!prev) return null;
      const newEntries = prev.entries.map((entry) => {
        if (entry.key !== entryKey) return entry;
        if (field === 'title') return { ...entry, title: val };
        if (field === 'note') return { ...entry, note: val };
        if (field === 'date') {
          const curStart = new Date(entry.startTime);
          const curEnd = new Date(entry.endTime);
          const startHours = String(curStart.getHours()).padStart(2, '0');
          const startMins = String(curStart.getMinutes()).padStart(2, '0');
          const endHours = String(curEnd.getHours()).padStart(2, '0');
          const endMins = String(curEnd.getMinutes()).padStart(2, '0');
          return {
            ...entry,
            startTime: `${val}T${startHours}:${startMins}:00+07:00`,
            endTime: `${val}T${endHours}:${endMins}:00+07:00`,
          };
        }
        if (field === 'startTime') {
          const curStart = new Date(entry.startTime);
          const curEnd = new Date(entry.endTime);
          const y = curStart.getFullYear();
          const m = String(curStart.getMonth() + 1).padStart(2, '0');
          const d = String(curStart.getDate()).padStart(2, '0');
          const safeStart = clampStartTime(val);
          const curEndHHMM = `${String(curEnd.getHours()).padStart(2, '0')}:${String(curEnd.getMinutes()).padStart(2, '0')}`;
          const safeEnd = ensureValidEndTime(safeStart, curEndHHMM, 60);
          return {
            ...entry,
            startTime: `${y}-${m}-${d}T${safeStart}:00+07:00`,
            endTime: `${y}-${m}-${d}T${safeEnd}:00+07:00`,
          };
        }
        if (field === 'endTime') {
          const curStart = new Date(entry.startTime);
          const curEnd = new Date(entry.endTime);
          const curStartHHMM = `${String(curStart.getHours()).padStart(2, '0')}:${String(curStart.getMinutes()).padStart(2, '0')}`;
          if (!isValidTimeRange(curStartHHMM, val)) {
            onShowToast?.(trCurrent('⚠️ Giờ kết thúc phải lớn hơn giờ bắt đầu.', "⚠️ End time must be after start time."));
            return entry;
          }
          const y = curEnd.getFullYear();
          const m = String(curEnd.getMonth() + 1).padStart(2, '0');
          const d = String(curEnd.getDate()).padStart(2, '0');
          return { ...entry, endTime: `${y}-${m}-${d}T${val}:00+07:00` };
        }
        return entry;
      });
      return { ...prev, entries: newEntries };
    });
  };

  const removeEntry = (entryKey: string) => {
    setSchedulePreview((prev) => {
      if (!prev) return null;
      const filtered = prev.entries.filter((e) => e.key !== entryKey);
      return { ...prev, entries: filtered };
    });
    setScheduleActions((prev) => {
      const clone = { ...prev };
      delete clone[entryKey];
      return clone;
    });
  };

  const addManualEntry = () => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const newKey = `manual-${Date.now()}`;
    const newEntry = {
      key: newKey,
      title: tr('Môn học mới', "New class"),
      startTime: `${y}-${m}-${d}T07:30:00+07:00`,
      endTime: `${y}-${m}-${d}T11:40:00+07:00`,
      note: '',
      confidence: 1.0,
      conflicts: [],
    };
    setSchedulePreview((prev) => {
      if (!prev) {
        return {
          entries: [newEntry],
          sourceName: trCurrent('Thủ công', 'Manual'),
          message: 'Đã thêm mục lịch mới',
          modelUsed: 'manual',
        };
      }
      return {
        ...prev,
        entries: [...prev.entries, newEntry],
      };
    });
    setScheduleActions((prev) => ({ ...prev, [newKey]: 'IMPORT' }));
  };

  useEffect(() => {
    const previews = scheduleFiles.filter(isScheduleImage).map((file) => ({ file, url: URL.createObjectURL(file) }));
    setScheduleImagePreviews(previews);
    return () => previews.forEach((preview) => URL.revokeObjectURL(preview.url));
  }, [scheduleFiles]);

  useEffect(() => {
    if (!activeImagePreview) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setActiveImagePreview(null);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [activeImagePreview]);

  const analyzeScheduleFile = async () => {
    if (!scheduleFiles.length || scheduleImportLoading) return;
    if (isTeamMode) {
      if (!teamWorkspace) {
        setScheduleImportError({ render: (tr) => tr('Hãy tạo hoặc tham gia một không gian nhóm trước khi phân tích tệp.', "Create or join a team workspace before analyzing a file.") });
        return;
      }
      setScheduleImportLoading(true);
      setScheduleImportError(null);
      setSchedulePreview(null);
      setScheduleActions({});
      try {
        const promptToSend = inputText.trim();
        const rawPreview = await aiService.previewScheduleImport(scheduleFiles, promptToSend);
        // Strip personal-calendar conflicts so Team AI stays 100% isolated from personal schedule
        const preview: ScheduleImportPreview = {
          ...rawPreview,
          entries: rawPreview.entries.map((entry) => ({ ...entry, conflicts: [] })),
        };
        setSchedulePreview(preview);
        const initialActions: Record<string, 'IMPORT' | 'SKIP' | 'REPLACE' | 'MOVE_EXISTING'> = Object.fromEntries(
          preview.entries.map((entry) => [entry.key, 'IMPORT'])
        );
        setScheduleActions(initialActions);

        if (teamAutoAdd && preview.entries.length > 0) {
          try {
            setScheduleApplyLoading(true);
            for (const entry of preview.entries) {
              await onScheduleTask({
                title: entry.title,
                note: entry.note,
                description: entry.note,
                startTime: entry.startTime,
                endTime: entry.endTime,
                status: 'TODO',
              });
            }
            setSchedulePreview(null);
            setScheduleFiles([]);
            setInputText('');
            setActiveImagePreview(null);
            if (scheduleFileInputRef.current) scheduleFileInputRef.current.value = '';
            onShowToast?.(trCurrent(`Đã tự động thêm ${preview.entries.length} công việc vào nhóm "${teamWorkspace.name}".`, `Automatically added ${preview.entries.length} ${preview.entries.length === 1 ? 'task' : 'tasks'} to team "${teamWorkspace.name}".`));
            return;
          } catch (autoErr: any) {
            console.error('Lỗi khi tự động thêm việc nhóm từ tệp:', autoErr);
            setScheduleImportError({ render: (tr) => formatApiErrorMessage(autoErr, tr('Không thể tự động thêm công việc vào nhóm.', "Could not automatically add tasks to the team.")) });
          } finally {
            setScheduleApplyLoading(false);
          }
        }
      } catch (error: any) {
        setScheduleImportError({ render: (_tr, english) => english
          ? formatApiErrorMessage(error, 'Could not analyze the file. Try a clearer image or a different file.')
          : error?.response?.data?.message || 'Không thể phân tích tệp. Hãy thử ảnh rõ hơn hoặc tệp khác.' });
      } finally {
        setScheduleImportLoading(false);
      }
      return;
    }

    if (!isCurrentWsAllowed) return;
    const targetWorkspaceId = activeWorkspace?.id ?? workspaces[0]?.id;
    if (!targetWorkspaceId) {
      setScheduleImportError({ render: (tr) => tr('Tài khoản chưa có không gian làm việc để lưu lịch.', "Your account has no workspace to save the schedule to.") });
      return;
    }
    if (!aiPrivacyService.isWorkspaceAllowed(targetWorkspaceId, workspaces)) {
      setScheduleImportError({ render: (tr) => tr('Không gian làm việc đích đang khóa quyền với AI.', "AI access is disabled for the destination workspace.") });
      return;
    }
    setScheduleImportLoading(true);
    setScheduleImportError(null);
    setSchedulePreview(null);
    setScheduleActions({});
    try {
      const promptToSend = inputText.trim();
      const preview = await aiService.previewScheduleImport(scheduleFiles, promptToSend);
      setSchedulePreview(preview);
      const initialActions: Record<string, 'IMPORT' | 'SKIP' | 'REPLACE' | 'MOVE_EXISTING'> = Object.fromEntries(
        preview.entries.map((entry) => [
          entry.key, entry.conflicts.length > 0 ? 'SKIP' : 'IMPORT',
        ])
      );
      setScheduleActions(initialActions);

      // Nếu toggle "Tự động thêm vào lịch mà không cần xác nhận" đang bật và không có xung đột
      if (autoSchedule && preview.entries.length > 0) {
        const hasConflicts = preview.entries.some((e) => e.conflicts.length > 0);
        if (!hasConflicts) {
          try {
            setScheduleApplyLoading(true);
            const result = await aiService.applyScheduleImport(
              targetWorkspaceId,
              preview.entries.map((entry) => ({
                key: entry.key,
                action: 'IMPORT',
                title: entry.title,
                startTime: entry.startTime,
                endTime: entry.endTime,
                note: entry.note,
              }))
            );
            setSchedulePreview(null);
            setScheduleFiles([]);
            setInputText('');
            setActiveImagePreview(null);
            if (scheduleFileInputRef.current) scheduleFileInputRef.current.value = '';
            await onImportApplied?.();
            onShowToast?.(trCurrent(`Đã tự động thêm thành công ${result.imported} lịch vào lịch trình.`, `Automatically added ${result.imported} ${result.imported === 1 ? 'entry' : 'entries'} to your calendar.`));
            return;
          } catch (autoErr: any) {
            console.error('Lỗi khi tự động áp dụng lịch:', autoErr);
            setScheduleImportError(
              { render: (tr) => formatApiErrorMessage(autoErr, tr('Không thể tự động áp dụng lịch trình. Vui lòng xem lại và xác nhận thủ công.', "Could not apply the schedule automatically. Review it and confirm manually.")) }
            );
          } finally {
            setScheduleApplyLoading(false);
          }
        }
      }
    } catch (error: any) {
      setScheduleImportError({ render: (_tr, english) => english
        ? formatApiErrorMessage(error, 'Could not analyze the file. Try a clearer image or a different file.')
        : error?.response?.data?.message || 'Không thể phân tích tệp. Hãy thử ảnh rõ hơn hoặc tệp khác.' });
    } finally {
      setScheduleImportLoading(false);
    }
  };

  const applySchedulePreview = async () => {
    if (!schedulePreview || scheduleApplyLoading) return;
    if (isTeamMode) {
      if (!teamWorkspace) {
        setScheduleImportError({ render: (tr) => tr('Hãy chọn không gian nhóm để lưu công việc.', "Select a team workspace to save the tasks.") });
        return;
      }
      const toImport = schedulePreview.entries.filter(
        (entry) => (scheduleActions[entry.key] || 'IMPORT') !== 'SKIP'
      );
      if (toImport.length === 0) {
        setSchedulePreview(null);
        return;
      }
      setScheduleApplyLoading(true);
      setScheduleImportError(null);
      try {
        for (const entry of toImport) {
          await onScheduleTask({
            title: entry.title,
            note: entry.note,
            description: entry.note,
            startTime: entry.startTime,
            endTime: entry.endTime,
            status: 'TODO',
          });
        }
        setSchedulePreview(null);
        setScheduleFiles([]);
        setInputText('');
        setActiveImagePreview(null);
        if (scheduleFileInputRef.current) scheduleFileInputRef.current.value = '';
        onShowToast?.(trCurrent(`Đã thêm ${toImport.length} công việc vào nhóm "${teamWorkspace.name}".`, `Added ${toImport.length} ${toImport.length === 1 ? 'task' : 'tasks'} to team "${teamWorkspace.name}".`));
      } catch (error: any) {
        setScheduleImportError({ render: (tr) => formatApiErrorMessage(error, tr('Không thể thêm công việc vào nhóm.', "Could not add tasks to the team.")) });
      } finally {
        setScheduleApplyLoading(false);
      }
      return;
    }

    const workspaceId = activeWorkspace?.id ?? workspaces[0]?.id;
    if (!workspaceId) {
      setScheduleImportError({ render: (tr) => tr('Tài khoản chưa có không gian làm việc để lưu lịch.', "Your account has no workspace to save the schedule to.") });
      return;
    }
    if (!aiPrivacyService.isWorkspaceAllowed(workspaceId, workspaces)) {
      setScheduleImportError({ render: (tr) => tr('Không gian làm việc đích đang khóa quyền với AI.', "AI access is disabled for the destination workspace.") });
      return;
    }
    const invalidImportEntry = schedulePreview.entries.find((entry) => {
      const action = scheduleActions[entry.key] || (entry.conflicts.length ? 'SKIP' : 'IMPORT');
      if (action === 'SKIP') return false;
      return new Date(entry.endTime).getTime() <= new Date(entry.startTime).getTime();
    });
    if (invalidImportEntry) {
      setScheduleImportError({ render: (tr) => tr(`Lịch "${invalidImportEntry.title}" có giờ kết thúc phải lớn hơn giờ bắt đầu.`, `The end time for "${invalidImportEntry.title}" must be after its start time.`) });
      return;
    }
    setScheduleApplyLoading(true);
    setScheduleImportError(null);
    try {
      const result = await aiService.applyScheduleImport(workspaceId, schedulePreview.entries.map((entry) => ({
        key: entry.key,
        action: scheduleActions[entry.key] || (entry.conflicts.length ? 'SKIP' : 'IMPORT'),
        title: entry.title,
        startTime: entry.startTime,
        endTime: entry.endTime,
        note: entry.note,
      })));
      setSchedulePreview(null);
      setScheduleFiles([]);
      setInputText('');
      setActiveImagePreview(null);
      if (scheduleFileInputRef.current) scheduleFileInputRef.current.value = '';
      await onImportApplied?.();
      onShowToast?.(trCurrent(`Đã nhập ${result.imported} lịch; bỏ qua ${result.skipped}, dời ${result.movedExisting} lịch cũ.`, `Imported ${result.imported}, skipped ${result.skipped}, and moved ${result.movedExisting} existing calendar entries.`));
    } catch (error: any) {
      setScheduleImportError({ render: (_tr, english) => english
        ? formatApiErrorMessage(error, 'Could not save the import. Analyze the files again to refresh conflicts.')
        : error?.response?.data?.message || 'Không thể lưu bản nhập. Hãy phân tích lại để cập nhật xung đột.' });
    } finally {
      setScheduleApplyLoading(false);
    }
  };

  const recognitionRef = useRef<any>(null);
  const latestTranscriptRef = useRef<string>('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const executeAiParseRef = useRef<(promptText: string) => Promise<void>>(async () => { });

  // Dynamic progressive thinking stages
  useEffect(() => {
    let t1: any, t2: any;
    if (isLoading) {
      setThinkingStep(0);
      t1 = setTimeout(() => setThinkingStep(1), 1100);
      t2 = setTimeout(() => setThinkingStep(2), 2400);
    } else {
      setThinkingStep(0);
    }
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [isLoading]);

  // Dynamic auto-grow textarea according to content
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      const scrollHeight = textareaRef.current.scrollHeight;
      textareaRef.current.style.height = `${Math.min(Math.max(scrollHeight, 46), 150)}px`;
    }
  }, [inputText]);

  // Helper: Chuyển đổi từ số nói tiếng Việt sang số (khi nói 1 thì luôn thành số 1)
  const convertSpokenWordsToNumbers = (text: string): string => {
    if (!text) return text;
    let res = text;
    // Chuyển đổi "một" thành "1" (theo yêu cầu: nói 1 thì sẽ luôn là số)
    res = res.replace(/(?:một|mốt)\s*(?:giờ|gio|h)\b/gi, '1h');
    res = res.replace(/(?:một|mốt)\s*(?:tiếng|tieng)\b/gi, '1 tiếng');
    res = res.replace(/(?:một|mốt)\s*(?:lịch|lich)\b/gi, '1 lịch');
    res = res.replace(/(?:một|mốt)\s*(?:ngày|ngay)\b/gi, '1 ngày');
    res = res.replace(/(?:một|mốt)\s*(?:phút|phut|p)\b/gi, '1 phút');
    res = res.replace(/(?:vào lúc|lúc|từ|đến|tới|khoảng|tầm)\s+(?:một|mốt)\b/gi, (match) => {
      return match.replace(/(?:một|mốt)/gi, '1');
    });
    res = res.replace(/\b(?:một|mốt)\b/gi, '1');

    // Chuyển đổi các số phổ biến khác: hai -> 2, ba -> 3...
    res = res.replace(/\bhai\s*(?:giờ|gio|h)\b/gi, '2h');
    res = res.replace(/\bhai\s*(?:tiếng|tieng)\b/gi, '2 tiếng');
    res = res.replace(/\bba\s*(?:giờ|gio|h)\b/gi, '3h');
    res = res.replace(/\bbốn\s*(?:giờ|gio|h)\b/gi, '4h');
    res = res.replace(/\bnăm\s*(?:giờ|gio|h)\b/gi, '5h');
    res = res.replace(/\bsáu\s*(?:giờ|gio|h)\b/gi, '6h');
    res = res.replace(/\bbảy\s*(?:giờ|gio|h)\b/gi, '7h');
    res = res.replace(/\btám\s*(?:giờ|gio|h)\b/gi, '8h');
    res = res.replace(/\bchín\s*(?:giờ|gio|h)\b/gi, '9h');
    res = res.replace(/\bmười\s*(?:giờ|gio|h)\b/gi, '10h');

    // Viết tắt giờ phút & thời lượng thường nói:
    res = res.replace(/\b(?:thứ|thu)\s*hai\b/gi, 'thứ 2');
    res = res.replace(/\b(?:thứ|thu)\s*ba\b/gi, 'thứ 3');
    res = res.replace(/\b(?:thứ|thu)\s*(?:tư|tu|bốn|bon)\b/gi, 'thứ 4');
    res = res.replace(/\b(?:thứ|thu)\s*(?:năm|nam)\b/gi, 'thứ 5');
    res = res.replace(/\b(?:thứ|thu)\s*(?:sáu|sau)\b/gi, 'thứ 6');
    res = res.replace(/\b(?:thứ|thu)\s*(?:bảy|bay)\b/gi, 'thứ 7');
    res = res.replace(/\b(?:chủ|chu)\s*(?:nhật|nhat)\b/gi, 'chủ nhật');
    res = res.replace(/\bmười\s*lăm\s*(?:phút|phut|p)\b/gi, '15 phút');
    res = res.replace(/\bba\s*mươi\s*(?:phút|phut|p)\b/gi, '30 phút');
    res = res.replace(/\bbốn\s*mươi\s*lăm\s*(?:phút|phut|p)\b/gi, '45 phút');
    res = res.replace(/\bnửa\s*(?:tiếng|tieng|giờ|gio)\b/gi, '30 phút');
    res = res.replace(/\bhai\s*giờ\s*ba\s*mươi(?:\s*phút)?\b/gi, '2h30');
    res = res.replace(/\bhai\s*giờ\s*rưỡi\b/gi, '2h30');
    res = res.replace(/\b(\d+)\s*tiếng\s*rưỡi\b/gi, '$1 tiếng rưỡi');

    return res;
  };

  // Initialize Web Speech API if supported
  useEffect(() => {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (SpeechRecognition) {
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = true;

      recognition.onstart = () => {
        setSpeechLocale(recognition.lang);
        setIsListening(true);
        setSpeechError(null);
        latestTranscriptRef.current = '';
      };

      recognition.onresult = (event: any) => {
        let transcript = Array.from(event.results)
          .map((res: any) => res[0].transcript)
          .join('');
        if (recognition.lang === 'vi-VN') transcript = convertSpokenWordsToNumbers(transcript);
        latestTranscriptRef.current = transcript;
        setInputText(transcript);
      };

      recognition.onerror = (event: any) => {
        console.warn('Speech recognition error:', event.error);
        setIsListening(false);
        if (event.error === 'not-allowed') {
          setSpeechError({ render: (tr) => tr('Vui lòng nhấp vào biểu tượng 🔒 hoặc 🎙️ trên thanh địa chỉ trình duyệt để Cho phép (Allow) Microphone.', "Click the 🔒 or 🎙️ icon in your browser's address bar to allow microphone access.") });
        } else if (event.error === 'no-speech') {
          setSpeechError({ render: (tr) => tr('Chưa phát hiện giọng nói. Vui lòng thử lại và nói rõ hơn.', "No speech detected. Try again and speak clearly.") });
        } else {
          setSpeechError({ render: (tr) => tr(`Lỗi mic (${event.error}). Bạn có thể gõ chữ trực tiếp.`, `Microphone error (${event.error}). You can type your request instead.`) });
        }
      };

      recognition.onend = () => {
        setIsListening(false);
        // Tự động phân tích ngay khi kết thúc nói (xóa ref trước để tránh gửi trùng 2 lần)
        const spoken = latestTranscriptRef.current?.trim();
        latestTranscriptRef.current = '';
        if (spoken && spoken.length > 2) {
          executeAiParseRef.current(spoken);
        }
      };

      recognitionRef.current = recognition;
    }
  }, []);

  // Isolate AI panel state completely when switching between Personal and Team (or between Teams)
  useEffect(() => {
    setInputText('');
    setParsedTask(null);
    setPendingTeamIssues([]);
    setNoteSummary(null);
    setNoteSummaryOpen(false);
    setApiError(null);
    setIsConfirmed(false);
    setCreatedTask(null);
    setOffHoursPendingConfirm(null);
    setScheduleFiles([]);
    setSchedulePreview(null);
    setScheduleImportError(null);
  }, [scope, teamWorkspace?.id]);

  // Execute AI Parsing
  const executeAiParse = async (promptText: string) => {
    if (!promptText.trim()) return;

    if (isTeamMode && !teamWorkspace) {
      setApiError({ render: (tr) => tr('Hãy tạo hoặc tham gia một không gian nhóm trước khi dùng Trợ lý AI đội nhóm.', "Create or join a team workspace before using the team AI assistant.") });
      return;
    }

    if (isTeamMode && teamWorkspace && !isCurrentWsAllowed) {
      setIsLoading(false);
      setApiError({ render: (tr) => tr(`Trợ lý AI đang bị khóa đối với không gian nhóm "${teamWorkspace.name}".`, `AI access is disabled for team workspace "${teamWorkspace.name}".`) });
      return;
    }

    // Security Privacy Gate: Block AI processing if active personal workspace is locked
    if (!isTeamMode && !isCurrentWsAllowed && activeWorkspace) {
      setIsLoading(false);
      setApiError(null);
      setIsConfirmed(false);
      setOffHoursPendingConfirm(null);
      setParsedTask({
        title: '',
        categoryType: 'WORK',
        startTime: '',
        endTime: '',
        estimatedDurationMinutes: 0,
        priority: 'MEDIUM',
        isFixedTime: false,
        formattedDateLabel: '',
        isValidTask: false,
        validationType: 'INAPPROPRIATE',
        lockedWorkspaceName: activeWorkspace.name,
      });
      return;
    }

    setIsLoading(true);
    setApiError(null);
    setIsConfirmed(false);
    setOffHoursPendingConfirm(null);
    setNoteSummaryOpen(false);

    if (!isTeamMode && /(tổng hợp|tóm tắt|tổng kết|summarize|summary)[\s\S]{0,30}(ghi chú|notes?)/i.test(promptText)) {
      try {
        const summaryRes = await aiService.summarizeNotes({
          workspaceId: activeWorkspace?.id,
          prompt: promptText.trim(),
        });
        setParsedTask(null);
        setNoteSummary(summaryRes);
        setNoteSummaryOpen(true);
      } catch (err: any) {
        setApiError({ render: (tr) => formatApiErrorMessage(err, tr('Không thể tổng hợp ghi chú lúc này.', "Could not summarize notes right now.")) });
      } finally {
        setIsLoading(false);
      }
      return;
    }

    try {
      // Dedicated Team AI Engine — hoàn toàn độc lập với lịch trình & AI cá nhân
      if (isTeamMode && teamWorkspace?.id) {
        const teamRes = await aiService.teamAssist(teamWorkspace.id, promptText.trim(), true);
        if (teamRes.proposedIssues && teamRes.proposedIssues.length > 0) {
          setPendingTeamIssues(teamRes.proposedIssues);
          const mappedTasks: AiParseTaskResponse[] = teamRes.proposedIssues.map((p) => {
            return {
              title: p.title,
              description: p.description || undefined,
              categoryType: 'WORK',
              startTime: '',
              endTime: '',
              estimatedDurationMinutes: 60,
              priority: p.priority || 'MEDIUM',
              isFixedTime: false,
              formattedDateLabel: '',
              note: p.description ?? undefined,
              isValidTask: true,
              validationType: 'VALID',
              validationMessage: teamRes.aiMessage,
            };
          });

          const primaryResult: AiParseTaskResponse = {
            ...mappedTasks[0],
            tasks: mappedTasks,
            validationMessage: teamRes.aiMessage,
          };
          setParsedTask(primaryResult);

          if (effectiveAutoAdd) {
            setIsSubmitting(true);
            try {
              for (let idx = 0; idx < teamRes.proposedIssues.length; idx++) {
                const p = teamRes.proposedIssues[idx];
                const res: any = await onScheduleTask({
                  title: p.title,
                  note: p.description || '',
                  description: p.description || '',
                  issueType: p.issueType,
                  priority: p.priority,
                  storyPoints: p.storyPoints ?? undefined,
                  assigneeId: p.suggestedAssigneeId ?? undefined,
                  dueDate: p.dueDate
                    ? (p.dueDate.includes('T') ? p.dueDate : `${p.dueDate}T23:59:00+07:00`)
                    : undefined,
                  categoryType: 'WORK',
                  status: 'TODO',
                  isAutoScheduled: false,
                } as any);
                if (teamRes.proposedIssues.length === 1 && res && (res.id || res.taskId)) {
                  setCreatedTask({ id: res.id || res.taskId, title: p.title });
                }
              }
              setOffHoursPendingConfirm(null);
              setIsConfirmed(true);
            } catch (scheduleErr) {
              setApiError({ render: (tr) => formatApiErrorMessage(scheduleErr, tr('Không thể tự động thêm công việc vào nhóm.', "Could not automatically add tasks to the team.")) });
            } finally {
              setIsSubmitting(false);
            }
          }
        } else {
          setPendingTeamIssues([]);
          const risksText = teamRes.riskAlerts && teamRes.riskAlerts.length > 0
            ? `\n• ${teamRes.riskAlerts.join('\n• ')}`
            : '';
          setParsedTask({
            title: '',
            categoryType: 'WORK',
            startTime: '',
            endTime: '',
            estimatedDurationMinutes: 0,
            priority: 'MEDIUM',
            isFixedTime: false,
            formattedDateLabel: '',
            isValidTask: false,
            validationType: 'CHAT',
            validationMessage: `${teamRes.aiMessage}${risksText}`,
          });
        }
        return;
      }

      const now = new Date();
      const y = now.getFullYear();
      const m = String(now.getMonth() + 1).padStart(2, '0');
      const d = String(now.getDate()).padStart(2, '0');
      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      const ss = String(now.getSeconds()).padStart(2, '0');
      const refIso = `${y}-${m}-${d}T${hh}:${mm}:${ss}+07:00`;
      const result = await aiService.parseTask(
        promptText.trim(),
        activeWorkspace?.id,
        refIso
      );
      setParsedTask(result);

      // Tự động thêm ngay khi bật nút gạt (cá nhân dùng autoSchedule, đội nhóm dùng teamAutoAdd độc lập)
      if (effectiveAutoAdd && result.isValidTask !== false) {
        const taskList = (result.tasks && result.tasks.length > 0)
          ? result.tasks
          : [result];

        setIsSubmitting(true);
        try {
          for (const t of taskList) {
            const res: any = await onScheduleTask({
              title: t.title,
              note: t.note,
              description: t.note,
              startTime: t.startTime,
              endTime: t.endTime,
              categoryType: t.categoryType,
              status: 'TODO',
              isAutoScheduled: true,
              priority: t.priority,
            });
            if (taskList.length === 1 && res && (res.id || res.taskId)) {
              setCreatedTask({ id: res.id || res.taskId, title: t.title });
            }
          }
          setOffHoursPendingConfirm(null);
          setIsConfirmed(true);
        } catch (scheduleErr) {
          console.error('Lỗi khi tự động thêm vào lịch:', scheduleErr);
          setApiError({ render: (tr) => formatApiErrorMessage(scheduleErr, tr('Không thể tự động thêm vào lịch trình. Vui lòng thử lại.', "Could not automatically add tasks to the calendar. Please try again.")) });
        } finally {
          setIsSubmitting(false);
        }
      }
    } catch (err: any) {
      console.error('Lỗi phân tích AI:', err);
      setApiError({ render: (tr) => formatApiErrorMessage(err, tr('Không thể kết nối đến Trợ lý AI. Vui lòng thử lại.', "Could not connect to the AI assistant. Please try again.")) });
    } finally {
      setIsLoading(false);
    }
  };

  const handleSummarizeAllNotes = async () => {
    if (isLoading) return;
    if (!isCurrentWsAllowed && activeWorkspace) {
      setParsedTask(null);
      setNoteSummaryOpen(false);
      setApiError({ render: (tr) => tr(`Không gian "${activeWorkspace.name}" đang khóa quyền AI. Nhấn "Quyền AI" để mở khóa.`, `AI access is disabled for "${activeWorkspace.name}". Select "AI permissions" to enable it.`) });
      return;
    }
    setIsLoading(true);
    setApiError(null);
    setParsedTask(null);
    setNoteSummaryOpen(false);
    try {
      const summaryRes = await aiService.summarizeNotes({ workspaceId: activeWorkspace?.id });
      setNoteSummary(summaryRes);
      setNoteSummaryOpen(true);
    } catch (err: any) {
      setApiError({ render: (tr) => formatApiErrorMessage(err, tr('Không thể tổng hợp ghi chú lúc này.', "Could not summarize notes right now.")) });
    } finally {
      setIsLoading(false);
    }
  };

  executeAiParseRef.current = executeAiParse;

  // Handle Voice Toggle
  const toggleListening = () => {
    if (isListening) {
      const spoken = latestTranscriptRef.current?.trim();
      latestTranscriptRef.current = '';
      recognitionRef.current?.stop();
      setIsListening(false);
      if (spoken && spoken.length > 2) {
        executeAiParseRef.current(spoken);
      }
    } else {
      if (recognitionRef.current) {
        try {
          setSpeechError(null);
          latestTranscriptRef.current = '';
          recognitionRef.current.lang = trCurrent('vi-VN', 'en-US');
          recognitionRef.current.start();
        } catch (e) {
          recognitionRef.current.stop();
          setTimeout(() => recognitionRef.current?.start(), 150);
        }
      } else {
        setSpeechLocale(trCurrent('vi-VN', 'en-US'));
        setIsListening(true);
        setSpeechError({ render: (tr) => tr('Trình duyệt chưa hỗ trợ Web Speech trực tiếp. Đang giả lập ghi âm...', "Your browser does not support speech recognition. Simulating a recording...") });
        setTimeout(() => {
          const sample = trCurrent('Nhắc tôi tập thể dục 30 phút vào tối nay lúc 7h', "Remind me to exercise for 30 minutes at 7 PM tonight");
          setInputText(sample);
          setIsListening(false);
          setSpeechError(null);
          executeAiParseRef.current(sample);
        }, 2500);
      }
    }
  };


  // Handle Send button click
  const handleSend = () => {
    if (scheduleFiles.length) {
      void analyzeScheduleFile();
      return;
    }
    executeAiParse(inputText);
  };

  // Handle Confirm & Auto-reschedule or direct schedule
  const handleConfirmSchedule = async (useAlternative: boolean = false, bypassOffHours: boolean = false) => {
    if (!parsedTask || isSubmitting) return;

    if (isTeamMode && pendingTeamIssues.length > 0) {
      setIsSubmitting(true);
      try {
        for (const p of pendingTeamIssues) {
          const res: any = await onScheduleTask({
            title: p.title,
            note: p.description || '',
            description: p.description || '',
            issueType: p.issueType,
            priority: p.priority,
            storyPoints: p.storyPoints ?? undefined,
            assigneeId: p.suggestedAssigneeId ?? undefined,
            dueDate: p.dueDate
              ? (p.dueDate.includes('T') ? p.dueDate : `${p.dueDate}T23:59:00+07:00`)
              : undefined,
            categoryType: 'WORK',
            status: 'TODO',
            isAutoScheduled: false,
          } as any);
          if (pendingTeamIssues.length === 1 && res && (res.id || res.taskId)) {
            setCreatedTask({ id: res.id || res.taskId, title: p.title });
          }
        }
        setOffHoursPendingConfirm(null);
        setIsConfirmed(true);
      } catch (e) {
        setApiError({ render: (tr) => formatApiErrorMessage(e, tr('Không thể thêm công việc vào nhóm. Vui lòng thử lại.', "Could not add the tasks to the team. Please try again.")) });
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    const taskList = (parsedTask.tasks && parsedTask.tasks.length > 0)
      ? parsedTask.tasks
      : [parsedTask];

    if (taskList.length > 1) {
      setIsSubmitting(true);
      try {
        for (const t of taskList) {
          await onScheduleTask({
            title: t.title,
            note: t.note,
            description: t.note,
            startTime: t.startTime,
            endTime: t.endTime,
            categoryType: t.categoryType,
            status: 'TODO',
            isAutoScheduled: true,
            priority: t.priority,
          });
        }
        setOffHoursPendingConfirm(null);
        setIsConfirmed(true);
      } catch (e) {
        console.error('Lỗi khi thêm nhiều công việc vào lịch:', e);
        setApiError({ render: (tr) => formatApiErrorMessage(e, tr('Không thể thêm các công việc vào lịch. Vui lòng thử lại.', "Could not add the tasks to the calendar. Please try again.")) });
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    const start = (useAlternative && parsedTask.suggestedAlternativeStartTime)
      ? parsedTask.suggestedAlternativeStartTime
      : parsedTask.startTime;

    const end = (useAlternative && parsedTask.suggestedAlternativeEndTime)
      ? parsedTask.suggestedAlternativeEndTime
      : parsedTask.endTime;

    // Ràng buộc kiểm tra ngoài giờ làm việc & giờ nghỉ (chỉ áp dụng cho lịch cá nhân)
    if (!isTeamMode && !bypassOffHours) {
      const val = checkWorkHoursConstraint(start, end, parsedTask.categoryType);
      if (val.isOutsideWorkHours) {
        setOffHoursPendingConfirm({
          useAlternative,
          reasonForLanguage: val.reasonForLanguage,
        });
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const res: any = await onScheduleTask({
        title: parsedTask.title,
        note: parsedTask.note,
        description: parsedTask.note,
        startTime: start,
        endTime: end,
        categoryType: parsedTask.categoryType,
        status: 'TODO',
        isAutoScheduled: true,
        priority: parsedTask.priority,
      });

      if (res && (res.id || res.taskId)) {
        setCreatedTask({ id: res.id || res.taskId, title: parsedTask.title });
      }
      setOffHoursPendingConfirm(null);
      setIsConfirmed(true);
    } catch (e) {
      console.error('Lỗi khi thêm vào lịch từ AI:', e);
      setApiError({ render: (tr) => formatApiErrorMessage(e, tr('Không thể thêm công việc vào lịch. Vui lòng thử lại.', "Could not add the task to the calendar. Please try again.")) });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEditCreatedTask = () => {
    if (!parsedTask) return;
    const now = new Date();
    const defaultDateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const datePart = parsedTask.startTime ? parsedTask.startTime.substring(0, 10) : defaultDateStr;
    const startH = parsedTask.startTime ? parsedTask.startTime.substring(11, 16) : '15:00';
    const endH = parsedTask.endTime ? parsedTask.endTime.substring(11, 16) : '16:30';

    onEditTaskDetails({
      id: createdTask?.id, // TRUYỀN ID CỤ THỂ để update, KHÔNG tạo công việc trùng lặp!
      title: parsedTask.title,
      note: parsedTask.note,
      description: parsedTask.note,
      date: datePart,
      startTime: startH,
      endTime: endH,
      priority: parsedTask.priority,
      categoryType: parsedTask.categoryType,
      estimatedDurationMinutes: parsedTask.estimatedDurationMinutes,
    });
  };

  const handleStartNewTask = () => {
    setParsedTask(null);
    setPendingTeamIssues([]);
    setInputText('');
    setIsConfirmed(false);
    setCreatedTask(null);
    setOffHoursPendingConfirm(null);
    if (textareaRef.current) {
      textareaRef.current.focus();
    }
  };

  const autoScheduleSaveSeqRef = useRef(0);

  const handleToggleAutoSchedule = async (val: boolean) => {
    const seq = ++autoScheduleSaveSeqRef.current;
    setAutoSchedule(val);
    try {
      localStorage.setItem('smarttask_auto_schedule', String(val));
    } catch (e) { }

    const alwaysAsk = !val;
    window.dispatchEvent(
      new CustomEvent('smarttask:ai-prefs-changed', {
        detail: { alwaysAskBeforeChange: alwaysAsk },
      })
    );

    let hasToken = false;
    try {
      const savedUser =
        localStorage.getItem('smarttask_current_user') ||
        sessionStorage.getItem('smarttask_current_user');
      if (savedUser) {
        hasToken = Boolean(JSON.parse(savedUser)?.token);
      }
    } catch { }
    if (!hasToken) return;

    try {
      await preferenceService.updatePreferences({
        aiAlwaysAskBeforeChange: alwaysAsk,
      });
    } catch {
      if (seq === autoScheduleSaveSeqRef.current) {
        const reverted = !val;
        setAutoSchedule(reverted);
        try {
          localStorage.setItem('smarttask_auto_schedule', String(reverted));
        } catch { }
        window.dispatchEvent(
          new CustomEvent('smarttask:ai-prefs-changed', {
            detail: { alwaysAskBeforeChange: !reverted },
          })
        );
        onShowToast?.(trCurrent('Không thể lưu cài đặt tự động thêm lịch. Vui lòng thử lại.', "Could not save the auto-add setting. Please try again."));
      }
    }
  };

  const handleFinishTask = () => {
    const taskCount = (parsedTask?.tasks && parsedTask.tasks.length > 0) ? parsedTask.tasks.length : 1;
    const render = (tr: Translate) => isTeamMode
      ? (taskCount > 1
          ? tr(`Đã thêm ${taskCount} công việc vào bảng đội nhóm!`, `Added ${taskCount} tasks to the team board!`)
          : tr('Đã thêm công việc vào bảng đội nhóm!', "Task added to the team board!"))
      : (taskCount > 1
          ? tr(`Đã xác nhận hoàn tất ${taskCount} công việc trong lịch trình!`, `Confirmed ${taskCount} tasks on your calendar!`)
          : tr('Đã xác nhận hoàn tất thêm công việc vào lịch trình!', "Task added to your calendar!"));
    setJustCompletedToast({ render });
    setTimeout(() => {
      setJustCompletedToast(null);
    }, 3500);
    setParsedTask(null);
    setPendingTeamIssues([]);
    setInputText('');
    setIsConfirmed(false);
    setCreatedTask(null);
    setOffHoursPendingConfirm(null);
  };

  const getImportPreviewMessage = (message: string) => {
    switch (message) {
      case 'Đã thêm mục lịch mới': return tr(message, 'New calendar entry added');
      case 'Không tìm thấy lịch đủ ngày và giờ để nhập.': return tr(message, 'No entries with both a date and a time were found.');
      case 'Không có mục lịch hợp lệ để nhập.': return tr(message, 'No valid calendar entries to import.');
      case 'Đã trích xuất. Kiểm tra từng mục trước khi lưu.': return tr(message, 'Schedule extracted. Review each entry before saving.');
      default: return message;
    }
  };

  const getDisplayDateLabel = (task: AiParseTaskResponse, issue?: TeamAiProposedIssue) => {
    if (issue) {
      if (issue.dueDate) return tr(`Hạn: ${issue.dueDate}`, `Due: ${formatEnglishDate(issue.dueDate) || issue.dueDate}`);
      return issue.suggestedAssigneeName
        ? tr(`Gợi ý: ${issue.suggestedAssigneeName}`, `Suggested: ${issue.suggestedAssigneeName}`)
        : tr('Công việc nhóm', 'Team task');
    }
    const date = isEnglish && task.startTime ? formatEnglishDate(task.startTime) : '';
    if (!date) return task.formattedDateLabel;
    const start = task.startTime.slice(11, 16);
    const end = task.endTime.slice(11, 16);
    return start && end ? `${date}, ${start}–${end}` : date;
  };

  const getDisplayConflict = (message?: string) => {
    if (!isEnglish || !message) return message;
    // These are fixed API templates, not AI-generated text. Keep titles and times verbatim.
    const overlap = /^Trùng khung giờ với '([\s\S]+)' \((\d{2}:\d{2}–\d{2}:\d{2})\)\.$/.exec(message);
    if (overlap) return `Overlaps with '${overlap[1]}' (${overlap[2]}).`;
    const alternative = /^Trùng với ([\s\S]+) \((\d{2}:\d{2}–\d{2}:\d{2})\)\. Hệ thống đề xuất dời sang giờ trống: (\d{2}:\d{2}–\d{2}:\d{2})\.$/.exec(message);
    if (alternative) return `Overlaps with ${alternative[1]} (${alternative[2]}). Suggested open slot: ${alternative[3]}.`;
    return message;
  };

  const getDisplayNote = (task: AiParseTaskResponse, issue?: TeamAiProposedIssue) => {
    if (!issue?.suggestedAssigneeName) return task.note;
    const name = issue.suggestedAssigneeName;
    const reason = issue.assigneeReason ? ` (${issue.assigneeReason})` : '';
    return [task.note, tr(`Gợi ý phụ trách: ${name}${reason}`, `Suggested assignee: ${name}${reason}`)].filter(Boolean).join(' · ');
  };

  const getPriorityLabel = (pri?: string) => {
    switch (pri) {
      case 'URGENT': return tr('Khẩn cấp', "Urgent");
      case 'HIGH': return tr('Cao', "High");
      case 'LOW': return tr('Thấp', "Low");
      default: return tr('Trung bình', "Medium");
    }
  };

  const getPriorityColor = (pri?: string) => {
    switch (pri) {
      case 'URGENT': return '#DC2626';
      case 'HIGH': return '#EA580C';
      case 'LOW': return '#16A34A';
      default: return '#2563EB';
    }
  };

  const getCategoryLabel = (cat?: string) => {
    switch (cat?.toUpperCase()) {
      case 'STUDY': return tr('HỌC TẬP', "STUDY");
      case 'HEALTH': return tr('SỨC KHỎE', "HEALTH");
      case 'ENTERTAINMENT': return tr('GIẢI TRÍ', "ENTERTAINMENT");
      case 'WORK':
      default: return tr('CÔNG VIỆC', "WORK");
    }
  };

  // Ngưỡng co giãn responsive ổn định khi đang mở/thu gọn (không reflow chữ giữa lúc trượt)
  const effectiveWidth = isCollapsed && !isPanelTransitioning
    ? 56
    : (isPanelTransitioning ? targetExpandedWidth : (measuredWidth > 0 ? measuredWidth : targetExpandedWidth));
  const isCompact = effectiveWidth < 285;
  const isUltraCompact = effectiveWidth < 245;
  const isMini = effectiveWidth < 210;
  const fullTitleMinWidth = isCurrentWsAllowed ? 365 : 395;
  const headerTitle =
    effectiveWidth < 240
      ? 'AI'
      : effectiveWidth < fullTitleMinWidth
        ? tr('Trợ lý AI', "AI assistant")
        : tr('Trợ lý SmartTask', "SmartTask assistant");
  const autoToggleText =
    effectiveWidth < 230
      ? tr('Tự lưu lịch', "Auto-add")
      : effectiveWidth < 285
        ? tr('Tự động lưu lịch', "Auto-add to calendar")
        : tr('Tự động thêm vào lịch không cần xác nhận', "Add to calendar without confirmation");

  const showRailLayer = isCollapsed || isPanelTransitioning;
  const showExpandedLayer = !isCollapsed || isPanelTransitioning;

  // ── Render AI Panel (Single <aside> element with smooth width & dual-layer crossfade) ──
  return (
    <aside
      ref={panelRef}
      className={`ai-panel ${isCollapsed ? 'collapsed' : ''}`}
      style={{ width: isCollapsed ? 56 : targetExpandedWidth }}
    >
      {showRailLayer && (
        <div
          className={`ai-panel-rail-shell ${
            effectiveAnimPhase === 'closing'
              ? 'is-entering'
              : effectiveAnimPhase === 'opening'
                ? 'is-leaving'
                : ''
          }`}
        >
          {/* Nút Mở rộng Trợ lý AI matching phong cách Sidebar */}
          <button
            type="button"
            className="ai-panel-collapse-btn collapsed"
            onClick={onToggleCollapse}
            title={tr("Mở rộng Trợ lý AI (Click để mở)", "Expand AI assistant")}
            aria-label={tr("Mở rộng Trợ lý AI", "Expand AI assistant")}
          >
            <PanelRightOpen size={20} />
          </button>

          {/* Icon Sparkles kích hoạt mở AI */}
          <button
            type="button"
            className="ai-collapsed-icon-btn"
            onClick={onToggleCollapse}
            title={tr("Trợ lý SmartTask AI - Click để mở", "Open SmartTask AI assistant")}
            style={{
              width: 38,
              height: 38,
              borderRadius: 10,
              background: 'var(--primary-bg)',
              border: '1px solid var(--border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--primary)',
              cursor: 'pointer',
              transition: 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
            }}
          >
            <Sparkles size={18} />
          </button>

          {/* Quick Voice Mic Trigger */}
          <button
            type="button"
            className="ai-collapsed-icon-btn"
            onClick={() => {
              onToggleCollapse?.();
              setTimeout(() => toggleListening(), 500);
            }}
            title={tr("Nhập giọng nói - Mở Trợ lý AI", "Voice input – Open AI assistant")}
            style={{
              width: 38,
              height: 38,
              borderRadius: 10,
              background: isListening ? '#FEF2F2' : 'var(--surface-header, #F8FAFC)',
              border: isListening ? '1.5px solid #EF4444' : '1px solid var(--border)',
              color: isListening ? '#DC2626' : 'var(--text-muted)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              transition: 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
            }}
          >
            {isListening ? <MicOff size={18} /> : <Mic size={18} />}
          </button>

          {/* Quick Privacy status badge */}
          <button
            type="button"
            className="ai-collapsed-icon-btn"
            onClick={() => setShowPrivacyModal(true)}
            title={isTeamMode ? tr('Quản lý quyền AI truy cập Đội nhóm', "Manage team AI permissions") : tr('Quản lý quyền AI truy cập Không gian làm việc', "Manage workspace AI permissions")}
            style={{
              width: 38,
              height: 32,
              borderRadius: 8,
              background: isCurrentWsAllowed
                ? 'color-mix(in srgb, #10B981 14%, var(--surface))'
                : 'color-mix(in srgb, #EF4444 14%, var(--surface))',
              border: isCurrentWsAllowed
                ? '1px solid color-mix(in srgb, #10B981 36%, var(--border))'
                : '1px solid color-mix(in srgb, #EF4444 36%, var(--border))',
              color: isCurrentWsAllowed ? '#10B981' : '#EF4444',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 3,
              fontSize: '0.7rem',
              fontWeight: 700,
              cursor: 'pointer',
              marginTop: 'auto',
              marginBottom: 8,
              transition: 'all 0.2s ease',
            }}
          >
            {isCurrentWsAllowed ? <ShieldCheck size={14} /> : <ShieldAlert size={14} />}
            <span>
              {isTeamMode
                ? teamWorkspaces.filter((w) => (w.id === teamWorkspace?.id ? teamAiAllowedLocal : w.aiAllowed !== false)).length
                : allowedWorkspaceIds.length}
            </span>
          </button>
        </div>
      )}

      {showExpandedLayer && (
        <div
          ref={expandedShellRef}
          className={`ai-panel-expanded-shell ${
            effectiveAnimPhase === 'opening'
              ? 'is-entering'
              : effectiveAnimPhase === 'closing'
                ? 'is-leaving'
                : ''
          }`}
          style={
            isPanelTransitioning
              ? { width: targetExpandedWidth, minWidth: targetExpandedWidth }
              : undefined
          }
        >
      {/* ── Header ── */}
      <div className="ai-header">
        <div className="ai-header-left">
          <div className="ai-icon">
            <Sparkles size={isMini ? 14 : isCompact ? 15 : 17} />
          </div>
          <h3
            className="ai-header-title"
            title={isTeamMode ? (teamWorkspace ? tr(`Trợ lý AI Nhóm · ${teamWorkspace.name}`, `Team AI assistant · ${teamWorkspace.name}`) : tr('Trợ lý AI Đội nhóm', "Team AI assistant")) : tr('Trợ lý SmartTask', "SmartTask assistant")}
          >
            {isTeamMode
              ? (teamWorkspace ? `AI · ${teamWorkspace.projectKey}` : tr('AI Đội nhóm', "Team AI"))
              : headerTitle}
          </h3>
        </div>
        <div className="ai-header-actions">
          {onToggleCollapse && (
            <button
              type="button"
              className="ai-panel-collapse-btn"
              onClick={onToggleCollapse}
              title={tr("Thu gọn Trợ lý AI", "Collapse AI assistant")}
              aria-label={tr("Thu gọn Trợ lý AI", "Collapse AI assistant")}
            >
              <PanelRightClose size={16} />
            </button>
          )}

          <button
            type="button"
            className={`ai-privacy-badge-btn ${isCurrentWsAllowed ? 'is-allowed' : 'is-blocked'}`}
            onClick={() => setShowPrivacyModal(true)}
            title={
              isTeamMode
                ? tr(`Quản lý quyền AI đội nhóm (${teamWorkspaces.filter((w) => (w.id === teamWorkspace?.id ? teamAiAllowedLocal : w.aiAllowed !== false)).length}/${teamWorkspaces.length || 1} nhóm được phép)`, `Team AI permissions (${teamWorkspaces.filter((w) => (w.id === teamWorkspace?.id ? teamAiAllowedLocal : w.aiAllowed !== false)).length}/${teamWorkspaces.length || 1} with access)`)
                : tr(`Quản lý quyền AI (${allowedWorkspaceIds.length}/${workspaces.length || 1} không gian được phép)`, `AI permissions (${allowedWorkspaceIds.length}/${workspaces.length || 1} with access)`)
            }
          >
            {isCurrentWsAllowed ? <ShieldCheck size={14} /> : <ShieldAlert size={14} />}
            <span className="ai-privacy-badge-text">
              {isCurrentWsAllowed
                ? isTeamMode
                  ? `${teamWorkspaces.filter((w) => (w.id === teamWorkspace?.id ? teamAiAllowedLocal : w.aiAllowed !== false)).length}/${teamWorkspaces.length || 1}`
                  : `${allowedWorkspaceIds.length}/${workspaces.length || 1}`
                : tr('Đã khóa', "Locked")}
            </span>
          </button>
        </div>
      </div>

      {/* ── Scrollable AI Panel Body (Header stays fixed at top) ── */}
      <div className="ai-panel-body">
        {showLockBanner && (isTeamMode ? teamWorkspace : activeWorkspace) && (
          <div className={`ai-alert-box is-danger ai-banner-anim${isClosingLockBanner ? ' is-closing' : ''}`}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
              <ShieldAlert size={16} style={{ flexShrink: 0, marginTop: 1 }} />
              <div>
                <strong style={{ display: 'block', marginBottom: 2 }}>
                  {tr(
                    `Không gian "${isTeamMode ? teamWorkspace?.name : activeWorkspace?.name}" đã khóa quyền với AI`,
                    `AI access is disabled for "${isTeamMode ? teamWorkspace?.name : activeWorkspace?.name}"`,
                  )}
                </strong>
                {isTeamMode
                  ? tr('Trợ lý AI không được phép đọc công việc hoặc tạo đầu việc trong nhóm này.', "The AI assistant cannot read or create tasks in this team.")
                  : tr('AI không được phép đọc dữ liệu hoặc lên lịch trong không gian này.', "AI cannot read data or schedule tasks in this workspace.")}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="ai-mini-btn"
                onClick={() => setShowPrivacyModal(true)}
              >
                {tr("Cài đặt quyền", "AI permissions")}
              </button>
              {(!isTeamMode || canManageTeamAi) && (
                <button
                  type="button"
                  className="ai-mini-btn"
                  disabled={isUnlockingAi}
                  style={{ background: '#DC2626', color: '#fff', borderColor: '#DC2626', opacity: isUnlockingAi ? 0.65 : 1 }}
                  onClick={async () => {
                    if (isTeamMode) {
                      await handleToggleTeamAiPermission();
                      return;
                    }
                    if (!activeWorkspace || isUnlockingAi) return;
                    setIsUnlockingAi(true);
                    try {
                      await aiPrivacyService.setWorkspaceAllowed(activeWorkspace.id, true, workspaces);
                      onShowToast?.(trCurrent(`Đã cấp quyền AI cho không gian "${activeWorkspace.name}"!`, `AI access enabled for workspace "${activeWorkspace.name}"!`));
                    } catch {
                      onShowToast?.(trCurrent('Không thể cập nhật quyền AI lúc này. Vui lòng thử lại.', "Could not update AI permissions. Please try again."));
                    } finally {
                      setIsUnlockingAi(false);
                    }
                  }}
                >
                  {isUnlockingAi ? tr('Đang mở...', "Enabling...") : tr('Mở quyền cho AI', "Enable AI access")}
                </button>
              )}
            </div>
          </div>
        )}

        {/* ── Just Completed Toast ── */}
        {justCompletedToast && (
          <div className="ai-alert-box is-success">
            <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
            <span>{justCompletedToast.render(tr, isEnglish)}</span>
          </div>
        )}

        {/* ── Auto-add Toggle Switch (Independent state for Personal vs Team) ── */}
        <div className={`ai-auto-toggle-row ${effectiveAutoAdd ? 'is-active' : ''}`}>
          <div
            className="ai-auto-toggle-label"
            onClick={() =>
              isTeamMode
                ? handleToggleTeamAutoAdd(!teamAutoAdd)
                : handleToggleAutoSchedule(!autoSchedule)
            }
            title={
              isTeamMode
                ? teamAutoAdd
                  ? tr('Đang bật tự động thêm công việc vào nhóm', "Automatically adding tasks to the team is enabled")
                  : tr('Bật tự động thêm công việc vào nhóm không cần xác nhận', "Automatically add tasks to the team without confirmation")
                : autoSchedule
                  ? tr('Đang bật tự động thêm vào lịch', "Automatically adding to the calendar is enabled")
                  : tr('Bật tự động thêm vào lịch mà không cần xác nhận', "Automatically add to the calendar without confirmation")
            }
          >
            {isTeamMode
              ? (isUltraCompact ? tr('Tự động thêm vào nhóm', "Auto-add to team") : tr('Tự động thêm vào nhóm không cần xác nhận', "Add to team without confirmation"))
              : autoToggleText}
          </div>

          <button
            id="auto-schedule-toggle"
            type="button"
            role="switch"
            aria-checked={effectiveAutoAdd}
            aria-label={isTeamMode ? tr('Tự động thêm vào nhóm', 'Auto-add to team') : autoToggleText}
            className={`ai-switch ${effectiveAutoAdd ? 'is-on' : ''}`}
            onClick={() =>
              isTeamMode
                ? handleToggleTeamAutoAdd(!teamAutoAdd)
                : handleToggleAutoSchedule(!autoSchedule)
            }
            title={
              isTeamMode
                ? teamAutoAdd
                  ? tr('Đang bật tự động thêm công việc vào nhóm', "Automatically adding tasks to the team is enabled")
                  : tr('Bật tự động thêm công việc vào nhóm không cần xác nhận', "Automatically add tasks to the team without confirmation")
                : autoSchedule
                  ? tr('Đang bật tự động thêm vào lịch', "Automatically adding to the calendar is enabled")
                  : tr('Bật tự động thêm vào lịch mà không cần xác nhận', "Automatically add to the calendar without confirmation")
            }
          >
            <span className="ai-switch-thumb" />
          </button>
        </div>

        {/* ── Input Card with Upload, Mic & Send ── */}
        <div className="ai-composer-wrap">
          <div
            className={`ai-composer ${isListening ? 'is-listening' : isFocused ? 'is-focused' : ''}`}
            onPaste={(event) => {
              if (isTeamMode && !teamWorkspace) return;
              const pastedFiles = Array.from(event.clipboardData.items)
                .filter((item) => item.kind === 'file' && (item.type.startsWith('image/') || /^image\/(png|jpeg|webp)$/i.test(item.type)))
                .map((item) => item.getAsFile())
                .filter((file): file is File => file !== null);
              if (pastedFiles.length) {
                if (!event.clipboardData.getData('text/plain')) event.preventDefault();
                addScheduleFiles(pastedFiles);
              }
            }}
          >
            {/* Text input area with clear button */}
            <div className="ai-textarea-wrap">
              <textarea
                ref={textareaRef}
                  aria-label={tr('Yêu cầu cho Trợ lý AI', 'Request for AI assistant')}
                className="ai-textarea"
                value={inputText}
                disabled={isTeamMode && !teamWorkspace}
                onChange={(e) => setInputText(e.target.value)}
                onFocus={() => setIsFocused(true)}
                onBlur={() => setIsFocused(false)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (!isLoading && !scheduleImportLoading && (inputText.trim() || scheduleFiles.length)) {
                      handleSend();
                    }
                  }
                }}
                rows={2}
                placeholder={
                  isTeamMode
                    ? teamWorkspace
                      ? tr(`Mô tả công việc cho nhóm ${teamWorkspace.projectKey}...`, `Describe a task for team ${teamWorkspace.projectKey}...`)
                      : tr('Tạo hoặc tham gia nhóm để dùng AI đội nhóm...', "Create or join a team to use its AI assistant...")
                    : scheduleFiles.length > 0
                      ? tr('Ghi chú thêm cho AI (vd: Thiệp cưới, lịch học...)', "Add context for AI (e.g., wedding invitation, class timetable...)")
                      : isUltraCompact
                        ? tr('Nhập hoặc nói công việc...', "Type or say a task...")
                        : tr('Nói hoặc gõ công việc cần làm... (VD: Đọc sách sáng mai 8h)', "Say or type a task... (e.g., Read tomorrow at 8 AM)")
                }
                style={{ paddingRight: inputText ? 26 : 0 }}
              />

              {inputText && (
                <button
                  type="button"
                  className="ai-clear-btn"
                  onClick={() => {
                    setInputText('');
                    textareaRef.current?.focus();
                  }}
                  title={tr("Xóa nhanh", "Clear text")}
                  aria-label={tr("Xóa nhanh nội dung", "Clear input")}
                >
                  <X size={12} />
                </button>
              )}
            </div>

            {isListening && (
              <div className="ai-alert-box is-danger" style={{ flexDirection: 'row', alignItems: 'center', padding: '6px 9px' }}>
                <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#DC2626', animation: 'pulse-mic 1s infinite', flexShrink: 0 }} />
                <span style={{ flex: 1, fontSize: '0.74rem' }}>{speechLocale === 'en-US'
                   ? tr('Đang lắng nghe tiếng Anh...', 'Listening in English...')
                   : tr('Đang lắng nghe tiếng Việt...', 'Listening in Vietnamese...')}</span>
                <button
                  type="button"
                  onClick={toggleListening}
                  className="ai-mini-btn"
                  style={{ background: '#DC2626', color: '#fff', borderColor: '#DC2626' }}
                >
                  {tr("Dừng", "Stop")}
                </button>
              </div>
            )}

            {speechError && (
              <div className="ai-alert-box is-danger" style={{ flexDirection: 'row', alignItems: 'center', padding: '6px 9px' }}>
                <span style={{ flex: 1, fontSize: '0.73rem' }}>{speechError.render(tr, isEnglish)}</span>
                <button
                  type="button"
                  onClick={() => setSpeechError(null)}
                  style={{ color: 'inherit', cursor: 'pointer', padding: 2 }}
                  aria-label={tr("Đóng thông báo", "Dismiss message")}
                >
                  <X size={13} />
                </button>
              </div>
            )}

            <div className="ai-composer-footer">
              <div className="ai-composer-tools">
                <input
                  ref={scheduleFileInputRef}
                  type="file"
                  accept=".docx,.xlsx,.txt,.pdf,.png,.jpg,.jpeg,.webp"
                  multiple
                  style={{ display: 'none' }}
                  onChange={(event) => {
                    addScheduleFiles(Array.from(event.target.files || []));
                    event.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => scheduleFileInputRef.current?.click()}
                  disabled={(isTeamMode ? !teamWorkspace : !isCurrentWsAllowed) || scheduleImportLoading || scheduleApplyLoading}
                  className={`ai-tool-btn ${scheduleFiles.length ? 'is-active' : ''}`}
                  aria-label={tr("Chọn tệp hoặc ảnh", "Choose a file or image")}
                  title={tr("Tải ảnh / tệp: Kế hoạch, Ghi chép, Bảng công việc (PNG, JPG, PDF, XLSX, DOCX)", "Attach images or files: plans, notes, or task lists (PNG, JPG, PDF, XLSX, DOCX)")}
                >
                  <Upload size={15} />
                </button>

                <button
                  type="button"
                  onClick={toggleListening}
                  disabled={isTeamMode && !teamWorkspace}
                  className={`ai-tool-btn ${isListening ? 'is-recording' : ''}`}
                  title={isListening ? tr('Nhấn để dừng thu âm', "Stop recording") : tr('Nhập bằng giọng nói tiếng Việt', "Enter a task using English voice input")}
                  aria-label={tr("Nhập giọng nói", "Voice input")}
                >
                  {isListening ? <MicOff size={15} /> : <Mic size={15} />}
                </button>
              </div>

              <button
                type="button"
                className="ai-send-btn"
                onClick={handleSend}
                disabled={isLoading || scheduleImportLoading || scheduleApplyLoading || (!inputText.trim() && !scheduleFiles.length) || (!!scheduleFiles.length && !isCurrentWsAllowed)}
                title={scheduleFiles.length ? tr('Phân tích thời khóa biểu / tệp đính kèm', "Analyze timetable or attachments") : tr('Phân tích và lập lịch', "Analyze and schedule")}
              >
                {isLoading || scheduleImportLoading ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <ArrowUp size={15} strokeWidth={2.4} />
                )}
                <span className="ai-send-label">
                  {scheduleImportLoading ? tr('Đang xử lý', "Processing") : isLoading ? tr('Đang gửi', "Sending") : scheduleFiles.length ? tr('Phân tích', "Analyze") : tr('Gửi', "Send")}
                </span>
              </button>
            </div>

            {!!scheduleFiles.length && (
              <>
                <div className="ai-ocr-note">
                  <Sparkles size={13} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>
                    <strong>{tr("Trích xuất lịch:", "Extract schedule:")}</strong> {tr("Hỗ trợ ảnh chụp, thiệp mời, PDF và bảng thời khóa biểu.", "Supports photos, invitations, PDFs, and timetables.")}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, overflowX: 'auto', padding: '2px 0', maxWidth: '100%' }}>
                  {scheduleFiles.map((file, index) => {
                    const preview = scheduleImagePreviews.find((item) => item.file === file);
                    return (
                      <div key={`${file.name}-${index}`} style={{ position: 'relative', width: 52, height: 52, flex: '0 0 52px' }}>
                        {preview ? (
                          <button type="button" onClick={() => setActiveImagePreview(preview.url)} aria-label={tr(`Xem ảnh ${file.name}`, `View image ${file.name}`)} title={tr("Bấm để xem ảnh lớn", "View full-size image")}
                            style={{ width: 52, height: 52, border: '1px solid var(--border)', borderRadius: 8, padding: 0, overflow: 'hidden', background: 'var(--surface)', cursor: 'zoom-in' }}>
                            <img src={preview.url} alt={tr(`Ảnh đính kèm ${index + 1}`, `Attached image ${index + 1}`)} style={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover' }} />
                          </button>
                        ) : (
                          <div title={file.name} style={{ width: 52, height: 52, border: '1px solid var(--border)', borderRadius: 8, background: 'var(--primary-bg)', color: 'var(--primary)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
                            <FileText size={18} />
                            <span style={{ maxWidth: 46, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: '0.56rem' }}>{file.name}</span>
                          </div>
                        )}
                        <button type="button" aria-label={tr(`Bỏ tệp ${file.name}`, `Remove file ${file.name}`)} onClick={() => {
                          setScheduleFiles((current) => current.filter((_, fileIndex) => fileIndex !== index));
                          setSchedulePreview(null);
                          setScheduleImportError(null);
                          if (scheduleFileInputRef.current) scheduleFileInputRef.current.value = '';
                        }} style={{ position: 'absolute', top: -5, right: -5, width: 18, height: 18, border: '1px solid var(--surface)', borderRadius: '50%', background: 'var(--text-2)', color: 'var(--surface)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, cursor: 'pointer' }}><X size={11} /></button>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          <div className="ai-hint-row">
            <span className="ai-hint-text">
              <strong>Enter</strong> {tr("gửi", "to send")}
              {effectiveWidth >= 345 && (
                <span className="ai-hint-extra"> · <strong>Shift+Enter</strong> {tr("xuống dòng", "for a new line")}</span>
              )}
              {' '}· <strong>Ctrl+V</strong> {tr("dán ảnh", "to paste an image")}
            </span>
            {inputText.trim() && <span className="ai-char-count">{tr(`${inputText.trim().length} ký tự`, `${inputText.trim().length} ${inputText.trim().length === 1 ? 'character' : 'characters'}`)}</span>}
          </div>
        </div>

        {(scheduleImportError || schedulePreview) && (
          <section className={`ai-preview-box ${scheduleImportError ? 'has-error' : ''}`}>
            {scheduleImportError && <div role="alert" style={{ color: 'var(--danger-text)', fontSize: '0.76rem', fontWeight: 550 }}>{scheduleImportError.render(tr, isEnglish)}</div>}
            {schedulePreview && <>
              <div className="ai-preview-head">
                <div style={{ minWidth: 0 }}>
                  <div style={{ color: 'var(--text)', fontSize: '0.8rem', fontWeight: 700 }}>
                    {getImportPreviewMessage(schedulePreview.message)}{' '}
                    ({tr(`${schedulePreview.entries.length} mục`, `${schedulePreview.entries.length} ${schedulePreview.entries.length === 1 ? 'entry' : 'entries'}`)})
                  </div>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 2 }}>
                    {tr("Kiểm tra và chỉnh sửa trước khi lưu:", "Review and edit before saving:")}
                  </div>
                </div>
                <div className="ai-preview-head-actions">
                  <button
                    type="button"
                    className="ai-mini-btn is-accent"
                    onClick={() => setIsPeriodModalOpen(true)}
                    title={tr("Cài đặt khung giờ cố định và ghi chú cho AI", "Configure fixed time slots and notes for AI")}
                  >
                    <Clock size={12} /> {tr("Khung giờ", "Time slots")}
                  </button>
                  <button
                    type="button"
                    className="ai-mini-btn"
                    onClick={addManualEntry}
                    title={tr("Thêm một mục lịch thủ công", "Add a calendar entry manually")}
                  >
                    <Plus size={12} /> {tr("Thêm mục", "Add entry")}
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {schedulePreview.entries.map((entry) => (
                  <article key={entry.key} className={`ai-entry-card ${entry.conflicts.length ? 'has-conflict' : ''}`}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <input
                        type="text"
                        value={entry.title}
                        onChange={(e) => updateEntryField(entry.key, 'title', e.target.value)}
                        placeholder={tr("Tên môn học / công việc", "Class or task name")}
                        aria-label={tr('Tên môn học / công việc', 'Class or task name')}
                        className="ai-entry-field"
                        style={{ flex: 1, fontWeight: 650 }}
                      />
                      <button
                        type="button"
                        onClick={() => removeEntry(entry.key)}
                        title={tr("Xóa mục này", "Delete this entry")}
                        aria-label={tr('Xóa mục này', 'Delete this entry')}
                        style={{ color: '#EF4444', cursor: 'pointer', padding: 4, display: 'flex', alignItems: 'center' }}
                      >
                        <X size={15} />
                      </button>
                    </div>

                    <div className="ai-entry-datetime-grid">
                      <DateInput
                        value={getEntryDatePart(entry.startTime)}
                        onChange={(val) => updateEntryField(entry.key, 'date', val)}
                        className="ai-entry-date-input"
                        ariaLabel={tr(`Ngày cho ${entry.title || 'mục lịch'}`, `Date for ${entry.title || 'calendar entry'}`)}
                      />
                      <div className="ai-entry-time-pair">
                        <Time24Input
                          value={getEntryTimePart(entry.startTime) || '09:00'}
                          maxTime="23:55"
                          onChange={(val) => updateEntryField(entry.key, 'startTime', val)}
                          style={{ height: 32, fontSize: '0.75rem', padding: '4px 24px 4px 8px' }}
                        />
                        <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>–</span>
                        <Time24Input
                          value={getEntryTimePart(entry.endTime) || '10:00'}
                          minTime={getEntryTimePart(entry.startTime) || '09:00'}
                          align="right"
                          onChange={(val) => updateEntryField(entry.key, 'endTime', val)}
                          style={{ height: 32, fontSize: '0.75rem', padding: '4px 24px 4px 8px' }}
                        />
                      </div>
                    </div>

                    <input
                      type="text"
                      placeholder={tr("Ghi chú (phòng học, địa điểm...)", "Notes (classroom, location...)")}
                      aria-label={tr('Ghi chú', 'Notes')}
                      value={entry.note || ''}
                      onChange={(e) => updateEntryField(entry.key, 'note', e.target.value)}
                      className="ai-entry-field"
                    />

                    {entry.conflicts.length > 0 && (
                      <div className="ai-entry-conflict-note">
                        <strong>{tr("Trùng giờ:", "Time conflict:")}</strong> {entry.conflicts.map((c) => `${c.title} (${new Date(c.startTime).toLocaleTimeString(tr('vi-VN', 'en-GB'), { hour: '2-digit', minute: '2-digit' })}–${new Date(c.endTime).toLocaleTimeString(tr('vi-VN', 'en-GB'), { hour: '2-digit', minute: '2-digit' })})`).join(', ')}
                      </div>
                    )}

                    <HoverSelect
                      aria-label={tr(`Cách xử lý ${entry.title}`, `Action for ${entry.title}`)}
                      value={scheduleActions[entry.key] || (entry.conflicts.length ? 'SKIP' : 'IMPORT')}
                      onChange={(event) => setScheduleActions((prev) => ({ ...prev, [entry.key]: event.target.value as any }))}
                      className="ai-entry-select"
                    >
                      {entry.conflicts.length === 0 ? (
                        <option value="IMPORT">{tr("Nhập lịch này", "Import this entry")}</option>
                      ) : (
                        <>
                          <option value="REPLACE">{tr("Thay thế lịch đang trùng", "Replace conflicting entry")}</option>
                          <option value="MOVE_EXISTING">{tr("Dời lịch cũ sang giờ trống", "Move existing entry to an open slot")}</option>
                        </>
                      )}
                      <option value="SKIP">{tr("Bỏ qua lịch này", "Skip this entry")}</option>
                    </HoverSelect>
                  </article>
                ))}
              </div>

              <button
                type="button"
                className="ai-confirm-primary-btn"
                onClick={applySchedulePreview}
                disabled={scheduleApplyLoading || schedulePreview.entries.length === 0}
              >
                {scheduleApplyLoading ? tr('Đang lưu lịch…', "Saving schedule…") : tr('Xác nhận và áp dụng vào lịch trình', "Confirm and apply to calendar")}
              </button>
            </>}
          </section>
        )}

        {/* ── AI Thinking & Shimmering Transition State ── */}
        {isLoading && (
          <div className="ai-thinking-box">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div className="ai-icon" style={{ width: 32, height: 32 }}>
                <Sparkles size={16} className="animate-spin" style={{ animationDuration: '3s' }} />
              </div>

              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    fontSize: '0.83rem',
                    fontWeight: 700,
                    color: 'var(--text)',
                    animation: 'thoughtFadeIn 0.35s ease-out',
                  }}
                  key={thinkingStep}
                >
                  {thinkingStep === 0 && tr('Đang phân tích câu lệnh...', "Analyzing your request...")}
                  {thinkingStep === 1 && tr('Đang đối chiếu lịch tuần...', "Checking your weekly calendar...")}
                  {thinkingStep === 2 && tr('Đang hoàn thiện đề xuất...', "Finalizing the suggestion...")}
                </div>
                <div
                  style={{
                    fontSize: '0.72rem',
                    color: 'var(--text-muted)',
                    marginTop: 2,
                    animation: 'thoughtFadeIn 0.35s ease-out',
                  }}
                  key={`sub-${thinkingStep}`}
                >
                  {thinkingStep === 0 && tr('Trích xuất nội dung, nhóm việc và khung giờ', "Extracting task details, categories, and times")}
                  {thinkingStep === 1 && tr('Kiểm tra xung đột & chọn khung giờ phù hợp', "Checking for conflicts and finding suitable times")}
                  {thinkingStep === 2 && tr('Chuẩn bị thẻ xác nhận lịch trình', "Preparing a schedule preview")}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── Error Banner ── */}
        {apiError && !isLoading && (
          <div className="ai-alert-box is-danger" role="alert">
            {apiError.render(tr, isEnglish)}
          </div>
        )}

        {/* ── AI Note Summary Card ── */}
        {showNoteSummary && noteSummary && !isLoading && (
          <section className={`ai-note-summary-card ${isClosingNoteSummary ? 'is-closing' : ''}`}>
            <div className="ai-note-summary-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, color: 'var(--primary)', fontSize: '0.82rem' }}>
                <StickyNote size={15} />
                <span>{tr(`Tổng hợp ${noteSummary.noteCount} ghi chú`, `Summary of ${noteSummary.noteCount} ${noteSummary.noteCount === 1 ? 'note' : 'notes'}`)}</span>
              </div>
              <button
                type="button"
                className="ai-mini-btn"
                onClick={() => setNoteSummaryOpen(false)}
                aria-label={tr("Đóng tóm tắt ghi chú", "Close note summary")}
              >
                <X size={13} />
              </button>
            </div>
            <p className="ai-note-summary-text">{noteSummary.summary}</p>
            {noteSummary.skippedLockedCount > 0 && (
              <div className="ai-note-summary-privacy">
                {tr(
                  `Đã bỏ qua ${noteSummary.skippedLockedCount} ghi chú đang khóa riêng tư.`,
                  `Skipped ${noteSummary.skippedLockedCount} locked ${noteSummary.skippedLockedCount === 1 ? 'note' : 'notes'}.`,
                )}
              </div>
            )}
            {noteSummary.keyPoints.length > 0 && (
              <ul className="ai-note-summary-list">
                {noteSummary.keyPoints.map((pt, idx) => (
                  <li key={idx}>{pt}</li>
                ))}
              </ul>
            )}
            {noteSummary.actionItems.length > 0 && (
              <div className="ai-note-summary-actions">
                <div className="ai-note-summary-sub">{tr("Việc gợi ý từ ghi chú:", "Suggested tasks from your notes:")}</div>
                {noteSummary.actionItems.map((act, idx) => (
                  <div key={idx} className="ai-note-action-row">
                    <span>{act.title}</span>
                    <button
                      type="button"
                      className="ai-mini-btn is-accent"
                      onClick={() => {
                        const start = new Date(Date.now() + 3600000);
                        start.setMinutes(0, 0, 0);
                        const end = new Date(start.getTime() + (act.estimatedDurationMinutes || 45) * 60000);
                        const toIso = (d: Date) => {
                          const p = (n: number) => String(n).padStart(2, '0');
                          return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:00+07:00`;
                        };
                        void Promise.resolve(onScheduleTask({
                          title: act.title,
                          startTime: toIso(start),
                          endTime: toIso(end),
                          categoryType: act.categoryType,
                          priority: act.priority,
                          status: 'TODO',
                          isAutoScheduled: true,
                        }));
                      }}
                    >
                      <Plus size={11} /> {tr("Thêm lịch", "Schedule task")}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* ── AI Response / Feedback / Proposal Card ── */}
        {parsedTask && !isLoading && (
          parsedTask.isValidTask === false ? (
            <div className="ai-proposal-section">
              {/* Header */}
              <div
                className={`ai-val-head ${
                  parsedTask.validationType === 'INAPPROPRIATE'
                    ? 'is-danger'
                    : parsedTask.validationType === 'CHAT' || parsedTask.validationType === 'GREETING'
                      ? 'is-chat'
                      : 'is-warn'
                }`}
              >
                <div className="ai-val-icon-box">
                  {parsedTask.validationType === 'INAPPROPRIATE' ? (
                    <ShieldAlert size={15} />
                  ) : parsedTask.validationType === 'CHAT' || parsedTask.validationType === 'GREETING' ? (
                    <Bot size={15} />
                  ) : (
                    <HelpCircle size={15} />
                  )}
                </div>
                <span>
                  {parsedTask.validationType === 'INAPPROPRIATE'
                    ? tr('Nội dung không phù hợp', "Inappropriate content")
                    : isTeamMode
                      ? tr('Trợ lý AI Đội nhóm', "Team AI assistant")
                      : parsedTask.validationType === 'CHAT' || parsedTask.validationType === 'GREETING'
                        ? tr('Trợ lý SmartTask AI', "SmartTask AI assistant")
                        : tr('Chưa đủ thông tin công việc', "Not enough task details")}
                </span>
              </div>

              {/* Content feedback box */}
              <div
                className={`ai-val-box ${
                  parsedTask.validationType === 'INAPPROPRIATE'
                    ? 'is-danger'
                    : parsedTask.validationType === 'CHAT' || parsedTask.validationType === 'GREETING'
                      ? 'is-chat'
                      : 'is-warn'
                }`}
              >
                <p className="ai-val-message" style={{ whiteSpace: 'pre-line' }}>
                  {parsedTask.lockedWorkspaceName !== undefined
                    ? tr(
                        `🔒 Quyền riêng tư: Không gian "${parsedTask.lockedWorkspaceName}" đang được đặt chế độ bảo mật riêng tư. AI không có quyền đọc dữ liệu, phân tích hay lên lịch trong không gian này để bảo vệ bí mật công việc cá nhân. Nhấp vào nút "Quyền AI" ở góc trên để mở khóa nếu cần.`,
                        `🔒 AI access is disabled for "${parsedTask.lockedWorkspaceName}". AI cannot read, analyze, or schedule tasks in this workspace. Open AI permissions to enable access.`,
                      )
                    : parsedTask.validationMessage ||
                    (isTeamMode
                      ? tr('Mô tả công việc cần thêm vào nhóm hoặc yêu cầu đánh giá tiến độ thành viên.', "Describe a task to add to the team or ask for a progress review.")
                      : parsedTask.validationType === 'CHAT' || parsedTask.validationType === 'GREETING'
                        ? tr('Chào bạn! SmartTask AI rất vui được hỗ trợ bạn. Bạn có công việc gì cần lên lịch không?', "Hello! What would you like SmartTask AI to schedule for you?")
                        : tr('Nội dung chưa đủ cụ thể để lên lịch trình. Vui lòng nhập việc cần làm kèm thời gian bạn nhé.', "There aren't enough details to schedule this. Enter a task and a time."))}
                </p>

                {/* Sample quick-pick chips — CHỈ hiển thị ở chế độ Cá nhân, không hiển thị trong Đội nhóm */}
                {!isTeamMode && parsedTask.validationType !== 'INAPPROPRIATE' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 2 }}>
                    <div className="ai-val-sample-hint">
                      {tr("Thử bấm chọn mẫu để SmartTask lên lịch ngay:", "Try an example to see SmartTask schedule it:")}
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {[
                        { text: tr('Học tiếng Anh 1 tiếng lúc 20h tối mai', "Study English for one hour tomorrow at 8 PM"), icon: '📚' },
                        { text: tr('Chạy bộ 30 phút vào 6h sáng mai', "Go running for 30 minutes tomorrow at 6 AM"), icon: '🏃' },
                        { text: tr('Họp nhóm đồ án lúc 9h sáng thứ 6', "Meet with my project team on Friday at 9 AM"), icon: '💻' },
                      ].map((item, idx) => (
                        <button
                          key={idx}
                          type="button"
                          className="ai-val-sample-btn"
                          onClick={() => {
                            setInputText(item.text);
                            executeAiParse(item.text);
                          }}
                        >
                          <span>{item.icon}</span>
                          <span style={{ flex: 1 }}>{item.text}</span>
                          <span className="ai-val-sample-arrow">{tr("Lên lịch →", "Schedule →")}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="ai-proposal-section">
              {/* Header divider */}
              <div className="ai-proposal-heading">
                <div className="ai-icon" style={{ width: 24, height: 24, borderRadius: 6 }}>
                  <Sparkles size={13} />
                </div>
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {isTeamMode
                    ? (parsedTask.tasks && parsedTask.tasks.length > 1
                        ? tr(`Đề xuất ${parsedTask.tasks.length} công việc nhóm`, `${parsedTask.tasks.length} suggested team tasks`)
                        : tr('Đề xuất công việc nhóm', "Suggested team task"))
                    : (parsedTask.tasks && parsedTask.tasks.length > 1
                        ? tr(`Đề xuất ${parsedTask.tasks.length} lịch trình`, `${parsedTask.tasks.length} suggested calendar entries`)
                        : tr('Đề xuất lịch trình', "Suggested calendar entry"))}
                </span>
              </div>

              {parsedTask.tasks && parsedTask.tasks.length > 1 ? (
                /* ── Multi-Task Stacked Cards ── */
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {parsedTask.tasks.map((taskItem, idx) => (
                    <div key={idx} className="ai-proposal-card">
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span className="ai-proposal-index-pill">#{idx + 1}</span>
                          <span className={`ai-proposal-cat-pill is-${(taskItem.categoryType || 'WORK').toLowerCase()}`}>
                            {getCategoryLabel(taskItem.categoryType)}
                          </span>
                        </div>
                        <span
                          className="ai-proposal-prio-pill"
                          style={{ color: getPriorityColor(taskItem.priority) }}
                        >
                          {getPriorityLabel(taskItem.priority)}
                        </span>
                      </div>

                      <div className="ai-proposal-title">{taskItem.title}</div>

                      <div className="ai-proposal-meta">
                        <CalendarIcon size={14} style={{ color: 'var(--primary)', flexShrink: 0 }} />
                        <span style={{ fontWeight: 550 }}>{getDisplayDateLabel(taskItem, pendingTeamIssues[idx])}</span>
                      </div>

                      {!isTeamMode && (
                        <div className="ai-proposal-meta">
                          <Flag size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                          <span>{tr(`Thời lượng ước tính: ${taskItem.estimatedDurationMinutes} phút`, `Estimated duration: ${taskItem.estimatedDurationMinutes} min`)}</span>
                        </div>
                      )}

                      {getDisplayNote(taskItem, pendingTeamIssues[idx]) && (
                        <p className="ai-proposal-note" style={{ fontStyle: 'italic' }}>
                          💬 {getDisplayNote(taskItem, pendingTeamIssues[idx])}
                        </p>
                      )}

                      {/* Conflict warning for individual task */}
                      {taskItem.hasConflict && (
                        <div className="ai-proposal-conflict-box">
                          <div className="ai-proposal-conflict-head">
                            <AlertTriangle size={14} />
                            <span>{tr("Khung giờ này đang bận", "This time slot is busy")}</span>
                          </div>
                          <p className="ai-proposal-conflict-desc">
                            {getDisplayConflict(taskItem.conflictMessage)}
                          </p>
                        </div>
                      )}
                    </div>
                  ))}

                  {/* Master Confirmation or Action for multi-task */}
                  {isConfirmed ? (
                    <div className="ai-confirmed-box">
                      <div className="ai-confirmed-head">
                        <CheckCircle2 size={18} className="ai-confirmed-icon" />
                        <div>
                          <div className="ai-confirmed-title">
                            {isTeamMode
                              ? tr(`Đã thêm ${parsedTask.tasks.length} công việc vào bảng nhóm!`, `Added ${parsedTask.tasks.length} tasks to the team board!`)
                              : tr(`Đã lưu an toàn cả ${parsedTask.tasks.length} công việc vào lịch!`, `Saved all ${parsedTask.tasks.length} tasks to your calendar!`)}
                          </div>
                          <div className="ai-confirmed-sub">
                            {isTeamMode
                              ? tr('Các công việc đã hiển thị trên Bảng Kanban và Danh sách nhóm.', "The tasks are now on the team Kanban board and task list.")
                              : tr('Tất cả các công việc đã hiển thị trên bảng thời gian của bạn.', "All tasks are now on your calendar.")}
                          </div>
                        </div>
                      </div>

                      <div className="ai-confirmed-actions">
                        <button
                          type="button"
                          onClick={handleFinishTask}
                          className="ai-confirmed-done-btn"
                          title={tr("Xác nhận hoàn tất các công việc đã thêm vào lịch trình", "Finish adding tasks to the calendar")}
                        >
                          <Check size={15} />
                          <span>{tr("Hoàn tất", "Done")}</span>
                        </button>

                        <div className="ai-confirmed-secondary-row">
                          <button
                            type="button"
                            onClick={handleStartNewTask}
                            className="ai-confirm-secondary-btn"
                          >
                            <PlusCircle size={14} />
                            <span>{isTeamMode ? tr('Thêm công việc nhóm khác', "Add another team task") : tr('Lên lịch công việc khác', "Schedule another task")}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
                      <button
                        type="button"
                        className="ai-confirm-primary-btn"
                        onClick={() => handleConfirmSchedule(false)}
                        disabled={isSubmitting}
                      >
                        {isSubmitting ? (
                          <>
                            <Loader2 size={15} className="animate-spin" />
                            <span>{tr(`Đang lưu ${parsedTask.tasks.length} việc...`, `Saving ${parsedTask.tasks.length} tasks...`)}</span>
                          </>
                        ) : (
                          <span>{tr(`Xác nhận & thêm ${parsedTask.tasks.length} việc`, `Confirm and add ${parsedTask.tasks.length} tasks`)}</span>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={handleStartNewTask}
                        className="ai-text-link-btn"
                      >
                        {tr("Hủy bỏ đề xuất này", "Discard this suggestion")}
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                /* Single Details Card */
                <div className="ai-proposal-card">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                    <span className={`ai-proposal-cat-pill is-${(parsedTask.categoryType || 'WORK').toLowerCase()}`}>
                      {getCategoryLabel(parsedTask.categoryType)}
                    </span>
                    <span
                      className="ai-proposal-prio-pill"
                      style={{ color: getPriorityColor(parsedTask.priority) }}
                    >
                      {getPriorityLabel(parsedTask.priority)}
                    </span>
                  </div>

                  <div className="ai-proposal-title">{parsedTask.title}</div>

                  <div className="ai-proposal-meta">
                    <CalendarIcon size={14} style={{ color: 'var(--primary)', flexShrink: 0 }} />
                    <span style={{ fontWeight: 550 }}>{getDisplayDateLabel(parsedTask, pendingTeamIssues[0])}</span>
                  </div>

                  {!isTeamMode && (
                    <div className="ai-proposal-meta">
                      <Flag size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                      <span>{tr(`Thời lượng ước tính: ${parsedTask.estimatedDurationMinutes} phút`, `Estimated duration: ${parsedTask.estimatedDurationMinutes} min`)}</span>
                    </div>
                  )}

                  {getDisplayNote(parsedTask, pendingTeamIssues[0]) && (
                    <p className="ai-proposal-note" style={{ fontStyle: 'italic' }}>
                      💬 {getDisplayNote(parsedTask, pendingTeamIssues[0])}
                    </p>
                  )}

                  {/* Lưu ý ngoài giờ làm việc & giờ nghỉ (chỉ hiển thị cho lịch cá nhân) */}
                  {!isTeamMode && (() => {
                    const check = checkWorkHoursConstraint(parsedTask.startTime, parsedTask.endTime, parsedTask.categoryType);
                    if (!check.isOutsideWorkHours) return null;
                    return (
                      <div className="ai-offhours-notice">
                        <div className="ai-offhours-notice-head">
                          <Clock size={14} />
                          <span>{check.promptTitle}</span>
                        </div>
                        <p className="ai-offhours-notice-desc">
                          {check.reasonForLanguage(isEnglish)}
                        </p>
                      </div>
                    );
                  })()}

                  {/* Amber Conflict Warning */}
                  {parsedTask.hasConflict && (
                    <div className="ai-proposal-conflict-box">
                      <div className="ai-proposal-conflict-head">
                        <AlertTriangle size={15} />
                        <span>{tr("Khung giờ này đang bận", "This time slot is busy")}</span>
                      </div>
                      <p className="ai-proposal-conflict-desc">
                        {getDisplayConflict(parsedTask.conflictMessage)}
                      </p>
                    </div>
                  )}

                  {/* Hộp xác nhận khi tạo việc ngoài giờ nghỉ */}
                  {offHoursPendingConfirm && (
                    <div className="ai-offhours-confirm-box">
                      <div className="ai-offhours-confirm-head">
                        <Clock size={16} />
                        <span>{tr('Bạn có muốn tiếp tục lưu lịch vào khung giờ này không?', 'Do you want to save this task at the selected time anyway?')}</span>
                      </div>
                      <p className="ai-offhours-confirm-desc">
                        {offHoursPendingConfirm.reasonForLanguage(isEnglish) || tr('Lưu ý về khung giờ sinh hoạt và làm việc.', 'This time falls outside your usual schedule.')}
                      </p>
                      <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                        <button
                          type="button"
                          onClick={() => setOffHoursPendingConfirm(null)}
                          className="ai-confirm-secondary-btn"
                          style={{ flex: 1 }}
                        >
                          {tr("Hủy bỏ", "Cancel")}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleConfirmSchedule(offHoursPendingConfirm.useAlternative, true)}
                          className="ai-offhours-confirm-btn"
                        >
                          {tr("Tiếp tục lưu lịch", "Save anyway")}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* ── Action State: Once Confirmed ── */}
                  {isConfirmed ? (
                    <div className="ai-confirmed-box">
                      <div className="ai-confirmed-head">
                        <CheckCircle2 size={18} className="ai-confirmed-icon" />
                        <div>
                          <div className="ai-confirmed-title">
                            {isTeamMode ? tr('Đã thêm vào bảng công việc nhóm!', "Added to the team board!") : tr('Đã lưu an toàn vào lịch!', "Saved to your calendar!")}
                          </div>
                          <div className="ai-confirmed-sub">
                            {isTeamMode
                              ? tr('Công việc đã hiển thị trên Bảng Kanban và Danh sách nhóm.', "The task is now on the team Kanban board and task list.")
                              : tr('Công việc đã hiển thị trên bảng thời gian của bạn.', "The task is now on your calendar.")}
                          </div>
                        </div>
                      </div>

                      <div className="ai-confirmed-actions">
                        <button
                          type="button"
                          onClick={handleFinishTask}
                          className="ai-confirmed-done-btn"
                          title={isTeamMode ? tr('Hoàn tất thêm công việc vào nhóm', "Finish adding task to the team") : tr('Xác nhận hoàn tất công việc đã thêm vào lịch trình', "Finish adding task to the calendar")}
                        >
                          <Check size={15} />
                          <span>{tr("Hoàn tất", "Done")}</span>
                        </button>

                        <div className="ai-confirmed-secondary-row">
                          {!isTeamMode && (
                            <button
                              type="button"
                              onClick={handleEditCreatedTask}
                              className="ai-confirm-secondary-btn"
                              title={tr("Chỉnh sửa công việc này nếu cần thay đổi (không tạo trùng lặp)", "Edit this task without creating a duplicate")}
                            >
                              <Edit3 size={13} style={{ color: 'var(--primary)' }} />
                              <span>{tr("Sửa lịch trình", "Edit schedule")}</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={handleStartNewTask}
                            className="ai-confirm-secondary-btn"
                            title={tr("Nhập công việc khác", "Enter another task")}
                          >
                            <PlusCircle size={13} />
                            <span>{tr("Tạo việc khác", "Create another task")}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : !offHoursPendingConfirm ? (
                    /* ── Action State: Not Confirmed Yet ── */
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 6 }}>
                      {parsedTask.hasConflict ? (
                        <>
                          {/* Nút chính ưu tiên: Tự động chuyển sang giờ trống tiếp theo */}
                          {parsedTask.suggestedAlternativeStartTime && (
                            <button
                              type="button"
                              onClick={() => handleConfirmSchedule(true)}
                              disabled={isSubmitting}
                              className="ai-confirm-primary-btn"
                            >
                              {isSubmitting ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
                              <span>{tr("Chuyển sang giờ trống (", "Move to an open slot (")}{parsedTask.suggestedAlternativeStartTime.substring(11, 16)}–{parsedTask.suggestedAlternativeEndTime?.substring(11, 16)})</span>
                            </button>
                          )}

                          {/* Nút phụ: Giữ nguyên giờ trùng */}
                          <button
                            type="button"
                            onClick={() => handleConfirmSchedule(false)}
                            disabled={isSubmitting}
                            className="ai-conflict-keep-btn"
                          >
                            <span>{tr("Vẫn giữ giờ này (", "Keep this time (")}{parsedTask.startTime.substring(11, 16)}–{parsedTask.endTime.substring(11, 16)})</span>
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="ai-confirm-primary-btn"
                          onClick={() => handleConfirmSchedule(false)}
                          disabled={isSubmitting}
                        >
                          {isSubmitting ? (
                            <>
                              <Loader2 size={15} className="animate-spin" />
                              <span>{isTeamMode ? tr('Đang thêm vào nhóm...', "Adding to the team...") : tr('Đang lưu vào lịch...', "Saving to the calendar...")}</span>
                            </>
                          ) : (
                            <span>{isTeamMode ? tr('Xác nhận & thêm vào nhóm', "Confirm and add to team") : tr('Xác nhận & thêm vào lịch', "Confirm and add to calendar")}</span>
                          )}
                        </button>
                      )}

                      {/* Secondary Action: Edit before confirm (Personal schedule only) */}
                      {!isTeamMode && (
                        <button
                          type="button"
                          onClick={() => {
                            const now = new Date();
                            const defaultDateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
                            const datePart = parsedTask.startTime ? parsedTask.startTime.substring(0, 10) : defaultDateStr;
                            const startH = parsedTask.startTime ? parsedTask.startTime.substring(11, 16) : '15:00';
                            const endH = parsedTask.endTime ? parsedTask.endTime.substring(11, 16) : '16:30';

                            onEditTaskDetails({
                              id: undefined,
                              title: parsedTask.title,
                              date: datePart,
                              startTime: startH,
                              endTime: endH,
                              priority: parsedTask.priority,
                              categoryType: parsedTask.categoryType,
                              estimatedDurationMinutes: parsedTask.estimatedDurationMinutes,
                            });
                            setParsedTask(null);
                            setInputText('');
                          }}
                          className="ai-text-link-btn is-primary"
                        >
                          {tr("Chỉnh sửa chi tiết trước khi lưu", "Edit details before saving")}
                        </button>
                      )}
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          )
        )}

        {/* ── Suggestions Section (Personal mode only — NO schedule suggestions in Team mode) ── */}
        {!isTeamMode && (
          <div className="ai-suggestions">
            <div className="ai-suggestions-title">{tr("Bạn cũng có thể thử", "You can also try")}</div>
            <div className="ai-suggestions-grid">
              <button
                type="button"
                className="ai-suggest-item"
                onClick={() => {
                  const prompt = tr('Sắp xếp cho tôi 2 tiếng đọc sách vào sáng mai lúc 8h', "Schedule two hours of reading tomorrow at 8 AM");
                  setInputText(prompt);
                  executeAiParse(prompt);
                }}
              >
                <BookOpen size={15} className="ai-suggest-icon" />
                <span className="ai-suggest-text">{tr("Sắp xếp 2 tiếng đọc sách sáng mai 8h", "Read for two hours tomorrow at 8 AM")}</span>
                <ExternalLink size={13} className="ai-suggest-arrow" />
              </button>

              <button
                type="button"
                className="ai-suggest-item"
                onClick={() => {
                  const prompt = tr('Nhắc tôi chạy bộ 45 phút vào 6h sáng thứ 2 tuần sau', "Remind me to run for 45 minutes next Monday at 6 AM");
                  setInputText(prompt);
                  executeAiParse(prompt);
                }}
              >
                <Sparkles size={15} className="ai-suggest-icon" />
                <span className="ai-suggest-text">{tr("Nhắc chạy bộ 45 phút vào 6h sáng thứ 2", "Run for 45 minutes on Monday at 6 AM")}</span>
                <ExternalLink size={13} className="ai-suggest-arrow" />
              </button>

              <button
                type="button"
                className="ai-suggest-item"
                onClick={() => {
                  const prompt = tr('Hãy lặp cho tôi một lịch Tiếng Anh 2 vào lúc 1h đến 2h30p khoảng 1tiếng rưỡi chiều ngày hôm sau thứ 7', "Schedule a recurring English 2 class on Saturday from 1 PM to 2:30 PM");
                  setInputText(prompt);
                  executeAiParse(prompt);
                }}
              >
                <BookOpen size={15} className="ai-suggest-icon" />
                <span className="ai-suggest-text">{tr("Lịch Tiếng Anh 1h đến 2h30 chiều", "English class from 1 PM to 2:30 PM")}</span>
                <ExternalLink size={13} className="ai-suggest-arrow" />
              </button>
              <button
                type="button"
                className="ai-suggest-item"
                onClick={() => void handleSummarizeAllNotes()}
              >
                <StickyNote size={15} className="ai-suggest-icon" />
                <span className="ai-suggest-text">{tr("Tổng hợp ghi chú cá nhân của tôi", "Summarize my personal notes")}</span>
                <ExternalLink size={13} className="ai-suggest-arrow" />
              </button>
            </div>
          </div>
        )}
      </div>
        </div>
      )}

      {/* ── AI Workspace Privacy Permission Modal ── */}
      {shouldRenderImagePreview && cachedImagePreview && createPortal(
        <div role="dialog" aria-modal="true" aria-label={tr("Xem ảnh đính kèm", "View attached image")} onClick={() => setActiveImagePreview(null)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 2147483000,
            background: 'rgba(8, 12, 22, 0.78)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
            cursor: 'zoom-out',
            animation: isClosingImagePreview ? 'modalBackdropFadeOut 0.18s ease-in forwards' : 'modalBackdropFadeIn 0.2s ease-out both',
            pointerEvents: isClosingImagePreview ? 'none' : 'auto',
          }}>
          <button type="button" aria-label={tr("Đóng ảnh xem trước", "Close image preview")} onClick={() => setActiveImagePreview(null)}
            style={{ position: 'absolute', top: 20, right: 20, width: 40, height: 40, border: '1px solid rgba(255,255,255,0.35)', borderRadius: '50%', background: 'rgba(15,23,42,0.72)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
            <X size={20} />
          </button>
          <img src={cachedImagePreview} alt={tr("Ảnh thời khóa biểu đã đính kèm", "Attached timetable image")} onClick={(event) => event.stopPropagation()}
            style={{
              maxWidth: 'min(92vw, 1200px)',
              maxHeight: '88vh',
              objectFit: 'contain',
              borderRadius: 8,
              boxShadow: '0 16px 64px rgba(0,0,0,0.45)',
              cursor: 'default',
              animation: isClosingImagePreview ? 'modalSlideDown 0.18s cubic-bezier(0.4, 0, 1, 1) forwards' : 'modalSlideUp 0.22s cubic-bezier(0.16, 1, 0.3, 1) both',
            }} />
        </div>,
        document.body
      )}
      <AiPrivacyModal
        isOpen={showPrivacyModal}
        onClose={() => setShowPrivacyModal(false)}
        scope={scope}
        workspaces={workspaces}
        activeWorkspace={activeWorkspace || null}
        teamWorkspaces={teamWorkspaces}
        activeTeamWorkspace={teamWorkspace}
        onTeamWorkspaceUpdated={(updated) => {
          if (teamWorkspace && updated.id === teamWorkspace.id) {
            setTeamAiAllowedLocal(updated.aiAllowed !== false);
          }
          onTeamWorkspaceUpdated?.(updated);
        }}
        onShowToast={onShowToast}
      />
      <KhungGioModal
        isOpen={isPeriodModalOpen}
        onClose={() => setIsPeriodModalOpen(false)}
        onShowToast={onShowToast}
      />
    </aside>
  );
}
