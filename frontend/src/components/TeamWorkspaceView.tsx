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
  getTeamLabels,
  useTeamTranslation,
  PRIORITY_RANK,
  detectScheduleOverlaps,
  formatLocalShortDate,
  formatShortDate,
  formatTimeHHMM,
  formatTeamWeekRange,
  getDueStatus,
  getInitials,
  getMonday,
  toLocalDateInput,
  toLocalOffsetIso,
} from './teamWorkspaceUtils';
import './TeamWorkspaceView.css';

export type TeamViewTab = 'team-board' | 'team-schedule' | 'team-list' | 'team-members' | 'team-analytics';

type SortField = 'KEY' | 'PRIORITY' | 'STATUS' | 'DUE' | 'SP';
type LocalizedCopy = readonly [vi: string, en: string];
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

export default function TeamWorkspaceView(props: TeamWorkspaceViewProps) {
  // Never render the previous team's drafts, dialogs or issues against a replacement team.
  return <TeamWorkspaceContent key={props.workspace?.id ?? 'empty'} {...props} />;
}

function TeamWorkspaceContent({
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
  const { isEnglish, tr } = useTeamTranslation();
  const { columns, dayNames, priorities, roles, types } = getTeamLabels(tr);
  const memberCountLabel = (count: number) => `${count} ${count === 1 ? 'member' : 'members'}`;
  const issueCountLabel = (count: number) => `${count} work ${count === 1 ? 'item' : 'items'}`;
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
  const lastRefreshRef = useRef(refreshNonce);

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
    title: LocalizedCopy;
    message: LocalizedCopy;
    warningNote?: LocalizedCopy;
    confirmText: LocalizedCopy;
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
        onShowToast?.(formatApiErrorMessage(err, tr('Không thể tải danh sách công việc nhóm.', 'Could not load team work items.')));
      }
    } finally {
      if (seq === loadSeqRef.current) {
        setIsLoadingIssues(false);
      }
    }
  };

  useEffect(() => {
    if (workspace?.id) void loadIssues(workspace.id);
    return () => { loadSeqRef.current++; };
  }, [workspace?.id]);

  useEffect(() => {
    onIssuesChange?.(issues);
  }, [issues, onIssuesChange]);

  useEffect(() => {
    if (lastRefreshRef.current === refreshNonce) return;
    lastRefreshRef.current = refreshNonce;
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
        onShowToast?.(tr(`Đã lưu trữ ${updated.issueKey} vào Công việc đã hoàn thành.`, `Archived ${updated.issueKey} under Completed work.`));
      } else if (prevStatus === 'ARCHIVED' && nextStatus === 'DONE') {
        onShowToast?.(tr(`Đã khôi phục ${updated.issueKey} về cột Hoàn thành.`, `Restored ${updated.issueKey} to the Done column.`));
      } else {
        const statusLabel = getTeamLabels(tr).columns.find((c) => c.id === nextStatus)?.label
          || (nextStatus === 'BACKLOG' ? 'Backlog' : nextStatus);
        onShowToast?.(tr(`Đã chuyển ${updated.issueKey} sang cột ${statusLabel}.`, `Moved ${updated.issueKey} to ${statusLabel}.`));
      }
    } catch (err: any) {
      setIssues(prevIssues);
      onShowToast?.(formatApiErrorMessage(err, tr('Không thể cập nhật trạng thái công việc.', 'Could not update the work item status.')));
    }
  };

  const handleQuickPriorityChange = async (issue: TeamIssueItem, nextPriority: TeamPriority) => {
    if (!workspace || issue.priority === nextPriority) return;
    const prevIssues = issues;
    setIssues((prev) => prev.map((it) => (it.id === issue.id ? { ...it, priority: nextPriority } : it)));
    try {
      const updated = await teamWorkspaceService.updateIssue(workspace.id, issue.id, { priority: nextPriority });
      setIssues((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
      onShowToast?.(tr(`Đã đổi độ ưu tiên của ${updated.issueKey} thành ${getTeamLabels(tr).priorities[nextPriority]}.`, `Changed ${updated.issueKey} to ${getTeamLabels(tr).priorities[nextPriority]} priority.`));
    } catch (err: any) {
      setIssues(prevIssues);
      onShowToast?.(formatApiErrorMessage(err, tr('Không thể cập nhật độ ưu tiên.', 'Could not update the priority.')));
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
          ? tr(`Đã giao ${updated.issueKey} cho ${updated.assigneeName || 'thành viên'}.`, `Assigned ${updated.issueKey} to ${updated.assigneeName || 'a team member'}.`)
          : tr(`Đã bỏ phân công ${updated.issueKey}.`, `Unassigned ${updated.issueKey}.`)
      );
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, tr('Không thể phân công thành viên.', 'Could not assign the work item.')));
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
      onShowToast?.(tr(`Đã thêm nhanh ${created.issueKey}!`, `Added ${created.issueKey}!`));
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, tr('Không thể tạo nhanh công việc.', 'Could not create the work item.')));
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
        tr('Phân tích tiến độ, hiệu suất, cân bằng tải và đề xuất cải thiện cho đội nhóm hiện tại.', "Analyze the current team's progress, performance, and workload balance, and suggest improvements. Respond in English."),
        false
      );
      setTeamAiInsight(res);
      onShowToast?.(tr('Đã cập nhật đánh giá mới nhất từ Trợ lý AI.', 'Updated the AI Assistant review.'));
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, tr('Không thể lấy đánh giá từ Trợ lý AI lúc này.', 'Could not get an AI Assistant review right now.')));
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
      onShowToast?.(tr(`Đã gỡ thời gian lịch trình của ${updated.issueKey} và chuyển về Chưa xếp lịch.`, `Moved ${updated.issueKey} back to Unscheduled.`));
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, tr('Không thể gỡ thời gian lịch trình.', 'Could not clear the scheduled time.')));
    }
  };

  const handleConfirmPendingDropSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspace || !pendingDropSchedule || pendingDropSchedule.isSubmitting) return;
    const { issue, targetDayStr, startTime, endTime } = pendingDropSchedule;
    if (endTime <= startTime) {
      onShowToast?.(tr('Giờ kết thúc phải sau giờ bắt đầu.', 'End time must be after start time.'));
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
      onShowToast?.(tr(`Đã xếp lịch ${updated.issueKey} vào ngày ${formatShortDate(startIso)} (${startTime}–${endTime}).`, `Scheduled ${updated.issueKey} for ${formatShortDate(startIso, true)} (${startTime}–${endTime}).`));
    } catch (err: any) {
      setPendingDropSchedule((prev) => (prev ? { ...prev, isSubmitting: false } : null));
      onShowToast?.(formatApiErrorMessage(err, tr('Không thể xếp lịch công việc.', 'Could not schedule the work item.')));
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
      onShowToast?.(tr(`Đã dời lịch ${updated.issueKey} sang ngày ${formatShortDate(startIso)} (${startHHMM}–${endHHMM}).`, `Moved ${updated.issueKey} to ${formatShortDate(startIso, true)} (${startHHMM}–${endHHMM}).`));
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, tr('Không thể dời lịch công việc.', 'Could not reschedule the work item.')));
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
      onShowToast?.(tr(`Đã tạo không gian nhóm "${created.name}" (${created.projectKey})!`, `Created team workspace "${created.name}" (${created.projectKey})!`));
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, tr('Không thể tạo không gian nhóm.', 'Could not create the team workspace.')));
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
      onShowToast?.(formatApiErrorMessage(err, tr('Không tìm thấy nhóm với mã mời này.', 'No team was found for this invite code.')));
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
      onShowToast?.(tr(`Đã tham gia không gian nhóm "${joined.name}" (${joined.projectKey})!`, `Joined team workspace "${joined.name}" (${joined.projectKey})!`));
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, tr('Không thể tham gia không gian nhóm.', 'Could not join the team workspace.')));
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
      onShowToast?.(payload.enabled ? tr('Đã cập nhật liên kết mời nhóm.', 'Updated the team invite link.') : tr('Đã tắt liên kết mời nhóm.', 'Disabled the team invite link.'));
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, tr('Không thể cập nhật liên kết mời nhóm.', 'Could not update the team invite link.')));
    } finally {
      setIsInviteLinkBusy(false);
    }
  };

  const handleCopyTeamText = async (text: string, type: 'url' | 'code') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTeamKey(type);
      setTimeout(() => setCopiedTeamKey(null), 1800);
      onShowToast?.(type === 'url' ? tr('Đã sao chép liên kết mời nhóm!', 'Team invite link copied!') : tr('Đã sao chép mã mời nhóm!', 'Team invite code copied!'));
    } catch {
      onShowToast?.(tr('Không thể tự động sao chép, vui lòng bôi đen để copy.', 'Could not copy automatically. Select the text to copy it manually.'));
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
      onShowToast?.(tr(`Đã thêm ${added.fullName} vào nhóm!`, `Added ${added.fullName} to the team!`));
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, tr('Không thể mời thành viên.', 'Could not invite the member.')));
    } finally {
      setIsInviting(false);
    }
  };

  const handleChangeMemberRole = async (memberUserId: number, role: 'ADMIN' | 'MEMBER') => {
    if (!workspace) return;
    try {
      await teamWorkspaceService.updateMemberRole(workspace.id, memberUserId, role);
      await onRefreshWorkspaces();
      onShowToast?.(tr('Đã cập nhật vai trò thành viên.', "Updated the member's role."));
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, tr('Không thể đổi vai trò thành viên.', "Could not change the member's role.")));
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
        onShowToast?.(tr(`Đã xóa ${confirmState.issue.issueKey}.`, `Deleted ${confirmState.issue.issueKey}.`));
      } else if (confirmState.kind === 'remove-member' && confirmState.memberUserId != null) {
        await teamWorkspaceService.removeMember(workspace.id, confirmState.memberUserId);
        await onRefreshWorkspaces();
        await loadIssues(workspace.id);
        onShowToast?.(tr('Đã gỡ thành viên khỏi nhóm.', 'Removed the member from the team.'));
      } else if (confirmState.kind === 'leave-team' && confirmState.memberUserId != null) {
        await teamWorkspaceService.removeMember(workspace.id, confirmState.memberUserId);
        setIsSettingsOpen(false);
        await onRefreshWorkspaces();
        onShowToast?.(tr(`Bạn đã rời khỏi nhóm "${workspace.name}".`, `You left the team "${workspace.name}".`));
      } else if (confirmState.kind === 'transfer-owner' && confirmState.memberUserId != null) {
        await teamWorkspaceService.transferOwnership(workspace.id, confirmState.memberUserId);
        await onRefreshWorkspaces();
        onShowToast?.(tr('Đã chuyển quyền Trưởng nhóm thành công.', 'Transferred team ownership.'));
      } else if (confirmState.kind === 'delete-team') {
        await teamWorkspaceService.deleteTeamWorkspace(workspace.id);
        setIsSettingsOpen(false);
        await onRefreshWorkspaces();
        onShowToast?.(tr(`Đã xóa không gian nhóm "${workspace.name}".`, `Deleted team workspace "${workspace.name}".`));
      }
      setConfirmState(null);
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, tr('Thao tác không thành công.', 'The action could not be completed.')));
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
              <h2 className="team-empty-title">{tr('Không gian làm việc Nhóm', 'Team workspace')}</h2>
              <p className="team-empty-desc">
                {tr('Tạo dự án nhóm mới hoặc nhập mã mời để tham gia nhóm của bạn bè, đồng nghiệp.', 'Create a team project or use an invite code to join friends or colleagues.')}
              </p>
            </div>
            <div className="team-empty-mode-tabs">
              <button
                type="button"
                className={emptyMode === 'create' ? 'is-active' : ''}
                onClick={() => setEmptyMode('create')}
              >
                {tr('Tạo nhóm mới', 'Create a team')}
              </button>
              <button
                type="button"
                className={emptyMode === 'join' ? 'is-active' : ''}
                onClick={() => setEmptyMode('join')}
              >
                {tr('Tham gia bằng mã mời', 'Join with an invite code')}
              </button>
            </div>
            {emptyMode === 'create' ? (
              <form onSubmit={handleCreateFirstTeam} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="team-form-field">
                  <label className="team-form-label" htmlFor="team-create-name">{tr('Tên không gian nhóm *', 'Team workspace name *')}</label>
                  <input
                    type="text"
                    className="team-form-input"
                    required
                    placeholder={tr('VD: Đồ án Chuyên ngành, Team Frontend...', 'e.g. Capstone project, Frontend team...')}
                    id="team-create-name"
                    value={newTeamName}
                    onChange={(e) => setNewTeamName(e.target.value)}
                  />
                </div>
                <div className="team-modal-grid-2">
                  <div className="team-form-field">
                    <label className="team-form-label" htmlFor="team-create-key">{tr('Mã dự án (tùy chọn)', 'Project key (optional)')}</label>
                    <input
                      type="text"
                      className="team-form-input"
                      maxLength={8}
                      placeholder={tr('VD: SMT, WEB', 'e.g. SMT, WEB')}
                      id="team-create-key"
                      value={newTeamKey}
                      onChange={(e) => setNewTeamKey(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                    />
                  </div>
                  <div className="team-form-field">
                    <label className="team-form-label" htmlFor="team-create-description">{tr('Mô tả ngắn', 'Short description')}</label>
                    <input
                      type="text"
                      className="team-form-input"
                      placeholder={tr('Mục tiêu của nhóm...', 'Team goals...')}
                      id="team-create-description"
                      value={newTeamDesc}
                      onChange={(e) => setNewTeamDesc(e.target.value)}
                    />
                  </div>
                </div>
                <button type="submit" className="team-btn-primary" style={{ justifyContent: 'center', height: 38 }} disabled={isCreatingTeam}>
                  {isCreatingTeam ? <Loader2 size={15} className="auth-spin" /> : <Plus size={16} />}
                  <span>{isCreatingTeam ? tr('Đang khởi tạo...', 'Creating...') : tr('Tạo không gian nhóm', 'Create team workspace')}</span>
                </button>
              </form>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <form onSubmit={handlePreviewJoinCode} style={{ display: 'flex', gap: 8 }}>
                  <input
                    type="text"
                    className="team-form-input"
                    placeholder={tr('Nhập mã (VD: SMT-A1B2C3) hoặc dán link mời...', 'Enter a code (e.g. SMT-A1B2C3) or paste an invite link...')}
                    aria-label={tr('Mã hoặc liên kết mời', 'Invite code or link')}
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
                    {isPreviewingJoin ? <Loader2 size={14} className="auth-spin" /> : tr('Kiểm tra', 'Check invite')}
                  </button>
                </form>

                {joinPreview && (
                  <div
                    className="team-join-preview-box"
                    style={{ alignItems: 'center', textAlign: 'center' }}
                  >
                    <div style={{ color: 'var(--text)', lineHeight: 1.45 }}>
                      <strong>{joinPreview.ownerName || roles.OWNER}</strong>{tr(' đã mời bạn vào không gian này. Bạn có muốn tham gia không?', ' invited you to this workspace. Would you like to join?')}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className="workspace-key-pill">{joinPreview.projectKey}</span>
                      <strong style={{ fontSize: '1rem' }}>{joinPreview.name}</strong>
                    </div>
                    {joinPreview.description && (
                      <span style={{ color: 'var(--text-muted)' }}>{joinPreview.description}</span>
                    )}
                    <span style={{ color: 'var(--text-3)', fontStyle: 'italic' }}>
                      {tr(`Nhóm hiện đang có ${joinPreview.memberCount} thành viên.`, `This team currently has ${memberCountLabel(joinPreview.memberCount)}.`)}
                    </span>
                    <button
                      type="button"
                      className="team-btn-primary"
                      style={{ marginTop: 6, justifyContent: 'center', height: 36, width: '100%' }}
                      disabled={isJoiningByCode || joinPreview.alreadyMember}
                      onClick={handleConfirmJoinByCode}
                    >
                      {isJoiningByCode ? <Loader2 size={14} className="auth-spin" /> : <Check size={14} />}
                      <span>{joinPreview.alreadyMember ? tr('Bạn đã ở trong nhóm này', "You're already on this team") : tr('Tham gia ngay', 'Join team')}</span>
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
                <span className="team-header-progress-pill" title={tr('Tiến độ hoàn thành dự án', 'Project completion progress')}>
                  <span className="team-header-progress-dot" />
                  <span>{tr(`${doneCount}/${totalCount} việc · ${progressPct}%`, `${doneCount}/${totalCount} completed · ${progressPct}%`)}</span>
                </span>
              </div>
              <p className="team-project-sub">
                {workspace.description || tr(`Dự án nhóm ${workspace.projectKey} · ${workspace.memberCount} thành viên tham gia`, `Team project ${workspace.projectKey} · ${memberCountLabel(workspace.memberCount)}`)}
              </p>
            </div>
          </div>

          <div className="team-header-actions">
            <div className="team-avatar-stack" title={tr('Lọc nhanh theo thành viên', 'Quick filter by member')}>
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
                    title={`${isSelected ? tr('Bỏ lọc', 'Clear filter') : tr('Lọc theo', 'Filter by')}: ${m.fullName}`}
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
                  title={tr(`Xem tất cả ${workspace.members.length} thành viên`, `View all ${workspace.members.length} ${workspace.members.length === 1 ? 'member' : 'members'}`)}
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
              title={tr(`Đã hoàn thành (${archivedIssues.length})`, `Completed (${archivedIssues.length})`)}
              aria-label={tr(`Đã hoàn thành (${archivedIssues.length})`, `Completed (${archivedIssues.length})`)}
            >
              <Archive size={14} />
              <span className="team-btn-label">{tr('Đã hoàn thành', 'Completed')}</span>
              <span className="team-archived-count">({archivedIssues.length})</span>
            </button>

            <button
              type="button"
              className="team-btn-secondary team-header-btn team-settings-header-btn"
              onClick={() => setIsSettingsOpen(true)}
              title={tr('Cài đặt tên, mã dự án và quyền nhóm', 'Edit team name, project key, and permissions')}
              aria-label={tr('Cài đặt nhóm', 'Team settings')}
            >
              <Settings size={14} />
              <span className="team-btn-label">{tr('Cài đặt', 'Settings')}</span>
            </button>

            <button
              type="button"
              className="team-btn-primary team-header-btn team-create-header-btn"
              onClick={() => openCreateIssueModal()}
              title={tr('Tạo công việc mới', 'Create a new work item')}
              aria-label={tr('Tạo công việc', 'Create work item')}
            >
              <Plus size={15} />
              <span className="team-btn-label">{tr('Tạo công việc', 'Create work item')}</span>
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
                  placeholder={tr('Tìm mã (VD: SMT-1) hoặc tiêu đề...', 'Search by key (e.g. SMT-1) or title...')}
                  aria-label={tr('Tìm công việc nhóm', 'Search team work items')}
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
                  title={tr('Chỉ hiện công việc được giao cho bạn', 'Show only work items assigned to you')}
                >
                  <UserCheck size={13} />
                  <span>{tr('Việc của tôi', 'My work')}</span>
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
                aria-label={tr('Lọc theo người phụ trách', 'Filter by assignee')}
              >
                <option value="ALL">{tr('Mọi thành viên', 'All members')}</option>
                <option value="UNASSIGNED">{tr('Chưa giao', 'Unassigned')}</option>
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
                aria-label={tr('Lọc theo loại', 'Filter by type')}
              >
                <option value="ALL">{tr('Mọi loại', 'All types')}</option>
                <option value="TASK">Task</option>
                <option value="STORY">Story</option>
                <option value="BUG">Bug</option>
                <option value="MEETING">{types.MEETING}</option>
              </HoverSelect>

              <HoverSelect
                className="team-filter-select"
                value={filterPriority}
                onChange={(e) => setFilterPriority(e.target.value as any)}
                aria-label={tr('Lọc theo độ ưu tiên', 'Filter by priority')}
              >
                <option value="ALL">{tr('Mọi ưu tiên', 'All priorities')}</option>
                <option value="URGENT">{priorities.URGENT}</option>
                <option value="HIGH">{priorities.HIGH}</option>
                <option value="MEDIUM">{priorities.MEDIUM}</option>
                <option value="LOW">{priorities.LOW}</option>
              </HoverSelect>

              {hasActiveFilter && (
                <button
                  type="button"
                  className="team-reset-filter-btn"
                  onClick={resetFilters}
                  title={tr('Xóa tất cả bộ lọc', 'Clear all filters')}
                >
                  <RotateCcw size={12} />
                  <span>{tr('Đặt lại', 'Reset')}</span>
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
            <span>{tr('Đang tải dữ liệu nhóm...', 'Loading team data...')}</span>
          </div>
        ) : activeTab === 'team-board' ? (
          /* ── VIEW 1: JIRA KANBAN BOARD ── */
          <div key="view-board" className="team-view-panel">
            <div className="team-board-grid">
              {columns.map((col) => {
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
                          <span className="team-col-sp" title={tr('Tổng Story Points của cột', 'Total story points in this column')}>
                            {colSp} SP
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        className="team-col-add-btn"
                        onClick={() => openCreateIssueModal({ status: col.id })}
                        title={tr(`Thêm việc vào cột ${col.label}`, `Add a work item to ${col.label}`)}
                      >
                        <Plus size={15} />
                      </button>
                    </div>

                    <div className="team-col-cards">
                      {colIssues.length === 0 ? (
                        <div className="team-col-empty">
                          {hasActiveFilter ? tr('Không có việc khớp bộ lọc', 'No work items match the filters') : tr('Kéo thả hoặc bấm + để thêm việc', 'Drag a work item here or click + to add one')}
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
                                  <span className={`team-type-badge ${issue.issueType}`} title={types[issue.issueType]}>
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
                                      title={tr('Lưu trữ công việc đã hoàn thành', 'Archive completed work item')}
                                      aria-label={tr('Lưu trữ công việc đã hoàn thành', 'Archive completed work item')}
                                    >
                                      <Archive size={12} />
                                      <span className="team-archive-card-label">{tr('Lưu trữ', 'Archive')}</span>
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
                                        {formatShortDate(issue.startTime, isEnglish)} · {formatTimeHHMM(issue.startTime)}–{formatTimeHHMM(issue.endTime)}
                                      </span>
                                    </span>
                                  )}
                                  {dueState && issue.dueDate && (
                                    <span className={`team-due-badge is-${dueState}`} title={tr('Hạn chót', 'Due date')}>
                                      <Calendar size={10} />
                                      <span>
                                        {dueState === 'overdue'
                                          ? tr(`Trễ · ${formatShortDate(issue.dueDate)}`, `Overdue · ${formatShortDate(issue.dueDate, true)}`)
                                          : dueState === 'today'
                                            ? tr('Hôm nay', 'Today')
                                            : formatShortDate(issue.dueDate, isEnglish)}
                                      </span>
                                    </span>
                                  )}
                                </div>
                              ) : null}

                              <div className="team-issue-card-footer">
                                <div className="team-issue-meta-left">
                                  <span className={`team-priority-pill ${issue.priority}`}>
                                    {priorities[issue.priority]}
                                  </span>
                                  {hasSubtasks && (
                                    <span
                                      className={`team-meta-chip${issue.completedSubtasksCount === issue.subtasksCount ? ' is-all-done' : ''}`}
                                      title={tr('Tiến độ checklist việc con', 'Checklist progress')}
                                    >
                                      <CheckSquare size={11} />
                                      <span>{issue.completedSubtasksCount ?? 0}/{issue.subtasksCount}</span>
                                    </span>
                                  )}
                                </div>

                                {issue.assigneeName ? (
                                  <div className="team-assignee-mini" title={tr(`Phụ trách: ${issue.assigneeName}`, `Assignee: ${issue.assigneeName}`)}>
                                    {issue.assigneeAvatarUrl ? (
                                      <img src={issue.assigneeAvatarUrl} alt={issue.assigneeName} />
                                    ) : (
                                      getInitials(issue.assigneeName, issue.assigneeEmail)
                                    )}
                                  </div>
                                ) : (
                                  <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{tr('Chưa giao', 'Unassigned')}</span>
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
                  title={tr('Tuần trước', 'Previous week')}
                >
                  <ChevronLeft size={15} />
                </button>
                {!isViewingCurrentWeek && (
                  <button
                    type="button"
                    className="team-btn-secondary team-this-week-btn"
                    onClick={() => setWeekAnchor(getMonday(new Date()))}
                    title={tr('Quay về tuần hiện tại', 'Go to the current week')}
                  >
                    {tr('Tuần này', 'This week')}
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
                  title={tr('Tuần sau', 'Next week')}
                >
                  <ChevronRight size={15} />
                </button>
                <span className="team-week-label">
                  {formatTeamWeekRange(weekDays[0], weekDays[6], isEnglish)}
                </span>

                {scheduleConflictsSet.size > 0 && (
                  <span className="team-schedule-conflict-pill" title={tr('Có các lịch trùng khung giờ', 'Some scheduled items overlap')}>
                    <AlertTriangle size={12} />
                    <span>{tr(`${scheduleConflictsSet.size} lịch trùng giờ`, `${scheduleConflictsSet.size} overlapping ${scheduleConflictsSet.size === 1 ? 'item' : 'items'}`)}</span>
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
                  <span>{tr('Chưa xếp lịch (', 'Unscheduled (')}{unscheduledIssues.length})</span>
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
                          <span className="team-day-name">{dayNames[idx]}</span>
                          <span className="team-day-num">{day.getDate()}</span>
                        </div>
                        <button
                          type="button"
                          className="team-col-add-btn"
                          onClick={() => openCreateIssueModal({ date: day })}
                          title={tr(`Thêm lịch nhóm ngày ${day.getDate()}/${day.getMonth() + 1}`, `Add a team work item on ${formatLocalShortDate(day, true)}`)}
                        >
                          <Plus size={14} />
                        </button>
                      </div>

                      <div className="team-day-events">
                        {dayEvents.length === 0 ? (
                          <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', textAlign: 'center', padding: '18px 4px' }}>
                            {tr('Kéo việc vào hoặc bấm +', 'Drag a work item here or click +')}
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
                                    <span className="team-event-conflict-dot" title={tr('Trùng giờ với lịch khác', 'Overlaps another scheduled item')}>
                                      <AlertTriangle size={11} />
                                    </span>
                                  )}
                                  {isDone && (
                                    <span className="team-event-done-dot" title={tr('Đã hoàn thành', 'Completed')}>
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
                  aria-label={tr('Công việc chưa xếp lịch', 'Unscheduled work')}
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
                      <strong>{tr('Chưa xếp lịch (', 'Unscheduled (')}{unscheduledIssues.length})</strong>
                    </div>
                    <span>{tr('Kéo vào ngày để xếp lịch, hoặc kéo ngược vào đây để gỡ giờ', 'Drag onto a day to schedule, or drag back here to clear the time')}</span>
                  </div>
                  <div className="team-tray-list">
                    {unscheduledIssues.length === 0 ? (
                      <div className="team-tray-empty">
                        <Check size={16} />
                        <span>{tr('Tất cả công việc đang mở đều đã được xếp lịch.', 'All open work items have been scheduled.')}</span>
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
                placeholder={tr('Nhập tên công việc nhóm rồi nhấn Enter để tạo nhanh...', 'Enter a team work item title and press Enter to add it...')}
                aria-label={tr('Tiêu đề công việc nhóm', 'Team work item title')}
                value={quickTitle}
                onChange={(e) => setQuickTitle(e.target.value)}
              />
              <HoverSelect
                className="team-inline-select"
                value={quickType}
                onChange={(e) => setQuickType(e.target.value as TeamIssueType)}
                aria-label={tr('Loại việc nhanh', 'Quick-add type')}
              >
                <option value="TASK">Task</option>
                <option value="STORY">Story</option>
                <option value="BUG">Bug</option>
                <option value="MEETING">{types.MEETING}</option>
              </HoverSelect>
              <HoverSelect
                className="team-inline-select"
                value={quickPriority}
                onChange={(e) => setQuickPriority(e.target.value as TeamPriority)}
                aria-label={tr('Ưu tiên việc nhanh', 'Quick-add priority')}
              >
                <option value="LOW">{priorities.LOW}</option>
                <option value="MEDIUM">{priorities.MEDIUM}</option>
                <option value="HIGH">{priorities.HIGH}</option>
                <option value="URGENT">{priorities.URGENT}</option>
              </HoverSelect>
              <button
                type="submit"
                className="team-btn-primary"
                style={{ height: 32 }}
                disabled={!quickTitle.trim() || isQuickCreating}
              >
                {isQuickCreating ? <Loader2 size={13} className="auth-spin" /> : <Plus size={14} />}
                <span>{tr('Tạo nhanh', 'Quick add')}</span>
              </button>
            </form>

            <div className="team-list-table-wrap">
              <table className="team-list-table">
                <thead>
                  <tr>
                    <th style={{ width: 105 }}>
                      <button type="button" className="team-sort-btn" onClick={() => toggleSort('KEY')}>
                        <span>{tr('Mã', 'Key')}</span>
                        <ArrowUpDown size={11} />
                      </button>
                    </th>
                    <th>{tr('Tiêu đề', 'Title')}</th>
                    <th style={{ width: 145 }}>
                      <button type="button" className="team-sort-btn" onClick={() => toggleSort('STATUS')}>
                        <span>{tr('Trạng thái', 'Status')}</span>
                        <ArrowUpDown size={11} />
                      </button>
                    </th>
                    <th style={{ width: 132 }}>
                      <button type="button" className="team-sort-btn" onClick={() => toggleSort('PRIORITY')}>
                        <span>{tr('Ưu tiên', 'Priority')}</span>
                        <ArrowUpDown size={11} />
                      </button>
                    </th>
                    <th style={{ width: 165 }}>{tr('Người phụ trách', 'Assignee')}</th>
                    <th style={{ width: 112 }}>
                      <button type="button" className="team-sort-btn" onClick={() => toggleSort('DUE')}>
                        <span>{tr('Hạn chót', 'Due date')}</span>
                        <ArrowUpDown size={11} />
                      </button>
                    </th>
                    <th style={{ width: 140 }}>{tr('Lịch trình', 'Schedule')}</th>
                    <th style={{ width: 65 }}>
                      <button type="button" className="team-sort-btn" onClick={() => toggleSort('SP')}>
                        <span>SP</span>
                        <ArrowUpDown size={11} />
                      </button>
                    </th>
                    <th style={{ width: 70, textAlign: 'right' }}>{tr('Thao tác', 'Actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedListIssues.length === 0 ? (
                    <tr>
                      <td colSpan={9} style={{ textAlign: 'center', padding: 36, color: 'var(--text-muted)' }}>
                        {hasActiveFilter
                          ? tr('Không tìm thấy công việc phù hợp bộ lọc.', 'No work items match the filters.')
                          : tr('Chưa có công việc nào trong nhóm này. Hãy dùng thanh tạo nhanh phía trên!', 'No work items yet. Use the quick-add bar above to create one!')}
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
                              aria-label={tr('Trạng thái công việc', 'Work item status')}
                            >
                              {columns.map((c) => (
                                <option key={c.id} value={c.id}>{c.label}</option>
                              ))}
                            </HoverSelect>
                          </td>
                          <td>
                            <HoverSelect
                              className="team-inline-select is-priority"
                              value={issue.priority}
                              onChange={(e) => handleQuickPriorityChange(issue, e.target.value as TeamPriority)}
                              aria-label={tr('Độ ưu tiên công việc', 'Work item priority')}
                            >
                              <option value="LOW">{priorities.LOW}</option>
                              <option value="MEDIUM">{priorities.MEDIUM}</option>
                              <option value="HIGH">{priorities.HIGH}</option>
                              <option value="URGENT">{priorities.URGENT}</option>
                            </HoverSelect>
                          </td>
                          <td>
                            <HoverSelect
                              className="team-inline-select is-assignee"
                              value={issue.assigneeId ? String(issue.assigneeId) : ''}
                              onChange={(e) => handleQuickAssigneeChange(issue, e.target.value)}
                              aria-label={tr('Người phụ trách', 'Assignee')}
                            >
                              <option value="">{tr('Chưa giao', 'Unassigned')}</option>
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
                                {formatShortDate(issue.dueDate, isEnglish)}
                              </span>
                            ) : (
                              <span style={{ color: 'var(--text-muted)' }}>—</span>
                            )}
                          </td>
                          <td style={{ fontSize: '0.76rem', color: 'var(--text-3)', fontVariantNumeric: 'tabular-nums' }}>
                            {issue.startTime && issue.endTime
                              ? `${formatShortDate(issue.startTime, isEnglish)} · ${formatTimeHHMM(issue.startTime)}–${formatTimeHHMM(issue.endTime)}`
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
                                title={tr(`Chi tiết ${issue.issueKey}`, `Details for ${issue.issueKey}`)}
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
                                      title: [`Xóa công việc ${issue.issueKey}`, `Delete ${issue.issueKey}`],
                                      message: [`Bạn có chắc chắn muốn xóa công việc "${issue.title}" khỏi nhóm?`, `Are you sure you want to delete "${issue.title}" from the team?`],
                                      warningNote: ['Toàn bộ checklist việc con, bình luận và lịch trình gắn với công việc này sẽ bị xóa vĩnh viễn.', 'All checklist steps, comments, and scheduled times for this work item will be permanently deleted.'],
                                      confirmText: ['Xóa công việc', 'Delete work item'],
                                    })
                                  }
                                  title={tr(`Xóa ${issue.issueKey}`, `Delete ${issue.issueKey}`)}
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
              { id: 'TODO', label: tr('Cần làm / Backlog', 'To do / Backlog'), count: todoCount, color: '#64748B' },
              { id: 'IN_PROGRESS', label: tr('Đang làm', 'In progress'), count: inProgressCount, color: '#3B82F6' },
              { id: 'IN_REVIEW', label: tr('Chờ duyệt', 'In review'), count: inReviewCount, color: '#D97706' },
              { id: 'DONE', label: tr('Hoàn thành', 'Done'), count: doneCount, color: '#10B981' },
            ];

            const priorityRows: { id: TeamPriority; label: string; color: string; count: number }[] = [
              { id: 'URGENT', label: priorities.URGENT, color: '#EF4444', count: issues.filter((i) => i.priority === 'URGENT').length },
              { id: 'HIGH', label: priorities.HIGH, color: '#F59E0B', count: issues.filter((i) => i.priority === 'HIGH').length },
              { id: 'MEDIUM', label: priorities.MEDIUM, color: '#3B82F6', count: issues.filter((i) => i.priority === 'MEDIUM').length },
              { id: 'LOW', label: priorities.LOW, color: '#10B981', count: issues.filter((i) => i.priority === 'LOW').length },
            ];

            const typeRows: { id: TeamIssueType; label: string; count: number }[] = [
              { id: 'TASK', label: 'Task', count: issues.filter((i) => i.issueType === 'TASK').length },
              { id: 'STORY', label: 'Story', count: issues.filter((i) => i.issueType === 'STORY').length },
              { id: 'BUG', label: 'Bug', count: issues.filter((i) => i.issueType === 'BUG').length },
              { id: 'MEETING', label: types.MEETING, count: issues.filter((i) => i.issueType === 'MEETING').length },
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
                    <span className="team-kpi-label"><GripVertical size={12} className="team-drag-handle" />{tr(' Tỷ lệ hoàn thành', ' Completion rate')}</span>
                    <span className="team-kpi-icon is-success"><Target size={14} /></span>
                  </div>
                  <div className="team-kpi-value">{progressPct}%</div>
                  <div className="team-kpi-sub">{tr(`${doneCount}/${totalCount} việc hoàn thành`, `${doneCount}/${totalCount} completed`)}</div>
                  <div className="team-kpi-bar">
                    <span style={{ width: `${progressPct}%`, background: '#10B981' }} />
                  </div>
                </>
              ),
              active: (
                <>
                  <div className="team-kpi-head">
                    <span className="team-kpi-label"><GripVertical size={12} className="team-drag-handle" />{tr(' Đang triển khai', ' Active work')}</span>
                    <span className="team-kpi-icon is-info"><TrendingUp size={14} /></span>
                  </div>
                  <div className="team-kpi-value">{inProgressCount + inReviewCount}</div>
                  <div className="team-kpi-sub">{inProgressCount}{tr(' đang làm · ', ' in progress · ')}{inReviewCount}{tr(' chờ duyệt', ' in review')}</div>
                </>
              ),
              points: (
                <>
                  <div className="team-kpi-head">
                    <span className="team-kpi-label"><GripVertical size={12} className="team-drag-handle" />{tr(' Khối lượng (SP)', ' Workload (SP)')}</span>
                    <span className="team-kpi-icon is-primary"><BarChart3 size={14} /></span>
                  </div>
                  <div className="team-kpi-value">
                    {doneSp}<span className="team-kpi-denom">/{totalStoryPoints} SP</span>
                  </div>
                  <div className="team-kpi-sub">{tr(`${scheduledCount} việc đã xếp khung giờ`, `${issueCountLabel(scheduledCount)} scheduled`)}</div>
                </>
              ),
              attention: (
                <>
                  <div className="team-kpi-head">
                    <span className="team-kpi-label"><GripVertical size={12} className="team-drag-handle" />{tr(' Cần chú ý', ' Needs attention')}</span>
                    <span className={`team-kpi-icon ${overdueCount > 0 ? 'is-danger' : 'is-warn'}`}>
                      <AlertTriangle size={14} />
                    </span>
                  </div>
                  <div className={`team-kpi-value${overdueCount > 0 ? ' is-danger' : ''}`}>
                    {overdueCount}
                  </div>
                  <div className="team-kpi-sub">
                    {overdueCount}{tr(' quá hạn · ', ' overdue · ')}{unassignedCount}{tr(' chưa giao', ' unassigned')}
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
                      <span>{tr('Đánh giá từ Trợ lý AI', 'AI Assistant review')}</span>
                    </h2>
                    <button
                      type="button"
                      className="team-btn-secondary"
                      style={{ height: 28, padding: '0 9px', fontSize: '0.74rem' }}
                      onClick={handleRefreshTeamAiInsight}
                      disabled={isLoadingTeamAiInsight}
                      title={tr('Phân tích sâu hiệu suất & rủi ro nhóm bằng AI', 'Analyze team performance and risks with AI')}
                    >
                      {isLoadingTeamAiInsight ? <Loader2 size={12} className="auth-spin" /> : <RefreshCw size={12} />}
                      <span>{tr('Phân tích AI', 'Run AI analysis')}</span>
                    </button>
                  </div>

                  {isLoadingTeamAiInsight && !teamAiInsight ? (
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', padding: '8px 0' }}>
                      {tr('Đang phân tích hiệu suất đội nhóm...', 'Analyzing team performance...')}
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
                      {tr('Bấm ', 'Click ')}<strong>{tr('Phân tích AI', 'Run AI analysis')}</strong>{tr(' để nhận đánh giá tiến độ và gợi ý cân bằng tải cho nhóm.', " to review progress and get suggestions for balancing the team's workload.")}
                    </div>
                  )}
                </>
              ),
              breakdown: (
                <>
                  <div className="team-analytics-card-head">
                    <h2 className="team-members-card-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <GripVertical size={14} className="team-drag-handle" />
                      <span>{tr('Phân bổ công việc nhóm', 'Team workload breakdown')}</span>
                    </h2>
                    <span className="team-col-count">{tr(`${totalCount} việc`, issueCountLabel(totalCount))}</span>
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
                      <div className="team-analytics-sublabel">{tr('Theo độ ưu tiên', 'By priority')}</div>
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
                      <div className="team-analytics-sublabel">{tr('Theo loại công việc', 'By work item type')}</div>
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
                      <span>{tr('Hiệu suất theo thành viên', 'Performance by member')}</span>
                    </h2>
                    <span className="team-col-count">{tr(`${workspace.members.length} người`, memberCountLabel(workspace.members.length))}</span>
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
                        title={tr(`Xem công việc của ${member.fullName} trên Bảng Kanban`, `View ${member.fullName}'s work on the Kanban board`)}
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
                                ? roles.OWNER
                                : member.role === 'ADMIN'
                                  ? roles.ADMIN
                                  : roles.MEMBER}
                            </span>
                            <span className="team-analytics-member-pct">{pct}%</span>
                          </div>
                          <div className="team-analytics-bar-track" style={{ height: 5 }}>
                            <span style={{ width: `${pct}%`, background: 'var(--primary)' }} />
                          </div>
                          <div className="team-analytics-member-stats">
                            <span>{done}/{total}{tr(' hoàn thành', ' completed')}</span>
                            <span>·</span>
                            <span>{active}{tr(' đang xử lý', ' active')}</span>
                            {sp > 0 && (
                              <>
                                <span>·</span>
                                <span>{sp} SP</span>
                              </>
                            )}
                            {overdue > 0 && (
                              <>
                                <span>·</span>
                                <span style={{ color: 'var(--danger-text)', fontWeight: 700 }}>{overdue}{tr(' quá hạn', ' overdue')}</span>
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
                      title={tr('Kéo thả để sắp xếp lại vị trí thẻ', 'Drag to reorder the card')}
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
                          <h2 className="team-members-card-title">{tr('Thành viên nhóm', 'Team members')}</h2>
                          <span className="team-col-count">{workspace.members.length}</span>
                        </div>
                        <p className="team-members-card-sub">
                          {tr(`${doneCount}/${totalCount} công việc hoàn thành`, `${doneCount}/${totalCount} completed`)}
                          {totalStoryPoints > 0 ? tr(` · ${totalStoryPoints} SP tổng khối lượng`, ` · ${totalStoryPoints} SP total workload`) : ''}
                        </p>
                      </div>
                    </div>

                    {workspace.members.length > 3 && (
                      <div className="team-search-wrap team-member-search-wrap">
                        <Search size={13} />
                        <input
                          type="text"
                          className="team-search-input"
                          placeholder={tr('Tìm thành viên...', 'Search members...')}
                          aria-label={tr('Tìm thành viên', 'Search members')}
                          value={memberSearch}
                          onChange={(e) => setMemberSearch(e.target.value)}
                        />
                      </div>
                    )}
                  </div>

                  <div className="team-members-list">
                    {filteredMembers.length === 0 ? (
                      <div className="team-members-empty">
                        {tr(`Không tìm thấy thành viên phù hợp với từ khóa "${memberSearch}".`, `No members match "${memberSearch}".`)}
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
                                  {isMe && <span className="team-member-me-pill">{tr('Bạn', 'You')}</span>}
                                </div>
                                <div className="team-member-email">{m.email}</div>
                                <div className="team-member-workload">
                                  <span>{tr(`${wl.total} việc được giao`, `${issueCountLabel(wl.total)} assigned`)}</span>
                                  <span>·</span>
                                  <span>{wl.done}{tr(' hoàn thành', ' completed')}</span>
                                  {wl.sp > 0 && (
                                    <>
                                      <span>·</span>
                                      <span>{wl.sp} SP</span>
                                    </>
                                  )}
                                  {wl.total > 0 && (
                                    <span className="team-member-wl-bar" title={tr(`Hoàn thành ${memberPct}%`, `${memberPct}% complete`)}>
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
                                    <span>{roles.OWNER}</span>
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
                                          title: [`Rời khỏi nhóm "${workspace.name}"`, `Leave "${workspace.name}"`],
                                          message: isSoleMember
                                            ? [`Bạn là thành viên duy nhất trong "${workspace.name}". Bạn có chắc chắn muốn rời và xóa không gian nhóm này không?`, `You're the only member of "${workspace.name}". Are you sure you want to leave and delete this team workspace?`]
                                            : [`Bạn có chắc chắn muốn rời khỏi không gian nhóm "${workspace.name}" không?`, `Are you sure you want to leave the team workspace "${workspace.name}"?`],
                                          warningNote: isSoleMember
                                            ? ['Toàn bộ công việc, checklist và lịch trình của nhóm sẽ bị xóa vĩnh viễn.', 'All team work items, checklists, and schedules will be permanently deleted.']
                                            : ['Quyền Trưởng nhóm sẽ tự động chuyển cho thành viên kế tiếp và toàn bộ công việc đang giao cho bạn sẽ được chuyển về Backlog.', 'Ownership will pass to the next team member and all work assigned to you will move back to the backlog.'],
                                          confirmText: isSoleMember ? ['Rời & xóa nhóm', 'Leave and delete team'] : ['Rời nhóm', 'Leave team'],
                                        });
                                      }}
                                    >
                                      <LogOut size={12} />
                                      <span>{tr('Rời nhóm', 'Leave team')}</span>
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
                                          title: [`Chuyển quyền Trưởng nhóm cho ${m.fullName}`, `Transfer ownership to ${m.fullName}`],
                                          message: [`Bạn có chắc chắn muốn chuyển quyền Trưởng nhóm "${workspace.name}" cho ${m.fullName} (${m.email}) không?`, `Are you sure you want to transfer ownership of "${workspace.name}" to ${m.fullName} (${m.email})?`],
                                          warningNote: ['Sau khi chuyển quyền, bạn sẽ trở thành Phó nhóm của nhóm này.', 'You will become a team admin after the transfer.'],
                                          confirmText: ['Chuyển quyền', 'Transfer ownership'],
                                        });
                                        return;
                                      }
                                      handleChangeMemberRole(m.userId, nextRole);
                                    }}
                                    aria-label={tr(`Vai trò của ${m.fullName}`, `Role for ${m.fullName}`)}
                                  >
                                    <option value="MEMBER">{roles.MEMBER}</option>
                                    <option value="ADMIN">{roles.ADMIN}</option>
                                    <option value="OWNER">{roles.OWNER}</option>
                                  </HoverSelect>
                                  <button
                                    type="button"
                                    className="cat-action-btn delete-btn team-member-remove-btn"
                                    onClick={() =>
                                      setConfirmState({
                                        kind: 'remove-member',
                                        memberUserId: m.userId,
                                        title: [`Gỡ ${m.fullName} khỏi nhóm`, `Remove ${m.fullName} from the team`],
                                        message: [`Bạn có chắc chắn muốn gỡ ${m.fullName} (${m.email}) khỏi dự án "${workspace.name}" không?`, `Are you sure you want to remove ${m.fullName} (${m.email}) from "${workspace.name}"?`],
                                        warningNote: ['Các công việc đang giao cho thành viên này sẽ tự động chuyển về Backlog và bỏ phân công.', 'Work assigned to this member will move back to the backlog and become unassigned.'],
                                        confirmText: ['Gỡ thành viên', 'Remove member'],
                                      })
                                    }
                                    title={tr(`Gỡ ${m.fullName} khỏi nhóm`, `Remove ${m.fullName} from the team`)}
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </>
                              ) : (
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                  <span className={`team-role-badge ${isAdmin ? 'is-admin' : 'is-member'}`}>
                                    <Shield size={11} />
                                    <span>{isAdmin ? roles.ADMIN : roles.MEMBER}</span>
                                  </span>
                                  {canRemoveThisMember && (
                                    <button
                                      type="button"
                                      className="cat-action-btn delete-btn team-member-remove-btn"
                                      onClick={() =>
                                        setConfirmState({
                                          kind: 'remove-member',
                                          memberUserId: m.userId,
                                          title: [`Gỡ ${m.fullName} khỏi nhóm`, `Remove ${m.fullName} from the team`],
                                          message: [`Bạn có chắc chắn muốn gỡ ${m.fullName} (${m.email}) khỏi dự án "${workspace.name}" không?`, `Are you sure you want to remove ${m.fullName} (${m.email}) from "${workspace.name}"?`],
                                          warningNote: ['Các công việc đang giao cho thành viên này sẽ tự động chuyển về Backlog và bỏ phân công.', 'Work assigned to this member will move back to the backlog and become unassigned.'],
                                          confirmText: ['Gỡ thành viên', 'Remove member'],
                                        })
                                      }
                                      title={tr(`Gỡ ${m.fullName} khỏi nhóm`, `Remove ${m.fullName} from the team`)}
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
                                          title: [`Rời khỏi nhóm "${workspace.name}"`, `Leave "${workspace.name}"`],
                                          message: [`Bạn có chắc chắn muốn rời khỏi không gian nhóm "${workspace.name}" không?`, `Are you sure you want to leave the team workspace "${workspace.name}"?`],
                                          warningNote: ['Toàn bộ công việc đang giao cho bạn sẽ tự động chuyển về Backlog và bỏ phân công.', 'All work assigned to you will move back to the backlog and become unassigned.'],
                                          confirmText: ['Rời nhóm', 'Leave team'],
                                        })
                                      }
                                    >
                                      <LogOut size={12} />
                                      <span>{tr('Rời nhóm', 'Leave team')}</span>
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
                      <strong>{roles.OWNER}</strong>
                    </div>
                    <span>{tr('Toàn quyền quản lý dự án, phân quyền Phó nhóm, chuyển nhượng và xóa nhóm.', 'Manage the project, assign team admins, transfer ownership, and delete the team.')}</span>
                  </div>
                  <div className="team-role-legend-item">
                    <div className="team-role-legend-head">
                      <span className="team-role-dot is-admin" />
                      <strong>{roles.ADMIN}</strong>
                    </div>
                    <span>{tr('Sửa thông tin dự án, mời/gỡ thành viên, bật liên kết mời và quản lý công việc.', 'Edit project details, invite or remove members, enable invite links, and manage work items.')}</span>
                  </div>
                  <div className="team-role-legend-item">
                    <div className="team-role-legend-head">
                      <span className="team-role-dot is-member" />
                      <strong>{roles.MEMBER}</strong>
                    </div>
                    <span>{tr('Tạo, kéo thả trạng thái, checklist AI và bình luận công việc nhóm.', 'Create work items, drag them between statuses, generate AI checklists, and comment.')}</span>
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
                        <strong className="team-aside-card-title">{tr('Mời thành viên vào nhóm', 'Invite a team member')}</strong>
                        <p className="team-aside-card-desc">
                          {tr('Nhập email tài khoản SmartTask để thêm trực tiếp vào ', 'Enter a SmartTask account email to add a member directly to ')}<strong>{workspace.name}</strong>.
                        </p>
                      </div>
                    </div>

                    <form className="team-invite-form-stacked" onSubmit={handleInviteMember}>
                      <input
                        type="email"
                        required
                        className="team-invite-input"
                        placeholder={tr('thanhvien@gmail.com', 'member@gmail.com')}
                        aria-label={tr('Email thành viên mới', 'New member email')}
                        value={inviteEmail}
                        onChange={(e) => setInviteEmail(e.target.value)}
                      />
                      <div className="team-invite-form-actions">
                        {isWorkspaceOwner ? (
                          <HoverSelect
                            className="team-filter-select is-invite-role"
                            value={inviteRole}
                            onChange={(e) => setInviteRole(e.target.value as 'MEMBER' | 'ADMIN')}
                            aria-label={tr('Vai trò thành viên mới', 'Role for new member')}
                          >
                            <option value="MEMBER">{roles.MEMBER}</option>
                            <option value="ADMIN">{roles.ADMIN}</option>
                          </HoverSelect>
                        ) : (
                          <span className="team-role-badge is-member" style={{ height: 36, padding: '0 12px' }}>
                            <Shield size={12} />
                            <span>{tr('Vai trò: Thành viên', 'Role: Member')}</span>
                          </span>
                        )}
                        <button type="submit" className="team-btn-primary team-invite-submit-btn" disabled={isInviting}>
                          {isInviting ? <Loader2 size={14} className="auth-spin" /> : <Plus size={15} />}
                          <span>{tr('Thêm vào nhóm', 'Add to team')}</span>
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
                        <strong className="team-aside-card-title">{tr('Liên kết & mã mời nhóm', 'Team invite link and code')}</strong>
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
                        {workspace.inviteCode ? tr('Đang bật', 'Enabled') : tr('Bật link mời', 'Enable invite link')}
                      </button>
                    </div>
                    {workspace.inviteCode ? (
                      <>
                        <div className="team-invite-link-row">
                          <input
                            type="text"
                            readOnly
                            className="team-invite-input team-invite-url-input"
                            aria-label={tr('Liên kết mời nhóm', 'Team invite link')}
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
                            <span>{copiedTeamKey === 'url' ? tr('Đã chép', 'Copied') : tr('Chép link', 'Copy link')}</span>
                          </button>
                        </div>
                        <div className="team-invite-link-footer">
                          <button
                            type="button"
                            className="team-invite-code-pill"
                            onClick={() => handleCopyTeamText(workspace.inviteCode!, 'code')}
                            title={tr('Bấm để sao chép mã mời', 'Click to copy the invite code')}
                          >
                            <span>{tr('Mã mời: ', 'Invite code: ')}<strong>{workspace.inviteCode}</strong></span>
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
                                aria-label={tr('Vai trò mặc định khi tham gia qua link', 'Default role for people joining via the link')}
                              >
                                <option value="MEMBER">{tr('Vào làm Thành viên', 'Join as a member')}</option>
                                <option value="ADMIN">{tr('Vào làm Phó nhóm', 'Join as an admin')}</option>
                              </HoverSelect>
                            ) : (
                              <span className={`team-role-badge ${workspace.inviteDefaultRole === 'ADMIN' ? 'is-admin' : 'is-member'}`}>
                                <span>
                                  {workspace.inviteDefaultRole === 'ADMIN'
                                    ? tr('Vào làm Phó nhóm', 'Join as an admin')
                                    : tr('Vào làm Thành viên', 'Join as a member')}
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
                                  ? tr('Chỉ Trưởng nhóm mới có thể đổi mã mời Phó nhóm', 'Only the owner can change an admin invite code')
                                  : tr('Tạo mã mời mới (vô hiệu hóa mã cũ)', 'Generate a new invite code (disables the old one)')
                              }
                            >
                              <RefreshCw size={12} className={isInviteLinkBusy ? 'auth-spin' : ''} />
                            </button>
                          </div>
                        </div>
                      </>
                    ) : (
                      <p className="team-aside-card-desc" style={{ margin: 0 }}>
                        {tr('Bật liên kết để tạo mã mời cố định chia sẻ nhanh cho đồng đội; bạn có thể đổi mã mới hoặc tắt bất cứ lúc nào.', 'Enable the invite link to share a reusable code with teammates. You can generate a new code or disable the link at any time.')}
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
            title: [`Xóa công việc ${issue.issueKey}`, `Delete ${issue.issueKey}`],
            message: [`Bạn có chắc chắn muốn xóa công việc "${issue.title}" khỏi nhóm?`, `Are you sure you want to delete "${issue.title}" from the team?`],
            warningNote: ['Toàn bộ checklist việc con, bình luận và lịch trình gắn với công việc này sẽ bị xóa vĩnh viễn.', 'All checklist steps, comments, and scheduled times for this work item will be permanently deleted.'],
            confirmText: ['Xóa công việc', 'Delete work item'],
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
            title: [`Xóa không gian nhóm "${workspace.name}"`, `Delete team workspace "${workspace.name}"`],
            message: [`Bạn có chắc chắn muốn xóa vĩnh viễn không gian nhóm "${workspace.name}" (${workspace.projectKey}) không?`, `Are you sure you want to permanently delete "${workspace.name}" (${workspace.projectKey})?`],
            warningNote: ['Toàn bộ công việc, checklist, bình luận, lịch trình và danh sách thành viên trong nhóm này sẽ bị xóa vĩnh viễn.', 'All work items, checklists, comments, schedules, and membership records in this team will be permanently deleted.'],
            confirmText: ['Xóa không gian nhóm', 'Delete team workspace'],
          })
        }
        onRequestLeaveWorkspace={() => {
          if (!myMember) return;
          setConfirmState({
            kind: 'leave-team',
            memberUserId: myMember.userId,
            title: [`Rời khỏi nhóm "${workspace.name}"`, `Leave "${workspace.name}"`],
            message: [`Bạn có chắc chắn muốn rời khỏi không gian nhóm "${workspace.name}" không?`, `Are you sure you want to leave the team workspace "${workspace.name}"?`],
            warningNote: ['Bạn sẽ không còn quyền xem bảng Kanban và lịch trình nhóm này nữa.', "You will no longer have access to this team's Kanban board or schedule."],
            confirmText: ['Rời nhóm', 'Leave team'],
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
            aria-label={tr('Chọn thời gian xếp lịch', 'Choose a scheduled time')}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="team-modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Clock size={17} style={{ color: 'var(--primary)' }} />
                <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: 'var(--text)' }}>
                  {tr('Chọn thời gian xếp lịch', 'Choose a scheduled time')}
                </h2>
              </div>
              <button
                type="button"
                className="team-col-add-btn"
                onClick={() => !cachedDropSchedule.isSubmitting && setPendingDropSchedule(null)}
                title={tr('Đóng', 'Close')}
                aria-label={tr('Đóng', 'Close')}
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
                  {tr('Ngày thực hiện: ', 'Scheduled date: ')}<strong>{formatShortDate(toLocalOffsetIso(cachedDropSchedule.targetDayStr, '09:00'), isEnglish)}</strong>
                </div>
                <div className="team-modal-grid-2">
                  <div className="team-form-field">
                    <label className="team-form-label" htmlFor="team-drop-start-time">{tr('Bắt đầu', 'Start')}</label>
                    <Time24Input
                      id="team-drop-start-time"
                      value={cachedDropSchedule.startTime}
                      onChange={(val) =>
                        setPendingDropSchedule((prev) => (prev ? { ...prev, startTime: val } : null))
                      }
                    />
                  </div>
                  <div className="team-form-field">
                    <label className="team-form-label" htmlFor="team-drop-end-time">{tr('Kết thúc', 'End')}</label>
                    <Time24Input
                      id="team-drop-end-time"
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
                  {tr('Hủy', 'Cancel')}
                </button>
                <button
                  type="submit"
                  className="team-btn-primary"
                  disabled={cachedDropSchedule.isSubmitting || cachedDropSchedule.endTime <= cachedDropSchedule.startTime}
                >
                  {cachedDropSchedule.isSubmitting ? <Loader2 size={14} className="auth-spin" /> : <Check size={14} />}
                  <span>{tr('Xác nhận xếp lịch', 'Confirm schedule')}</span>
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
            aria-label={tr('Công việc đã hoàn thành', 'Completed work')}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="team-modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Archive size={18} style={{ color: 'var(--primary)' }} />
                <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text)' }}>
                  {tr('Công việc đã hoàn thành (', 'Completed work (')}{filteredArchivedIssues.length})
                </h2>
              </div>
              <button
                type="button"
                className="team-col-add-btn"
                onClick={() => setIsArchivedModalOpen(false)}
                title={tr('Đóng', 'Close')}
                aria-label={tr('Đóng', 'Close')}
              >
                <X size={16} />
              </button>
            </div>
            <div className="team-archived-filters">
              <div className="team-archived-date-group">
                <label className="team-archived-filter-label">{tr('Từ ngày', 'From')}</label>
                <DateInput
                  value={archivedFromDate}
                    ariaLabel={tr('Ngày (DD/MM/YYYY)', 'From date (DD/MM/YYYY)')}
                  onChange={(val) => {
                    setArchivedFromDate(val);
                    if (archivedToDate && val && val > archivedToDate) {
                      setArchivedToDate(val);
                    }
                  }}
                />
              </div>
              <div className="team-archived-date-group">
                <label className="team-archived-filter-label">{tr('Đến ngày', 'To')}</label>
                <DateInput
                  value={archivedToDate}
                    ariaLabel={tr('Ngày (DD/MM/YYYY)', 'To date (DD/MM/YYYY)')}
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
                title={tr('Đặt lại về tuần hiện tại (T2 - CN)', 'Reset to the current week (Mon–Sun)')}
              >
                {tr('Tuần này', 'This week')}
              </button>
              <button
                type="button"
                className="team-btn-secondary"
                style={{ height: 34, padding: '0 10px', fontSize: '0.78rem', whiteSpace: 'nowrap' }}
                onClick={() => setArchivedSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
                title={tr('Đảo thứ tự sắp xếp theo thời gian hoàn thành', 'Reverse the completion-date sort order')}
              >
                <ArrowUpDown size={13} />
                <span>{archivedSortDir === 'desc' ? tr('Hoàn thành: Z → A', 'Completed: newest first') : tr('Hoàn thành: A → Z', 'Completed: oldest first')}</span>
              </button>
            </div>
            <div className="team-modal-body" style={{ maxHeight: '56vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
              {filteredArchivedIssues.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '28px 16px', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
                  {archivedIssues.length === 0 ? (
                    <>{tr('Chưa có công việc nào được lưu trữ. Kéo công việc sang cột ', 'No archived work yet. Drag a work item to ')}<strong>{tr('Hoàn thành', 'Done')}</strong>{tr(' rồi bấm ', ' and click ')}<strong>{tr('Lưu trữ', 'Archive')}</strong>{tr(' để chuyển vào đây.', ' to move it here.')}</>
                  ) : (
                    <>{tr('Không có công việc đã hoàn thành nào trong khoảng thời gian đã chọn.', 'No completed work in the selected date range.')}</>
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
                        <span>{tr('Phụ trách: ', 'Assignee: ')}{item.assigneeName || tr('Chưa giao', 'Unassigned')}</span>
                        <span>{tr('· Ưu tiên: ', '· Priority: ')}{priorities[item.priority]}</span>
                        {(item.updatedAt || item.createdAt) && (
                          <span>
                            {tr('· Hoàn thành: ', '· Completed: ')}{formatTimeHHMM(item.updatedAt || item.createdAt)} {formatShortDate(item.updatedAt || item.createdAt, isEnglish)}
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="team-btn-secondary"
                      style={{ height: 32, padding: '0 10px', fontSize: '0.78rem', whiteSpace: 'nowrap' }}
                      onClick={() => handleQuickStatusChange(item, 'DONE')}
                      title={tr('Khôi phục về cột Hoàn thành trên bảng Kanban', 'Restore to the Done column on the Kanban board')}
                    >
                      <RotateCcw size={13} />
                      <span>{tr('Khôi phục', 'Restore')}</span>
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
        title={confirmState?.title[isEnglish ? 1 : 0] || ''}
        message={confirmState?.message[isEnglish ? 1 : 0] || ''}
        warningNote={confirmState?.warningNote?.[isEnglish ? 1 : 0]}
        confirmText={confirmState?.confirmText[isEnglish ? 1 : 0] || tr('Xác nhận', 'Confirm')}
        cancelText={tr('Hủy bỏ', 'Cancel')}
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
