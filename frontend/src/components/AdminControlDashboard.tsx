import { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  Users,
  ScrollText,
  Sparkles,
  HardDrive,
  Bell,
  Settings,
  ArrowLeft,
  RefreshCw,
  Search,
  Lock,
  Unlock,
  UserPlus,
  Trash2,
  Eye,
  LogOut,
  Sun,
  Moon,
  X,
  Download,
  Loader2,
  Shield,
  Eraser,
  Save,
  Send,
} from 'lucide-react';
import {
  adminService,
  AdminOverviewResponse,
  AdminUserListResponse,
  AdminUserDetailResponse,
  AdminUserSummary,
  AdminActivityLogListResponse,
  AdminActivityLogItem,
  AdminAiStatsResponse,
  AdminAiLogListResponse,
  AdminAiLogItem,
  AdminStorageOverviewResponse,
  AdminSystemSettingsResponse,
  BroadcastHistoryItem,
} from '../services/adminService';
import type { AuthResponse } from '../services/authService';
import { realtimeService } from '../services/realtimeService';
import HoverSelect from './HoverSelect';
import { useModalAnimation } from '../hooks/useModalAnimation';
import { useLanguage } from '../i18n/LanguageContext';
import { localizeAdminLogDescription } from '../i18n/adminLogText';
import { formatApiErrorMessage } from '../utils/apiErrorHandler';
import './AdminControlDashboard.css';

export type AdminSectionId = 'overview' | 'accounts' | 'logs' | 'ai' | 'storage' | 'notifications' | 'settings';

interface AdminControlDashboardProps {
  currentUser: AuthResponse;
  theme: 'light' | 'dark';
  portalPhase?: 'entering' | 'open' | 'exiting';
  onToggleTheme: () => void;
  onBackToApp: () => void;
  onShowToast?: (msg: string) => void;
}

type Translate = (vi: string, en: string) => string;
type LocalizedCopy = readonly [vi: string, en: string];

const getAdminMenuItems = (tr: Translate): {
  id: AdminSectionId;
  label: string;
  title: string;
  icon: typeof Activity;
}[] => [
  {
    id: 'overview',
    label: tr('Thống kê và giám sát', "Statistics and monitoring"),
    title: tr('Thống kê và giám sát hệ thống', "System statistics and monitoring"),
    icon: Activity,
  },
  {
    id: 'accounts',
    label: tr('Quản lý tài khoản', "Account management"),
    title: tr('Quản lý danh sách tài khoản', "Manage user accounts"),
    icon: Users,
  },
  {
    id: 'logs',
    label: tr('Nhật ký hoạt động', "Activity logs"),
    title: tr('Quản lý nhật ký hoạt động', "Manage activity logs"),
    icon: ScrollText,
  },
  {
    id: 'ai',
    label: tr('Quản lý sử dụng AI', "AI usage"),
    title: tr('Quản lý và theo dõi sử dụng AI', "Monitor and manage AI usage"),
    icon: Sparkles,
  },
  {
    id: 'storage',
    label: tr('Dung lượng dữ liệu', "Data storage"),
    title: tr('Quản lý dung lượng dữ liệu hệ thống', "Manage system storage"),
    icon: HardDrive,
  },
  {
    id: 'notifications',
    label: tr('Gửi thông báo', "Broadcast notifications"),
    title: tr('Gửi thông báo toàn hệ thống', "Broadcast system notifications"),
    icon: Bell,
  },
  {
    id: 'settings',
    label: tr('Cài đặt hệ thống', "System settings"),
    title: tr('Cài đặt hệ thống', "System settings"),
    icon: Settings,
  },
];

const getBroadcastTemplates = (tr: Translate): {
  label: string;
  type: 'system' | 'alert' | 'ai' | 'reminder' | 'success';
  title: string;
  message: string;
}[] => [
  {
    label: tr('Thông báo sắp bảo trì', "Upcoming maintenance"),
    type: 'alert',
    title: tr('Thông báo bảo trì hệ thống định kỳ', "Scheduled system maintenance"),
    message: tr('Hệ thống SmartTask sẽ tiến hành bảo trì nâng cấp máy chủ trong khoảng 15 phút vào lúc 23:30 hôm nay. Vui lòng lưu lại công việc trước thời điểm này.', "SmartTask will undergo a server upgrade for about 15 minutes at 23:30 today. Please save your work before then."),
  },
  {
    label: tr('Gợi ý sử dụng tính năng', "Feature tips"),
    type: 'ai',
    title: tr('Mẹo sắp xếp lịch tự động hiệu quả với trợ lý AI', "Tips for scheduling with the AI assistant"),
    message: tr('Bạn có thể thiết lập khung giờ cố định trong phần Cài đặt để AI tự động né giờ học, giờ nghỉ trưa và sắp xếp công việc vào khung giờ hiệu suất cao.', "Set up fixed time slots in Settings so the AI can avoid classes and lunch breaks and schedule work during your most productive hours."),
  },
  {
    label: tr('Cập nhật phiên bản mới', "New release"),
    type: 'success',
    title: tr('SmartTask vừa cập nhật cải tiến hiệu năng', "SmartTask performance improvements"),
    message: tr('Hệ thống vừa bổ sung cải tiến đồng bộ thông báo thời gian thực và tối ưu tốc độ tải lịch trình. Chúc bạn một ngày làm việc hiệu quả!', "This update improves real-time notification syncing and makes schedules load faster. Have a productive day!"),
  },
];

const EN_TABLE_LABELS: Readonly<Record<string, string>> = {
  nguoidung: 'User accounts',
  vaitro: 'Role definitions',
  vaitronguoidung: 'User roles',
  caidatnguoidung: 'User preferences',
  caidathethong: 'System configuration',
  khonggianlamviec: 'Workspaces',
  thanhviennhom: 'Team members',
  danhmuc: 'Task categories',
  congviec: 'Tasks',
  congvieccon: 'Subtasks (checklist)',
  khoithoigian: 'Calendar time blocks',
  ghichu: 'Personal notes',
  khunggio: 'Fixed time slots',
  nhatkyai: 'Gemini AI logs',
  nhatkyhoatdong: 'System activity logs',
  thongbao: 'System notifications',
  phiendangnhap: 'Device sign-in sessions',
  lich_su_media: 'Background image and video history',
  lichsudiadiem: 'Location suggestion history',
  nhatkynangsuat: 'Productivity summaries',
  nhatkythoiquen: 'Daily habit streaks',
  chiaselich: 'Shared schedules',
  xacthucotp: 'OTP verification codes',
};

const EN_AI_ACTIONS: Readonly<Record<string, string>> = {
  NATURAL_PARSING: 'Natural language parsing',
  AUTO_SCHEDULE: 'Auto-scheduling',
  TASK_BREAKDOWN: 'Task breakdown',
  SCHEDULE_IMPORT: 'Schedule import',
  NOTE_SUMMARY: 'Note summary',
  TEAM_ASSIST: 'Team assistance',
  RESCHEDULE_OVERDUE: 'Reschedule overdue tasks',
};

const EN_STATUSES: Readonly<Record<string, string>> = {
  SUCCESS: 'Success',
  FAILED: 'Failed',
  PARTIALLY_APPLIED: 'Partially applied',
  ERROR: 'Error',
};

function countLabel(count: number, singular: string, plural = `${singular}s`): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? singular : plural}`;
}

function formatTrendDate(date: string, short = false): string {
  const parsed = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime())) return date;
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    ...(short ? {} : { year: 'numeric' }),
  }).format(parsed);
}

function formatDateTime(locale: string, value?: string | Date | null): string {
  if (!value) return '—';
  const d = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(d.getTime())) return '—';
  return new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(d);
}

function formatClockWithSeconds(locale: string, d: Date): string {
  if (!Number.isFinite(d.getTime())) return '—';
  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hourCycle: 'h23',
  }).format(d);
}

function formatUptime(tr: Translate, seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return tr(`${d} ngày ${h} giờ ${m} phút ${sec} giây`, `${d}d ${h}h ${m}m ${sec}s`);
  if (h > 0) return tr(`${h} giờ ${m} phút ${sec} giây`, `${h}h ${m}m ${sec}s`);
  return tr(`${m} phút ${sec} giây`, `${m}m ${sec}s`);
}

function formatBroadcastTypeLabel(tr: Translate, type: string): { label: string; cls: string } {
  switch ((type || '').toLowerCase()) {
    case 'alert':
      return { label: tr('Cảnh báo / Bảo trì', "Alert / Maintenance"), cls: 'danger' };
    case 'ai':
      return { label: tr('Gợi ý tính năng', "Feature tip"), cls: 'primary' };
    case 'reminder':
      return { label: tr('Nhắc nhở', "Reminder"), cls: 'warning' };
    case 'success':
      return { label: tr('Cập nhật mới', "New update"), cls: 'success' };
    default:
      return { label: tr('Thông báo hệ thống', "System notification"), cls: 'info' };
  }
}

function formatTargetScopeLabel(tr: Translate, scope: string): string {
  switch ((scope || '').toUpperCase()) {
    case 'ALL_USERS':
      return tr('Toàn bộ tài khoản', "All accounts");
    case 'ADMINS_ONLY':
      return tr('Chỉ quản trị viên', "Administrators only");
    case 'SPECIFIC_USER':
      return tr('Tài khoản cụ thể', "Specific account");
    default:
      return tr('Tất cả tài khoản hoạt động', "All active accounts");
  }
}

export default function AdminControlDashboard({
  currentUser,
  theme,
  portalPhase = 'open',
  onToggleTheme,
  onBackToApp,
  onShowToast,
}: AdminControlDashboardProps) {
  const { isEnglish } = useLanguage();
  const locale = isEnglish ? 'en-US' : 'vi-VN';
  const tr: Translate = (vi, en) => (isEnglish ? en : vi);
  // Async completions read the current language without restarting fetch or poll effects.
  const isEnglishRef = useRef(isEnglish);
  isEnglishRef.current = isEnglish;
  const actionText = useCallback<Translate>((vi, en) => (isEnglishRef.current ? en : vi), []);
  const menuItems = getAdminMenuItems(tr);
  const broadcastTemplates = getBroadcastTemplates(tr);
  const [activeSection, setActiveSection] = useState<AdminSectionId | null>(null);
  const [renderedSection, setRenderedSection] = useState<AdminSectionId | null>(null);
  const [stagePhase, setStagePhase] = useState<'entering' | 'exiting'>('entering');
  const stageTimerRef = useRef<number | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState(true);
  const [isBackgroundSyncing, setIsBackgroundSyncing] = useState(false);
  const pollInFlightRef = useRef(false);
  const lastFilterInputMsRef = useRef(0);

  // Live 1-second ticker for real-time clock & uptime
  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now());
  const [serverOffsetMs, setServerOffsetMs] = useState<number>(0);
  const [overviewFetchedAtMs, setOverviewFetchedAtMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowTickMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    return () => {
      if (stageTimerRef.current !== null) {
        window.clearTimeout(stageTimerRef.current);
      }
    };
  }, []);

  const switchSection = useCallback((next: AdminSectionId | null) => {
    if (next === activeSection) return;
    setActiveSection(next);
    if (stageTimerRef.current !== null) {
      window.clearTimeout(stageTimerRef.current);
    }
    setStagePhase('exiting');
    stageTimerRef.current = window.setTimeout(() => {
      setRenderedSection(next);
      setStagePhase('entering');
      stageTimerRef.current = null;
    }, 150);
  }, [activeSection]);

  // Overview state
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [trendMetric, setTrendMetric] = useState<'activities' | 'newTasks' | 'aiRequests' | 'newUsers'>('activities');

  // Accounts state
  const [usersData, setUsersData] = useState<AdminUserListResponse | null>(null);
  const [userSearch, setUserSearch] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState('ALL');
  const [userRoleFilter, setUserRoleFilter] = useState('ALL');
  const [userProviderFilter, setUserProviderFilter] = useState('ALL');
  const [userPage, setUserPage] = useState(0);

  const [selectedUserDetail, setSelectedUserDetail] = useState<AdminUserDetailResponse | null>(null);
  const [cachedUserDetail, setCachedUserDetail] = useState<AdminUserDetailResponse | null>(null);
  const [isLoadingUserDetail, setIsLoadingUserDetail] = useState(false);
  const { shouldRender: showUserDetailModal, isClosing: isClosingUserDetail } = useModalAnimation(
    Boolean(selectedUserDetail) || isLoadingUserDetail,
    180
  );
  useEffect(() => {
    if (selectedUserDetail) setCachedUserDetail(selectedUserDetail);
  }, [selectedUserDetail]);

  const [isCreateUserOpen, setIsCreateUserOpen] = useState(false);
  const { shouldRender: showCreateUserModal, isClosing: isClosingCreateUser } = useModalAnimation(isCreateUserOpen, 180);
  const [newUserForm, setNewUserForm] = useState({
    fullName: '',
    email: '',
    password: '',
    admin: false,
  });
  const [isSubmittingUser, setIsSubmittingUser] = useState(false);

  // Activity Logs state
  const [logsData, setLogsData] = useState<AdminActivityLogListResponse | null>(null);
  const [logSearch, setLogSearch] = useState('');
  const [logModule, setLogModule] = useState('');
  const [logStatus, setLogStatus] = useState('');
  const [logFromDate, setLogFromDate] = useState('');
  const [logToDate, setLogToDate] = useState('');
  const [logPage, setLogPage] = useState(0);
  const [inspectLogItem, setInspectLogItem] = useState<AdminActivityLogItem | null>(null);
  const [cachedLogItem, setCachedLogItem] = useState<AdminActivityLogItem | null>(null);
  const { shouldRender: showInspectLogModal, isClosing: isClosingInspectLog } = useModalAnimation(Boolean(inspectLogItem), 180);
  useEffect(() => {
    if (inspectLogItem) setCachedLogItem(inspectLogItem);
  }, [inspectLogItem]);

  // AI Monitoring state
  const [aiStats, setAiStats] = useState<AdminAiStatsResponse | null>(null);
  const [aiLogs, setAiLogs] = useState<AdminAiLogListResponse | null>(null);
  const [aiLogSearch, setAiLogSearch] = useState('');
  const [aiActionFilter, setAiActionFilter] = useState('');
  const [aiStatusFilter, setAiStatusFilter] = useState('');
  const [aiLogPage, setAiLogPage] = useState(0);
  const [inspectAiLog, setInspectAiLog] = useState<AdminAiLogItem | null>(null);
  const [cachedAiLog, setCachedAiLog] = useState<AdminAiLogItem | null>(null);
  const { shouldRender: showInspectAiModal, isClosing: isClosingInspectAi } = useModalAnimation(Boolean(inspectAiLog), 180);
  useEffect(() => {
    if (inspectAiLog) setCachedAiLog(inspectAiLog);
  }, [inspectAiLog]);

  // Storage state
  const [storageData, setStorageData] = useState<AdminStorageOverviewResponse | null>(null);
  const [isCleaningStorage, setIsCleaningStorage] = useState(false);

  // Broadcast notifications state
  const [broadcastForm, setBroadcastForm] = useState<{
    title: string;
    message: string;
    type: 'system' | 'alert' | 'ai' | 'reminder' | 'success';
    targetScope: 'ALL_ACTIVE' | 'ALL_USERS' | 'ADMINS_ONLY' | 'SPECIFIC_USER';
    targetUserId: string;
  }>({
    title: '',
    message: '',
    type: 'system',
    targetScope: 'ALL_ACTIVE',
    targetUserId: '',
  });
  const [broadcastHistory, setBroadcastHistory] = useState<BroadcastHistoryItem[]>([]);
  const [broadcastUsersList, setBroadcastUsersList] = useState<AdminUserSummary[]>([]);
  const [isSendingBroadcast, setIsSendingBroadcast] = useState(false);

  // System Settings state
  const [sysSettings, setSysSettings] = useState<AdminSystemSettingsResponse | null>(null);
  const [settingsDraft, setSettingsDraft] = useState<AdminSystemSettingsResponse | null>(null);
  const [isSavingSettings, setIsSavingSettings] = useState(false);

  // Confirm Dialog state
  const [confirmState, setConfirmState] = useState<{
    title: LocalizedCopy;
    message: LocalizedCopy;
    confirmLabel: LocalizedCopy;
    danger?: boolean;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [cachedConfirmState, setCachedConfirmState] = useState<typeof confirmState>(null);
  const { shouldRender: showConfirmModal, isClosing: isClosingConfirm } = useModalAnimation(Boolean(confirmState), 180);
  useEffect(() => {
    if (confirmState) setCachedConfirmState(confirmState);
  }, [confirmState]);
  const [isConfirmBusy, setIsConfirmBusy] = useState(false);

  const loadOverview = useCallback(async (options?: boolean | { silent?: boolean; showToast?: boolean }) => {
    const showSuccessToast = typeof options === 'boolean' ? options : Boolean(options?.showToast);
    const silent = typeof options === 'object' && Boolean(options?.silent);
    if (silent) {
      setIsBackgroundSyncing(true);
    } else {
      setIsLoading(true);
    }
    try {
      const data = await adminService.getOverview();
      setOverview(data);
      const fetchedAt = Date.now();
      setOverviewFetchedAtMs(fetchedAt);
      if (data.systemHealth?.serverTime) {
        const srvMs = new Date(data.systemHealth.serverTime).getTime();
        if (Number.isFinite(srvMs)) {
          setServerOffsetMs(srvMs - fetchedAt);
        }
      }
      if (showSuccessToast) onShowToast?.(actionText('Đã làm mới dữ liệu thống kê và giám sát hệ thống.', "System statistics and monitoring data refreshed."));
    } catch (err) {
      if (!silent) {
        onShowToast?.(formatApiErrorMessage(err, actionText('Không thể tải thống kê hệ thống.', "Could not load system statistics.")));
      }
    } finally {
      if (silent) {
        setIsBackgroundSyncing(false);
      } else {
        setIsLoading(false);
      }
    }
  }, [onShowToast, actionText]);

  const loadUsers = useCallback(async (options?: boolean | { silent?: boolean; showToast?: boolean }) => {
    const showSuccessToast = typeof options === 'boolean' ? options : Boolean(options?.showToast);
    const silent = typeof options === 'object' && Boolean(options?.silent);
    if (silent) {
      setIsBackgroundSyncing(true);
    } else {
      setIsLoading(true);
    }
    try {
      const data = await adminService.listUsers({
        search: userSearch,
        status: userStatusFilter,
        role: userRoleFilter,
        provider: userProviderFilter,
        page: userPage,
        size: 12,
      });
      setUsersData(data);
      if (showSuccessToast) onShowToast?.(actionText('Đã làm mới danh sách tài khoản.', "Account list refreshed."));
    } catch (err) {
      if (!silent) {
        onShowToast?.(formatApiErrorMessage(err, actionText('Không thể tải danh sách tài khoản.', "Could not load accounts.")));
      }
    } finally {
      if (silent) {
        setIsBackgroundSyncing(false);
      } else {
        setIsLoading(false);
      }
    }
  }, [userSearch, userStatusFilter, userRoleFilter, userProviderFilter, userPage, onShowToast, actionText]);

  const loadLogs = useCallback(async (options?: boolean | { silent?: boolean; showToast?: boolean }) => {
    const showSuccessToast = typeof options === 'boolean' ? options : Boolean(options?.showToast);
    const silent = typeof options === 'object' && Boolean(options?.silent);
    if (silent) {
      setIsBackgroundSyncing(true);
    } else {
      setIsLoading(true);
    }
    try {
      const data = await adminService.getActivityLogs({
        module: logModule,
        status: logStatus,
        search: logSearch,
        fromDate: logFromDate,
        toDate: logToDate,
        page: logPage,
        size: 15,
      });
      setLogsData(data);
      if (showSuccessToast) onShowToast?.(actionText('Đã làm mới nhật ký hoạt động.', "Activity logs refreshed."));
    } catch (err) {
      if (!silent) {
        onShowToast?.(formatApiErrorMessage(err, actionText('Không thể tải nhật ký hoạt động.', "Could not load activity logs.")));
      }
    } finally {
      if (silent) {
        setIsBackgroundSyncing(false);
      } else {
        setIsLoading(false);
      }
    }
  }, [logModule, logStatus, logSearch, logFromDate, logToDate, logPage, onShowToast, actionText]);

  const loadAiSection = useCallback(async (options?: boolean | { silent?: boolean; showToast?: boolean }) => {
    const showSuccessToast = typeof options === 'boolean' ? options : Boolean(options?.showToast);
    const silent = typeof options === 'object' && Boolean(options?.silent);
    if (silent) {
      setIsBackgroundSyncing(true);
    } else {
      setIsLoading(true);
    }
    try {
      const [stats, logs] = await Promise.all([
        adminService.getAiStats(),
        adminService.getAiLogs({
          actionType: aiActionFilter,
          status: aiStatusFilter,
          search: aiLogSearch,
          page: aiLogPage,
          size: 12,
        }),
      ]);
      setAiStats(stats);
      setAiLogs(logs);
      if (showSuccessToast) onShowToast?.(actionText('Đã làm mới thống kê sử dụng AI.', "AI usage statistics refreshed."));
    } catch (err) {
      if (!silent) {
        onShowToast?.(formatApiErrorMessage(err, actionText('Không thể tải dữ liệu giám sát AI.', "Could not load AI monitoring data.")));
      }
    } finally {
      if (silent) {
        setIsBackgroundSyncing(false);
      } else {
        setIsLoading(false);
      }
    }
  }, [aiActionFilter, aiStatusFilter, aiLogSearch, aiLogPage, onShowToast, actionText]);

  const loadStorage = useCallback(async (options?: boolean | { silent?: boolean; showToast?: boolean }) => {
    const showSuccessToast = typeof options === 'boolean' ? options : Boolean(options?.showToast);
    const silent = typeof options === 'object' && Boolean(options?.silent);
    if (silent) {
      setIsBackgroundSyncing(true);
    } else {
      setIsLoading(true);
    }
    try {
      const data = await adminService.getStorageOverview();
      setStorageData(data);
      if (showSuccessToast) onShowToast?.(actionText('Đã làm mới thông tin dung lượng dữ liệu.', "Storage information refreshed."));
    } catch (err) {
      if (!silent) {
        onShowToast?.(formatApiErrorMessage(err, actionText('Không thể tải thống kê dung lượng dữ liệu.', "Could not load storage statistics.")));
      }
    } finally {
      if (silent) {
        setIsBackgroundSyncing(false);
      } else {
        setIsLoading(false);
      }
    }
  }, [onShowToast, actionText]);

  const loadNotificationsSection = useCallback(async (options?: boolean | { silent?: boolean; showToast?: boolean }) => {
    const showSuccessToast = typeof options === 'boolean' ? options : Boolean(options?.showToast);
    const silent = typeof options === 'object' && Boolean(options?.silent);
    if (silent) {
      setIsBackgroundSyncing(true);
    } else {
      setIsLoading(true);
    }
    try {
      const [history, usersRes] = await Promise.all([
        adminService.getBroadcastHistory(),
        adminService.listUsers({ page: 0, size: 100 }),
      ]);
      setBroadcastHistory(history);
      setBroadcastUsersList(usersRes.items);
      if (showSuccessToast) onShowToast?.(actionText('Đã làm mới lịch sử gửi thông báo.', "Broadcast history refreshed."));
    } catch (err) {
      if (!silent) {
        onShowToast?.(formatApiErrorMessage(err, actionText('Không thể tải dữ liệu gửi thông báo.', "Could not load broadcast data.")));
      }
    } finally {
      if (silent) {
        setIsBackgroundSyncing(false);
      } else {
        setIsLoading(false);
      }
    }
  }, [onShowToast, actionText]);

  const loadSettings = useCallback(async (options?: boolean | { silent?: boolean; showToast?: boolean }) => {
    const showSuccessToast = typeof options === 'boolean' ? options : Boolean(options?.showToast);
    const silent = typeof options === 'object' && Boolean(options?.silent);
    if (silent) {
      setIsBackgroundSyncing(true);
    } else {
      setIsLoading(true);
    }
    try {
      const data = await adminService.getSystemSettings();
      setSysSettings(data);
      if (!silent || !isSettingsDirtyRef.current) {
        setSettingsDraft(data);
      }
      if (showSuccessToast) onShowToast?.(actionText('Đã làm mới cấu hình hệ thống.', "System configuration refreshed."));
    } catch (err) {
      if (!silent) {
        onShowToast?.(formatApiErrorMessage(err, actionText('Không thể tải cài đặt hệ thống.', "Could not load system settings.")));
      }
    } finally {
      if (silent) {
        setIsBackgroundSyncing(false);
      } else {
        setIsLoading(false);
      }
    }
  }, [onShowToast, actionText]);

  const isSettingsDirtyRef = useRef(false);
  const selectedUserDetailIdRef = useRef<number | null>(null);
  const pollCycleCountRef = useRef(0);

  useEffect(() => {
    if (!renderedSection) return;
    if (renderedSection === 'overview') void loadOverview();
    else if (renderedSection === 'accounts') void loadUsers();
    else if (renderedSection === 'logs') void loadLogs();
    else if (renderedSection === 'ai') void loadAiSection();
    else if (renderedSection === 'storage') void loadStorage();
    else if (renderedSection === 'notifications') void loadNotificationsSection();
    else if (renderedSection === 'settings') void loadSettings();
  }, [renderedSection, loadOverview, loadUsers, loadLogs, loadAiSection, loadStorage, loadNotificationsSection, loadSettings]);

  const runSilentPoll = useCallback(async () => {
    if (!autoRefreshEnabled || pollInFlightRef.current) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    if (isConfirmBusy) return;
    if (Date.now() - lastFilterInputMsRef.current < 500) return;

    pollInFlightRef.current = true;
    pollCycleCountRef.current += 1;
    try {
      const tasks: Promise<unknown>[] = [];

      if (renderedSection === 'overview') {
        tasks.push(loadOverview({ silent: true }));
      } else if (renderedSection === 'accounts') {
        tasks.push(loadUsers({ silent: true }));
        const openUid = selectedUserDetailIdRef.current;
        if (openUid) {
          tasks.push(
            adminService
              .getUserDetail(openUid)
              .then((fresh) => {
                if (selectedUserDetailIdRef.current === openUid) {
                  setSelectedUserDetail(fresh);
                }
              })
              .catch(() => {})
          );
        }
      } else if (renderedSection === 'logs') {
        tasks.push(loadLogs({ silent: true }));
      } else if (renderedSection === 'ai') {
        tasks.push(loadAiSection({ silent: true }));
      } else if (renderedSection === 'storage') {
        tasks.push(loadStorage({ silent: true }));
      } else if (renderedSection === 'notifications') {
        tasks.push(loadNotificationsSection({ silent: true }));
      } else if (renderedSection === 'settings') {
        tasks.push(loadSettings({ silent: true }));
      }

      // Giữ đồng bộ nhẹ tổng quan hệ thống khi đang mở tab khác hoặc màn hình chờ
      if (renderedSection !== 'overview' && pollCycleCountRef.current % 2 === 1) {
        tasks.push(loadOverview({ silent: true }));
      }

      await Promise.all(tasks);
    } finally {
      pollInFlightRef.current = false;
    }
  }, [
    renderedSection,
    autoRefreshEnabled,
    isConfirmBusy,
    loadOverview,
    loadUsers,
    loadLogs,
    loadAiSection,
    loadStorage,
    loadNotificationsSection,
    loadSettings,
  ]);

  useEffect(() => {
    if (!autoRefreshEnabled) return;
    const intervalId = window.setInterval(() => {
      void runSilentPoll();
    }, 2000);
    let realtimeDebounce: number | null = null;
    const unsubscribeRealtime = realtimeService.subscribe(() => {
      if (realtimeDebounce !== null) {
        window.clearTimeout(realtimeDebounce);
      }
      realtimeDebounce = window.setTimeout(() => {
        realtimeDebounce = null;
        void runSilentPoll();
      }, 250);
    });
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void runSilentPoll();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(intervalId);
      if (realtimeDebounce !== null) {
        window.clearTimeout(realtimeDebounce);
      }
      unsubscribeRealtime();
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [autoRefreshEnabled, runSilentPoll]);

  const handleRefreshCurrent = () => {
    if (!renderedSection) return;
    if (renderedSection === 'overview') void loadOverview(true);
    else if (renderedSection === 'accounts') void loadUsers(true);
    else if (renderedSection === 'logs') void loadLogs(true);
    else if (renderedSection === 'ai') void loadAiSection(true);
    else if (renderedSection === 'storage') void loadStorage(true);
    else if (renderedSection === 'notifications') void loadNotificationsSection(true);
    else if (renderedSection === 'settings') void loadSettings(true);
  };

  const handleOpenUserDetail = async (userId: number) => {
    setIsLoadingUserDetail(true);
    try {
      const detail = await adminService.getUserDetail(userId);
      setSelectedUserDetail(detail);
    } catch (err) {
      onShowToast?.(formatApiErrorMessage(err, actionText('Không thể tải chi tiết tài khoản.', "Could not load account details.")));
    } finally {
      setIsLoadingUserDetail(false);
    }
  };

  const handleCreateUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingUser) return;
    setIsSubmittingUser(true);
    try {
      const created = await adminService.createUser({
        fullName: newUserForm.fullName.trim(),
        email: newUserForm.email.trim(),
        password: newUserForm.password,
        admin: newUserForm.admin,
        active: true,
      });
      setIsCreateUserOpen(false);
      setNewUserForm({ fullName: '', email: '', password: '', admin: false });
      onShowToast?.(actionText(`Đã tạo tài khoản ${created.email} thành công!`, `Account ${created.email} created successfully!`));
      await loadUsers();
    } catch (err) {
      onShowToast?.(formatApiErrorMessage(err, actionText('Không thể tạo tài khoản.', "Could not create the account.")));
    } finally {
      setIsSubmittingUser(false);
    }
  };

  const runConfirmAction = async () => {
    const activeConfirm = confirmState || cachedConfirmState;
    if (!activeConfirm || isConfirmBusy) return;
    setIsConfirmBusy(true);
    try {
      await activeConfirm.onConfirm();
      setConfirmState(null);
    } catch (err) {
      onShowToast?.(formatApiErrorMessage(err, actionText("Thao tác không thành công. Vui lòng thử lại.", "Action failed. Please try again.")));
    } finally {
      setIsConfirmBusy(false);
    }
  };

  const handleToggleLockUser = (u: AdminUserSummary) => {
    const nextActive = !u.active;
    setConfirmState({
      title: nextActive ? ['Mở khóa tài khoản', "Unlock account"] : ['Khóa tài khoản người dùng', "Lock user account"],
      message: nextActive
        ? [`Cho phép tài khoản ${u.email} đăng nhập và sử dụng hệ thống trở lại?`, `Allow ${u.email} to sign in and use SmartTask again?`]
        : [`Tài khoản ${u.email} sẽ bị khóa ngay lập tức và toàn bộ phiên đăng nhập hiện tại sẽ bị thu hồi.`, `${u.email} will be locked immediately and all current sessions will be revoked.`],
      confirmLabel: nextActive ? ['Mở khóa', "Unlock"] : ['Khóa tài khoản', "Lock account"],
      danger: !nextActive,
      onConfirm: async () => {
        try {
          await adminService.updateUserStatus(u.id, nextActive);
          onShowToast?.(nextActive ? actionText(`Đã mở khóa tài khoản ${u.email}.`, `Unlocked account ${u.email}.`) : actionText(`Đã khóa tài khoản ${u.email}.`, `Locked account ${u.email}.`));
          await loadUsers();
          if (selectedUserDetail?.summary.id === u.id) {
            void handleOpenUserDetail(u.id);
          }
        } catch (err) {
          onShowToast?.(formatApiErrorMessage(err, actionText('Không thể cập nhật trạng thái tài khoản.', "Could not update the account status.")));
        }
      },
    });
  };

  const handleToggleAdminRole = (u: AdminUserSummary) => {
    const nextAdmin = !u.admin;
    setConfirmState({
      title: nextAdmin ? ['Cấp quyền quản trị viên', "Grant administrator access"] : ['Thu hồi quyền quản trị viên', "Revoke administrator access"],
      message: nextAdmin
        ? [`Cấp toàn quyền truy cập SmartTask Admin Control cho tài khoản ${u.email}?`, `Grant ${u.email} full access to SmartTask Admin Control?`]
        : [`Thu hồi quyền quản trị viên của tài khoản ${u.email} (chuyển về Người dùng thông thường)?`, `Revoke administrator access for ${u.email} and make it a standard user account?`],
      confirmLabel: nextAdmin ? ['Cấp quyền Admin', "Grant admin access"] : ['Thu hồi quyền', "Revoke access"],
      danger: !nextAdmin,
      onConfirm: async () => {
        try {
          await adminService.updateUserRole(u.id, nextAdmin);
          onShowToast?.(nextAdmin ? actionText(`Đã cấp quyền quản trị viên cho ${u.email}.`, `Granted administrator access to ${u.email}.`) : actionText(`Đã thu hồi quyền quản trị viên của ${u.email}.`, `Revoked administrator access for ${u.email}.`));
          await loadUsers();
          if (selectedUserDetail?.summary.id === u.id) {
            void handleOpenUserDetail(u.id);
          }
        } catch (err) {
          onShowToast?.(formatApiErrorMessage(err, actionText('Không thể thay đổi vai trò tài khoản.', "Could not change the account role.")));
        }
      },
    });
  };

  const handleRevokeSessions = (u: AdminUserSummary) => {
    setConfirmState({
      title: ['Thu hồi toàn bộ phiên đăng nhập', "Revoke all sign-in sessions"],
      message: [`Đăng xuất tài khoản ${u.email} khỏi tất cả thiết bị đang hoạt động?`, `Sign ${u.email} out of all active devices?`],
      confirmLabel: ['Thu hồi phiên', "Revoke sessions"],
      danger: true,
      onConfirm: async () => {
        try {
          const res = await adminService.revokeUserSessions(u.id);
          onShowToast?.(actionText(res.message, `Revoked ${countLabel(res.revokedCount, "session")}.`));
          await loadUsers();
          if (selectedUserDetail?.summary.id === u.id) {
            void handleOpenUserDetail(u.id);
          }
        } catch (err) {
          onShowToast?.(formatApiErrorMessage(err, actionText('Không thể thu hồi phiên đăng nhập.', "Could not revoke sign-in sessions.")));
        }
      },
    });
  };

  const handleDeleteUser = (u: AdminUserSummary) => {
    setConfirmState({
      title: ['Xóa vĩnh viễn tài khoản', "Permanently delete account"],
      message: [`Bạn có chắc chắn muốn xóa vĩnh viễn tài khoản ${u.email} cùng toàn bộ dữ liệu công việc, không gian và ghi chú thuộc tài khoản này? Hành động này không thể hoàn tác.`, `Permanently delete ${u.email} and all of its tasks, workspaces, and notes? This action cannot be undone.`],
      confirmLabel: ['Xóa vĩnh viễn', "Delete permanently"],
      danger: true,
      onConfirm: async () => {
        try {
          await adminService.deleteUser(u.id);
          onShowToast?.(actionText(`Đã xóa vĩnh viễn tài khoản ${u.email}.`, `Permanently deleted account ${u.email}.`));
          if (selectedUserDetail?.summary.id === u.id) {
            setSelectedUserDetail(null);
          }
          await loadUsers();
        } catch (err) {
          onShowToast?.(formatApiErrorMessage(err, actionText('Không thể xóa tài khoản.', "Could not delete the account.")));
        }
      },
    });
  };

  const handleExportLogsJson = () => {
    if (!logsData?.items.length) return;
    const blob = new Blob([JSON.stringify(logsData.items, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `smarttask-activity-logs-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onShowToast?.(actionText('Đã xuất danh sách nhật ký hiện tại ra tệp JSON.', "Exported the current activity logs as JSON."));
  };

  const handleSendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSendingBroadcast) return;
    if (!broadcastForm.title.trim() || !broadcastForm.message.trim()) {
      onShowToast?.(actionText('Vui lòng nhập đầy đủ tiêu đề và nội dung thông báo.', "Enter both a notification title and a message."));
      return;
    }
    if (broadcastForm.targetScope === 'SPECIFIC_USER' && !broadcastForm.targetUserId) {
      onShowToast?.(actionText('Vui lòng chọn tài khoản cụ thể muốn gửi thông báo.', "Select the account you want to notify."));
      return;
    }

    setIsSendingBroadcast(true);
    try {
      const res = await adminService.broadcastNotification({
        title: broadcastForm.title.trim(),
        message: broadcastForm.message.trim(),
        type: broadcastForm.type,
        targetScope: broadcastForm.targetScope,
        targetUserId: broadcastForm.targetScope === 'SPECIFIC_USER' ? Number(broadcastForm.targetUserId) : undefined,
      });
      onShowToast?.(actionText(res.messageText, `Notification sent to ${countLabel(res.recipientCount, "recipient")}.`));
      setBroadcastForm((prev) => ({ ...prev, title: '', message: '' }));
      await loadNotificationsSection();
    } catch (err) {
      onShowToast?.(formatApiErrorMessage(err, actionText('Không thể gửi thông báo hệ thống.', "Could not send the system notification.")));
    } finally {
      setIsSendingBroadcast(false);
    }
  };

  const handleSaveSystemSettings = async () => {
    if (!settingsDraft || isSavingSettings) return;
    setIsSavingSettings(true);
    try {
      const saved = await adminService.updateSystemSettings(settingsDraft);
      setSysSettings(saved);
      setSettingsDraft(saved);
      window.dispatchEvent(new CustomEvent('smarttask:system-status-updated'));
      onShowToast?.(actionText('Đã lưu và áp dụng cài đặt hệ thống thành công!', "System settings saved and applied."));
    } catch (err) {
      onShowToast?.(formatApiErrorMessage(err, actionText('Không thể lưu cài đặt hệ thống.', "Could not save system settings.")));
    } finally {
      setIsSavingSettings(false);
    }
  };

  const activeMeta = menuItems.find((item) => item.id === renderedSection) || null;
  const isSettingsDirty = Boolean(
    sysSettings &&
    settingsDraft &&
    JSON.stringify({ ...sysSettings, updatedAt: null }) !== JSON.stringify({ ...settingsDraft, updatedAt: null })
  );
  isSettingsDirtyRef.current = isSettingsDirty;
  selectedUserDetailIdRef.current = selectedUserDetail?.summary.id ?? null;

  // Live ticking calculations
  const liveServerDate = new Date(nowTickMs + serverOffsetMs);
  const liveUptimeSeconds = overview
    ? overview.systemHealth.uptimeSeconds + Math.max(0, Math.floor((nowTickMs - overviewFetchedAtMs) / 1000))
    : 0;

  const initials = (currentUser.fullName || 'AD')
    .split(' ')
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const shellAnimClass = portalPhase === 'entering'
    ? 'is-entering'
    : portalPhase === 'exiting'
      ? 'is-exiting'
      : '';

  return (
    <div className={`admin-control-shell ${shellAnimClass}`.trim()} data-theme={theme} lang={isEnglish ? "en" : "vi"}>
      {/* ── Left Panel ── */}
      <aside className="admin-control-sidebar">
        <button
          type="button"
          className="admin-brand-header"
          onClick={() => switchSection(null)}
        >
          <span className="admin-brand-title">SMARTTASK</span>
          <span className="admin-brand-subtitle">ADMIN CONTROL</span>
        </button>

        <div className="admin-nav-divider" />

        <nav className="admin-nav-list" aria-label={tr("Chức năng quản trị hệ thống", "System administration")}>
          {menuItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`admin-nav-btn ${isActive ? 'active' : ''}`}
                onClick={() => switchSection(item.id)}
              >
                <Icon size={18} />
                <span className="admin-nav-label">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="admin-sidebar-footer">
          <div className="admin-identity-card">
            <div className="admin-identity-avatar">
              {currentUser.avatarUrl ? (
                <img src={currentUser.avatarUrl} alt={currentUser.fullName} />
              ) : (
                initials
              )}
            </div>
            <div className="admin-identity-meta">
              <span className="admin-identity-name">{currentUser.fullName}</span>
              <span className="admin-identity-role">Admin</span>
            </div>
            <button
              type="button"
              className="admin-theme-mini-btn"
              onClick={() => {
                onToggleTheme();
                onShowToast?.(theme === 'dark' ? tr('Đã chuyển sang giao diện sáng.', "Switched to light mode.") : tr('Đã chuyển sang giao diện tối.', "Switched to dark mode."));
              }}
              title={theme === 'dark' ? tr('Chuyển sang giao diện sáng', "Switch to light mode") : tr('Chuyển sang giao diện tối', "Switch to dark mode")}
            >
              {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            </button>
          </div>
        </div>
      </aside>

      {/* ── Main Content Workspace ── */}
      <main className="admin-control-main">
        <div
          key={renderedSection || 'welcome'}
          className={`admin-stage-view ${stagePhase === 'exiting' ? 'is-exiting' : 'is-entering'}`}
        >
          {!renderedSection ? (
            /* ── Default Landing State ── */
            <div className="admin-welcome-stage">
              <div className="admin-welcome-inner">
                <h1 className="admin-welcome-brand">SmartTask</h1>
                <div className="admin-welcome-subbrand">ADMIN CONTROL</div>
                <p className="admin-welcome-desc">{tr("Chọn chức năng bên panel trái để tiếp tục.", "Choose a section from the sidebar to continue.")}</p>

                <button
                  type="button"
                  className="admin-back-pill-btn"
                  onClick={onBackToApp}
                >
                  <ArrowLeft size={18} />
                  <span>{tr("Quay về ứng dụng", "Back to the app")}</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              <header className="admin-section-header">
                <h1 className="admin-section-title">{activeMeta?.title}</h1>

                <div className="admin-section-actions">
                  <div className="admin-live-clock-chip" title={tr("Thời gian thực máy chủ", "Live server time")}>
                    <span className="admin-live-dot" />
                    <span>{formatClockWithSeconds(locale, liveServerDate)}</span>
                  </div>
                  <button
                    type="button"
                    className={`admin-btn admin-live-toggle ${autoRefreshEnabled ? 'is-live' : ''}`}
                    onClick={() => {
                      const next = !autoRefreshEnabled;
                      setAutoRefreshEnabled(next);
                      onShowToast?.(
                        next
                          ? tr('Đã bật tự động cập nhật dữ liệu liên tục.', "Live data updates enabled.")
                          : tr('Đã tạm dừng tự động cập nhật dữ liệu.', "Live data updates paused.")
                      );
                    }}
                    title={tr("Bật/tắt tự động làm mới toàn bộ trang quản trị mỗi 2 giây", "Toggle automatic updates for the admin dashboard every 2 seconds")}
                  >
                    <span className={`admin-sync-dot ${autoRefreshEnabled ? 'is-live' : ''} ${isBackgroundSyncing ? 'is-syncing' : ''}`} />
                    <span>{autoRefreshEnabled ? tr('Cập nhật liên tục', "Live updates") : tr('Đã tạm dừng', "Paused")}</span>
                  </button>
                  <button
                    type="button"
                    className="admin-btn"
                    onClick={handleRefreshCurrent}
                    disabled={isLoading}
                  >
                    <RefreshCw size={15} className={isLoading ? 'animate-spin' : ''} />
                    <span>{tr("Làm mới", "Refresh")}</span>
                  </button>
                  <button
                    type="button"
                    className="admin-btn primary"
                    onClick={onBackToApp}
                  >
                    <ArrowLeft size={15} />
                    <span>{tr("Quay về ứng dụng", "Back to the app")}</span>
                  </button>
                </div>
              </header>

              <div className="admin-section-body">
                {/* ════════════════ 1. OVERVIEW & MONITORING ════════════════ */}
                {renderedSection === 'overview' && (
                  !overview ? (
                    <div className="admin-loading-box">
                      <Loader2 size={20} className="animate-spin" />
                      <span>{tr("Đang tải dữ liệu giám sát hệ thống...", "Loading system monitoring data...")}</span>
                    </div>
                  ) : (
                    <>
                      <div className="admin-kpi-grid five-cols">
                        <div className="admin-kpi-card has-side">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">{tr("Tài khoản người dùng", "User accounts")}</span>
                            <div className="admin-kpi-value">{overview.totalUsers}</div>
                          </div>
                          <div className="admin-kpi-side">
                            <span className="admin-pill success">{overview.activeUsers}{tr(" hoạt động", " active")}</span>
                            {overview.lockedUsers > 0 && (
                              <span className="admin-pill danger">{overview.lockedUsers}{tr(" bị khóa", " locked")}</span>
                            )}
                            <span className="admin-kpi-sub">+{overview.newUsersLast7Days}{tr(" tuần này", " this week")}</span>
                          </div>
                        </div>

                        <div className="admin-kpi-card">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">{tr("Phiên và trực tuyến", "Active sessions")}</span>
                            <div className="admin-kpi-value">{overview.activeSessions}</div>
                          </div>
                        </div>

                        <div className="admin-kpi-card">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">{tr("Tổng số công việc", "Total tasks")}</span>
                            <div className="admin-kpi-value">{overview.totalTasks}</div>
                          </div>
                        </div>

                        <div className="admin-kpi-card">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">{tr("Tổng số không gian làm việc", "Total workspaces")}</span>
                            <div className="admin-kpi-value">{overview.totalWorkspaces}</div>
                          </div>
                        </div>

                        <div className="admin-kpi-card has-side">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">{tr("AI và nhật ký 24 giờ", "AI and logs (last 24 hours)")}</span>
                            <div className="admin-kpi-value">{overview.totalAiRequests}</div>
                          </div>
                          <div className="admin-kpi-side">
                            <span className="admin-pill primary">{overview.aiSuccessRate}{tr("% thành công", "% successful")}</span>
                          </div>
                        </div>
                      </div>

                      <div className="admin-two-col">
                        <div className="admin-card admin-chart-card">
                          <div className="admin-card-head">
                            <h3 className="admin-card-title">{tr("Biểu đồ hoạt động 14 ngày gần nhất", "Activity in the last 14 days")}</h3>
                            <HoverSelect
                              className="admin-select"
                              value={trendMetric}
                              onChange={(e) => setTrendMetric(e.target.value as typeof trendMetric)}
                              aria-label={tr("Chọn chỉ số biểu đồ", "Choose a chart metric")}
                            >
                              <option value="activities">{tr("Sự kiện hệ thống", "System events")}</option>
                              <option value="newTasks">{tr("Công việc tạo mới", "New tasks")}</option>
                              <option value="aiRequests">{tr("Lượt gọi Gemini AI", "Gemini AI requests")}</option>
                              <option value="newUsers">{tr("Tài khoản mới", "New accounts")}</option>
                            </HoverSelect>
                          </div>

                          {(() => {
                            const values = overview.dailyTrends.map((d) => d[trendMetric]);
                            const rawMax = Math.max(0, ...values);
                            const step = Math.max(1, Math.ceil(rawMax / 4));
                            const scaleMax = step * 4;
                            const yTicks = [scaleMax, step * 3, step * 2, step, 0];
                            return (
                              <div className="admin-chart-shell">
                                <div className="admin-chart-yaxis" aria-hidden="true">
                                  {yTicks.map((tick) => (
                                    <span key={tick}>{tick}</span>
                                  ))}
                                </div>
                                <div className="admin-chart-plot">
                                  <div className="admin-chart-gridlines" aria-hidden="true">
                                    {yTicks.map((tick) => (
                                      <span key={tick} />
                                    ))}
                                  </div>
                                  <div className="admin-chart-bars">
                                    {overview.dailyTrends.map((d) => {
                                      const val = d[trendMetric];
                                      const barPct = val === 0 ? 0 : Math.max(5, Math.round((val / scaleMax) * 100));
                                      return (
                                        <div
                                          key={d.date}
                                          className={`admin-chart-col ${val === 0 ? 'is-zero' : 'has-value'}`}
                                          title={tr(`${d.date}: ${val} (Công việc mới: ${d.newTasks}, AI: ${d.aiRequests}, Tài khoản: ${d.newUsers})`, `${formatTrendDate(d.date)}: ${val} (New tasks: ${d.newTasks}, AI: ${d.aiRequests}, Accounts: ${d.newUsers})`)}
                                        >
                                          <div className="admin-chart-bar-wrap">
                                            <div
                                              className={`admin-chart-bar ${val === 0 ? 'is-zero' : ''}`}
                                              style={val > 0 ? { height: `${barPct}%` } : undefined}
                                            >
                                              <span className="admin-chart-val">{val}</span>
                                            </div>
                                          </div>
                                          <span className="admin-chart-lbl">{isEnglish ? formatTrendDate(d.date, true) : d.label}</span>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              </div>
                            );
                          })()}
                        </div>

                        <div className="admin-card">
                          <div className="admin-card-head">
                            <h3 className="admin-card-title">{tr("Sức khỏe máy chủ và cơ sở dữ liệu", "Server and database health")}</h3>
                            <span className={`admin-pill ${overview.systemHealth.maintenanceMode ? 'warning' : 'success'}`}>
                              {overview.systemHealth.maintenanceMode ? tr('Đang bảo trì', "Under maintenance") : tr('Vận hành ổn định', "Operational")}
                            </span>
                          </div>

                          <div style={{ marginBottom: 14 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: 6 }}>
                              <span>{tr("Bộ nhớ JVM heap", "JVM heap memory")}</span>
                              <strong>
                                {overview.systemHealth.jvmUsedMemoryMb} / {overview.systemHealth.jvmMaxMemoryMb} MB ({overview.systemHealth.jvmMemoryPercent}%)
                              </strong>
                            </div>
                            <div className="admin-progress-track">
                              <div
                                className="admin-progress-fill"
                                style={{
                                  width: `${Math.min(100, overview.systemHealth.jvmMemoryPercent)}%`,
                                  background: overview.systemHealth.jvmMemoryPercent > 85 ? '#EF4444' : 'var(--primary)',
                                }}
                              />
                            </div>
                          </div>

                          <div className="admin-health-grid">
                            <div className="admin-health-item">
                              <span className="admin-health-k">{tr("Thời gian chạy (uptime)", "Uptime")}</span>
                              <span className="admin-health-v">{formatUptime(tr, liveUptimeSeconds)}</span>
                            </div>
                            <div className="admin-health-item">
                              <span className="admin-health-k">{tr("Hệ điều hành và CPU", "Operating system and CPU")}</span>
                              <span className="admin-health-v">
                                {overview.systemHealth.osName} · {overview.systemHealth.availableProcessors} CPU
                                {overview.systemHealth.systemCpuLoadPercent >= 0 ? ` (${overview.systemHealth.systemCpuLoadPercent}%)` : ''}
                              </span>
                            </div>
                            <div className="admin-health-item">
                              <span className="admin-health-k">{tr("Java và máy chủ (", "Java and host (")}{overview.systemHealth.hostName})</span>
                              <span className="admin-health-v">
                                Java {overview.systemHealth.javaVersion} · Profile: {overview.systemHealth.activeProfile}
                              </span>
                            </div>
                            <div className="admin-health-item">
                              <span className="admin-health-k">{tr("RAM vật lý và ổ đĩa trống", "Physical RAM and free disk space")}</span>
                              <span className="admin-health-v">
                                {overview.systemHealth.systemTotalMemoryMb > 0
                                  ? tr(`RAM trống ${overview.systemHealth.systemFreeMemoryMb}/${overview.systemHealth.systemTotalMemoryMb} MB · `, `Free RAM ${overview.systemHealth.systemFreeMemoryMb}/${overview.systemHealth.systemTotalMemoryMb} MB · `)
                                  : ''}{tr("Đĩa trống ", "Free disk space ")}{overview.systemHealth.diskUsableFormatted}/{overview.systemHealth.diskTotalFormatted}
                              </span>
                            </div>
                            <div className="admin-health-item">
                              <span className="admin-health-k">PostgreSQL ({overview.systemHealth.databaseHost})</span>
                              <span className="admin-health-v">{overview.systemHealth.databaseVersion}</span>
                            </div>
                            <div className="admin-health-item">
                              <span className="admin-health-k">{tr("Kết nối DB, dung lượng và múi giờ", "Database connection, size, and time zone")}</span>
                              <span className="admin-health-v">
                                {isEnglish ? countLabel(overview.systemHealth.activeDbConnections, 'connection') : <>{overview.systemHealth.activeDbConnections} conn</>} · {overview.systemHealth.databaseSizeFormatted} · {overview.systemHealth.serverTimezone}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="admin-card">
                        <div className="admin-card-head">
                          <h3 className="admin-card-title">{tr("Hoạt động hệ thống gần đây", "Recent system activity")}</h3>
                          <button type="button" className="admin-btn sm" onClick={() => switchSection('logs')}>{tr("Xem toàn bộ nhật ký →", "View all logs →")}</button>
                        </div>
                        <div className="admin-table-wrap">
                          <table className="admin-table">
                            <thead>
                              <tr>
                                <th className="col-center">{tr("Thời gian", "Time")}</th>
                                <th>{tr("Tài khoản", "Account")}</th>
                                <th className="col-center">{tr("Phân hệ", "Module")}</th>
                                <th>{tr("Mô tả", "Description")}</th>
                                <th className="col-center">{tr("IP / Thiết bị", "IP / Device")}</th>
                                <th className="col-center">{tr("Trạng thái", "Status")}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {overview.recentActivities.length === 0 ? (
                                <tr>
                                  <td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-3)' }}>{tr("Chưa có nhật ký hoạt động nào được ghi nhận.", "No activity has been recorded yet.")}</td>
                                </tr>
                              ) : (
                                overview.recentActivities.map((item) => (
                                  <tr key={item.id}>
                                    <td className="col-center" style={{ whiteSpace: 'nowrap', fontSize: '0.78rem' }}>
                                      {formatDateTime(locale, item.createdAt)}
                                    </td>
                                    <td>
                                      <div style={{ fontWeight: 600 }}>{item.userEmail || tr('Hệ thống', "System")}</div>
                                      <div style={{ fontSize: '0.72rem', color: 'var(--text-3)' }}>{item.actorRole}</div>
                                    </td>
                                    <td className="col-center"><span className="admin-pill neutral">{item.module}</span></td>
                                    <td>{item.description}</td>
                                    <td className="col-center" style={{ fontSize: '0.76rem', color: 'var(--text-3)' }}>
                                      <div>{item.ipAddress || '—'}</div>
                                      <div>{item.deviceInfo || '—'}</div>
                                    </td>
                                    <td className="col-center">
                                      <span className={`admin-pill ${item.status === 'FAILED' ? 'danger' : 'success'}`}>
                                        {isEnglish ? (EN_STATUSES[item.status] ?? item.status) : item.status}
                                      </span>
                                    </td>
                                  </tr>
                                ))
                              )}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </>
                  )
                )}

                {/* ════════════════ 2. ACCOUNT LIST MANAGEMENT ════════════════ */}
                {renderedSection === 'accounts' && (
                  <>
                    {usersData && (
                      <div className="admin-kpi-grid">
                        <div className="admin-kpi-card">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">{tr("Tổng số tài khoản", "Total accounts")}</span>
                            <div className="admin-kpi-value">{usersData.totalAll}</div>
                          </div>
                        </div>
                        <div className="admin-kpi-card">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">{tr("Đang hoạt động", "Active")}</span>
                            <div className="admin-kpi-value" style={{ color: 'var(--success)' }}>{usersData.activeCount}</div>
                          </div>
                        </div>
                        <div className="admin-kpi-card">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">{tr("Đang bị khóa", "Locked")}</span>
                            <div className="admin-kpi-value" style={{ color: usersData.lockedCount > 0 ? 'var(--danger)' : 'var(--text)' }}>
                              {usersData.lockedCount}
                            </div>
                          </div>
                        </div>
                        <div className="admin-kpi-card">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">{tr("Quản trị viên (Admin)", "Administrators (Admin)")}</span>
                            <div className="admin-kpi-value" style={{ color: 'var(--primary)' }}>{usersData.adminCount}</div>
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="admin-card">
                      <div className="admin-card-head">
                        <div className="admin-toolbar" style={{ flex: 1 }}>
                          <div className="admin-search-box">
                            <Search size={15} />
                            <input
                              type="text"
                              className="admin-input"
                              placeholder={tr("Tìm theo họ tên, email hoặc số điện thoại...", "Search by name, email, or phone number...")}
                              aria-label={tr('Tìm kiếm tài khoản', 'Search accounts')}
                              value={userSearch}
                              onChange={(e) => {
                                lastFilterInputMsRef.current = Date.now();
                                setUserSearch(e.target.value);
                                setUserPage(0);
                              }}
                            />
                          </div>
                          <HoverSelect
                            className="admin-select"
                            value={userStatusFilter}
                            onChange={(e) => {
                              setUserStatusFilter(e.target.value);
                              setUserPage(0);
                            }}
                            aria-label={tr("Lọc trạng thái tài khoản", "Filter by account status")}
                          >
                            <option value="ALL">{tr("Tất cả trạng thái", "All statuses")}</option>
                            <option value="ACTIVE">{tr("Đang hoạt động", "Active")}</option>
                            <option value="LOCKED">{tr("Đã khóa", "Locked")}</option>
                          </HoverSelect>
                          <HoverSelect
                            className="admin-select"
                            value={userRoleFilter}
                            onChange={(e) => {
                              setUserRoleFilter(e.target.value);
                              setUserPage(0);
                            }}
                            aria-label={tr("Lọc vai trò tài khoản", "Filter by account role")}
                          >
                            <option value="ALL">{tr("Tất cả vai trò", "All roles")}</option>
                            <option value="ADMIN">{tr("Quản trị viên", "Administrator")}</option>
                            <option value="USER">{tr("Người dùng", "User")}</option>
                          </HoverSelect>
                          <HoverSelect
                            className="admin-select"
                            value={userProviderFilter}
                            onChange={(e) => {
                              setUserProviderFilter(e.target.value);
                              setUserPage(0);
                            }}
                            aria-label={tr("Lọc nguồn đăng nhập", "Filter by sign-in provider")}
                          >
                            <option value="ALL">{tr("Mọi nguồn đăng nhập", "All sign-in providers")}</option>
                            <option value="LOCAL">{tr("Tài khoản nội bộ", "Local account")}</option>
                            <option value="GOOGLE">{tr("Tài khoản Google", "Google account")}</option>
                          </HoverSelect>
                        </div>

                        <button
                          type="button"
                          className="admin-btn primary"
                          onClick={() => setIsCreateUserOpen(true)}
                        >
                          <UserPlus size={15} />
                          <span>{tr("Tạo tài khoản", "Create account")}</span>
                        </button>
                      </div>

                      {!usersData ? (
                        <div className="admin-loading-box">
                          <Loader2 size={20} className="animate-spin" />
                          <span>{tr("Đang tải danh sách tài khoản...", "Loading accounts...")}</span>
                        </div>
                      ) : (
                        <>
                          <div className="admin-table-wrap">
                            <table className="admin-table">
                              <thead>
                                <tr>
                                  <th>{tr("Tài khoản", "Account")}</th>
                                  <th className="col-center">{tr("Nguồn", "Provider")}</th>
                                  <th className="col-center">{tr("Vai trò", "Role")}</th>
                                  <th className="col-center">{tr("Sử dụng dữ liệu", "Data usage")}</th>
                                  <th className="col-center">{tr("Trạng thái", "Status")}</th>
                                  <th className="col-center">{tr("Hoạt động cuối", "Last active")}</th>
                                  <th className="col-center">{tr("Hành động", "Actions")}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {usersData.items.length === 0 ? (
                                  <tr>
                                    <td colSpan={7} style={{ textAlign: 'center', color: 'var(--text-3)' }}>{tr("Không tìm thấy tài khoản phù hợp.", "No matching accounts found.")}</td>
                                  </tr>
                                ) : (
                                  usersData.items.map((u) => {
                                    const isSelf = u.email.toLowerCase() === currentUser.email.toLowerCase();
                                    const abbr = (u.fullName || u.email).slice(0, 2).toUpperCase();
                                    return (
                                      <tr key={u.id}>
                                        <td>
                                          <div className="admin-user-cell">
                                            <div className="admin-user-avatar">
                                              {u.avatarUrl ? <img src={u.avatarUrl} alt={u.fullName} /> : abbr}
                                            </div>
                                            <div>
                                              <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                                                <span>{u.fullName}</span>
                                                {isSelf && <span className="admin-pill info">{tr("Bạn", "You")}</span>}
                                              </div>
                                              <div style={{ fontSize: '0.76rem', color: 'var(--text-3)' }}>
                                                {u.email} {u.emailVerified ? tr('· Đã xác minh', "· Verified") : ''}
                                              </div>
                                            </div>
                                          </div>
                                        </td>
                                        <td className="col-center">
                                          <span className="admin-pill neutral">{u.authProvider || 'LOCAL'}</span>
                                        </td>
                                        <td className="col-center">
                                          <span className={`admin-pill ${u.admin ? 'primary' : 'neutral'}`}>
                                            {u.admin ? tr('Quản trị viên', "Administrator") : tr('Người dùng', "User")}
                                          </span>
                                        </td>
                                        <td className="col-center" style={{ fontSize: '0.78rem', color: 'var(--text-2)' }}>
                                          <div>{isEnglish ? `${countLabel(u.taskCount, "task")} · ${countLabel(u.workspaceCount, "workspace")}` : <>{u.taskCount}{" việc · "}{u.workspaceCount}{" không gian"}</>}</div>
                                          <div style={{ color: 'var(--text-3)' }}>{isEnglish ? `${countLabel(u.activeSessionCount, "session")} · ${countLabel(u.aiRequestCount, "AI request")}` : <>{u.activeSessionCount}{" phiên · "}{u.aiRequestCount}{" lượt AI"}</>}</div>
                                        </td>
                                        <td className="col-center">
                                          <span className={`admin-pill ${u.active ? 'success' : 'danger'}`}>
                                            {u.active ? tr('Hoạt động', "Active") : tr('Đã khóa', "Locked")}
                                          </span>
                                        </td>
                                        <td className="col-center" style={{ fontSize: '0.76rem', color: 'var(--text-3)', whiteSpace: 'nowrap' }}>
                                          {formatDateTime(locale, u.lastActiveAt || u.updatedAt || u.createdAt)}
                                        </td>
                                        <td className="col-center">
                                          <div className="admin-row-actions">
                                            <button
                                              type="button"
                                              className="admin-icon-btn"
                                              title={tr("Xem chi tiết tài khoản", "View account details")}
                                              onClick={() => void handleOpenUserDetail(u.id)}
                                            >
                                              <Eye size={14} />
                                            </button>
                                            <button
                                              type="button"
                                              className="admin-icon-btn"
                                              disabled={isSelf}
                                              title={isSelf ? tr('Không thể tự khóa tài khoản của bạn', "You cannot lock your own account") : (u.active ? tr('Khóa tài khoản', "Lock account") : tr('Mở khóa tài khoản', "Unlock account"))}
                                              onClick={() => handleToggleLockUser(u)}
                                            >
                                              {u.active ? <Lock size={14} /> : <Unlock size={14} />}
                                            </button>
                                            <button
                                              type="button"
                                              className="admin-icon-btn"
                                              disabled={isSelf && u.admin}
                                              title={isSelf ? tr('Không thể tự hạ quyền của bạn', "You cannot remove your own admin access") : (u.admin ? tr('Thu hồi quyền quản trị viên', "Revoke administrator access") : tr('Cấp quyền quản trị viên', "Grant administrator access"))}
                                              onClick={() => handleToggleAdminRole(u)}
                                            >
                                              <Shield size={14} />
                                            </button>
                                            <button
                                              type="button"
                                              className="admin-icon-btn"
                                              title={tr("Thu hồi phiên đăng nhập", "Revoke sign-in sessions")}
                                              onClick={() => handleRevokeSessions(u)}
                                            >
                                              <LogOut size={14} />
                                            </button>
                                            <button
                                              type="button"
                                              className="admin-icon-btn danger"
                                              disabled={isSelf}
                                              title={isSelf ? tr('Không thể tự xóa tài khoản của bạn', "You cannot delete your own account") : tr('Xóa tài khoản', "Delete account")}
                                              onClick={() => handleDeleteUser(u)}
                                            >
                                              <Trash2 size={14} />
                                            </button>
                                          </div>
                                        </td>
                                      </tr>
                                    );
                                  })
                                )}
                              </tbody>
                            </table>
                          </div>

                          <div className="admin-pagination">
                            <span>{isEnglish ? `Showing ${usersData.items.length.toLocaleString(locale)} / ${countLabel(usersData.totalElements, "account")} (Page ${usersData.page + 1}/${usersData.totalPages})` : <>{"Hiển thị "}{usersData.items.length} / {usersData.totalElements}{" tài khoản (Trang "}{usersData.page + 1}/{usersData.totalPages})</>}
                            </span>
                            <div style={{ display: 'flex', gap: 8 }}>
                              <button
                                type="button"
                                className="admin-btn sm"
                                disabled={userPage <= 0}
                                onClick={() => setUserPage((p) => Math.max(0, p - 1))}
                              >{tr("Trang trước", "Previous page")}</button>
                              <button
                                type="button"
                                className="admin-btn sm"
                                disabled={userPage + 1 >= usersData.totalPages}
                                onClick={() => setUserPage((p) => p + 1)}
                              >
                                {tr("Trang sau", "Next page")}
                              </button>
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  </>
                )}

                {/* ════════════════ 3. ACTIVITY LOGS MANAGEMENT ════════════════ */}
                {renderedSection === 'logs' && (
                  <>
                    {logsData && (
                      <div className="admin-kpi-grid">
                        <div className="admin-kpi-card">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">{tr("Tổng bản ghi nhật ký", "Total log entries")}</span>
                            <div className="admin-kpi-value">{logsData.totalElements}</div>
                          </div>
                        </div>
                        <div className="admin-kpi-card">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">{tr("Hoạt động trong 24 giờ", "Activity in the last 24 hours")}</span>
                            <div className="admin-kpi-value" style={{ color: 'var(--primary)' }}>{logsData.last24hCount}</div>
                          </div>
                        </div>
                        <div className="admin-kpi-card">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">{tr("Lỗi hoặc thất bại 24 giờ", "Errors or failures in the last 24 hours")}</span>
                            <div className="admin-kpi-value" style={{ color: logsData.failedLast24hCount > 0 ? 'var(--danger)' : 'var(--success)' }}>
                              {logsData.failedLast24hCount}
                            </div>
                          </div>
                        </div>
                        <div className="admin-kpi-card is-stacked">
                          <span className="admin-kpi-label">{tr("Công cụ dọn dẹp và xuất dữ liệu", "Cleanup and export tools")}</span>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
                            <button
                              type="button"
                              className="admin-btn sm"
                              onClick={handleExportLogsJson}
                              disabled={!logsData.items.length}
                            >
                              <Download size={13} />
                              <span>{tr("Xuất JSON", "Export JSON")}</span>
                            </button>
                            <button
                              type="button"
                              className="admin-btn sm danger"
                              onClick={() =>
                                setConfirmState({
                                  title: ['Dọn dẹp nhật ký cũ', "Clean up old activity logs"],
                                  message: ['Xóa toàn bộ các bản ghi nhật ký hoạt động cũ hơn 30 ngày khỏi cơ sở dữ liệu?', "Delete all activity logs older than 30 days from the database?"],
                                  confirmLabel: ['Dọn dẹp >30 ngày', "Delete logs older than 30 days"],
                                  danger: true,
                                  onConfirm: async () => {
                                    const res = await adminService.purgeActivityLogs(30);
                                    onShowToast?.(actionText(res.message, `Deleted ${countLabel(res.deletedCount, "activity log entry", "activity log entries")}.`));
                                    await loadLogs();
                                  },
                                })
                              }
                            >
                              <Eraser size={13} />
                              <span>{tr("Xóa > 30 ngày", "Delete logs older than 30 days")}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="admin-card">
                      <div className="admin-card-head">
                        <div className="admin-toolbar" style={{ flex: 1 }}>
                          <div className="admin-search-box">
                            <Search size={15} />
                            <input
                              type="text"
                              className="admin-input"
                              placeholder={tr("Tìm theo email, hành động, đường dẫn API hoặc mô tả...", "Search by email, action, API path, or description...")}
                              aria-label={tr('Tìm kiếm nhật ký hoạt động', 'Search activity logs')}
                              value={logSearch}
                              onChange={(e) => {
                                lastFilterInputMsRef.current = Date.now();
                                setLogSearch(e.target.value);
                                setLogPage(0);
                              }}
                            />
                          </div>
                          <HoverSelect
                            className="admin-select"
                            value={logModule}
                            onChange={(e) => {
                              setLogModule(e.target.value);
                              setLogPage(0);
                            }}
                            aria-label={tr("Lọc phân hệ nhật ký", "Filter by log module")}
                          >
                            <option value="">{tr("Tất cả phân hệ", "All modules")}</option>
                            <option value="AUTH">{tr("AUTH (Đăng nhập/Bảo mật)", "AUTH (Sign-in / Security)")}</option>
                            <option value="ADMIN">{tr("ADMIN (Quản trị)", "ADMIN (Administration)")}</option>
                            <option value="TASKS">{tr("TASKS (Công việc/Lịch)", "TASKS (Tasks / Calendar)")}</option>
                            <option value="NOTES">{tr("NOTES (Ghi chú)", "NOTES (Notes)")}</option>
                            <option value="TEAM">{tr("TEAM (Không gian nhóm)", "TEAM (Team workspaces)")}</option>
                            <option value="WORKSPACES">{tr('WORKSPACES', 'Workspaces')}</option>
                            <option value="AI">{tr("AI (Trợ lý AI)", "AI (AI assistant)")}</option>
                            <option value="MEDIA">{tr('MEDIA', 'Media')}</option>
                            <option value="SETTINGS">{tr('SETTINGS', 'Settings')}</option>
                            <option value="SYSTEM">{tr('SYSTEM', 'System')}</option>
                          </HoverSelect>
                          <HoverSelect
                            className="admin-select"
                            value={logStatus}
                            onChange={(e) => {
                              setLogStatus(e.target.value);
                              setLogPage(0);
                            }}
                            aria-label={tr("Lọc trạng thái nhật ký", "Filter by log status")}
                          >
                            <option value="">{tr("Tất cả trạng thái", "All statuses")}</option>
                            <option value="SUCCESS">{tr("Thành công (SUCCESS)", "Success (SUCCESS)")}</option>
                            <option value="FAILED">{tr("Thất bại (FAILED)", "Failed (FAILED)")}</option>
                          </HoverSelect>
                          <input
                            type="date"
                            className="admin-input"
                            value={logFromDate}
                            onChange={(e) => {
                              setLogFromDate(e.target.value);
                              setLogPage(0);
                            }}
                            title={tr("Từ ngày", "From date")}
                            aria-label={tr("Từ ngày", "From date")}
                          />
                          <input
                            type="date"
                            className="admin-input"
                            value={logToDate}
                            onChange={(e) => {
                              setLogToDate(e.target.value);
                              setLogPage(0);
                            }}
                            title={tr("Đến ngày", "To date")}
                            aria-label={tr("Đến ngày", "To date")}
                          />
                        </div>
                      </div>

                      {!logsData ? (
                        <div className="admin-loading-box">
                          <Loader2 size={20} className="animate-spin" />
                          <span>{tr("Đang tải nhật ký hoạt động...", "Loading activity logs...")}</span>
                        </div>
                      ) : (
                        <>
                          <div className="admin-table-wrap">
                            <table className="admin-table">
                              <thead>
                                <tr>
                                  <th className="col-center">{tr("Thời gian", "Time")}</th>
                                  <th>{tr("Người thực hiện", "Actor")}</th>
                                  <th>{tr("Phân hệ và hành động", "Module and action")}</th>
                                  <th>{tr("Mô tả", "Description")}</th>
                                  <th className="col-center">{tr("IP / Thiết bị", "IP / Device")}</th>
                                  <th className="col-center">{tr("Trạng thái", "Status")}</th>
                                  <th className="col-center">{tr("Thao tác", "Actions")}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {logsData.items.length === 0 ? (
                                  <tr>
                                    <td colSpan={7} style={{ textAlign: 'center', color: 'var(--text-3)' }}>{tr("Không có bản ghi nhật ký phù hợp bộ lọc.", "No activity logs match these filters.")}</td>
                                  </tr>
                                ) : (
                                  logsData.items.map((logItem) => (
                                    <tr key={logItem.id}>
                                      <td className="col-center" style={{ whiteSpace: 'nowrap', fontSize: '0.76rem' }}>
                                        {formatDateTime(locale, logItem.createdAt)}
                                      </td>
                                      <td>
                                        <div style={{ fontWeight: 600 }}>{logItem.userEmail || tr('Ẩn danh', "Anonymous")}</div>
                                        <span className={`admin-pill ${logItem.actorRole === 'ADMIN' ? 'primary' : 'neutral'}`}>
                                          {logItem.actorRole || 'USER'}
                                        </span>
                                      </td>
                                      <td>
                                        <div style={{ fontWeight: 700, fontSize: '0.78rem' }}>{logItem.actionType}</div>
                                        <div style={{ fontSize: '0.72rem', color: 'var(--text-3)' }}>
                                          {logItem.module} · {logItem.httpMethod} {logItem.endpoint}
                                        </div>
                                      </td>
                                      <td style={{ maxWidth: 320 }}>{localizeAdminLogDescription(logItem.description, isEnglish)}</td>
                                      <td className="col-center" style={{ fontSize: '0.75rem', color: 'var(--text-3)' }}>
                                        <div>{logItem.ipAddress || '—'}</div>
                                        <div>{logItem.deviceInfo || '—'}</div>
                                      </td>
                                      <td className="col-center">
                                        <span className={`admin-pill ${logItem.status === 'FAILED' ? 'danger' : 'success'}`}>
                                          {isEnglish ? (EN_STATUSES[logItem.status] ?? logItem.status) : logItem.status}
                                        </span>
                                      </td>
                                      <td className="col-center">
                                        <div className="admin-row-actions">
                                          <button
                                            type="button"
                                            className="admin-icon-btn"
                                            title={tr("Xem chi tiết nhật ký", "View activity log details")}
                                            onClick={() => setInspectLogItem(logItem)}
                                          >
                                            <Eye size={14} />
                                          </button>
                                          <button
                                            type="button"
                                            className="admin-icon-btn danger"
                                            title={tr("Xóa bản ghi", "Delete entry")}
                                            onClick={() =>
                                              setConfirmState({
                                                title: ['Xóa bản ghi nhật ký', "Delete activity log entry"],
                                                message: [`Xóa bản ghi #${logItem.id} (${logItem.actionType})?`, `Delete entry #${logItem.id} (${logItem.actionType})?`],
                                                confirmLabel: ['Xóa', "Delete"],
                                                danger: true,
                                                onConfirm: async () => {
                                                  await adminService.deleteActivityLog(logItem.id);
                                                  onShowToast?.(actionText('Đã xóa bản ghi nhật ký.', "Activity log entry deleted."));
                                                  await loadLogs();
                                                },
                                              })
                                            }
                                          >
                                            <Trash2 size={14} />
                                          </button>
                                        </div>
                                      </td>
                                    </tr>
                                  ))
                                )}
                              </tbody>
                            </table>
                          </div>

                          <div className="admin-pagination">
                            <span>{isEnglish ? `Showing ${logsData.items.length.toLocaleString(locale)} / ${countLabel(logsData.totalElements, "entry", "entries")} (Page ${logsData.page + 1}/${logsData.totalPages})` : <>{"Hiển thị "}{logsData.items.length} / {logsData.totalElements}{" bản ghi (Trang "}{logsData.page + 1}/{logsData.totalPages})</>}
                            </span>
                            <div style={{ display: 'flex', gap: 8 }}>
                              <button
                                type="button"
                                className="admin-btn sm"
                                disabled={logPage <= 0}
                                onClick={() => setLogPage((p) => Math.max(0, p - 1))}
                              >{tr("Trang trước", "Previous page")}</button>
                              <button
                                type="button"
                                className="admin-btn sm"
                                disabled={logPage + 1 >= logsData.totalPages}
                                onClick={() => setLogPage((p) => p + 1)}
                              >
                                {tr("Trang sau", "Next page")}
                              </button>
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  </>
                )}

                {/* ════════════════ 4. AI USAGE & MONITORING (NO ROTATION TABLE) ════════════════ */}
                {renderedSection === 'ai' && (
                  !aiStats ? (
                    <div className="admin-loading-box">
                      <Loader2 size={20} className="animate-spin" />
                      <span>{tr("Đang tải dữ liệu giám sát AI...", "Loading AI monitoring data...")}</span>
                    </div>
                  ) : (
                    <>
                      <div className="admin-kpi-grid">
                        <div className="admin-kpi-card has-side">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">{tr("Tổng lượt gọi AI", "Total AI requests")}</span>
                            <div className="admin-kpi-value">{aiStats.totalRequests}</div>
                          </div>
                          <div className="admin-kpi-side">
                            <span className="admin-kpi-sub">{tr("24 giờ: ", "24 hours: ")}{aiStats.requestsLast24h}</span>
                            <span className="admin-kpi-sub">{tr("7 ngày: ", "7 days: ")}{aiStats.requestsLast7Days}</span>
                          </div>
                        </div>
                        <div className="admin-kpi-card has-side">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">{tr("Tỉ lệ thành công", "Success rate")}</span>
                            <div className="admin-kpi-value" style={{ color: 'var(--success)' }}>{aiStats.successRate}%</div>
                          </div>
                          <div className="admin-kpi-side">
                            <span className="admin-pill success">{aiStats.successCount}{tr(" thành công", " successful")}</span>
                            {aiStats.failedCount > 0 && <span className="admin-pill danger">{aiStats.failedCount}{tr(" lỗi", " failed")}</span>}
                          </div>
                        </div>
                        <div className="admin-kpi-card has-side">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">{tr("Tổng token tiêu thụ", "Total tokens used")}</span>
                            <div className="admin-kpi-value">{aiStats.totalTokens.toLocaleString(locale)}</div>
                          </div>
                          <div className="admin-kpi-side">
                            <span className="admin-kpi-sub">{tr("TB ", "Avg ")}{aiStats.avgTokensPerRequest}</span>
                            <span className="admin-kpi-sub">{tr("token / lượt", "tokens / request")}</span>
                          </div>
                        </div>
                        <div className="admin-kpi-card has-side">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">{tr("Độ trễ trung bình", "Average latency")}</span>
                            <div className="admin-kpi-value">{aiStats.avgExecutionMs} ms</div>
                          </div>
                          <div className="admin-kpi-side">
                            <span className={`admin-pill ${aiStats.aiEnabled ? 'success' : 'danger'}`}>
                              {aiStats.aiEnabled ? tr('AI đang bật', "AI enabled") : tr('AI đang tắt', "AI disabled")}
                            </span>
                            <span className="admin-kpi-sub">
                              {aiStats.aiDailyLimitPerUser > 0 ? tr(`${aiStats.aiDailyLimitPerUser} lượt/ngày`, `${countLabel(aiStats.aiDailyLimitPerUser, "request")}/day`) : tr('Không giới hạn', "Unlimited")}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="admin-equal-two-col">
                        <div className="admin-card">
                          <div className="admin-card-head">
                            <h3 className="admin-card-title">{tr("Phân bổ theo tính năng AI", "Usage by AI feature")}</h3>
                          </div>
                          {aiStats.byActionType.length === 0 ? (
                            <div style={{ color: 'var(--text-3)', fontSize: '0.84rem' }}>{tr("Chưa có dữ liệu AI.", "No AI data yet.")}</div>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                              {aiStats.byActionType.map((b) => {
                                const pct = Math.max(4, Math.round((b.count / Math.max(1, aiStats.totalRequests)) * 100));
                                return (
                                  <div key={b.actionType}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: 4 }}>
                                      <strong>{isEnglish ? (EN_AI_ACTIONS[b.actionType] ?? b.actionType) : b.actionType}</strong>
                                      <span style={{ color: 'var(--text-3)' }}>
                                        {isEnglish ? `${countLabel(b.count, "request")} · ${countLabel(b.totalTokens, "token")} · ${b.avgExecutionMs.toLocaleString(locale)} ms` : <>{b.count}{" lượt · "}{b.totalTokens.toLocaleString(locale)} tokens · {b.avgExecutionMs} ms</>}
                                      </span>
                                    </div>
                                    <div className="admin-progress-track">
                                      <div className="admin-progress-fill" style={{ width: `${pct}%` }} />
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        <div className="admin-card">
                          <div className="admin-card-head">
                            <h3 className="admin-card-title">{tr("Top tài khoản sử dụng AI", "Top accounts by AI usage")}</h3>
                          </div>
                          <div className="admin-table-wrap">
                            <table className="admin-table">
                              <thead>
                                <tr>
                                  <th>{tr("Tài khoản", "Account")}</th>
                                  <th className="col-center">{tr("Lượt gọi", "Requests")}</th>
                                  <th className="col-center">{tr("Token tiêu thụ", "Tokens used")}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {aiStats.topUsers.length === 0 ? (
                                  <tr><td colSpan={3} style={{ textAlign: 'center', color: 'var(--text-3)' }}>{tr("Chưa có dữ liệu.", "No data yet.")}</td></tr>
                                ) : (
                                  aiStats.topUsers.map((tu) => (
                                    <tr key={tu.userId}>
                                      <td>
                                        <div style={{ fontWeight: 600 }}>{tu.fullName}</div>
                                        <div style={{ fontSize: '0.74rem', color: 'var(--text-3)' }}>{tu.email}</div>
                                      </td>
                                      <td className="col-center"><strong>{tu.requestCount}</strong></td>
                                      <td className="col-center">{tu.totalTokens.toLocaleString(locale)}</td>
                                    </tr>
                                  ))
                                )}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      </div>

                      <div className="admin-card">
                        <div className="admin-card-head">
                          <h3 className="admin-card-title">{tr("Nhật ký truy vấn và phản hồi AI", "AI request and response logs")}</h3>
                          {aiLogs && (
                            <span className="admin-card-meta">{isEnglish ? countLabel(aiLogs.totalElements, "entry", "entries") : <>{aiLogs.totalElements}{" bản ghi"}</>}</span>
                          )}
                        </div>

                        <div className="admin-toolbar admin-toolbar-row">
                          <div className="admin-search-box">
                            <Search size={14} />
                            <input
                              type="text"
                              className="admin-input"
                              placeholder={tr("Tìm trong câu lệnh đầu vào...", "Search input prompts...")}
                              aria-label={tr('Tìm kiếm nhật ký AI', 'Search AI logs')}
                              value={aiLogSearch}
                              onChange={(e) => {
                                lastFilterInputMsRef.current = Date.now();
                                setAiLogSearch(e.target.value);
                                setAiLogPage(0);
                              }}
                            />
                          </div>
                          <HoverSelect
                            className="admin-select"
                            value={aiActionFilter}
                            onChange={(e) => {
                              setAiActionFilter(e.target.value);
                              setAiLogPage(0);
                            }}
                            aria-label={tr("Lọc loại tác vụ AI", "Filter by AI action")}
                          >
                            <option value="">{tr("Tất cả tác vụ", "All actions")}</option>
                            <option value="NATURAL_PARSING">{tr('NATURAL_PARSING', EN_AI_ACTIONS.NATURAL_PARSING)}</option>
                            <option value="AUTO_SCHEDULE">{tr('AUTO_SCHEDULE', EN_AI_ACTIONS.AUTO_SCHEDULE)}</option>
                            <option value="TASK_BREAKDOWN">{tr('TASK_BREAKDOWN', EN_AI_ACTIONS.TASK_BREAKDOWN)}</option>
                            <option value="SCHEDULE_IMPORT">{tr('SCHEDULE_IMPORT', EN_AI_ACTIONS.SCHEDULE_IMPORT)}</option>
                            <option value="NOTE_SUMMARY">{tr('NOTE_SUMMARY', EN_AI_ACTIONS.NOTE_SUMMARY)}</option>
                            <option value="TEAM_ASSIST">{tr('TEAM_ASSIST', EN_AI_ACTIONS.TEAM_ASSIST)}</option>
                          </HoverSelect>
                          <HoverSelect
                            className="admin-select"
                            value={aiStatusFilter}
                            onChange={(e) => {
                              setAiStatusFilter(e.target.value);
                              setAiLogPage(0);
                            }}
                            aria-label={tr("Lọc trạng thái AI", "Filter by AI status")}
                          >
                            <option value="">{tr("Tất cả trạng thái", "All statuses")}</option>
                            <option value="SUCCESS">{tr("Thành công (SUCCESS)", "Success (SUCCESS)")}</option>
                            <option value="FAILED">{tr("Thất bại (FAILED)", "Failed (FAILED)")}</option>
                          </HoverSelect>
                        </div>

                        {aiLogs && (
                          <>
                            <div className="admin-table-wrap">
                              <table className="admin-table">
                                <thead>
                                  <tr>
                                    <th className="col-center">{tr("Thời gian", "Time")}</th>
                                    <th>{tr("Người dùng", "User")}</th>
                                    <th className="col-center">{tr("Loại tác vụ", "Action type")}</th>
                                    <th>{tr("Câu lệnh đầu vào", "Input prompt")}</th>
                                    <th className="col-center">{tr("Token và độ trễ", "Tokens and latency")}</th>
                                    <th className="col-center">{tr("Trạng thái", "Status")}</th>
                                    <th className="col-center">{tr("Chi tiết", "Details")}</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {aiLogs.items.length === 0 ? (
                                    <tr><td colSpan={7} style={{ textAlign: 'center', color: 'var(--text-3)' }}>{tr("Không có nhật ký AI phù hợp.", "No matching AI logs found.")}</td></tr>
                                  ) : (
                                    aiLogs.items.map((item) => (
                                      <tr key={item.id}>
                                        <td className="col-center" style={{ whiteSpace: 'nowrap', fontSize: '0.75rem' }}>
                                          {formatDateTime(locale, item.createdAt)}
                                        </td>
                                        <td>
                                          <div style={{ fontWeight: 600 }}>{item.userFullName}</div>
                                          <div style={{ fontSize: '0.74rem', color: 'var(--text-3)' }}>{item.userEmail}</div>
                                        </td>
                                        <td className="col-center"><span className="admin-pill primary">{isEnglish ? (EN_AI_ACTIONS[item.actionType] ?? item.actionType) : item.actionType}</span></td>
                                        <td style={{ maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                          {item.promptInput}
                                        </td>
                                        <td className="col-center" style={{ fontSize: '0.78rem', whiteSpace: 'nowrap' }}>
                                          {item.tokenCount} tok · {item.executionTimeMs} ms
                                        </td>
                                        <td className="col-center">
                                          <span className={`admin-pill ${item.status === 'FAILED' ? 'danger' : 'success'}`}>
                                            {isEnglish ? (EN_STATUSES[item.status] ?? item.status) : item.status}
                                          </span>
                                        </td>
                                        <td className="col-center">
                                          <div className="admin-row-actions">
                                            <button
                                              type="button"
                                              className="admin-icon-btn"
                                              title={tr("Xem câu lệnh và phản hồi JSON", "View prompt and JSON response")}
                                              onClick={() => setInspectAiLog(item)}
                                            >
                                              <Eye size={14} />
                                            </button>
                                          </div>
                                        </td>
                                      </tr>
                                    ))
                                  )}
                                </tbody>
                              </table>
                            </div>
                            <div className="admin-pagination">
                              <span>{isEnglish ? `Page ${aiLogs.page + 1} / ${aiLogs.totalPages} (${countLabel(aiLogs.totalElements, "entry", "entries")})` : <>Trang {aiLogs.page + 1} / {aiLogs.totalPages} ({aiLogs.totalElements}{" bản ghi)"}</>}</span>
                              <div style={{ display: 'flex', gap: 8 }}>
                                <button
                                  type="button"
                                  className="admin-btn sm"
                                  disabled={aiLogPage <= 0}
                                  onClick={() => setAiLogPage((p) => Math.max(0, p - 1))}
                                >{tr("Trang trước", "Previous page")}</button>
                                <button
                                  type="button"
                                  className="admin-btn sm"
                                  disabled={aiLogPage + 1 >= aiLogs.totalPages}
                                  onClick={() => setAiLogPage((p) => p + 1)}
                                >
                                  {tr("Trang sau", "Next page")}
                                </button>
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    </>
                  )
                )}

                {/* ════════════════ 5. SYSTEM DATA STORAGE MANAGEMENT ════════════════ */}
                {renderedSection === 'storage' && (
                  !storageData ? (
                    <div className="admin-loading-box">
                      <Loader2 size={20} className="animate-spin" />
                      <span>{tr("Đang phân tích dung lượng PostgreSQL và tệp tải lên...", "Analyzing PostgreSQL storage and uploaded files...")}</span>
                    </div>
                  ) : (
                    <>
                      <div className="admin-kpi-grid">
                        <div className="admin-kpi-card has-side">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">{tr("Dung lượng PostgreSQL", "PostgreSQL storage")}</span>
                            <div className="admin-kpi-value">{storageData.databaseSizeFormatted}</div>
                          </div>
                          <div className="admin-kpi-side">
                            <span className="admin-kpi-sub">{storageData.databaseName}</span>
                            <span className="admin-kpi-sub">{isEnglish ? `${countLabel(storageData.totalTables, "table")} · ${countLabel(storageData.totalRows, "row")}` : <>{storageData.totalTables}{" bảng · "}{storageData.totalRows.toLocaleString(locale)}{" dòng"}</>}</span>
                          </div>
                        </div>

                        <div className="admin-kpi-card has-side">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">{tr("Lưu trữ tệp phương tiện", "Media storage")}</span>
                            <div className="admin-kpi-value">{storageData.uploadTotalFormatted}</div>
                          </div>
                          <div className="admin-kpi-side">
                            <span className="admin-kpi-sub">{isEnglish ? countLabel(storageData.uploadFileCount, 'file') : <>{storageData.uploadFileCount}{" tệp"}</>}</span>
                            <span className="admin-kpi-sub">{isEnglish ? `${countLabel(storageData.avatarFileCount, "avatar")} · ${countLabel(storageData.backgroundFileCount, "background")}` : <>{storageData.avatarFileCount}{" đại diện · "}{storageData.backgroundFileCount}{" nền"}</>}</span>
                          </div>
                        </div>

                        <div className="admin-kpi-card has-side">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">{tr("Tệp dư thừa trên đĩa", "Orphaned files on disk")}</span>
                            <div className="admin-kpi-value" style={{ color: storageData.orphanFileCount > 0 ? 'var(--warning)' : 'var(--success)' }}>
                              {isEnglish ? countLabel(storageData.orphanFileCount, 'file') : <>{storageData.orphanFileCount}{" tệp"}</>}</div>
                          </div>
                          <div className="admin-kpi-side">
                            <span className="admin-kpi-sub">{tr("Chiếm ", "Space used: ")}{storageData.orphanSizeFormatted}</span>
                            <button
                              type="button"
                              className="admin-btn sm danger"
                              disabled={storageData.orphanFileCount === 0 || isCleaningStorage}
                              onClick={() =>
                                setConfirmState({
                                  title: ['Dọn dẹp tệp phương tiện dư thừa', "Clean up orphaned media files"],
                                  message: [`Xóa ${storageData.orphanFileCount} tệp (${storageData.orphanSizeFormatted}) không còn được tài khoản hoặc hình nền nào tham chiếu?`, `Delete ${countLabel(storageData.orphanFileCount, "file")} (${storageData.orphanSizeFormatted}) no longer referenced by accounts or backgrounds?`],
                                  confirmLabel: ['Dọn tệp dư thừa', "Remove orphaned files"],
                                  danger: true,
                                  onConfirm: async () => {
                                    setIsCleaningStorage(true);
                                    try {
                                      const res = await adminService.cleanupOrphanFiles();
                                      onShowToast?.(actionText(`Đã xóa ${res.deletedFiles} tệp dư thừa, giải phóng ${res.reclaimedFormatted}.`, `Removed ${countLabel(res.deletedFiles, 'orphaned file')} and freed ${res.reclaimedFormatted}.`));
                                      await loadStorage();
                                    } finally {
                                      setIsCleaningStorage(false);
                                    }
                                  },
                                })
                              }
                            >{tr("Dọn tệp rác", "Remove orphaned files")}</button>
                          </div>
                        </div>

                        <div className="admin-kpi-card has-side">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">{tr("Bản ghi xóa mềm / thu hồi", "Soft-deleted or revoked records")}</span>
                            <div className="admin-kpi-value">
                              {storageData.softDeletedNotesCount + storageData.softDeletedNotificationsCount + storageData.revokedSessionsCount}
                            </div>
                          </div>
                          <div className="admin-kpi-side">
                            <span className="admin-kpi-sub">{isEnglish ? `${countLabel(storageData.softDeletedNotesCount, "note")} · ${countLabel(storageData.softDeletedNotificationsCount, "notification")} · ${countLabel(storageData.revokedSessionsCount, "session")}` : <>{storageData.softDeletedNotesCount} note · {storageData.softDeletedNotificationsCount} tb · {storageData.revokedSessionsCount}{" phiên"}</>}</span>
                            <button
                              type="button"
                              className="admin-btn sm danger"
                              disabled={
                                storageData.softDeletedNotesCount + storageData.softDeletedNotificationsCount + storageData.revokedSessionsCount === 0
                                || isCleaningStorage
                              }
                              onClick={() =>
                                setConfirmState({
                                  title: ['Dọn dẹp bản ghi rác trong cơ sở dữ liệu', "Clean up deleted and revoked database records"],
                                  message: ['Xóa vĩnh viễn các ghi chú đã xóa mềm, thông báo đã xóa và các phiên đăng nhập đã thu hồi?', "Permanently delete soft-deleted notes, deleted notifications, and revoked sign-in sessions?"],
                                  confirmLabel: ['Dọn bản ghi rác', "Clean up records"],
                                  danger: true,
                                  onConfirm: async () => {
                                    setIsCleaningStorage(true);
                                    try {
                                      const res = await adminService.cleanupSoftDeletedRecords();
                                      onShowToast?.(actionText(`Đã dọn sạch ${res.totalDeleted} bản ghi rác khỏi PostgreSQL.`, `Removed ${countLabel(res.totalDeleted, 'record')} from PostgreSQL.`));
                                      await loadStorage();
                                    } finally {
                                      setIsCleaningStorage(false);
                                    }
                                  },
                                })
                              }
                            >{tr("Dọn dữ liệu rác", "Clean up records")}</button>
                          </div>
                        </div>
                      </div>

                      <div className="admin-card">
                        <div className="admin-card-head">
                          <h3 className="admin-card-title">{tr("Chi tiết dung lượng từng bảng PostgreSQL", "PostgreSQL storage by table")}</h3>
                          <span className="admin-card-meta">{storageData.databaseVersion}</span>
                        </div>
                        <div className="admin-table-wrap">
                          <table className="admin-table">
                            <thead>
                              <tr>
                                <th>{tr("Tên bảng", "Table name")}</th>
                                <th>{tr("Mô tả dữ liệu", "Data description")}</th>
                                <th className="col-center">{tr("Số bản ghi", "Record count")}</th>
                                <th className="col-center">{tr("Dung lượng dữ liệu", "Data storage")}</th>
                                <th className="col-center">{tr("Chỉ mục", "Indexes")}</th>
                                <th className="col-center">{tr("Tổng dung lượng", "Total size")}</th>
                                <th className="col-center">{tr("Tỷ trọng", "Share")}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {storageData.tables.map((t) => (
                                <tr key={t.tableName}>
                                  <td><code>{t.tableName}</code></td>
                                  <td>{isEnglish ? (EN_TABLE_LABELS[t.tableName] ?? t.displayName) : t.displayName}</td>
                                  <td className="col-center"><strong>{t.rowCount.toLocaleString(locale)}</strong></td>
                                  <td className="col-center">{(t.dataBytes / 1024).toFixed(1)} KB</td>
                                  <td className="col-center">{(t.indexBytes / 1024).toFixed(1)} KB</td>
                                  <td className="col-center"><strong>{t.totalSizeFormatted}</strong></td>
                                  <td className="col-center" style={{ minWidth: 130 }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                      <div className="admin-progress-track" style={{ flex: 1 }}>
                                        <div className="admin-progress-fill" style={{ width: `${Math.max(2, t.sharePercent)}%` }} />
                                      </div>
                                      <span style={{ fontSize: '0.74rem', minWidth: 38 }}>{t.sharePercent}%</span>
                                    </div>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>

                      <div className="admin-equal-two-col">
                        <div className="admin-card">
                          <div className="admin-card-head">
                            <h3 className="admin-card-title">{tr("Top tài khoản lưu trữ tệp phương tiện", "Top accounts by media storage")}</h3>
                          </div>
                          <div className="admin-table-wrap">
                            <table className="admin-table">
                              <thead>
                                <tr>
                                  <th>{tr("Tài khoản", "Account")}</th>
                                  <th className="col-center">{tr("Số tệp", "File count")}</th>
                                  <th className="col-center">{tr("Dung lượng", "Storage")}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {storageData.topMediaUsers.length === 0 ? (
                                  <tr><td colSpan={3} style={{ textAlign: 'center', color: 'var(--text-3)' }}>{tr("Chưa có dữ liệu tải lên.", "No uploads yet.")}</td></tr>
                                ) : (
                                  storageData.topMediaUsers.map((u) => (
                                    <tr key={u.userId}>
                                      <td>
                                        <div style={{ fontWeight: 600 }}>{u.fullName}</div>
                                        <div style={{ fontSize: '0.74rem', color: 'var(--text-3)' }}>{u.email}</div>
                                      </td>
                                      <td className="col-center">{u.fileCount}</td>
                                      <td className="col-center"><strong>{u.totalSizeFormatted}</strong></td>
                                    </tr>
                                  ))
                                )}
                              </tbody>
                            </table>
                          </div>
                        </div>

                        <div className="admin-card">
                          <div className="admin-card-head">
                            <h3 className="admin-card-title">{tr("Tệp phương tiện gần đây", "Recent media files")}</h3>
                          </div>
                          <div className="admin-table-wrap">
                            <table className="admin-table">
                              <thead>
                                <tr>
                                  <th>{tr("Tệp và tài khoản", "File and account")}</th>
                                  <th className="col-center">{tr("Loại", "Type")}</th>
                                  <th className="col-center">{tr("Kích thước / Đĩa", "Size / Disk")}</th>
                                  <th className="col-center">{tr("Xóa", "Delete")}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {storageData.recentMediaFiles.length === 0 ? (
                                  <tr><td colSpan={4} style={{ textAlign: 'center', color: 'var(--text-3)' }}>{tr("Không có tệp phương tiện.", "No media files.")}</td></tr>
                                ) : (
                                  storageData.recentMediaFiles.map((m) => (
                                    <tr key={m.id}>
                                      <td>
                                        <div style={{ fontWeight: 600, maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                          {m.fileName || m.url}
                                        </div>
                                        <div style={{ fontSize: '0.73rem', color: 'var(--text-3)' }}>{m.userEmail}</div>
                                      </td>
                                      <td className="col-center"><span className="admin-pill neutral">{m.mediaType}</span></td>
                                      <td className="col-center">
                                        <div>{m.fileSizeFormatted}</div>
                                        <span className={`admin-pill ${m.fileExistsOnDisk ? 'success' : 'warning'}`}>
                                          {m.fileExistsOnDisk ? tr('Có tệp', "File present") : tr('Thiếu tệp', "File missing")}
                                        </span>
                                      </td>
                                      <td className="col-center">
                                        <div className="admin-row-actions">
                                          <button
                                            type="button"
                                            className="admin-icon-btn danger"
                                            title={tr("Xóa bản ghi phương tiện", "Delete media record")}
                                            onClick={() =>
                                              setConfirmState({
                                                title: ['Xóa tệp phương tiện', "Delete media file"],
                                                message: [`Xóa bản ghi "${m.fileName || m.url}"? Nếu không còn tham chiếu, tệp vật lý trên đĩa cũng sẽ bị xóa.`, `Delete the record for "${m.fileName || m.url}"? If nothing else references it, the file will also be deleted from disk.`],
                                                confirmLabel: ['Xóa', "Delete"],
                                                danger: true,
                                                onConfirm: async () => {
                                                  await adminService.deleteMediaRecord(m.id);
                                                  onShowToast?.(actionText('Đã xóa bản ghi phương tiện.', "Media record deleted."));
                                                  await loadStorage();
                                                },
                                              })
                                            }
                                          >
                                            <Trash2 size={14} />
                                          </button>
                                        </div>
                                      </td>
                                    </tr>
                                  ))
                                )}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      </div>
                    </>
                  )
                )}

                {/* ════════════════ 6. BROADCAST NOTIFICATIONS ════════════════ */}
                {renderedSection === 'notifications' && (
                  <div className="admin-two-col">
                    <div className="admin-card">
                      <div className="admin-card-head">
                        <h3 className="admin-card-title">{tr("Soạn và gửi thông báo", "Compose and send a notification")}</h3>
                      </div>

                      <div className="admin-template-chips">
                        {broadcastTemplates.map((tpl) => (
                          <button
                            key={tpl.type}
                            type="button"
                            className="admin-template-chip"
                            onClick={() => {
                              setBroadcastForm((prev) => ({
                                ...prev,
                                type: tpl.type,
                                title: tpl.title,
                                message: tpl.message,
                              }));
                              onShowToast?.(tr(`Đã điền mẫu "${tpl.label}".`, `Applied the "${tpl.label}" template.`));
                            }}
                          >
                            {tpl.label}
                          </button>
                        ))}
                      </div>

                      <form onSubmit={handleSendBroadcast}>
                        <div className="admin-equal-two-col">
                          <div className="admin-field" style={{ marginTop: 0 }}>
                            <label htmlFor="admin-broadcast-type">{tr("Phân loại thông báo", "Notification type")}</label>
                            <HoverSelect
                              id="admin-broadcast-type"
                              className="admin-select form-select"
                              value={broadcastForm.type}
                              onChange={(e) => setBroadcastForm({ ...broadcastForm, type: e.target.value as typeof broadcastForm.type })}
                              aria-label={tr("Phân loại thông báo", "Notification type")}
                            >
                              <option value="system">{tr("Thông báo hệ thống", "System notification")}</option>
                              <option value="alert">{tr("Cảnh báo / Bảo trì", "Alert / Maintenance")}</option>
                              <option value="ai">{tr("Gợi ý tính năng", "Feature tip")}</option>
                              <option value="reminder">{tr("Nhắc nhở chung", "General reminder")}</option>
                              <option value="success">{tr("Cập nhật phiên bản mới", "New release")}</option>
                            </HoverSelect>
                          </div>

                          <div className="admin-field" style={{ marginTop: 0 }}>
                            <label htmlFor="admin-broadcast-scope">{tr("Đối tượng nhận thông báo", "Recipients")}</label>
                            <HoverSelect
                              id="admin-broadcast-scope"
                              className="admin-select form-select"
                              value={broadcastForm.targetScope}
                              onChange={(e) => setBroadcastForm({
                                ...broadcastForm,
                                targetScope: e.target.value as typeof broadcastForm.targetScope,
                              })}
                              aria-label={tr("Đối tượng nhận thông báo", "Recipients")}
                            >
                              <option value="ALL_ACTIVE">{tr("Tất cả tài khoản đang hoạt động", "All active accounts")}</option>
                              <option value="ALL_USERS">{tr("Toàn bộ tài khoản trong hệ thống", "All accounts in the system")}</option>
                              <option value="ADMINS_ONLY">{tr("Chỉ tài khoản quản trị viên", "Administrator accounts only")}</option>
                              <option value="SPECIFIC_USER">{tr("Một tài khoản cụ thể", "One specific account")}</option>
                            </HoverSelect>
                          </div>
                        </div>

                        {broadcastForm.targetScope === 'SPECIFIC_USER' && (
                          <div className="admin-field">
                            <label htmlFor="admin-broadcast-recipient">{tr("Chọn tài khoản nhận", "Select recipient account")}</label>
                            <HoverSelect
                              id="admin-broadcast-recipient"
                              className="admin-select form-select"
                              value={broadcastForm.targetUserId}
                              onChange={(e) => setBroadcastForm({ ...broadcastForm, targetUserId: e.target.value })}
                              aria-label={tr("Chọn tài khoản nhận", "Select recipient account")}
                            >
                              <option value="">{tr("-- Chọn một tài khoản --", "-- Select an account --")}</option>
                              {broadcastUsersList.map((u) => (
                                <option key={u.id} value={String(u.id)}>
                                  {u.fullName} ({u.email})
                                </option>
                              ))}
                            </HoverSelect>
                          </div>
                        )}

                        <div className="admin-field">
                          <label htmlFor="admin-broadcast-title">{tr("Tiêu đề thông báo", "Notification title")}</label>
                          <input
                            id="admin-broadcast-title"
                            type="text"
                            required
                            minLength={2}
                            maxLength={200}
                            className="admin-input"
                            placeholder={tr("Ví dụ: Thông báo bảo trì hệ thống lúc 23:30...", "Example: Scheduled maintenance at 23:30...")}
                            value={broadcastForm.title}
                            onChange={(e) => setBroadcastForm({ ...broadcastForm, title: e.target.value })}
                          />
                        </div>

                        <div className="admin-field">
                          <label htmlFor="admin-broadcast-message">{tr("Nội dung thông báo", "Notification message")}</label>
                          <textarea
                            id="admin-broadcast-message"
                            required
                            minLength={2}
                            maxLength={2000}
                            className="admin-textarea"
                            style={{ minHeight: 120 }}
                            placeholder={tr("Nhập nội dung chi tiết gửi đến các tài khoản...", "Enter the message to send to the selected accounts...")}
                            value={broadcastForm.message}
                            onChange={(e) => setBroadcastForm({ ...broadcastForm, message: e.target.value })}
                          />
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
                          <button type="submit" className="admin-btn primary" disabled={isSendingBroadcast}>
                            {isSendingBroadcast ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
                            <span>{tr("Gửi thông báo ngay", "Send notification now")}</span>
                          </button>
                        </div>
                      </form>
                    </div>

                    <div className="admin-card">
                      <div className="admin-card-head">
                        <h3 className="admin-card-title">{tr("Lịch sử thông báo đã phát", "Broadcast history")}</h3>
                      </div>

                      <div className="admin-table-wrap">
                        <table className="admin-table">
                          <thead>
                            <tr>
                              <th className="col-center">{tr("Thời gian", "Time")}</th>
                              <th>{tr("Nội dung thông báo", "Notification message")}</th>
                              <th className="col-center">{tr("Loại và phạm vi", "Type and scope")}</th>
                              <th className="col-center">{tr("Số người nhận", "Recipients")}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {broadcastHistory.length === 0 ? (
                              <tr>
                                <td colSpan={4} style={{ textAlign: 'center', color: 'var(--text-3)' }}>{tr("Chưa có thông báo hệ thống nào được phát.", "No system notifications have been sent yet.")}</td>
                              </tr>
                            ) : (
                              broadcastHistory.map((item) => {
                                const badge = formatBroadcastTypeLabel(tr, item.type);
                                return (
                                  <tr key={item.id}>
                                    <td className="col-center" style={{ whiteSpace: 'nowrap', fontSize: '0.75rem' }}>
                                      {formatDateTime(locale, item.sentAt)}
                                    </td>
                                    <td>
                                      <div style={{ fontWeight: 700 }}>{item.title}</div>
                                      {item.content && (
                                        <div style={{ fontSize: '0.76rem', color: 'var(--text-3)', marginTop: 2 }}>
                                          {item.content}
                                        </div>
                                      )}
                                    </td>
                                    <td className="col-center">
                                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                                        <span className={`admin-pill ${badge.cls}`}>{badge.label}</span>
                                        <span style={{ fontSize: '0.72rem', color: 'var(--text-3)' }}>
                                          {formatTargetScopeLabel(tr, item.targetScope)}
                                        </span>
                                      </div>
                                    </td>
                                    <td className="col-center">
                                      <strong>{item.recipientCount}</strong>
                                    </td>
                                  </tr>
                                );
                              })
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}

                {/* ════════════════ 7. SYSTEM SETTINGS ════════════════ */}
                {renderedSection === 'settings' && (
                  !settingsDraft ? (
                    <div className="admin-loading-box">
                      <Loader2 size={20} className="animate-spin" />
                      <span>{tr("Đang tải cấu hình hệ thống...", "Loading system configuration...")}</span>
                    </div>
                  ) : (
                    <>
                      <div className="admin-card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <span className={`admin-pill ${isSettingsDirty ? 'warning' : 'success'}`}>
                            {isSettingsDirty ? tr('Có thay đổi chưa lưu', "Unsaved changes") : tr('Đã đồng bộ PostgreSQL', "Synced with PostgreSQL")}
                          </span>
                          {settingsDraft.updatedAt && (
                            <span style={{ fontSize: '0.78rem', color: 'var(--text-3)' }}>{tr("Cập nhật gần nhất: ", "Last updated: ")}{formatDateTime(locale, settingsDraft.updatedAt)}
                            </span>
                          )}
                        </div>
                        <div style={{ display: 'flex', gap: 8 }}>
                          <button
                            type="button"
                            className="admin-btn"
                            disabled={!isSettingsDirty || isSavingSettings}
                            onClick={() => {
                              setSettingsDraft(sysSettings);
                              onShowToast?.(tr('Đã hoàn tác các thay đổi chưa lưu.', "Unsaved changes were reverted."));
                            }}
                          >{tr("Hoàn tác", "Revert")}</button>
                          <button
                            type="button"
                            className="admin-btn primary"
                            disabled={!isSettingsDirty || isSavingSettings}
                            onClick={() => void handleSaveSystemSettings()}
                          >
                            {isSavingSettings ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                            <span>{tr("Lưu cài đặt hệ thống", "Save system settings")}</span>
                          </button>
                        </div>
                      </div>

                      <div className="admin-settings-grid">
                        <div className="admin-card">
                          <div className="admin-card-head">
                            <h3 className="admin-card-title">{tr("Vận hành và bảo trì hệ thống", "System operation and maintenance")}</h3>
                          </div>

                          <div className="admin-field" style={{ marginTop: 0 }}>
                            <label htmlFor="admin-system-name">{tr("Tên hiển thị hệ thống", "System display name")}</label>
                            <input
                              id="admin-system-name"
                              type="text"
                              className="admin-input"
                              value={settingsDraft.systemName}
                              onChange={(e) => setSettingsDraft({ ...settingsDraft, systemName: e.target.value })}
                            />
                          </div>

                          <div className="admin-setting-row">
                            <div className="admin-setting-info">
                              <span className="admin-setting-title">{tr("Chế độ bảo trì", "Maintenance mode")}</span>
                              <span className="admin-setting-desc">{tr("Người dùng thường tạm thời không thể đăng nhập; quản trị viên vẫn truy cập bình thường.", "Standard users temporarily cannot sign in. Administrators retain access.")}</span>
                            </div>
                            <button
                              type="button"
                              className={`admin-switch danger ${settingsDraft.maintenanceMode ? 'on' : ''}`}
                              aria-label={tr("Chế độ bảo trì", "Maintenance mode")}
                              onClick={() => setSettingsDraft({ ...settingsDraft, maintenanceMode: !settingsDraft.maintenanceMode })}
                            />
                          </div>

                          <div className="admin-field">
                            <label htmlFor="admin-maintenance-message">{tr("Thông báo hiển thị khi bảo trì", "Maintenance message")}</label>
                            <textarea
                              id="admin-maintenance-message"
                              className="admin-textarea"
                              value={settingsDraft.maintenanceMessage}
                              onChange={(e) => setSettingsDraft({ ...settingsDraft, maintenanceMessage: e.target.value })}
                            />
                          </div>

                          <div className="admin-field">
                            <label htmlFor="admin-banner-message">{tr("Thông báo biểu ngữ toàn hệ thống", "System-wide banner message")}</label>
                            <input
                              id="admin-banner-message"
                              type="text"
                              className="admin-input"
                              placeholder={tr("Để trống nếu không hiển thị biểu ngữ thông báo...", "Leave blank to hide the banner...")}
                              value={settingsDraft.globalAnnouncement}
                              onChange={(e) => setSettingsDraft({ ...settingsDraft, globalAnnouncement: e.target.value })}
                            />
                          </div>
                        </div>

                        <div className="admin-card">
                          <div className="admin-card-head">
                            <h3 className="admin-card-title">{tr("Đăng ký, xác thực và phiên", "Registration, authentication, and sessions")}</h3>
                          </div>

                          <div className="admin-setting-row">
                            <div className="admin-setting-info">
                              <span className="admin-setting-title">{tr("Cho phép đăng ký tài khoản mới", "Allow new account registration")}</span>
                              <span className="admin-setting-desc">{tr("Bật hoặc tắt cổng đăng ký tài khoản tại màn hình đăng nhập.", "Show or hide account registration on the sign-in screen.")}</span>
                            </div>
                            <button
                              type="button"
                              className={`admin-switch ${settingsDraft.allowRegistration ? 'on' : ''}`}
                              aria-label={tr("Cho phép đăng ký", "Allow registration")}
                              onClick={() => setSettingsDraft({ ...settingsDraft, allowRegistration: !settingsDraft.allowRegistration })}
                            />
                          </div>

                          <div className="admin-setting-row">
                            <div className="admin-setting-info">
                              <span className="admin-setting-title">{tr("Cho phép đăng nhập Google", "Allow Google sign-in")}</span>
                              <span className="admin-setting-desc">{tr("Cho phép người dùng đăng nhập nhanh bằng tài khoản Google.", "Let users sign in with their Google account.")}</span>
                            </div>
                            <button
                              type="button"
                              className={`admin-switch ${settingsDraft.allowGoogleLogin ? 'on' : ''}`}
                              aria-label={tr("Cho phép đăng nhập Google", "Allow Google sign-in")}
                              onClick={() => setSettingsDraft({ ...settingsDraft, allowGoogleLogin: !settingsDraft.allowGoogleLogin })}
                            />
                          </div>

                          <div className="admin-setting-row">
                            <div className="admin-setting-info">
                              <span className="admin-setting-title">{tr("Yêu cầu xác minh email OTP", "Require email OTP verification")}</span>
                              <span className="admin-setting-desc">{tr("Bắt buộc xác thực email để dùng thông báo tổng hợp công việc qua email.", "Require users to verify their email to receive task summaries by email.")}</span>
                            </div>
                            <button
                              type="button"
                              className={`admin-switch ${settingsDraft.requireEmailVerification ? 'on' : ''}`}
                              aria-label={tr("Yêu cầu xác minh email OTP", "Require email OTP verification")}
                              onClick={() => setSettingsDraft({ ...settingsDraft, requireEmailVerification: !settingsDraft.requireEmailVerification })}
                            />
                          </div>

                          <div className="admin-field">
                            <label htmlFor="admin-max-sessions">{tr("Số phiên đăng nhập tối đa mỗi tài khoản", "Maximum sign-in sessions per account")}</label>
                            <input
                              id="admin-max-sessions"
                              type="number"
                              min={1}
                              max={100}
                              className="admin-input"
                              value={settingsDraft.maxActiveSessionsPerUser}
                              onChange={(e) => setSettingsDraft({
                                ...settingsDraft,
                                maxActiveSessionsPerUser: Math.max(1, Number(e.target.value) || 1),
                              })}
                            />
                          </div>
                        </div>

                        <div className="admin-card">
                          <div className="admin-card-head">
                            <h3 className="admin-card-title">{tr("Quản trị trợ lý AI toàn cục", "Global AI settings")}</h3>
                          </div>

                          <div className="admin-setting-row">
                            <div className="admin-setting-info">
                              <span className="admin-setting-title">{tr("Bật tính năng Gemini AI toàn hệ thống", "Enable Gemini AI system-wide")}</span>
                              <span className="admin-setting-desc">{tr("Cho phép người dùng gọi lập lịch tự động, phân rã việc và tóm tắt ghi chú.", "Let users auto-schedule, break down tasks, and summarize notes.")}</span>
                            </div>
                            <button
                              type="button"
                              className={`admin-switch ${settingsDraft.aiEnabled ? 'on' : ''}`}
                              aria-label={tr("Bật tính năng AI", "Enable AI features")}
                              onClick={() => setSettingsDraft({ ...settingsDraft, aiEnabled: !settingsDraft.aiEnabled })}
                            />
                          </div>

                          <div className="admin-setting-row">
                            <div className="admin-setting-info">
                              <span className="admin-setting-title">{tr("Bật tầng dự phòng Groq API", "Enable Groq API fallback")}</span>
                              <span className="admin-setting-desc">{tr("Tự động chuyển sang Groq khi các model Gemini quá tải hoặc hết hạn mức.", "Automatically switch to Groq when Gemini models are overloaded or out of quota.")}</span>
                            </div>
                            <button
                              type="button"
                              className={`admin-switch ${settingsDraft.groqFallbackEnabled ? 'on' : ''}`}
                              aria-label={tr("Bật tầng dự phòng Groq", "Enable Groq fallback")}
                              onClick={() => setSettingsDraft({ ...settingsDraft, groqFallbackEnabled: !settingsDraft.groqFallbackEnabled })}
                            />
                          </div>

                          <div className="admin-equal-two-col" style={{ marginTop: 10 }}>
                            <div className="admin-field" style={{ marginTop: 0 }}>
                              <label htmlFor="admin-daily-ai-limit">{tr("Giới hạn lượt AI / người / ngày (0 = không giới hạn)", "Daily AI request limit per user (0 = unlimited)")}</label>
                              <input
                                id="admin-daily-ai-limit"
                                type="number"
                                min={0}
                                max={10000}
                                className="admin-input"
                                value={settingsDraft.aiDailyLimitPerUser}
                                onChange={(e) => setSettingsDraft({
                                  ...settingsDraft,
                                  aiDailyLimitPerUser: Math.max(0, Number(e.target.value) || 0),
                                })}
                              />
                            </div>
                            <div className="admin-field" style={{ marginTop: 0 }}>
                              <label htmlFor="admin-model-rpm-limit">{tr("Giới hạn RPM nội bộ mỗi model", "Internal requests per minute per model")}</label>
                              <input
                                id="admin-model-rpm-limit"
                                type="number"
                                min={1}
                                max={500}
                                className="admin-input"
                                value={settingsDraft.aiMaxRpmPerModel}
                                onChange={(e) => setSettingsDraft({
                                  ...settingsDraft,
                                  aiMaxRpmPerModel: Math.max(1, Number(e.target.value) || 15),
                                })}
                              />
                            </div>
                          </div>
                        </div>

                        <div className="admin-card">
                          <div className="admin-card-head">
                            <h3 className="admin-card-title">{tr("Lưu trữ, thông báo và biến môi trường", "Storage, notifications, and environment")}</h3>
                          </div>

                          <div className="admin-setting-row">
                            <div className="admin-setting-info">
                              <span className="admin-setting-title">{tr("Bật email hệ thống (OTP & Tổng hợp công việc)", "Enable system emails (OTP & task summaries)")}</span>
                              <span className="admin-setting-desc">{tr("Điều phối tính năng gửi email OTP và tổng hợp công việc qua Gmail SMTP.", "Send OTP emails and task summaries via Gmail SMTP.")}</span>
                            </div>
                            <button
                              type="button"
                              className={`admin-switch ${settingsDraft.systemEmailEnabled ? 'on' : ''}`}
                              aria-label={tr("Bật email hệ thống", "Enable system emails")}
                              onClick={() => setSettingsDraft({ ...settingsDraft, systemEmailEnabled: !settingsDraft.systemEmailEnabled })}
                            />
                          </div>

                          <div className="admin-setting-row">
                            <div className="admin-setting-info">
                              <span className="admin-setting-title">{tr("Động cơ thông báo thông minh nền", "Background notification engine")}</span>
                              <span className="admin-setting-desc">{tr("Quét định kỳ công việc sắp đến hạn và quá hạn để đẩy thông báo.", "Regularly check for upcoming and overdue tasks and send notifications.")}</span>
                            </div>
                            <button
                              type="button"
                              className={`admin-switch ${settingsDraft.autoNotificationEnabled ? 'on' : ''}`}
                              aria-label={tr("Động cơ thông báo nền", "Background notification engine")}
                              onClick={() => setSettingsDraft({ ...settingsDraft, autoNotificationEnabled: !settingsDraft.autoNotificationEnabled })}
                            />
                          </div>

                          <div className="admin-equal-two-col" style={{ marginTop: 10, marginBottom: 14 }}>
                            <div className="admin-field" style={{ marginTop: 0 }}>
                              <label htmlFor="admin-max-upload-size">{tr("Dung lượng tải lên tối đa (MB)", "Maximum upload size (MB)")}</label>
                              <input
                                id="admin-max-upload-size"
                                type="number"
                                min={1}
                                max={200}
                                className="admin-input"
                                value={settingsDraft.maxUploadSizeMb}
                                onChange={(e) => setSettingsDraft({
                                  ...settingsDraft,
                                  maxUploadSizeMb: Math.max(1, Number(e.target.value) || 50),
                                })}
                              />
                            </div>
                            <div className="admin-field" style={{ marginTop: 0 }}>
                              <label htmlFor="admin-log-retention">{tr("Số ngày lưu nhật ký hoạt động", "Activity log retention (days)")}</label>
                              <input
                                id="admin-log-retention"
                                type="number"
                                min={7}
                                max={3650}
                                className="admin-input"
                                value={settingsDraft.activityLogRetentionDays}
                                onChange={(e) => setSettingsDraft({
                                  ...settingsDraft,
                                  activityLogRetentionDays: Math.max(7, Number(e.target.value) || 90),
                                })}
                              />
                            </div>
                          </div>

                          <div className="admin-health-grid">
                            <div className="admin-health-item">
                              <span className="admin-health-k">{tr("Khóa API Gemini", "Gemini API key")}</span>
                              <span className="admin-health-v">{settingsDraft.environmentStatus.geminiKeyMask === 'Chưa cấu hình' ? tr('Chưa cấu hình', 'Not configured') : settingsDraft.environmentStatus.geminiKeyMask}</span>
                            </div>
                            <div className="admin-health-item">
                              <span className="admin-health-k">{tr("Khóa API Groq", "Groq API key")}</span>
                              <span className="admin-health-v">{settingsDraft.environmentStatus.groqKeyMask === 'Chưa cấu hình' ? tr('Chưa cấu hình', 'Not configured') : settingsDraft.environmentStatus.groqKeyMask}</span>
                            </div>
                            <div className="admin-health-item">
                              <span className="admin-health-k">Gmail SMTP</span>
                              <span className="admin-health-v">
                                {settingsDraft.environmentStatus.smtpConfigured
                                  ? settingsDraft.environmentStatus.smtpUser
                                  : tr('Chưa cấu hình mật khẩu ứng dụng', "App password not configured")}
                              </span>
                            </div>
                            <div className="admin-health-item">
                              <span className="admin-health-k">{tr("Google OAuth và hệ thống", "Google OAuth and system")}</span>
                              <span className="admin-health-v">
                                {settingsDraft.environmentStatus.googleOAuthConfigured ? tr('OAuth sẵn sàng', "OAuth ready") : tr('Chưa cấu hình', "Not configured")} · {settingsDraft.environmentStatus.timezone}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </>
                  )
                )}
              </div>
            </>
          )}
        </div>
      </main>

      {/* ── User Detail Modal ── */}
      {showUserDetailModal && typeof document !== 'undefined' && createPortal(
        <div
          className={`admin-modal-backdrop ${isClosingUserDetail ? 'is-closing' : ''}`}
          lang={isEnglish ? "en" : "vi"}
          onClick={() => !isLoadingUserDetail && setSelectedUserDetail(null)}
        >
          <div
            className={`admin-modal ${isClosingUserDetail ? 'is-closing' : ''}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="admin-modal-head">
              <h3 className="admin-modal-title">{tr("Chi tiết tài khoản người dùng", "User account details")}</h3>
              <button type="button" className="admin-icon-btn" aria-label={tr("Đóng", "Close")} onClick={() => setSelectedUserDetail(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="admin-modal-body">
              {isLoadingUserDetail || !cachedUserDetail ? (
                <div className="admin-loading-box"><Loader2 size={20} className="animate-spin" />{tr(" Đang tải...", " Loading...")}</div>
              ) : (
                <>
                  <div className="admin-health-grid">
                    <div className="admin-health-item">
                      <span className="admin-health-k">{tr("Họ tên và email", "Full name and email")}</span>
                      <span className="admin-health-v">{cachedUserDetail.summary.fullName} · {cachedUserDetail.summary.email}</span>
                    </div>
                    <div className="admin-health-item">
                      <span className="admin-health-k">{tr("Vai trò và trạng thái", "Role and status")}</span>
                      <span className="admin-health-v">
                        {cachedUserDetail.summary.admin ? tr('Quản trị viên', "Administrator") : tr('Người dùng', "User")} · {cachedUserDetail.summary.active ? tr('Hoạt động', "Active") : tr('Đã khóa', "Locked")}
                      </span>
                    </div>
                    <div className="admin-health-item">
                      <span className="admin-health-k">{tr("Dữ liệu sở hữu", "Account data")}</span>
                      <span className="admin-health-v">
                        {isEnglish ? `${countLabel(cachedUserDetail.summary.taskCount, "task")} · ${countLabel(cachedUserDetail.noteCount, "note")} · ${countLabel(cachedUserDetail.summary.workspaceCount, "workspace")}` : <>{cachedUserDetail.summary.taskCount}{" công việc · "}{cachedUserDetail.noteCount}{" ghi chú · "}{cachedUserDetail.summary.workspaceCount}{" không gian"}</>}</span>
                    </div>
                    <div className="admin-health-item">
                      <span className="admin-health-k">{tr("Phương tiện và AI", "Media and AI")}</span>
                      <span className="admin-health-v">
                        {isEnglish ? `${countLabel(cachedUserDetail.mediaCount, "file")} (${cachedUserDetail.mediaSizeFormatted}) · ${countLabel(cachedUserDetail.summary.aiRequestCount, "AI request")}` : <>{cachedUserDetail.mediaCount}{" tệp ("}{cachedUserDetail.mediaSizeFormatted}) · {cachedUserDetail.summary.aiRequestCount}{" lượt AI"}</>}</span>
                    </div>
                  </div>

                  <div>
                    <strong style={{ fontSize: '0.84rem' }}>{tr("Phiên đăng nhập đang hoạt động (", "Active sign-in sessions (")}{cachedUserDetail.activeSessions.length})</strong>
                    <div className="admin-table-wrap" style={{ marginTop: 8 }}>
                      <table className="admin-table">
                        <thead>
                          <tr>
                            <th>{tr("Thiết bị", "Device")}</th>
                            <th className="col-center">IP</th>
                            <th className="col-center">{tr("Hoạt động cuối", "Last active")}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {cachedUserDetail.activeSessions.length === 0 ? (
                            <tr><td colSpan={3} style={{ textAlign: 'center', color: 'var(--text-3)' }}>{tr("Không có phiên đang mở.", "No active sessions.")}</td></tr>
                          ) : (
                            cachedUserDetail.activeSessions.map((s) => (
                              <tr key={s.id}>
                                <td>{s.deviceName} ({s.deviceType})</td>
                                <td className="col-center">{s.ipAddress}</td>
                                <td className="col-center">{formatDateTime(locale, s.lastActiveAt)}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div>
                    <strong style={{ fontSize: '0.84rem' }}>{tr("Hoạt động gần đây của tài khoản", "Recent account activity")}</strong>
                    <div className="admin-table-wrap" style={{ marginTop: 8 }}>
                      <table className="admin-table">
                        <thead>
                          <tr>
                            <th className="col-center">{tr("Thời gian", "Time")}</th>
                            <th className="col-center">{tr("Hành động", "Actions")}</th>
                            <th>{tr("Mô tả", "Description")}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {cachedUserDetail.recentActivities.length === 0 ? (
                            <tr><td colSpan={3} style={{ textAlign: 'center', color: 'var(--text-3)' }}>{tr("Chưa có nhật ký.", "No logs yet.")}</td></tr>
                          ) : (
                            cachedUserDetail.recentActivities.slice(0, 8).map((a) => (
                              <tr key={a.id}>
                                <td className="col-center" style={{ fontSize: '0.75rem', whiteSpace: 'nowrap' }}>{formatDateTime(locale, a.createdAt)}</td>
                                <td className="col-center"><span className="admin-pill neutral">{a.actionType}</span></td>
                                <td>{localizeAdminLogDescription(a.description, isEnglish)}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>
            <div className="admin-modal-foot">
              <button type="button" className="admin-btn" onClick={() => setSelectedUserDetail(null)}>{tr("Đóng", "Close")}</button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ── Create User Modal ── */}
      {showCreateUserModal && typeof document !== 'undefined' && createPortal(
        <div
          className={`admin-modal-backdrop ${isClosingCreateUser ? 'is-closing' : ''}`}
          lang={isEnglish ? "en" : "vi"}
          onClick={() => !isSubmittingUser && setIsCreateUserOpen(false)}
        >
          <div
            className={`admin-modal sm ${isClosingCreateUser ? 'is-closing' : ''}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="admin-modal-head">
              <h3 className="admin-modal-title">{tr("Tạo tài khoản mới", "Create a new account")}</h3>
              <button type="button" className="admin-icon-btn" aria-label={tr("Đóng", "Close")} onClick={() => setIsCreateUserOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleCreateUserSubmit}>
              <div className="admin-modal-body">
                <div className="admin-field" style={{ marginTop: 0 }}>
                  <label htmlFor="admin-new-user-name">{tr("Họ và tên", "Full name")}</label>
                  <input
                    id="admin-new-user-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={100}
                    className="admin-input"
                    placeholder={tr("Ví dụ: Nguyễn Văn A", "Example: Nguyễn Văn A")}
                    value={newUserForm.fullName}
                    onChange={(e) => setNewUserForm({ ...newUserForm, fullName: e.target.value })}
                  />
                </div>
                <div className="admin-field">
                  <label htmlFor="admin-new-user-email">{tr("Địa chỉ email", "Email address")}</label>
                  <input
                    id="admin-new-user-email"
                    type="email"
                    required
                    className="admin-input"
                    placeholder="example@smarttask.ai"
                    value={newUserForm.email}
                    onChange={(e) => setNewUserForm({ ...newUserForm, email: e.target.value })}
                  />
                </div>
                <div className="admin-field">
                  <label htmlFor="admin-new-user-password">{tr("Mật khẩu (8 - 50 ký tự)", "Password (8–50 characters)")}</label>
                  <input
                    id="admin-new-user-password"
                    type="password"
                    required
                    minLength={8}
                    maxLength={50}
                    className="admin-input"
                    placeholder={tr("Nhập mật khẩu khởi tạo", "Enter an initial password")}
                    value={newUserForm.password}
                    onChange={(e) => setNewUserForm({ ...newUserForm, password: e.target.value })}
                  />
                </div>
                <div className="admin-setting-row">
                  <div className="admin-setting-info">
                    <span className="admin-setting-title">{tr("Cấp quyền quản trị viên (ROLE_ADMIN)", "Grant administrator access (ROLE_ADMIN)")}</span>
                    <span className="admin-setting-desc">{tr("Cho phép tài khoản này truy cập trang Admin Control.", "Allow this account to access Admin Control.")}</span>
                  </div>
                  <button
                    type="button"
                    className={`admin-switch ${newUserForm.admin ? 'on' : ''}`}
                    onClick={() => setNewUserForm({ ...newUserForm, admin: !newUserForm.admin })}
                  />
                </div>
              </div>
              <div className="admin-modal-foot">
                <button type="button" className="admin-btn" onClick={() => setIsCreateUserOpen(false)}>{tr("Hủy", "Cancel")}</button>
                <button type="submit" className="admin-btn primary" disabled={isSubmittingUser}>
                  {isSubmittingUser ? <Loader2 size={14} className="animate-spin" /> : <UserPlus size={14} />}
                  <span>{tr("Tạo tài khoản", "Create account")}</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ── Inspect AI Log Modal ── */}
      {showInspectAiModal && cachedAiLog && typeof document !== 'undefined' && createPortal(
        <div
          className={`admin-modal-backdrop ${isClosingInspectAi ? 'is-closing' : ''}`}
          lang={isEnglish ? "en" : "vi"}
          onClick={() => setInspectAiLog(null)}
        >
          <div
            className={`admin-modal ${isClosingInspectAi ? 'is-closing' : ''}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="admin-modal-head">
              <h3 className="admin-modal-title">{tr("Chi tiết yêu cầu AI #", "AI request details #")}{cachedAiLog.id}</h3>
              <button type="button" className="admin-icon-btn" aria-label={tr("Đóng", "Close")} onClick={() => setInspectAiLog(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="admin-modal-body">
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <span className="admin-pill primary">{isEnglish ? (EN_AI_ACTIONS[cachedAiLog.actionType] ?? cachedAiLog.actionType) : cachedAiLog.actionType}</span>
                <span className={`admin-pill ${cachedAiLog.status === 'FAILED' ? 'danger' : 'success'}`}>{isEnglish ? (EN_STATUSES[cachedAiLog.status] ?? cachedAiLog.status) : cachedAiLog.status}</span>
                <span className="admin-pill neutral">{cachedAiLog.tokenCount} tokens</span>
                <span className="admin-pill neutral">{cachedAiLog.executionTimeMs} ms</span>
              </div>
              <div>
                <strong style={{ fontSize: '0.82rem' }}>{tr("Câu lệnh đầu vào:", "Input prompt:")}</strong>
                <pre className="admin-code-box" style={{ marginTop: 6 }}>{cachedAiLog.promptInput}</pre>
              </div>
              <div>
                <strong style={{ fontSize: '0.82rem' }}>{tr("Phản hồi JSON từ AI:", "AI JSON response:")}</strong>
                <pre className="admin-code-box" style={{ marginTop: 6 }}>
                  {(() => {
                    if (!cachedAiLog.aiResponse) return tr('(Không có dữ liệu)', "(No data)");
                    try {
                      return JSON.stringify(JSON.parse(cachedAiLog.aiResponse), null, 2);
                    } catch {
                      return cachedAiLog.aiResponse;
                    }
                  })()}
                </pre>
              </div>
            </div>
            <div className="admin-modal-foot">
              <button type="button" className="admin-btn" onClick={() => setInspectAiLog(null)}>{tr("Đóng", "Close")}</button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ── Inspect Activity Log Modal ── */}
      {showInspectLogModal && cachedLogItem && typeof document !== 'undefined' && createPortal(
        <div
          className={`admin-modal-backdrop ${isClosingInspectLog ? 'is-closing' : ''}`}
          lang={isEnglish ? "en" : "vi"}
          onClick={() => setInspectLogItem(null)}
        >
          <div
            className={`admin-modal ${isClosingInspectLog ? 'is-closing' : ''}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="admin-modal-head">
              <h3 className="admin-modal-title">{tr("Chi tiết nhật ký #", "Activity log details #")}{cachedLogItem.id}</h3>
              <button type="button" className="admin-icon-btn" aria-label={tr("Đóng", "Close")} onClick={() => setInspectLogItem(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="admin-modal-body">
              <div className="admin-health-grid">
                <div className="admin-health-item">
                  <span className="admin-health-k">{tr("Người thực hiện", "Actor")}</span>
                  <span className="admin-health-v">{cachedLogItem.userEmail || tr('Hệ thống', "System")} ({cachedLogItem.actorRole})</span>
                </div>
                <div className="admin-health-item">
                  <span className="admin-health-k">{tr("Thời gian", "Time")}</span>
                  <span className="admin-health-v">{formatDateTime(locale, cachedLogItem.createdAt)}</span>
                </div>
                <div className="admin-health-item">
                  <span className="admin-health-k">{tr("API và đường dẫn", "API and path")}</span>
                  <span className="admin-health-v">{cachedLogItem.httpMethod} {cachedLogItem.endpoint}</span>
                </div>
                <div className="admin-health-item">
                  <span className="admin-health-k">{tr("IP và thiết bị", "IP and device")}</span>
                  <span className="admin-health-v">{cachedLogItem.ipAddress} · {cachedLogItem.deviceInfo}</span>
                </div>
              </div>
              <div>
                <strong style={{ fontSize: '0.82rem' }}>{tr("Mô tả thao tác:", "Action description:")}</strong>
                <p style={{ margin: '6px 0 0', fontSize: '0.88rem' }}>{localizeAdminLogDescription(cachedLogItem.description, isEnglish)}</p>
              </div>
              {cachedLogItem.detailsJson && (
                <div>
                  <strong style={{ fontSize: '0.82rem' }}>{tr("Dữ liệu bổ sung (JSON):", "Additional data (JSON):")}</strong>
                  <pre className="admin-code-box" style={{ marginTop: 6 }}>
                    {(() => {
                      try {
                        return JSON.stringify(JSON.parse(cachedLogItem.detailsJson), null, 2);
                      } catch {
                        return cachedLogItem.detailsJson;
                      }
                    })()}
                  </pre>
                </div>
              )}
            </div>
            <div className="admin-modal-foot">
              <button type="button" className="admin-btn" onClick={() => setInspectLogItem(null)}>{tr("Đóng", "Close")}</button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ── Confirm Modal ── */}
      {showConfirmModal && cachedConfirmState && typeof document !== 'undefined' && createPortal(
        <div
          className={`admin-modal-backdrop ${isClosingConfirm ? 'is-closing' : ''}`}
          lang={isEnglish ? "en" : "vi"}
          onClick={() => !isConfirmBusy && setConfirmState(null)}
        >
          <div
            className={`admin-modal sm ${isClosingConfirm ? 'is-closing' : ''}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="admin-modal-head">
              <h3 className="admin-modal-title">{tr(...cachedConfirmState.title)}</h3>
              <button type="button" className="admin-icon-btn" aria-label={tr("Đóng", "Close")} onClick={() => !isConfirmBusy && setConfirmState(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="admin-modal-body">
              <p style={{ margin: 0, lineHeight: 1.55 }}>{tr(...cachedConfirmState.message)}</p>
            </div>
            <div className="admin-modal-foot">
              <button type="button" className="admin-btn" disabled={isConfirmBusy} onClick={() => setConfirmState(null)}>{tr("Hủy", "Cancel")}</button>
              <button
                type="button"
                className={`admin-btn ${cachedConfirmState.danger ? 'danger' : 'primary'}`}
                disabled={isConfirmBusy}
                onClick={() => void runConfirmAction()}
              >
                {isConfirmBusy && <Loader2 size={14} className="animate-spin" />}
                <span>{tr(...cachedConfirmState.confirmLabel)}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
