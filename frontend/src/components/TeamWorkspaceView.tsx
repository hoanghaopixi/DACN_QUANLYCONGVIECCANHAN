import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Users, Plus, Search,
  CheckSquare, Bookmark, Bug, Video, Clock, ChevronLeft,
  ChevronRight, UserPlus, Trash2, Loader2, Shield, Check,
  Settings, RotateCcw, AlertTriangle, Calendar,
  ArrowUpDown, LogOut, Edit3, Sparkles, UserCheck, Link2, Copy, RefreshCw, Crown,
  BarChart3, Target, TrendingUp, Archive, X, GripVertical
} from 'lucide-react';
import { aiService, TeamAiAssistResponse } from '../services/aiService';
import {
  teamWorkspaceService,
  TeamWorkspaceSummary,
  TeamIssueItem,
  TeamIssueType,
  TeamBoardStatus,
  TeamPriority,
  TeamMemberRole,
  TeamJoinPreview,
} from '../services/teamWorkspaceService';
import { formatApiErrorMessage } from '../utils/apiErrorHandler';
import { buildTeamInviteUrl } from '../utils/appUrl';
import { matchesSearch } from '../utils/vietnameseSearch';
import { useModalAnimation } from '../hooks/useModalAnimation';
import HoverSelect from './HoverSelect';
import DateInput from './DateInput';
import Time24Input from './Time24Input';
import ConfirmModal from './ConfirmModal';
import TeamIssueModal from './TeamIssueModal';
import TeamSettingsModal from './TeamSettingsModal';
import {
  BOARD_COLUMNS,
  DAY_NAMES,
  ISSUE_TYPE_LABEL,
  PRIORITY_LABEL,
  PRIORITY_RANK,
  detectScheduleOverlaps,
  formatLocalShortDate,
  formatShortDate,
  formatTimeHHMM,
  getDueStatus,
  getInitials,
  getMonday,
  toLocalDateInput,
  toLocalOffsetIso,
} from './teamWorkspaceUtils';
import './TeamWorkspaceView.css';

export type TeamViewTab = 'team-board' | 'team-schedule' | 'team-list' | 'team-members' | 'team-analytics';

type SortField = 'KEY' | 'PRIORITY' | 'STATUS' | 'DUE' | 'SP';
type SortDir = 'asc' | 'desc';

interface TeamWorkspaceViewProps {
  workspace: TeamWorkspaceSummary | null;
  activeTab: TeamViewTab;
  onTabChange: (tab: TeamViewTab) => void;
  currentUserEmail?: string;
  focusIssueId?: number | null;
  onFocusIssueHandled?: () => void;
  refreshNonce?: number;
  onIssuesChange?: (issues: TeamIssueItem[]) => void;
  onTeamCreated: (ws: TeamWorkspaceSummary) => void;
  onRefreshWorkspaces: () => Promise<void>;
  onShareIssue?: (issue: TeamIssueItem) => void;
  onShowToast?: (msg: string) => void;
}

const ISSUE_TYPE_ICON: Record<TeamIssueType, React.ReactNode> = {
  TASK: <CheckSquare size={12} />,
  STORY: <Bookmark size={12} />,
  BUG: <Bug size={12} />,
  MEETING: <Video size={12} />,
};

const STATUS_RANK: Record<TeamBoardStatus, number> = {
  BACKLOG: 0,
  TODO: 1,
  IN_PROGRESS: 2,
  IN_REVIEW: 3,
  DONE: 4,
  ARCHIVED: 5,
};

export default function TeamWorkspaceView({
  workspace,
  activeTab,
  onTabChange,
  currentUserEmail,
  focusIssueId,
  onFocusIssueHandled,
  refreshNonce,
  onIssuesChange,
  onTeamCreated,
  onRefreshWorkspaces,
  onShareIssue,
  onShowToast,
}: TeamWorkspaceViewProps) {
  // Empty state create / join team form
  const [emptyMode, setEmptyMode] = useState<'create' | 'join'>('create');
  const [newTeamName, setNewTeamName] = useState('');
  const [newTeamKey, setNewTeamKey] = useState('');
  const [newTeamDesc, setNewTeamDesc] = useState('');
  const [isCreatingTeam, setIsCreatingTeam] = useState(false);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [joinPreview, setJoinPreview] = useState<TeamJoinPreview | null>(null);
  const [isPreviewingJoin, setIsPreviewingJoin] = useState(false);
  const [isJoiningByCode, setIsJoiningByCode] = useState(false);
  const [isInviteLinkBusy, setIsInviteLinkBusy] = useState(false);
  const [copiedTeamKey, setCopiedTeamKey] = useState<'url' | 'code' | null>(null);

  // Issues & filters
  const [issues, setIssues] = useState<TeamIssueItem[]>([]);
  const [isLoadingIssues, setIsLoadingIssues] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [filterAssigneeId, setFilterAssigneeId] = useState<number | 'ALL' | 'UNASSIGNED'>('ALL');
  const [filterType, setFilterType] = useState<TeamIssueType | 'ALL'>('ALL');
  const [filterPriority, setFilterPriority] = useState<TeamPriority | 'ALL'>('ALL');
  const [onlyMyIssues, setOnlyMyIssues] = useState(false);

  // Board Drag & Drop state
  const [draggingIssueId, setDraggingIssueId] = useState<number | null>(null);
  const [dragOverCol, setDragOverCol] = useState<TeamBoardStatus | null>(null);

  // Schedule Navigation & Drag-to-day state
  const [weekAnchor, setWeekAnchor] = useState<Date>(() => getMonday(new Date()));
  const [dragOverDay, setDragOverDay] = useState<string | null>(null);
  const [dragOverUnscheduled, setDragOverUnscheduled] = useState(false);
  const [pendingDropSchedule, setPendingDropSchedule] = useState<{
    issue: TeamIssueItem;
    targetDayStr: string;
    startTime: string;
    endTime: string;
    isSubmitting?: boolean;
  } | null>(null);
  const scheduleGridRef = useRef<HTMLDivElement | null>(null);
  const [scheduleFade, setScheduleFade] = useState<{ left: boolean; right: boolean }>({ left: false, right: false });
  const [showUnscheduledDrawer, setShowUnscheduledDrawer] = useState(true);

  // List Inline Quick Create + Sort state
  const [quickTitle, setQuickTitle] = useState('');
  const [quickType, setQuickType] = useState<TeamIssueType>('TASK');
  const [quickPriority, setQuickPriority] = useState<TeamPriority>('MEDIUM');
  const [isQuickCreating, setIsQuickCreating] = useState(false);
  const [sortField, setSortField] = useState<SortField>('KEY');
  const [sortDir, setSortDir] = useState<SortDir>('desc');

  // Invite member & members search state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'MEMBER' | 'ADMIN'>('MEMBER');
  const [isInviting, setIsInviting] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');
  const loadSeqRef = useRef(0);

  // Issue Modal & Settings Modal state
  const [isIssueModalOpen, setIsIssueModalOpen] = useState(false);
  const [editingIssue, setEditingIssue] = useState<TeamIssueItem | null>(null);
  const [issuePreset, setIssuePreset] = useState<{ status?: TeamBoardStatus; date?: Date; type?: TeamIssueType } | undefined>(undefined);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isArchivedModalOpen, setIsArchivedModalOpen] = useState(false);
  const { shouldRender: shouldRenderArchivedModal, isClosing: isClosingArchivedModal } =
    useModalAnimation(isArchivedModalOpen, 200);
  const [cachedDropSchedule, setCachedDropSchedule] = useState<{
    issue: TeamIssueItem;
    targetDayStr: string;
    startTime: string;
    endTime: string;
    isSubmitting?: boolean;
  } | null>(null);
  const { shouldRender: shouldRenderDropModal, isClosing: isClosingDropModal } =
    useModalAnimation(Boolean(pendingDropSchedule), 200);
  useEffect(() => {
    if (pendingDropSchedule) setCachedDropSchedule(pendingDropSchedule);
  }, [pendingDropSchedule]);
  const [teamAiInsight, setTeamAiInsight] = useState<TeamAiAssistResponse | null>(null);
  const [isLoadingTeamAiInsight, setIsLoadingTeamAiInsight] = useState(false);

  const DEFAULT_KPI_ORDER = ['completion', 'active', 'points', 'attention'];
  const DEFAULT_PANEL_ORDER = ['ai-review', 'breakdown', 'members'];
  const [kpiOrder, setKpiOrder] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('smarttask_team_kpi_order') || 'null');
      if (Array.isArray(saved) && saved.length === 4) return saved;
    } catch {}
    return DEFAULT_KPI_ORDER;
  });
  const [panelOrder, setPanelOrder] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('smarttask_team_panel_order') || 'null');
      if (Array.isArray(saved) && saved.length === 3) return saved;
    } catch {}
    return DEFAULT_PANEL_ORDER;
  });
  const [draggingKpiId, setDraggingKpiId] = useState<string | null>(null);
  const [draggingPanelId, setDraggingPanelId] = useState<string | null>(null);
  const getCurrentWeekRange = () => {
    const mon = getMonday(new Date());
    const sun = new Date(mon);
    sun.setDate(mon.getDate() + 6);
    return { from: toLocalDateInput(mon), to: toLocalDateInput(sun) };
  };
  const [archivedFromDate, setArchivedFromDate] = useState<string>(() => getCurrentWeekRange().from);
  const [archivedToDate, setArchivedToDate] = useState<string>(() => getCurrentWeekRange().to);
  const [archivedSortDir, setArchivedSortDir] = useState<'desc' | 'asc'>('desc');

  // Confirm Dialog state (Delete issue / Remove member / Leave team / Delete team / Transfer ownership)
  const [confirmState, setConfirmState] = useState<{
    kind: 'delete-issue' | 'remove-member' | 'leave-team' | 'delete-team' | 'transfer-owner';
    title: string;
    message: string;
    warningNote?: string;
    confirmText: string;
    issue?: TeamIssueItem;
    memberUserId?: number;
  } | null>(null);
  const [isConfirmLoading, setIsConfirmLoading] = useState(false);

  const loadIssues = async (wsId: number, silent = false) => {
    const seq = ++loadSeqRef.current;
    if (!silent) setIsLoadingIssues(true);
    try {
      const list = await teamWorkspaceService.getIssues(wsId);
      if (seq === loadSeqRef.current) {
        setIssues(list);
      }
    } catch (err: any) {
      if (seq === loadSeqRef.current && !silent) {
        onShowToast?.(formatApiErrorMessage(err, 'Không thể tải danh sách công việc nhóm.'));
      }
    } finally {
      if (seq === loadSeqRef.current && !silent) {
        setIsLoadingIssues(false);
      }
    }
  };

  useEffect(() => {
    if (workspace?.id) {
      loadIssues(workspace.id);
      setSearchText('');
      setFilterAssigneeId('ALL');
      setFilterType('ALL');
      setFilterPriority('ALL');
      setOnlyMyIssues(false);
      setMemberSearch('');
      setInviteEmail('');
      setInviteRole('MEMBER');
      setIsIssueModalOpen(false);
      setEditingIssue(null);
      setIsSettingsOpen(false);
      setConfirmState(null);
    } else {
      loadSeqRef.current++;
      setIssues([]);
    }
  }, [workspace?.id]);

  useEffect(() => {
    onIssuesChange?.(issues);
  }, [issues, onIssuesChange]);

  useEffect(() => {
    if (workspace?.id && refreshNonce && refreshNonce > 0) {
      loadIssues(workspace.id, true);
    }
  }, [refreshNonce, workspace?.id]);

  // Auto-open issue if routed from TopBar notification
  useEffect(() => {
    if (!focusIssueId || !issues.length) return;
    const match = issues.find((it) => it.id === focusIssueId);
    if (match) {
      setEditingIssue(match);
      setIssuePreset(undefined);
      setIsIssueModalOpen(true);
      onFocusIssueHandled?.();
    }
  }, [focusIssueId, issues, onFocusIssueHandled]);

  const myMember = useMemo(() => {
    if (!workspace || !currentUserEmail) return null;
    return (
      workspace.members.find(
        (m) => m.email.toLowerCase() === currentUserEmail.toLowerCase()
      ) || null
    );
  }, [workspace, currentUserEmail]);

  const effectiveAssigneeFilter = onlyMyIssues && myMember ? myMember.userId : filterAssigneeId;

  const hasActiveFilter = Boolean(
    searchText.trim() ||
    effectiveAssigneeFilter !== 'ALL' ||
    filterType !== 'ALL' ||
    filterPriority !== 'ALL' ||
    onlyMyIssues
  );

  const resetFilters = () => {
    setSearchText('');
    setFilterAssigneeId('ALL');
    setFilterType('ALL');
    setFilterPriority('ALL');
    setOnlyMyIssues(false);
  };

  const archivedIssues = useMemo(
    () => issues.filter((item) => item.boardStatus === 'ARCHIVED'),
    [issues]
  );

  const filteredArchivedIssues = useMemo(() => {
    const list = archivedIssues.filter((item) => {
      const ts = item.updatedAt || item.createdAt;
      if (!ts) return true;
      const d = new Date(ts);
      if (isNaN(d.getTime())) return true;
      const ymd = toLocalDateInput(d);
      if (archivedFromDate && ymd < archivedFromDate) return false;
      if (archivedToDate && ymd > archivedToDate) return false;
      return true;
    });
    list.sort((a, b) => {
      const ta = new Date(a.updatedAt || a.createdAt || 0).getTime() || 0;
      const tb = new Date(b.updatedAt || b.createdAt || 0).getTime() || 0;
      return archivedSortDir === 'asc' ? ta - tb : tb - ta;
    });
    return list;
  }, [archivedIssues, archivedFromDate, archivedToDate, archivedSortDir]);

  const filteredIssues = useMemo(() => {
    const q = searchText.trim();
    return issues.filter((item) => {
      if (item.boardStatus === 'ARCHIVED') return false;
      if (effectiveAssigneeFilter === 'UNASSIGNED') {
        if (item.assigneeId != null) return false;
      } else if (effectiveAssigneeFilter !== 'ALL' && item.assigneeId !== effectiveAssigneeFilter) {
        return false;
      }
      if (filterType !== 'ALL' && item.issueType !== filterType) return false;
      if (filterPriority !== 'ALL' && item.priority !== filterPriority) return false;
      if (q) {
        const hay = `${item.issueKey} ${item.title} ${item.description || ''} ${item.assigneeName || ''}`;
        if (!matchesSearch(hay, q)) return false;
      }
      return true;
    });
  }, [issues, searchText, effectiveAssigneeFilter, filterType, filterPriority]);

  const sortedListIssues = useMemo(() => {
    const copy = [...filteredIssues];
    const dir = sortDir === 'asc' ? 1 : -1;
    copy.sort((a, b) => {
      switch (sortField) {
        case 'PRIORITY':
          return (PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]) * dir;
        case 'STATUS':
          return (STATUS_RANK[a.boardStatus] - STATUS_RANK[b.boardStatus]) * dir;
        case 'SP': {
          const aNull = a.storyPoints == null;
          const bNull = b.storyPoints == null;
          if (aNull && bNull) return 0;
          if (aNull) return 1;
          if (bNull) return -1;
          return ((a.storyPoints as number) - (b.storyPoints as number)) * dir;
        }
        case 'DUE': {
          const aNull = !a.dueDate;
          const bNull = !b.dueDate;
          if (aNull && bNull) return 0;
          if (aNull) return 1;
          if (bNull) return -1;
          const da = new Date(a.dueDate!).getTime();
          const db = new Date(b.dueDate!).getTime();
          return (da - db) * dir;
        }
        case 'KEY':
        default: {
          const na = parseInt(a.issueKey.split('-').pop() || String(a.id), 10) || a.id;
          const nb = parseInt(b.issueKey.split('-').pop() || String(b.id), 10) || b.id;
          return (na - nb) * dir;
        }
      }
    });
    return copy;
  }, [filteredIssues, sortField, sortDir]);

  const weekDays = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(weekAnchor);
      d.setDate(d.getDate() + i);
      return d;
    });
  }, [weekAnchor]);

  const scheduleConflictsSet = useMemo(() => detectScheduleOverlaps(filteredIssues), [filteredIssues]);

  const unscheduledIssues = useMemo(
    () =>
      filteredIssues.filter(
        (it) => it.boardStatus !== 'DONE' && (!it.startTime || !it.endTime)
      ),
    [filteredIssues]
  );

  // Per-member workload metrics for the Members tab
  const workloadByUserId = useMemo(() => {
    const map: Record<number, { total: number; done: number; sp: number }> = {};
    for (const issue of issues) {
      if (!issue.assigneeId) continue;
      if (!map[issue.assigneeId]) {
        map[issue.assigneeId] = { total: 0, done: 0, sp: 0 };
      }
      map[issue.assigneeId].total++;
      if (issue.boardStatus === 'DONE' || issue.boardStatus === 'ARCHIVED') map[issue.assigneeId].done++;
      if (issue.storyPoints != null) map[issue.assigneeId].sp += issue.storyPoints;
    }
    return map;
  }, [issues]);

  const filteredMembers = useMemo(() => {
    const list = workspace?.members || [];
    const q = memberSearch.trim();
    if (!q) return list;
    return list.filter((m) => matchesSearch(`${m.fullName} ${m.email} ${m.role}`, q));
  }, [workspace?.members, memberSearch]);

  const openCreateIssueModal = (preset?: { status?: TeamBoardStatus; date?: Date; type?: TeamIssueType }) => {
    setEditingIssue(null);
    setIssuePreset(preset);
    setIsIssueModalOpen(true);
  };

  const openEditIssueModal = (issue: TeamIssueItem) => {
    setEditingIssue(issue);
    setIssuePreset(undefined);
    setIsIssueModalOpen(true);
  };

  const handleIssueCountsChanged = (issueId: number, patch: Partial<TeamIssueItem>) => {
    setIssues((prev) => prev.map((it) => (it.id === issueId ? { ...it, ...patch } : it)));
  };

  const handleQuickStatusChange = async (issue: TeamIssueItem, nextStatus: TeamBoardStatus) => {
    if (!workspace || issue.boardStatus === nextStatus) return;
    const prevStatus = issue.boardStatus;
    const prevIssues = issues;
    setIssues((prev) => prev.map((it) => (it.id === issue.id ? { ...it, boardStatus: nextStatus } : it)));
    try {
      const updated = await teamWorkspaceService.updateIssue(workspace.id, issue.id, { boardStatus: nextStatus });
      setIssues((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
      await onRefreshWorkspaces();
      if (nextStatus === 'ARCHIVED') {
        onShowToast?.(`Đã lưu trữ ${updated.issueKey} vào Công việc đã hoàn thành.`);
      } else if (prevStatus === 'ARCHIVED' && nextStatus === 'DONE') {
        onShowToast?.(`Đã khôi phục ${updated.issueKey} về cột Hoàn thành.`);
      } else {
        const statusLabel = BOARD_COLUMNS.find((c) => c.id === nextStatus)?.label
          || (nextStatus === 'BACKLOG' ? 'Backlog' : nextStatus);
        onShowToast?.(`Đã chuyển ${updated.issueKey} sang cột ${statusLabel}.`);
      }
    } catch (err: any) {
      setIssues(prevIssues);
      onShowToast?.(formatApiErrorMessage(err, 'Không thể cập nhật trạng thái công việc.'));
    }
  };

  const handleQuickPriorityChange = async (issue: TeamIssueItem, nextPriority: TeamPriority) => {
    if (!workspace || issue.priority === nextPriority) return;
    const prevIssues = issues;
    setIssues((prev) => prev.map((it) => (it.id === issue.id ? { ...it, priority: nextPriority } : it)));
    try {
      const updated = await teamWorkspaceService.updateIssue(workspace.id, issue.id, { priority: nextPriority });
      setIssues((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
      onShowToast?.(`Đã đổi độ ưu tiên của ${updated.issueKey} thành ${PRIORITY_LABEL[nextPriority]}.`);
    } catch (err: any) {
      setIssues(prevIssues);
      onShowToast?.(formatApiErrorMessage(err, 'Không thể cập nhật độ ưu tiên.'));
    }
  };

  const handleQuickAssigneeChange = async (issue: TeamIssueItem, nextAssigneeId: string) => {
    if (!workspace) return;
    const idNum = nextAssigneeId ? Number(nextAssigneeId) : null;
    try {
      const updated = await teamWorkspaceService.updateIssue(workspace.id, issue.id, {
        assigneeId: idNum,
        clearAssignee: idNum === null,
      });
      setIssues((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
      onShowToast?.(
        idNum
          ? `Đã giao ${updated.issueKey} cho ${updated.assigneeName || 'thành viên'}.`
          : `Đã bỏ phân công ${updated.issueKey}.`
      );
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, 'Không thể phân công thành viên.'));
    }
  };

  const handleQuickCreateIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspace || !quickTitle.trim() || isQuickCreating) return;
    setIsQuickCreating(true);
    try {
      const created = await teamWorkspaceService.createIssue(workspace.id, {
        title: quickTitle.trim(),
        issueType: quickType,
        priority: quickPriority,
        boardStatus: 'TODO',
      });
      setIssues((prev) => [created, ...prev]);
      setQuickTitle('');
      await onRefreshWorkspaces();
      onShowToast?.(`Đã thêm nhanh ${created.issueKey}!`);
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, 'Không thể tạo nhanh công việc.'));
    } finally {
      setIsQuickCreating(false);
    }
  };

  useEffect(() => {
    if (activeTab !== 'team-analytics' || !workspace?.id) return;
    let cancelled = false;
    setIsLoadingTeamAiInsight(true);
    aiService
      .teamInsights(workspace.id)
      .then((res) => {
        if (!cancelled) setTeamAiInsight(res);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIsLoadingTeamAiInsight(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, workspace?.id, issues.length]);

  const handleRefreshTeamAiInsight = async () => {
    if (!workspace?.id || isLoadingTeamAiInsight) return;
    setIsLoadingTeamAiInsight(true);
    try {
      const res = await aiService.teamAssist(
        workspace.id,
        'Phân tích tiến độ, hiệu suất, cân bằng tải và đề xuất cải thiện cho đội nhóm hiện tại.',
        false
      );
      setTeamAiInsight(res);
      onShowToast?.('Đã cập nhật đánh giá mới nhất từ Trợ lý AI.');
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, 'Không thể lấy đánh giá từ Trợ lý AI lúc này.'));
    } finally {
      setIsLoadingTeamAiInsight(false);
    }
  };

  const reorderList = (list: string[], fromId: string, toId: string): string[] => {
    if (fromId === toId) return list;
    const next = [...list];
    const fromIdx = next.indexOf(fromId);
    const toIdx = next.indexOf(toId);
    if (fromIdx === -1 || toIdx === -1) return list;
    next.splice(fromIdx, 1);
    next.splice(toIdx, 0, fromId);
    return next;
  };

  useEffect(() => {
    if (activeTab !== 'team-schedule') return;
    const el = scheduleGridRef.current;
    if (!el) return;
    const syncFade = () => {
      const left = el.scrollLeft > 4;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
      setScheduleFade((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
    };
    syncFade();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncFade) : null;
    ro?.observe(el);
    window.addEventListener('resize', syncFade);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', syncFade);
    };
  }, [activeTab, showUnscheduledDrawer, workspace?.id]);

  const getCurrentStartTimeHHMM = () => {
    const now = new Date();
    const h = now.getHours();
    const m = now.getMinutes();
    if (h === 23 && m >= 59) return '23:58';
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  };

  const handleUnscheduleIssue = async (issueId: number) => {
    if (!workspace) return;
    const target = issues.find((it) => it.id === issueId);
    if (!target || (!target.startTime && !target.endTime)) return;
    try {
      const updated = await teamWorkspaceService.updateIssue(workspace.id, target.id, {
        clearSchedule: true,
      });
      setIssues((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
      onShowToast?.(`Đã gỡ thời gian lịch trình của ${updated.issueKey} và chuyển về Chưa xếp lịch.`);
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, 'Không thể gỡ thời gian lịch trình.'));
    }
  };

  const handleConfirmPendingDropSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspace || !pendingDropSchedule || pendingDropSchedule.isSubmitting) return;
    const { issue, targetDayStr, startTime, endTime } = pendingDropSchedule;
    if (endTime <= startTime) {
      onShowToast?.('Giờ kết thúc phải sau giờ bắt đầu.');
      return;
    }
    setPendingDropSchedule((prev) => (prev ? { ...prev, isSubmitting: true } : null));
    const startIso = toLocalOffsetIso(targetDayStr, startTime);
    const endIso = toLocalOffsetIso(targetDayStr, endTime);
    try {
      const updated = await teamWorkspaceService.updateIssue(workspace.id, issue.id, {
        startTime: startIso,
        endTime: endIso,
      });
      setIssues((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
      setPendingDropSchedule(null);
      onShowToast?.(`Đã xếp lịch ${updated.issueKey} vào ngày ${formatShortDate(startIso)} (${startTime}–${endTime}).`);
    } catch (err: any) {
      setPendingDropSchedule((prev) => (prev ? { ...prev, isSubmitting: false } : null));
      onShowToast?.(formatApiErrorMessage(err, 'Không thể xếp lịch công việc.'));
    }
  };

  const handleRescheduleToDay = async (issueId: number, targetDayStr: string) => {
    if (!workspace) return;
    const target = issues.find((it) => it.id === issueId);
    if (!target) return;

    // Nếu công việc chưa có lịch trình (kéo từ Chưa xếp lịch) -> yêu cầu người dùng chọn giờ
    if (!target.startTime || !target.endTime) {
      setPendingDropSchedule({
        issue: target,
        targetDayStr,
        startTime: getCurrentStartTimeHHMM(),
        endTime: '23:59',
      });
      return;
    }

    const oldDayStr = toLocalDateInput(new Date(target.startTime));
    if (oldDayStr === targetDayStr) return;
    const startHHMM = formatTimeHHMM(target.startTime) || getCurrentStartTimeHHMM();
    let endHHMM = formatTimeHHMM(target.endTime) || '23:59';
    if (endHHMM <= startHHMM) {
      endHHMM = '23:59';
    }

    const startIso = toLocalOffsetIso(targetDayStr, startHHMM);
    const endIso = toLocalOffsetIso(targetDayStr, endHHMM);

    try {
      const updated = await teamWorkspaceService.updateIssue(workspace.id, target.id, {
        startTime: startIso,
        endTime: endIso,
      });
      setIssues((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
      onShowToast?.(`Đã dời lịch ${updated.issueKey} sang ngày ${formatShortDate(startIso)} (${startHHMM}–${endHHMM}).`);
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, 'Không thể dời lịch công việc.'));
    }
  };

  const handleCreateFirstTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTeamName.trim() || isCreatingTeam) return;
    setIsCreatingTeam(true);
    try {
      const created = await teamWorkspaceService.createTeamWorkspace({
        name: newTeamName.trim(),
        projectKey: newTeamKey.trim() || undefined,
        description: newTeamDesc.trim() || undefined,
      });
      setNewTeamName('');
      setNewTeamKey('');
      setNewTeamDesc('');
      await onRefreshWorkspaces();
      onTeamCreated(created);
      onShowToast?.(`Đã tạo không gian nhóm "${created.name}" (${created.projectKey})!`);
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, 'Không thể tạo không gian nhóm.'));
    } finally {
      setIsCreatingTeam(false);
    }
  };

  const handlePreviewJoinCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = joinCodeInput.trim();
    const match = raw.match(/joinTeam=([^&\s]+)/i);
    const code = match ? decodeURIComponent(match[1]) : raw;
    if (!code || isPreviewingJoin) return;
    setIsPreviewingJoin(true);
    setJoinPreview(null);
    try {
      const preview = await teamWorkspaceService.previewJoinByCode(code);
      setJoinPreview(preview);
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, 'Không tìm thấy nhóm với mã mời này.'));
    } finally {
      setIsPreviewingJoin(false);
    }
  };

  const handleConfirmJoinByCode = async () => {
    const raw = joinCodeInput.trim();
    const match = raw.match(/joinTeam=([^&\s]+)/i);
    const code = match ? decodeURIComponent(match[1]) : raw;
    if (!code || isJoiningByCode) return;
    setIsJoiningByCode(true);
    try {
      const joined = await teamWorkspaceService.joinByInviteCode(code);
      setJoinCodeInput('');
      setJoinPreview(null);
      await onRefreshWorkspaces();
      onTeamCreated(joined);
      onShowToast?.(`Đã tham gia không gian nhóm "${joined.name}" (${joined.projectKey})!`);
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, 'Không thể tham gia không gian nhóm.'));
    } finally {
      setIsJoiningByCode(false);
    }
  };

  const handleConfigureTeamInviteLink = async (payload: {
    enabled: boolean;
    defaultRole?: 'ADMIN' | 'MEMBER';
    regenerate?: boolean;
  }) => {
    if (!workspace || isInviteLinkBusy) return;
    setIsInviteLinkBusy(true);
    try {
      await teamWorkspaceService.configureInviteLink(workspace.id, payload);
      await onRefreshWorkspaces();
      onShowToast?.(payload.enabled ? 'Đã cập nhật liên kết mời nhóm.' : 'Đã tắt liên kết mời nhóm.');
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, 'Không thể cập nhật liên kết mời nhóm.'));
    } finally {
      setIsInviteLinkBusy(false);
    }
  };

  const handleCopyTeamText = async (text: string, type: 'url' | 'code') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTeamKey(type);
      setTimeout(() => setCopiedTeamKey(null), 1800);
      onShowToast?.(type === 'url' ? 'Đã sao chép liên kết mời nhóm!' : 'Đã sao chép mã mời nhóm!');
    } catch {
      onShowToast?.('Không thể tự động sao chép, vui lòng bôi đen để copy.');
    }
  };

  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspace || !inviteEmail.trim() || isInviting) return;
    setIsInviting(true);
    try {
      const added = await teamWorkspaceService.inviteMember(workspace.id, {
        email: inviteEmail.trim(),
        role: inviteRole,
      });
      setInviteEmail('');
      await onRefreshWorkspaces();
      onShowToast?.(`Đã thêm ${added.fullName} vào nhóm!`);
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, 'Không thể mời thành viên.'));
    } finally {
      setIsInviting(false);
    }
  };

  const handleChangeMemberRole = async (memberUserId: number, role: 'ADMIN' | 'MEMBER') => {
    if (!workspace) return;
    try {
      await teamWorkspaceService.updateMemberRole(workspace.id, memberUserId, role);
      await onRefreshWorkspaces();
      onShowToast?.('Đã cập nhật vai trò thành viên.');
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, 'Không thể đổi vai trò thành viên.'));
    }
  };

  const executeConfirm = async () => {
    if (!workspace || !confirmState) return;
    setIsConfirmLoading(true);
    try {
      if (confirmState.kind === 'delete-issue' && confirmState.issue) {
        await teamWorkspaceService.deleteIssue(workspace.id, confirmState.issue.id);
        setIssues((prev) => prev.filter((it) => it.id !== confirmState.issue!.id));
        setIsIssueModalOpen(false);
        await onRefreshWorkspaces();
        onShowToast?.(`Đã xóa ${confirmState.issue.issueKey}.`);
      } else if (confirmState.kind === 'remove-member' && confirmState.memberUserId != null) {
        await teamWorkspaceService.removeMember(workspace.id, confirmState.memberUserId);
        await onRefreshWorkspaces();
        await loadIssues(workspace.id);
        onShowToast?.('Đã gỡ thành viên khỏi nhóm.');
      } else if (confirmState.kind === 'leave-team' && confirmState.memberUserId != null) {
        await teamWorkspaceService.removeMember(workspace.id, confirmState.memberUserId);
        setIsSettingsOpen(false);
        await onRefreshWorkspaces();
        onShowToast?.(`Bạn đã rời khỏi nhóm "${workspace.name}".`);
      } else if (confirmState.kind === 'transfer-owner' && confirmState.memberUserId != null) {
        await teamWorkspaceService.transferOwnership(workspace.id, confirmState.memberUserId);
        await onRefreshWorkspaces();
        onShowToast?.('Đã chuyển quyền Trưởng nhóm thành công.');
      } else if (confirmState.kind === 'delete-team') {
        await teamWorkspaceService.deleteTeamWorkspace(workspace.id);
        setIsSettingsOpen(false);
        await onRefreshWorkspaces();
        onShowToast?.(`Đã xóa không gian nhóm "${workspace.name}".`);
      }
      setConfirmState(null);
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, 'Thao tác không thành công.'));
    } finally {
      setIsConfirmLoading(false);
    }
  };

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(field === 'KEY' || field === 'DUE' ? 'asc' : 'desc');
    }
  };

  // ── Empty State when user hasn't created or joined any Team Workspace yet ──
  if (!workspace) {
    return (
      <div className="team-hub">
        <div className="team-empty-stage">
          <div className="team-empty-card">
            <div className="team-empty-icon">
              <Users size={22} />
            </div>
            <div>
              <h2 className="team-empty-title">Không gian làm việc Nhóm</h2>
              <p className="team-empty-desc">
                Tạo dự án nhóm mới hoặc nhập mã mời để tham gia nhóm của bạn bè, đồng nghiệp.
              </p>
            </div>
            <div className="team-empty-mode-tabs">
              <button
                type="button"
                className={emptyMode === 'create' ? 'is-active' : ''}
                onClick={() => setEmptyMode('create')}
              >
                Tạo nhóm mới
              </button>
              <button
                type="button"
                className={emptyMode === 'join' ? 'is-active' : ''}
                onClick={() => setEmptyMode('join')}
              >
                Tham gia bằng mã mời
              </button>
            </div>
            {emptyMode === 'create' ? (
              <form onSubmit={handleCreateFirstTeam} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="team-form-field">
                  <label className="team-form-label">Tên không gian nhóm *</label>
                  <input
                    type="text"
                    className="team-form-input"
                    required
                    placeholder="VD: Đồ án Chuyên ngành, Team Frontend..."
                    value={newTeamName}
                    onChange={(e) => setNewTeamName(e.target.value)}
                  />
                </div>
                <div className="team-modal-grid-2">
                  <div className="team-form-field">
                    <label className="team-form-label">Mã dự án (tùy chọn)</label>
                    <input
                      type="text"
                      className="team-form-input"
                      maxLength={8}
                      placeholder="VD: SMT, WEB"
                      value={newTeamKey}
                      onChange={(e) => setNewTeamKey(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                    />
                  </div>
                  <div className="team-form-field">
                    <label className="team-form-label">Mô tả ngắn</label>
                    <input
                      type="text"
                      className="team-form-input"
                      placeholder="Mục tiêu của nhóm..."
                      value={newTeamDesc}
                      onChange={(e) => setNewTeamDesc(e.target.value)}
                    />
                  </div>
                </div>
                <button type="submit" className="team-btn-primary" style={{ justifyContent: 'center', height: 38 }} disabled={isCreatingTeam}>
                  {isCreatingTeam ? <Loader2 size={15} className="auth-spin" /> : <Plus size={16} />}
                  <span>{isCreatingTeam ? 'Đang khởi tạo...' : 'Tạo không gian nhóm'}</span>
                </button>
              </form>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <form onSubmit={handlePreviewJoinCode} style={{ display: 'flex', gap: 8 }}>
                  <input
                    type="text"
                    className="team-form-input"
                    placeholder="Nhập mã (VD: SMT-A1B2C3) hoặc dán link mời..."
                    value={joinCodeInput}
                    onChange={(e) => {
                      setJoinCodeInput(e.target.value);
                      setJoinPreview(null);
                    }}
                  />
                  <button
                    type="submit"
                    className="team-btn-secondary"
                    style={{ height: 36, whiteSpace: 'nowrap' }}
                    disabled={isPreviewingJoin || !joinCodeInput.trim()}
                  >
                    {isPreviewingJoin ? <Loader2 size={14} className="auth-spin" /> : 'Kiểm tra'}
                  </button>
                </form>

                {joinPreview && (
                  <div
                    className="team-join-preview-box"
                    style={{ alignItems: 'center', textAlign: 'center' }}
                  >
                    <div style={{ color: 'var(--text)', lineHeight: 1.45 }}>
                      <strong>{joinPreview.ownerName || 'Trưởng nhóm'}</strong> đã mời bạn vào không gian này. Bạn có muốn tham gia không?
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className="workspace-key-pill">{joinPreview.projectKey}</span>
                      <strong style={{ fontSize: '1rem' }}>{joinPreview.name}</strong>
                    </div>
                    {joinPreview.description && (
                      <span style={{ color: 'var(--text-muted)' }}>{joinPreview.description}</span>
                    )}
                    <span style={{ color: 'var(--text-3)', fontStyle: 'italic' }}>
                      Nhóm hiện đang có {joinPreview.memberCount} thành viên.
                    </span>
                    <button
                      type="button"
                      className="team-btn-primary"
                      style={{ marginTop: 6, justifyContent: 'center', height: 36, width: '100%' }}
                      disabled={isJoiningByCode || joinPreview.alreadyMember}
                      onClick={handleConfirmJoinByCode}
                    >
                      {isJoiningByCode ? <Loader2 size={14} className="auth-spin" /> : <Check size={14} />}
                      <span>{joinPreview.alreadyMember ? 'Bạn đã ở trong nhóm này' : 'Tham gia ngay'}</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  const isWorkspaceOwner = workspace.myRole === 'OWNER';
  const canManageTeam = isWorkspaceOwner || workspace.myRole === 'ADMIN';
  const todayStr = toLocalDateInput(new Date());
  const currentWeekMondayStr = toLocalDateInput(getMonday(new Date()));
  const isViewingCurrentWeek = toLocalDateInput(weekAnchor) === currentWeekMondayStr;
  const totalCount = issues.length;
  const doneCount = issues.filter((it) => it.boardStatus === 'DONE' || it.boardStatus === 'ARCHIVED').length;
  const totalStoryPoints = issues.reduce((sum, it) => sum + (it.storyPoints || 0), 0);
  const progressPct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  return (
    <div className="team-hub">
      {/* ── Jira-Style Project Header ── */}
      <header className={`team-header${activeTab === 'team-members' || activeTab === 'team-analytics' ? ' is-compact' : ''}`}>
        <div className="team-header-top">
          <div className="team-title-block">
            <div className="team-project-emblem">{workspace.projectKey}</div>
            <div className="team-title-text">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <h1 className="team-project-name">{workspace.name}</h1>
                <span className="team-header-progress-pill" title="Tiến độ hoàn thành dự án">
                  <span className="team-header-progress-dot" />
                  <span>{doneCount}/{totalCount} việc · {progressPct}%</span>
                </span>
              </div>
              <p className="team-project-sub">
                {workspace.description || `Dự án nhóm ${workspace.projectKey} · ${workspace.memberCount} thành viên tham gia`}
              </p>
            </div>
          </div>

          <div className="team-header-actions">
            <div className="team-avatar-stack" title="Lọc nhanh theo thành viên">
              {workspace.members.slice(0, 5).map((m) => {
                const isSelected = effectiveAssigneeFilter === m.userId;
                return (
                  <button
                    key={m.userId}
                    type="button"
                    className={`team-avatar-chip${isSelected ? ' is-active' : ''}`}
                    onClick={() => {
                      setOnlyMyIssues(false);
                      setFilterAssigneeId(isSelected ? 'ALL' : m.userId);
                      if ((activeTab === 'team-members' || activeTab === 'team-analytics') && !isSelected) {
                        onTabChange('team-board');
                      }
                    }}
                    title={`${isSelected ? 'Bỏ lọc' : 'Lọc theo'}: ${m.fullName}`}
                  >
                    {m.avatarUrl ? <img src={m.avatarUrl} alt={m.fullName} /> : getInitials(m.fullName, m.email)}
                  </button>
                );
              })}
              {workspace.members.length > 5 && (
                <button
                  type="button"
                  className="team-avatar-chip team-avatar-overflow"
                  onClick={() => onTabChange('team-members')}
                  title={`Xem tất cả ${workspace.members.length} thành viên`}
                >
                  +{workspace.members.length - 5}
                </button>
              )}
            </div>

            <button
              type="button"
              className="team-btn-secondary team-header-btn team-archived-header-btn"
              onClick={() => {
                const wk = getCurrentWeekRange();
                setArchivedFromDate(wk.from);
                setArchivedToDate(wk.to);
                setIsArchivedModalOpen(true);
              }}
              title={`Đã hoàn thành (${archivedIssues.length})`}
              aria-label={`Đã hoàn thành (${archivedIssues.length})`}
            >
              <Archive size={14} />
              <span className="team-btn-label">Đã hoàn thành</span>
              <span className="team-archived-count">({archivedIssues.length})</span>
            </button>

            <button
              type="button"
              className="team-btn-secondary team-header-btn team-settings-header-btn"
              onClick={() => setIsSettingsOpen(true)}
              title="Cài đặt tên, mã dự án và quyền nhóm"
              aria-label="Cài đặt nhóm"
            >
              <Settings size={14} />
              <span className="team-btn-label">Cài đặt</span>
            </button>

            <button
              type="button"
              className="team-btn-primary team-header-btn team-create-header-btn"
              onClick={() => openCreateIssueModal()}
              title="Tạo công việc mới"
              aria-label="Tạo công việc"
            >
              <Plus size={15} />
              <span className="team-btn-label">Tạo công việc</span>
            </button>
          </div>
        </div>

        {activeTab !== 'team-members' && activeTab !== 'team-analytics' && (
          <div className="team-header-bottom">
            <div className="team-filters-row">
              <div className="team-search-wrap">
                <Search size={14} />
                <input
                  type="text"
                  className="team-search-input"
                  placeholder="Tìm mã (VD: SMT-1) hoặc tiêu đề..."
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                />
              </div>

              {myMember && (
                <button
                  type="button"
                  className={`team-my-filter-btn${onlyMyIssues ? ' is-active' : ''}`}
                  onClick={() => {
                    const next = !onlyMyIssues;
                    setOnlyMyIssues(next);
                    if (next) setFilterAssigneeId('ALL');
                  }}
                  title="Chỉ hiện công việc được giao cho bạn"
                >
                  <UserCheck size={13} />
                  <span>Việc của tôi</span>
                </button>
              )}

              <HoverSelect
                className="team-filter-select"
                value={effectiveAssigneeFilter === 'ALL' ? 'ALL' : String(effectiveAssigneeFilter)}
                onChange={(e) => {
                  const val = e.target.value;
                  setOnlyMyIssues(false);
                  if (val === 'ALL' || val === 'UNASSIGNED') setFilterAssigneeId(val);
                  else setFilterAssigneeId(Number(val));
                }}
                aria-label="Lọc theo người phụ trách"
              >
                <option value="ALL">Mọi thành viên</option>
                <option value="UNASSIGNED">Chưa giao</option>
                {workspace.members.map((m) => (
                  <option key={m.userId} value={String(m.userId)}>
                    {m.fullName}
                  </option>
                ))}
              </HoverSelect>

              <HoverSelect
                className="team-filter-select"
                value={filterType}
                onChange={(e) => setFilterType(e.target.value as any)}
                aria-label="Lọc theo loại"
              >
                <option value="ALL">Mọi loại</option>
                <option value="TASK">Task</option>
                <option value="STORY">Story</option>
                <option value="BUG">Bug</option>
                <option value="MEETING">Họp nhóm</option>
              </HoverSelect>

              <HoverSelect
                className="team-filter-select"
                value={filterPriority}
                onChange={(e) => setFilterPriority(e.target.value as any)}
                aria-label="Lọc theo độ ưu tiên"
              >
                <option value="ALL">Mọi ưu tiên</option>
                <option value="URGENT">Khẩn cấp</option>
                <option value="HIGH">Cao</option>
                <option value="MEDIUM">Trung bình</option>
                <option value="LOW">Thấp</option>
              </HoverSelect>

              {hasActiveFilter && (
                <button
                  type="button"
                  className="team-reset-filter-btn"
                  onClick={resetFilters}
                  title="Xóa tất cả bộ lọc"
                >
                  <RotateCcw size={12} />
                  <span>Đặt lại</span>
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      {/* ── Active View Stage ── */}
      <div className="team-stage">
        {isLoadingIssues && issues.length === 0 ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, padding: 60, color: 'var(--text-muted)' }}>
            <Loader2 size={20} className="auth-spin" />
            <span>Đang tải dữ liệu nhóm...</span>
          </div>
        ) : activeTab === 'team-board' ? (
          /* ── VIEW 1: JIRA KANBAN BOARD ── */
          <div key="view-board" className="team-view-panel">
            <div className="team-board-grid">
              {BOARD_COLUMNS.map((col) => {
                const colIssues = filteredIssues.filter(
                  (it) => it.boardStatus === col.id || (col.id === 'TODO' && it.boardStatus === 'BACKLOG')
                );
                const colSp = colIssues.reduce((sum, it) => sum + (it.storyPoints || 0), 0);
                const isDragOver = dragOverCol === col.id;
                return (
                  <div
                    key={col.id}
                    className={`team-board-col${isDragOver ? ' is-drag-over' : ''}`}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dragOverCol !== col.id) setDragOverCol(col.id);
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node) && dragOverCol === col.id) {
                        setDragOverCol(null);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragOverCol(null);
                      const idStr = e.dataTransfer.getData('text/plain');
                      const droppedId = Number(idStr || draggingIssueId);
                      setDraggingIssueId(null);
                      const found = issues.find((it) => it.id === droppedId);
                      if (found && found.boardStatus !== col.id) {
                        handleQuickStatusChange(found, col.id);
                      }
                    }}
                  >
                    <div className="team-col-header">
                      <div className="team-col-title-wrap">
                        <span className={`team-col-dot ${col.dotClass}`} />
                        <span className="team-col-title">{col.label}</span>
                        <span className="team-col-count">{colIssues.length}</span>
                        {colSp > 0 && (
                          <span className="team-col-sp" title="Tổng Story Points của cột">
                            {colSp} SP
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        className="team-col-add-btn"
                        onClick={() => openCreateIssueModal({ status: col.id })}
                        title={`Thêm việc vào cột ${col.label}`}
                      >
                        <Plus size={15} />
                      </button>
                    </div>

                    <div className="team-col-cards">
                      {colIssues.length === 0 ? (
                        <div className="team-col-empty">
                          {hasActiveFilter ? 'Không có việc khớp bộ lọc' : 'Kéo thả hoặc bấm + để thêm việc'}
                        </div>
                      ) : (
                        colIssues.map((issue) => {
                          const dueState = getDueStatus(issue.dueDate, issue.boardStatus);
                          const isDone = issue.boardStatus === 'DONE';
                          const hasSubtasks = (issue.subtasksCount ?? 0) > 0;

                          return (
                            <div
                              key={issue.id}
                              draggable
                              onDragStart={(e) => {
                                setDraggingIssueId(issue.id);
                                e.dataTransfer.setData('text/plain', String(issue.id));
                              }}
                              onDragEnd={() => {
                                setDraggingIssueId(null);
                                setDragOverCol(null);
                              }}
                              onClick={() => openEditIssueModal(issue)}
                              className={`team-issue-card${draggingIssueId === issue.id ? ' is-dragging' : ''}${isDone ? ' is-done' : ''}`}
                            >
                              <div className="team-issue-card-top">
                                <span className="team-issue-key-group">
                                  <span className={`team-type-badge ${issue.issueType}`} title={ISSUE_TYPE_LABEL[issue.issueType]}>
                                    {ISSUE_TYPE_ICON[issue.issueType]}
                                  </span>
                                  <span className="team-issue-key">{issue.issueKey}</span>
                                </span>

                                <div className="team-issue-card-top-right">
                                  {issue.storyPoints != null && (
                                    <span className="team-points-pill" title="Story Points">
                                      {issue.storyPoints} SP
                                    </span>
                                  )}
                                  {isDone && (
                                    <button
                                      type="button"
                                      className="team-archive-card-btn"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleQuickStatusChange(issue, 'ARCHIVED');
                                      }}
                                      title="Lưu trữ công việc đã hoàn thành"
                                      aria-label="Lưu trữ công việc đã hoàn thành"
                                    >
                                      <Archive size={12} />
                                      <span className="team-archive-card-label">Lưu trữ</span>
                                    </button>
                                  )}
                                </div>
                              </div>

                              <h3 className="team-issue-title">{issue.title}</h3>

                              {(issue.startTime && issue.endTime) || dueState ? (
                                <div className="team-card-badges-row">
                                  {issue.startTime && issue.endTime && (
                                    <span className="team-issue-schedule-chip">
                                      <Clock size={11} />
                                      <span>
                                        {formatShortDate(issue.startTime)} · {formatTimeHHMM(issue.startTime)}–{formatTimeHHMM(issue.endTime)}
                                      </span>
                                    </span>
                                  )}
                                  {dueState && issue.dueDate && (
                                    <span className={`team-due-badge is-${dueState}`} title="Hạn chót">
                                      <Calendar size={10} />
                                      <span>
                                        {dueState === 'overdue'
                                          ? `Trễ · ${formatShortDate(issue.dueDate)}`
                                          : dueState === 'today'
                                            ? 'Hôm nay'
                                            : formatShortDate(issue.dueDate)}
                                      </span>
                                    </span>
                                  )}
                                </div>
                              ) : null}

                              <div className="team-issue-card-footer">
                                <div className="team-issue-meta-left">
                                  <span className={`team-priority-pill ${issue.priority}`}>
                                    {PRIORITY_LABEL[issue.priority]}
                                  </span>
                                  {hasSubtasks && (
                                    <span
                                      className={`team-meta-chip${issue.completedSubtasksCount === issue.subtasksCount ? ' is-all-done' : ''}`}
                                      title="Tiến độ checklist việc con"
                                    >
                                      <CheckSquare size={11} />
                                      <span>{issue.completedSubtasksCount ?? 0}/{issue.subtasksCount}</span>
                                    </span>
                                  )}
                                </div>

                                {issue.assigneeName ? (
                                  <div className="team-assignee-mini" title={`Phụ trách: ${issue.assigneeName}`}>
                                    {issue.assigneeAvatarUrl ? (
                                      <img src={issue.assigneeAvatarUrl} alt={issue.assigneeName} />
                                    ) : (
                                      getInitials(issue.assigneeName, issue.assigneeEmail)
                                    )}
                                  </div>
                                ) : (
                                  <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Chưa giao</span>
                                )}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : activeTab === 'team-schedule' ? (
          /* ── VIEW 2: TEAM SCHEDULE (7-DAY WEEKLY TIMELINE + UNSCHEDULED TRAY + DRAG-TO-DAY) ── */
          <div key="view-schedule" className="team-view-panel">
            <div className="team-schedule-toolbar">
              <div className="team-week-nav">
                <button
                  type="button"
                  className="team-btn-secondary"
                  onClick={() => {
                    const prev = new Date(weekAnchor);
                    prev.setDate(prev.getDate() - 7);
                    setWeekAnchor(prev);
                  }}
                  title="Tuần trước"
                >
                  <ChevronLeft size={15} />
                </button>
                {!isViewingCurrentWeek && (
                  <button
                    type="button"
                    className="team-btn-secondary team-this-week-btn"
                    onClick={() => setWeekAnchor(getMonday(new Date()))}
                    title="Quay về tuần hiện tại"
                  >
                    Tuần này
                  </button>
                )}
                <button
                  type="button"
                  className="team-btn-secondary"
                  onClick={() => {
                    const next = new Date(weekAnchor);
                    next.setDate(next.getDate() + 7);
                    setWeekAnchor(next);
                  }}
                  title="Tuần sau"
                >
                  <ChevronRight size={15} />
                </button>
                <span className="team-week-label">
                  {formatLocalShortDate(weekDays[0])} – {formatLocalShortDate(weekDays[6])}/{weekDays[6].getFullYear()}
                </span>

                {scheduleConflictsSet.size > 0 && (
                  <span className="team-schedule-conflict-pill" title="Có các lịch trùng khung giờ">
                    <AlertTriangle size={12} />
                    <span>{scheduleConflictsSet.size} lịch trùng giờ</span>
                  </span>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={`team-btn-secondary${showUnscheduledDrawer ? ' is-toggled' : ''}`}
                  onClick={() => setShowUnscheduledDrawer((v) => !v)}
                >
                  <Sparkles size={14} />
                  <span>Chưa xếp lịch ({unscheduledIssues.length})</span>
                </button>

              </div>
            </div>

            <div className={`team-schedule-layout${showUnscheduledDrawer ? ' with-tray' : ''}`}>
              <div
                className={`team-schedule-scroll-shell${scheduleFade.left ? ' has-fade-left' : ''}${scheduleFade.right ? ' has-fade-right' : ''}`}
              >
                <div
                  className="team-schedule-grid"
                  ref={scheduleGridRef}
                  onScroll={(e) => {
                    const el = e.currentTarget;
                    const left = el.scrollLeft > 4;
                    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
                    setScheduleFade((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
                  }}
                >
                {weekDays.map((day, idx) => {
                  const dayStr = toLocalDateInput(day);
                  const isToday = dayStr === todayStr;
                  const isDragOver = dragOverDay === dayStr;
                  const dayEvents = filteredIssues
                    .filter((it) => it.startTime && toLocalDateInput(new Date(it.startTime)) === dayStr)
                    .sort((a, b) => new Date(a.startTime!).getTime() - new Date(b.startTime!).getTime());

                  return (
                    <div
                      key={dayStr}
                      className={`team-day-col${isToday ? ' is-today' : ''}${isDragOver ? ' is-drag-over' : ''}`}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dragOverDay !== dayStr) setDragOverDay(dayStr);
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node) && dragOverDay === dayStr) {
                          setDragOverDay(null);
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragOverDay(null);
                        const idStr = e.dataTransfer.getData('text/plain');
                        const droppedId = Number(idStr || draggingIssueId);
                        setDraggingIssueId(null);
                        if (droppedId) {
                          handleRescheduleToDay(droppedId, dayStr);
                        }
                      }}
                    >
                      <div className="team-day-header">
                        <div className="team-day-label">
                          <span className="team-day-name">{DAY_NAMES[idx]}</span>
                          <span className="team-day-num">{day.getDate()}</span>
                        </div>
                        <button
                          type="button"
                          className="team-col-add-btn"
                          onClick={() => openCreateIssueModal({ date: day })}
                          title={`Thêm lịch nhóm ngày ${day.getDate()}/${day.getMonth() + 1}`}
                        >
                          <Plus size={14} />
                        </button>
                      </div>

                      <div className="team-day-events">
                        {dayEvents.length === 0 ? (
                          <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', textAlign: 'center', padding: '18px 4px' }}>
                            Kéo việc vào hoặc bấm +
                          </div>
                        ) : (
                          dayEvents.map((ev) => {
                            const hasConflict = scheduleConflictsSet.has(ev.id);
                            const isDone = ev.boardStatus === 'DONE';
                            return (
                              <div
                                key={ev.id}
                                draggable
                                onDragStart={(e) => {
                                  setDraggingIssueId(ev.id);
                                  e.dataTransfer.setData('text/plain', String(ev.id));
                                }}
                                onDragEnd={() => {
                                  setDraggingIssueId(null);
                                  setDragOverDay(null);
                                }}
                                className={`team-schedule-event ${ev.issueType}${isDone ? ' is-done' : ''}${hasConflict ? ' has-conflict' : ''}`}
                                onClick={() => openEditIssueModal(ev)}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
                                  <span className="team-schedule-event-time">
                                    {formatTimeHHMM(ev.startTime)} – {formatTimeHHMM(ev.endTime)}
                                  </span>
                                  {hasConflict && (
                                    <span className="team-event-conflict-dot" title="Trùng giờ với lịch khác">
                                      <AlertTriangle size={11} />
                                    </span>
                                  )}
                                  {isDone && (
                                    <span className="team-event-done-dot" title="Đã hoàn thành">
                                      <Check size={11} />
                                    </span>
                                  )}
                                </div>
                                <div className="team-schedule-event-title">{ev.title}</div>
                                <div className="team-schedule-event-meta">
                                  <span className="team-issue-key">{ev.issueKey}</span>
                                  {ev.assigneeName && (
                                    <span className="team-assignee-mini" style={{ width: 20, height: 20, fontSize: '0.62rem' }} title={ev.assigneeName}>
                                      {ev.assigneeAvatarUrl ? (
                                        <img src={ev.assigneeAvatarUrl} alt={ev.assigneeName} />
                                      ) : (
                                        getInitials(ev.assigneeName, ev.assigneeEmail)
                                      )}
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  );
                })}
                </div>
              </div>

              {showUnscheduledDrawer && (
                <aside
                  className={`team-unscheduled-tray${dragOverUnscheduled ? ' is-drag-over' : ''}`}
                  aria-label="Công việc chưa xếp lịch"
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (!dragOverUnscheduled) setDragOverUnscheduled(true);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node) && dragOverUnscheduled) {
                      setDragOverUnscheduled(false);
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOverUnscheduled(false);
                    const idStr = e.dataTransfer.getData('text/plain');
                    const droppedId = Number(idStr || draggingIssueId);
                    setDraggingIssueId(null);
                    if (droppedId) {
                      handleUnscheduleIssue(droppedId);
                    }
                  }}
                >
                  <div className="team-tray-header">
                    <div className="team-tray-header-top" style={{ justifyContent: 'center' }}>
                      <strong>Chưa xếp lịch ({unscheduledIssues.length})</strong>
                    </div>
                    <span>Kéo vào ngày để xếp lịch, hoặc kéo ngược vào đây để gỡ giờ</span>
                  </div>
                  <div className="team-tray-list">
                    {unscheduledIssues.length === 0 ? (
                      <div className="team-tray-empty">
                        <Check size={16} />
                        <span>Tất cả công việc đang mở đều đã được xếp lịch.</span>
                      </div>
                    ) : (
                      unscheduledIssues.map((it) => (
                        <div
                          key={it.id}
                          draggable
                          onDragStart={(e) => {
                            setDraggingIssueId(it.id);
                            e.dataTransfer.setData('text/plain', String(it.id));
                          }}
                          onDragEnd={() => {
                            setDraggingIssueId(null);
                            setDragOverDay(null);
                          }}
                          className="team-tray-item"
                          onClick={() => openEditIssueModal(it)}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                            <span className="team-issue-key-group">
                              <span className={`team-type-badge ${it.issueType}`}>
                                {ISSUE_TYPE_ICON[it.issueType]}
                              </span>
                              <span className="team-issue-key">{it.issueKey}</span>
                            </span>
                          </div>
                          <div className="team-tray-title">{it.title}</div>
                        </div>
                      ))
                    )}
                  </div>
                </aside>
              )}
            </div>
          </div>
        ) : activeTab === 'team-list' ? (
          /* ── VIEW 3: JIRA ISSUE LIST / BACKLOG TABLE + INLINE QUICK CREATE ── */
          <div key="view-list" className="team-view-panel">
            <form className="team-quick-create-bar" onSubmit={handleQuickCreateIssue}>
              <Plus size={15} style={{ color: 'var(--primary)', flexShrink: 0 }} />
              <input
                type="text"
                className="team-quick-create-input"
                placeholder="Nhập tên công việc nhóm rồi nhấn Enter để tạo nhanh..."
                value={quickTitle}
                onChange={(e) => setQuickTitle(e.target.value)}
              />
              <HoverSelect
                className="team-inline-select"
                value={quickType}
                onChange={(e) => setQuickType(e.target.value as TeamIssueType)}
                aria-label="Loại việc nhanh"
              >
                <option value="TASK">Task</option>
                <option value="STORY">Story</option>
                <option value="BUG">Bug</option>
                <option value="MEETING">Họp nhóm</option>
              </HoverSelect>
              <HoverSelect
                className="team-inline-select"
                value={quickPriority}
                onChange={(e) => setQuickPriority(e.target.value as TeamPriority)}
                aria-label="Ưu tiên việc nhanh"
              >
                <option value="LOW">Thấp</option>
                <option value="MEDIUM">Trung bình</option>
                <option value="HIGH">Cao</option>
                <option value="URGENT">Khẩn cấp</option>
              </HoverSelect>
              <button
                type="submit"
                className="team-btn-primary"
                style={{ height: 32 }}
                disabled={!quickTitle.trim() || isQuickCreating}
              >
                {isQuickCreating ? <Loader2 size={13} className="auth-spin" /> : <Plus size={14} />}
                <span>Tạo nhanh</span>
              </button>
            </form>

            <div className="team-list-table-wrap">
              <table className="team-list-table">
                <thead>
                  <tr>
                    <th style={{ width: 105 }}>
                      <button type="button" className="team-sort-btn" onClick={() => toggleSort('KEY')}>
                        <span>Mã</span>
                        <ArrowUpDown size={11} />
                      </button>
                    </th>
                    <th>Tiêu đề</th>
                    <th style={{ width: 145 }}>
                      <button type="button" className="team-sort-btn" onClick={() => toggleSort('STATUS')}>
                        <span>Trạng thái</span>
                        <ArrowUpDown size={11} />
                      </button>
                    </th>
                    <th style={{ width: 132 }}>
                      <button type="button" className="team-sort-btn" onClick={() => toggleSort('PRIORITY')}>
                        <span>Ưu tiên</span>
                        <ArrowUpDown size={11} />
                      </button>
                    </th>
                    <th style={{ width: 165 }}>Người phụ trách</th>
                    <th style={{ width: 112 }}>
                      <button type="button" className="team-sort-btn" onClick={() => toggleSort('DUE')}>
                        <span>Hạn chót</span>
                        <ArrowUpDown size={11} />
                      </button>
                    </th>
                    <th style={{ width: 140 }}>Lịch trình</th>
                    <th style={{ width: 65 }}>
                      <button type="button" className="team-sort-btn" onClick={() => toggleSort('SP')}>
                        <span>SP</span>
                        <ArrowUpDown size={11} />
                      </button>
                    </th>
                    <th style={{ width: 70, textAlign: 'right' }}>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedListIssues.length === 0 ? (
                    <tr>
                      <td colSpan={9} style={{ textAlign: 'center', padding: 36, color: 'var(--text-muted)' }}>
                        {hasActiveFilter
                          ? 'Không tìm thấy công việc phù hợp bộ lọc.'
                          : 'Chưa có công việc nào trong nhóm này. Hãy dùng thanh tạo nhanh phía trên!'}
                      </td>
                    </tr>
                  ) : (
                    sortedListIssues.map((issue) => {
                      const dueState = getDueStatus(issue.dueDate, issue.boardStatus);
                      const canDel = canManageTeam || (myMember && issue.reporterId === myMember.userId);
                      return (
                        <tr key={issue.id}>
                          <td>
                            <span className="team-issue-key-group">
                              <span className={`team-type-badge ${issue.issueType}`}>
                                {ISSUE_TYPE_ICON[issue.issueType]}
                              </span>
                              <span className="team-issue-key">{issue.issueKey}</span>
                            </span>
                          </td>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                onClick={() => openEditIssueModal(issue)}
                                className={`team-list-title-btn${issue.boardStatus === 'DONE' ? ' is-done' : ''}`}
                              >
                                {issue.title}
                              </button>
                              {(issue.subtasksCount ?? 0) > 0 && (
                                <span className="team-meta-chip">
                                  <CheckSquare size={10} />
                                  <span>{issue.completedSubtasksCount ?? 0}/{issue.subtasksCount}</span>
                                </span>
                              )}
                            </div>
                          </td>
                          <td>
                            <HoverSelect
                              className="team-inline-select"
                              value={issue.boardStatus === 'BACKLOG' ? 'TODO' : issue.boardStatus}
                              onChange={(e) => handleQuickStatusChange(issue, e.target.value as TeamBoardStatus)}
                              aria-label="Trạng thái công việc"
                            >
                              {BOARD_COLUMNS.map((c) => (
                                <option key={c.id} value={c.id}>{c.label}</option>
                              ))}
                            </HoverSelect>
                          </td>
                          <td>
                            <HoverSelect
                              className="team-inline-select is-priority"
                              value={issue.priority}
                              onChange={(e) => handleQuickPriorityChange(issue, e.target.value as TeamPriority)}
                              aria-label="Độ ưu tiên công việc"
                            >
                              <option value="LOW">Thấp</option>
                              <option value="MEDIUM">Trung bình</option>
                              <option value="HIGH">Cao</option>
                              <option value="URGENT">Khẩn cấp</option>
                            </HoverSelect>
                          </td>
                          <td>
                            <HoverSelect
                              className="team-inline-select is-assignee"
                              value={issue.assigneeId ? String(issue.assigneeId) : ''}
                              onChange={(e) => handleQuickAssigneeChange(issue, e.target.value)}
                              aria-label="Người phụ trách"
                            >
                              <option value="">Chưa giao</option>
                              {workspace.members.map((m) => (
                                <option key={m.userId} value={String(m.userId)}>
                                  {m.fullName}
                                </option>
                              ))}
                            </HoverSelect>
                          </td>
                          <td>
                            {dueState && issue.dueDate ? (
                              <span className={`team-due-badge is-${dueState}`}>
                                {formatShortDate(issue.dueDate)}
                              </span>
                            ) : (
                              <span style={{ color: 'var(--text-muted)' }}>—</span>
                            )}
                          </td>
                          <td style={{ fontSize: '0.76rem', color: 'var(--text-3)', fontVariantNumeric: 'tabular-nums' }}>
                            {issue.startTime && issue.endTime
                              ? `${formatShortDate(issue.startTime)} · ${formatTimeHHMM(issue.startTime)}–${formatTimeHHMM(issue.endTime)}`
                              : '—'}
                          </td>
                          <td style={{ fontWeight: 700, color: 'var(--text-3)', fontVariantNumeric: 'tabular-nums' }}>
                            {issue.storyPoints != null ? issue.storyPoints : '—'}
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              <button
                                type="button"
                                className="cat-action-btn"
                                onClick={() => openEditIssueModal(issue)}
                                title={`Chi tiết ${issue.issueKey}`}
                                style={{ width: 26, height: 26, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 6 }}
                              >
                                <Edit3 size={13} />
                              </button>
                              {canDel && (
                                <button
                                  type="button"
                                  className="cat-action-btn delete-btn"
                                  onClick={() =>
                                    setConfirmState({
                                      kind: 'delete-issue',
                                      issue,
                                      title: `Xóa công việc ${issue.issueKey}`,
                                      message: `Bạn có chắc chắn muốn xóa công việc "${issue.title}" khỏi nhóm?`,
                                      warningNote: 'Toàn bộ checklist việc con, bình luận và lịch trình gắn với công việc này sẽ bị xóa vĩnh viễn.',
                                      confirmText: 'Xóa công việc',
                                    })
                                  }
                                  title={`Xóa ${issue.issueKey}`}
                                  style={{ width: 26, height: 26, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 6 }}
                                >
                                  <Trash2 size={13} />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : activeTab === 'team-analytics' ? (
          /* ── VIEW 5: TEAM PERFORMANCE SUMMARY (TÓM TẮT HIỆU SUẤT NHÓM) ── */
          (() => {
            const todoCount = issues.filter((it) => it.boardStatus === 'TODO' || it.boardStatus === 'BACKLOG').length;
            const inProgressCount = issues.filter((it) => it.boardStatus === 'IN_PROGRESS').length;
            const inReviewCount = issues.filter((it) => it.boardStatus === 'IN_REVIEW').length;
            const doneSp = issues.filter((it) => it.boardStatus === 'DONE' || it.boardStatus === 'ARCHIVED').reduce((sum, it) => sum + (it.storyPoints || 0), 0);
            const overdueCount = issues.filter((it) => getDueStatus(it.dueDate, it.boardStatus) === 'overdue').length;
            const unassignedCount = issues.filter((it) => it.boardStatus !== 'DONE' && !it.assigneeId).length;
            const scheduledCount = issues.filter((it) => it.startTime && it.endTime).length;

            const statusRows = [
              { id: 'TODO', label: 'Cần làm / Backlog', count: todoCount, color: '#64748B' },
              { id: 'IN_PROGRESS', label: 'Đang làm', count: inProgressCount, color: '#3B82F6' },
              { id: 'IN_REVIEW', label: 'Chờ duyệt', count: inReviewCount, color: '#D97706' },
              { id: 'DONE', label: 'Hoàn thành', count: doneCount, color: '#10B981' },
            ];

            const priorityRows: { id: TeamPriority; label: string; color: string; count: number }[] = [
              { id: 'URGENT', label: 'Khẩn cấp', color: '#EF4444', count: issues.filter((i) => i.priority === 'URGENT').length },
              { id: 'HIGH', label: 'Cao', color: '#F59E0B', count: issues.filter((i) => i.priority === 'HIGH').length },
              { id: 'MEDIUM', label: 'Trung bình', color: '#3B82F6', count: issues.filter((i) => i.priority === 'MEDIUM').length },
              { id: 'LOW', label: 'Thấp', color: '#10B981', count: issues.filter((i) => i.priority === 'LOW').length },
            ];

            const typeRows: { id: TeamIssueType; label: string; count: number }[] = [
              { id: 'TASK', label: 'Task', count: issues.filter((i) => i.issueType === 'TASK').length },
              { id: 'STORY', label: 'Story', count: issues.filter((i) => i.issueType === 'STORY').length },
              { id: 'BUG', label: 'Bug', count: issues.filter((i) => i.issueType === 'BUG').length },
              { id: 'MEETING', label: 'Họp nhóm', count: issues.filter((i) => i.issueType === 'MEETING').length },
            ];

            const memberPerf = workspace.members
              .map((m) => {
                const mine = issues.filter((it) => it.assigneeId === m.userId);
                const done = mine.filter((it) => it.boardStatus === 'DONE' || it.boardStatus === 'ARCHIVED').length;
                const active = mine.filter((it) => it.boardStatus === 'IN_PROGRESS' || it.boardStatus === 'IN_REVIEW').length;
                const overdue = mine.filter((it) => getDueStatus(it.dueDate, it.boardStatus) === 'overdue').length;
                const sp = mine.reduce((s, it) => s + (it.storyPoints || 0), 0);
                const pct = mine.length > 0 ? Math.round((done / mine.length) * 100) : 0;
                return { member: m, total: mine.length, done, active, overdue, sp, pct };
              })
              .sort((a, b) => b.done - a.done || b.pct - a.pct || b.total - a.total);

            const kpiCardsMap: Record<string, React.ReactNode> = {
              completion: (
                <>
                  <div className="team-kpi-head">
                    <span className="team-kpi-label"><GripVertical size={12} className="team-drag-handle" /> Tỷ lệ hoàn thành</span>
                    <span className="team-kpi-icon is-success"><Target size={14} /></span>
                  </div>
                  <div className="team-kpi-value">{progressPct}%</div>
                  <div className="team-kpi-sub">{doneCount}/{totalCount} việc hoàn thành</div>
                  <div className="team-kpi-bar">
                    <span style={{ width: `${progressPct}%`, background: '#10B981' }} />
                  </div>
                </>
              ),
              active: (
                <>
                  <div className="team-kpi-head">
                    <span className="team-kpi-label"><GripVertical size={12} className="team-drag-handle" /> Đang triển khai</span>
                    <span className="team-kpi-icon is-info"><TrendingUp size={14} /></span>
                  </div>
                  <div className="team-kpi-value">{inProgressCount + inReviewCount}</div>
                  <div className="team-kpi-sub">{inProgressCount} đang làm · {inReviewCount} chờ duyệt</div>
                </>
              ),
              points: (
                <>
                  <div className="team-kpi-head">
                    <span className="team-kpi-label"><GripVertical size={12} className="team-drag-handle" /> Khối lượng (SP)</span>
                    <span className="team-kpi-icon is-primary"><BarChart3 size={14} /></span>
                  </div>
                  <div className="team-kpi-value">
                    {doneSp}<span className="team-kpi-denom">/{totalStoryPoints} SP</span>
                  </div>
                  <div className="team-kpi-sub">{scheduledCount} việc đã xếp khung giờ</div>
                </>
              ),
              attention: (
                <>
                  <div className="team-kpi-head">
                    <span className="team-kpi-label"><GripVertical size={12} className="team-drag-handle" /> Cần chú ý</span>
                    <span className={`team-kpi-icon ${overdueCount > 0 ? 'is-danger' : 'is-warn'}`}>
                      <AlertTriangle size={14} />
                    </span>
                  </div>
                  <div className={`team-kpi-value${overdueCount > 0 ? ' is-danger' : ''}`}>
                    {overdueCount}
                  </div>
                  <div className="team-kpi-sub">
                    {overdueCount} quá hạn · {unassignedCount} chưa giao
                  </div>
                </>
              ),
            };

            const panelsMap: Record<string, React.ReactNode> = {
              'ai-review': (
                <>
                  <div className="team-analytics-card-head">
                    <h2 className="team-members-card-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <GripVertical size={14} className="team-drag-handle" />
                      <Sparkles size={15} style={{ color: 'var(--primary)' }} />
                      <span>Đánh giá từ Trợ lý AI</span>
                    </h2>
                    <button
                      type="button"
                      className="team-btn-secondary"
                      style={{ height: 28, padding: '0 9px', fontSize: '0.74rem' }}
                      onClick={handleRefreshTeamAiInsight}
                      disabled={isLoadingTeamAiInsight}
                      title="Phân tích sâu hiệu suất & rủi ro nhóm bằng AI"
                    >
                      {isLoadingTeamAiInsight ? <Loader2 size={12} className="auth-spin" /> : <RefreshCw size={12} />}
                      <span>Phân tích AI</span>
                    </button>
                  </div>

                  {isLoadingTeamAiInsight && !teamAiInsight ? (
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', padding: '8px 0' }}>
                      Đang phân tích hiệu suất đội nhóm...
                    </div>
                  ) : teamAiInsight ? (
                    <div className="team-ai-review-body">
                      <p className="team-ai-review-summary">{teamAiInsight.aiMessage}</p>
                      {teamAiInsight.riskAlerts && teamAiInsight.riskAlerts.length > 0 && (
                        <ul className="team-ai-risk-list">
                          {teamAiInsight.riskAlerts.map((risk, idx) => (
                            <li key={idx}>
                              <AlertTriangle size={12} style={{ color: 'var(--warning-text, #D97706)', flexShrink: 0, marginTop: 2 }} />
                              <span>{risk}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ) : (
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                      Bấm <strong>Phân tích AI</strong> để nhận đánh giá tiến độ và gợi ý cân bằng tải cho nhóm.
                    </div>
                  )}
                </>
              ),
              breakdown: (
                <>
                  <div className="team-analytics-card-head">
                    <h2 className="team-members-card-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <GripVertical size={14} className="team-drag-handle" />
                      <span>Phân bổ công việc nhóm</span>
                    </h2>
                    <span className="team-col-count">{totalCount} việc</span>
                  </div>

                  <div className="team-analytics-bars">
                    {statusRows.map((row) => {
                      const pct = totalCount > 0 ? Math.round((row.count / totalCount) * 100) : 0;
                      return (
                        <div key={row.id} className="team-analytics-bar-row">
                          <div className="team-analytics-bar-meta">
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                              <span style={{ width: 8, height: 8, borderRadius: '50%', background: row.color }} />
                              <span>{row.label}</span>
                            </span>
                            <strong>{row.count} ({pct}%)</strong>
                          </div>
                          <div className="team-analytics-bar-track">
                            <span style={{ width: `${pct}%`, background: row.color }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="team-analytics-divider" />

                  <div className="team-analytics-subgrid">
                    <div>
                      <div className="team-analytics-sublabel">Theo độ ưu tiên</div>
                      <div className="team-analytics-chips">
                        {priorityRows.map((p) => (
                          <span key={p.id} className="team-analytics-chip">
                            <span style={{ width: 7, height: 7, borderRadius: '50%', background: p.color }} />
                            <span>{p.label}</span>
                            <strong>{p.count}</strong>
                          </span>
                        ))}
                      </div>
                    </div>
                    <div>
                      <div className="team-analytics-sublabel">Theo loại công việc</div>
                      <div className="team-analytics-chips">
                        {typeRows.map((tr) => (
                          <span key={tr.id} className="team-analytics-chip">
                            <span className={`team-type-badge ${tr.id}`} style={{ width: 18, height: 18 }}>
                              {ISSUE_TYPE_ICON[tr.id]}
                            </span>
                            <span>{tr.label}</span>
                            <strong>{tr.count}</strong>
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </>
              ),
              members: (
                <>
                  <div className="team-analytics-card-head">
                    <h2 className="team-members-card-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <GripVertical size={14} className="team-drag-handle" />
                      <span>Hiệu suất theo thành viên</span>
                    </h2>
                    <span className="team-col-count">{workspace.members.length} người</span>
                  </div>

                  <div className="team-analytics-members">
                    {memberPerf.map(({ member, total, done, active, overdue, sp, pct }) => (
                      <button
                        key={member.userId}
                        type="button"
                        className="team-analytics-member-row"
                        onClick={() => {
                          setOnlyMyIssues(false);
                          setFilterAssigneeId(member.userId);
                          onTabChange('team-board');
                        }}
                        title={`Xem công việc của ${member.fullName} trên Bảng Kanban`}
                      >
                        <div className="team-member-avatar" style={{ width: 30, height: 30, fontSize: '0.74rem' }}>
                          {member.avatarUrl ? (
                            <img src={member.avatarUrl} alt={member.fullName} />
                          ) : (
                            getInitials(member.fullName, member.email)
                          )}
                        </div>
                        <div className="team-analytics-member-body">
                          <div className="team-analytics-member-top">
                            <span className="team-analytics-member-name">{member.fullName}</span>
                            <span className="team-analytics-member-role">
                              {member.role === 'OWNER'
                                ? 'Trưởng nhóm'
                                : member.role === 'ADMIN'
                                  ? 'Phó nhóm'
                                  : 'Thành viên'}
                            </span>
                            <span className="team-analytics-member-pct">{pct}%</span>
                          </div>
                          <div className="team-analytics-bar-track" style={{ height: 5 }}>
                            <span style={{ width: `${pct}%`, background: 'var(--primary)' }} />
                          </div>
                          <div className="team-analytics-member-stats">
                            <span>{done}/{total} hoàn thành</span>
                            <span>·</span>
                            <span>{active} đang xử lý</span>
                            {sp > 0 && (
                              <>
                                <span>·</span>
                                <span>{sp} SP</span>
                              </>
                            )}
                            {overdue > 0 && (
                              <>
                                <span>·</span>
                                <span style={{ color: 'var(--danger-text)', fontWeight: 700 }}>{overdue} quá hạn</span>
                              </>
                            )}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </>
              ),
            };

            return (
              <div key="view-analytics" className="team-view-panel team-analytics-wrap is-compact">
                {/* 4 Draggable KPI Summary Cards */}
                <div className="team-analytics-kpis">
                  {kpiOrder.map((id) => (
                    <div
                      key={id}
                      draggable
                      onDragStart={() => setDraggingKpiId(id)}
                      onDragEnd={() => setDraggingKpiId(null)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (!draggingKpiId || draggingKpiId === id) return;
                        const next = reorderList(kpiOrder, draggingKpiId, id);
                        setKpiOrder(next);
                        setDraggingKpiId(null);
                        try {
                          localStorage.setItem('smarttask_team_kpi_order', JSON.stringify(next));
                        } catch {}
                      }}
                      className={`team-kpi-card is-draggable${draggingKpiId === id ? ' is-dragging-card' : ''}`}
                      title="Kéo thả để sắp xếp lại vị trí thẻ"
                    >
                      {kpiCardsMap[id]}
                    </div>
                  ))}
                </div>

                {/* Draggable Analytics Panels (AI Review + Breakdown + Member Performance) */}
                <div className="team-analytics-grid is-compact">
                  {panelOrder.map((pid) => (
                    <section
                      key={pid}
                      draggable
                      onDragStart={() => setDraggingPanelId(pid)}
                      onDragEnd={() => setDraggingPanelId(null)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (!draggingPanelId || draggingPanelId === pid) return;
                        const next = reorderList(panelOrder, draggingPanelId, pid);
                        setPanelOrder(next);
                        setDraggingPanelId(null);
                        try {
                          localStorage.setItem('smarttask_team_panel_order', JSON.stringify(next));
                        } catch {}
                      }}
                      className={`team-analytics-card is-draggable${pid === 'ai-review' ? ' is-ai-card' : ''}${draggingPanelId === pid ? ' is-dragging-card' : ''}`}
                    >
                      {panelsMap[pid]}
                    </section>
                  ))}
                </div>
              </div>
            );
          })()
        ) : (
          /* ── VIEW 4: TEAM MEMBERS, WORKLOAD & INVITE (FULL-WIDTH 2-COLUMN BALANCED LAYOUT) ── */
          <div key="view-members" className="team-view-panel">
            <div className={`team-members-layout${canManageTeam ? ' has-aside' : ''}`}>
              {/* Left Column: Member Directory + Role Reference */}
              <div className="team-members-main">
                <section className="team-members-card">
                  <div className="team-members-card-head">
                    <div className="team-members-card-title-group">
                      <div className="team-members-head-icon">
                        <Users size={16} />
                      </div>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <h2 className="team-members-card-title">Thành viên nhóm</h2>
                          <span className="team-col-count">{workspace.members.length}</span>
                        </div>
                        <p className="team-members-card-sub">
                          {doneCount}/{totalCount} công việc hoàn thành
                          {totalStoryPoints > 0 ? ` · ${totalStoryPoints} SP tổng khối lượng` : ''}
                        </p>
                      </div>
                    </div>

                    {workspace.members.length > 3 && (
                      <div className="team-search-wrap team-member-search-wrap">
                        <Search size={13} />
                        <input
                          type="text"
                          className="team-search-input"
                          placeholder="Tìm thành viên..."
                          value={memberSearch}
                          onChange={(e) => setMemberSearch(e.target.value)}
                        />
                      </div>
                    )}
                  </div>

                  <div className="team-members-list">
                    {filteredMembers.length === 0 ? (
                      <div className="team-members-empty">
                        Không tìm thấy thành viên phù hợp với từ khóa "{memberSearch}".
                      </div>
                    ) : (
                      filteredMembers.map((m) => {
                        const isOwner = m.role === 'OWNER';
                        const isAdmin = m.role === 'ADMIN';
                        const isMe = Boolean(
                          currentUserEmail && m.email.toLowerCase() === currentUserEmail.toLowerCase()
                        );
                        const wl = workloadByUserId[m.userId] || { total: 0, done: 0, sp: 0 };
                        const memberPct = wl.total > 0 ? Math.round((wl.done / wl.total) * 100) : 0;
                        const canOwnerEditRole = isWorkspaceOwner && !isOwner && !isMe;
                        const canRemoveThisMember =
                          !isOwner &&
                          !isMe &&
                          (isWorkspaceOwner || (workspace.myRole === 'ADMIN' && m.role === 'MEMBER'));

                        return (
                          <div key={m.userId} className="team-member-row">
                            <div className="team-member-info">
                              <div className="team-member-avatar">
                                {m.avatarUrl ? <img src={m.avatarUrl} alt={m.fullName} /> : getInitials(m.fullName, m.email)}
                              </div>
                              <div style={{ minWidth: 0 }}>
                                <div className="team-member-name">
                                  <span>{m.fullName}</span>
                                  {isMe && <span className="team-member-me-pill">Bạn</span>}
                                </div>
                                <div className="team-member-email">{m.email}</div>
                                <div className="team-member-workload">
                                  <span>{wl.total} việc được giao</span>
                                  <span>·</span>
                                  <span>{wl.done} hoàn thành</span>
                                  {wl.sp > 0 && (
                                    <>
                                      <span>·</span>
                                      <span>{wl.sp} SP</span>
                                    </>
                                  )}
                                  {wl.total > 0 && (
                                    <span className="team-member-wl-bar" title={`Hoàn thành ${memberPct}%`}>
                                      <span style={{ width: `${memberPct}%` }} />
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="team-member-controls">
                              {isOwner ? (
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                  <span className="team-role-badge is-owner">
                                    <Crown size={12} />
                                    <span>Trưởng nhóm</span>
                                  </span>
                                  {isMe && (
                                    <button
                                      type="button"
                                      className="team-btn-danger-outline"
                                      style={{ height: 30, padding: '0 10px', fontSize: '0.75rem' }}
                                      onClick={() => {
                                        const isSoleMember = workspace.members.length <= 1;
                                        setConfirmState({
                                          kind: 'leave-team',
                                          memberUserId: m.userId,
                                          title: `Rời khỏi nhóm "${workspace.name}"`,
                                          message: isSoleMember
                                            ? `Bạn là thành viên duy nhất trong "${workspace.name}". Bạn có chắc chắn muốn rời và xóa không gian nhóm này không?`
                                            : `Bạn có chắc chắn muốn rời khỏi không gian nhóm "${workspace.name}" không?`,
                                          warningNote: isSoleMember
                                            ? 'Toàn bộ công việc, checklist và lịch trình của nhóm sẽ bị xóa vĩnh viễn.'
                                            : 'Quyền Trưởng nhóm sẽ tự động chuyển cho thành viên kế tiếp và toàn bộ công việc đang giao cho bạn sẽ được chuyển về Backlog.',
                                          confirmText: isSoleMember ? 'Rời & xóa nhóm' : 'Rời nhóm',
                                        });
                                      }}
                                    >
                                      <LogOut size={12} />
                                      <span>Rời nhóm</span>
                                    </button>
                                  )}
                                </div>
                              ) : canOwnerEditRole ? (
                                <>
                                  <HoverSelect
                                    className="team-inline-select is-role"
                                    value={m.role as TeamMemberRole}
                                    onChange={(e) => {
                                      const nextRole = e.target.value as TeamMemberRole;
                                      if (nextRole === 'OWNER') {
                                        setConfirmState({
                                          kind: 'transfer-owner',
                                          memberUserId: m.userId,
                                          title: `Chuyển quyền Trưởng nhóm cho ${m.fullName}`,
                                          message: `Bạn có chắc chắn muốn chuyển quyền Trưởng nhóm "${workspace.name}" cho ${m.fullName} (${m.email}) không?`,
                                          warningNote: 'Sau khi chuyển quyền, bạn sẽ trở thành Phó nhóm của nhóm này.',
                                          confirmText: 'Chuyển quyền',
                                        });
                                        return;
                                      }
                                      handleChangeMemberRole(m.userId, nextRole);
                                    }}
                                    aria-label={`Vai trò của ${m.fullName}`}
                                  >
                                    <option value="MEMBER">Thành viên</option>
                                    <option value="ADMIN">Phó nhóm</option>
                                    <option value="OWNER">Trưởng nhóm</option>
                                  </HoverSelect>
                                  <button
                                    type="button"
                                    className="cat-action-btn delete-btn team-member-remove-btn"
                                    onClick={() =>
                                      setConfirmState({
                                        kind: 'remove-member',
                                        memberUserId: m.userId,
                                        title: `Gỡ ${m.fullName} khỏi nhóm`,
                                        message: `Bạn có chắc chắn muốn gỡ ${m.fullName} (${m.email}) khỏi dự án "${workspace.name}" không?`,
                                        warningNote: 'Các công việc đang giao cho thành viên này sẽ tự động chuyển về Backlog và bỏ phân công.',
                                        confirmText: 'Gỡ thành viên',
                                      })
                                    }
                                    title={`Gỡ ${m.fullName} khỏi nhóm`}
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </>
                              ) : (
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                  <span className={`team-role-badge ${isAdmin ? 'is-admin' : 'is-member'}`}>
                                    <Shield size={11} />
                                    <span>{isAdmin ? 'Phó nhóm' : 'Thành viên'}</span>
                                  </span>
                                  {canRemoveThisMember && (
                                    <button
                                      type="button"
                                      className="cat-action-btn delete-btn team-member-remove-btn"
                                      onClick={() =>
                                        setConfirmState({
                                          kind: 'remove-member',
                                          memberUserId: m.userId,
                                          title: `Gỡ ${m.fullName} khỏi nhóm`,
                                          message: `Bạn có chắc chắn muốn gỡ ${m.fullName} (${m.email}) khỏi dự án "${workspace.name}" không?`,
                                          warningNote: 'Các công việc đang giao cho thành viên này sẽ tự động chuyển về Backlog và bỏ phân công.',
                                          confirmText: 'Gỡ thành viên',
                                        })
                                      }
                                      title={`Gỡ ${m.fullName} khỏi nhóm`}
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  )}
                                  {isMe && (
                                    <button
                                      type="button"
                                      className="team-btn-danger-outline"
                                      style={{ height: 30, padding: '0 10px', fontSize: '0.75rem' }}
                                      onClick={() =>
                                        setConfirmState({
                                          kind: 'leave-team',
                                          memberUserId: m.userId,
                                          title: `Rời khỏi nhóm "${workspace.name}"`,
                                          message: `Bạn có chắc chắn muốn rời khỏi không gian nhóm "${workspace.name}" không?`,
                                          warningNote: 'Toàn bộ công việc đang giao cho bạn sẽ tự động chuyển về Backlog và bỏ phân công.',
                                          confirmText: 'Rời nhóm',
                                        })
                                      }
                                    >
                                      <LogOut size={12} />
                                      <span>Rời nhóm</span>
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </section>

                <div className="team-roles-legend">
                  <div className="team-role-legend-item">
                    <div className="team-role-legend-head">
                      <span className="team-role-dot is-owner" />
                      <strong>Trưởng nhóm</strong>
                    </div>
                    <span>Toàn quyền quản lý dự án, phân quyền Phó nhóm, chuyển nhượng và xóa nhóm.</span>
                  </div>
                  <div className="team-role-legend-item">
                    <div className="team-role-legend-head">
                      <span className="team-role-dot is-admin" />
                      <strong>Phó nhóm</strong>
                    </div>
                    <span>Sửa thông tin dự án, mời/gỡ thành viên, bật liên kết mời và quản lý công việc.</span>
                  </div>
                  <div className="team-role-legend-item">
                    <div className="team-role-legend-head">
                      <span className="team-role-dot is-member" />
                      <strong>Thành viên</strong>
                    </div>
                    <span>Tạo, kéo thả trạng thái, checklist AI và bình luận công việc nhóm.</span>
                  </div>
                </div>
              </div>

              {/* Right Column: Invite by Email & Invite Link Controls */}
              {canManageTeam && (
                <aside className="team-members-aside">
                  <div className="team-invite-card">
                    <div className="team-aside-card-head">
                      <div className="team-members-head-icon">
                        <UserPlus size={15} />
                      </div>
                      <div>
                        <strong className="team-aside-card-title">Mời thành viên vào nhóm</strong>
                        <p className="team-aside-card-desc">
                          Nhập email tài khoản SmartTask để thêm trực tiếp vào <strong>{workspace.name}</strong>.
                        </p>
                      </div>
                    </div>

                    <form className="team-invite-form-stacked" onSubmit={handleInviteMember}>
                      <input
                        type="email"
                        required
                        className="team-invite-input"
                        placeholder="thanhvien@gmail.com"
                        value={inviteEmail}
                        onChange={(e) => setInviteEmail(e.target.value)}
                      />
                      <div className="team-invite-form-actions">
                        {isWorkspaceOwner ? (
                          <HoverSelect
                            className="team-filter-select is-invite-role"
                            value={inviteRole}
                            onChange={(e) => setInviteRole(e.target.value as 'MEMBER' | 'ADMIN')}
                            aria-label="Vai trò thành viên mới"
                          >
                            <option value="MEMBER">Thành viên</option>
                            <option value="ADMIN">Phó nhóm</option>
                          </HoverSelect>
                        ) : (
                          <span className="team-role-badge is-member" style={{ height: 36, padding: '0 12px' }}>
                            <Shield size={12} />
                            <span>Vai trò: Thành viên</span>
                          </span>
                        )}
                        <button type="submit" className="team-btn-primary team-invite-submit-btn" disabled={isInviting}>
                          {isInviting ? <Loader2 size={14} className="auth-spin" /> : <Plus size={15} />}
                          <span>Thêm vào nhóm</span>
                        </button>
                      </div>
                    </form>
                  </div>

                  <div className="team-invite-link-card">
                    <div className="team-invite-link-head">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                        <div className="team-members-head-icon">
                          <Link2 size={15} />
                        </div>
                        <strong className="team-aside-card-title">Liên kết & mã mời nhóm</strong>
                      </div>
                      <button
                        type="button"
                        className={`team-invite-toggle ${workspace.inviteCode ? 'is-on' : ''}`}
                        disabled={isInviteLinkBusy}
                        onClick={() =>
                          handleConfigureTeamInviteLink({
                            enabled: !workspace.inviteCode,
                            defaultRole: isWorkspaceOwner ? (workspace.inviteDefaultRole || 'MEMBER') : 'MEMBER',
                          })
                        }
                      >
                        {workspace.inviteCode ? 'Đang bật' : 'Bật link mời'}
                      </button>
                    </div>
                    {workspace.inviteCode ? (
                      <>
                        <div className="team-invite-link-row">
                          <input
                            type="text"
                            readOnly
                            className="team-invite-input team-invite-url-input"
                            value={buildTeamInviteUrl(workspace.inviteCode)}
                            onFocus={(e) => e.target.select()}
                          />
                          <button
                            type="button"
                            className="team-btn-secondary"
                            style={{ height: 36, flexShrink: 0 }}
                            onClick={() =>
                              handleCopyTeamText(
                                buildTeamInviteUrl(workspace.inviteCode!),
                                'url'
                              )
                            }
                          >
                            {copiedTeamKey === 'url' ? <Check size={13} /> : <Copy size={13} />}
                            <span>{copiedTeamKey === 'url' ? 'Đã chép' : 'Chép link'}</span>
                          </button>
                        </div>
                        <div className="team-invite-link-footer">
                          <button
                            type="button"
                            className="team-invite-code-pill"
                            onClick={() => handleCopyTeamText(workspace.inviteCode!, 'code')}
                            title="Bấm để sao chép mã mời"
                          >
                            <span>Mã mời: <strong>{workspace.inviteCode}</strong></span>
                            {copiedTeamKey === 'code' ? <Check size={12} /> : <Copy size={12} />}
                          </button>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            {isWorkspaceOwner ? (
                              <HoverSelect
                                className="team-inline-select is-role"
                                value={workspace.inviteDefaultRole || 'MEMBER'}
                                disabled={isInviteLinkBusy}
                                onChange={(e) =>
                                  handleConfigureTeamInviteLink({
                                    enabled: true,
                                    defaultRole: e.target.value as 'MEMBER' | 'ADMIN',
                                  })
                                }
                                aria-label="Vai trò mặc định khi tham gia qua link"
                              >
                                <option value="MEMBER">Vào làm Thành viên</option>
                                <option value="ADMIN">Vào làm Phó nhóm</option>
                              </HoverSelect>
                            ) : (
                              <span className={`team-role-badge ${workspace.inviteDefaultRole === 'ADMIN' ? 'is-admin' : 'is-member'}`}>
                                <span>
                                  {workspace.inviteDefaultRole === 'ADMIN'
                                    ? 'Vào làm Phó nhóm'
                                    : 'Vào làm Thành viên'}
                                </span>
                              </span>
                            )}
                            <button
                              type="button"
                              className="team-btn-secondary"
                              style={{ height: 30, padding: '0 9px' }}
                              disabled={isInviteLinkBusy || (!isWorkspaceOwner && workspace.inviteDefaultRole === 'ADMIN')}
                              onClick={() =>
                                handleConfigureTeamInviteLink({
                                  enabled: true,
                                  defaultRole: isWorkspaceOwner ? (workspace.inviteDefaultRole || 'MEMBER') : 'MEMBER',
                                  regenerate: true,
                                })
                              }
                              title={
                                !isWorkspaceOwner && workspace.inviteDefaultRole === 'ADMIN'
                                  ? 'Chỉ Trưởng nhóm mới có thể đổi mã mời Phó nhóm'
                                  : 'Tạo mã mời mới (vô hiệu hóa mã cũ)'
                              }
                            >
                              <RefreshCw size={12} className={isInviteLinkBusy ? 'auth-spin' : ''} />
                            </button>
                          </div>
                        </div>
                      </>
                    ) : (
                      <p className="team-aside-card-desc" style={{ margin: 0 }}>
                        Bật liên kết để tạo mã mời cố định chia sẻ nhanh cho đồng đội; bạn có thể đổi mã mới hoặc tắt bất cứ lúc nào.
                      </p>
                    )}
                  </div>
                </aside>
              )}
            </div>
          </div>
        )}
      </div>

      {/* ── Rich Team Issue Create / Edit Modal (with Subtasks AI Breakdown, Due Date & Comments) ── */}
      <TeamIssueModal
        isOpen={isIssueModalOpen}
        workspace={workspace}
        issue={editingIssue}
        preset={issuePreset}
        allIssues={issues}
        currentUserEmail={currentUserEmail}
        canManageTeam={canManageTeam}
        onClose={() => setIsIssueModalOpen(false)}
        onSaved={async (saved, isNew) => {
          setIssues((prev) =>
            isNew ? [saved, ...prev] : prev.map((it) => (it.id === saved.id ? saved : it))
          );
          await onRefreshWorkspaces();
        }}
        onRequestDelete={(issue) =>
          setConfirmState({
            kind: 'delete-issue',
            issue,
            title: `Xóa công việc ${issue.issueKey}`,
            message: `Bạn có chắc chắn muốn xóa công việc "${issue.title}" khỏi nhóm?`,
            warningNote: 'Toàn bộ checklist việc con, bình luận và lịch trình gắn với công việc này sẽ bị xóa vĩnh viễn.',
            confirmText: 'Xóa công việc',
          })
        }
        onCountsChanged={handleIssueCountsChanged}
        onShareIssue={onShareIssue}
        onShowToast={onShowToast}
      />

      {/* ── Team Settings Modal ── */}
      <TeamSettingsModal
        isOpen={isSettingsOpen}
        workspace={workspace}
        onClose={() => setIsSettingsOpen(false)}
        onUpdated={async () => {
          await onRefreshWorkspaces();
          await loadIssues(workspace.id);
        }}
        onRequestDeleteWorkspace={() =>
          setConfirmState({
            kind: 'delete-team',
            title: `Xóa không gian nhóm "${workspace.name}"`,
            message: `Bạn có chắc chắn muốn xóa vĩnh viễn không gian nhóm "${workspace.name}" (${workspace.projectKey}) không?`,
            warningNote: 'Toàn bộ công việc, checklist, bình luận, lịch trình và danh sách thành viên trong nhóm này sẽ bị xóa vĩnh viễn.',
            confirmText: 'Xóa không gian nhóm',
          })
        }
        onRequestLeaveWorkspace={() => {
          if (!myMember) return;
          setConfirmState({
            kind: 'leave-team',
            memberUserId: myMember.userId,
            title: `Rời khỏi nhóm "${workspace.name}"`,
            message: `Bạn có chắc chắn muốn rời khỏi không gian nhóm "${workspace.name}" không?`,
            warningNote: 'Bạn sẽ không còn quyền xem bảng Kanban và lịch trình nhóm này nữa.',
            confirmText: 'Rời nhóm',
          });
        }}
        onShowToast={onShowToast}
      />

      {/* ── Prompt Time Modal when dragging from Unscheduled onto a Calendar Day ── */}
      {shouldRenderDropModal && cachedDropSchedule && typeof document !== 'undefined' && createPortal(
        <div
          className={`team-modal-backdrop${isClosingDropModal ? ' is-closing' : ''}`}
          onClick={() => !cachedDropSchedule.isSubmitting && setPendingDropSchedule(null)}
        >
          <div
            className={`team-modal${isClosingDropModal ? ' is-closing' : ''}`}
            style={{ maxWidth: 420, width: '92vw' }}
            role="dialog"
            aria-modal="true"
            aria-label="Chọn thời gian xếp lịch"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="team-modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Clock size={17} style={{ color: 'var(--primary)' }} />
                <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: 'var(--text)' }}>
                  Chọn thời gian xếp lịch
                </h2>
              </div>
              <button
                type="button"
                className="team-col-add-btn"
                onClick={() => !cachedDropSchedule.isSubmitting && setPendingDropSchedule(null)}
                title="Đóng"
                aria-label="Đóng"
              >
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleConfirmPendingDropSchedule}>
              <div className="team-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ fontSize: '0.86rem', color: 'var(--text)' }}>
                  <span className="team-issue-key" style={{ marginRight: 6 }}>{cachedDropSchedule.issue.issueKey}</span>
                  <strong>{cachedDropSchedule.issue.title}</strong>
                </div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  Ngày thực hiện: <strong>{formatShortDate(toLocalOffsetIso(cachedDropSchedule.targetDayStr, '09:00'))}</strong>
                </div>
                <div className="team-modal-grid-2">
                  <div className="team-form-field">
                    <label className="team-form-label">Bắt đầu</label>
                    <Time24Input
                      value={cachedDropSchedule.startTime}
                      onChange={(val) =>
                        setPendingDropSchedule((prev) => (prev ? { ...prev, startTime: val } : null))
                      }
                    />
                  </div>
                  <div className="team-form-field">
                    <label className="team-form-label">Kết thúc</label>
                    <Time24Input
                      value={cachedDropSchedule.endTime}
                      onChange={(val) =>
                        setPendingDropSchedule((prev) => (prev ? { ...prev, endTime: val } : null))
                      }
                    />
                  </div>
                </div>
              </div>
              <div className="team-modal-footer">
                <button
                  type="button"
                  className="team-btn-secondary"
                  disabled={cachedDropSchedule.isSubmitting}
                  onClick={() => setPendingDropSchedule(null)}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="team-btn-primary"
                  disabled={cachedDropSchedule.isSubmitting || cachedDropSchedule.endTime <= cachedDropSchedule.startTime}
                >
                  {cachedDropSchedule.isSubmitting ? <Loader2 size={14} className="auth-spin" /> : <Check size={14} />}
                  <span>Xác nhận xếp lịch</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ── Archived / Completed Tasks Modal ── */}
      {shouldRenderArchivedModal && typeof document !== 'undefined' && createPortal(
        <div
          className={`team-modal-backdrop${isClosingArchivedModal ? ' is-closing' : ''}`}
          onClick={() => setIsArchivedModalOpen(false)}
        >
          <div
            className={`team-modal${isClosingArchivedModal ? ' is-closing' : ''}`}
            style={{ maxWidth: 640, width: '92vw' }}
            role="dialog"
            aria-modal="true"
            aria-label="Công việc đã hoàn thành"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="team-modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Archive size={18} style={{ color: 'var(--primary)' }} />
                <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text)' }}>
                  Công việc đã hoàn thành ({filteredArchivedIssues.length})
                </h2>
              </div>
              <button
                type="button"
                className="team-col-add-btn"
                onClick={() => setIsArchivedModalOpen(false)}
                title="Đóng"
                aria-label="Đóng"
              >
                <X size={16} />
              </button>
            </div>
            <div className="team-archived-filters">
              <div className="team-archived-date-group">
                <label className="team-archived-filter-label">Từ ngày</label>
                <DateInput
                  value={archivedFromDate}
                  onChange={(val) => {
                    setArchivedFromDate(val);
                    if (archivedToDate && val && val > archivedToDate) {
                      setArchivedToDate(val);
                    }
                  }}
                />
              </div>
              <div className="team-archived-date-group">
                <label className="team-archived-filter-label">Đến ngày</label>
                <DateInput
                  value={archivedToDate}
                  onChange={(val) => {
                    setArchivedToDate(val);
                    if (archivedFromDate && val && val < archivedFromDate) {
                      setArchivedFromDate(val);
                    }
                  }}
                />
              </div>
              <button
                type="button"
                className="team-btn-secondary"
                style={{ height: 34, padding: '0 10px', fontSize: '0.78rem', whiteSpace: 'nowrap' }}
                onClick={() => {
                  const wk = getCurrentWeekRange();
                  setArchivedFromDate(wk.from);
                  setArchivedToDate(wk.to);
                }}
                title="Đặt lại về tuần hiện tại (T2 - CN)"
              >
                Tuần này
              </button>
              <button
                type="button"
                className="team-btn-secondary"
                style={{ height: 34, padding: '0 10px', fontSize: '0.78rem', whiteSpace: 'nowrap' }}
                onClick={() => setArchivedSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
                title="Đảo thứ tự sắp xếp theo thời gian hoàn thành"
              >
                <ArrowUpDown size={13} />
                <span>{archivedSortDir === 'desc' ? 'Hoàn thành: Z → A' : 'Hoàn thành: A → Z'}</span>
              </button>
            </div>
            <div className="team-modal-body" style={{ maxHeight: '56vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
              {filteredArchivedIssues.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '28px 16px', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
                  {archivedIssues.length === 0 ? (
                    <>Chưa có công việc nào được lưu trữ. Kéo công việc sang cột <strong>Hoàn thành</strong> rồi bấm <strong>Lưu trữ</strong> để chuyển vào đây.</>
                  ) : (
                    <>Không có công việc đã hoàn thành nào trong khoảng thời gian đã chọn.</>
                  )}
                </div>
              ) : (
                filteredArchivedIssues.map((item) => (
                  <div key={item.id} className="team-archived-row">
                    <div className="team-archived-row-main" onClick={() => { setIsArchivedModalOpen(false); openEditIssueModal(item); }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span className="team-issue-key">{item.issueKey}</span>
                        <strong style={{ fontSize: '0.9rem', color: 'var(--text)' }}>{item.title}</strong>
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                        <span>Phụ trách: {item.assigneeName || 'Chưa giao'}</span>
                        <span>· Ưu tiên: {PRIORITY_LABEL[item.priority]}</span>
                        {(item.updatedAt || item.createdAt) && (
                          <span>
                            · Hoàn thành: {formatTimeHHMM(item.updatedAt || item.createdAt)} {formatShortDate(item.updatedAt || item.createdAt)}
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="team-btn-secondary"
                      style={{ height: 32, padding: '0 10px', fontSize: '0.78rem', whiteSpace: 'nowrap' }}
                      onClick={() => handleQuickStatusChange(item, 'DONE')}
                      title="Khôi phục về cột Hoàn thành trên bảng Kanban"
                    >
                      <RotateCcw size={13} />
                      <span>Khôi phục</span>
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ── Confirmation Dialog for Destructive Actions ── */}
      <ConfirmModal
        isOpen={Boolean(confirmState)}
        title={confirmState?.title || ''}
        message={confirmState?.message || ''}
        warningNote={confirmState?.warningNote}
        confirmText={confirmState?.confirmText || 'Xác nhận'}
        isDanger
        isLoading={isConfirmLoading}
        onConfirm={executeConfirm}
        onCancel={() => {
          if (!isConfirmLoading) setConfirmState(null);
        }}
      />
    </div>
  );
}
