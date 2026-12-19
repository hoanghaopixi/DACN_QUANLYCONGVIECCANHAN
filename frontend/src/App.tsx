import { useState, useEffect, useCallback, useMemo, useRef, lazy, Suspense, type ComponentType, type ComponentProps } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, X, AlertTriangle, Check, Users, Calendar, Clock, Loader2, Link2 } from 'lucide-react';
import Sidebar, { WorkspaceScope } from './components/Sidebar';
import TopBar from './components/TopBar';
import CalendarControls from './components/CalendarControls';
import WeeklyCalendar from './components/WeeklyCalendar';
import StatsBar from './components/StatsBar';
import AIAssistantPanel from './components/AIAssistantPanel';
import TaskModal from './components/TaskModal';
import type { TeamViewTab } from './components/TeamWorkspaceView';
import { BrandLogo } from './components/BrandLogo';
import GoogleAccountLinkModal from './components/GoogleAccountLinkModal';
import { realtimeService } from './services/realtimeService';

function createPreloadableComponent<T extends ComponentType<any>>(
  loader: () => Promise<{ default: T }>
) {
  let ResolvedComponent: T | null = null;
  let pendingPromise: Promise<void> | null = null;
  const LazyComponent = lazy(async () => {
    const mod = await loader();
    ResolvedComponent = mod.default;
    return mod;
  });

  const preload = (): Promise<void> | null => {
    if (ResolvedComponent) return null;
    if (!pendingPromise) {
      pendingPromise = loader()
        .then((mod) => {
          ResolvedComponent = mod.default;
        })
        .catch(() => {
          pendingPromise = null;
        });
    }
    return pendingPromise;
  };

  function PreloadableWrapper(props: ComponentProps<T>) {
    if (ResolvedComponent) {
      const SyncComponent = ResolvedComponent;
      return <SyncComponent {...props} />;
    }
    return <LazyComponent {...props} />;
  }

  return Object.assign(PreloadableWrapper, { preload });
}

const MonthCalendar = createPreloadableComponent(() => import('./components/MonthCalendar'));
const TasksView = createPreloadableComponent(() => import('./components/TasksView'));
const NotesView = createPreloadableComponent(() => import('./components/NotesView'));
const SettingsPage = createPreloadableComponent(() => import('./pages/settings/SettingsPage'));
const ProductivityDashboard = createPreloadableComponent(() => import('./components/ProductivityDashboard'));
const TeamWorkspaceView = createPreloadableComponent(() => import('./components/TeamWorkspaceView'));
const AdminControlDashboard = createPreloadableComponent(() => import('./components/AdminControlDashboard'));

function preloadRouteChunk(key: 'month' | 'tasks' | 'notes' | 'settings' | 'productivity' | 'team' | 'admin'): Promise<void> | null {
  switch (key) {
    case 'month':
      return MonthCalendar.preload();
    case 'tasks':
      return TasksView.preload();
    case 'notes':
      return NotesView.preload();
    case 'settings':
      return SettingsPage.preload();
    case 'productivity':
      return ProductivityDashboard.preload();
    case 'team':
      return TeamWorkspaceView.preload();
    case 'admin':
      return AdminControlDashboard.preload();
  }
}

const CategoryModal = lazy(() => import('./components/CategoryModal'));
const AuthPage = lazy(() => import('./pages/AuthPage'));
const AutoScheduleModal = lazy(() => import('./components/AutoScheduleModal'));
const ScheduleShareModal = lazy(() =>
  import('./components/ScheduleShareModal').then((m) => ({ default: m.ScheduleShareModal }))
);
const ScheduleInvitationsModal = lazy(() =>
  import('./components/ScheduleInvitationsModal').then((m) => ({ default: m.ScheduleInvitationsModal }))
);

import { taskService } from './services/taskService';
import { useWorkspaceTasks } from './hooks/useWorkspaceTasks';
import { categoryService } from './services/categoryService';
import { habitService } from './services/habitService';
import { authService, AuthResponse, isAdminUser } from './services/authService';
import { getSessionVersion } from './services/api';
import { adminService, PublicSystemStatus } from './services/adminService';
import { preferenceService } from './services/preferenceService';
import { locationService } from './services/locationService';
import { browserNotificationService } from './services/browserNotificationService';
import { WorkspaceItem } from './services/workspaceService';
import { teamWorkspaceService, TeamWorkspaceSummary, TeamJoinPreview } from './services/teamWorkspaceService';
import { scheduleShareService, ScheduleShareLinkPreview } from './services/scheduleShareService';
import { ViewMode, TimeBlock, Category, UserStats, TaskStatus } from './types';
import { matchesSearch } from './utils/vietnameseSearch';
import { buildByIdMap } from './utils/lookupMaps';
import { formatDateDDMMYYYY } from './utils/dateTimeFormat';
import { setStoredTimezone } from './utils/timezones';
import { useLanguage } from './i18n/LanguageContext';
import { isEnglishActive } from './i18n/locale';
import { runViewTransition } from './utils/viewTransition';
import { formatApiErrorMessage } from './utils/apiErrorHandler';
import { useSafeMediaBlob } from './utils/safeMedia';
import { useModalAnimation } from './hooks/useModalAnimation';

const viWeekdays = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const enWeekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const formatEnglishDate = (date: Date) => date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
// Resolve feedback at delivery time without restarting effects on language changes.
const trNow = (vi: string, en: string) => isEnglishActive() ? en : vi;

export default function App() {
  // Discard all account-bound React state (including unlocked items and pending
  // rollbacks) on expiry as well as manual logout, even for a remembered login.
  const [boundary, setBoundary] = useState({ key: 0, message: '' });
  const resetView = useCallback((message = '') => {
    realtimeService.stop();
    setBoundary((prev) => ({ key: prev.key + 1, message }));
  }, []);
  return <SessionApp key={boundary.key} initial={boundary.key === 0} message={boundary.message} resetView={resetView} />;
}

function SessionApp({ initial, message, resetView }: {
  initial: boolean;
  message: string;
  resetView: (message?: string) => void;
}) {
  const { t, isEnglish, setLanguage } = useLanguage();
  const tr = (vi: string, en: string) => isEnglish ? en : vi;
  // ── Theme State (Light / Dark) ──
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    return (localStorage.getItem('smarttask_theme') as 'light' | 'dark') || 'light';
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('smarttask_theme', theme);
  }, [theme]);

  const handleThemeChange = (newTheme: 'light' | 'dark') => {
    setTheme(newTheme);
    document.documentElement.setAttribute('data-theme', newTheme);
    localStorage.setItem('smarttask_theme', newTheme);
    if (currentUser) {
      preferenceService.updatePreferences({ theme: newTheme.toUpperCase() }).catch(() => {});
    }
  };

  const toggleTheme = () => {
    const nextTheme = theme === 'light' ? 'dark' : 'light';
    runViewTransition(() => handleThemeChange(nextTheme), 'theme');
  };

  // ── Current User State (Auth) ──
  const [currentUser, setCurrentUser] = useState<AuthResponse | null>(() => {
    return authService.getCurrentUser();
  });

  const sessionVersion = useMemo(() => getSessionVersion(), [currentUser?.token]);
  const endSession = useCallback((expired: boolean) => {
    if (expired) authService.clearLocalSession();
    else authService.logout();
    try {
      localStorage.removeItem('smarttask_auto_schedule');
      localStorage.removeItem('smarttask_workspace_scope');
      localStorage.removeItem('smarttask_settings_full');
    } catch {}
    locationService.clearCachedCoords();
    resetView(expired ? '' : trNow('Đã đăng xuất thành công.', 'Signed out successfully.'));
  }, [resetView]);

  useEffect(() => {
    const handleExpiredSession = () => endSession(true);
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== 'smarttask_current_user' && event.key !== null) return;
      if (sessionVersion !== getSessionVersion()) {
        resetView();
        return;
      }
      const active = authService.getCurrentUser();
      const activeEmail = active?.email?.trim().toLowerCase() ?? null;
      const currentEmail = currentUser?.email?.trim().toLowerCase() ?? null;
      if (activeEmail !== currentEmail) {
        resetView();
      } else {
        setCurrentUser(active);
      }
    };
    window.addEventListener('storage', handleStorage);
    window.addEventListener('smarttask:session-expired', handleExpiredSession);
    const handleUserUpdated = (e: Event) => {
      const updated = (e as CustomEvent<AuthResponse>).detail;
      if (updated && sessionVersion === getSessionVersion()) {
        setCurrentUser(updated);
      }
    };
    window.addEventListener('smarttask:user-updated', handleUserUpdated);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('smarttask:session-expired', handleExpiredSession);
      window.removeEventListener('smarttask:user-updated', handleUserUpdated);
    };
  }, [currentUser?.email, endSession, resetView, sessionVersion]);

  const [publicSystemStatus, setPublicSystemStatus] = useState<PublicSystemStatus | null>(null);
  const [dismissedAnnouncement, setDismissedAnnouncement] = useState<string>('');

  const loadPublicSystemStatus = useCallback(() => {
    adminService.getPublicStatus().then((st) => setPublicSystemStatus(st)).catch(() => {});
  }, []);

  useEffect(() => {
    loadPublicSystemStatus();
    window.addEventListener('smarttask:system-status-updated', loadPublicSystemStatus);
    return () => {
      window.removeEventListener('smarttask:system-status-updated', loadPublicSystemStatus);
    };
  }, [loadPublicSystemStatus]);

  // ── Custom Personalized Background State ──
  const [backgroundSettings, setBackgroundSettings] = useState<{
    backgroundUrl?: string;
    backgroundType?: 'NONE' | 'IMAGE' | 'VIDEO';
    overlayDarkness?: number;
  }>({
    backgroundUrl: '',
    backgroundType: 'NONE',
    overlayDarkness: 50,
  });

  const safeVideoBgUrl = useSafeMediaBlob(
    backgroundSettings.backgroundType === 'VIDEO' ? backgroundSettings.backgroundUrl : null,
    true
  );

  // Load preferences (including custom background, theme, language, timezone, location, OS notifications, AI rules) from PostgreSQL
  const syncPreferencesFromServer = useCallback(() => {
    if (!currentUser) return;
    preferenceService.getPreferences().then((pref) => {
      if (pref && sessionVersion === getSessionVersion()) {
        setBackgroundSettings({
          backgroundUrl: pref.backgroundUrl || '',
          backgroundType: (pref.backgroundType as any) || 'NONE',
          overlayDarkness: pref.overlayDarkness !== undefined ? pref.overlayDarkness : 50,
        });
        if (pref.theme) {
          const dbTheme = pref.theme.toLowerCase() === 'dark' ? 'dark' : 'light';
          setTheme(dbTheme);
          document.documentElement.setAttribute('data-theme', dbTheme);
          localStorage.setItem('smarttask_theme', dbTheme);
        }
        if (pref.language) {
          setLanguage(pref.language);
        }
        if (pref.timeZone) {
          setStoredTimezone(pref.timeZone);
        }
        locationService.hydrateFromPreferences(pref);
        browserNotificationService.savePrefSnapshot({
          enabled: pref.enableDeviceNotifications !== false,
          reminderMinutesBefore: pref.reminderMinutesBefore ?? 15,
          dndStartTime: pref.dndStartTime || '22:00',
          dndEndTime: pref.dndEndTime || '07:00',
        });
        if (pref.enableDeviceNotifications !== false && browserNotificationService.getPermission() === 'granted') {
          void browserNotificationService.ensureServiceWorker();
        }
        if (typeof pref.aiAlwaysAskBeforeChange === 'boolean') {
          const autoAdd = !pref.aiAlwaysAskBeforeChange;
          try {
            localStorage.setItem('smarttask_auto_schedule', String(autoAdd));
          } catch {}
          window.dispatchEvent(
            new CustomEvent('smarttask:ai-prefs-changed', {
              detail: { alwaysAskBeforeChange: pref.aiAlwaysAskBeforeChange },
            })
          );
        }
      }
    }).catch(() => {});
  }, [currentUser, setLanguage, sessionVersion]);

  useEffect(() => {
    syncPreferencesFromServer();
  }, [currentUser?.email, syncPreferencesFromServer]);

  // ── Active Workspace State (Personal & Team) ──
  const [activeWorkspace, setActiveWorkspace] = useState<WorkspaceItem | null>(null);
  const [workspaceScope, setWorkspaceScope] = useState<WorkspaceScope>(() => {
    try {
      return localStorage.getItem('smarttask_workspace_scope') === 'TEAM' ? 'TEAM' : 'PERSONAL';
    } catch {
      return 'PERSONAL';
    }
  });
  const [teamWorkspaces, setTeamWorkspaces] = useState<TeamWorkspaceSummary[]>([]);
  const [activeTeamWorkspace, setActiveTeamWorkspace] = useState<TeamWorkspaceSummary | null>(null);
  const [activeTeamIssues, setActiveTeamIssues] = useState<import('./services/teamWorkspaceService').TeamIssueItem[]>([]);
  const [focusTeamIssueId, setFocusTeamIssueId] = useState<number | null>(null);
  const [teamRefreshNonce, setTeamRefreshNonce] = useState(0);

  const currentUserEmail = currentUser?.email ?? null;

  const teamLoadSeq = useRef(0);
  const loadTeamWorkspaces = useCallback(async () => {
    if (sessionVersion !== getSessionVersion()) return;
    const request = ++teamLoadSeq.current;
    if (!currentUserEmail) {
      setTeamWorkspaces([]);
      setActiveTeamWorkspace(null);
      return;
    }
    try {
      const list = await teamWorkspaceService.getTeamWorkspaces();
      if (request !== teamLoadSeq.current || sessionVersion !== getSessionVersion()) return;
      setTeamWorkspaces(list);
      setActiveTeamWorkspace((prev) => {
        if (prev) {
          const refreshed = list.find((w) => w.id === prev.id);
          if (refreshed) return refreshed;
        }
        return list.length > 0 ? list[0] : null;
      });
    } catch (err) {
      console.error('Lỗi tải không gian nhóm:', err);
    }
  }, [currentUserEmail, sessionVersion]);

  useEffect(() => {
    loadTeamWorkspaces();
  }, [loadTeamWorkspaces]);

  // ── Schedule Sharing & Invite Deep-Link States ──
  const [shareModalTarget, setShareModalTarget] = useState<{ taskId: number; title?: string } | null>(null);
  const [isInvitationsModalOpen, setIsInvitationsModalOpen] = useState(false);
  const [pendingInvitationsCount, setPendingInvitationsCount] = useState(0);
  const [deepLinkSchedulePreview, setDeepLinkSchedulePreview] = useState<ScheduleShareLinkPreview | null>(null);
  const [cachedDeepLinkSchedule, setCachedDeepLinkSchedule] = useState<ScheduleShareLinkPreview | null>(null);
  const { shouldRender: showScheduleDeepLink, isClosing: isClosingScheduleDeepLink } = useModalAnimation(
    Boolean(deepLinkSchedulePreview),
    200
  );
  useEffect(() => {
    if (deepLinkSchedulePreview) setCachedDeepLinkSchedule(deepLinkSchedulePreview);
  }, [deepLinkSchedulePreview]);

  const [deepLinkTeamPreview, setDeepLinkTeamPreview] = useState<{ code: string; preview: TeamJoinPreview } | null>(null);
  const [cachedDeepLinkTeam, setCachedDeepLinkTeam] = useState<{ code: string; preview: TeamJoinPreview } | null>(null);
  const { shouldRender: showTeamDeepLink, isClosing: isClosingTeamDeepLink } = useModalAnimation(
    Boolean(deepLinkTeamPreview),
    200
  );
  useEffect(() => {
    if (deepLinkTeamPreview) setCachedDeepLinkTeam(deepLinkTeamPreview);
  }, [deepLinkTeamPreview]);
  const [isJoiningDeepLink, setIsJoiningDeepLink] = useState(false);

  const invitationLoadSeq = useRef(0);
  const loadPendingInvitationsCount = useCallback(async () => {
    if (sessionVersion !== getSessionVersion()) return;
    const request = ++invitationLoadSeq.current;
    if (!currentUserEmail) {
      setPendingInvitationsCount(0);
      return;
    }
    try {
      const count = await scheduleShareService.getPendingInvitationCount();
      if (request === invitationLoadSeq.current && sessionVersion === getSessionVersion()) {
        setPendingInvitationsCount(count);
      }
    } catch {
      // ignore background badge refresh failures
    }
  }, [currentUserEmail, sessionVersion]);

  useEffect(() => {
    loadPendingInvitationsCount();
  }, [loadPendingInvitationsCount]);

  // ── Toast Notification State ──
  const [toast, setToast] = useState<{ id: number; message: string; isClosing: boolean } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastExitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    // Tự động gạt bỏ các icon/emoji mở đầu (✓, ⚠️, 🎉, ⏳, 🔥, v.v.) để thông báo sạch sẽ, đồng nhất
    const cleanMsg = (msg || '').replace(/^[\s✓⚠️🎉⏳🔥❌ℹ️]+/, '').trim();
    if (!cleanMsg) return;

    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    if (toastExitTimerRef.current) clearTimeout(toastExitTimerRef.current);

    setToast({
      id: Date.now(),
      message: cleanMsg,
      isClosing: false,
    });

    toastTimerRef.current = setTimeout(() => {
      setToast((prev) => (prev ? { ...prev, isClosing: true } : null));
      toastExitTimerRef.current = setTimeout(() => {
        setToast(null);
        toastTimerRef.current = null;
        toastExitTimerRef.current = null;
      }, 250);
    }, 2800);
  }, []);

  useEffect(() => {
    if (message) showToast(message);
  }, [message, showToast]);

  // Persist incoming invite deep-links across login/OAuth redirects
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const scheduleCode = params.get('shareSchedule')?.trim();
    const teamCode = params.get('joinTeam')?.trim();
    try {
      if (scheduleCode) sessionStorage.setItem('smarttask_pending_share_schedule', scheduleCode);
      if (teamCode) sessionStorage.setItem('smarttask_pending_join_team', teamCode);
    } catch {}
  }, []);

  // Handle URL deep-links (?shareSchedule=SCH-XXXX or ?joinTeam=SMT-XXXX) after login
  useEffect(() => {
    if (!currentUser || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    let scheduleCode = params.get('shareSchedule')?.trim() || '';
    let teamCode = params.get('joinTeam')?.trim() || '';

    try {
      if (!scheduleCode) scheduleCode = sessionStorage.getItem('smarttask_pending_share_schedule')?.trim() || '';
      if (!teamCode) teamCode = sessionStorage.getItem('smarttask_pending_join_team')?.trim() || '';
      if (scheduleCode) sessionStorage.removeItem('smarttask_pending_share_schedule');
      if (teamCode) sessionStorage.removeItem('smarttask_pending_join_team');
    } catch {}

    if (!scheduleCode && !teamCode) return;

    if (params.has('shareSchedule') || params.has('joinTeam')) {
      params.delete('shareSchedule');
      params.delete('joinTeam');
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
    }

    if (scheduleCode) {
      scheduleShareService.previewShareLink(scheduleCode)
        .then((preview) => setDeepLinkSchedulePreview(preview))
        .catch((err) => {
          showToast(formatApiErrorMessage(err, trNow('Liên kết chia sẻ lịch trình không tồn tại hoặc đã bị tắt.', "This schedule sharing link does not exist or has been disabled.")));
        });
    } else if (teamCode) {
      teamWorkspaceService.previewJoinByCode(teamCode)
        .then((preview) => setDeepLinkTeamPreview({ code: teamCode, preview }))
        .catch((err) => {
          showToast(formatApiErrorMessage(err, trNow('Liên kết hoặc mã mời nhóm không tồn tại hoặc đã bị tắt.', "This team invitation link or code does not exist or has been disabled.")));
        });
    }
  }, [currentUser, showToast]);

  const closeToast = useCallback(() => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    if (toastExitTimerRef.current) clearTimeout(toastExitTimerRef.current);
    setToast((prev) => (prev ? { ...prev, isClosing: true } : null));
    toastExitTimerRef.current = setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
      toastExitTimerRef.current = null;
    }, 250);
  }, []);

  // ── Calendar & Navigation State ──
  const [activeNav, setActiveNav] = useState<string>(() => {
    try {
      return localStorage.getItem('smarttask_workspace_scope') === 'TEAM' ? 'team-board' : 'calendar';
    } catch {
      return 'calendar';
    }
  }); // 'calendar' | 'tasks' | 'productivity' | 'settings' | 'team-board' | 'team-schedule' | 'team-list' | 'team-members'

  // Warm up main route chunks during browser idle time so switching main features transitions instantly with zero fallback flash
  useEffect(() => {
    if (!currentUser) return;
    const warmUp = () => {
      void preloadRouteChunk('tasks');
      void preloadRouteChunk('notes');
      void preloadRouteChunk('productivity');
      void preloadRouteChunk('settings');
      void preloadRouteChunk('team');
      void preloadRouteChunk('month');
      if (isAdminUser(currentUser)) {
        void preloadRouteChunk('admin');
      }
    };
    const timer = window.setTimeout(warmUp, 650);
    return () => window.clearTimeout(timer);
  }, [currentUser]);

  const [isStageExiting, setIsStageExiting] = useState(false);
  const [stageNonce, setStageNonce] = useState(0);
  const stageSeqRef = useRef(0);
  const stageTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (stageTimerRef.current !== null) {
        window.clearTimeout(stageTimerRef.current);
      }
    };
  }, []);

  const runNavTransitionWithPreload = (
    chunkKey: 'month' | 'tasks' | 'notes' | 'settings' | 'productivity' | 'team' | 'admin' | null,
    update: () => void,
    options?: { bumpStageKey?: boolean }
  ) => {
    const seq = ++stageSeqRef.current;
    if (stageTimerRef.current !== null) {
      window.clearTimeout(stageTimerRef.current);
      stageTimerRef.current = null;
    }

    setIsStageExiting(true);
    const pending = chunkKey ? preloadRouteChunk(chunkKey) : null;
    const waitTimer = new Promise<void>((resolve) => {
      stageTimerRef.current = window.setTimeout(() => {
        stageTimerRef.current = null;
        resolve();
      }, 130);
    });

    void Promise.all([waitTimer, pending ?? Promise.resolve()]).then(() => {
      if (seq !== stageSeqRef.current) return;
      update();
      if (options?.bumpStageKey) {
        setStageNonce((n) => n + 1);
      }
      setIsStageExiting(false);
    });
  };

  const getChunkKeyForNav = (nav: string): 'tasks' | 'notes' | 'settings' | 'productivity' | 'team' | 'admin' | null => {
    if (nav === 'admin') return 'admin';
    if (nav === 'tasks' || nav === 'eisenhower') return 'tasks';
    if (nav === 'notes') return 'notes';
    if (nav === 'productivity') return 'productivity';
    if (nav === 'settings') return 'settings';
    if (nav.startsWith('team-')) return 'team';
    return null;
  };

  const handleWorkspaceScopeChange = (nextScope: WorkspaceScope) => {
    if (nextScope === workspaceScope) return;
    setSearchQuery('');
    try {
      localStorage.setItem('smarttask_workspace_scope', nextScope);
    } catch {}
    runNavTransitionWithPreload(nextScope === 'TEAM' ? 'team' : null, () => {
      setWorkspaceScope(nextScope);
      if (nextScope === 'TEAM') {
        setActiveNav((prev) => (prev.startsWith('team-') ? prev : 'team-board'));
        loadTeamWorkspaces();
      } else {
        setActiveNav((prev) => (prev.startsWith('team-') ? 'calendar' : prev));
      }
    });
  };
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [viewMode, setViewMode] = useState<ViewMode>('week');

  const handleViewModeChange = (nextMode: ViewMode) => {
    if (nextMode === viewMode) return;
    const pending = nextMode === 'month' ? preloadRouteChunk('month') : null;
    if (!pending) {
      setViewMode(nextMode);
      return;
    }
    void pending.then(() => setViewMode(nextMode));
  };

  const [isSettingsDirty, setIsSettingsDirty] = useState(false);
  const [showUnsavedExitModal, setShowUnsavedExitModal] = useState(false);
  const { shouldRender: shouldRenderUnsavedExit, isClosing: isClosingUnsavedExit } = useModalAnimation(
    showUnsavedExitModal,
    200
  );
  const [pendingNav, setPendingNav] = useState<string | null>(null);
  const settingsSaveRef = useRef<(() => Promise<boolean>) | null>(null);
  const settingsCancelRef = useRef<(() => void) | null>(null);

  const lastNonAdminNavRef = useRef<string>(
    workspaceScope === 'TEAM' ? 'team-board' : 'calendar'
  );

  useEffect(() => {
    if (activeNav && activeNav !== 'admin') {
      lastNonAdminNavRef.current = activeNav;
    }
  }, [activeNav]);

  const [portalTransition, setPortalTransition] = useState<
    'closed' | 'to-admin' | 'admin-entering' | 'admin' | 'to-app' | 'app-entering'
  >('closed');
  const portalSeqRef = useRef(0);
  const portalTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (portalTimerRef.current !== null) {
        window.clearTimeout(portalTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isAdminUser(currentUser)) {
      if (activeNav === 'admin') setActiveNav(lastNonAdminNavRef.current);
      portalSeqRef.current += 1;
      if (portalTimerRef.current !== null) {
        window.clearTimeout(portalTimerRef.current);
        portalTimerRef.current = null;
      }
      setPortalTransition('closed');
    }
  }, [currentUser, activeNav]);

  const enterAdminPortal = () => {
    if (!isAdminUser(currentUser)) return;
    const seq = ++portalSeqRef.current;
    if (portalTimerRef.current !== null) {
      window.clearTimeout(portalTimerRef.current);
      portalTimerRef.current = null;
    }

    setPortalTransition('to-admin');
    const preloadPromise = preloadRouteChunk('admin');
    const exitDelay = new Promise<void>((resolve) => {
      portalTimerRef.current = window.setTimeout(() => {
        portalTimerRef.current = null;
        resolve();
      }, 190);
    });

    void Promise.all([exitDelay, preloadPromise ?? Promise.resolve()]).then(() => {
      if (seq !== portalSeqRef.current) return;
      setActiveNav('admin');
      setPortalTransition('admin-entering');
      showToast(trNow('Đã mở trang quản trị hệ thống.', "Opened the admin portal."));
      portalTimerRef.current = window.setTimeout(() => {
        if (seq !== portalSeqRef.current) return;
        portalTimerRef.current = null;
        setPortalTransition('admin');
      }, 270);
    });
  };

  const exitAdminPortal = (explicitTarget?: string) => {
    const seq = ++portalSeqRef.current;
    if (portalTimerRef.current !== null) {
      window.clearTimeout(portalTimerRef.current);
      portalTimerRef.current = null;
    }

    setPortalTransition('to-app');
    portalTimerRef.current = window.setTimeout(() => {
      if (seq !== portalSeqRef.current) return;
      const fallbackTarget = workspaceScope === 'TEAM' ? 'team-board' : 'calendar';
      const target = explicitTarget && explicitTarget !== 'admin'
        ? explicitTarget
        : (lastNonAdminNavRef.current && lastNonAdminNavRef.current !== 'admin'
          ? lastNonAdminNavRef.current
          : fallbackTarget);
      setActiveNav(target);
      setPortalTransition('app-entering');
      showToast(trNow('Đã quay về ứng dụng SmartTask.', "Returned to SmartTask."));
      portalTimerRef.current = window.setTimeout(() => {
        if (seq !== portalSeqRef.current) return;
        portalTimerRef.current = null;
        setPortalTransition('closed');
      }, 270);
    }, 200);
  };

  const navigateTo = (nav: string) => {
    if (nav === 'admin' && !isAdminUser(currentUser)) {
      return;
    }
    if (nav === activeNav && portalTransition !== 'to-app' && portalTransition !== 'to-admin') return;
    if (activeNav === 'settings' && isSettingsDirty && nav !== 'settings') {
      setPendingNav(nav);
      setShowUnsavedExitModal(true);
      return;
    }
    if (nav === 'admin') {
      enterAdminPortal();
      return;
    }
    if (activeNav === 'admin') {
      exitAdminPortal(nav);
      return;
    }
    runNavTransitionWithPreload(getChunkKeyForNav(nav), () => setActiveNav(nav));
  };
  const selectCategoryAndNavigate = (categoryName: string | null) => {
    if (activeNav === 'settings' && isSettingsDirty) {
      setPendingNav('calendar');
      setShowUnsavedExitModal(true);
      return;
    }
    if (activeNav === 'calendar') {
      // Đang ở Lịch: chỉ lọc tại chỗ, không remount/reload lịch (giữ nguyên vị trí cuộn & tuần đang xem)
      if (selectedCategory !== categoryName) setSelectedCategory(categoryName);
      return;
    }
    runNavTransitionWithPreload(null, () => {
      setSelectedCategory(categoryName);
      setActiveNav('calendar');
    });
  };
  const selectWorkspaceAndNavigate = (workspace: WorkspaceItem) => {
    // Hydrate initial workspace after login/startup silently so Calendar does not re-animate twice
    if (!activeWorkspace) {
      setActiveWorkspace(workspace);
      return;
    }
    if (activeWorkspace.id === workspace.id) {
      if (activeWorkspace.name !== workspace.name) {
        setActiveWorkspace(workspace);
      }
      if (activeNav === 'calendar' && selectedCategory === null) return;
    }
    if (activeNav === 'settings' && isSettingsDirty) {
      setPendingNav('calendar');
      setShowUnsavedExitModal(true);
      return;
    }
    runNavTransitionWithPreload(
      null,
      () => {
        setSelectedCategory(null);
        setActiveWorkspace(workspace);
        setActiveNav('calendar');
      },
      { bumpStageKey: activeNav === 'calendar' }
    );
  };
  const notificationSelection = useRef(0);
  useEffect(() => {
    notificationSelection.current++;
  }, [workspaceScope, activeTeamWorkspace?.id, activeWorkspace?.id, activeNav]);
  const [searchQuery, setSearchQuery] = useState('');
  const [focusedCalendarTaskId, setFocusedCalendarTaskId] = useState<number | null>(null);

  const [pendingMonthLockForGoogle, setPendingMonthLockForGoogle] = useState<number | null>(null);

  useEffect(() => {
    if (focusedCalendarTaskId == null) return;
    const timer = window.setTimeout(() => {
      setFocusedCalendarTaskId(null);
    }, 2600);
    return () => window.clearTimeout(timer);
  }, [focusedCalendarTaskId]);
  // Calendar navigation date state (defaults to real current time: new Date())
  const [currentDate, setCurrentDate] = useState<Date>(() => new Date());

  // ── Privacy Lock State (Khóa lịch trình bí mật) ──
  const [isPrivacyUnlocked, setIsPrivacyUnlocked] = useState(false);
  const [unlockedScheduleIds, setUnlockedScheduleIds] = useState<Set<number>>(() => new Set());

  const handleTogglePrivacyLock = () => {
    setIsPrivacyUnlocked(false);
    setUnlockedScheduleIds(new Set());
    showToast(trNow('Đã khóa lại tất cả lịch trình bí mật!', "All private events have been locked again."));
  };

  const handleUnlockSuccess = () => {
    setIsPrivacyUnlocked(true);
    showToast(trNow('Đã xác thực mật khẩu! Toàn bộ lịch trình bí mật đã được hiển thị.', "Password verified. All private events are now visible."));
  };

  const handleUnlockSingleSchedule = (scheduleId: number) => {
    setUnlockedScheduleIds((prev) => new Set(prev).add(scheduleId));
    showToast(trNow('Đã mở khóa lịch trình này!', "Event unlocked."));
  };

  const handleLockSingleSchedule = (scheduleId: number) => {
    if (isPrivacyUnlocked) {
      // Khi đang mở khóa toàn cục, nếu khóa lại 1 lịch trình cụ thể:
      // Giữ lại các lịch trình bí mật khác đang hiển thị, chỉ khóa riêng lịch trình này
      const otherLockedIds = timeBlocks
        .filter((b) => b.isLocked && b.id !== scheduleId)
        .map((b) => b.id);
      setUnlockedScheduleIds(new Set(otherLockedIds));
      setIsPrivacyUnlocked(false);
    } else {
      setUnlockedScheduleIds((prev) => {
        const next = new Set(prev);
        next.delete(scheduleId);
        return next;
      });
    }
    showToast(trNow('Đã khóa lại lịch trình này vào chế độ riêng tư!', "This event has been locked again."));
  };


  // ── AI Panel Width & Resizing States (Default: 268px, Min: 190px, Max: 300px) ──
  const [aiPanelWidth, setAiPanelWidth] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('smarttask_ai_panel_width_v2');
      if (saved) {
        const parsed = parseInt(saved, 10);
        if (!isNaN(parsed) && parsed >= 190 && parsed <= 300) {
          return parsed;
        }
      }
    } catch {}
    return 268;
  });
  const [isAiPanelCollapsed, setIsAiPanelCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('smarttask_ai_panel_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  const handleToggleAiPanelCollapse = () => {
    setIsAiPanelCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('smarttask_ai_panel_collapsed', String(next));
      } catch {}
      return next;
    });
  };

  const [isResizingAiPanel, setIsResizingAiPanel] = useState(false);
  const contentBodyRef = useRef<HTMLDivElement>(null);

  const handleMouseDownResize = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizingAiPanel(true);
  };

  useEffect(() => {
    if (!isResizingAiPanel) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (!contentBodyRef.current) return;
      const rect = contentBodyRef.current.getBoundingClientRect();
      // Giới hạn gọn 190px - 300px (luôn giữ tối thiểu 66% chỗ cho lịch)
      const maxW = Math.min(300, Math.max(240, Math.round(rect.width * 0.34)));
      const minW = 190;
      const calculatedWidth = rect.right - e.clientX;
      const finalWidth = Math.round(Math.max(minW, Math.min(calculatedWidth, maxW)));

      setAiPanelWidth(finalWidth);
      try {
        localStorage.setItem('smarttask_ai_panel_width_v2', String(finalWidth));
      } catch {}
    };

    const handleMouseUp = () => {
      setIsResizingAiPanel(false);
    };

    document.body.classList.add('is-resizing-ai');
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      document.body.classList.remove('is-resizing-ai');
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizingAiPanel]);

  // Category Modal states
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);

  // ── Real Data States from Database ──
  const { categories, timeBlocks, setTimeBlocks, loadData, updateStatus, isCurrent: isCurrentWorkspace } =
    useWorkspaceTasks(currentUserEmail, sessionVersion, activeWorkspace?.id);
  const categoriesById = useMemo(() => buildByIdMap(categories), [categories]);
  const timeBlocksById = useMemo(() => buildByIdMap(timeBlocks), [timeBlocks]);

  // Push upcoming schedule reminders to OS Notification Center & focus task when clicked
  useEffect(() => {
    if (!currentUser) return;
    const runCheck = () => {
      void browserNotificationService.checkUpcomingBlocks(timeBlocks, isEnglishActive());
    };
    runCheck();
    const timer = window.setInterval(runCheck, 30000);
    return () => window.clearInterval(timer);
  }, [currentUser, timeBlocks]);

  useEffect(() => {
    const focusById = (taskId?: number) => {
      if (!taskId) return;
      setWorkspaceScope('PERSONAL');
      setActiveNav('calendar');
      setFocusedCalendarTaskId(taskId);
    };
    const onWindowFocusTask = (e: Event) => {
      focusById((e as CustomEvent<number>).detail);
    };
    const onSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'SMARTTASK_FOCUS_TASK') {
        focusById(Number(event.data.taskId));
      }
    };
    window.addEventListener('smarttask:focus-task', onWindowFocusTask);
    navigator.serviceWorker?.addEventListener('message', onSwMessage);
    return () => {
      window.removeEventListener('smarttask:focus-task', onWindowFocusTask);
      navigator.serviceWorker?.removeEventListener('message', onSwMessage);
    };
  }, []);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingBlock, setEditingBlock] = useState<any>(null);
  const [isAutoScheduleModalOpen, setIsAutoScheduleModalOpen] = useState(false);

  const openTaskModal = (block: any) => {
    setEditingBlock(block);
    setIsModalOpen(true);
  };
  const closeTaskModal = () => setIsModalOpen(false);
  const openCategoryModal = (category: Category | null) => {
    setEditingCategory(category);
    setIsCategoryModalOpen(true);
  };
  const closeCategoryModal = () => setIsCategoryModalOpen(false);

  // Lazy-mount modal chunks on first open while keeping them mounted afterwards so close animations finish smoothly
  const [loadedLazyModals, setLoadedLazyModals] = useState({
    category: false,
    autoSchedule: false,
    share: false,
    invitations: false,
  });

  useEffect(() => {
    if (isCategoryModalOpen && !loadedLazyModals.category) {
      setLoadedLazyModals((prev) => ({ ...prev, category: true }));
    }
  }, [isCategoryModalOpen, loadedLazyModals.category]);

  useEffect(() => {
    if (isAutoScheduleModalOpen && !loadedLazyModals.autoSchedule) {
      setLoadedLazyModals((prev) => ({ ...prev, autoSchedule: true }));
    }
  }, [isAutoScheduleModalOpen, loadedLazyModals.autoSchedule]);

  useEffect(() => {
    if (shareModalTarget && !loadedLazyModals.share) {
      setLoadedLazyModals((prev) => ({ ...prev, share: true }));
    }
  }, [shareModalTarget, loadedLazyModals.share]);

  useEffect(() => {
    if (isInvitationsModalOpen && !loadedLazyModals.invitations) {
      setLoadedLazyModals((prev) => ({ ...prev, invitations: true }));
    }
  }, [isInvitationsModalOpen, loadedLazyModals.invitations]);

  // ── Load Real Data from PostgreSQL via Spring Boot Backend for the Active Workspace ──
  useEffect(() => {
    if (!currentUserEmail) {
      return;
    }
    loadData(activeWorkspace?.id);
  }, [loadData, currentUserEmail, activeWorkspace?.id]);

  // ── Event-driven Realtime Sync (Server-Sent Events) ──
  useEffect(() => {
    if (!currentUserEmail) {
      realtimeService.stop();
      return;
    }

    realtimeService.start();
    const timers: Record<string, number> = {};
    const scheduleDebounced = (key: string, fn: () => void, waitMs = 250) => {
      if (timers[key]) window.clearTimeout(timers[key]);
      timers[key] = window.setTimeout(() => {
        delete timers[key];
        fn();
      }, waitMs);
    };

    const unsubscribe = realtimeService.subscribe((event) => {
      const domain = (event.domain || '').toUpperCase();
      if (domain === 'TASKS' || domain === 'CATEGORIES' || domain === 'HABITS') {
        scheduleDebounced('tasks', () => {
          void loadData(activeWorkspace?.id);
        });
      } else if (domain === 'WORKSPACES') {
        scheduleDebounced('workspaces', () => {
          void loadData(activeWorkspace?.id);
        });
      } else if (domain === 'TEAM') {
        scheduleDebounced('team', () => {
          void loadTeamWorkspaces();
          setTeamRefreshNonce((n) => n + 1);
        });
      } else if (domain === 'SHARES') {
        scheduleDebounced('shares', () => {
          void loadPendingInvitationsCount();
          void loadData(activeWorkspace?.id);
        });
      } else if (domain === 'PREFERENCES') {
        scheduleDebounced('preferences', () => {
          syncPreferencesFromServer();
        });
      } else if (domain === 'PROFILE') {
        scheduleDebounced('profile', () => {
          if (sessionVersion === getSessionVersion()) void authService.getProfile().catch(() => {});
        });
      }
    });

    return () => {
      unsubscribe();
      Object.values(timers).forEach((t) => window.clearTimeout(t));
    };
  }, [currentUserEmail, activeWorkspace?.id, loadData, loadTeamWorkspaces, loadPendingInvitationsCount, syncPreferencesFromServer, sessionVersion]);

  // AuthService publishes accepted profiles; only the API interceptor decides
  // whether a 401 still belongs to the active token and session.
  useEffect(() => {
    if (authService.getCurrentUser()) void authService.getProfile().catch(() => {});
  }, []);

  const handleLoginSuccess = (user: AuthResponse) => {
    // AuthPage delays this callback for its success transition.
    const active = authService.getCurrentUser();
    if (!active || active.token !== user.token || active.email !== user.email) return;
    setCurrentUser(active);
    showToast(trNow(`Chào mừng ${active.fullName} đã đăng nhập!`, `Welcome, ${active.fullName}!`));
  };

  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const handleLogout = async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    await new Promise((resolve) => setTimeout(resolve, 500));
    if (sessionVersion !== getSessionVersion()) {
      setIsLoggingOut(false);
      return;
    }
    endSession(false);
  };

  const handleUpdateProfile = (updated: { fullName: string; phone?: string; avatarUrl?: string }) => {
    if (!currentUser) return;
    const saved = authService.updateCurrentUserProfile(sessionVersion, currentUser.email, updated);
    if (saved) {
      setCurrentUser(saved);
    }
  };

  // Filter by search query if any (never match secret content of locked tasks)
  const displayedBlocks = timeBlocks.filter((b) => {
    if (!searchQuery.trim()) return true;
    const locked = Boolean(b.isLocked && !isPrivacyUnlocked && !unlockedScheduleIds.has(b.id));
    if (locked) return false;
    return matchesSearch(b.title, searchQuery) || matchesSearch(b.description, searchQuery);
  });

  // ── Date Navigation & Range Label ──

  const getMonday = (d: Date) => {
    const date = new Date(d);
    const day = date.getDay();
    const diff = date.getDate() - day + (day === 0 ? -6 : 1);
    const mon = new Date(date.setDate(diff));
    mon.setHours(0, 0, 0, 0);
    return mon;
  };

  const currentWeekText = useMemo(() => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth() + 1;

    if (viewMode === 'day') {
      const dayName = (isEnglish ? enWeekdays : viWeekdays)[currentDate.getDay()];
      return `${dayName}, ${isEnglish ? formatEnglishDate(currentDate) : formatDateDDMMYYYY(currentDate)}`;
    }

    if (viewMode === 'month') {
      if (isEnglish) return currentDate.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
      return `Tháng ${String(month).padStart(2, '0')}/${year}`;
    }

    // Week mode
    const monday = getMonday(currentDate);
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);

    if (isEnglish) return `${formatEnglishDate(monday)} – ${formatEnglishDate(sunday)}`;
    return `${formatDateDDMMYYYY(monday)} – ${formatDateDDMMYYYY(sunday)}`;
  }, [currentDate, viewMode, isEnglish]);

  const activeDays = useMemo(() => {
    const dayNames = isEnglish ? enWeekdays : viWeekdays;
    const now = new Date();
    const realTodayYMD = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    if (viewMode === 'day') {
      const ymd = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}-${String(currentDate.getDate()).padStart(2, '0')}`;
      return [
        {
          name: dayNames[currentDate.getDay()],
          dateNum: currentDate.getDate(),
          dateStr: ymd,
          isToday: ymd === realTodayYMD,
        },
      ];
    }

    // Week mode: 7 days Monday to Sunday
    const monday = getMonday(currentDate);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      return {
        name: dayNames[d.getDay()],
        dateNum: d.getDate(),
        dateStr: ymd,
        isToday: ymd === realTodayYMD,
      };
    });
  }, [currentDate, viewMode, isEnglish]);

  // ── Compute Accurate Real-time Week Stats for the Currently Viewed Week ──
  const computedWeekStats = useMemo<UserStats>(() => {
    // 1. Identify start & end of the active week (Monday 00:00:00 to Sunday 23:59:59.999)
    const monday = getMonday(currentDate);
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    sunday.setHours(23, 59, 59, 999);

    const monTime = monday.getTime();
    const sunTime = sunday.getTime();

    // 2. Filter tasks that belong to this week
    const weekBlocks = timeBlocks.filter((b) => {
      const start = new Date(b.startTime).getTime();
      const end = b.endTime ? new Date(b.endTime).getTime() : start;
      return (start <= sunTime && end >= monTime) || (start >= monTime && start <= sunTime);
    });

    const totalTasksThisWeek = weekBlocks.length;
    const completedTasks = weekBlocks.filter((b) => b.status === 'COMPLETED').length;

    // 3. Compute focus duration in hours (sum of scheduled task duration in this week)
    let totalMinutes = 0;
    const categoryMinutes: Record<string, number> = {};

    weekBlocks.forEach((b) => {
      const s = Math.max(new Date(b.startTime).getTime(), monTime);
      const e = Math.min(new Date(b.endTime).getTime(), sunTime);
      const diffMins = Math.max(0, Math.round((e - s) / 60000));
      totalMinutes += diffMins;

      const cat = b.categoryType || 'WORK';
      categoryMinutes[cat] = (categoryMinutes[cat] || 0) + diffMins;
    });

    const rawHours = totalMinutes / 60;
    const focusHours = Math.round(rawHours * 10) / 10;

    // Determine dynamic focus label
    let focusLabel = isEnglish ? 'Study & Work' : 'Học tập & Công việc';
    if (totalTasksThisWeek === 0) {
      focusLabel = isEnglish ? 'Nothing scheduled this week' : 'Chưa có lịch tuần này';
    } else {
      const topCatEntries = Object.entries(categoryMinutes).sort((a, b) => b[1] - a[1]);
      if (topCatEntries.length > 0) {
        const catMap: Record<string, string> = {
          WORK: isEnglish ? 'Work' : 'Công việc',
          STUDY: isEnglish ? 'Study' : 'Học tập',
          PERSONAL: isEnglish ? 'Personal' : 'Cá nhân',
          HEALTH: isEnglish ? 'Health' : 'Sức khỏe',
          ENTERTAINMENT: isEnglish ? 'Entertainment' : 'Giải trí',
          BREAK: isEnglish ? 'Break' : 'Nghỉ ngơi',
        };
        const catNames = topCatEntries
          .slice(0, 2)
          .map(([k]) => catMap[k] || k);
        focusLabel = catNames.join(' & ');
      }
    }

    // 4. Calculate actual free hours & suitable free slots across the 7 days of this week
    // Active daytime hours: 08:00 to 21:00 (13 hours/day)
    let freeSlotCount = 0;
    let totalFreeMinutes = 0;

    for (let dayIdx = 0; dayIdx < 7; dayIdx++) {
      const dayStart = new Date(monday);
      dayStart.setDate(monday.getDate() + dayIdx);
      dayStart.setHours(8, 0, 0, 0);

      const dayEnd = new Date(dayStart);
      dayEnd.setHours(21, 0, 0, 0);

      // Tasks on this day overlapping 08:00 - 21:00
      const dayTasks = weekBlocks
        .map((b) => ({
          start: Math.max(new Date(b.startTime).getTime(), dayStart.getTime()),
          end: Math.min(new Date(b.endTime).getTime(), dayEnd.getTime()),
        }))
        .filter((b) => b.end > dayStart.getTime() && b.start < dayEnd.getTime() && b.end > b.start)
        .sort((a, b) => a.start - b.start);

      // Merge overlapping/contiguous task intervals
      const merged: { start: number; end: number }[] = [];
      for (const t of dayTasks) {
        if (merged.length === 0) {
          merged.push({ ...t });
        } else {
          const last = merged[merged.length - 1];
          if (t.start <= last.end) {
            last.end = Math.max(last.end, t.end);
          } else {
            merged.push({ ...t });
          }
        }
      }

      // Calculate free gaps between tasks
      let currentPointer = dayStart.getTime();
      for (const m of merged) {
        const gapMins = Math.max(0, (m.start - currentPointer) / 60000);
        totalFreeMinutes += gapMins;
        if (gapMins >= 60) {
          const slots = Math.max(1, Math.floor(gapMins / 90));
          freeSlotCount += slots;
        }
        currentPointer = Math.max(currentPointer, m.end);
      }

      // Trailing gap until 21:00
      const finalGapMins = Math.max(0, (dayEnd.getTime() - currentPointer) / 60000);
      totalFreeMinutes += finalGapMins;
      if (finalGapMins >= 60) {
        const slots = Math.max(1, Math.floor(finalGapMins / 90));
        freeSlotCount += slots;
      }
    }

    const freeHours = Math.round((totalFreeMinutes / 60) * 10) / 10;

    return {
      totalTasksThisWeek,
      completedTasks,
      focusHours,
      focusLabel,
      freeSlots: freeSlotCount,
      freeHours,
    };
  }, [currentDate, timeBlocks, isEnglish]);

  const handlePrevDate = () => {
    setCurrentDate((prev) => {
      const next = new Date(prev);
      if (viewMode === 'day') {
        next.setDate(next.getDate() - 1);
      } else if (viewMode === 'month') {
        next.setMonth(next.getMonth() - 1);
      } else {
        next.setDate(next.getDate() - 7);
      }
      return next;
    });
  };

  const handleNextDate = () => {
    setCurrentDate((prev) => {
      const next = new Date(prev);
      if (viewMode === 'day') {
        next.setDate(next.getDate() + 1);
      } else if (viewMode === 'month') {
        next.setMonth(next.getMonth() + 1);
      } else {
        next.setDate(next.getDate() + 7);
      }
      return next;
    });
  };

  const handleToday = () => {
    setCurrentDate(new Date());
    showToast(trNow('Đã chuyển đến ngày hôm nay', "Jumped to today."));
  };

  // Handle adding task from slot click
  const handleAddAtSlot = (dayIndex: number, hour: number) => {
    const targetDay = activeDays[dayIndex] || activeDays[0];
    const today = new Date();
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const selectedDate = targetDay ? targetDay.dateStr : todayStr;
    const startHourStr = hour.toString().padStart(2, '0');
    const endHourStr = hour === 23 ? '23' : (hour + 1).toString().padStart(2, '0');
    const endMinStr = hour === 23 ? '59' : '00';

    openTaskModal({
      title: '',
      categoryType: 'WORK',
      startTime: `${selectedDate}T${startHourStr}:00:00+07:00`,
      endTime: `${selectedDate}T${endHourStr}:${endMinStr}:00+07:00`,
      priority: 'MEDIUM',
      status: 'TODO',
    });
  };

  const handleAddAtDate = (dateStr: string) => {
    openTaskModal({
      title: '',
      categoryType: 'WORK',
      startTime: `${dateStr}T09:00:00+07:00`,
      endTime: `${dateStr}T10:00:00+07:00`,
      priority: 'MEDIUM',
      status: 'TODO',
    });
  };

  // ── Category CRUD Handlers ──
  const handleOpenAddCategory = () => {
    openCategoryModal(null);
  };

  const handleOpenEditCategory = (cat: Category) => {
    openCategoryModal(cat);
  };

  const handleSaveCategory = async (data: { id?: number; name: string; colorCode: string }) => {
    try {
      if (data.id) {
        await categoryService.updateCategory(data.id, {
          name: data.name,
          colorCode: data.colorCode,
        });
        showToast(trNow(`Đã cập nhật nhóm "${data.name}"!`, `Updated the category "${data.name}".`));
      } else {
        await categoryService.createCategory({
          name: data.name,
          colorCode: data.colorCode,
          workspaceId: activeWorkspace?.id,
        });
        showToast(trNow(`Đã thêm nhóm mới "${data.name}"!`, `Added the category "${data.name}".`));
      }
      await loadData(activeWorkspace?.id);
    } catch (err) {
      console.error('Lỗi khi lưu nhóm:', err);
      showToast(trNow('Không thể lưu danh mục lúc này. Vui lòng thử lại!', "Could not save the category. Please try again."));
    }
  };

  const handleDeleteCategory = async (id: number) => {
    try {
      await categoryService.deleteCategory(id);
      showToast(trNow('Đã xóa nhóm công việc thành công!', "Category deleted."));
      if (selectedCategory) {
        const cat = categoriesById.get(id);
        if (cat && selectedCategory === cat.name) {
          setSelectedCategory(null);
        }
      }
      await loadData(activeWorkspace?.id);
    } catch (err: any) {
      console.error('Lỗi khi xóa nhóm:', err);
      const serverMsg = formatApiErrorMessage(err, trNow('Không thể xóa nhóm này vì đang có công việc đang sử dụng!', "Could not delete this category because it is in use."));
      showToast(serverMsg);
      throw err;
    }
  };

  // Handle select block to view / edit
  const handleSelectBlock = (block: TimeBlock) => {
    openTaskModal(block);
  };

  const handleSelectSearchTask = (taskId: number) => {
    const task = timeBlocksById.get(taskId);
    if (!task) {
      showToast(trNow(`Không tìm thấy công việc #${taskId}`, `Task #${taskId} was not found.`));
      return;
    }

    const taskDate = new Date(task.startTime);
    if (!Number.isFinite(taskDate.getTime())) {
      showToast(trNow('Công việc này chưa có ngày hợp lệ để mở trên lịch.', "This task does not have a valid date to display on the calendar."));
      return;
    }

    setSelectedCategory(null);
    setStatusFilter('ALL');
    if (viewMode === 'month') {
      setViewMode('week');
    }
    setCurrentDate(taskDate);
    setFocusedCalendarTaskId(null);
    window.requestAnimationFrame(() => {
      setFocusedCalendarTaskId(task.id);
    });
    navigateTo('calendar');
  };

  // Handle saving task to Backend Database
  const handleSaveTask = async (taskData: any) => {
    try {
      let savedTask: any = null;
      if (taskData.id) {
        savedTask = await taskService.updateTask(taskData.id, {
          ...taskData,
          workspaceId: taskData.workspaceId ?? activeWorkspace?.id,
        });
        showToast(trNow('Đã cập nhật công việc!', "Task updated."));
      } else {
        savedTask = await taskService.createTask({
          ...taskData,
          workspaceId: activeWorkspace?.id,
        });
        showToast(trNow('Đã thêm công việc mới!', "Task added."));
      }
      await loadData(activeWorkspace?.id);
      return savedTask;
    } catch (err) {
      console.error('Lỗi khi lưu công việc vào cơ sở dữ liệu:', err);
      showToast(trNow('Không thể lưu công việc lúc này. Vui lòng thử lại.', "Could not save the task. Please try again."));
      throw err;
    }
  };

  // Handle deleting task from Backend Database
  const handleDeleteTask = async (id: number) => {
    if (!isCurrentWorkspace()) return;
    const index = timeBlocks.findIndex(b => b.id === id || b.taskId === id);
    const removed = timeBlocks[index];
    setTimeBlocks(prev => prev.filter(b => b.id !== id && b.taskId !== id));

    try {
      // 2. Persist in database
      await taskService.deleteTask(id);
      if (!isCurrentWorkspace()) return;
      showToast(trNow('Đã xóa công việc khỏi lịch!', "Task removed from the calendar."));
      await loadData();
    } catch (err) {
      if (!isCurrentWorkspace()) return;
      if (removed) {
        setTimeBlocks(prev => prev.some(b => b.id === removed.id) ? prev
          : [...prev.slice(0, index), removed, ...prev.slice(index)]);
      }
      console.error('Lỗi khi xóa công việc khỏi cơ sở dữ liệu:', err);
      showToast(trNow('Không thể xóa công việc lúc này. Vui lòng thử lại.', "Could not delete the task. Please try again."));
      await loadData(activeWorkspace?.id);
    }
  };

  // Handle toggling task status (TODO <-> COMPLETED) with instant optimistic update
  const handleToggleTaskStatus = async (taskId: number, newStatus: TaskStatus) => {
    try {
      if (!await updateStatus(taskId, newStatus)) return false;
      await loadData();
      return isCurrentWorkspace();
    } catch (err) {
      if (isCurrentWorkspace()) {
        console.error('Lỗi khi cập nhật trạng thái công việc:', err);
        showToast(trNow('Lỗi khi cập nhật trạng thái công việc', "Could not update the task status."));
        await loadData();
      }
      return false;
    }
  };

  // Handle Kéo thả để dời giờ (Drag and Drop Reschedule)
  const handleRescheduleTask = async (blockId: number, newStartTime: string, newEndTime: string) => {
    if (!isCurrentWorkspace()) return;
    const currentTask = timeBlocksById.get(blockId);
    setTimeBlocks((prev) =>
      prev.map((b) => (b.id === blockId ? { ...b, startTime: newStartTime, endTime: newEndTime } : b))
    );

    const s = new Date(newStartTime);

    try {
      // 2. Persist in PostgreSQL via API
      await taskService.updateTask(blockId, {
        title: currentTask?.title,
        categoryId: currentTask?.categoryId,
        categoryType: currentTask?.categoryType,
        priority: currentTask?.priority,
        status: currentTask?.status,
        startTime: newStartTime,
        endTime: newEndTime,
        workspaceId: currentTask?.workspaceId ?? activeWorkspace?.id,
      });
      if (!isCurrentWorkspace()) return;
      const english = isEnglishActive();
      const day = (english ? enWeekdays : viWeekdays)[s.getDay()];
      const timeLabel = `${day} ${english ? 'at' : 'lúc'} ${s.getHours().toString().padStart(2, '0')}:${s.getMinutes().toString().padStart(2, '0')}`;
      showToast(trNow(`Đã dời công việc sang ${timeLabel} thành công!`, `Task rescheduled to ${timeLabel}.`));
      await loadData();
    } catch (err) {
      if (!isCurrentWorkspace()) return;
      if (currentTask) {
        setTimeBlocks(prev => prev.map(b =>
          b.id === blockId && b.startTime === newStartTime && b.endTime === newEndTime
            ? { ...b, startTime: currentTask.startTime, endTime: currentTask.endTime } : b));
      }
      console.error('Lỗi khi dời giờ công việc:', err);
      showToast(trNow('Không thể cập nhật thời gian lúc này. Vui lòng thử lại!', "Could not update the scheduled time. Please try again."));
      await loadData(activeWorkspace?.id);
    }
  };

  // Handle toggling complete status from Tasks view
  const handleToggleStatus = async (task: TimeBlock) => {
    const nextStatus = task.status === 'COMPLETED' ? 'TODO' : 'COMPLETED';
    try {
      if (!await updateStatus(task.id, nextStatus, task.title)) return;
      if (isCurrentWorkspace()) showToast(nextStatus === 'COMPLETED' ? trNow('Đã đánh dấu hoàn thành công việc!', "Task marked complete.") : trNow('Đã chuyển trạng thái sang Cần làm', 'Task moved back to To Do.'));

      // Nếu là thói quen định kỳ (recurring habit), tự động ghi nhận check-in vào CSDL nhatkythoiquen
      if (task.isRecurring && nextStatus === 'COMPLETED') {
        try {
          await habitService.checkIn({
            taskId: task.id,
            status: 'COMPLETED',
            note: trNow('Hoàn thành từ danh sách thói quen hàng ngày', "Completed from the daily habits list"),
          });
          if (isCurrentWorkspace()) showToast(trNow(`Đã ghi nhận check-in chuỗi thói quen "${task.title}"!`, `Check-in recorded for "${task.title}".`));
        } catch (habitErr) {
          console.warn('Lỗi ghi nhận check-in thói quen:', habitErr);
        }
      }

      await loadData(activeWorkspace?.id);
    } catch (err) {
      if (!isCurrentWorkspace()) return;
      console.error('Lỗi khi cập nhật trạng thái:', err);
      showToast(trNow('Lỗi khi cập nhật trạng thái công việc', "Could not update the task status."));
      await loadData();
    }
  };

  // Handle scheduling from AI Assistant
  const handleScheduleFromAI = async (newTask: Partial<TimeBlock>) => {
    try {
      const now = new Date();
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const startTime = newTask.startTime || `${todayStr}T15:00:00+07:00`;
      const endTime = newTask.endTime || `${todayStr}T16:00:00+07:00`;

      if (workspaceScope === 'TEAM') {
        if (!activeTeamWorkspace) {
          showToast(trNow('Hãy tạo hoặc tham gia một không gian nhóm trước.', "Create or join a team workspace first."));
          return;
        }
        const title = newTask.title || trNow('Công việc nhóm mới', "New team task");
        const description = newTask.note || (newTask as any).description || undefined;
        const textForType = `${title} ${description || ''}`;
        const inferredType = /(họp|meeting|standup|sync|review|demo)/i.test(textForType)
          ? 'MEETING'
          : /(bug|lỗi|fix|sửa lỗi)/i.test(textForType)
          ? 'BUG'
          : 'TASK';
        const explicitType = String((newTask as any).issueType || '').toUpperCase();
        const finalIssueType = (['TASK', 'STORY', 'BUG', 'MEETING'].includes(explicitType)
          ? explicitType
          : inferredType) as 'TASK' | 'STORY' | 'BUG' | 'MEETING';
        const rawPriority = String((newTask as any).priority || 'MEDIUM').toUpperCase();
        const priority = (['LOW', 'MEDIUM', 'HIGH', 'URGENT'].includes(rawPriority)
          ? rawPriority
          : 'MEDIUM') as 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
        const rawAssigneeId = (newTask as any).assigneeId;
        const assigneeId = typeof rawAssigneeId === 'number' && Number.isFinite(rawAssigneeId) ? rawAssigneeId : undefined;
        const rawStoryPoints = (newTask as any).storyPoints;
        const storyPoints = typeof rawStoryPoints === 'number' && Number.isFinite(rawStoryPoints) ? rawStoryPoints : undefined;
        const dueDate = typeof (newTask as any).dueDate === 'string' && (newTask as any).dueDate.trim()
          ? (newTask as any).dueDate.trim()
          : undefined;

        const created = await teamWorkspaceService.createIssue(activeTeamWorkspace.id, {
          title,
          description,
          issueType: finalIssueType,
          priority,
          storyPoints,
          assigneeId,
          dueDate,
          boardStatus: 'TODO',
          startTime: newTask.startTime || undefined,
          endTime: newTask.startTime ? (newTask.endTime || undefined) : undefined,
        });
        setTeamRefreshNonce((n) => n + 1);
        await loadTeamWorkspaces();
        showToast(trNow(`Trợ lý AI đã thêm ${created.issueKey} vào nhóm "${activeTeamWorkspace.name}"!`, `The AI Assistant added ${created.issueKey} to "${activeTeamWorkspace.name}".`));
        return created;
      }

      const created = await taskService.createTask({
        title: newTask.title || trNow('Công việc mới', "New task"),
        note: newTask.note || (newTask as any).description,
        description: newTask.note || (newTask as any).description,
        startTime,
        endTime,
        categoryType: newTask.categoryType || 'WORK',
        priority: (newTask as any).priority || 'MEDIUM',
        status: newTask.status || 'TODO',
        isAutoScheduled: true,
        workspaceId: activeWorkspace?.id,
      });
      showToast(trNow('Trợ lý AI đã thêm công việc vào lịch thành công!', "The AI Assistant added the task to your calendar."));
      await loadData(activeWorkspace?.id);
      return created;
    } catch (err) {
      console.error('Lỗi xếp lịch AI:', err);
      showToast(formatApiErrorMessage(err, trNow('Lỗi khi lưu công việc từ Trợ lý AI', "Could not save the task from the AI Assistant.")));
      throw err;
    }
  };

  const displayName = currentUser ? currentUser.fullName : tr('Khách', "Guest");

  // Prevent inner calendar-transition-wrapper from double-animating when the outer view-transition-container just mounted
  const calendarViewKey = `${viewMode}-${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}-${String(currentDate.getDate()).padStart(2, '0')}`;
  const currentStageKey = `${activeNav}-${stageNonce}`;
  const initialCalendarViewKeyRef = useRef<string | null>(null);
  const prevStageKeyRef = useRef<string>(currentStageKey);
  if (initialCalendarViewKeyRef.current === null || prevStageKeyRef.current !== currentStageKey) {
    initialCalendarViewKeyRef.current = calendarViewKey;
    prevStageKeyRef.current = currentStageKey;
  }
  const shouldAnimateCalendarInner = calendarViewKey !== initialCalendarViewKeyRef.current;

  // ── Initial Splash Loading Screen (~1s on refresh / visit) ──
  const [showSplash, setShowSplash] = useState(initial);
  const [isSplashFading, setIsSplashFading] = useState(false);

  useEffect(() => {
    const fadeTimer = window.setTimeout(() => setIsSplashFading(true), 350);
    const hideTimer = window.setTimeout(() => setShowSplash(false), 500);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(hideTimer);
    };
  }, []);

  const splashOverlay = showSplash ? (
    <div
      className={`app-splash-screen ${isSplashFading ? 'is-fading' : ''}`}
      data-theme={theme}
      role="status"
      aria-live="polite"
      aria-label={tr("Đang tải SmartTask", "Loading SmartTask")}
    >
      <div className="app-splash-content">
        <div className="app-splash-logo">
          <BrandLogo variant="stacked" height={84} />
        </div>
        <div className="app-splash-text-wrap">
          <Loader2 size={18} className="app-splash-spinner animate-spin" />
          <p className="app-splash-text">{tr("Đang tải SmartTask... Vui lòng chờ...", "Loading SmartTask… Please wait…")}</p>
        </div>
      </div>
    </div>
  ) : null;

  const lazyViewFallback = (
    <div className="lazy-view-fallback" role="status" aria-live="polite">
      <Loader2 size={20} className="animate-spin" />
      <span>{tr("Đang tải giao diện...", "Loading view…")}</span>
    </div>
  );

  const floatingToast = toast ? (
    <div
      key={toast.id}
      className={`smarttask-toast ${toast.isClosing ? 'toast-exit' : 'toast-enter'}`}
      style={{
        position: 'fixed',
        bottom: 24,
        right: 24,
        zIndex: 99999,
        background: theme === 'dark' ? 'rgba(23, 37, 84, 0.96)' : 'rgba(15, 23, 42, 0.94)',
        color: '#FFFFFF',
        padding: '12px 18px',
        borderRadius: 14,
        boxShadow: '0 12px 32px rgba(0,0,0,0.28), 0 2px 8px rgba(0,0,0,0.12)',
        fontSize: '0.88rem',
        fontWeight: 600,
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        border: '1px solid rgba(255, 255, 255, 0.16)',
        backdropFilter: 'blur(16px)',
        WebkitBackdropFilter: 'blur(16px)',
        maxWidth: '90vw',
        pointerEvents: toast.isClosing ? 'none' : 'auto',
      }}
    >
      <div style={{ color: '#10B981', display: 'flex', alignItems: 'center' }}>
        <CheckCircle2 size={18} />
      </div>
      <span style={{ flex: 1 }}>{toast.message}</span>
      <button
        type="button"
        onClick={closeToast}
        style={{
          background: 'none',
          border: 'none',
          color: 'rgba(255, 255, 255, 0.7)',
          cursor: 'pointer',
          padding: 4,
          borderRadius: 6,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          marginLeft: 4,
          transition: 'color 0.15s ease',
        }}
        onMouseEnter={(e) => (e.currentTarget.style.color = '#fff')}
        onMouseLeave={(e) => (e.currentTarget.style.color = 'rgba(255, 255, 255, 0.7)')}
        title={tr("Đóng thông báo", "Dismiss notification")}
      >
        <X size={15} />
      </button>
    </div>
  ) : null;

  // ── Dedicated Full-Page Authentication View (Not a modal/popup) ──
  if (!currentUser) {
    return (
      <>
        {splashOverlay}
        <Suspense fallback={lazyViewFallback}>
          <AuthPage
            onLoginSuccess={handleLoginSuccess}
            theme={theme}
            onToggleTheme={toggleTheme}
          />
        </Suspense>
        {floatingToast}
      </>
    );
  }

  // ── Full-Screen Admin Control Dashboard (Only accessible by website admins) ──
  if (activeNav === 'admin' && isAdminUser(currentUser)) {
    const adminPortalPhase: 'entering' | 'open' | 'exiting' =
      portalTransition === 'to-app'
        ? 'exiting'
        : portalTransition === 'admin-entering'
          ? 'entering'
          : 'open';
    return (
      <>
        {splashOverlay}
        <Suspense fallback={lazyViewFallback}>
          <AdminControlDashboard
            currentUser={currentUser}
            theme={theme}
            portalPhase={adminPortalPhase}
            onToggleTheme={toggleTheme}
            onBackToApp={() => exitAdminPortal()}
            onShowToast={showToast}
          />
        </Suspense>
        {floatingToast}
      </>
    );
  }

  const appPortalClass =
    portalTransition === 'to-admin'
      ? 'is-exiting-to-admin'
      : portalTransition === 'app-entering'
        ? 'is-entering-from-admin'
        : '';

  return (
    <>
      {splashOverlay}
      <div className={`app-layout ${backgroundSettings.backgroundType !== 'NONE' && backgroundSettings.backgroundUrl ? 'has-custom-bg' : ''} ${appPortalClass}`.trim()}>
      {/* ── Personalized Custom Background Layer (Image or Looping Video with Dark Overlay) ── */}
      {backgroundSettings.backgroundType !== 'NONE' && backgroundSettings.backgroundUrl && (
        <div className="app-custom-bg-root">
          {backgroundSettings.backgroundType === 'VIDEO' ? (
            <video
              key={safeVideoBgUrl || backgroundSettings.backgroundUrl}
              src={safeVideoBgUrl || backgroundSettings.backgroundUrl}
              autoPlay
              loop
              muted
              playsInline
              className="app-custom-bg-media"
            />
          ) : (
            <div
              className="app-custom-bg-media"
              style={{ backgroundImage: `url(${backgroundSettings.backgroundUrl})` }}
            />
          )}
          {/* Overlay: Phủ sáng ở light mode, Phủ tối ở dark mode (Tự động thích ứng, tùy chỉnh % trong Cài đặt) */}
          <div
            className="app-custom-bg-overlay"
            style={{
              backgroundColor: theme === 'dark'
                ? `rgba(10, 15, 30, ${(backgroundSettings.overlayDarkness ?? 50) / 100})`
                : `rgba(248, 250, 252, ${(backgroundSettings.overlayDarkness ?? 50) / 100})`,
            }}
          />
        </div>
      )}

      {/* ── Left Sidebar ── */}
      <Sidebar
        categories={categories}
        userName={displayName}
        activeNav={activeNav}
        onNavChange={navigateTo}
        selectedCategory={selectedCategory}
        onSelectCategory={selectCategoryAndNavigate}
        onAddCategory={handleOpenAddCategory}
        onEditCategory={handleOpenEditCategory}
        onDeleteCategory={handleDeleteCategory}
        currentUser={currentUser}
        onOpenAuthModal={handleLogout}
        onOpenSettingsModal={() => navigateTo('settings')}
        onLogout={handleLogout}
        activeWorkspace={activeWorkspace}
        onWorkspaceChange={selectWorkspaceAndNavigate}
        workspaceScope={workspaceScope}
        onWorkspaceScopeChange={handleWorkspaceScopeChange}
        teamWorkspaces={teamWorkspaces}
        activeTeamWorkspace={activeTeamWorkspace}
        teamIssues={activeTeamIssues}
        onSelectTeamWorkspace={(ws) => {
          runNavTransitionWithPreload('team', () => {
            setActiveTeamWorkspace(ws);
            if (!activeNav.startsWith('team-')) {
              setActiveNav('team-board');
            }
          });
        }}
        onReloadTeamWorkspaces={loadTeamWorkspaces}
        onShowToast={showToast}
      />

      {/* ── Center Main Content ── */}
      <main className={`app-main${isStageExiting ? ' is-stage-exiting' : ''}`}>
        {activeNav === 'settings' ? (
          <div key={`${activeNav}-${stageNonce}`} className="view-transition-container" style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
            <Suspense fallback={lazyViewFallback}>
              <SettingsPage
                currentUser={currentUser}
                theme={theme}
                onThemeChange={handleThemeChange}
                onUpdateProfile={handleUpdateProfile}
                onUpdateBackground={(bg) => setBackgroundSettings(bg)}
                onLogout={handleLogout}
                onShowToast={showToast}
                onBackToCalendar={() => navigateTo('calendar')}
                onDirtyChange={(dirty) => setIsSettingsDirty(dirty)}
                onSaveRef={(saveFn) => { settingsSaveRef.current = saveFn; }}
                onCancelRef={(cancelFn) => { settingsCancelRef.current = cancelFn; }}
              />
            </Suspense>
          </div>
        ) : (
          <>
            {publicSystemStatus?.globalAnnouncement &&
              publicSystemStatus.globalAnnouncement.trim().length > 0 &&
              dismissedAnnouncement !== publicSystemStatus.globalAnnouncement && (
                <div
                  role="status"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    padding: '7px 16px',
                    background: 'var(--primary-bg)',
                    color: 'var(--primary-dark)',
                    borderBottom: '1px solid color-mix(in srgb, var(--primary) 22%, var(--border))',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    flexShrink: 0,
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                    <span>{publicSystemStatus.globalAnnouncement}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setDismissedAnnouncement(publicSystemStatus.globalAnnouncement)}
                    style={{ opacity: 0.75, cursor: 'pointer', display: 'inline-flex', padding: 2 }}
                    title={tr("Ẩn thông báo", "Hide announcement")}
                  >
                    <X size={14} />
                  </button>
                </div>
              )}

            {/* Top bar header with Scoped Search, Theme Toggle & Notifications */}
            <TopBar
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              tasks={timeBlocks}
              teamIssues={activeTeamIssues}
              workspaceScope={workspaceScope}
              isPrivacyUnlocked={isPrivacyUnlocked}
              unlockedScheduleIds={unlockedScheduleIds}
              onSelectSearchTask={handleSelectSearchTask}
              onSelectTeamIssue={(issueId) => setFocusTeamIssueId(issueId)}
              theme={theme}
              onToggleTheme={toggleTheme}
              currentUser={currentUser}
              sessionVersion={sessionVersion}
              onOpenAuthModal={() => navigateTo('settings')}
              workspaceName={
                workspaceScope === 'TEAM'
                  ? (activeTeamWorkspace ? `${activeTeamWorkspace.projectKey} · ${activeTeamWorkspace.name}` : tr('Không gian nhóm', 'Team workspace'))
                  : (activeWorkspace?.name || tr('Không gian cá nhân', "Personal workspace"))
              }
              activeNavTitle={
                workspaceScope === 'TEAM'
                  ? (
                      activeNav === 'team-schedule' ? t('nav.teamCalendar') :
                      activeNav === 'team-list' ? t('nav.teamBacklog') :
                      activeNav === 'team-members' ? t('nav.teamSettings') :
                      activeNav === 'team-analytics' ? tr('Tóm tắt hiệu suất', "Performance Summary") :
                      t('nav.teamBoard')
                    )
                  : (
                      activeNav === 'tasks' || activeNav === 'eisenhower' ? t('nav.tasks') :
                      activeNav === 'productivity' ? t('nav.insights') :
                      activeNav === 'notes' ? t('nav.notes') :
                      t('nav.calendar')
                    )
              }
              onSelectTask={async (taskId) => {
                const selection = ++notificationSelection.current;
                const stillSelected = () => selection === notificationSelection.current && isCurrentWorkspace();
                if (!stillSelected()) return;
                const task = timeBlocksById.get(taskId);
                if (task) {
                  handleSelectBlock(task);
                  return;
                }
                for (const tws of teamWorkspaces) {
                  try {
                    if (!stillSelected()) return;
                    const issues = await teamWorkspaceService.getIssues(tws.id);
                    if (!stillSelected()) return;
                    const matched = issues.find((it) => it.id === taskId);
                    if (matched) {
                      try {
                        localStorage.setItem('smarttask_workspace_scope', 'TEAM');
                      } catch {}
                      setWorkspaceScope('TEAM');
                      setActiveTeamWorkspace(tws);
                      setActiveNav('team-board');
                      setFocusTeamIssueId(matched.id);
                      return;
                    }
                  } catch {}
                }
                try {
                  if (!stillSelected()) return;
                  const pendingInvites = await scheduleShareService.getIncomingInvitations('PENDING');
                  if (!stillSelected()) return;
                  if (pendingInvites.some((inv) => inv.taskId === taskId)) {
                    setWorkspaceScope('PERSONAL');
                    setActiveNav('calendar');
                    setIsInvitationsModalOpen(true);
                    return;
                  }
                } catch {}
                if (stillSelected()) showToast(trNow(`Đã chọn thông báo liên quan đến công việc #${taskId}`, `Selected the notification for task #${taskId}.`));
              }}
            />

            {/* Content Body: Team Workspace (Jira) OR Personal Calendar / Tasks / Productivity + Right AI Panel */}
            <div className="content-body" ref={contentBodyRef}>
              {workspaceScope === 'TEAM' ? (
                <Suspense fallback={lazyViewFallback}>
                  <TeamWorkspaceView
                    workspace={activeTeamWorkspace}
                    activeTab={
                      (activeNav.startsWith('team-') ? activeNav : 'team-board') as TeamViewTab
                    }
                    onTabChange={(tab) => navigateTo(tab)}
                    currentUserEmail={currentUser?.email}
                    focusIssueId={focusTeamIssueId}
                    onFocusIssueHandled={() => setFocusTeamIssueId(null)}
                    refreshNonce={teamRefreshNonce}
                    onIssuesChange={setActiveTeamIssues}
                    onTeamCreated={(ws) => {
                      setActiveTeamWorkspace(ws);
                      setActiveNav('team-board');
                    }}
                    onRefreshWorkspaces={loadTeamWorkspaces}
                    onShareIssue={(issue) => setShareModalTarget({ taskId: issue.id, title: `${issue.issueKey} · ${issue.title}` })}
                    onShowToast={showToast}
                  />
                </Suspense>
              ) : activeNav === 'tasks' || activeNav === 'eisenhower' ? (
                /* ── Full Task Management & Eisenhower Matrix View (Tab "Công việc") ── */
                <div key={`${activeNav}-${stageNonce}`} style={{ flex: 1, overflowY: 'auto' }} className="view-transition-container">
                  <Suspense fallback={lazyViewFallback}>
                    <TasksView
                      tasks={displayedBlocks}
                      categories={categories}
                      isPrivacyUnlocked={isPrivacyUnlocked}
                      unlockedScheduleIds={unlockedScheduleIds}
                      onUnlockSingle={handleUnlockSingleSchedule}
                      onAddTask={() => {
                        openTaskModal(null);
                      }}
                      onAddQuadrantTask={(quadrant) => {
                        openTaskModal({
                          title: '',
                          categoryType: 'WORK',
                          eisenhowerQuadrant: quadrant,
                          priority:
                            quadrant === 'DO_FIRST'
                              ? 'URGENT'
                              : quadrant === 'SCHEDULE'
                                ? 'HIGH'
                                : quadrant === 'DELEGATE'
                                  ? 'MEDIUM'
                                  : 'LOW',
                        });
                      }}
                      onEditTask={handleSelectBlock}
                      onDeleteTask={handleDeleteTask}
                      onToggleStatus={handleToggleStatus}
                      onShowToast={showToast}
                      onReload={() => loadData(activeWorkspace?.id)}
                    />
                  </Suspense>
                </div>
              ) : activeNav === 'productivity' ? (
                /* ── Productivity Dashboard & AI Coach View (Tab "Báo cáo năng suất") ── */
                <div key={`${activeNav}-${stageNonce}`} style={{ flex: 1, overflowY: 'auto' }} className="view-transition-container">
                  <Suspense fallback={lazyViewFallback}>
                    <ProductivityDashboard
                      onShowToast={showToast}
                      onNavigateToCalendar={() => navigateTo('calendar')}
                      isPrivacyUnlocked={isPrivacyUnlocked}
                      unlockedScheduleIds={unlockedScheduleIds}
                    />
                  </Suspense>
                </div>
              ) : activeNav === 'notes' ? (
                /* ── Personal Rich-Text Notes View (Tab "Ghi chú") ── */
                <div key={`${activeNav}-${stageNonce}`} style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }} className="view-transition-container">
                  <Suspense fallback={lazyViewFallback}>
                    <NotesView
                      workspaceId={activeWorkspace?.id ?? null}
                      workspaceName={activeWorkspace?.name}
                      isPrivacyUnlocked={isPrivacyUnlocked}
                      onShowToast={showToast}
                    />
                  </Suspense>
                </div>
              ) : (
                /* ── Weekly / Monthly Calendar Section (Tab "Lịch của tôi") ── */
                <div key={`${activeNav}-${stageNonce}`} className="calendar-section view-transition-container">
                  {/* Hero Header with Add Task Button */}
                  <div className="page-content" style={{ padding: '16px 0 0' }}>
                    <CalendarControls
                      userName={displayName}
                      timeBlocks={timeBlocks}
                      onSelectTask={(task) => handleSelectSearchTask(task.id)}
                      currentWeekText={currentWeekText}
                      viewMode={viewMode}
                      onViewModeChange={handleViewModeChange}
                      onPrevWeek={handlePrevDate}
                      onNextWeek={handleNextDate}
                      onToday={handleToday}
                      categories={categories}
                      selectedCategory={selectedCategory}
                      onToggleCategory={(catName) => {
                        setSelectedCategory((prev) => (prev === catName ? null : catName));
                      }}
                      statusFilter={statusFilter}
                      onStatusFilterChange={setStatusFilter}
                      onAddTaskClick={() => {
                        openTaskModal(null);
                      }}
                      onAutoScheduleClick={() => setIsAutoScheduleModalOpen(true)}
                      isPrivacyUnlocked={isPrivacyUnlocked || unlockedScheduleIds.size > 0}
                      isGlobalPrivacyUnlocked={isPrivacyUnlocked}
                      unlockedScheduleIds={unlockedScheduleIds}
                      onUnlockSingle={handleUnlockSingleSchedule}
                      onTogglePrivacyLock={handleTogglePrivacyLock}
                      onUnlockSuccess={handleUnlockSuccess}
                      pendingInvitationsCount={pendingInvitationsCount}
                      onOpenInvitationsClick={() => setIsInvitationsModalOpen(true)}
                    />
                  </div>

                  {/* Dynamic View: Month Grid OR Weekly/Daily Hourly Timeline Grid */}
                  <div
                    key={calendarViewKey}
                    className={`calendar-transition-wrapper${shouldAnimateCalendarInner ? ' is-switching' : ''}`}
                  >
                    {viewMode === 'month' ? (
                      <Suspense fallback={lazyViewFallback}>
                        <MonthCalendar
                          currentDate={currentDate}
                          timeBlocks={displayedBlocks}
                          categories={categories}
                          selectedCategory={selectedCategory}
                          statusFilter={statusFilter}
                          onSelectBlock={handleSelectBlock}
                          onAddAtDate={handleAddAtDate}
                          onDeleteTask={handleDeleteTask}
                          onToggleTaskStatus={handleToggleTaskStatus}
                          onDuplicateTask={async (task) => {
                            try {
                              await taskService.createTask({
                                ...task,
                                id: undefined,
                                categoryId: task.categoryId,
                                title: task.title,
                                status: 'TODO',
                                isLocked: false,
                                workspaceId: activeWorkspace?.id,
                              });
                              showToast(trNow('Đã nhân bản công việc!', "Task duplicated."));
                              await loadData(activeWorkspace?.id);
                            } catch (err) {
                              showToast(formatApiErrorMessage(err, trNow('Không thể nhân bản công việc.', "Could not duplicate the task.")));
                            }
                          }}
                          onReload={() => loadData(activeWorkspace?.id)}
                          onShowToast={showToast}
                          onJumpToDate={(d) => setCurrentDate(d)}
                          activeWorkspaceId={activeWorkspace?.id}
                          onToggleTaskLock={async (id, locked) => {
                            if (locked && authService.needsPasswordSetupForPrivacyLock(currentUser)) {
                              setPendingMonthLockForGoogle(id);
                              return;
                            }
                            try {
                              await taskService.updateTask(id, { isLocked: locked });
                              await loadData(activeWorkspace?.id);
                            } catch (err) {
                              showToast(formatApiErrorMessage(err, trNow('Không thể cập nhật khóa riêng tư.', "Could not update the privacy lock.")));
                            }
                          }}
                          isPrivacyUnlocked={isPrivacyUnlocked}
                          unlockedScheduleIds={unlockedScheduleIds}
                          onUnlockSingle={handleUnlockSingleSchedule}
                          onUnlockSuccess={handleUnlockSuccess}
                          onLockSingle={handleLockSingleSchedule}
                          onTogglePrivacyLock={handleTogglePrivacyLock}
                        />
                      </Suspense>
                    ) : (
                      <WeeklyCalendar
                        focusedTaskId={focusedCalendarTaskId}
                        days={activeDays}
                        timeBlocks={displayedBlocks}
                        categories={categories}
                        selectedCategory={selectedCategory}
                        statusFilter={statusFilter}
                        onSelectBlock={handleSelectBlock}
                        onAddAtSlot={handleAddAtSlot}
                        onRescheduleTask={handleRescheduleTask}
                        onReload={() => loadData(activeWorkspace?.id)}
                        onShowToast={showToast}
                        onJumpToDate={(date) => setCurrentDate(date)}
                        onDeleteTask={handleDeleteTask}
                        onToggleTaskStatus={handleToggleTaskStatus}
                        isPrivacyUnlocked={isPrivacyUnlocked}
                        unlockedScheduleIds={unlockedScheduleIds}
                        onUnlockSingle={handleUnlockSingleSchedule}
                        onUnlockSuccess={handleUnlockSuccess}
                        onLockSingle={handleLockSingleSchedule}
                        onTogglePrivacyLock={handleTogglePrivacyLock}
                        onShareBlock={(block) => setShareModalTarget({ taskId: block.taskId ?? block.id, title: block.title })}
                      />
                    )}
                  </div>

                  {/* Thanh thống kê tuần: dẹp xuống mỏng gọn, thanh mảnh ở chân lịch */}
                  <StatsBar stats={computedWeekStats} />
                </div>
              )}

              {/* ── Resizer Splitter Bar (Drag to resize AI Panel width: 190px - 300px, default 268px) ── */}
              {!isAiPanelCollapsed && (
                <div
                  className={`ai-panel-resizer ${isResizingAiPanel ? 'resizing' : ''}`}
                  onMouseDown={handleMouseDownResize}
                  onDoubleClick={() => {
                    setAiPanelWidth(268);
                    try {
                      localStorage.setItem('smarttask_ai_panel_width_v2', '268');
                    } catch {}
                    showToast(trNow('Đã đặt lại kích thước Trợ lý AI về 268px', "Reset the AI Assistant width to 268 px."));
                  }}
                  title={tr("Kéo để đổi cỡ Trợ lý AI (190px – 300px, nhấp đúp để đặt lại 268px)", "Drag to resize the AI Assistant (190–300 px); double-click to reset to 268 px")}
                >
                  <div className="resizer-handle-pill" />
                </div>
              )}

              {/* ── Right Panel: AI Assistant SmartTask ── */}
              <AIAssistantPanel
                width={aiPanelWidth}
                isCollapsed={isAiPanelCollapsed}
                onToggleCollapse={handleToggleAiPanelCollapse}
                onResetWidth={() => {
                  setAiPanelWidth(268);
                  try {
                    localStorage.setItem('smarttask_ai_panel_width_v2', '268');
                  } catch {}
                  showToast(trNow('Đã đặt lại kích thước Trợ lý AI về 268px', "Reset the AI Assistant width to 268 px."));
                }}
                currentDate={currentDate}
                scope={workspaceScope}
                teamWorkspace={workspaceScope === 'TEAM' ? activeTeamWorkspace : null}
                teamWorkspaces={teamWorkspaces}
                onTeamWorkspaceUpdated={(updated) => {
                  setTeamWorkspaces((prev) => prev.map((w) => (w.id === updated.id ? updated : w)));
                  setActiveTeamWorkspace((prev) => (prev && prev.id === updated.id ? updated : prev));
                }}
                activeWorkspace={workspaceScope === 'PERSONAL' ? activeWorkspace : null}
                onShowToast={showToast}
                onImportApplied={() => loadData(activeWorkspace?.id)}
                onScheduleTask={handleScheduleFromAI}
                onEditTaskDetails={(info) => {
                  if (workspaceScope === 'TEAM' && activeTeamWorkspace && info?.id) {
                    setFocusTeamIssueId(info.id);
                    return;
                  }
                  openTaskModal({
                    id: info.id,
                    taskId: info.id,
                    title: info.title,
                    note: info.note,
                    description: info.description || info.note,
                    startTime: `${info.date}T${info.startTime}:00+07:00`,
                    endTime: `${info.date}T${info.endTime}:00+07:00`,
                    priority: info.priority || 'MEDIUM',
                    categoryType: info.categoryType || 'WORK',
                    status: 'TODO',
                  });
                }}
              />
            </div>
          </>
        )}
      </main>

      {/* ── Add / Edit / Delete Task Modal ── */}
      <TaskModal
        isOpen={isModalOpen}
        onClose={closeTaskModal}
        onSave={handleSaveTask}
        onDelete={handleDeleteTask}
        onOpenShare={(taskId, taskTitle) => {
          closeTaskModal();
          setShareModalTarget({ taskId, title: taskTitle });
        }}
        onLeaveSharedTask={async (taskId) => {
          try {
            await scheduleShareService.leaveSharedTask(taskId);
            await Promise.all([loadData(activeWorkspace?.id), loadPendingInvitationsCount()]);
            showToast(trNow('Đã rời khỏi lịch trình được chia sẻ.', "You left the shared schedule."));
          } catch (err) {
            showToast(formatApiErrorMessage(err, trNow('Không thể rời khỏi lịch trình.', "Could not leave the schedule.")));
          }
        }}
        categories={categories}
        initialData={editingBlock}
      />

      {/* ── Schedule Share & Participant Permissions Modal ── */}
      {(loadedLazyModals.share || Boolean(shareModalTarget)) && (
        <Suspense fallback={null}>
          <ScheduleShareModal
            isOpen={Boolean(shareModalTarget)}
            taskId={shareModalTarget?.taskId ?? null}
            initialTitle={shareModalTarget?.title}
            onClose={() => setShareModalTarget(null)}
            onShareUpdated={() => {
              void loadData(activeWorkspace?.id);
              void loadPendingInvitationsCount();
            }}
          />
        </Suspense>
      )}

      {/* ── Incoming Schedule Invitations Modal ── */}
      {(loadedLazyModals.invitations || isInvitationsModalOpen) && (
        <Suspense fallback={null}>
          <ScheduleInvitationsModal
            isOpen={isInvitationsModalOpen}
            onClose={() => setIsInvitationsModalOpen(false)}
            onResponded={() => {
              void loadData(activeWorkspace?.id);
              void loadPendingInvitationsCount();
            }}
            onOpenTaskOnCalendar={(taskId, startTime) => {
              try {
                localStorage.setItem('smarttask_workspace_scope', 'PERSONAL');
              } catch {}
              setWorkspaceScope('PERSONAL');
              setActiveNav('calendar');
              if (startTime) {
                const dt = new Date(startTime);
                if (Number.isFinite(dt.getTime())) {
                  setCurrentDate(dt);
                }
              }
              setFocusedCalendarTaskId(taskId);
            }}
          />
        </Suspense>
      )}

      {/* ── Deep-Link Preview Modal (?shareSchedule=... or ?joinTeam=...) ── */}
      {showScheduleDeepLink && cachedDeepLinkSchedule && typeof document !== 'undefined' && createPortal(
        <div
          className={`settings-custom-modal-backdrop${isClosingScheduleDeepLink ? ' is-closing' : ''}`}
          onClick={() => !isJoiningDeepLink && setDeepLinkSchedulePreview(null)}
        >
          <div
            className={`settings-custom-modal${isClosingScheduleDeepLink ? ' is-closing' : ''}`}
            style={{ maxWidth: 460 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="settings-modal-header">
              <div className="settings-modal-title-group">
                <Link2 size={18} style={{ color: 'var(--primary)' }} />
                <h3 className="settings-modal-title">{tr("Lời mời tham gia lịch trình", "Schedule invitation")}</h3>
              </div>
              <button type="button" className="close-btn" onClick={() => setDeepLinkSchedulePreview(null)} title={tr("Đóng", "Close")}>
                <X size={18} />
              </button>
            </div>
            <div className="settings-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text)' }}>
                {cachedDeepLinkSchedule.taskTitle}
              </div>
              {cachedDeepLinkSchedule.description && (
                <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                  {cachedDeepLinkSchedule.description}
                </p>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: '0.82rem', color: 'var(--text-3)' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Users size={14} /> {tr("Người chia sẻ:", "Shared by:")} <strong>{cachedDeepLinkSchedule.ownerName}</strong> ({cachedDeepLinkSchedule.participantCount} {tr('thành viên', cachedDeepLinkSchedule.participantCount === 1 ? 'member' : 'members')})
                </span>
                {cachedDeepLinkSchedule.startTime && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Clock size={14} /> {new Date(cachedDeepLinkSchedule.startTime).toLocaleString(isEnglish ? 'en-GB' : 'vi-VN')}
                  </span>
                )}
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Calendar size={14} /> {tr("Quyền tham gia:", "Access:")} <strong>{cachedDeepLinkSchedule.shareLinkPermission === 'EDITOR' ? tr('Có thể sửa', "Can edit") : tr('Chỉ xem', 'View only')}</strong>
                </span>
              </div>
            </div>
            <div className="settings-modal-footer">
              <button type="button" className="btn-modal-cancel" onClick={() => setDeepLinkSchedulePreview(null)}>
                {tr("Đóng", "Close")}
              </button>
              <button
                type="button"
                className="btn-modal-confirm"
                disabled={isJoiningDeepLink || cachedDeepLinkSchedule.alreadyJoined}
                onClick={async () => {
                  setIsJoiningDeepLink(true);
                  try {
                    const joined = await scheduleShareService.joinByShareLink(cachedDeepLinkSchedule.shareCode);
                    setDeepLinkSchedulePreview(null);
                    setWorkspaceScope('PERSONAL');
                    setActiveNav('calendar');
                    if (joined.startTime) {
                      const dt = new Date(joined.startTime);
                      if (Number.isFinite(dt.getTime())) setCurrentDate(dt);
                    }
                    setFocusedCalendarTaskId(joined.taskId);
                    await Promise.all([loadData(activeWorkspace?.id), loadPendingInvitationsCount()]);
                    showToast(trNow(`Đã tham gia lịch trình "${joined.taskTitle}"!`, `You joined the schedule "${joined.taskTitle}".`));
                  } catch (err) {
                    showToast(formatApiErrorMessage(err, trNow('Không thể tham gia lịch trình.', "Could not join the schedule.")));
                  } finally {
                    setIsJoiningDeepLink(false);
                  }
                }}
              >
                {isJoiningDeepLink ? <Loader2 size={14} /> : <Check size={15} />}
                <span>{cachedDeepLinkSchedule.alreadyJoined ? tr('Bạn đã tham gia lịch này', "You already joined this schedule") : tr('Tham gia lịch trình', 'Join schedule')}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {showTeamDeepLink && cachedDeepLinkTeam && typeof document !== 'undefined' && createPortal(
        <div
          className={`settings-custom-modal-backdrop${isClosingTeamDeepLink ? ' is-closing' : ''}`}
          onClick={() => !isJoiningDeepLink && setDeepLinkTeamPreview(null)}
        >
          <div
            className={`settings-custom-modal${isClosingTeamDeepLink ? ' is-closing' : ''}`}
            style={{ maxWidth: 460 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="settings-modal-header">
              <div className="settings-modal-title-group">
                <Users size={18} style={{ color: 'var(--primary)' }} />
                <h3 className="settings-modal-title">{tr("Tham gia không gian nhóm", "Join team workspace")}</h3>
              </div>
              <button type="button" className="close-btn" onClick={() => setDeepLinkTeamPreview(null)} title={tr("Đóng", "Close")}>
                <X size={18} />
              </button>
            </div>
            <div
              className="settings-modal-body"
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                textAlign: 'center',
                gap: 10,
              }}
            >
              <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text)', lineHeight: 1.5 }}>
                <strong>{cachedDeepLinkTeam.preview.ownerName || tr('Trưởng nhóm', "Team lead")}</strong> {tr("đã mời bạn vào không gian này. Bạn có muốn tham gia không?", "invited you to this workspace. Would you like to join?")}
              </p>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span className="workspace-key-pill">{cachedDeepLinkTeam.preview.projectKey}</span>
                <strong style={{ fontSize: '1.05rem', color: 'var(--text)' }}>{cachedDeepLinkTeam.preview.name}</strong>
              </div>
              {cachedDeepLinkTeam.preview.description && (
                <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-muted)' }}>
                  {cachedDeepLinkTeam.preview.description}
                </p>
              )}
              <div style={{ fontSize: '0.84rem', color: 'var(--text-3)', fontStyle: 'italic' }}>
                {tr(`Nhóm hiện đang có ${cachedDeepLinkTeam.preview.memberCount} thành viên.`, `This team has ${cachedDeepLinkTeam.preview.memberCount} ${cachedDeepLinkTeam.preview.memberCount === 1 ? 'member' : 'members'}.`)}
              </div>
            </div>
            <div className="settings-modal-footer">
              <button type="button" className="btn-modal-cancel" onClick={() => setDeepLinkTeamPreview(null)}>
                {tr("Đóng", "Close")}
              </button>
              <button
                type="button"
                className="btn-modal-confirm"
                disabled={isJoiningDeepLink || cachedDeepLinkTeam.preview.alreadyMember}
                onClick={async () => {
                  setIsJoiningDeepLink(true);
                  try {
                    const joined = await teamWorkspaceService.joinByInviteCode(cachedDeepLinkTeam.code);
                    setDeepLinkTeamPreview(null);
                    try {
                      localStorage.setItem('smarttask_workspace_scope', 'TEAM');
                    } catch {}
                    setWorkspaceScope('TEAM');
                    setActiveTeamWorkspace(joined);
                    setActiveNav('team-board');
                    await loadTeamWorkspaces();
                    showToast(trNow(`Đã tham gia không gian nhóm "${joined.name}"!`, `You joined the team workspace "${joined.name}".`));
                  } catch (err) {
                    showToast(formatApiErrorMessage(err, trNow('Không thể tham gia không gian nhóm.', "Could not join the team workspace.")));
                  } finally {
                    setIsJoiningDeepLink(false);
                  }
                }}
              >
                {isJoiningDeepLink ? <Loader2 size={14} /> : <Check size={15} />}
                <span>{cachedDeepLinkTeam.preview.alreadyMember ? tr('Bạn đã là thành viên', "You are already a member") : tr('Tham gia nhóm ngay', 'Join team')}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ── Category Management Modal (Add / Edit / Delete) ── */}
      {(loadedLazyModals.category || isCategoryModalOpen) && (
        <Suspense fallback={null}>
          <CategoryModal
            isOpen={isCategoryModalOpen}
            onClose={closeCategoryModal}
            onSave={handleSaveCategory}
            onDelete={handleDeleteCategory}
            category={editingCategory}
          />
        </Suspense>
      )}

      {/* ── Auto Schedule Modal ── */}
      {(loadedLazyModals.autoSchedule || isAutoScheduleModalOpen) && (
        <Suspense fallback={null}>
          <AutoScheduleModal
            isOpen={isAutoScheduleModalOpen}
            onClose={() => setIsAutoScheduleModalOpen(false)}
            workspaceId={activeWorkspace?.id}
            onApplied={() => loadData(activeWorkspace?.id)}
            onShowToast={showToast}
          />
        </Suspense>
      )}

      {/* ── Modal Cảnh báo thay đổi chưa lưu khi chuyển trang (Navigation Exit) ── */}
      {shouldRenderUnsavedExit && typeof document !== 'undefined' && createPortal(
        <div
          className={`settings-custom-modal-backdrop${isClosingUnsavedExit ? ' is-closing' : ''}`}
          onClick={() => setShowUnsavedExitModal(false)}
        >
          <div
            className={`settings-custom-modal${isClosingUnsavedExit ? ' is-closing' : ''}`}
            style={{ maxWidth: 460 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="settings-modal-header">
              <div className="settings-modal-title-group">
                <AlertTriangle size={20} style={{ color: '#F59E0B' }} />
                <h3 className="settings-modal-title">{tr("Bạn có thay đổi chưa lưu", "You have unsaved changes")}</h3>
              </div>
              <button
                type="button"
                className="close-btn"
                onClick={() => setShowUnsavedExitModal(false)}
                title={tr("Đóng", "Close")}
              >
                <X size={18} />
              </button>
            </div>

            <div className="settings-modal-body">
              <p className="settings-modal-desc">
                {tr("Bạn vừa thay đổi cài đặt hoặc cấu hình khung giờ mà chưa lưu lại. Bạn có muốn lưu các thiết lập này trước khi rời đi không?", "You changed your settings or time slots without saving. Would you like to save them before leaving?")}
              </p>
            </div>

            <div className="settings-modal-footer">
              <button
                type="button"
                className="btn-modal-cancel"
                onClick={() => {
                  setShowUnsavedExitModal(false);
                  setPendingNav(null);
                }}
              >
                {tr("Ở lại", "Stay")}
              </button>
              <button
                type="button"
                className="btn-modal-discard"
                onClick={() => {
                  settingsCancelRef.current?.();
                  setIsSettingsDirty(false);
                  setShowUnsavedExitModal(false);
                  if (pendingNav) {
                    const target = pendingNav;
                    setPendingNav(null);
                    if (target === 'admin') {
                      enterAdminPortal();
                    } else {
                      runNavTransitionWithPreload(getChunkKeyForNav(target), () => setActiveNav(target));
                    }
                  }
                }}
              >
                {tr("Không lưu (Bỏ qua)", "Discard changes")}
              </button>
              <button
                type="button"
                className="btn-modal-confirm"
                onClick={async () => {
                  if (settingsSaveRef.current) {
                    const saved = await settingsSaveRef.current();
                    if (saved === false) return;
                  }
                  setIsSettingsDirty(false);
                  setShowUnsavedExitModal(false);
                  if (pendingNav) {
                    const target = pendingNav;
                    setPendingNav(null);
                    if (target === 'admin') {
                      enterAdminPortal();
                    } else {
                      runNavTransitionWithPreload(getChunkKeyForNav(target), () => setActiveNav(target));
                    }
                  }
                }}
              >
                <Check size={15} />
                <span>{tr("Lưu thiết lập", "Save settings")}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ── Google Account Link Prompt before locking schedule ── */}
      <GoogleAccountLinkModal
        isOpen={pendingMonthLockForGoogle !== null}
        onClose={() => setPendingMonthLockForGoogle(null)}
        onSuccess={async () => {
          const targetId = pendingMonthLockForGoogle;
          setPendingMonthLockForGoogle(null);
          if (targetId !== null) {
            await taskService.updateTask(targetId, { isLocked: true });
            await loadData(activeWorkspace?.id);
            showToast(trNow('Đã tạo tài khoản SmartTask và khóa lịch trình!', "Your SmartTask account was created and the event was locked."));
          }
        }}
      />

      {/* ── Logout Transition Overlay (0.5s smooth sign-out screen) ── */}
      {isLoggingOut && typeof document !== 'undefined' && createPortal(
        <div className="logout-transition-overlay" role="status" aria-live="polite" aria-busy="true">
          <div className="logout-transition-card">
            <div className="logout-transition-spinner-wrap">
              <Loader2 size={28} className="logout-transition-spinner" />
            </div>
            <div className="logout-transition-title">
              {isEnglish ? 'Signing out...' : 'Đang đăng xuất...'}
            </div>
            <div className="logout-transition-sub">
              {isEnglish
                ? 'Ending your session securely'
                : 'Đang kết thúc phiên làm việc an toàn'}
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
    {floatingToast}
    </>
  );
}
