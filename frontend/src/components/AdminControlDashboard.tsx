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

const ADMIN_MENU_ITEMS: {
  id: AdminSectionId;
  label: string;
  title: string;
  icon: typeof Activity;
}[] = [
  {
    id: 'overview',
    label: 'Thống kê và giám sát',
    title: 'Thống kê và giám sát hệ thống',
    icon: Activity,
  },
  {
    id: 'accounts',
    label: 'Quản lý tài khoản',
    title: 'Quản lý danh sách tài khoản',
    icon: Users,
  },
  {
    id: 'logs',
    label: 'Nhật ký hoạt động',
    title: 'Quản lý nhật ký hoạt động',
    icon: ScrollText,
  },
  {
    id: 'ai',
    label: 'Quản lý sử dụng AI',
    title: 'Quản lý và theo dõi sử dụng AI',
    icon: Sparkles,
  },
  {
    id: 'storage',
    label: 'Dung lượng dữ liệu',
    title: 'Quản lý dung lượng dữ liệu hệ thống',
    icon: HardDrive,
  },
  {
    id: 'notifications',
    label: 'Gửi thông báo',
    title: 'Gửi thông báo toàn hệ thống',
    icon: Bell,
  },
  {
    id: 'settings',
    label: 'Cài đặt hệ thống',
    title: 'Cài đặt hệ thống',
    icon: Settings,
  },
];

const BROADCAST_TEMPLATES: {
  label: string;
  type: 'system' | 'alert' | 'ai' | 'reminder' | 'success';
  title: string;
  message: string;
}[] = [
  {
    label: 'Thông báo sắp bảo trì',
    type: 'alert',
    title: 'Thông báo bảo trì hệ thống định kỳ',
    message: 'Hệ thống SmartTask sẽ tiến hành bảo trì nâng cấp máy chủ trong khoảng 15 phút vào lúc 23:30 hôm nay. Vui lòng lưu lại công việc trước thời điểm này.',
  },
  {
    label: 'Gợi ý sử dụng tính năng',
    type: 'ai',
    title: 'Mẹo sắp xếp lịch tự động hiệu quả với trợ lý AI',
    message: 'Bạn có thể thiết lập khung giờ cố định trong phần Cài đặt để AI tự động né giờ học, giờ nghỉ trưa và sắp xếp công việc vào khung giờ hiệu suất cao.',
  },
  {
    label: 'Cập nhật phiên bản mới',
    type: 'success',
    title: 'SmartTask vừa cập nhật cải tiến hiệu năng',
    message: 'Hệ thống vừa bổ sung cải tiến đồng bộ thông báo thời gian thực và tối ưu tốc độ tải lịch trình. Chúc bạn một ngày làm việc hiệu quả!',
  },
];

function formatDateTimeVi(value?: string | Date | null): string {
  if (!value) return '—';
  const d = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(d.getTime())) return '—';
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(d);
}

function formatClockWithSeconds(d: Date): string {
  if (!Number.isFinite(d.getTime())) return '—';
  return new Intl.DateTimeFormat('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hourCycle: 'h23',
  }).format(d);
}

function formatUptime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `${d} ngày ${h} giờ ${m} phút ${sec} giây`;
  if (h > 0) return `${h} giờ ${m} phút ${sec} giây`;
  return `${m} phút ${sec} giây`;
}

function formatBroadcastTypeLabel(type: string): { label: string; cls: string } {
  switch ((type || '').toLowerCase()) {
    case 'alert':
      return { label: 'Cảnh báo / Bảo trì', cls: 'danger' };
    case 'ai':
      return { label: 'Gợi ý tính năng', cls: 'primary' };
    case 'reminder':
      return { label: 'Nhắc nhở', cls: 'warning' };
    case 'success':
      return { label: 'Cập nhật mới', cls: 'success' };
    default:
      return { label: 'Thông báo hệ thống', cls: 'info' };
  }
}

function formatTargetScopeLabel(scope: string): string {
  switch ((scope || '').toUpperCase()) {
    case 'ALL_USERS':
      return 'Toàn bộ tài khoản';
    case 'ADMINS_ONLY':
      return 'Chỉ quản trị viên';
    case 'SPECIFIC_USER':
      return 'Tài khoản cụ thể';
    default:
      return 'Tất cả tài khoản hoạt động';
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
    title: string;
    message: string;
    confirmLabel: string;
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
      if (showSuccessToast) onShowToast?.('Đã làm mới dữ liệu thống kê và giám sát hệ thống.');
    } catch (err) {
      if (!silent) {
        onShowToast?.(formatApiErrorMessage(err, 'Không thể tải thống kê hệ thống.'));
      }
    } finally {
      if (silent) {
        setIsBackgroundSyncing(false);
      } else {
        setIsLoading(false);
      }
    }
  }, [onShowToast]);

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
      if (showSuccessToast) onShowToast?.('Đã làm mới danh sách tài khoản.');
    } catch (err) {
      if (!silent) {
        onShowToast?.(formatApiErrorMessage(err, 'Không thể tải danh sách tài khoản.'));
      }
    } finally {
      if (silent) {
        setIsBackgroundSyncing(false);
      } else {
        setIsLoading(false);
      }
    }
  }, [userSearch, userStatusFilter, userRoleFilter, userProviderFilter, userPage, onShowToast]);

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
      if (showSuccessToast) onShowToast?.('Đã làm mới nhật ký hoạt động.');
    } catch (err) {
      if (!silent) {
        onShowToast?.(formatApiErrorMessage(err, 'Không thể tải nhật ký hoạt động.'));
      }
    } finally {
      if (silent) {
        setIsBackgroundSyncing(false);
      } else {
        setIsLoading(false);
      }
    }
  }, [logModule, logStatus, logSearch, logFromDate, logToDate, logPage, onShowToast]);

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
      if (showSuccessToast) onShowToast?.('Đã làm mới thống kê sử dụng AI.');
    } catch (err) {
      if (!silent) {
        onShowToast?.(formatApiErrorMessage(err, 'Không thể tải dữ liệu giám sát AI.'));
      }
    } finally {
      if (silent) {
        setIsBackgroundSyncing(false);
      } else {
        setIsLoading(false);
      }
    }
  }, [aiActionFilter, aiStatusFilter, aiLogSearch, aiLogPage, onShowToast]);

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
      if (showSuccessToast) onShowToast?.('Đã làm mới thông tin dung lượng dữ liệu.');
    } catch (err) {
      if (!silent) {
        onShowToast?.(formatApiErrorMessage(err, 'Không thể tải thống kê dung lượng dữ liệu.'));
      }
    } finally {
      if (silent) {
        setIsBackgroundSyncing(false);
      } else {
        setIsLoading(false);
      }
    }
  }, [onShowToast]);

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
      if (showSuccessToast) onShowToast?.('Đã làm mới lịch sử gửi thông báo.');
    } catch (err) {
      if (!silent) {
        onShowToast?.(formatApiErrorMessage(err, 'Không thể tải dữ liệu gửi thông báo.'));
      }
    } finally {
      if (silent) {
        setIsBackgroundSyncing(false);
      } else {
        setIsLoading(false);
      }
    }
  }, [onShowToast]);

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
      if (showSuccessToast) onShowToast?.('Đã làm mới cấu hình hệ thống.');
    } catch (err) {
      if (!silent) {
        onShowToast?.(formatApiErrorMessage(err, 'Không thể tải cài đặt hệ thống.'));
      }
    } finally {
      if (silent) {
        setIsBackgroundSyncing(false);
      } else {
        setIsLoading(false);
      }
    }
  }, [onShowToast]);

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
      onShowToast?.(formatApiErrorMessage(err, 'Không thể tải chi tiết tài khoản.'));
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
      onShowToast?.(`Đã tạo tài khoản ${created.email} thành công!`);
      await loadUsers();
    } catch (err) {
      onShowToast?.(formatApiErrorMessage(err, 'Không thể tạo tài khoản.'));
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
    } finally {
      setIsConfirmBusy(false);
    }
  };

  const handleToggleLockUser = (u: AdminUserSummary) => {
    const nextActive = !u.active;
    setConfirmState({
      title: nextActive ? 'Mở khóa tài khoản' : 'Khóa tài khoản người dùng',
      message: nextActive
        ? `Cho phép tài khoản ${u.email} đăng nhập và sử dụng hệ thống trở lại?`
        : `Tài khoản ${u.email} sẽ bị khóa ngay lập tức và toàn bộ phiên đăng nhập hiện tại sẽ bị thu hồi.`,
      confirmLabel: nextActive ? 'Mở khóa' : 'Khóa tài khoản',
      danger: !nextActive,
      onConfirm: async () => {
        try {
          await adminService.updateUserStatus(u.id, nextActive);
          onShowToast?.(nextActive ? `Đã mở khóa tài khoản ${u.email}.` : `Đã khóa tài khoản ${u.email}.`);
          await loadUsers();
          if (selectedUserDetail?.summary.id === u.id) {
            void handleOpenUserDetail(u.id);
          }
        } catch (err) {
          onShowToast?.(formatApiErrorMessage(err, 'Không thể cập nhật trạng thái tài khoản.'));
        }
      },
    });
  };

  const handleToggleAdminRole = (u: AdminUserSummary) => {
    const nextAdmin = !u.admin;
    setConfirmState({
      title: nextAdmin ? 'Cấp quyền quản trị viên' : 'Thu hồi quyền quản trị viên',
      message: nextAdmin
        ? `Cấp toàn quyền truy cập SmartTask Admin Control cho tài khoản ${u.email}?`
        : `Thu hồi quyền quản trị viên của tài khoản ${u.email} (chuyển về Người dùng thông thường)?`,
      confirmLabel: nextAdmin ? 'Cấp quyền Admin' : 'Thu hồi quyền',
      danger: !nextAdmin,
      onConfirm: async () => {
        try {
          await adminService.updateUserRole(u.id, nextAdmin);
          onShowToast?.(nextAdmin ? `Đã cấp quyền quản trị viên cho ${u.email}.` : `Đã thu hồi quyền quản trị viên của ${u.email}.`);
          await loadUsers();
          if (selectedUserDetail?.summary.id === u.id) {
            void handleOpenUserDetail(u.id);
          }
        } catch (err) {
          onShowToast?.(formatApiErrorMessage(err, 'Không thể thay đổi vai trò tài khoản.'));
        }
      },
    });
  };

  const handleRevokeSessions = (u: AdminUserSummary) => {
    setConfirmState({
      title: 'Thu hồi toàn bộ phiên đăng nhập',
      message: `Đăng xuất tài khoản ${u.email} khỏi tất cả thiết bị đang hoạt động?`,
      confirmLabel: 'Thu hồi phiên',
      danger: true,
      onConfirm: async () => {
        try {
          const res = await adminService.revokeUserSessions(u.id);
          onShowToast?.(res.message);
          await loadUsers();
          if (selectedUserDetail?.summary.id === u.id) {
            void handleOpenUserDetail(u.id);
          }
        } catch (err) {
          onShowToast?.(formatApiErrorMessage(err, 'Không thể thu hồi phiên đăng nhập.'));
        }
      },
    });
  };

  const handleDeleteUser = (u: AdminUserSummary) => {
    setConfirmState({
      title: 'Xóa vĩnh viễn tài khoản',
      message: `Bạn có chắc chắn muốn xóa vĩnh viễn tài khoản ${u.email} cùng toàn bộ dữ liệu công việc, không gian và ghi chú thuộc tài khoản này? Hành động này không thể hoàn tác.`,
      confirmLabel: 'Xóa vĩnh viễn',
      danger: true,
      onConfirm: async () => {
        try {
          await adminService.deleteUser(u.id);
          onShowToast?.(`Đã xóa vĩnh viễn tài khoản ${u.email}.`);
          if (selectedUserDetail?.summary.id === u.id) {
            setSelectedUserDetail(null);
          }
          await loadUsers();
        } catch (err) {
          onShowToast?.(formatApiErrorMessage(err, 'Không thể xóa tài khoản.'));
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
    onShowToast?.('Đã xuất danh sách nhật ký hiện tại ra tệp JSON.');
  };

  const handleSendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSendingBroadcast) return;
    if (!broadcastForm.title.trim() || !broadcastForm.message.trim()) {
      onShowToast?.('Vui lòng nhập đầy đủ tiêu đề và nội dung thông báo.');
      return;
    }
    if (broadcastForm.targetScope === 'SPECIFIC_USER' && !broadcastForm.targetUserId) {
      onShowToast?.('Vui lòng chọn tài khoản cụ thể muốn gửi thông báo.');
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
      onShowToast?.(res.messageText);
      setBroadcastForm((prev) => ({ ...prev, title: '', message: '' }));
      await loadNotificationsSection();
    } catch (err) {
      onShowToast?.(formatApiErrorMessage(err, 'Không thể gửi thông báo hệ thống.'));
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
      onShowToast?.('Đã lưu và áp dụng cài đặt hệ thống thành công!');
    } catch (err) {
      onShowToast?.(formatApiErrorMessage(err, 'Không thể lưu cài đặt hệ thống.'));
    } finally {
      setIsSavingSettings(false);
    }
  };

  const activeMeta = ADMIN_MENU_ITEMS.find((item) => item.id === renderedSection) || null;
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
    <div className={`admin-control-shell ${shellAnimClass}`.trim()} data-theme={theme}>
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

        <nav className="admin-nav-list" aria-label="Chức năng quản trị hệ thống">
          {ADMIN_MENU_ITEMS.map((item) => {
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
                onShowToast?.(theme === 'dark' ? 'Đã chuyển sang giao diện sáng.' : 'Đã chuyển sang giao diện tối.');
              }}
              title={theme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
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
                <p className="admin-welcome-desc">Chọn chức năng bên panel trái để tiếp tục.</p>

                <button
                  type="button"
                  className="admin-back-pill-btn"
                  onClick={onBackToApp}
                >
                  <ArrowLeft size={18} />
                  <span>Quay về ứng dụng</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              <header className="admin-section-header">
                <h1 className="admin-section-title">{activeMeta?.title}</h1>

                <div className="admin-section-actions">
                  <div className="admin-live-clock-chip" title="Thời gian thực máy chủ">
                    <span className="admin-live-dot" />
                    <span>{formatClockWithSeconds(liveServerDate)}</span>
                  </div>
                  <button
                    type="button"
                    className={`admin-btn admin-live-toggle ${autoRefreshEnabled ? 'is-live' : ''}`}
                    onClick={() => {
                      const next = !autoRefreshEnabled;
                      setAutoRefreshEnabled(next);
                      onShowToast?.(
                        next
                          ? 'Đã bật tự động cập nhật dữ liệu liên tục.'
                          : 'Đã tạm dừng tự động cập nhật dữ liệu.'
                      );
                    }}
                    title="Bật/tắt tự động làm mới toàn bộ trang quản trị mỗi 2 giây"
                  >
                    <span className={`admin-sync-dot ${autoRefreshEnabled ? 'is-live' : ''} ${isBackgroundSyncing ? 'is-syncing' : ''}`} />
                    <span>{autoRefreshEnabled ? 'Cập nhật liên tục' : 'Đã tạm dừng'}</span>
                  </button>
                  <button
                    type="button"
                    className="admin-btn"
                    onClick={handleRefreshCurrent}
                    disabled={isLoading}
                  >
                    <RefreshCw size={15} className={isLoading ? 'animate-spin' : ''} />
                    <span>Làm mới</span>
                  </button>
                  <button
                    type="button"
                    className="admin-btn primary"
                    onClick={onBackToApp}
                  >
                    <ArrowLeft size={15} />
                    <span>Quay về ứng dụng</span>
                  </button>
                </div>
              </header>

              <div className="admin-section-body">
                {/* ════════════════ 1. OVERVIEW & MONITORING ════════════════ */}
                {renderedSection === 'overview' && (
                  !overview ? (
                    <div className="admin-loading-box">
                      <Loader2 size={20} className="animate-spin" />
                      <span>Đang tải dữ liệu giám sát hệ thống...</span>
                    </div>
                  ) : (
                    <>
                      <div className="admin-kpi-grid five-cols">
                        <div className="admin-kpi-card has-side">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">Tài khoản người dùng</span>
                            <div className="admin-kpi-value">{overview.totalUsers}</div>
                          </div>
                          <div className="admin-kpi-side">
                            <span className="admin-pill success">{overview.activeUsers} hoạt động</span>
                            {overview.lockedUsers > 0 && (
                              <span className="admin-pill danger">{overview.lockedUsers} bị khóa</span>
                            )}
                            <span className="admin-kpi-sub">+{overview.newUsersLast7Days} tuần này</span>
                          </div>
                        </div>

                        <div className="admin-kpi-card">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">Phiên và trực tuyến</span>
                            <div className="admin-kpi-value">{overview.activeSessions}</div>
                          </div>
                        </div>

                        <div className="admin-kpi-card">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">Tổng số công việc</span>
                            <div className="admin-kpi-value">{overview.totalTasks}</div>
                          </div>
                        </div>

                        <div className="admin-kpi-card">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">Tổng số không gian làm việc</span>
                            <div className="admin-kpi-value">{overview.totalWorkspaces}</div>
                          </div>
                        </div>

                        <div className="admin-kpi-card has-side">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">AI và nhật ký 24 giờ</span>
                            <div className="admin-kpi-value">{overview.totalAiRequests}</div>
                          </div>
                          <div className="admin-kpi-side">
                            <span className="admin-pill primary">{overview.aiSuccessRate}% thành công</span>
                          </div>
                        </div>
                      </div>

                      <div className="admin-two-col">
                        <div className="admin-card admin-chart-card">
                          <div className="admin-card-head">
                            <h3 className="admin-card-title">Biểu đồ hoạt động 14 ngày gần nhất</h3>
                            <HoverSelect
                              className="admin-select"
                              value={trendMetric}
                              onChange={(e) => setTrendMetric(e.target.value as typeof trendMetric)}
                              aria-label="Chọn chỉ số biểu đồ"
                            >
                              <option value="activities">Sự kiện hệ thống</option>
                              <option value="newTasks">Công việc tạo mới</option>
                              <option value="aiRequests">Lượt gọi Gemini AI</option>
                              <option value="newUsers">Tài khoản mới</option>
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
                                          title={`${d.date}: ${val} (Công việc mới: ${d.newTasks}, AI: ${d.aiRequests}, Tài khoản: ${d.newUsers})`}
                                        >
                                          <div className="admin-chart-bar-wrap">
                                            <div
                                              className={`admin-chart-bar ${val === 0 ? 'is-zero' : ''}`}
                                              style={val > 0 ? { height: `${barPct}%` } : undefined}
                                            >
                                              <span className="admin-chart-val">{val}</span>
                                            </div>
                                          </div>
                                          <span className="admin-chart-lbl">{d.label}</span>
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
                            <h3 className="admin-card-title">Sức khỏe máy chủ và cơ sở dữ liệu</h3>
                            <span className={`admin-pill ${overview.systemHealth.maintenanceMode ? 'warning' : 'success'}`}>
                              {overview.systemHealth.maintenanceMode ? 'Đang bảo trì' : 'Vận hành ổn định'}
                            </span>
                          </div>

                          <div style={{ marginBottom: 14 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: 6 }}>
                              <span>Bộ nhớ JVM heap</span>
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
                              <span className="admin-health-k">Thời gian chạy (uptime)</span>
                              <span className="admin-health-v">{formatUptime(liveUptimeSeconds)}</span>
                            </div>
                            <div className="admin-health-item">
                              <span className="admin-health-k">Hệ điều hành và CPU</span>
                              <span className="admin-health-v">
                                {overview.systemHealth.osName} · {overview.systemHealth.availableProcessors} CPU
                                {overview.systemHealth.systemCpuLoadPercent >= 0 ? ` (${overview.systemHealth.systemCpuLoadPercent}%)` : ''}
                              </span>
                            </div>
                            <div className="admin-health-item">
                              <span className="admin-health-k">Java và máy chủ ({overview.systemHealth.hostName})</span>
                              <span className="admin-health-v">
                                Java {overview.systemHealth.javaVersion} · Profile: {overview.systemHealth.activeProfile}
                              </span>
                            </div>
                            <div className="admin-health-item">
                              <span className="admin-health-k">RAM vật lý và ổ đĩa trống</span>
                              <span className="admin-health-v">
                                {overview.systemHealth.systemTotalMemoryMb > 0
                                  ? `RAM trống ${overview.systemHealth.systemFreeMemoryMb}/${overview.systemHealth.systemTotalMemoryMb} MB · `
                                  : ''}
                                Đĩa trống {overview.systemHealth.diskUsableFormatted}/{overview.systemHealth.diskTotalFormatted}
                              </span>
                            </div>
                            <div className="admin-health-item">
                              <span className="admin-health-k">PostgreSQL ({overview.systemHealth.databaseHost})</span>
                              <span className="admin-health-v">{overview.systemHealth.databaseVersion}</span>
                            </div>
                            <div className="admin-health-item">
                              <span className="admin-health-k">Kết nối DB, dung lượng và múi giờ</span>
                              <span className="admin-health-v">
                                {overview.systemHealth.activeDbConnections} conn · {overview.systemHealth.databaseSizeFormatted} · {overview.systemHealth.serverTimezone}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="admin-card">
                        <div className="admin-card-head">
                          <h3 className="admin-card-title">Hoạt động hệ thống gần đây</h3>
                          <button type="button" className="admin-btn sm" onClick={() => switchSection('logs')}>
                            Xem toàn bộ nhật ký →
                          </button>
                        </div>
                        <div className="admin-table-wrap">
                          <table className="admin-table">
                            <thead>
                              <tr>
                                <th className="col-center">Thời gian</th>
                                <th>Tài khoản</th>
                                <th className="col-center">Phân hệ</th>
                                <th>Mô tả</th>
                                <th className="col-center">IP / Thiết bị</th>
                                <th className="col-center">Trạng thái</th>
                              </tr>
                            </thead>
                            <tbody>
                              {overview.recentActivities.length === 0 ? (
                                <tr>
                                  <td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-3)' }}>
                                    Chưa có nhật ký hoạt động nào được ghi nhận.
                                  </td>
                                </tr>
                              ) : (
                                overview.recentActivities.map((item) => (
                                  <tr key={item.id}>
                                    <td className="col-center" style={{ whiteSpace: 'nowrap', fontSize: '0.78rem' }}>
                                      {formatDateTimeVi(item.createdAt)}
                                    </td>
                                    <td>
                                      <div style={{ fontWeight: 600 }}>{item.userEmail || 'Hệ thống'}</div>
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
                                        {item.status}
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
                            <span className="admin-kpi-label">Tổng số tài khoản</span>
                            <div className="admin-kpi-value">{usersData.totalAll}</div>
                          </div>
                        </div>
                        <div className="admin-kpi-card">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">Đang hoạt động</span>
                            <div className="admin-kpi-value" style={{ color: 'var(--success)' }}>{usersData.activeCount}</div>
                          </div>
                        </div>
                        <div className="admin-kpi-card">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">Đang bị khóa</span>
                            <div className="admin-kpi-value" style={{ color: usersData.lockedCount > 0 ? 'var(--danger)' : 'var(--text)' }}>
                              {usersData.lockedCount}
                            </div>
                          </div>
                        </div>
                        <div className="admin-kpi-card">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">Quản trị viên (Admin)</span>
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
                              placeholder="Tìm theo họ tên, email hoặc số điện thoại..."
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
                            aria-label="Lọc trạng thái tài khoản"
                          >
                            <option value="ALL">Tất cả trạng thái</option>
                            <option value="ACTIVE">Đang hoạt động</option>
                            <option value="LOCKED">Đã khóa</option>
                          </HoverSelect>
                          <HoverSelect
                            className="admin-select"
                            value={userRoleFilter}
                            onChange={(e) => {
                              setUserRoleFilter(e.target.value);
                              setUserPage(0);
                            }}
                            aria-label="Lọc vai trò tài khoản"
                          >
                            <option value="ALL">Tất cả vai trò</option>
                            <option value="ADMIN">Quản trị viên</option>
                            <option value="USER">Người dùng</option>
                          </HoverSelect>
                          <HoverSelect
                            className="admin-select"
                            value={userProviderFilter}
                            onChange={(e) => {
                              setUserProviderFilter(e.target.value);
                              setUserPage(0);
                            }}
                            aria-label="Lọc nguồn đăng nhập"
                          >
                            <option value="ALL">Mọi nguồn đăng nhập</option>
                            <option value="LOCAL">Tài khoản nội bộ</option>
                            <option value="GOOGLE">Tài khoản Google</option>
                          </HoverSelect>
                        </div>

                        <button
                          type="button"
                          className="admin-btn primary"
                          onClick={() => setIsCreateUserOpen(true)}
                        >
                          <UserPlus size={15} />
                          <span>Tạo tài khoản</span>
                        </button>
                      </div>

                      {!usersData ? (
                        <div className="admin-loading-box">
                          <Loader2 size={20} className="animate-spin" />
                          <span>Đang tải danh sách tài khoản...</span>
                        </div>
                      ) : (
                        <>
                          <div className="admin-table-wrap">
                            <table className="admin-table">
                              <thead>
                                <tr>
                                  <th>Tài khoản</th>
                                  <th className="col-center">Nguồn</th>
                                  <th className="col-center">Vai trò</th>
                                  <th className="col-center">Sử dụng dữ liệu</th>
                                  <th className="col-center">Trạng thái</th>
                                  <th className="col-center">Hoạt động cuối</th>
                                  <th className="col-center">Hành động</th>
                                </tr>
                              </thead>
                              <tbody>
                                {usersData.items.length === 0 ? (
                                  <tr>
                                    <td colSpan={7} style={{ textAlign: 'center', color: 'var(--text-3)' }}>
                                      Không tìm thấy tài khoản phù hợp.
                                    </td>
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
                                                {isSelf && <span className="admin-pill info">Bạn</span>}
                                              </div>
                                              <div style={{ fontSize: '0.76rem', color: 'var(--text-3)' }}>
                                                {u.email} {u.emailVerified ? '· Đã xác minh' : ''}
                                              </div>
                                            </div>
                                          </div>
                                        </td>
                                        <td className="col-center">
                                          <span className="admin-pill neutral">{u.authProvider || 'LOCAL'}</span>
                                        </td>
                                        <td className="col-center">
                                          <span className={`admin-pill ${u.admin ? 'primary' : 'neutral'}`}>
                                            {u.admin ? 'Quản trị viên' : 'Người dùng'}
                                          </span>
                                        </td>
                                        <td className="col-center" style={{ fontSize: '0.78rem', color: 'var(--text-2)' }}>
                                          <div>{u.taskCount} việc · {u.workspaceCount} không gian</div>
                                          <div style={{ color: 'var(--text-3)' }}>{u.activeSessionCount} phiên · {u.aiRequestCount} lượt AI</div>
                                        </td>
                                        <td className="col-center">
                                          <span className={`admin-pill ${u.active ? 'success' : 'danger'}`}>
                                            {u.active ? 'Hoạt động' : 'Đã khóa'}
                                          </span>
                                        </td>
                                        <td className="col-center" style={{ fontSize: '0.76rem', color: 'var(--text-3)', whiteSpace: 'nowrap' }}>
                                          {formatDateTimeVi(u.lastActiveAt || u.updatedAt || u.createdAt)}
                                        </td>
                                        <td className="col-center">
                                          <div className="admin-row-actions">
                                            <button
                                              type="button"
                                              className="admin-icon-btn"
                                              title="Xem chi tiết tài khoản"
                                              onClick={() => void handleOpenUserDetail(u.id)}
                                            >
                                              <Eye size={14} />
                                            </button>
                                            <button
                                              type="button"
                                              className="admin-icon-btn"
                                              disabled={isSelf}
                                              title={isSelf ? 'Không thể tự khóa tài khoản của bạn' : (u.active ? 'Khóa tài khoản' : 'Mở khóa tài khoản')}
                                              onClick={() => handleToggleLockUser(u)}
                                            >
                                              {u.active ? <Lock size={14} /> : <Unlock size={14} />}
                                            </button>
                                            <button
                                              type="button"
                                              className="admin-icon-btn"
                                              disabled={isSelf && u.admin}
                                              title={isSelf ? 'Không thể tự hạ quyền của bạn' : (u.admin ? 'Thu hồi quyền quản trị viên' : 'Cấp quyền quản trị viên')}
                                              onClick={() => handleToggleAdminRole(u)}
                                            >
                                              <Shield size={14} />
                                            </button>
                                            <button
                                              type="button"
                                              className="admin-icon-btn"
                                              title="Thu hồi phiên đăng nhập"
                                              onClick={() => handleRevokeSessions(u)}
                                            >
                                              <LogOut size={14} />
                                            </button>
                                            <button
                                              type="button"
                                              className="admin-icon-btn danger"
                                              disabled={isSelf}
                                              title={isSelf ? 'Không thể tự xóa tài khoản của bạn' : 'Xóa tài khoản'}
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
                            <span>
                              Hiển thị {usersData.items.length} / {usersData.totalElements} tài khoản (Trang {usersData.page + 1}/{usersData.totalPages})
                            </span>
                            <div style={{ display: 'flex', gap: 8 }}>
                              <button
                                type="button"
                                className="admin-btn sm"
                                disabled={userPage <= 0}
                                onClick={() => setUserPage((p) => Math.max(0, p - 1))}
                              >
                                Trang trước
                              </button>
                              <button
                                type="button"
                                className="admin-btn sm"
                                disabled={userPage + 1 >= usersData.totalPages}
                                onClick={() => setUserPage((p) => p + 1)}
                              >
                                Trang sau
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
                            <span className="admin-kpi-label">Tổng bản ghi nhật ký</span>
                            <div className="admin-kpi-value">{logsData.totalElements}</div>
                          </div>
                        </div>
                        <div className="admin-kpi-card">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">Hoạt động trong 24 giờ</span>
                            <div className="admin-kpi-value" style={{ color: 'var(--primary)' }}>{logsData.last24hCount}</div>
                          </div>
                        </div>
                        <div className="admin-kpi-card">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">Lỗi hoặc thất bại 24 giờ</span>
                            <div className="admin-kpi-value" style={{ color: logsData.failedLast24hCount > 0 ? 'var(--danger)' : 'var(--success)' }}>
                              {logsData.failedLast24hCount}
                            </div>
                          </div>
                        </div>
                        <div className="admin-kpi-card is-stacked">
                          <span className="admin-kpi-label">Công cụ dọn dẹp và xuất dữ liệu</span>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
                            <button
                              type="button"
                              className="admin-btn sm"
                              onClick={handleExportLogsJson}
                              disabled={!logsData.items.length}
                            >
                              <Download size={13} />
                              <span>Xuất JSON</span>
                            </button>
                            <button
                              type="button"
                              className="admin-btn sm danger"
                              onClick={() =>
                                setConfirmState({
                                  title: 'Dọn dẹp nhật ký cũ',
                                  message: 'Xóa toàn bộ các bản ghi nhật ký hoạt động cũ hơn 30 ngày khỏi cơ sở dữ liệu?',
                                  confirmLabel: 'Dọn dẹp >30 ngày',
                                  danger: true,
                                  onConfirm: async () => {
                                    const res = await adminService.purgeActivityLogs(30);
                                    onShowToast?.(res.message);
                                    await loadLogs();
                                  },
                                })
                              }
                            >
                              <Eraser size={13} />
                              <span>Xóa &gt; 30 ngày</span>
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
                              placeholder="Tìm theo email, hành động, đường dẫn API hoặc mô tả..."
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
                            aria-label="Lọc phân hệ nhật ký"
                          >
                            <option value="">Tất cả phân hệ</option>
                            <option value="AUTH">AUTH (Đăng nhập/Bảo mật)</option>
                            <option value="ADMIN">ADMIN (Quản trị)</option>
                            <option value="TASKS">TASKS (Công việc/Lịch)</option>
                            <option value="NOTES">NOTES (Ghi chú)</option>
                            <option value="TEAM">TEAM (Không gian nhóm)</option>
                            <option value="WORKSPACES">WORKSPACES</option>
                            <option value="AI">AI (Trợ lý AI)</option>
                            <option value="MEDIA">MEDIA</option>
                            <option value="SETTINGS">SETTINGS</option>
                            <option value="SYSTEM">SYSTEM</option>
                          </HoverSelect>
                          <HoverSelect
                            className="admin-select"
                            value={logStatus}
                            onChange={(e) => {
                              setLogStatus(e.target.value);
                              setLogPage(0);
                            }}
                            aria-label="Lọc trạng thái nhật ký"
                          >
                            <option value="">Tất cả trạng thái</option>
                            <option value="SUCCESS">Thành công (SUCCESS)</option>
                            <option value="FAILED">Thất bại (FAILED)</option>
                          </HoverSelect>
                          <input
                            type="date"
                            className="admin-input"
                            value={logFromDate}
                            onChange={(e) => {
                              setLogFromDate(e.target.value);
                              setLogPage(0);
                            }}
                            title="Từ ngày"
                          />
                          <input
                            type="date"
                            className="admin-input"
                            value={logToDate}
                            onChange={(e) => {
                              setLogToDate(e.target.value);
                              setLogPage(0);
                            }}
                            title="Đến ngày"
                          />
                        </div>
                      </div>

                      {!logsData ? (
                        <div className="admin-loading-box">
                          <Loader2 size={20} className="animate-spin" />
                          <span>Đang tải nhật ký hoạt động...</span>
                        </div>
                      ) : (
                        <>
                          <div className="admin-table-wrap">
                            <table className="admin-table">
                              <thead>
                                <tr>
                                  <th className="col-center">Thời gian</th>
                                  <th>Người thực hiện</th>
                                  <th>Phân hệ và hành động</th>
                                  <th>Mô tả</th>
                                  <th className="col-center">IP / Thiết bị</th>
                                  <th className="col-center">Trạng thái</th>
                                  <th className="col-center">Thao tác</th>
                                </tr>
                              </thead>
                              <tbody>
                                {logsData.items.length === 0 ? (
                                  <tr>
                                    <td colSpan={7} style={{ textAlign: 'center', color: 'var(--text-3)' }}>
                                      Không có bản ghi nhật ký phù hợp bộ lọc.
                                    </td>
                                  </tr>
                                ) : (
                                  logsData.items.map((logItem) => (
                                    <tr key={logItem.id}>
                                      <td className="col-center" style={{ whiteSpace: 'nowrap', fontSize: '0.76rem' }}>
                                        {formatDateTimeVi(logItem.createdAt)}
                                      </td>
                                      <td>
                                        <div style={{ fontWeight: 600 }}>{logItem.userEmail || 'Ẩn danh'}</div>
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
                                      <td style={{ maxWidth: 320 }}>{logItem.description}</td>
                                      <td className="col-center" style={{ fontSize: '0.75rem', color: 'var(--text-3)' }}>
                                        <div>{logItem.ipAddress || '—'}</div>
                                        <div>{logItem.deviceInfo || '—'}</div>
                                      </td>
                                      <td className="col-center">
                                        <span className={`admin-pill ${logItem.status === 'FAILED' ? 'danger' : 'success'}`}>
                                          {logItem.status}
                                        </span>
                                      </td>
                                      <td className="col-center">
                                        <div className="admin-row-actions">
                                          <button
                                            type="button"
                                            className="admin-icon-btn"
                                            title="Xem chi tiết nhật ký"
                                            onClick={() => setInspectLogItem(logItem)}
                                          >
                                            <Eye size={14} />
                                          </button>
                                          <button
                                            type="button"
                                            className="admin-icon-btn danger"
                                            title="Xóa bản ghi"
                                            onClick={() =>
                                              setConfirmState({
                                                title: 'Xóa bản ghi nhật ký',
                                                message: `Xóa bản ghi #${logItem.id} (${logItem.actionType})?`,
                                                confirmLabel: 'Xóa',
                                                danger: true,
                                                onConfirm: async () => {
                                                  await adminService.deleteActivityLog(logItem.id);
                                                  onShowToast?.('Đã xóa bản ghi nhật ký.');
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
                            <span>
                              Hiển thị {logsData.items.length} / {logsData.totalElements} bản ghi (Trang {logsData.page + 1}/{logsData.totalPages})
                            </span>
                            <div style={{ display: 'flex', gap: 8 }}>
                              <button
                                type="button"
                                className="admin-btn sm"
                                disabled={logPage <= 0}
                                onClick={() => setLogPage((p) => Math.max(0, p - 1))}
                              >
                                Trang trước
                              </button>
                              <button
                                type="button"
                                className="admin-btn sm"
                                disabled={logPage + 1 >= logsData.totalPages}
                                onClick={() => setLogPage((p) => p + 1)}
                              >
                                Trang sau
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
                      <span>Đang tải dữ liệu giám sát AI...</span>
                    </div>
                  ) : (
                    <>
                      <div className="admin-kpi-grid">
                        <div className="admin-kpi-card has-side">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">Tổng lượt gọi AI</span>
                            <div className="admin-kpi-value">{aiStats.totalRequests}</div>
                          </div>
                          <div className="admin-kpi-side">
                            <span className="admin-kpi-sub">24 giờ: {aiStats.requestsLast24h}</span>
                            <span className="admin-kpi-sub">7 ngày: {aiStats.requestsLast7Days}</span>
                          </div>
                        </div>
                        <div className="admin-kpi-card has-side">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">Tỉ lệ thành công</span>
                            <div className="admin-kpi-value" style={{ color: 'var(--success)' }}>{aiStats.successRate}%</div>
                          </div>
                          <div className="admin-kpi-side">
                            <span className="admin-pill success">{aiStats.successCount} thành công</span>
                            {aiStats.failedCount > 0 && <span className="admin-pill danger">{aiStats.failedCount} lỗi</span>}
                          </div>
                        </div>
                        <div className="admin-kpi-card has-side">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">Tổng token tiêu thụ</span>
                            <div className="admin-kpi-value">{aiStats.totalTokens.toLocaleString('vi-VN')}</div>
                          </div>
                          <div className="admin-kpi-side">
                            <span className="admin-kpi-sub">TB {aiStats.avgTokensPerRequest}</span>
                            <span className="admin-kpi-sub">token / lượt</span>
                          </div>
                        </div>
                        <div className="admin-kpi-card has-side">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">Độ trễ trung bình</span>
                            <div className="admin-kpi-value">{aiStats.avgExecutionMs} ms</div>
                          </div>
                          <div className="admin-kpi-side">
                            <span className={`admin-pill ${aiStats.aiEnabled ? 'success' : 'danger'}`}>
                              {aiStats.aiEnabled ? 'AI đang bật' : 'AI đang tắt'}
                            </span>
                            <span className="admin-kpi-sub">
                              {aiStats.aiDailyLimitPerUser > 0 ? `${aiStats.aiDailyLimitPerUser} lượt/ngày` : 'Không giới hạn'}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="admin-equal-two-col">
                        <div className="admin-card">
                          <div className="admin-card-head">
                            <h3 className="admin-card-title">Phân bổ theo tính năng AI</h3>
                          </div>
                          {aiStats.byActionType.length === 0 ? (
                            <div style={{ color: 'var(--text-3)', fontSize: '0.84rem' }}>Chưa có dữ liệu AI.</div>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                              {aiStats.byActionType.map((b) => {
                                const pct = Math.max(4, Math.round((b.count / Math.max(1, aiStats.totalRequests)) * 100));
                                return (
                                  <div key={b.actionType}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: 4 }}>
                                      <strong>{b.actionType}</strong>
                                      <span style={{ color: 'var(--text-3)' }}>
                                        {b.count} lượt · {b.totalTokens.toLocaleString('vi-VN')} tokens · {b.avgExecutionMs} ms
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
                            <h3 className="admin-card-title">Top tài khoản sử dụng AI</h3>
                          </div>
                          <div className="admin-table-wrap">
                            <table className="admin-table">
                              <thead>
                                <tr>
                                  <th>Tài khoản</th>
                                  <th className="col-center">Lượt gọi</th>
                                  <th className="col-center">Token tiêu thụ</th>
                                </tr>
                              </thead>
                              <tbody>
                                {aiStats.topUsers.length === 0 ? (
                                  <tr><td colSpan={3} style={{ textAlign: 'center', color: 'var(--text-3)' }}>Chưa có dữ liệu.</td></tr>
                                ) : (
                                  aiStats.topUsers.map((tu) => (
                                    <tr key={tu.userId}>
                                      <td>
                                        <div style={{ fontWeight: 600 }}>{tu.fullName}</div>
                                        <div style={{ fontSize: '0.74rem', color: 'var(--text-3)' }}>{tu.email}</div>
                                      </td>
                                      <td className="col-center"><strong>{tu.requestCount}</strong></td>
                                      <td className="col-center">{tu.totalTokens.toLocaleString('vi-VN')}</td>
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
                          <h3 className="admin-card-title">Nhật ký truy vấn và phản hồi AI</h3>
                          {aiLogs && (
                            <span className="admin-card-meta">{aiLogs.totalElements} bản ghi</span>
                          )}
                        </div>

                        <div className="admin-toolbar admin-toolbar-row">
                          <div className="admin-search-box">
                            <Search size={14} />
                            <input
                              type="text"
                              className="admin-input"
                              placeholder="Tìm trong câu lệnh đầu vào..."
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
                            aria-label="Lọc loại tác vụ AI"
                          >
                            <option value="">Tất cả tác vụ</option>
                            <option value="NATURAL_PARSING">NATURAL_PARSING</option>
                            <option value="AUTO_SCHEDULE">AUTO_SCHEDULE</option>
                            <option value="TASK_BREAKDOWN">TASK_BREAKDOWN</option>
                            <option value="SCHEDULE_IMPORT">SCHEDULE_IMPORT</option>
                            <option value="NOTE_SUMMARY">NOTE_SUMMARY</option>
                            <option value="TEAM_ASSIST">TEAM_ASSIST</option>
                          </HoverSelect>
                          <HoverSelect
                            className="admin-select"
                            value={aiStatusFilter}
                            onChange={(e) => {
                              setAiStatusFilter(e.target.value);
                              setAiLogPage(0);
                            }}
                            aria-label="Lọc trạng thái AI"
                          >
                            <option value="">Tất cả trạng thái</option>
                            <option value="SUCCESS">Thành công (SUCCESS)</option>
                            <option value="FAILED">Thất bại (FAILED)</option>
                          </HoverSelect>
                        </div>

                        {aiLogs && (
                          <>
                            <div className="admin-table-wrap">
                              <table className="admin-table">
                                <thead>
                                  <tr>
                                    <th className="col-center">Thời gian</th>
                                    <th>Người dùng</th>
                                    <th className="col-center">Loại tác vụ</th>
                                    <th>Câu lệnh đầu vào</th>
                                    <th className="col-center">Token và độ trễ</th>
                                    <th className="col-center">Trạng thái</th>
                                    <th className="col-center">Chi tiết</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {aiLogs.items.length === 0 ? (
                                    <tr><td colSpan={7} style={{ textAlign: 'center', color: 'var(--text-3)' }}>Không có nhật ký AI phù hợp.</td></tr>
                                  ) : (
                                    aiLogs.items.map((item) => (
                                      <tr key={item.id}>
                                        <td className="col-center" style={{ whiteSpace: 'nowrap', fontSize: '0.75rem' }}>
                                          {formatDateTimeVi(item.createdAt)}
                                        </td>
                                        <td>
                                          <div style={{ fontWeight: 600 }}>{item.userFullName}</div>
                                          <div style={{ fontSize: '0.74rem', color: 'var(--text-3)' }}>{item.userEmail}</div>
                                        </td>
                                        <td className="col-center"><span className="admin-pill primary">{item.actionType}</span></td>
                                        <td style={{ maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                          {item.promptInput}
                                        </td>
                                        <td className="col-center" style={{ fontSize: '0.78rem', whiteSpace: 'nowrap' }}>
                                          {item.tokenCount} tok · {item.executionTimeMs} ms
                                        </td>
                                        <td className="col-center">
                                          <span className={`admin-pill ${item.status === 'FAILED' ? 'danger' : 'success'}`}>
                                            {item.status}
                                          </span>
                                        </td>
                                        <td className="col-center">
                                          <div className="admin-row-actions">
                                            <button
                                              type="button"
                                              className="admin-icon-btn"
                                              title="Xem câu lệnh và phản hồi JSON"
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
                              <span>Trang {aiLogs.page + 1} / {aiLogs.totalPages} ({aiLogs.totalElements} bản ghi)</span>
                              <div style={{ display: 'flex', gap: 8 }}>
                                <button
                                  type="button"
                                  className="admin-btn sm"
                                  disabled={aiLogPage <= 0}
                                  onClick={() => setAiLogPage((p) => Math.max(0, p - 1))}
                                >
                                  Trang trước
                                </button>
                                <button
                                  type="button"
                                  className="admin-btn sm"
                                  disabled={aiLogPage + 1 >= aiLogs.totalPages}
                                  onClick={() => setAiLogPage((p) => p + 1)}
                                >
                                  Trang sau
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
                      <span>Đang phân tích dung lượng PostgreSQL và tệp tải lên...</span>
                    </div>
                  ) : (
                    <>
                      <div className="admin-kpi-grid">
                        <div className="admin-kpi-card has-side">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">Dung lượng PostgreSQL</span>
                            <div className="admin-kpi-value">{storageData.databaseSizeFormatted}</div>
                          </div>
                          <div className="admin-kpi-side">
                            <span className="admin-kpi-sub">{storageData.databaseName}</span>
                            <span className="admin-kpi-sub">{storageData.totalTables} bảng · {storageData.totalRows.toLocaleString('vi-VN')} dòng</span>
                          </div>
                        </div>

                        <div className="admin-kpi-card has-side">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">Lưu trữ tệp phương tiện</span>
                            <div className="admin-kpi-value">{storageData.uploadTotalFormatted}</div>
                          </div>
                          <div className="admin-kpi-side">
                            <span className="admin-kpi-sub">{storageData.uploadFileCount} tệp</span>
                            <span className="admin-kpi-sub">{storageData.avatarFileCount} đại diện · {storageData.backgroundFileCount} nền</span>
                          </div>
                        </div>

                        <div className="admin-kpi-card has-side">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">Tệp dư thừa trên đĩa</span>
                            <div className="admin-kpi-value" style={{ color: storageData.orphanFileCount > 0 ? 'var(--warning)' : 'var(--success)' }}>
                              {storageData.orphanFileCount} tệp
                            </div>
                          </div>
                          <div className="admin-kpi-side">
                            <span className="admin-kpi-sub">Chiếm {storageData.orphanSizeFormatted}</span>
                            <button
                              type="button"
                              className="admin-btn sm danger"
                              disabled={storageData.orphanFileCount === 0 || isCleaningStorage}
                              onClick={() =>
                                setConfirmState({
                                  title: 'Dọn dẹp tệp phương tiện dư thừa',
                                  message: `Xóa ${storageData.orphanFileCount} tệp (${storageData.orphanSizeFormatted}) không còn được tài khoản hoặc hình nền nào tham chiếu?`,
                                  confirmLabel: 'Dọn tệp dư thừa',
                                  danger: true,
                                  onConfirm: async () => {
                                    setIsCleaningStorage(true);
                                    try {
                                      const res = await adminService.cleanupOrphanFiles();
                                      onShowToast?.(`Đã xóa ${res.deletedFiles} tệp dư thừa, giải phóng ${res.reclaimedFormatted}.`);
                                      await loadStorage();
                                    } finally {
                                      setIsCleaningStorage(false);
                                    }
                                  },
                                })
                              }
                            >
                              Dọn tệp rác
                            </button>
                          </div>
                        </div>

                        <div className="admin-kpi-card has-side">
                          <div className="admin-kpi-main">
                            <span className="admin-kpi-label">Bản ghi xóa mềm / thu hồi</span>
                            <div className="admin-kpi-value">
                              {storageData.softDeletedNotesCount + storageData.softDeletedNotificationsCount + storageData.revokedSessionsCount}
                            </div>
                          </div>
                          <div className="admin-kpi-side">
                            <span className="admin-kpi-sub">{storageData.softDeletedNotesCount} note · {storageData.softDeletedNotificationsCount} tb · {storageData.revokedSessionsCount} phiên</span>
                            <button
                              type="button"
                              className="admin-btn sm danger"
                              disabled={
                                storageData.softDeletedNotesCount + storageData.softDeletedNotificationsCount + storageData.revokedSessionsCount === 0
                                || isCleaningStorage
                              }
                              onClick={() =>
                                setConfirmState({
                                  title: 'Dọn dẹp bản ghi rác trong cơ sở dữ liệu',
                                  message: 'Xóa vĩnh viễn các ghi chú đã xóa mềm, thông báo đã xóa và các phiên đăng nhập đã thu hồi?',
                                  confirmLabel: 'Dọn bản ghi rác',
                                  danger: true,
                                  onConfirm: async () => {
                                    setIsCleaningStorage(true);
                                    try {
                                      const res = await adminService.cleanupSoftDeletedRecords();
                                      onShowToast?.(`Đã dọn sạch ${res.totalDeleted} bản ghi rác khỏi PostgreSQL.`);
                                      await loadStorage();
                                    } finally {
                                      setIsCleaningStorage(false);
                                    }
                                  },
                                })
                              }
                            >
                              Dọn dữ liệu rác
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="admin-card">
                        <div className="admin-card-head">
                          <h3 className="admin-card-title">Chi tiết dung lượng từng bảng PostgreSQL</h3>
                          <span className="admin-card-meta">{storageData.databaseVersion}</span>
                        </div>
                        <div className="admin-table-wrap">
                          <table className="admin-table">
                            <thead>
                              <tr>
                                <th>Tên bảng</th>
                                <th>Mô tả dữ liệu</th>
                                <th className="col-center">Số bản ghi</th>
                                <th className="col-center">Dung lượng dữ liệu</th>
                                <th className="col-center">Chỉ mục</th>
                                <th className="col-center">Tổng dung lượng</th>
                                <th className="col-center">Tỷ trọng</th>
                              </tr>
                            </thead>
                            <tbody>
                              {storageData.tables.map((t) => (
                                <tr key={t.tableName}>
                                  <td><code>{t.tableName}</code></td>
                                  <td>{t.displayName}</td>
                                  <td className="col-center"><strong>{t.rowCount.toLocaleString('vi-VN')}</strong></td>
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
                            <h3 className="admin-card-title">Top tài khoản lưu trữ tệp phương tiện</h3>
                          </div>
                          <div className="admin-table-wrap">
                            <table className="admin-table">
                              <thead>
                                <tr>
                                  <th>Tài khoản</th>
                                  <th className="col-center">Số tệp</th>
                                  <th className="col-center">Dung lượng</th>
                                </tr>
                              </thead>
                              <tbody>
                                {storageData.topMediaUsers.length === 0 ? (
                                  <tr><td colSpan={3} style={{ textAlign: 'center', color: 'var(--text-3)' }}>Chưa có dữ liệu tải lên.</td></tr>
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
                            <h3 className="admin-card-title">Tệp phương tiện gần đây</h3>
                          </div>
                          <div className="admin-table-wrap">
                            <table className="admin-table">
                              <thead>
                                <tr>
                                  <th>Tệp và tài khoản</th>
                                  <th className="col-center">Loại</th>
                                  <th className="col-center">Kích thước / Đĩa</th>
                                  <th className="col-center">Xóa</th>
                                </tr>
                              </thead>
                              <tbody>
                                {storageData.recentMediaFiles.length === 0 ? (
                                  <tr><td colSpan={4} style={{ textAlign: 'center', color: 'var(--text-3)' }}>Không có tệp phương tiện.</td></tr>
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
                                          {m.fileExistsOnDisk ? 'Có tệp' : 'Thiếu tệp'}
                                        </span>
                                      </td>
                                      <td className="col-center">
                                        <div className="admin-row-actions">
                                          <button
                                            type="button"
                                            className="admin-icon-btn danger"
                                            title="Xóa bản ghi phương tiện"
                                            onClick={() =>
                                              setConfirmState({
                                                title: 'Xóa tệp phương tiện',
                                                message: `Xóa bản ghi "${m.fileName || m.url}"? Nếu không còn tham chiếu, tệp vật lý trên đĩa cũng sẽ bị xóa.`,
                                                confirmLabel: 'Xóa',
                                                danger: true,
                                                onConfirm: async () => {
                                                  await adminService.deleteMediaRecord(m.id);
                                                  onShowToast?.('Đã xóa bản ghi phương tiện.');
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
                        <h3 className="admin-card-title">Soạn và gửi thông báo</h3>
                      </div>

                      <div className="admin-template-chips">
                        {BROADCAST_TEMPLATES.map((tpl) => (
                          <button
                            key={tpl.label}
                            type="button"
                            className="admin-template-chip"
                            onClick={() => {
                              setBroadcastForm((prev) => ({
                                ...prev,
                                type: tpl.type,
                                title: tpl.title,
                                message: tpl.message,
                              }));
                              onShowToast?.(`Đã điền mẫu "${tpl.label}".`);
                            }}
                          >
                            {tpl.label}
                          </button>
                        ))}
                      </div>

                      <form onSubmit={handleSendBroadcast}>
                        <div className="admin-equal-two-col">
                          <div className="admin-field" style={{ marginTop: 0 }}>
                            <label>Phân loại thông báo</label>
                            <HoverSelect
                              className="admin-select form-select"
                              value={broadcastForm.type}
                              onChange={(e) => setBroadcastForm({ ...broadcastForm, type: e.target.value as typeof broadcastForm.type })}
                              aria-label="Phân loại thông báo"
                            >
                              <option value="system">Thông báo hệ thống</option>
                              <option value="alert">Cảnh báo / Bảo trì</option>
                              <option value="ai">Gợi ý tính năng</option>
                              <option value="reminder">Nhắc nhở chung</option>
                              <option value="success">Cập nhật phiên bản mới</option>
                            </HoverSelect>
                          </div>

                          <div className="admin-field" style={{ marginTop: 0 }}>
                            <label>Đối tượng nhận thông báo</label>
                            <HoverSelect
                              className="admin-select form-select"
                              value={broadcastForm.targetScope}
                              onChange={(e) => setBroadcastForm({
                                ...broadcastForm,
                                targetScope: e.target.value as typeof broadcastForm.targetScope,
                              })}
                              aria-label="Đối tượng nhận thông báo"
                            >
                              <option value="ALL_ACTIVE">Tất cả tài khoản đang hoạt động</option>
                              <option value="ALL_USERS">Toàn bộ tài khoản trong hệ thống</option>
                              <option value="ADMINS_ONLY">Chỉ tài khoản quản trị viên</option>
                              <option value="SPECIFIC_USER">Một tài khoản cụ thể</option>
                            </HoverSelect>
                          </div>
                        </div>

                        {broadcastForm.targetScope === 'SPECIFIC_USER' && (
                          <div className="admin-field">
                            <label>Chọn tài khoản nhận</label>
                            <HoverSelect
                              className="admin-select form-select"
                              value={broadcastForm.targetUserId}
                              onChange={(e) => setBroadcastForm({ ...broadcastForm, targetUserId: e.target.value })}
                              aria-label="Chọn tài khoản nhận"
                            >
                              <option value="">-- Chọn một tài khoản --</option>
                              {broadcastUsersList.map((u) => (
                                <option key={u.id} value={String(u.id)}>
                                  {u.fullName} ({u.email})
                                </option>
                              ))}
                            </HoverSelect>
                          </div>
                        )}

                        <div className="admin-field">
                          <label>Tiêu đề thông báo</label>
                          <input
                            type="text"
                            required
                            minLength={2}
                            maxLength={200}
                            className="admin-input"
                            placeholder="Ví dụ: Thông báo bảo trì hệ thống lúc 23:30..."
                            value={broadcastForm.title}
                            onChange={(e) => setBroadcastForm({ ...broadcastForm, title: e.target.value })}
                          />
                        </div>

                        <div className="admin-field">
                          <label>Nội dung thông báo</label>
                          <textarea
                            required
                            minLength={2}
                            maxLength={2000}
                            className="admin-textarea"
                            style={{ minHeight: 120 }}
                            placeholder="Nhập nội dung chi tiết gửi đến các tài khoản..."
                            value={broadcastForm.message}
                            onChange={(e) => setBroadcastForm({ ...broadcastForm, message: e.target.value })}
                          />
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
                          <button type="submit" className="admin-btn primary" disabled={isSendingBroadcast}>
                            {isSendingBroadcast ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
                            <span>Gửi thông báo ngay</span>
                          </button>
                        </div>
                      </form>
                    </div>

                    <div className="admin-card">
                      <div className="admin-card-head">
                        <h3 className="admin-card-title">Lịch sử thông báo đã phát</h3>
                      </div>

                      <div className="admin-table-wrap">
                        <table className="admin-table">
                          <thead>
                            <tr>
                              <th className="col-center">Thời gian</th>
                              <th>Nội dung thông báo</th>
                              <th className="col-center">Loại và phạm vi</th>
                              <th className="col-center">Số người nhận</th>
                            </tr>
                          </thead>
                          <tbody>
                            {broadcastHistory.length === 0 ? (
                              <tr>
                                <td colSpan={4} style={{ textAlign: 'center', color: 'var(--text-3)' }}>
                                  Chưa có thông báo hệ thống nào được phát.
                                </td>
                              </tr>
                            ) : (
                              broadcastHistory.map((item) => {
                                const badge = formatBroadcastTypeLabel(item.type);
                                return (
                                  <tr key={item.id}>
                                    <td className="col-center" style={{ whiteSpace: 'nowrap', fontSize: '0.75rem' }}>
                                      {formatDateTimeVi(item.sentAt)}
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
                                          {formatTargetScopeLabel(item.targetScope)}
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
                      <span>Đang tải cấu hình hệ thống...</span>
                    </div>
                  ) : (
                    <>
                      <div className="admin-card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <span className={`admin-pill ${isSettingsDirty ? 'warning' : 'success'}`}>
                            {isSettingsDirty ? 'Có thay đổi chưa lưu' : 'Đã đồng bộ PostgreSQL'}
                          </span>
                          {settingsDraft.updatedAt && (
                            <span style={{ fontSize: '0.78rem', color: 'var(--text-3)' }}>
                              Cập nhật gần nhất: {formatDateTimeVi(settingsDraft.updatedAt)}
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
                              onShowToast?.('Đã hoàn tác các thay đổi chưa lưu.');
                            }}
                          >
                            Hoàn tác
                          </button>
                          <button
                            type="button"
                            className="admin-btn primary"
                            disabled={!isSettingsDirty || isSavingSettings}
                            onClick={() => void handleSaveSystemSettings()}
                          >
                            {isSavingSettings ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                            <span>Lưu cài đặt hệ thống</span>
                          </button>
                        </div>
                      </div>

                      <div className="admin-settings-grid">
                        <div className="admin-card">
                          <div className="admin-card-head">
                            <h3 className="admin-card-title">Vận hành và bảo trì hệ thống</h3>
                          </div>

                          <div className="admin-field" style={{ marginTop: 0 }}>
                            <label>Tên hiển thị hệ thống</label>
                            <input
                              type="text"
                              className="admin-input"
                              value={settingsDraft.systemName}
                              onChange={(e) => setSettingsDraft({ ...settingsDraft, systemName: e.target.value })}
                            />
                          </div>

                          <div className="admin-setting-row">
                            <div className="admin-setting-info">
                              <span className="admin-setting-title">Chế độ bảo trì</span>
                              <span className="admin-setting-desc">
                                Người dùng thường tạm thời không thể đăng nhập; quản trị viên vẫn truy cập bình thường.
                              </span>
                            </div>
                            <button
                              type="button"
                              className={`admin-switch danger ${settingsDraft.maintenanceMode ? 'on' : ''}`}
                              aria-label="Chế độ bảo trì"
                              onClick={() => setSettingsDraft({ ...settingsDraft, maintenanceMode: !settingsDraft.maintenanceMode })}
                            />
                          </div>

                          <div className="admin-field">
                            <label>Thông báo hiển thị khi bảo trì</label>
                            <textarea
                              className="admin-textarea"
                              value={settingsDraft.maintenanceMessage}
                              onChange={(e) => setSettingsDraft({ ...settingsDraft, maintenanceMessage: e.target.value })}
                            />
                          </div>

                          <div className="admin-field">
                            <label>Thông báo biểu ngữ toàn hệ thống</label>
                            <input
                              type="text"
                              className="admin-input"
                              placeholder="Để trống nếu không hiển thị biểu ngữ thông báo..."
                              value={settingsDraft.globalAnnouncement}
                              onChange={(e) => setSettingsDraft({ ...settingsDraft, globalAnnouncement: e.target.value })}
                            />
                          </div>
                        </div>

                        <div className="admin-card">
                          <div className="admin-card-head">
                            <h3 className="admin-card-title">Đăng ký, xác thực và phiên</h3>
                          </div>

                          <div className="admin-setting-row">
                            <div className="admin-setting-info">
                              <span className="admin-setting-title">Cho phép đăng ký tài khoản mới</span>
                              <span className="admin-setting-desc">Bật hoặc tắt cổng đăng ký tài khoản tại màn hình đăng nhập.</span>
                            </div>
                            <button
                              type="button"
                              className={`admin-switch ${settingsDraft.allowRegistration ? 'on' : ''}`}
                              aria-label="Cho phép đăng ký"
                              onClick={() => setSettingsDraft({ ...settingsDraft, allowRegistration: !settingsDraft.allowRegistration })}
                            />
                          </div>

                          <div className="admin-setting-row">
                            <div className="admin-setting-info">
                              <span className="admin-setting-title">Cho phép đăng nhập Google</span>
                              <span className="admin-setting-desc">Cho phép người dùng đăng nhập nhanh bằng tài khoản Google.</span>
                            </div>
                            <button
                              type="button"
                              className={`admin-switch ${settingsDraft.allowGoogleLogin ? 'on' : ''}`}
                              aria-label="Cho phép đăng nhập Google"
                              onClick={() => setSettingsDraft({ ...settingsDraft, allowGoogleLogin: !settingsDraft.allowGoogleLogin })}
                            />
                          </div>

                          <div className="admin-setting-row">
                            <div className="admin-setting-info">
                              <span className="admin-setting-title">Yêu cầu xác minh email OTP</span>
                              <span className="admin-setting-desc">Bắt buộc xác thực email để dùng thông báo tổng hợp công việc qua email.</span>
                            </div>
                            <button
                              type="button"
                              className={`admin-switch ${settingsDraft.requireEmailVerification ? 'on' : ''}`}
                              aria-label="Yêu cầu xác minh email OTP"
                              onClick={() => setSettingsDraft({ ...settingsDraft, requireEmailVerification: !settingsDraft.requireEmailVerification })}
                            />
                          </div>

                          <div className="admin-field">
                            <label>Số phiên đăng nhập tối đa mỗi tài khoản</label>
                            <input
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
                            <h3 className="admin-card-title">Quản trị trợ lý AI toàn cục</h3>
                          </div>

                          <div className="admin-setting-row">
                            <div className="admin-setting-info">
                              <span className="admin-setting-title">Bật tính năng Gemini AI toàn hệ thống</span>
                              <span className="admin-setting-desc">Cho phép người dùng gọi lập lịch tự động, phân rã việc và tóm tắt ghi chú.</span>
                            </div>
                            <button
                              type="button"
                              className={`admin-switch ${settingsDraft.aiEnabled ? 'on' : ''}`}
                              aria-label="Bật tính năng AI"
                              onClick={() => setSettingsDraft({ ...settingsDraft, aiEnabled: !settingsDraft.aiEnabled })}
                            />
                          </div>

                          <div className="admin-setting-row">
                            <div className="admin-setting-info">
                              <span className="admin-setting-title">Bật tầng dự phòng Groq API</span>
                              <span className="admin-setting-desc">Tự động chuyển sang Groq khi các model Gemini quá tải hoặc hết hạn mức.</span>
                            </div>
                            <button
                              type="button"
                              className={`admin-switch ${settingsDraft.groqFallbackEnabled ? 'on' : ''}`}
                              aria-label="Bật tầng dự phòng Groq"
                              onClick={() => setSettingsDraft({ ...settingsDraft, groqFallbackEnabled: !settingsDraft.groqFallbackEnabled })}
                            />
                          </div>

                          <div className="admin-equal-two-col" style={{ marginTop: 10 }}>
                            <div className="admin-field" style={{ marginTop: 0 }}>
                              <label>Giới hạn lượt AI / người / ngày (0 = không giới hạn)</label>
                              <input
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
                              <label>Giới hạn RPM nội bộ mỗi model</label>
                              <input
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
                            <h3 className="admin-card-title">Lưu trữ, thông báo và biến môi trường</h3>
                          </div>

                          <div className="admin-setting-row">
                            <div className="admin-setting-info">
                              <span className="admin-setting-title">Bật email hệ thống (OTP &amp; Tổng hợp công việc)</span>
                              <span className="admin-setting-desc">Điều phối tính năng gửi email OTP và tổng hợp công việc qua Gmail SMTP.</span>
                            </div>
                            <button
                              type="button"
                              className={`admin-switch ${settingsDraft.systemEmailEnabled ? 'on' : ''}`}
                              aria-label="Bật email hệ thống"
                              onClick={() => setSettingsDraft({ ...settingsDraft, systemEmailEnabled: !settingsDraft.systemEmailEnabled })}
                            />
                          </div>

                          <div className="admin-setting-row">
                            <div className="admin-setting-info">
                              <span className="admin-setting-title">Động cơ thông báo thông minh nền</span>
                              <span className="admin-setting-desc">Quét định kỳ công việc sắp đến hạn và quá hạn để đẩy thông báo.</span>
                            </div>
                            <button
                              type="button"
                              className={`admin-switch ${settingsDraft.autoNotificationEnabled ? 'on' : ''}`}
                              aria-label="Động cơ thông báo nền"
                              onClick={() => setSettingsDraft({ ...settingsDraft, autoNotificationEnabled: !settingsDraft.autoNotificationEnabled })}
                            />
                          </div>

                          <div className="admin-equal-two-col" style={{ marginTop: 10, marginBottom: 14 }}>
                            <div className="admin-field" style={{ marginTop: 0 }}>
                              <label>Dung lượng tải lên tối đa (MB)</label>
                              <input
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
                              <label>Số ngày lưu nhật ký hoạt động</label>
                              <input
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
                              <span className="admin-health-k">Khóa API Gemini</span>
                              <span className="admin-health-v">{settingsDraft.environmentStatus.geminiKeyMask}</span>
                            </div>
                            <div className="admin-health-item">
                              <span className="admin-health-k">Khóa API Groq</span>
                              <span className="admin-health-v">{settingsDraft.environmentStatus.groqKeyMask}</span>
                            </div>
                            <div className="admin-health-item">
                              <span className="admin-health-k">Gmail SMTP</span>
                              <span className="admin-health-v">
                                {settingsDraft.environmentStatus.smtpConfigured
                                  ? settingsDraft.environmentStatus.smtpUser
                                  : 'Chưa cấu hình mật khẩu ứng dụng'}
                              </span>
                            </div>
                            <div className="admin-health-item">
                              <span className="admin-health-k">Google OAuth và hệ thống</span>
                              <span className="admin-health-v">
                                {settingsDraft.environmentStatus.googleOAuthConfigured ? 'OAuth sẵn sàng' : 'Chưa cấu hình'} · {settingsDraft.environmentStatus.timezone}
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
          onClick={() => !isLoadingUserDetail && setSelectedUserDetail(null)}
        >
          <div
            className={`admin-modal ${isClosingUserDetail ? 'is-closing' : ''}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="admin-modal-head">
              <h3 className="admin-modal-title">Chi tiết tài khoản người dùng</h3>
              <button type="button" className="admin-icon-btn" onClick={() => setSelectedUserDetail(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="admin-modal-body">
              {isLoadingUserDetail || !cachedUserDetail ? (
                <div className="admin-loading-box"><Loader2 size={20} className="animate-spin" /> Đang tải...</div>
              ) : (
                <>
                  <div className="admin-health-grid">
                    <div className="admin-health-item">
                      <span className="admin-health-k">Họ tên và email</span>
                      <span className="admin-health-v">{cachedUserDetail.summary.fullName} · {cachedUserDetail.summary.email}</span>
                    </div>
                    <div className="admin-health-item">
                      <span className="admin-health-k">Vai trò và trạng thái</span>
                      <span className="admin-health-v">
                        {cachedUserDetail.summary.admin ? 'Quản trị viên' : 'Người dùng'} · {cachedUserDetail.summary.active ? 'Hoạt động' : 'Đã khóa'}
                      </span>
                    </div>
                    <div className="admin-health-item">
                      <span className="admin-health-k">Dữ liệu sở hữu</span>
                      <span className="admin-health-v">
                        {cachedUserDetail.summary.taskCount} công việc · {cachedUserDetail.noteCount} ghi chú · {cachedUserDetail.summary.workspaceCount} không gian
                      </span>
                    </div>
                    <div className="admin-health-item">
                      <span className="admin-health-k">Phương tiện và AI</span>
                      <span className="admin-health-v">
                        {cachedUserDetail.mediaCount} tệp ({cachedUserDetail.mediaSizeFormatted}) · {cachedUserDetail.summary.aiRequestCount} lượt AI
                      </span>
                    </div>
                  </div>

                  <div>
                    <strong style={{ fontSize: '0.84rem' }}>Phiên đăng nhập đang hoạt động ({cachedUserDetail.activeSessions.length})</strong>
                    <div className="admin-table-wrap" style={{ marginTop: 8 }}>
                      <table className="admin-table">
                        <thead>
                          <tr>
                            <th>Thiết bị</th>
                            <th className="col-center">IP</th>
                            <th className="col-center">Hoạt động cuối</th>
                          </tr>
                        </thead>
                        <tbody>
                          {cachedUserDetail.activeSessions.length === 0 ? (
                            <tr><td colSpan={3} style={{ textAlign: 'center', color: 'var(--text-3)' }}>Không có phiên đang mở.</td></tr>
                          ) : (
                            cachedUserDetail.activeSessions.map((s) => (
                              <tr key={s.id}>
                                <td>{s.deviceName} ({s.deviceType})</td>
                                <td className="col-center">{s.ipAddress}</td>
                                <td className="col-center">{formatDateTimeVi(s.lastActiveAt)}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div>
                    <strong style={{ fontSize: '0.84rem' }}>Hoạt động gần đây của tài khoản</strong>
                    <div className="admin-table-wrap" style={{ marginTop: 8 }}>
                      <table className="admin-table">
                        <thead>
                          <tr>
                            <th className="col-center">Thời gian</th>
                            <th className="col-center">Hành động</th>
                            <th>Mô tả</th>
                          </tr>
                        </thead>
                        <tbody>
                          {cachedUserDetail.recentActivities.length === 0 ? (
                            <tr><td colSpan={3} style={{ textAlign: 'center', color: 'var(--text-3)' }}>Chưa có nhật ký.</td></tr>
                          ) : (
                            cachedUserDetail.recentActivities.slice(0, 8).map((a) => (
                              <tr key={a.id}>
                                <td className="col-center" style={{ fontSize: '0.75rem', whiteSpace: 'nowrap' }}>{formatDateTimeVi(a.createdAt)}</td>
                                <td className="col-center"><span className="admin-pill neutral">{a.actionType}</span></td>
                                <td>{a.description}</td>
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
              <button type="button" className="admin-btn" onClick={() => setSelectedUserDetail(null)}>Đóng</button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ── Create User Modal ── */}
      {showCreateUserModal && typeof document !== 'undefined' && createPortal(
        <div
          className={`admin-modal-backdrop ${isClosingCreateUser ? 'is-closing' : ''}`}
          onClick={() => !isSubmittingUser && setIsCreateUserOpen(false)}
        >
          <div
            className={`admin-modal sm ${isClosingCreateUser ? 'is-closing' : ''}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="admin-modal-head">
              <h3 className="admin-modal-title">Tạo tài khoản mới</h3>
              <button type="button" className="admin-icon-btn" onClick={() => setIsCreateUserOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleCreateUserSubmit}>
              <div className="admin-modal-body">
                <div className="admin-field" style={{ marginTop: 0 }}>
                  <label>Họ và tên</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={100}
                    className="admin-input"
                    placeholder="Ví dụ: Nguyễn Văn A"
                    value={newUserForm.fullName}
                    onChange={(e) => setNewUserForm({ ...newUserForm, fullName: e.target.value })}
                  />
                </div>
                <div className="admin-field">
                  <label>Địa chỉ email</label>
                  <input
                    type="email"
                    required
                    className="admin-input"
                    placeholder="example@smarttask.ai"
                    value={newUserForm.email}
                    onChange={(e) => setNewUserForm({ ...newUserForm, email: e.target.value })}
                  />
                </div>
                <div className="admin-field">
                  <label>Mật khẩu (8 - 50 ký tự)</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    maxLength={50}
                    className="admin-input"
                    placeholder="Nhập mật khẩu khởi tạo"
                    value={newUserForm.password}
                    onChange={(e) => setNewUserForm({ ...newUserForm, password: e.target.value })}
                  />
                </div>
                <div className="admin-setting-row">
                  <div className="admin-setting-info">
                    <span className="admin-setting-title">Cấp quyền quản trị viên (ROLE_ADMIN)</span>
                    <span className="admin-setting-desc">Cho phép tài khoản này truy cập trang Admin Control.</span>
                  </div>
                  <button
                    type="button"
                    className={`admin-switch ${newUserForm.admin ? 'on' : ''}`}
                    onClick={() => setNewUserForm({ ...newUserForm, admin: !newUserForm.admin })}
                  />
                </div>
              </div>
              <div className="admin-modal-foot">
                <button type="button" className="admin-btn" onClick={() => setIsCreateUserOpen(false)}>Hủy</button>
                <button type="submit" className="admin-btn primary" disabled={isSubmittingUser}>
                  {isSubmittingUser ? <Loader2 size={14} className="animate-spin" /> : <UserPlus size={14} />}
                  <span>Tạo tài khoản</span>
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
          onClick={() => setInspectAiLog(null)}
        >
          <div
            className={`admin-modal ${isClosingInspectAi ? 'is-closing' : ''}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="admin-modal-head">
              <h3 className="admin-modal-title">Chi tiết yêu cầu AI #{cachedAiLog.id}</h3>
              <button type="button" className="admin-icon-btn" onClick={() => setInspectAiLog(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="admin-modal-body">
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <span className="admin-pill primary">{cachedAiLog.actionType}</span>
                <span className={`admin-pill ${cachedAiLog.status === 'FAILED' ? 'danger' : 'success'}`}>{cachedAiLog.status}</span>
                <span className="admin-pill neutral">{cachedAiLog.tokenCount} tokens</span>
                <span className="admin-pill neutral">{cachedAiLog.executionTimeMs} ms</span>
              </div>
              <div>
                <strong style={{ fontSize: '0.82rem' }}>Câu lệnh đầu vào:</strong>
                <pre className="admin-code-box" style={{ marginTop: 6 }}>{cachedAiLog.promptInput}</pre>
              </div>
              <div>
                <strong style={{ fontSize: '0.82rem' }}>Phản hồi JSON từ AI:</strong>
                <pre className="admin-code-box" style={{ marginTop: 6 }}>
                  {(() => {
                    if (!cachedAiLog.aiResponse) return '(Không có dữ liệu)';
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
              <button type="button" className="admin-btn" onClick={() => setInspectAiLog(null)}>Đóng</button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ── Inspect Activity Log Modal ── */}
      {showInspectLogModal && cachedLogItem && typeof document !== 'undefined' && createPortal(
        <div
          className={`admin-modal-backdrop ${isClosingInspectLog ? 'is-closing' : ''}`}
          onClick={() => setInspectLogItem(null)}
        >
          <div
            className={`admin-modal ${isClosingInspectLog ? 'is-closing' : ''}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="admin-modal-head">
              <h3 className="admin-modal-title">Chi tiết nhật ký #{cachedLogItem.id}</h3>
              <button type="button" className="admin-icon-btn" onClick={() => setInspectLogItem(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="admin-modal-body">
              <div className="admin-health-grid">
                <div className="admin-health-item">
                  <span className="admin-health-k">Người thực hiện</span>
                  <span className="admin-health-v">{cachedLogItem.userEmail || 'Hệ thống'} ({cachedLogItem.actorRole})</span>
                </div>
                <div className="admin-health-item">
                  <span className="admin-health-k">Thời gian</span>
                  <span className="admin-health-v">{formatDateTimeVi(cachedLogItem.createdAt)}</span>
                </div>
                <div className="admin-health-item">
                  <span className="admin-health-k">API và đường dẫn</span>
                  <span className="admin-health-v">{cachedLogItem.httpMethod} {cachedLogItem.endpoint}</span>
                </div>
                <div className="admin-health-item">
                  <span className="admin-health-k">IP và thiết bị</span>
                  <span className="admin-health-v">{cachedLogItem.ipAddress} · {cachedLogItem.deviceInfo}</span>
                </div>
              </div>
              <div>
                <strong style={{ fontSize: '0.82rem' }}>Mô tả thao tác:</strong>
                <p style={{ margin: '6px 0 0', fontSize: '0.88rem' }}>{cachedLogItem.description}</p>
              </div>
              {cachedLogItem.detailsJson && (
                <div>
                  <strong style={{ fontSize: '0.82rem' }}>Dữ liệu bổ sung (JSON):</strong>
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
              <button type="button" className="admin-btn" onClick={() => setInspectLogItem(null)}>Đóng</button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ── Confirm Modal ── */}
      {showConfirmModal && cachedConfirmState && typeof document !== 'undefined' && createPortal(
        <div
          className={`admin-modal-backdrop ${isClosingConfirm ? 'is-closing' : ''}`}
          onClick={() => !isConfirmBusy && setConfirmState(null)}
        >
          <div
            className={`admin-modal sm ${isClosingConfirm ? 'is-closing' : ''}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="admin-modal-head">
              <h3 className="admin-modal-title">{cachedConfirmState.title}</h3>
              <button type="button" className="admin-icon-btn" onClick={() => !isConfirmBusy && setConfirmState(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="admin-modal-body">
              <p style={{ margin: 0, lineHeight: 1.55 }}>{cachedConfirmState.message}</p>
            </div>
            <div className="admin-modal-foot">
              <button type="button" className="admin-btn" disabled={isConfirmBusy} onClick={() => setConfirmState(null)}>
                Hủy
              </button>
              <button
                type="button"
                className={`admin-btn ${cachedConfirmState.danger ? 'danger' : 'primary'}`}
                disabled={isConfirmBusy}
                onClick={() => void runConfirmAction()}
              >
                {isConfirmBusy && <Loader2 size={14} className="animate-spin" />}
                <span>{cachedConfirmState.confirmLabel}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
