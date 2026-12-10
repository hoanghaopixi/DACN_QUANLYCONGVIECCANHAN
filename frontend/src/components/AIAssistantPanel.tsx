import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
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
  teamWorkspaces = [],
  onTeamWorkspaceUpdated,
  activeWorkspace,
  onShowToast,
  onImportApplied,
  width = 268,
  onResetWidth: _onResetWidth,
  isCollapsed = false,
  onToggleCollapse,
}: AIAssistantPanelProps) {
  const isTeamMode = scope === 'TEAM';
  const [inputText, setInputText] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [speechError, setSpeechError] = useState<string | null>(null);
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
      onShowToast?.('Chỉ Trưởng nhóm hoặc Phó nhóm mới có thể thay đổi quyền AI của nhóm.');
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
          ? `Đã mở quyền Trợ lý AI cho nhóm "${teamWorkspace.name}".`
          : `Đã khóa quyền Trợ lý AI đối với nhóm "${teamWorkspace.name}".`
      );
    } catch {
      setTeamAiAllowedLocal(!next);
      onShowToast?.('Không thể cập nhật quyền AI của nhóm lúc này.');
    } finally {
      setIsUnlockingAi(false);
    }
  };

  // AI response state
  const [parsedTask, setParsedTask] = useState<AiParseTaskResponse | null>(null);
  const [pendingTeamIssues, setPendingTeamIssues] = useState<TeamAiProposedIssue[]>([]);
  const [noteSummary, setNoteSummary] = useState<AiNoteSummaryResponse | null>(null);
  const [noteSummaryOpen, setNoteSummaryOpen] = useState(false);
  const { shouldRender: showNoteSummary, isClosing: isClosingNoteSummary } = useModalAnimation(
    noteSummaryOpen && Boolean(noteSummary),
    200
  );
  const [isLoading, setIsLoading] = useState(false);
  const [thinkingStep, setThinkingStep] = useState(0); // 0, 1, 2
  const [apiError, setApiError] = useState<string | null>(null);
  const [isConfirmed, setIsConfirmed] = useState(false);
  const [createdTask, setCreatedTask] = useState<{ id: number; title: string } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [offHoursPendingConfirm, setOffHoursPendingConfirm] = useState<{
    useAlternative: boolean;
    reason: string;
    promptMessage: string;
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
  const [justCompletedToast, setJustCompletedToast] = useState<string | null>(null);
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
  const [scheduleImportError, setScheduleImportError] = useState<string | null>(null);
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
      setScheduleImportError('Mỗi lần có thể đính kèm tối đa 5 tệp.');
      return;
    }
    if (combined.some((file) => file.size > 10 * 1024 * 1024)) {
      setScheduleImportError('Mỗi tệp không được vượt quá 10 MB.');
      return;
    }
    if (combined.reduce((sum, file) => sum + file.size, 0) > 20 * 1024 * 1024) {
      setScheduleImportError('Tổng dung lượng tệp không được vượt quá 20 MB.');
      return;
    }
    const multimodalCount = combined.filter(isMultimodalAttachment).length;
    if (multimodalCount !== combined.length && combined.length > 1) {
      setScheduleImportError('Có thể ghép nhiều ảnh/PDF, hoặc đính kèm một tệp DOCX/XLSX/TXT riêng.');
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
            onShowToast?.('⚠️ Giờ kết thúc phải lớn hơn giờ bắt đầu.');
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
      title: 'Môn học mới',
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
          sourceName: 'Thủ công',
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
        setScheduleImportError('Hãy tạo hoặc tham gia một không gian nhóm trước khi phân tích tệp.');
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
            onShowToast?.(`Đã tự động thêm ${preview.entries.length} công việc vào nhóm "${teamWorkspace.name}".`);
            return;
          } catch (autoErr: any) {
            console.error('Lỗi khi tự động thêm việc nhóm từ tệp:', autoErr);
            setScheduleImportError(formatApiErrorMessage(autoErr, 'Không thể tự động thêm công việc vào nhóm.'));
          } finally {
            setScheduleApplyLoading(false);
          }
        }
      } catch (error: any) {
        setScheduleImportError(error?.response?.data?.message || 'Không thể phân tích tệp. Hãy thử ảnh rõ hơn hoặc tệp khác.');
      } finally {
        setScheduleImportLoading(false);
      }
      return;
    }

    if (!isCurrentWsAllowed) return;
    const targetWorkspaceId = activeWorkspace?.id ?? workspaces[0]?.id;
    if (!targetWorkspaceId) {
      setScheduleImportError('Tài khoản chưa có không gian làm việc để lưu lịch.');
      return;
    }
    if (!aiPrivacyService.isWorkspaceAllowed(targetWorkspaceId, workspaces)) {
      setScheduleImportError('Không gian làm việc đích đang khóa quyền với AI.');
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
            onShowToast?.(`Đã tự động thêm thành công ${result.imported} lịch vào lịch trình.`);
            return;
          } catch (autoErr: any) {
            console.error('Lỗi khi tự động áp dụng lịch:', autoErr);
            setScheduleImportError(
              formatApiErrorMessage(autoErr, 'Không thể tự động áp dụng lịch trình. Vui lòng xem lại và xác nhận thủ công.')
            );
          } finally {
            setScheduleApplyLoading(false);
          }
        }
      }
    } catch (error: any) {
      setScheduleImportError(error?.response?.data?.message || 'Không thể phân tích tệp. Hãy thử ảnh rõ hơn hoặc tệp khác.');
    } finally {
      setScheduleImportLoading(false);
    }
  };

  const applySchedulePreview = async () => {
    if (!schedulePreview || scheduleApplyLoading) return;
    if (isTeamMode) {
      if (!teamWorkspace) {
        setScheduleImportError('Hãy chọn không gian nhóm để lưu công việc.');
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
        onShowToast?.(`Đã thêm ${toImport.length} công việc vào nhóm "${teamWorkspace.name}".`);
      } catch (error: any) {
        setScheduleImportError(formatApiErrorMessage(error, 'Không thể thêm công việc vào nhóm.'));
      } finally {
        setScheduleApplyLoading(false);
      }
      return;
    }

    const workspaceId = activeWorkspace?.id ?? workspaces[0]?.id;
    if (!workspaceId) {
      setScheduleImportError('Tài khoản chưa có không gian làm việc để lưu lịch.');
      return;
    }
    if (!aiPrivacyService.isWorkspaceAllowed(workspaceId, workspaces)) {
      setScheduleImportError('Không gian làm việc đích đang khóa quyền với AI.');
      return;
    }
    const invalidImportEntry = schedulePreview.entries.find((entry) => {
      const action = scheduleActions[entry.key] || (entry.conflicts.length ? 'SKIP' : 'IMPORT');
      if (action === 'SKIP') return false;
      return new Date(entry.endTime).getTime() <= new Date(entry.startTime).getTime();
    });
    if (invalidImportEntry) {
      setScheduleImportError(`Lịch "${invalidImportEntry.title}" có giờ kết thúc phải lớn hơn giờ bắt đầu.`);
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
      onShowToast?.(`Đã nhập ${result.imported} lịch; bỏ qua ${result.skipped}, dời ${result.movedExisting} lịch cũ.`);
    } catch (error: any) {
      setScheduleImportError(error?.response?.data?.message || 'Không thể lưu bản nhập. Hãy phân tích lại để cập nhật xung đột.');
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
      recognition.lang = 'vi-VN'; // Vietnamese voice recognition

      recognition.onstart = () => {
        setIsListening(true);
        setSpeechError(null);
        latestTranscriptRef.current = '';
      };

      recognition.onresult = (event: any) => {
        let transcript = Array.from(event.results)
          .map((res: any) => res[0].transcript)
          .join('');
        transcript = convertSpokenWordsToNumbers(transcript);
        latestTranscriptRef.current = transcript;
        setInputText(transcript);
      };

      recognition.onerror = (event: any) => {
        console.warn('Speech recognition error:', event.error);
        setIsListening(false);
        if (event.error === 'not-allowed') {
          setSpeechError('Vui lòng nhấp vào biểu tượng 🔒 hoặc 🎙️ trên thanh địa chỉ trình duyệt để Cho phép (Allow) Microphone.');
        } else if (event.error === 'no-speech') {
          setSpeechError('Chưa phát hiện giọng nói. Vui lòng thử lại và nói rõ hơn.');
        } else {
          setSpeechError(`Lỗi mic (${event.error}). Bạn có thể gõ chữ trực tiếp.`);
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
      setApiError('Hãy tạo hoặc tham gia một không gian nhóm trước khi dùng Trợ lý AI đội nhóm.');
      return;
    }

    if (isTeamMode && teamWorkspace && !isCurrentWsAllowed) {
      setIsLoading(false);
      setApiError(`Trợ lý AI đang bị khóa đối với không gian nhóm "${teamWorkspace.name}".`);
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
        validationMessage: `🔒 Quyền riêng tư: Không gian "${activeWorkspace.name}" đang được đặt chế độ bảo mật riêng tư. AI không có quyền đọc dữ liệu, phân tích hay lên lịch trong không gian này để bảo vệ bí mật công việc cá nhân. Nhấp vào nút "Quyền AI" ở góc trên để mở khóa nếu cần.`,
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
        setApiError(formatApiErrorMessage(err, 'Không thể tổng hợp ghi chú lúc này.'));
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
            const noteParts = [
              p.description || '',
              p.suggestedAssigneeName
                ? `Gợi ý phụ trách: ${p.suggestedAssigneeName}${p.assigneeReason ? ` (${p.assigneeReason})` : ''}`
                : '',
            ].filter(Boolean);
            return {
              title: p.title,
              description: p.description || undefined,
              categoryType: 'WORK',
              startTime: '',
              endTime: '',
              estimatedDurationMinutes: 60,
              priority: p.priority || 'MEDIUM',
              isFixedTime: false,
              formattedDateLabel: p.dueDate ? `Hạn: ${p.dueDate}` : (p.suggestedAssigneeName ? `Gợi ý: ${p.suggestedAssigneeName}` : 'Công việc nhóm'),
              note: noteParts.join(' · '),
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
              setApiError(formatApiErrorMessage(scheduleErr, 'Không thể tự động thêm công việc vào nhóm.'));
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
          setApiError(formatApiErrorMessage(scheduleErr, 'Không thể tự động thêm vào lịch trình. Vui lòng thử lại.'));
        } finally {
          setIsSubmitting(false);
        }
      }
    } catch (err: any) {
      console.error('Lỗi phân tích AI:', err);
      setApiError(formatApiErrorMessage(err, 'Không thể kết nối đến Trợ lý AI. Vui lòng thử lại.'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleSummarizeAllNotes = async () => {
    if (isLoading) return;
    if (!isCurrentWsAllowed && activeWorkspace) {
      setParsedTask(null);
      setNoteSummaryOpen(false);
      setApiError(`Không gian "${activeWorkspace.name}" đang khóa quyền AI. Nhấn "Quyền AI" để mở khóa.`);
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
      setApiError(formatApiErrorMessage(err, 'Không thể tổng hợp ghi chú lúc này.'));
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
          recognitionRef.current.start();
        } catch (e) {
          recognitionRef.current.stop();
          setTimeout(() => recognitionRef.current?.start(), 150);
        }
      } else {
        setIsListening(true);
        setSpeechError('Trình duyệt chưa hỗ trợ Web Speech trực tiếp. Đang giả lập ghi âm...');
        setTimeout(() => {
          const sample = 'Nhắc tôi tập thể dục 30 phút vào tối nay lúc 7h';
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
        setApiError(formatApiErrorMessage(e, 'Không thể thêm công việc vào nhóm. Vui lòng thử lại.'));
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
        setApiError(formatApiErrorMessage(e, 'Không thể thêm các công việc vào lịch. Vui lòng thử lại.'));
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
          reason: val.reason || 'Lưu ý về khung giờ sinh hoạt và làm việc.',
          promptMessage: val.promptMessage || 'Bạn có muốn tiếp tục lưu lịch vào khung giờ này không?',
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
      setApiError(formatApiErrorMessage(e, 'Không thể thêm công việc vào lịch. Vui lòng thử lại.'));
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
        onShowToast?.('Không thể lưu cài đặt tự động thêm lịch. Vui lòng thử lại.');
      }
    }
  };

  const handleFinishTask = () => {
    const taskCount = (parsedTask?.tasks && parsedTask.tasks.length > 0) ? parsedTask.tasks.length : 1;
    const msg = isTeamMode
      ? (taskCount > 1
          ? `Đã thêm ${taskCount} công việc vào bảng đội nhóm!`
          : 'Đã thêm công việc vào bảng đội nhóm!')
      : (taskCount > 1
          ? `Đã xác nhận hoàn tất ${taskCount} công việc trong lịch trình!`
          : 'Đã xác nhận hoàn tất thêm công việc vào lịch trình!');
    setJustCompletedToast(msg);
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

  const getPriorityLabel = (pri?: string) => {
    switch (pri) {
      case 'URGENT': return 'Khẩn cấp';
      case 'HIGH': return 'Cao';
      case 'LOW': return 'Thấp';
      default: return 'Trung bình';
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
      case 'STUDY': return 'HỌC TẬP';
      case 'HEALTH': return 'SỨC KHỎE';
      case 'ENTERTAINMENT': return 'GIẢI TRÍ';
      case 'WORK':
      default: return 'CÔNG VIỆC';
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
        ? 'Trợ lý AI'
        : 'Trợ lý SmartTask';
  const autoToggleText =
    effectiveWidth < 230
      ? 'Tự lưu lịch'
      : effectiveWidth < 285
        ? 'Tự động lưu lịch'
        : 'Tự động thêm vào lịch không cần xác nhận';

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
            title="Mở rộng Trợ lý AI (Click để mở)"
            aria-label="Mở rộng Trợ lý AI"
          >
            <PanelRightOpen size={20} />
          </button>

          {/* Icon Sparkles kích hoạt mở AI */}
          <button
            type="button"
            className="ai-collapsed-icon-btn"
            onClick={onToggleCollapse}
            title="Trợ lý SmartTask AI - Click để mở"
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
            title="Nhập giọng nói - Mở Trợ lý AI"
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
            title={isTeamMode ? 'Quản lý quyền AI truy cập Đội nhóm' : 'Quản lý quyền AI truy cập Không gian làm việc'}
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
            title={isTeamMode ? (teamWorkspace ? `Trợ lý AI Nhóm · ${teamWorkspace.name}` : 'Trợ lý AI Đội nhóm') : 'Trợ lý SmartTask'}
          >
            {isTeamMode
              ? (teamWorkspace ? `AI · ${teamWorkspace.projectKey}` : 'AI Đội nhóm')
              : headerTitle}
          </h3>
        </div>
        <div className="ai-header-actions">
          {onToggleCollapse && (
            <button
              type="button"
              className="ai-panel-collapse-btn"
              onClick={onToggleCollapse}
              title="Thu gọn Trợ lý AI"
              aria-label="Thu gọn Trợ lý AI"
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
                ? `Quản lý quyền AI đội nhóm (${teamWorkspaces.filter((w) => (w.id === teamWorkspace?.id ? teamAiAllowedLocal : w.aiAllowed !== false)).length}/${teamWorkspaces.length || 1} nhóm được phép)`
                : `Quản lý quyền AI (${allowedWorkspaceIds.length}/${workspaces.length || 1} không gian được phép)`
            }
          >
            {isCurrentWsAllowed ? <ShieldCheck size={14} /> : <ShieldAlert size={14} />}
            <span className="ai-privacy-badge-text">
              {isCurrentWsAllowed
                ? isTeamMode
                  ? `${teamWorkspaces.filter((w) => (w.id === teamWorkspace?.id ? teamAiAllowedLocal : w.aiAllowed !== false)).length}/${teamWorkspaces.length || 1}`
                  : `${allowedWorkspaceIds.length}/${workspaces.length || 1}`
                : 'Đã khóa'}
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
                  Không gian "{isTeamMode ? teamWorkspace?.name : activeWorkspace?.name}" đã khóa quyền với AI
                </strong>
                {isTeamMode
                  ? 'Trợ lý AI không được phép đọc công việc hoặc tạo đầu việc trong nhóm này.'
                  : 'AI không được phép đọc dữ liệu hoặc lên lịch trong không gian này.'}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="ai-mini-btn"
                onClick={() => setShowPrivacyModal(true)}
              >
                Cài đặt quyền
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
                      onShowToast?.(`Đã cấp quyền AI cho không gian "${activeWorkspace.name}"!`);
                    } catch {
                      onShowToast?.('Không thể cập nhật quyền AI lúc này. Vui lòng thử lại.');
                    } finally {
                      setIsUnlockingAi(false);
                    }
                  }}
                >
                  {isUnlockingAi ? 'Đang mở...' : 'Mở quyền cho AI'}
                </button>
              )}
            </div>
          </div>
        )}

        {/* ── Just Completed Toast ── */}
        {justCompletedToast && (
          <div className="ai-alert-box is-success">
            <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
            <span>{justCompletedToast}</span>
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
                  ? 'Đang bật tự động thêm công việc vào nhóm'
                  : 'Bật tự động thêm công việc vào nhóm không cần xác nhận'
                : autoSchedule
                  ? 'Đang bật tự động thêm vào lịch'
                  : 'Bật tự động thêm vào lịch mà không cần xác nhận'
            }
          >
            {isTeamMode
              ? (isUltraCompact ? 'Tự động thêm vào nhóm' : 'Tự động thêm vào nhóm không cần xác nhận')
              : autoToggleText}
          </div>

          <button
            id="auto-schedule-toggle"
            type="button"
            role="switch"
            aria-checked={effectiveAutoAdd}
            className={`ai-switch ${effectiveAutoAdd ? 'is-on' : ''}`}
            onClick={() =>
              isTeamMode
                ? handleToggleTeamAutoAdd(!teamAutoAdd)
                : handleToggleAutoSchedule(!autoSchedule)
            }
            title={
              isTeamMode
                ? teamAutoAdd
                  ? 'Đang bật tự động thêm công việc vào nhóm'
                  : 'Bật tự động thêm công việc vào nhóm không cần xác nhận'
                : autoSchedule
                  ? 'Đang bật tự động thêm vào lịch'
                  : 'Bật tự động thêm vào lịch mà không cần xác nhận'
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
                      ? `Mô tả công việc cho nhóm ${teamWorkspace.projectKey}...`
                      : 'Tạo hoặc tham gia nhóm để dùng AI đội nhóm...'
                    : scheduleFiles.length > 0
                      ? 'Ghi chú thêm cho AI (vd: Thiệp cưới, lịch học...)'
                      : isUltraCompact
                        ? 'Nhập hoặc nói công việc...'
                        : 'Nói hoặc gõ công việc cần làm... (VD: Đọc sách sáng mai 8h)'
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
                  title="Xóa nhanh"
                  aria-label="Xóa nhanh nội dung"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            {isListening && (
              <div className="ai-alert-box is-danger" style={{ flexDirection: 'row', alignItems: 'center', padding: '6px 9px' }}>
                <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#DC2626', animation: 'pulse-mic 1s infinite', flexShrink: 0 }} />
                <span style={{ flex: 1, fontSize: '0.74rem' }}>Đang lắng nghe tiếng Việt...</span>
                <button
                  type="button"
                  onClick={toggleListening}
                  className="ai-mini-btn"
                  style={{ background: '#DC2626', color: '#fff', borderColor: '#DC2626' }}
                >
                  Dừng
                </button>
              </div>
            )}

            {speechError && (
              <div className="ai-alert-box is-danger" style={{ flexDirection: 'row', alignItems: 'center', padding: '6px 9px' }}>
                <span style={{ flex: 1, fontSize: '0.73rem' }}>{speechError}</span>
                <button
                  type="button"
                  onClick={() => setSpeechError(null)}
                  style={{ color: 'inherit', cursor: 'pointer', padding: 2 }}
                  aria-label="Đóng thông báo"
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
                  aria-label="Chọn tệp hoặc ảnh"
                  title="Tải ảnh / tệp: Kế hoạch, Ghi chép, Bảng công việc (PNG, JPG, PDF, XLSX, DOCX)"
                >
                  <Upload size={15} />
                </button>

                <button
                  type="button"
                  onClick={toggleListening}
                  disabled={isTeamMode && !teamWorkspace}
                  className={`ai-tool-btn ${isListening ? 'is-recording' : ''}`}
                  title={isListening ? 'Nhấn để dừng thu âm' : 'Nhập bằng giọng nói tiếng Việt'}
                  aria-label="Nhập giọng nói"
                >
                  {isListening ? <MicOff size={15} /> : <Mic size={15} />}
                </button>
              </div>

              <button
                type="button"
                className="ai-send-btn"
                onClick={handleSend}
                disabled={isLoading || scheduleImportLoading || scheduleApplyLoading || (!inputText.trim() && !scheduleFiles.length) || (!!scheduleFiles.length && !isCurrentWsAllowed)}
                title={scheduleFiles.length ? 'Phân tích thời khóa biểu / tệp đính kèm' : 'Phân tích và lập lịch'}
              >
                {isLoading || scheduleImportLoading ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <ArrowUp size={15} strokeWidth={2.4} />
                )}
                <span className="ai-send-label">
                  {scheduleImportLoading ? 'Đang xử lý' : isLoading ? 'Đang gửi' : scheduleFiles.length ? 'Phân tích' : 'Gửi'}
                </span>
              </button>
            </div>

            {!!scheduleFiles.length && (
              <>
                <div className="ai-ocr-note">
                  <Sparkles size={13} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>
                    <strong>Trích xuất lịch:</strong> Hỗ trợ ảnh chụp, thiệp mời, PDF và bảng thời khóa biểu.
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, overflowX: 'auto', padding: '2px 0', maxWidth: '100%' }}>
                  {scheduleFiles.map((file, index) => {
                    const preview = scheduleImagePreviews.find((item) => item.file === file);
                    return (
                      <div key={`${file.name}-${index}`} style={{ position: 'relative', width: 52, height: 52, flex: '0 0 52px' }}>
                        {preview ? (
                          <button type="button" onClick={() => setActiveImagePreview(preview.url)} aria-label={`Xem ảnh ${file.name}`} title="Bấm để xem ảnh lớn"
                            style={{ width: 52, height: 52, border: '1px solid var(--border)', borderRadius: 8, padding: 0, overflow: 'hidden', background: 'var(--surface)', cursor: 'zoom-in' }}>
                            <img src={preview.url} alt={`Ảnh đính kèm ${index + 1}`} style={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover' }} />
                          </button>
                        ) : (
                          <div title={file.name} style={{ width: 52, height: 52, border: '1px solid var(--border)', borderRadius: 8, background: 'var(--primary-bg)', color: 'var(--primary)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
                            <FileText size={18} />
                            <span style={{ maxWidth: 46, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: '0.56rem' }}>{file.name}</span>
                          </div>
                        )}
                        <button type="button" aria-label={`Bỏ tệp ${file.name}`} onClick={() => {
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
              <strong>Enter</strong> gửi
              {effectiveWidth >= 345 && (
                <span className="ai-hint-extra"> · <strong>Shift+Enter</strong> xuống dòng</span>
              )}
              {' '}· <strong>Ctrl+V</strong> dán ảnh
            </span>
            {inputText.trim() && <span className="ai-char-count">{inputText.trim().length} ký tự</span>}
          </div>
        </div>

        {(scheduleImportError || schedulePreview) && (
          <section className={`ai-preview-box ${scheduleImportError ? 'has-error' : ''}`}>
            {scheduleImportError && <div role="alert" style={{ color: 'var(--danger-text)', fontSize: '0.76rem', fontWeight: 550 }}>{scheduleImportError}</div>}
            {schedulePreview && <>
              <div className="ai-preview-head">
                <div style={{ minWidth: 0 }}>
                  <div style={{ color: 'var(--text)', fontSize: '0.8rem', fontWeight: 700 }}>
                    {schedulePreview.message} ({schedulePreview.entries.length} mục)
                  </div>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 2 }}>
                    Kiểm tra và chỉnh sửa trước khi lưu:
                  </div>
                </div>
                <div className="ai-preview-head-actions">
                  <button
                    type="button"
                    className="ai-mini-btn is-accent"
                    onClick={() => setIsPeriodModalOpen(true)}
                    title="Cài đặt khung giờ cố định và ghi chú cho AI"
                  >
                    <Clock size={12} /> Khung giờ
                  </button>
                  <button
                    type="button"
                    className="ai-mini-btn"
                    onClick={addManualEntry}
                    title="Thêm một mục lịch thủ công"
                  >
                    <Plus size={12} /> Thêm mục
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
                        placeholder="Tên môn học / công việc"
                        className="ai-entry-field"
                        style={{ flex: 1, fontWeight: 650 }}
                      />
                      <button
                        type="button"
                        onClick={() => removeEntry(entry.key)}
                        title="Xóa mục này"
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
                        ariaLabel={`Ngày cho ${entry.title || 'mục lịch'}`}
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
                      placeholder="Ghi chú (phòng học, địa điểm...)"
                      value={entry.note || ''}
                      onChange={(e) => updateEntryField(entry.key, 'note', e.target.value)}
                      className="ai-entry-field"
                    />

                    {entry.conflicts.length > 0 && (
                      <div className="ai-entry-conflict-note">
                        <strong>Trùng giờ:</strong> {entry.conflicts.map((c) => `${c.title} (${new Date(c.startTime).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}–${new Date(c.endTime).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })})`).join(', ')}
                      </div>
                    )}

                    <HoverSelect
                      aria-label={`Cách xử lý ${entry.title}`}
                      value={scheduleActions[entry.key] || (entry.conflicts.length ? 'SKIP' : 'IMPORT')}
                      onChange={(event) => setScheduleActions((prev) => ({ ...prev, [entry.key]: event.target.value as any }))}
                      className="ai-entry-select"
                    >
                      {entry.conflicts.length === 0 ? (
                        <option value="IMPORT">Nhập lịch này</option>
                      ) : (
                        <>
                          <option value="REPLACE">Thay thế lịch đang trùng</option>
                          <option value="MOVE_EXISTING">Dời lịch cũ sang giờ trống</option>
                        </>
                      )}
                      <option value="SKIP">Bỏ qua lịch này</option>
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
                {scheduleApplyLoading ? 'Đang lưu lịch…' : 'Xác nhận và áp dụng vào lịch trình'}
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
                  {thinkingStep === 0 && 'Đang phân tích câu lệnh...'}
                  {thinkingStep === 1 && 'Đang đối chiếu lịch tuần...'}
                  {thinkingStep === 2 && 'Đang hoàn thiện đề xuất...'}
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
                  {thinkingStep === 0 && 'Trích xuất nội dung, nhóm việc và khung giờ'}
                  {thinkingStep === 1 && 'Kiểm tra xung đột & chọn khung giờ phù hợp'}
                  {thinkingStep === 2 && 'Chuẩn bị thẻ xác nhận lịch trình'}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── Error Banner ── */}
        {apiError && !isLoading && (
          <div className="ai-alert-box is-danger">
            {apiError}
          </div>
        )}

        {/* ── AI Note Summary Card ── */}
        {showNoteSummary && noteSummary && !isLoading && (
          <section className={`ai-note-summary-card ${isClosingNoteSummary ? 'is-closing' : ''}`}>
            <div className="ai-note-summary-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, color: 'var(--primary)', fontSize: '0.82rem' }}>
                <StickyNote size={15} />
                <span>Tổng hợp {noteSummary.noteCount} ghi chú</span>
              </div>
              <button
                type="button"
                className="ai-mini-btn"
                onClick={() => setNoteSummaryOpen(false)}
                aria-label="Đóng tóm tắt ghi chú"
              >
                <X size={13} />
              </button>
            </div>
            <p className="ai-note-summary-text">{noteSummary.summary}</p>
            {noteSummary.skippedLockedCount > 0 && (
              <div className="ai-note-summary-privacy">
                Đã bỏ qua {noteSummary.skippedLockedCount} ghi chú đang khóa riêng tư.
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
                <div className="ai-note-summary-sub">Việc gợi ý từ ghi chú:</div>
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
                      <Plus size={11} /> Thêm lịch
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
                    ? 'Nội dung không phù hợp'
                    : isTeamMode
                      ? 'Trợ lý AI Đội nhóm'
                      : parsedTask.validationType === 'CHAT' || parsedTask.validationType === 'GREETING'
                        ? 'Trợ lý SmartTask AI'
                        : 'Chưa đủ thông tin công việc'}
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
                  {parsedTask.validationMessage ||
                    (isTeamMode
                      ? 'Mô tả công việc cần thêm vào nhóm hoặc yêu cầu đánh giá tiến độ thành viên.'
                      : parsedTask.validationType === 'CHAT' || parsedTask.validationType === 'GREETING'
                        ? 'Chào bạn! SmartTask AI rất vui được hỗ trợ bạn. Bạn có công việc gì cần lên lịch không?'
                        : 'Nội dung chưa đủ cụ thể để lên lịch trình. Vui lòng nhập việc cần làm kèm thời gian bạn nhé.')}
                </p>

                {/* Sample quick-pick chips — CHỈ hiển thị ở chế độ Cá nhân, không hiển thị trong Đội nhóm */}
                {!isTeamMode && parsedTask.validationType !== 'INAPPROPRIATE' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 2 }}>
                    <div className="ai-val-sample-hint">
                      Thử bấm chọn mẫu để SmartTask lên lịch ngay:
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {[
                        { text: 'Học tiếng Anh 1 tiếng lúc 20h tối mai', icon: '📚' },
                        { text: 'Chạy bộ 30 phút vào 6h sáng mai', icon: '🏃' },
                        { text: 'Họp nhóm đồ án lúc 9h sáng thứ 6', icon: '💻' },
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
                          <span className="ai-val-sample-arrow">Lên lịch →</span>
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
                        ? `Đề xuất ${parsedTask.tasks.length} công việc nhóm`
                        : 'Đề xuất công việc nhóm')
                    : (parsedTask.tasks && parsedTask.tasks.length > 1
                        ? `Đề xuất ${parsedTask.tasks.length} lịch trình`
                        : 'Đề xuất lịch trình')}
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
                        <span style={{ fontWeight: 550 }}>{taskItem.formattedDateLabel}</span>
                      </div>

                      {!isTeamMode && (
                        <div className="ai-proposal-meta">
                          <Flag size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                          <span>Thời lượng ước tính: {taskItem.estimatedDurationMinutes} phút</span>
                        </div>
                      )}

                      {taskItem.note && (
                        <p className="ai-proposal-note" style={{ fontStyle: 'italic' }}>
                          💬 {taskItem.note}
                        </p>
                      )}

                      {/* Conflict warning for individual task */}
                      {taskItem.hasConflict && (
                        <div className="ai-proposal-conflict-box">
                          <div className="ai-proposal-conflict-head">
                            <AlertTriangle size={14} />
                            <span>Khung giờ này đang bận</span>
                          </div>
                          <p className="ai-proposal-conflict-desc">
                            {taskItem.conflictMessage}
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
                              ? `Đã thêm ${parsedTask.tasks.length} công việc vào bảng nhóm!`
                              : `Đã lưu an toàn cả ${parsedTask.tasks.length} công việc vào lịch!`}
                          </div>
                          <div className="ai-confirmed-sub">
                            {isTeamMode
                              ? 'Các công việc đã hiển thị trên Bảng Kanban và Danh sách nhóm.'
                              : 'Tất cả các công việc đã hiển thị trên bảng thời gian của bạn.'}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          onClick={handleFinishTask}
                          className="ai-confirmed-done-btn"
                          title="Xác nhận hoàn tất các công việc đã thêm vào lịch trình"
                        >
                          <Check size={15} />
                          <span>Hoàn tất</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleStartNewTask}
                          className="ai-confirm-primary-btn"
                        >
                          <PlusCircle size={14} />
                          <span>{isTeamMode ? 'Thêm công việc nhóm khác' : 'Lên lịch công việc khác'}</span>
                        </button>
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
                            <span>Đang lưu {parsedTask.tasks.length} việc...</span>
                          </>
                        ) : (
                          <span>Xác nhận & thêm {parsedTask.tasks.length} việc</span>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={handleStartNewTask}
                        className="ai-text-link-btn"
                      >
                        Hủy bỏ đề xuất này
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
                    <span style={{ fontWeight: 550 }}>{parsedTask.formattedDateLabel}</span>
                  </div>

                  {!isTeamMode && (
                    <div className="ai-proposal-meta">
                      <Flag size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                      <span>Thời lượng ước tính: {parsedTask.estimatedDurationMinutes} phút</span>
                    </div>
                  )}

                  {parsedTask.note && (
                    <p className="ai-proposal-note" style={{ fontStyle: 'italic' }}>
                      💬 {parsedTask.note}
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
                          {check.reason}
                        </p>
                      </div>
                    );
                  })()}

                  {/* Amber Conflict Warning */}
                  {parsedTask.hasConflict && (
                    <div className="ai-proposal-conflict-box">
                      <div className="ai-proposal-conflict-head">
                        <AlertTriangle size={15} />
                        <span>Khung giờ này đang bận</span>
                      </div>
                      <p className="ai-proposal-conflict-desc">
                        {parsedTask.conflictMessage}
                      </p>
                    </div>
                  )}

                  {/* Hộp xác nhận khi tạo việc ngoài giờ nghỉ */}
                  {offHoursPendingConfirm && (
                    <div className="ai-offhours-confirm-box">
                      <div className="ai-offhours-confirm-head">
                        <Clock size={16} />
                        <span>{offHoursPendingConfirm.promptMessage}</span>
                      </div>
                      <p className="ai-offhours-confirm-desc">
                        {offHoursPendingConfirm.reason}
                      </p>
                      <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                        <button
                          type="button"
                          onClick={() => setOffHoursPendingConfirm(null)}
                          className="ai-confirm-secondary-btn"
                          style={{ flex: 1 }}
                        >
                          Hủy bỏ
                        </button>
                        <button
                          type="button"
                          onClick={() => handleConfirmSchedule(offHoursPendingConfirm.useAlternative, true)}
                          className="ai-offhours-confirm-btn"
                        >
                          Tiếp tục lưu lịch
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
                            {isTeamMode ? 'Đã thêm vào bảng công việc nhóm!' : 'Đã lưu an toàn vào lịch!'}
                          </div>
                          <div className="ai-confirmed-sub">
                            {isTeamMode
                              ? 'Công việc đã hiển thị trên Bảng Kanban và Danh sách nhóm.'
                              : 'Công việc đã hiển thị trên bảng thời gian của bạn.'}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          onClick={handleFinishTask}
                          className="ai-confirmed-done-btn"
                          title={isTeamMode ? 'Hoàn tất thêm công việc vào nhóm' : 'Xác nhận hoàn tất công việc đã thêm vào lịch trình'}
                        >
                          <Check size={15} />
                          <span>Hoàn tất</span>
                        </button>

                        {!isTeamMode && (
                          <button
                            type="button"
                            onClick={handleEditCreatedTask}
                            className="ai-confirm-secondary-btn"
                            style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
                            title="Chỉnh sửa công việc này nếu cần thay đổi (không tạo trùng lặp)"
                          >
                            <Edit3 size={13} style={{ color: 'var(--primary)' }} />
                            <span>Sửa lịch trình</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={handleStartNewTask}
                          className="ai-confirm-secondary-btn"
                          style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
                          title="Nhập công việc khác"
                        >
                          <PlusCircle size={13} />
                          <span>Tạo việc khác</span>
                        </button>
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
                              <span>Chuyển sang giờ trống ({parsedTask.suggestedAlternativeStartTime.substring(11, 16)}–{parsedTask.suggestedAlternativeEndTime?.substring(11, 16)})</span>
                            </button>
                          )}

                          {/* Nút phụ: Giữ nguyên giờ trùng */}
                          <button
                            type="button"
                            onClick={() => handleConfirmSchedule(false)}
                            disabled={isSubmitting}
                            className="ai-conflict-keep-btn"
                          >
                            <span>Vẫn giữ giờ này ({parsedTask.startTime.substring(11, 16)}–{parsedTask.endTime.substring(11, 16)})</span>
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
                              <span>{isTeamMode ? 'Đang thêm vào nhóm...' : 'Đang lưu vào lịch...'}</span>
                            </>
                          ) : (
                            <span>{isTeamMode ? 'Xác nhận & thêm vào nhóm' : 'Xác nhận & thêm vào lịch'}</span>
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
                          Chỉnh sửa chi tiết trước khi lưu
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
            <div className="ai-suggestions-title">Bạn cũng có thể thử</div>
            <div className="ai-suggestions-grid">
              <button
                type="button"
                className="ai-suggest-item"
                onClick={() => {
                  const prompt = 'Sắp xếp cho tôi 2 tiếng đọc sách vào sáng mai lúc 8h';
                  setInputText(prompt);
                  executeAiParse(prompt);
                }}
              >
                <BookOpen size={15} className="ai-suggest-icon" />
                <span className="ai-suggest-text">Sắp xếp 2 tiếng đọc sách sáng mai 8h</span>
                <ExternalLink size={13} className="ai-suggest-arrow" />
              </button>

              <button
                type="button"
                className="ai-suggest-item"
                onClick={() => {
                  const prompt = 'Nhắc tôi chạy bộ 45 phút vào 6h sáng thứ 2 tuần sau';
                  setInputText(prompt);
                  executeAiParse(prompt);
                }}
              >
                <Sparkles size={15} className="ai-suggest-icon" />
                <span className="ai-suggest-text">Nhắc chạy bộ 45 phút vào 6h sáng thứ 2</span>
                <ExternalLink size={13} className="ai-suggest-arrow" />
              </button>

              <button
                type="button"
                className="ai-suggest-item"
                onClick={() => {
                  const prompt = 'Hãy lặp cho tôi một lịch Tiếng Anh 2 vào lúc 1h đến 2h30p khoảng 1tiếng rưỡi chiều ngày hôm sau thứ 7';
                  setInputText(prompt);
                  executeAiParse(prompt);
                }}
              >
                <BookOpen size={15} className="ai-suggest-icon" />
                <span className="ai-suggest-text">Lịch Tiếng Anh 1h đến 2h30 chiều</span>
                <ExternalLink size={13} className="ai-suggest-arrow" />
              </button>
              <button
                type="button"
                className="ai-suggest-item"
                onClick={() => void handleSummarizeAllNotes()}
              >
                <StickyNote size={15} className="ai-suggest-icon" />
                <span className="ai-suggest-text">Tổng hợp ghi chú cá nhân của tôi</span>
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
        <div role="dialog" aria-modal="true" aria-label="Xem ảnh đính kèm" onClick={() => setActiveImagePreview(null)}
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
          <button type="button" aria-label="Đóng ảnh xem trước" onClick={() => setActiveImagePreview(null)}
            style={{ position: 'absolute', top: 20, right: 20, width: 40, height: 40, border: '1px solid rgba(255,255,255,0.35)', borderRadius: '50%', background: 'rgba(15,23,42,0.72)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
            <X size={20} />
          </button>
          <img src={cachedImagePreview} alt="Ảnh thời khóa biểu đã đính kèm" onClick={(event) => event.stopPropagation()}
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
