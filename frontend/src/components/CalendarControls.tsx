import { useState, useRef, useEffect, useMemo } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  SlidersHorizontal,
  Plus,
  Zap,
  Check,
  CalendarClock,
  CheckCircle2,
  Tag,
  Share2,
} from 'lucide-react';
import { ViewMode, Category, TimeBlock } from '../types';
import EyeLockIcon from './EyeLockIcon';
import PrivacyCalloutPopover from './PrivacyCalloutPopover';
import { useLanguage } from '../i18n/LanguageContext';
import { localizeBuiltInCategory } from '../i18n/locale';
import { getStoredTimezone } from '../utils/timezones';
import { buildCategoryLookupMaps, CategoryLookupMaps, resolveCategoryFromMaps } from '../utils/lookupMaps';

interface CalendarControlsProps {
  userName?: string;
  timeBlocks?: TimeBlock[];
  onSelectTask?: (task: TimeBlock) => void;
  currentWeekText: string;
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  onPrevWeek: () => void;
  onNextWeek: () => void;
  onToday: () => void;
  categories: Category[];
  selectedCategory: string | null;
  onToggleCategory: (categoryName: string) => void;
  statusFilter: string;
  onStatusFilterChange: (status: string) => void;
  onAddTaskClick?: () => void;
  onAutoScheduleClick?: () => void;
  isPrivacyUnlocked?: boolean;
  isGlobalPrivacyUnlocked?: boolean;
  unlockedScheduleIds?: Set<number>;
  onUnlockSingle?: (id: number) => void;
  onTogglePrivacyLock?: () => void;
  onUnlockSuccess?: () => void;
  pendingInvitationsCount?: number;
  onOpenInvitationsClick?: () => void;
}

const FALLBACK_CATEGORY_COLORS: Record<string, string> = {
  WORK: '#74678D',
  STUDY: '#527CA0',
  HEALTH: '#4F806B',
  ENTERTAINMENT: '#A47743',
};

const getYmdInTimezone = (ms: number, timeZone: string): string => {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(ms));
  } catch {
    const d = new Date(ms);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
};

const formatTimeInTimezone = (isoString: string, timeZone: string): string => {
  try {
    const ms = Date.parse(isoString);
    if (Number.isNaN(ms)) return '--:--';
    return new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(ms));
  } catch {
    return '--:--';
  }
};

const formatRelativeDayBadge = (
  targetYmd: string,
  todayYmd: string,
  tomorrowYmd: string,
  isEnglish: boolean
): string | null => {
  if (targetYmd === todayYmd) return null;
  if (targetYmd === tomorrowYmd) return isEnglish ? 'Tomorrow' : 'Ngày mai';
  const parts = targetYmd.split('-');
  if (parts.length === 3) return isEnglish
    ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${targetYmd}T00:00:00Z`))
    : `${parts[2]}/${parts[1]}`;
  return null;
};

const resolveTaskAccentColor = (task: TimeBlock, categoryMaps: CategoryLookupMaps): string => {
  const raw = (task.colorOverride || '').trim();
  if (raw && raw.toUpperCase() !== '#6C5CE7') {
    return raw;
  }
  const matched = resolveCategoryFromMaps(categoryMaps, {
    categoryId: task.categoryId,
    subtextOrName: task.subtext,
    categoryType: task.categoryType,
  });
  if (matched?.colorCode && matched.colorCode.trim()) {
    return matched.colorCode.trim();
  }
  return FALLBACK_CATEGORY_COLORS[(task.categoryType || 'WORK').toUpperCase()] || '#74678D';
};

export default function CalendarControls({
  userName,
  timeBlocks = [],
  onSelectTask,
  currentWeekText = '12/10/2026 – 18/10/2026',
  viewMode,
  onViewModeChange,
  onPrevWeek,
  onNextWeek,
  onToday,
  categories,
  selectedCategory,
  onToggleCategory,
  statusFilter,
  onStatusFilterChange,
  onAddTaskClick,
  onAutoScheduleClick,
  isPrivacyUnlocked = false,
  isGlobalPrivacyUnlocked = false,
  unlockedScheduleIds,
  onUnlockSingle,
  onTogglePrivacyLock,
  onUnlockSuccess,
  pendingInvitationsCount = 0,
  onOpenInvitationsClick,
}: CalendarControlsProps) {
  const { t, isEnglish } = useLanguage();
  const tr = (vi: string, en: string) => isEnglish ? en : vi;
  const categoryMaps = useMemo(() => buildCategoryLookupMaps(categories), [categories]);
  const localizedStatusOptions = useMemo(
    () => [
      { id: 'ALL', label: t('cal.allStatuses'), dotColor: '#6C5CE7' },
      { id: 'TODO', label: t('cal.statusTodo'), dotColor: '#64748B' },
      { id: 'IN_PROGRESS', label: t('cal.statusInProgress'), dotColor: '#D97706' },
      { id: 'OVERDUE', label: t('cal.statusOverdue'), dotColor: '#EF4444' },
      { id: 'COMPLETED', label: t('cal.statusCompleted'), dotColor: '#10B981' },
    ],
    [t]
  );
  const [isPrivacyPopoverOpen, setIsPrivacyPopoverOpen] = useState(false);
  const [activeLockedTaskId, setActiveLockedTaskId] = useState<number | null>(null);
  const [activeLockedTaskRect, setActiveLockedTaskRect] = useState<DOMRect | null>(null);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [shouldRenderFilter, setShouldRenderFilter] = useState(false);
  const [isFilterExiting, setIsFilterExiting] = useState(false);
  const filterMenuRef = useRef<HTMLDivElement>(null);
  const filterTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [isCategoryOpen, setIsCategoryOpen] = useState(false);
  const [shouldRenderCategory, setShouldRenderCategory] = useState(false);
  const [isCategoryExiting, setIsCategoryExiting] = useState(false);
  const categoryMenuRef = useRef<HTMLDivElement>(null);
  const categoryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Auto-tick every 15s so upcoming task list refreshes smoothly in realtime
  const [currentTimeMs, setCurrentTimeMs] = useState(() => Date.now());

  useEffect(() => {
    const interval = setInterval(() => {
      setCurrentTimeMs(Date.now());
    }, 15000);
    return () => clearInterval(interval);
  }, []);

  // Filter dropdown open/close animation lifecycle
  useEffect(() => {
    if (isFilterOpen) {
      setShouldRenderFilter(true);
      setIsFilterExiting(false);
    } else if (shouldRenderFilter) {
      setIsFilterExiting(true);
      const timer = setTimeout(() => {
        setShouldRenderFilter(false);
        setIsFilterExiting(false);
      }, 190);
      return () => clearTimeout(timer);
    }
  }, [isFilterOpen, shouldRenderFilter]);

  const handleFilterMouseEnter = () => {
    if (filterTimerRef.current) clearTimeout(filterTimerRef.current);
    setIsFilterOpen(true);
  };

  const handleFilterMouseLeave = () => {
    if (filterTimerRef.current) clearTimeout(filterTimerRef.current);
    filterTimerRef.current = setTimeout(() => {
      setIsFilterOpen(false);
    }, 220);
  };

  useEffect(() => {
    if (!isFilterOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (filterMenuRef.current && !filterMenuRef.current.contains(e.target as Node)) {
        setIsFilterOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isFilterOpen]);

  // Category dropdown open/close animation lifecycle
  useEffect(() => {
    if (isCategoryOpen) {
      setShouldRenderCategory(true);
      setIsCategoryExiting(false);
    } else if (shouldRenderCategory) {
      setIsCategoryExiting(true);
      const timer = setTimeout(() => {
        setShouldRenderCategory(false);
        setIsCategoryExiting(false);
      }, 190);
      return () => clearTimeout(timer);
    }
  }, [isCategoryOpen, shouldRenderCategory]);

  const handleCategoryMouseEnter = () => {
    if (categoryTimerRef.current) clearTimeout(categoryTimerRef.current);
    setIsCategoryOpen(true);
  };

  const handleCategoryMouseLeave = () => {
    if (categoryTimerRef.current) clearTimeout(categoryTimerRef.current);
    categoryTimerRef.current = setTimeout(() => {
      setIsCategoryOpen(false);
    }, 220);
  };

  useEffect(() => {
    if (!isCategoryOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (categoryMenuRef.current && !categoryMenuRef.current.contains(e.target as Node)) {
        setIsCategoryOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isCategoryOpen]);

  // ── Tính toán công việc đang diễn ra & sắp tới (hỗ trợ đa ngày, múi giờ chuẩn, fallback 7 ngày) ──
  const userTimeZone = getStoredTimezone();
  const nowTime = currentTimeMs;
  const currentYMD = getYmdInTimezone(nowTime, userTimeZone);
  const tomorrowYMD = getYmdInTimezone(nowTime + 24 * 60 * 60 * 1000, userTimeZone);

  const { currentTasks, upcomingTasks, isFutureLookahead } = useMemo(() => {
    const normalized = timeBlocks
      .filter((b) => b.status !== 'COMPLETED' && b.status !== 'CANCELLED' && Boolean(b.startTime))
      .map((b) => {
        const startMs = Date.parse(b.startTime);
        if (Number.isNaN(startMs)) return null;
        const parsedEnd = b.endTime ? Date.parse(b.endTime) : NaN;
        const endMs =
          !Number.isNaN(parsedEnd) && parsedEnd > startMs
            ? parsedEnd
            : startMs + 60 * 60 * 1000;
        const startYmd = getYmdInTimezone(startMs, userTimeZone);
        return { task: b, startMs, endMs, startYmd };
      })
      .filter((item): item is { task: TimeBlock; startMs: number; endMs: number; startYmd: string } => item !== null);

    // 1. Đang diễn ra (kể cả công việc bắt đầu từ ngày hôm trước kéo dài qua nửa đêm)
    const active = normalized
      .filter((item) => item.startMs <= nowTime && nowTime < item.endMs)
      .sort((a, b) => a.endMs - b.endMs || a.startMs - b.startMs);

    // 2. Sắp tới hôm nay
    const todayFuture = normalized
      .filter((item) => item.startMs > nowTime && item.startYmd === currentYMD)
      .sort((a, b) => a.startMs - b.startMs);

    // 3. Nếu hôm nay không còn việc, tự động mở rộng tìm trong 7 ngày tới (tối đa 8 mục)
    const lookaheadLimitMs = nowTime + 7 * 24 * 60 * 60 * 1000;
    const next7Days =
      todayFuture.length === 0 && active.length === 0
        ? normalized
          .filter((item) => item.startMs > nowTime && item.startMs <= lookaheadLimitMs)
          .sort((a, b) => a.startMs - b.startMs)
          .slice(0, 8)
        : [];

    const chosenUpcoming = todayFuture.length > 0 ? todayFuture : next7Days;

    return {
      currentTasks: active.map((i) => ({ ...i.task, _ymd: i.startYmd })),
      upcomingTasks: chosenUpcoming.map((i) => ({ ...i.task, _ymd: i.startYmd })),
      isFutureLookahead: todayFuture.length === 0 && active.length === 0 && next7Days.length > 0,
    };
  }, [timeBlocks, nowTime, currentYMD, userTimeZone]);

  const isTaskLocked = (task: TimeBlock) =>
    Boolean(task.isLocked && !isGlobalPrivacyUnlocked && !unlockedScheduleIds?.has(task.id));

  const openTaskUnlock = (task: TimeBlock, target: HTMLElement) => {
    setActiveLockedTaskId(task.id);
    setActiveLockedTaskRect(target.getBoundingClientRect());
  };

  const closeTaskUnlock = () => {
    setActiveLockedTaskId(null);
    setActiveLockedTaskRect(null);
  };

  const totalUpcomingCount = currentTasks.length + upcomingTasks.length;

  return (
    <div className="calendar-controls-wrapper">
      {/* ── CỘT BÊN TRÁI: Lời chào + Hàng 1 (Date nav & 2 Action btns) + Hàng 2 (View switcher & 2 Filter btns) ── */}
      <div className="calendar-controls-left-col">
        {/* Lời chào trang chủ */}
        <div className="calendar-hero-greeting">
          <h1 className="hero-greeting-title">{t('cal.hello')} {userName ?? tr('Người dùng', 'User')}</h1>
          <p className="hero-greeting-sub">{t('cal.goodDay')}</p>
        </div>

        {/* Hàng 1: Điều hướng ngày bên trái, 2 nút tác vụ bên phải */}
        <div className="calendar-controls-row1">
          <div className="date-nav-group">
            <span className="current-date-range-text">{currentWeekText}</span>
            <div className="date-arrows">
              <button className="date-nav-btn" onClick={onPrevWeek} title={t('cal.prevRange')} aria-label={t('cal.prevRange')}>
                <ChevronLeft size={16} />
              </button>
              <button className="date-nav-btn" onClick={onNextWeek} title={t('cal.nextRange')} aria-label={t('cal.nextRange')}>
                <ChevronRight size={16} />
              </button>
            </div>
            <button className="today-btn" onClick={onToday}>
              {t('cal.today')}
            </button>
          </div>

          <div className="action-buttons-group">
            {onOpenInvitationsClick && (
              <button
                type="button"
                className="invitations-btn"
                onClick={onOpenInvitationsClick}
                title={t('cal.invitationsTooltip')}
              >
                <Share2 size={14} style={{ flexShrink: 0 }} />
                <span className="invitations-btn-label">{t('cal.invitations')}</span>
                {pendingInvitationsCount > 0 && (
                  <span className="invitations-btn-badge">
                    {pendingInvitationsCount > 99 ? '99+' : pendingInvitationsCount}
                  </span>
                )}
              </button>
            )}
            {onAutoScheduleClick && (
              <button
                type="button"
                onClick={onAutoScheduleClick}
                className="auto-schedule-btn"
                title={t('cal.autoSchedule')}
              >
                <Zap size={14} fill="currentColor" />
                <span className="btn-label-text">{t('cal.autoSchedule')}</span>
              </button>
            )}

            {onAddTaskClick && (
              <button className="add-task-btn" onClick={onAddTaskClick} id="add-task-btn" title={t('cal.addTask')}>
                <Plus size={15} strokeWidth={2.5} />
                <span className="btn-label-text">{t('cal.addTask')}</span>
              </button>
            )}
          </div>
        </div>

        {/* Hàng 2: Chuyển Ngày/Tuần/Tháng bên trái, 2 nút Phân loại & Tất cả trạng thái bên phải */}
        <div className="calendar-controls-row2">
          <div className="view-toggle">
            <button
              className={`view-btn ${viewMode === 'day' ? 'active' : ''}`}
              onClick={() => onViewModeChange('day')}
            >
              {t('cal.day')}
            </button>
            <button
              className={`view-btn ${viewMode === 'week' ? 'active' : ''}`}
              onClick={() => onViewModeChange('week')}
            >
              {t('cal.week')}
            </button>
            <button
              className={`view-btn ${viewMode === 'month' ? 'active' : ''}`}
              onClick={() => onViewModeChange('month')}
            >
              {t('cal.month')}
            </button>
          </div>

          <div className="filter-buttons-group">
            {/* 1. Nút Ổ khóa riêng tư (Icon gộp lock+eye, nằm bên trái 2 nút) */}
            <div className="privacy-lock-wrapper" style={{ position: 'relative' }}>
              <button
                type="button"
                className={`privacy-lock-btn ${isPrivacyUnlocked ? 'is-unlocked' : 'is-locked'}`}
                onClick={() => {
                  if (isPrivacyUnlocked) {
                    onTogglePrivacyLock?.();
                  } else {
                    setIsPrivacyPopoverOpen((prev) => !prev);
                  }
                }}
                title={
                  isPrivacyUnlocked
                    ? tr('Lịch trình riêng tư đang MỞ. Nhấn để khóa lại ngay!', 'Private schedules are unlocked. Click to relock them.')
                    : tr('Lịch trình riêng tư đang KHÓA. Nhấn để mở khóa toàn bộ lịch trình!', 'Private schedules are locked. Click to unlock them all.')
                }
              >
                <EyeLockIcon locked={!isPrivacyUnlocked} size={14} />
              </button>

              <PrivacyCalloutPopover
                isOpen={isPrivacyPopoverOpen}
                title={tr('Vui lòng nhập mật khẩu để mở khóa toàn bộ lịch trình!', 'Enter your password to unlock all private schedules.')}
                onClose={() => setIsPrivacyPopoverOpen(false)}
                onSuccess={() => {
                  setIsPrivacyPopoverOpen(false);
                  onUnlockSuccess?.();
                }}
              />
            </div>
            {/* 1. Nút Phân loại (Dropdown) */}
            <div
              className="category-dropdown-wrapper"
              ref={categoryMenuRef}
              onMouseEnter={handleCategoryMouseEnter}
              onMouseLeave={handleCategoryMouseLeave}
            >
              <button
                type="button"
                className="category-btn"
                onClick={() => setIsCategoryOpen(!isCategoryOpen)}
                aria-expanded={isCategoryOpen}
                title={tr('Lọc theo nhóm phân loại', 'Filter by category')}
              >
                {selectedCategory ? (
                  <span
                    className="category-dot"
                    style={{
                      background:
                        (selectedCategory
                          ? categoryMaps.byNameLower.get(selectedCategory.trim().toLowerCase())?.colorCode
                          : undefined) || 'var(--primary)',
                    }}
                  />
                ) : (
                  <Tag size={13} />
                )}
                <span className="btn-label-text">
                  {selectedCategory || t('cal.category')}
                </span>
                <ChevronDown
                  size={13}
                  style={{
                    transform: isCategoryOpen ? 'rotate(180deg)' : 'none',
                    transition: 'transform 0.2s ease',
                  }}
                />
              </button>

              {shouldRenderCategory && (
                <div
                  className="category-dropdown-menu"
                  style={{
                    position: 'absolute',
                    top: 'calc(100% + 6px)',
                    right: 0,
                    width: 190,
                    background: 'var(--surface)',
                    border: '1px solid var(--border)',
                    borderRadius: 12,
                    boxShadow: '0 10px 25px rgba(0,0,0,0.18)',
                    padding: '6px 0',
                    zIndex: 1000,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 2,
                    animation: isCategoryExiting
                      ? 'dropdownFadeOut 0.18s cubic-bezier(0.4, 0, 1, 1) forwards'
                      : 'dropdownSpringDown 0.22s cubic-bezier(0.16, 1.2, 0.3, 1) both',
                    pointerEvents: isCategoryExiting ? 'none' : 'auto',
                  }}
                >
                  {/* Option: Tất cả phân loại */}
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedCategory) {
                        onToggleCategory(selectedCategory);
                      }
                      setIsCategoryOpen(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '8px 14px',
                      border: 'none',
                      background: !selectedCategory ? 'var(--primary-bg)' : 'transparent',
                      color: !selectedCategory ? 'var(--primary)' : 'var(--text)',
                      fontSize: '0.82rem',
                      fontWeight: !selectedCategory ? 700 : 500,
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'background 0.15s',
                    }}
                    onMouseEnter={(e) => {
                      if (selectedCategory) e.currentTarget.style.backgroundColor = 'var(--border-light)';
                    }}
                    onMouseLeave={(e) => {
                      if (selectedCategory) e.currentTarget.style.backgroundColor = 'transparent';
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Tag size={13} style={{ opacity: 0.7 }} />
                      <span>{t('cal.allCategories')}</span>
                    </div>
                    {!selectedCategory && <Check size={14} style={{ color: 'var(--primary)', flexShrink: 0 }} />}
                  </button>

                  {/* Danh sách từng phân loại */}
                  {categories.map((cat) => {
                    const isSelected = selectedCategory === cat.name;
                    const catDisplayName = localizeBuiltInCategory(cat.name, isEnglish);
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => {
                          onToggleCategory(cat.name);
                          setIsCategoryOpen(false);
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '8px 14px',
                          border: 'none',
                          background: isSelected ? 'var(--primary-bg)' : 'transparent',
                          color: isSelected ? 'var(--primary)' : 'var(--text)',
                          fontSize: '0.82rem',
                          fontWeight: isSelected ? 700 : 500,
                          cursor: 'pointer',
                          textAlign: 'left',
                          transition: 'background 0.15s',
                        }}
                        onMouseEnter={(e) => {
                          if (!isSelected) e.currentTarget.style.backgroundColor = 'var(--border-light)';
                        }}
                        onMouseLeave={(e) => {
                          if (!isSelected) e.currentTarget.style.backgroundColor = 'transparent';
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span
                            style={{
                              width: 8,
                              height: 8,
                              borderRadius: '50%',
                              backgroundColor: cat.colorCode,
                              flexShrink: 0,
                            }}
                          />
                          <span>{catDisplayName}</span>
                        </div>
                        {isSelected && <Check size={14} style={{ color: 'var(--primary)', flexShrink: 0 }} />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 2. Nút Tất cả trạng thái (Dropdown) */}
            <div
              className="filter-dropdown-wrapper"
              ref={filterMenuRef}
              onMouseEnter={handleFilterMouseEnter}
              onMouseLeave={handleFilterMouseLeave}
            >
              <button
                type="button"
                className="filter-btn"
                onClick={() => setIsFilterOpen(!isFilterOpen)}
                title={tr('Lọc theo trạng thái công việc', 'Filter by task status')}
              >
                <SlidersHorizontal size={13} />
                <span className="btn-label-text">
                  {statusFilter === 'ALL' && t('cal.allStatuses')}
                  {statusFilter === 'TODO' && t('cal.statusTodo')}
                  {statusFilter === 'IN_PROGRESS' && t('cal.statusInProgress')}
                  {statusFilter === 'OVERDUE' && t('cal.statusOverdue')}
                  {statusFilter === 'COMPLETED' && t('cal.statusCompleted')}
                </span>
                <ChevronDown
                  size={13}
                  style={{
                    transform: isFilterOpen ? 'rotate(180deg)' : 'none',
                    transition: 'transform 0.2s ease',
                  }}
                />
              </button>

              {shouldRenderFilter && (
                <div
                  className="filter-dropdown-menu"
                  style={{
                    position: 'absolute',
                    top: 'calc(100% + 6px)',
                    right: 0,
                    width: 200,
                    background: 'var(--surface)',
                    border: '1px solid var(--border)',
                    borderRadius: 12,
                    boxShadow: '0 10px 25px rgba(0,0,0,0.18)',
                    padding: '6px 0',
                    zIndex: 1000,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 2,
                    animation: isFilterExiting
                      ? 'dropdownFadeOut 0.18s cubic-bezier(0.4, 0, 1, 1) forwards'
                      : 'dropdownSpringDown 0.22s cubic-bezier(0.16, 1.2, 0.3, 1) both',
                    pointerEvents: isFilterExiting ? 'none' : 'auto',
                  }}
                >
                  {localizedStatusOptions.map((opt) => {
                    const isSelected = statusFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          onStatusFilterChange(opt.id);
                          setIsFilterOpen(false);
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '8px 14px',
                          border: 'none',
                          background: isSelected ? 'var(--primary-bg)' : 'transparent',
                          color: isSelected ? 'var(--primary)' : 'var(--text)',
                          fontSize: '0.82rem',
                          fontWeight: isSelected ? 700 : 500,
                          cursor: 'pointer',
                          textAlign: 'left',
                          transition: 'background 0.15s',
                        }}
                        onMouseEnter={(e) => {
                          if (!isSelected) e.currentTarget.style.backgroundColor = 'var(--border-light)';
                        }}
                        onMouseLeave={(e) => {
                          if (!isSelected) e.currentTarget.style.backgroundColor = 'transparent';
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span
                            style={{
                              width: 8,
                              height: 8,
                              borderRadius: '50%',
                              backgroundColor: opt.dotColor,
                              flexShrink: 0,
                            }}
                          />
                          <span>{opt.label}</span>
                        </div>
                        {isSelected && <Check size={14} style={{ color: 'var(--primary)', flexShrink: 0 }} />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

          </div>
        </div>
      </div>

      {/* ── CỘT BÊN PHẢI: Thẻ dọc "CÔNG VIỆC SẮP TỚI" kèm danh sách cuộn được ── */}
      <div
        className="upcoming-tasks-card"
        title={isEnglish ? 'Live & upcoming scheduled tasks' : 'Danh sách công việc đang làm & sắp tới'}
      >
        <div className="upcoming-tasks-header">
          <div className="upcoming-tasks-title">
            <CalendarClock size={14} className="upcoming-icon-amber" />
            <span>{t('cal.upcomingTitle')}</span>
          </div>
          {totalUpcomingCount > 0 && (
            <span className="upcoming-count-badge">
              {currentTasks.length > 0
                ? (currentTasks.length === 1 && isTaskLocked(currentTasks[0])
                  ? (isEnglish ? '1 locked' : '1 đã khóa')
                  : (isEnglish ? `${currentTasks.length} live` : `${currentTasks.length} đang làm`)) +
                (upcomingTasks.length > 0 ? ' · ' : '')
                : ''}
              {upcomingTasks.length > 0
                ? (isEnglish
                  ? `${upcomingTasks.length} ${isFutureLookahead ? 'soon' : 'upcoming'}`
                  : `${upcomingTasks.length} sắp tới`)
                : ''}
            </span>
          )}
        </div>

        {/* Danh sách nhỏ cuộn được */}
        <div className="upcoming-tasks-scroll">
          {currentTasks.map((task) => {
            const locked = isTaskLocked(task);
            const accent = resolveTaskAccentColor(task, categoryMaps);
            const startLabel = formatTimeInTimezone(task.startTime, userTimeZone);
            const endLabel = formatTimeInTimezone(task.endTime, userTimeZone);
            return (
              <div
                key={`live-${task.id}`}
                className={`upcoming-task-item${locked ? '' : ' is-live'}`}
                style={{ '--upcoming-accent': accent } as React.CSSProperties}
                onClick={(event) => {
                  if (locked) openTaskUnlock(task, event.currentTarget);
                  else onSelectTask?.(task);
                }}
                title={
                  locked
                    ? tr(`Đã khóa (${startLabel}–${endLabel})`, `Locked (${startLabel}–${endLabel})`)
                    : tr(`Đang diễn ra: ${task.title} (${startLabel}–${endLabel})`, `In progress: ${task.title} (${startLabel}–${endLabel})`)
                }
              >
                <span
                  className={`upcoming-dot${locked ? '' : ' live-dot'}`}
                  style={{ backgroundColor: accent }}
                />
                <span className="upcoming-time">
                  {locked ? `${startLabel}–${endLabel}` : startLabel}
                </span>
                <span className="upcoming-name">{locked ? tr('Đã khóa', 'Locked') : task.title}</span>
                {!locked && (
                  <span className="upcoming-live-tag">{isEnglish ? 'Live' : 'Đang làm'}</span>
                )}
              </div>
            );
          })}

          {upcomingTasks.map((task) => {
            const locked = isTaskLocked(task);
            const accent = resolveTaskAccentColor(task, categoryMaps);
            const startLabel = formatTimeInTimezone(task.startTime, userTimeZone);
            const endLabel = formatTimeInTimezone(task.endTime, userTimeZone);
            const dayBadge = formatRelativeDayBadge(task._ymd, currentYMD, tomorrowYMD, isEnglish);
            return (
              <div
                key={`up-${task.id}`}
                className="upcoming-task-item"
                style={{ '--upcoming-accent': accent } as React.CSSProperties}
                onClick={(event) => {
                  if (locked) openTaskUnlock(task, event.currentTarget);
                  else onSelectTask?.(task);
                }}
                title={
                  locked
                    ? tr(`Đã khóa (${dayBadge ? `${dayBadge} ` : ''}${startLabel}–${endLabel})`, `Locked (${dayBadge ? `${dayBadge} ` : ''}${startLabel}–${endLabel})`)
                    : tr(`Sắp tới: ${task.title} (${dayBadge ? `${dayBadge} ` : ''}${startLabel}–${endLabel}) · Nhấp để xem`, `Upcoming: ${task.title} (${dayBadge ? `${dayBadge} ` : ''}${startLabel}–${endLabel}) · Click to view`)
                }
              >
                <span className="upcoming-dot" style={{ backgroundColor: accent }} />
                {dayBadge && <span className="upcoming-day-tag">{dayBadge}</span>}
                <span className="upcoming-time">
                  {locked ? `${startLabel}–${endLabel}` : startLabel}
                </span>
                <span className="upcoming-name">{locked ? tr('Đã khóa', 'Locked') : task.title}</span>
              </div>
            );
          })}

          {totalUpcomingCount === 0 && (
            <div className="upcoming-empty">
              <CheckCircle2 size={14} className="upcoming-empty-icon" />
              <span>
                {isEnglish
                  ? 'No upcoming tasks in the next 7 days'
                  : 'Không có việc gì trong 7 ngày tới!'}
              </span>
            </div>
          )}
        </div>
      </div>

      <PrivacyCalloutPopover
        isOpen={activeLockedTaskId !== null}
        title={tr('Vui lòng nhập mật khẩu để mở khóa lịch trình này!', 'Enter your password to unlock this schedule.')}
        targetRect={activeLockedTaskRect}
        onClose={closeTaskUnlock}
        onSuccess={() => {
          const taskId = activeLockedTaskId;
          closeTaskUnlock();
          if (taskId !== null && onUnlockSingle) onUnlockSingle(taskId);
          else onUnlockSuccess?.();
        }}
      />
    </div>
  );
}
