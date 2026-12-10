import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Search, Bell, ChevronRight, X, Clock, Check, LocateFixed, Loader2 } from 'lucide-react';
import ThemeToggle from './ThemeToggle';
import NotificationDropdown from './NotificationDropdown';
import { notificationService } from '../services/notificationService';
import { realtimeService } from '../services/realtimeService';
import { browserNotificationService } from '../services/browserNotificationService';
import { locationService, GeoPermissionState } from '../services/locationService';
import { TimeBlock } from '../types';
import { TeamIssueItem } from '../services/teamWorkspaceService';
import { matchesSearch } from '../utils/vietnameseSearch';
import { getStoredTimezone, getTimezoneOption } from '../utils/timezones';
import { useLanguage } from '../i18n/LanguageContext';
import './TopBar.css';

interface TopBarProps {
  currentDateText?: string;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  currentUser: { email: string; fullName: string; role: string; avatarUrl?: string } | null;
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
  onSelectTask,
  onSelectSearchTask,
  onSelectTeamIssue,
  tasks = [],
  teamIssues = [],
  workspaceScope = 'PERSONAL',
  isPrivacyUnlocked = false,
  unlockedScheduleIds,
  workspaceName = 'Không gian cá nhân',
  activeNavTitle = 'Lịch của tôi',
}: TopBarProps) {
  const { t, isEnglish } = useLanguage();
  const isTeamScope = workspaceScope === 'TEAM';
  const [userTimezone, setUserTimezone] = useState<string>(() => getStoredTimezone());
  const [isNotificationOpen, setIsNotificationOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isSearchDropdownMounted, setIsSearchDropdownMounted] = useState(false);
  const [isSearchDropdownVisible, setIsSearchDropdownVisible] = useState(false);
  const [activeSearchIndex, setActiveSearchIndex] = useState(0);
  const [geoState, setGeoState] = useState<GeoPermissionState>('prompt');
  const [geoAreaName, setGeoAreaName] = useState<string>(() => locationService.getCachedCoords()?.areaName || '');
  const [isLocating, setIsLocating] = useState(false);
  const notifTimerRef = useRef<NodeJS.Timeout | null>(null);
  const searchContainerRef = useRef<HTMLDivElement | null>(null);
  const isFetchingNotifRef = useRef<boolean>(false);

  useEffect(() => {
    let active = true;
    locationService.checkPermissionState().then((state) => {
      if (!active) return;
      setGeoState(state);
      const cached = locationService.getCachedCoords();
      if (cached?.areaName) setGeoAreaName(cached.areaName);
      if (state === 'granted' && !cached) {
        locationService
          .requestCurrentPosition(false)
          .then((coords) => {
            if (active && coords.areaName) setGeoAreaName(coords.areaName);
          })
          .catch(() => {});
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const handleRequestLocationPermission = async () => {
    if (isLocating) return;
    setIsLocating(true);
    const minDelay = new Promise<void>((resolve) => setTimeout(resolve, 1000));
    try {
      const [coords] = await Promise.all([
        locationService.requestCurrentPosition(true),
        minDelay,
      ]);
      setGeoState('granted');
      setGeoAreaName(coords.areaName || 'Đã định vị GPS');
    } catch (err: any) {
      await minDelay;
      if (err?.message === 'PERMISSION_DENIED') {
        setGeoState('denied');
      }
    } finally {
      setIsLocating(false);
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
    const dateText = new Intl.DateTimeFormat('vi-VN', {
      day: '2-digit', month: '2-digit', year: 'numeric',
    }).format(date);
    const timeText = new Intl.DateTimeFormat('vi-VN', {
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

  const loadUnreadCount = useCallback(async () => {
    const savedRaw =
      localStorage.getItem('smarttask_current_user') ||
      sessionStorage.getItem('smarttask_current_user');
    let token: string | null = null;
    if (savedRaw) {
      try {
        token = JSON.parse(savedRaw)?.token || null;
      } catch {}
    }
    if (!currentUser || !token || isFetchingNotifRef.current) return;

    try {
      isFetchingNotifRef.current = true;
      const count = await notificationService.getUnreadCount();
      setUnreadCount(count);
      if (count > 0 && browserNotificationService.getPermission() === 'granted') {
        const list = await notificationService.getNotifications();
        void browserNotificationService.dispatchNewBackendNotifications(list);
      }
    } catch (err: any) {
      if (err?.code !== 'ERR_NETWORK' && err?.response?.status !== 503) {
        console.warn('Lỗi lấy số thông báo chưa đọc:', err?.message || err);
      }
    } finally {
      isFetchingNotifRef.current = false;
    }
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser) return;
    loadUnreadCount();
    const unsubscribe = realtimeService.subscribe((event) => {
      if (event.domain === 'NOTIFICATIONS' || event.domain === 'SHARES') {
        loadUnreadCount();
      }
    });
    return () => unsubscribe();
  }, [currentUser, loadUnreadCount]);

  // Listen to timezone updates from SettingsPage
  useEffect(() => {
    const onTzChanged = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      setUserTimezone(detail || getStoredTimezone());
    };
    window.addEventListener('smarttask:timezone-changed', onTzChanged);
    return () => window.removeEventListener('smarttask:timezone-changed', onTzChanged);
  }, []);

  // Live Clock respecting user's selected timezone & language
  const [timeText, setTimeText] = useState(() => formatLiveClock(new Date(), userTimezone, isEnglish));

  useEffect(() => {
    setTimeText(formatLiveClock(new Date(), userTimezone, isEnglish));
    const interval = setInterval(() => {
      setTimeText(formatLiveClock(new Date(), userTimezone, isEnglish));
    }, 15000);
    return () => {
      clearInterval(interval);
      if (notifTimerRef.current) clearTimeout(notifTimerRef.current);
    };
  }, [userTimezone, isEnglish]);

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

  return (
    <header className="top-bar top-bar-pill">
      {/* ── Left: Breadcrumb ── */}
      <div className="breadcrumb">
        <span className="breadcrumb-ws">{workspaceName}</span>
        <ChevronRight size={13} className="breadcrumb-sep" />
        <span className="breadcrumb-current">{activeNavTitle}</span>
      </div>

      {/* ── Center: Scoped Pill Search ── */}
      <div className="top-bar-search-center">
        <div className="search-box search-box-with-results top-bar-search-pill" ref={searchContainerRef}>
          <Search size={14} className="top-bar-search-icon" />
          <input
            type="text"
            placeholder={searchPlaceholder}
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            onFocus={() => searchQuery.trim() && setIsSearchOpen(true)}
            onKeyDown={handleSearchKeyDown}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={isSearchOpen && !!searchQuery.trim()}
            aria-controls="task-search-results"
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
              aria-label={isTeamScope ? 'Kết quả công việc nhóm' : 'Kết quả công việc cá nhân'}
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
                    <span>{searchResults.length}</span>
                  </div>
                  {searchResults.length ? (
                    visibleSearchResults.map((item, index) => (
                      <button
                        type="button"
                        key={item.id}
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
                        ? `Showing 8 of ${searchResults.length} results`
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
        <button
          type="button"
          className={`topbar-location-btn${isLocating ? ' is-locating' : geoState === 'granted' ? ' is-granted' : geoState === 'denied' ? ' is-denied' : ''}`}
          onClick={handleRequestLocationPermission}
          disabled={isLocating}
          title={
            isLocating
              ? 'Đang lấy vị trí hiện tại...'
              : geoState === 'granted'
                ? `Vị trí hiện tại: ${geoAreaName || 'Đã bật GPS'} · Nhấn để cập nhật lại tọa độ`
                : geoState === 'denied'
                  ? 'Quyền vị trí đang bị chặn — hãy bật Vị trí ở thanh địa chỉ trình duyệt rồi bấm lại'
                  : 'Cấp quyền vị trí hiện tại để gợi ý & sắp xếp địa điểm gần nhất'
          }
          aria-label="Cấp quyền vị trí hiện tại"
        >
          {isLocating ? (
            <>
              <Loader2 size={13} className="topbar-spin" />
              <span>{t('topbar.locating')}</span>
            </>
          ) : geoState === 'granted' ? (
            <>
              <LocateFixed size={13} />
              <span className="topbar-location-text">{geoAreaName || (isEnglish ? 'GPS Active' : 'Đã định vị GPS')}</span>
              <span className="topbar-location-dot" />
            </>
          ) : geoState === 'denied' ? (
            <>
              <LocateFixed size={13} />
              <span>{t('topbar.locationBlocked')}</span>
            </>
          ) : (
            <>
              <LocateFixed size={13} />
              <span>{t('topbar.location')}</span>
            </>
          )}
        </button>

        <ThemeToggle theme={theme} onToggle={onToggleTheme} />

        <div
          className="notification-container"
          style={{ position: 'relative' }}
          onMouseEnter={handleNotifMouseEnter}
          onMouseLeave={handleNotifMouseLeave}
        >
          <button
            className="icon-btn top-bar-bell-btn"
            title={unreadCount > 0 ? `Quản lý thông báo (${unreadCount} chưa đọc)` : 'Quản lý thông báo'}
            aria-label="Thông báo"
            onClick={() => setIsNotificationOpen(!isNotificationOpen)}
          >
            <Bell size={16} />
            {unreadCount > 0 && (
              <span
                className="notification-dot"
                title={`${unreadCount} thông báo chưa đọc`}
              >
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>

          <NotificationDropdown
            isOpen={isNotificationOpen}
            onClose={() => setIsNotificationOpen(false)}
            onSelectTask={onSelectTask}
            onUnreadCountChange={(count) => setUnreadCount(count)}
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
