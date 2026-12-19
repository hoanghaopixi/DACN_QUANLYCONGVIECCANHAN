import { useState, useEffect, useLayoutEffect, useCallback, useRef, useMemo } from 'react';
import { Search, Bell, ChevronRight, X, Clock, Check, LocateFixed, Loader2, MapPin, RefreshCw } from 'lucide-react';
import ThemeToggle from './ThemeToggle';
import NotificationDropdown from './NotificationDropdown';
import { notificationService } from '../services/notificationService';
import { getSessionVersion } from '../services/api';
import { authService } from '../services/authService';
import { realtimeService } from '../services/realtimeService';
import { browserNotificationService } from '../services/browserNotificationService';
import {
  locationService,
  GeoPermissionState,
  LocationFailureReason,
  LocationRequestError,
  UserCoordinates,
  sanitizeRealAreaName,
  formatCoordinatesLabel,
} from '../services/locationService';
import { TimeBlock } from '../types';
import { TeamIssueItem } from '../services/teamWorkspaceService';
import { formatApiErrorMessage } from '../utils/apiErrorHandler';
import { matchesSearch } from '../utils/vietnameseSearch';
import { getStoredTimezone, getTimezoneOption } from '../utils/timezones';
import { useLanguage } from '../i18n/LanguageContext';
import { useModalAnimation } from '../hooks/useModalAnimation';
import './TopBar.css';

interface TopBarProps {
  currentDateText?: string;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  currentUser: { token: string; email: string; fullName: string; role: string; avatarUrl?: string } | null;
  sessionVersion?: number;
  onOpenAuthModal?: () => void;
  onSelectTask?: (taskId: number) => void;
  onSelectSearchTask?: (taskId: number) => void;
  onSelectTeamIssue?: (issueId: number) => void;
  tasks?: TimeBlock[];
  teamIssues?: TeamIssueItem[];
  workspaceScope?: 'PERSONAL' | 'TEAM';
  isPrivacyUnlocked?: boolean;
  unlockedScheduleIds?: Set<number>;
  workspaceName?: string;
  activeNavTitle?: string;
}

interface UnifiedSearchItem {
  id: number;
  title: string;
  keyPrefix?: string;
  meta: string;
  statusLabel: string;
  statusClass: string;
  isDone: boolean;
}

const englishTopBarCount = new Intl.NumberFormat('en-GB');

function formatLiveClock(date: Date, timeZone: string, isEnglish: boolean): string {
  const tzOpt = getTimezoneOption(timeZone);
  const locale = isEnglish ? 'en-GB' : 'vi-VN';
  try {
    const parts = new Intl.DateTimeFormat(locale, {
      timeZone: tzOpt.iana,
      weekday: isEnglish ? 'short' : 'long',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);
    const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? '';
    return `${part('weekday')}, ${part('day')}/${part('month')}/${part('year')} · ${part('hour')}:${part('minute')} (${tzOpt.offset})`;
  } catch {
    return date.toLocaleString(locale);
  }
}

export default function TopBar({
  searchQuery,
  onSearchChange,
  theme,
  onToggleTheme,
  currentUser,
  sessionVersion,
  onSelectTask,
  onSelectSearchTask,
  onSelectTeamIssue,
  tasks = [],
  teamIssues = [],
  workspaceScope = 'PERSONAL',
  isPrivacyUnlocked = false,
  unlockedScheduleIds,
  workspaceName,
  activeNavTitle,
}: TopBarProps) {
  const { t, isEnglish } = useLanguage();
  const tr = (vi: string, en: string) => isEnglish ? en : vi;
  const formatCount = (count: number) => isEnglish ? englishTopBarCount.format(count) : String(count);
  const isTeamScope = workspaceScope === 'TEAM';
  const [userTimezone, setUserTimezone] = useState<string>(() => getStoredTimezone());
  const [isNotificationOpen, setIsNotificationOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isSearchDropdownMounted, setIsSearchDropdownMounted] = useState(false);
  const [isSearchDropdownVisible, setIsSearchDropdownVisible] = useState(false);
  const [activeSearchIndex, setActiveSearchIndex] = useState(0);
  const [geoState, setGeoState] = useState<GeoPermissionState>('prompt');
  const [geoIssue, setGeoIssue] = useState<LocationFailureReason | null>(null);
  const [geoNativeDetail, setGeoNativeDetail] = useState<string>('');
  const [geoAreaName, setGeoAreaName] = useState<string>(() => {
    const cached = locationService.getCachedCoords();
    return sanitizeRealAreaName(cached?.areaName);
  });
  const [hasManualCoords, setHasManualCoords] = useState<boolean>(() => Boolean(locationService.getCachedCoords()?.isManual));
  const [isLocating, setIsLocating] = useState(false);
  const [isLocationPopoverOpen, setIsLocationPopoverOpen] = useState(false);
  const {
    shouldRender: shouldRenderLocationPopover,
    isClosing: isLocationPopoverClosing,
  } = useModalAnimation(isLocationPopoverOpen, 190);
  const [manualAreaInput, setManualAreaInput] = useState('');
  const [isSavingManualArea, setIsSavingManualArea] = useState(false);
  const [manualAreaError, setManualAreaError] = useState<{ cause: unknown } | null>(null);
  const isMountedRef = useRef(true);
  const isLocatingRef = useRef(false);
  const geoPermSeqRef = useRef(0);
  const autoPosSeqRef = useRef(0);
  const manualPosSeqRef = useRef(0);
  const locationContainerRef = useRef<HTMLDivElement | null>(null);
  const notifTimerRef = useRef<NodeJS.Timeout | null>(null);
  const searchContainerRef = useRef<HTMLDivElement | null>(null);
  const badgeRevision = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    let active = true;

    const inferUnsupportedIssue = (): LocationFailureReason =>
      typeof window !== 'undefined' &&
      typeof window.isSecureContext === 'boolean' &&
      !window.isSecureContext
        ? 'INSECURE_CONTEXT'
        : 'UNSUPPORTED';

    const refreshPositionWhenGranted = () => {
      if (isLocatingRef.current) return;
      const cached = locationService.getCachedCoords();
      const cachedRealName = sanitizeRealAreaName(cached?.areaName);
      if (cachedRealName) setGeoAreaName(cachedRealName);
      if (cached?.isManual && cachedRealName) setHasManualCoords(true);
      if (cached && locationService.isCoordsFresh(cached)) return;
      const posSeq = ++autoPosSeqRef.current;
      locationService
        .requestCurrentPosition(false)
        .then((coords) => {
          if (!active || isLocatingRef.current || posSeq !== autoPosSeqRef.current) return;
          setGeoState('granted');
          setGeoIssue(null);
          setGeoNativeDetail('');
          setHasManualCoords(Boolean(coords.isManual));
          setGeoAreaName(
            sanitizeRealAreaName(coords.areaName) ||
              formatCoordinatesLabel(coords.latitude, coords.longitude)
          );
        })
        .catch((err) => {
          if (!active || isLocatingRef.current || posSeq !== autoPosSeqRef.current) return;
          if (err instanceof LocationRequestError) {
            setGeoState(err.permissionState);
            setGeoIssue(err.reason === 'SITE_DENIED' ? null : err.reason);
            setGeoNativeDetail(err.nativeMessage || '');
          }
        });
    };

    const syncPermission = () => {
      // Không để sự kiện focus/visibilitychange hủy hoặc làm kẹt lượt bấm định vị đang chạy.
      if (isLocatingRef.current) return;
      const permSeq = ++geoPermSeqRef.current;
      locationService.checkPermissionState().then((state) => {
        if (!active || isLocatingRef.current || permSeq !== geoPermSeqRef.current) return;
        setGeoState(state);
        if (state === 'unsupported') {
          autoPosSeqRef.current++;
          setGeoIssue(inferUnsupportedIssue());
          return;
        }
        if (state === 'denied' || state === 'prompt') {
          autoPosSeqRef.current++;
          setGeoIssue(null);
          return;
        }
        setGeoIssue((prev) =>
          prev === 'SITE_DENIED' || prev === 'UNSUPPORTED' || prev === 'INSECURE_CONTEXT'
            ? null
            : prev
        );
        refreshPositionWhenGranted();
      });
    };

    syncPermission();
    const unsubscribePerm = locationService.subscribePermissionChange((nextState) => {
      if (!active || isLocatingRef.current) return;
      geoPermSeqRef.current++;
      setGeoState(nextState);
      if (nextState === 'granted') {
        setGeoIssue(null);
        refreshPositionWhenGranted();
      } else if (nextState === 'unsupported') {
        autoPosSeqRef.current++;
        setGeoIssue(inferUnsupportedIssue());
      } else {
        autoPosSeqRef.current++;
        setGeoIssue(null);
      }
    });

    const handleLocationUpdated = (e: Event) => {
      if (!active) return;
      const coords = (e as CustomEvent<UserCoordinates | null>).detail;
      if (!coords) {
        setGeoAreaName('');
        setHasManualCoords(false);
        return;
      }
      const realLabel =
        sanitizeRealAreaName(coords.areaName) ||
        formatCoordinatesLabel(coords.latitude, coords.longitude);
      setGeoAreaName(realLabel);
      setHasManualCoords(Boolean(coords.isManual));
      setGeoIssue(null);
      setGeoNativeDetail('');
    };

    const handleWindowFocus = () => syncPermission();
    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        syncPermission();
      }
    };
    window.addEventListener('focus', handleWindowFocus);
    window.addEventListener('smarttask:location-updated', handleLocationUpdated);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    return () => {
      active = false;
      isMountedRef.current = false;
      isLocatingRef.current = false;
      geoPermSeqRef.current++;
      autoPosSeqRef.current++;
      manualPosSeqRef.current++;
      unsubscribePerm();
      window.removeEventListener('focus', handleWindowFocus);
      window.removeEventListener('smarttask:location-updated', handleLocationUpdated);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, []);

  useEffect(() => {
    if (!isLocationPopoverOpen || typeof document === 'undefined') return;
    const handleOutside = (e: MouseEvent) => {
      if (locationContainerRef.current && !locationContainerRef.current.contains(e.target as Node)) {
        setIsLocationPopoverOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsLocationPopoverOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [isLocationPopoverOpen]);

  const handleRequestLocationPermission = async (openFallbackOnError = false) => {
    if (isLocatingRef.current) return;
    autoPosSeqRef.current++;
    const manualSeq = ++manualPosSeqRef.current;
    isLocatingRef.current = true;
    setIsLocating(true);
    setManualAreaError(null);
    const minDelay = new Promise<void>((resolve) => setTimeout(resolve, 400));
    try {
      const [coords] = await Promise.all([
        locationService.requestCurrentPosition(true),
        minDelay,
      ]);
      if (!isMountedRef.current || manualSeq !== manualPosSeqRef.current) return;
      geoPermSeqRef.current++;
      setGeoState('granted');
      setGeoIssue(null);
      setGeoNativeDetail('');
      setHasManualCoords(Boolean(coords.isManual));
      setGeoAreaName(
        sanitizeRealAreaName(coords.areaName) ||
          formatCoordinatesLabel(coords.latitude, coords.longitude)
      );
      setIsLocationPopoverOpen(false);
    } catch (err: any) {
      await minDelay;
      if (!isMountedRef.current || manualSeq !== manualPosSeqRef.current) return;
      const liveState = await locationService.checkPermissionState();
      if (!isMountedRef.current || manualSeq !== manualPosSeqRef.current) return;
      geoPermSeqRef.current++;
      if (err instanceof LocationRequestError) {
        setGeoState(liveState !== 'prompt' ? liveState : err.permissionState);
        setGeoIssue(err.reason === 'SITE_DENIED' ? null : err.reason);
        setGeoNativeDetail(err.nativeMessage || '');
      } else if (err?.message === 'PERMISSION_DENIED') {
        setGeoState(liveState === 'granted' ? 'granted' : 'denied');
        setGeoIssue(liveState === 'granted' ? 'OS_OR_SYSTEM_DENIED' : null);
        setGeoNativeDetail('');
      } else {
        setGeoState(liveState);
        setGeoIssue('POSITION_UNAVAILABLE');
        setGeoNativeDetail(typeof err?.message === 'string' ? err.message : '');
      }
      if (openFallbackOnError) {
        setIsLocationPopoverOpen(true);
      }
    } finally {
      if (manualSeq === manualPosSeqRef.current) {
        isLocatingRef.current = false;
        if (isMountedRef.current) {
          setIsLocating(false);
        }
      }
    }
  };

  const handleLocationPillClick = () => {
    if (isLocating) return;
    const hasActiveArea = Boolean(hasManualCoords && geoAreaName) || (geoState === 'granted' && geoIssue === null);
    const hasKnownProblem = geoIssue !== null || geoState === 'denied' || geoState === 'unsupported';
    if (hasActiveArea || hasKnownProblem) {
      setManualAreaError(null);
      setIsLocationPopoverOpen((prev) => !prev);
      return;
    }
    void handleRequestLocationPermission(true);
  };

  const handleApplyManualArea = async (e: React.FormEvent) => {
    e.preventDefault();
    const query = manualAreaInput.trim();
    if (!query || isSavingManualArea) return;
    setIsSavingManualArea(true);
    setManualAreaError(null);
    try {
      const coords = await locationService.setManualArea(query);
      if (!isMountedRef.current) return;
      setGeoAreaName(coords.areaName || query);
      setHasManualCoords(true);
      setGeoIssue(null);
      setGeoNativeDetail('');
      setManualAreaInput('');
      setIsLocationPopoverOpen(false);
    } catch (err) {
      if (!isMountedRef.current) return;
      setManualAreaError({ cause: err });
    } finally {
      if (isMountedRef.current) {
        setIsSavingManualArea(false);
      }
    }
  };

  const lockedTaskIds = useMemo(() => {
    const ids = new Set<number>();
    if (isPrivacyUnlocked) return ids;
    for (const task of tasks) {
      if (task.isLocked && !unlockedScheduleIds?.has(task.id)) {
        ids.add(task.id);
        if (task.taskId != null) ids.add(task.taskId);
      }
    }
    return ids;
  }, [tasks, isPrivacyUnlocked, unlockedScheduleIds]);

  const formatDeadline = useCallback((value?: string | null) => {
    if (!value) return isEnglish ? 'Unscheduled' : 'Chưa có hạn';
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return isEnglish ? 'Unscheduled' : 'Chưa có hạn';
    const locale = isEnglish ? 'en-GB' : 'vi-VN';
    const dateText = new Intl.DateTimeFormat(locale, {
      day: '2-digit', month: isEnglish ? 'short' : '2-digit', year: 'numeric',
    }).format(date);
    const timeText = new Intl.DateTimeFormat(locale, {
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).format(date);
    return `${dateText} · ${timeText}`;
  }, [isEnglish]);

  const searchResults = useMemo<UnifiedSearchItem[]>(() => {
    const query = searchQuery.trim();
    if (!query) return [];

    const now = Date.now();

    if (isTeamScope) {
      const statusMap: Record<string, { label: string; cls: string; done: boolean }> = {
        TODO: { label: isEnglish ? 'To Do' : 'Cần làm', cls: 'status-todo', done: false },
        IN_PROGRESS: { label: isEnglish ? 'In Progress' : 'Đang làm', cls: 'status-in_progress', done: false },
        IN_REVIEW: { label: isEnglish ? 'In Review' : 'Chờ duyệt', cls: 'status-in_progress', done: false },
        DONE: { label: isEnglish ? 'Done' : 'Hoàn thành', cls: 'status-completed', done: true },
        ARCHIVED: { label: isEnglish ? 'Archived' : 'Lưu trữ', cls: 'status-completed', done: true },
      };

      return teamIssues
        .filter((issue) =>
          matchesSearch(issue.issueKey, query) ||
          matchesSearch(issue.title, query) ||
          matchesSearch(issue.description, query) ||
          matchesSearch(issue.assigneeName, query)
        )
        .sort((a, b) => {
          const doneA = a.boardStatus === 'DONE' || a.boardStatus === 'ARCHIVED';
          const doneB = b.boardStatus === 'DONE' || b.boardStatus === 'ARCHIVED';
          if (doneA !== doneB) return doneA ? 1 : -1;
          const timeA = new Date(a.startTime || a.dueDate || '').getTime();
          const timeB = new Date(b.startTime || b.dueDate || '').getTime();
          const valA = Number.isFinite(timeA) ? timeA : Number.MAX_SAFE_INTEGER;
          const valB = Number.isFinite(timeB) ? timeB : Number.MAX_SAFE_INTEGER;
          return valA - valB;
        })
        .map((issue) => {
          const st = statusMap[(issue.boardStatus || 'TODO').toUpperCase()] || statusMap.TODO;
          const timeText = issue.startTime
            ? formatDeadline(issue.startTime)
            : issue.dueDate
              ? formatDeadline(issue.dueDate)
              : (isEnglish ? 'Unscheduled' : 'Chưa xếp lịch');
          const meta = issue.assigneeName ? `${issue.assigneeName} · ${timeText}` : timeText;
          return {
            id: issue.id,
            keyPrefix: issue.issueKey,
            title: issue.title,
            meta,
            statusLabel: st.label,
            statusClass: st.cls,
            isDone: st.done,
          };
        });
    }

    const getDeadline = (task: TimeBlock) => {
      const value = new Date(task.endTime).getTime();
      return Number.isFinite(value) ? value : Number.MAX_SAFE_INTEGER;
    };

    return tasks
      .filter((task) => {
        const locked = Boolean(task.isLocked && !isPrivacyUnlocked && !unlockedScheduleIds?.has(task.id));
        if (locked) return false;
        return matchesSearch(task.title, query) || matchesSearch(task.description, query) || matchesSearch(task.note, query);
      })
      .sort((a, b) => {
        const deadlineA = getDeadline(a);
        const deadlineB = getDeadline(b);
        const overdueA = deadlineA < now;
        const overdueB = deadlineB < now;
        if (overdueA !== overdueB) return overdueA ? 1 : -1;
        return overdueA ? deadlineB - deadlineA : deadlineA - deadlineB;
      })
      .map((task) => {
        const isDone = task.status === 'COMPLETED';
        const isOverdue = !isDone && (task.status === 'OVERDUE' || new Date(task.endTime).getTime() < now);
        return {
          id: task.id,
          title: task.title,
          meta: formatDeadline(task.endTime),
          statusLabel: isDone
            ? (isEnglish ? 'Completed' : 'Hoàn thành')
            : isOverdue
              ? (isEnglish ? 'Overdue' : 'Quá hạn')
              : (isEnglish ? 'Upcoming' : 'Hạn gần nhất'),
          statusClass: `status-${task.status.toLowerCase()}`,
          isDone,
        };
      });
  }, [searchQuery, isTeamScope, teamIssues, tasks, isPrivacyUnlocked, unlockedScheduleIds, formatDeadline, isEnglish]);

  const visibleSearchResults = searchResults.slice(0, 8);

  const selectSearchResult = (index: number) => {
    const item = searchResults[index];
    if (!item) return;
    if (isTeamScope) {
      onSelectTeamIssue?.(item.id);
    } else {
      (onSelectSearchTask || onSelectTask)?.(item.id);
    }
    onSearchChange('');
    setIsSearchOpen(false);
    setActiveSearchIndex(0);
  };

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      setIsSearchOpen(false);
      return;
    }
    if (event.key === 'ArrowDown' && visibleSearchResults.length) {
      event.preventDefault();
      setIsSearchOpen(true);
      setActiveSearchIndex((index) => (index + 1) % visibleSearchResults.length);
    } else if (event.key === 'ArrowUp' && visibleSearchResults.length) {
      event.preventDefault();
      setIsSearchOpen(true);
      setActiveSearchIndex((index) => (index - 1 + visibleSearchResults.length) % visibleSearchResults.length);
    } else if (event.key === 'Enter' && isSearchOpen && visibleSearchResults.length) {
      event.preventDefault();
      selectSearchResult(activeSearchIndex);
    }
  };

  useEffect(() => {
    if (!isSearchOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (!searchContainerRef.current?.contains(event.target as Node)) setIsSearchOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isSearchOpen]);

  useEffect(() => {
    setActiveSearchIndex(0);
    setIsSearchOpen(!!searchQuery.trim());
  }, [searchQuery]);

  useEffect(() => {
    let frame = 0;
    let timeout = 0;
    if (isSearchOpen && searchQuery.trim()) {
      setIsSearchDropdownMounted(true);
      frame = window.requestAnimationFrame(() => setIsSearchDropdownVisible(true));
    } else {
      setIsSearchDropdownVisible(false);
      timeout = window.setTimeout(() => setIsSearchDropdownMounted(false), 240);
    }
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      if (timeout) window.clearTimeout(timeout);
    };
  }, [isSearchOpen, searchQuery]);

  const handleNotifMouseEnter = () => {
    if (notifTimerRef.current) clearTimeout(notifTimerRef.current);
    setIsNotificationOpen(true);
  };

  const handleNotifMouseLeave = () => {
    if (notifTimerRef.current) clearTimeout(notifTimerRef.current);
    notifTimerRef.current = setTimeout(() => {
      setIsNotificationOpen(false);
    }, 220);
  };

  const handleUnreadCountChange = useCallback((count: number) => {
    // A list update supersedes a count request already in flight.
    badgeRevision.current++;
    setUnreadCount(count);
  }, []);

  const notificationToken = currentUser?.token;
  // Khi App truyền sessionVersion, xoay JWT trong cùng phiên không reset badge hoặc hủy request đang chạy.
  const notificationScope =
    sessionVersion !== undefined
      ? (notificationToken ? `v:${sessionVersion}` : undefined)
      : notificationToken;
  useLayoutEffect(() => {
    setUnreadCount(0);
    if (!notificationScope) return;
    let active = true;
    let latestRequest = 0;
    const isCurrent = () => {
      if (!active) return false;
      const storedToken = authService.getCurrentUser()?.token;
      if (!storedToken) return false;
      return sessionVersion !== undefined
        ? sessionVersion === getSessionVersion()
        : storedToken === notificationScope;
    };
    const loadUnreadCount = async () => {
      if (!isCurrent()) return;
      const request = ++latestRequest;
      const revision = badgeRevision.current;
      try {
        const count = await notificationService.getUnreadCount();
        if (!isCurrent() || request !== latestRequest) return;
        if (revision === badgeRevision.current) setUnreadCount(count);
        if (count > 0 && browserNotificationService.getPermission() === 'granted') {
          const list = await notificationService.getNotifications();
          if (!isCurrent() || request !== latestRequest) return;
          void browserNotificationService.dispatchNewBackendNotifications(list);
        }
      } catch (err: any) {
        if (err?.code !== 'ERR_NETWORK' && err?.response?.status !== 503) {
          console.warn('Lỗi lấy số thông báo chưa đọc:', err?.message || err);
        }
      }
    };

    void loadUnreadCount();
    const unsubscribe = realtimeService.subscribe((event) => {
      if (event.domain === 'NOTIFICATIONS' || event.domain === 'SHARES') {
        void loadUnreadCount();
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [notificationScope, sessionVersion]);

  // Listen to timezone updates from SettingsPage
  useEffect(() => {
    const onTzChanged = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      setUserTimezone(detail || getStoredTimezone());
    };
    window.addEventListener('smarttask:timezone-changed', onTzChanged);
    return () => window.removeEventListener('smarttask:timezone-changed', onTzChanged);
  }, []);

  // Keep the tick independent of display settings and notification animation timing.
  const [clockDate, setClockDate] = useState(() => new Date());
  const timeText = useMemo(() => formatLiveClock(clockDate, userTimezone, isEnglish), [clockDate, userTimezone, isEnglish]);

  useEffect(() => {
    const interval = setInterval(() => setClockDate(new Date()), 15000);
    return () => {
      clearInterval(interval);
      if (notifTimerRef.current) clearTimeout(notifTimerRef.current);
    };
  }, []);

  // Close notification dropdown when clicking outside
  useEffect(() => {
    if (!isNotificationOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('.notification-container')) {
        setIsNotificationOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isNotificationOpen]);

  const searchPlaceholder = isTeamScope
    ? (isEnglish ? 'Search team tasks, schedules...' : 'Tìm kiếm công việc, lịch nhóm...')
    : (isEnglish ? 'Search personal tasks, events...' : 'Tìm công việc, lịch hẹn cá nhân...');

  const notificationLabel = tr('Thông báo', 'Notifications');
  const unreadLabel = tr(`${unreadCount} thông báo chưa đọc`,
    `${formatCount(unreadCount)} unread ${unreadCount === 1 ? 'notification' : 'notifications'}`);
  const manageNotificationsLabel = tr('Quản lý thông báo', 'Manage notifications');

  return (
    <header className="top-bar top-bar-pill">
      {/* ── Left: Breadcrumb ── */}
      <div className="breadcrumb">
        <span className="breadcrumb-ws">{workspaceName ?? (isTeamScope ? tr('Không gian nhóm', 'Team workspace') : tr('Không gian cá nhân', 'Personal workspace'))}</span>
        <ChevronRight size={13} className="breadcrumb-sep" />
        <span className="breadcrumb-current">{activeNavTitle ?? tr('Lịch của tôi', 'My calendar')}</span>
      </div>

      {/* ── Center: Scoped Pill Search ── */}
      <div className="top-bar-search-center">
        <div className="search-box search-box-with-results top-bar-search-pill" ref={searchContainerRef}>
          <Search size={14} className="top-bar-search-icon" />
          <input
            type="text"
            placeholder={searchPlaceholder}
            aria-label={isTeamScope ? tr('Tìm công việc nhóm', 'Search team tasks') : tr('Tìm công việc cá nhân', 'Search personal tasks')}
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            onFocus={() => searchQuery.trim() && setIsSearchOpen(true)}
            onKeyDown={handleSearchKeyDown}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={isSearchOpen && !!searchQuery.trim()}
            aria-controls={isSearchDropdownMounted ? 'task-search-results' : undefined}
            aria-activedescendant={isSearchOpen && isSearchDropdownVisible && visibleSearchResults[activeSearchIndex]
              ? `task-search-result-${visibleSearchResults[activeSearchIndex].id}` : undefined}
          />
          {searchQuery && (
            <button
              type="button"
              className="top-bar-search-clear"
              onClick={() => onSearchChange('')}
              title={t('topbar.clearSearch')}
            >
              <X size={13} />
            </button>
          )}
          {isSearchDropdownMounted && (
            <div
              className={`task-search-dropdown${isSearchDropdownVisible ? ' is-visible' : ''}`}
              id="task-search-results"
              role="listbox"
              aria-label={isTeamScope ? tr('Kết quả công việc nhóm', 'Team task results') : tr('Kết quả công việc cá nhân', 'Personal task results')}
              aria-hidden={!isSearchDropdownVisible}
            >
              {isSearchOpen && (
                <>
                  <div className="task-search-heading">
                    <span>
                      {isTeamScope
                        ? (isEnglish ? 'Team tasks' : 'Công việc trong nhóm')
                        : (isEnglish ? 'Personal tasks' : 'Công việc cá nhân')}
                    </span>
                    <span>{formatCount(searchResults.length)}</span>
                  </div>
                  {searchResults.length ? (
                    visibleSearchResults.map((item, index) => (
                      <button
                        type="button"
                        key={item.id}
                        id={`task-search-result-${item.id}`}
                        className={`task-search-result${index === activeSearchIndex ? ' is-active' : ''}`}
                        role="option"
                        aria-selected={index === activeSearchIndex}
                        onMouseEnter={() => setActiveSearchIndex(index)}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => selectSearchResult(index)}
                      >
                        <span className="task-search-result-icon">
                          {item.isDone ? <Check size={15} /> : <Clock size={15} />}
                        </span>
                        <span className="task-search-result-copy">
                          <span className="task-search-result-title">
                            {item.keyPrefix && (
                              <span className="top-bar-search-key">{item.keyPrefix}</span>
                            )}
                            {item.title}
                          </span>
                          <span className="task-search-result-meta">{item.meta}</span>
                        </span>
                        <span className={`task-search-result-status ${item.statusClass}`}>
                          {item.statusLabel}
                        </span>
                      </button>
                    ))
                  ) : (
                    <div className="task-search-empty">
                      {isTeamScope
                        ? (isEnglish ? 'No matching team tasks' : 'Không tìm thấy công việc phù hợp trong nhóm')
                        : t('topbar.noMatchingTasks')}
                    </div>
                  )}
                  {searchResults.length > 8 && (
                    <div className="task-search-more">
                      {isEnglish
                        ? `Showing 8 of ${formatCount(searchResults.length)} results`
                        : `Hiển thị 8 trong ${searchResults.length} kết quả`}
                    </div>
                  )}
                  <div className="task-search-hint">{t('topbar.searchHint')}</div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── Right: Location, Theme Toggle, Notification Bell, Divider, Live Clock ── */}
      <div className="top-bar-actions">
        <div className="topbar-location-wrap" ref={locationContainerRef}>
          {(() => {
            const hasResolvedArea = Boolean(geoAreaName);
            const isManualActive = !isLocating && hasManualCoords && hasResolvedArea;
            const isBlockedDisplay =
              !isLocating &&
              !isManualActive &&
              (geoState === 'denied' ||
                geoState === 'unsupported' ||
                geoIssue === 'OS_OR_SYSTEM_DENIED');
            const isGrantedDisplay =
              !isLocating && (isManualActive || (geoState === 'granted' && geoIssue === null && hasResolvedArea));
            const locationBtnTitle = isLocating
              ? (isEnglish ? 'Getting current location...' : 'Đang lấy vị trí hiện tại...')
              : isManualActive
                ? (isEnglish
                    ? `Selected area: ${geoAreaName} · Click to change area or retry GPS`
                    : `Khu vực đã chọn: ${geoAreaName} · Nhấn để đổi khu vực hoặc quét lại GPS`)
                : geoIssue === 'INSECURE_CONTEXT'
                  ? (isEnglish
                      ? 'Browser GPS requires HTTPS or localhost. Click to enter your area manually.'
                      : 'Định vị GPS cần HTTPS hoặc localhost. Nhấn để nhập khu vực thủ công.')
                  : geoState === 'unsupported' || geoIssue === 'UNSUPPORTED'
                    ? (isEnglish
                        ? 'This browser does not support GPS geolocation. Click to enter your area manually.'
                        : 'Trình duyệt không hỗ trợ GPS. Nhấn để nhập khu vực thủ công.')
                    : geoIssue === 'OS_OR_SYSTEM_DENIED'
                      ? (isEnglish
                          ? 'Browser permission is allowed, but OS/device blocked position or lacks GPS signal. Click to set area manually or retry.'
                          : 'Trình duyệt đã cấp quyền nhưng thiết bị không trả tọa độ hoặc đang chặn. Nhấn để chọn khu vực thủ công hoặc thử lại.')
                      : geoState === 'denied'
                        ? (isEnglish
                            ? 'Site location permission is blocked — click to enter area manually or enable Location in browser'
                            : 'Quyền vị trí đang bị chặn — nhấn để nhập khu vực thủ công hoặc bật lại ở thanh địa chỉ')
                        : geoIssue === 'TIMEOUT'
                          ? (isEnglish
                              ? 'Timed out getting GPS coordinates — click to set area manually or retry'
                              : 'Quá thời gian chờ tín hiệu GPS — nhấn để chọn khu vực thủ công hoặc thử lại')
                          : geoIssue === 'POSITION_UNAVAILABLE'
                            ? (isEnglish
                                ? 'No GPS/Wi-Fi location signal on this device — click to set area manually'
                                : 'Máy không có tín hiệu định vị GPS/Wi-Fi — nhấn để chọn khu vực thủ công')
                            : geoState === 'granted' && hasResolvedArea
                              ? (isEnglish
                                  ? `Current location: ${geoAreaName} · Click to refresh or edit area`
                                  : `Vị trí hiện tại: ${geoAreaName} · Nhấn để cập nhật hoặc đổi khu vực`)
                              : (isEnglish
                                  ? 'Allow current location to suggest and sort nearby places'
                                  : 'Cấp quyền vị trí hiện tại để gợi ý & sắp xếp địa điểm gần nhất');

            return (
              <button
                type="button"
                className={`topbar-location-btn${isLocating ? ' is-locating' : isGrantedDisplay ? ' is-granted' : isBlockedDisplay ? ' is-denied' : ''}`}
                onClick={handleLocationPillClick}
                disabled={isLocating}
                title={locationBtnTitle}
                aria-label={locationBtnTitle}
                aria-haspopup="dialog"
                aria-expanded={isLocationPopoverOpen}
              >
                {isLocating ? (
                  <>
                    <Loader2 size={13} className="topbar-spin" />
                    <span>{t('topbar.locating')}</span>
                  </>
                ) : isManualActive ? (
                  <>
                    <MapPin size={13} />
                    <span className="topbar-location-text">{geoAreaName}</span>
                    <span className="topbar-location-dot" />
                  </>
                ) : geoIssue === 'INSECURE_CONTEXT' ? (
                  <>
                    <LocateFixed size={13} />
                    <span>{t('topbar.locationInsecure')}</span>
                  </>
                ) : geoState === 'unsupported' || geoIssue === 'UNSUPPORTED' ? (
                  <>
                    <LocateFixed size={13} />
                    <span>{t('topbar.locationUnsupported')}</span>
                  </>
                ) : geoIssue === 'OS_OR_SYSTEM_DENIED' ? (
                  <>
                    <LocateFixed size={13} />
                    <span>{t('topbar.locationOsBlocked')}</span>
                  </>
                ) : geoState === 'denied' ? (
                  <>
                    <LocateFixed size={13} />
                    <span>{t('topbar.locationBlocked')}</span>
                  </>
                ) : geoIssue === 'TIMEOUT' ? (
                  <>
                    <LocateFixed size={13} />
                    <span>{t('topbar.locationTimeout')}</span>
                  </>
                ) : geoIssue === 'POSITION_UNAVAILABLE' ? (
                  <>
                    <LocateFixed size={13} />
                    <span>{t('topbar.locationUnavailable')}</span>
                  </>
                ) : geoState === 'granted' && hasResolvedArea ? (
                  <>
                    <LocateFixed size={13} />
                    <span className="topbar-location-text">{geoAreaName}</span>
                    <span className="topbar-location-dot" />
                  </>
                ) : (
                  <>
                    <LocateFixed size={13} />
                    <span>{t('topbar.location')}</span>
                  </>
                )}
              </button>
            );
          })()}

          {shouldRenderLocationPopover && (
            <div
              className={`topbar-location-popover${isLocationPopoverClosing ? ' is-exiting' : ''}`}
              role="dialog"
              aria-label={tr('Thiết lập vị trí hiện tại', 'Location settings')}
            >
              <div className="topbar-location-popover-head">
                <span className="topbar-location-popover-title">
                  {isEnglish ? 'Your Location' : 'Vị trí hiện tại'}
                </span>
                <button
                  type="button"
                  className="topbar-location-popover-close"
                  onClick={() => setIsLocationPopoverOpen(false)}
                  aria-label={tr('Đóng', 'Close')}
                >
                  <X size={13} />
                </button>
              </div>

              {geoAreaName && (
                <div className="topbar-location-current">
                  <MapPin size={13} />
                  <span>{geoAreaName}</span>
                </div>
              )}

              {(geoIssue || geoState === 'denied' || geoState === 'unsupported') && (
                <div className="topbar-location-note">
                  {geoIssue === 'OS_OR_SYSTEM_DENIED'
                    ? (isEnglish
                        ? 'Browser allowed Location, but Windows/extension blocked coordinates or PC lacks GPS.'
                        : 'Trình duyệt đã cho phép, nhưng thiết bị/tiện ích mở rộng chặn tọa độ hoặc máy bàn không có GPS.')
                    : geoIssue === 'TIMEOUT' || geoIssue === 'POSITION_UNAVAILABLE'
                      ? (isEnglish
                          ? 'Desktop PC has no GPS/Wi-Fi positioning signal. Enter your area below.'
                          : 'Máy tính không thu được tín hiệu GPS/Wi-Fi. Bạn có thể nhập nhanh khu vực bên dưới.')
                      : geoState === 'denied'
                        ? (isEnglish
                            ? 'Browser blocked site Location. Enable it in the address bar or enter area below.'
                            : 'Trình duyệt đang chặn quyền Vị trí. Hãy bật ở thanh địa chỉ hoặc nhập khu vực bên dưới.')
                        : (isEnglish
                            ? 'Automatic GPS is unavailable here. Enter your area below.'
                            : 'Định vị tự động không khả dụng. Hãy nhập khu vực bên dưới.')}
                  {!isEnglish && geoNativeDetail ? ` (${geoNativeDetail})` : ''}
                </div>
              )}

              <form className="topbar-location-form" onSubmit={handleApplyManualArea}>
                <input
                  type="text"
                  className="topbar-location-input"
                  aria-label={tr('Khu vực tìm kiếm', 'Search area')}
                  placeholder={
                    isEnglish
                      ? 'e.g. District 1, HCMC or Đông Hòa, Dĩ An'
                      : 'VD: Đông Hòa, Dĩ An hoặc Quận 1, TP.HCM'
                  }
                  value={manualAreaInput}
                  onChange={(e) => setManualAreaInput(e.target.value)}
                  autoFocus
                />
                <button
                  type="submit"
                  className="topbar-location-apply-btn"
                  disabled={isSavingManualArea || !manualAreaInput.trim()}
                >
                  <Search size={13} />
                  <span>
                    {isSavingManualArea
                      ? (isEnglish ? 'Searching…' : 'Đang tìm...')
                      : (isEnglish ? 'Search & apply' : 'Tìm kiếm và áp dụng')}
                  </span>
                </button>
              </form>

              {manualAreaError && (
                <div className="topbar-location-error" role="alert">{formatApiErrorMessage(manualAreaError.cause, tr(
                  'Không tìm thấy khu vực này. Hãy nhập rõ phường/quận hoặc tỉnh/thành.',
                  'Could not find this area. Try a clearer ward, district, or city name.'
                ))}</div>
              )}

              <button
                type="button"
                className="topbar-location-gps-btn"
                onClick={() => void handleRequestLocationPermission(true)}
                disabled={isLocating}
              >
                <RefreshCw size={12} />
                <span>{isEnglish ? 'Retry automatic GPS' : 'Quét lại GPS tự động'}</span>
              </button>
            </div>
          )}
        </div>

        <ThemeToggle theme={theme} onToggle={onToggleTheme} />

        <div
          className="notification-container"
          style={{ position: 'relative' }}
          onMouseEnter={handleNotifMouseEnter}
          onMouseLeave={handleNotifMouseLeave}
        >
          <button
            className="icon-btn top-bar-bell-btn"
            title={unreadCount > 0 ? tr(
              `${manageNotificationsLabel} (${unreadCount} chưa đọc)`,
              `${manageNotificationsLabel} (${formatCount(unreadCount)} unread)`
            ) : manageNotificationsLabel}
            aria-label={unreadCount > 0 ? `${notificationLabel} · ${unreadLabel}` : notificationLabel}
            onClick={() => setIsNotificationOpen(!isNotificationOpen)}
          >
            <Bell size={16} />
            {unreadCount > 0 && (
              <span
                className="notification-dot"
                title={unreadLabel}
              >
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>

          <NotificationDropdown
            key={currentUser?.email}
            sessionToken={notificationToken}
            sessionVersion={sessionVersion}
            isOpen={isNotificationOpen}
            onClose={() => setIsNotificationOpen(false)}
            onSelectTask={onSelectTask}
            onUnreadCountChange={handleUnreadCountChange}
            lockedTaskIds={lockedTaskIds}
          />
        </div>

        <span className="top-bar-divider" aria-hidden="true" />

        <div
          className="date-display top-bar-clock"
          title={`${getTimezoneOption(userTimezone).iana} (${getTimezoneOption(userTimezone).offset})`}
        >
          {timeText}
        </div>
      </div>
    </header>
  );
}
