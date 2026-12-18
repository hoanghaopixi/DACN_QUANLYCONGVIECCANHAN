import { CSSProperties, useState, useRef, useEffect, useLayoutEffect, useMemo } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { createPortal } from 'react-dom';
import { TimeBlock, Category } from '../types';
import { Plus, Trash2, Copy, Check } from 'lucide-react';
import EyeLockIcon from './EyeLockIcon';
import PrivacyCalloutPopover from './PrivacyCalloutPopover';
import DuplicateSchedulePopover from './DuplicateSchedulePopover';
import { formatDateDDMMYYYY } from '../utils/dateTimeFormat';
import { buildCategoryLookupMaps, resolveCategoryFromMaps } from '../utils/lookupMaps';

interface MonthCalendarProps {
  currentDate: Date;
  timeBlocks: (TimeBlock & { isRecurring?: boolean; subtext?: string; colorOverride?: string; priority?: string })[];
  categories: Category[];
  selectedCategory: string | null;
  statusFilter: string;
  onSelectBlock: (block: TimeBlock) => void;
  onAddAtDate: (dateStr: string) => void;
  onDeleteTask?: (id: number) => void;
  onToggleTaskStatus?: (id: number, status: 'TODO' | 'COMPLETED') => void;
  onDuplicateTask?: (task: TimeBlock) => void;
  onReload?: () => Promise<void> | void;
  onShowToast?: (msg: string) => void;
  onJumpToDate?: (date: Date) => void;
  activeWorkspaceId?: number;
  onToggleTaskLock?: (id: number, locked: boolean) => void;
  isPrivacyUnlocked?: boolean;
  unlockedScheduleIds?: Set<number>;
  onUnlockSingle?: (id: number) => void;
  onLockSingle?: (id: number) => void;
  onUnlockSuccess?: () => void;
  onTogglePrivacyLock?: () => void;
}

interface HoveredMonthDay {
  date: Date;
  dateStr: string;
  anchor: HTMLDivElement;
}

export default function MonthCalendar({
  currentDate,
  timeBlocks,
  categories,
  selectedCategory,
  statusFilter,
  onSelectBlock,
  onAddAtDate,
  onDeleteTask,
  onToggleTaskStatus,
  onDuplicateTask: _onDuplicateTask,
  onReload,
  onShowToast,
  onJumpToDate,
  activeWorkspaceId,
  onToggleTaskLock,
  isPrivacyUnlocked = false,
  unlockedScheduleIds,
  onUnlockSingle,
  onLockSingle,
}: MonthCalendarProps) {
  const { isEnglish } = useLanguage();
  const tr = (vi: string, en: string) => isEnglish ? en : vi;
  const [hoveredDay, setHoveredDay] = useState<HoveredMonthDay | null>(null);
  const [popoverPosition, setPopoverPosition] = useState<CSSProperties | null>(null);
  const [isPopoverClosing, setIsPopoverClosing] = useState(false);
  const [isDaySwitching, setIsDaySwitching] = useState(false);
  const [isMonthPopoverPinned, setIsMonthPopoverPinned] = useState(false);
  const [activeLockedTaskId, setActiveLockedTaskId] = useState<number | null>(null);
  const [activeLockedTaskRect, setActiveLockedTaskRect] = useState<DOMRect | null>(null);
  const [duplicatePopoverTask, setDuplicatePopoverTask] = useState<{ task: TimeBlock & { priority?: string; colorOverride?: string }; rect: DOMRect } | null>(null);
  const [isClosingDuplicatePopover, setIsClosingDuplicatePopover] = useState(false);
  const [hoveredActionTask, setHoveredActionTask] = useState<{ id: number; rect: DOMRect } | null>(null);

  const closeDuplicatePopover = () => {
    if (!duplicatePopoverTask) return;
    setIsClosingDuplicatePopover(true);
    window.setTimeout(() => {
      setDuplicatePopoverTask(null);
      setIsClosingDuplicatePopover(false);
    }, 160);
  };

  useEffect(() => {
    if (!duplicatePopoverTask) return;
    const handleOutsideClick = () => closeDuplicatePopover();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDuplicatePopover();
    };
    window.addEventListener('click', handleOutsideClick);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('click', handleOutsideClick);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [duplicatePopoverTask]);
  const calendarWrapperRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const taskHoverCardRef = useRef<HTMLDivElement>(null);
  const hoverCloseTimer = useRef<number | null>(null);
  const actionCloseTimer = useRef<number | null>(null);
  const daySwitchTimer = useRef<number | null>(null);

  const computePopoverPos = (anchor: HTMLElement, measuredHeight = 160): CSSProperties | null => {
    const rect = anchor.getBoundingClientRect();
    const viewportWidth = document.documentElement.clientWidth;
    const viewportHeight = window.innerHeight;
    const edge = 10;
    const gap = -6;
    if (rect.bottom <= edge || rect.top >= viewportHeight - edge) {
      return null;
    }
    const spaceBelow = Math.max(0, viewportHeight - rect.bottom - edge - gap);
    const spaceAbove = Math.max(0, rect.top - edge - gap);
    const maxHeight = Math.max(1, Math.min(320, viewportHeight - edge * 2));
    const height = Math.min(measuredHeight, maxHeight);
    const opensUp = spaceBelow < height && spaceAbove > spaceBelow;
    const width = Math.max(1, Math.min(250, viewportWidth - edge * 2));
    const left = Math.round(Math.max(edge, Math.min(rect.left, viewportWidth - width - edge)));
    const preferredTop = opensUp ? rect.top - height - gap : rect.bottom + gap;
    const top = Math.round(Math.max(edge, Math.min(preferredTop, viewportHeight - height - edge)));
    return {
      position: 'fixed',
      top,
      left,
      width,
      maxHeight,
      zIndex: 99999,
      transformOrigin: opensUp ? 'bottom left' : 'top left',
    };
  };

  const clearHoverClose = () => {
    if (hoverCloseTimer.current !== null) {
      window.clearTimeout(hoverCloseTimer.current);
      hoverCloseTimer.current = null;
    }
  };

  const clearDaySwitchTimer = () => {
    if (daySwitchTimer.current !== null) {
      window.clearTimeout(daySwitchTimer.current);
      daySwitchTimer.current = null;
    }
  };

  const clearActionCloseTimer = () => {
    if (actionCloseTimer.current !== null) {
      window.clearTimeout(actionCloseTimer.current);
      actionCloseTimer.current = null;
    }
  };

  const scheduleHoverClose = () => {
    clearHoverClose();
    clearDaySwitchTimer();
    clearActionCloseTimer();
    setIsDaySwitching(false);
    setIsMonthPopoverPinned(false);
    setIsPopoverClosing(true);
    hoverCloseTimer.current = window.setTimeout(() => {
      setHoveredDay(null);
      setHoveredActionTask(null);
      setPopoverPosition(null);
      setIsPopoverClosing(false);
      hoverCloseTimer.current = null;
    }, 180);
  };

  const openLockedTaskUnlock = (taskId: number, target: HTMLElement) => {
    clearActionCloseTimer();
    clearHoverClose();
    setIsMonthPopoverPinned(true);
    setIsPopoverClosing(false);
    setActiveLockedTaskId(taskId);
    setActiveLockedTaskRect(target.getBoundingClientRect());
  };

  // Keep the day list mounted while the password callout or duplicate popover is open.
  useEffect(() => {
    if (!hoveredDay || !isMonthPopoverPinned || activeLockedTaskId !== null || duplicatePopoverTask !== null) return;

    const handlePointerMove = (event: PointerEvent) => {
      const target = event.target as Node | null;
      const overDayFloat = Boolean(target && popoverRef.current?.contains(target));
      const overTaskFloat = Boolean(target && taskHoverCardRef.current?.contains(target));
      const overAnchor = Boolean(target && hoveredDay.anchor.contains(target));
      if (overDayFloat || overTaskFloat || overAnchor) {
        clearHoverClose();
        setIsPopoverClosing(false);
        setIsMonthPopoverPinned(overDayFloat || overTaskFloat);
        return;
      }
      // If pointer moved directly onto another day cell, let that cell's onMouseEnter take over immediately
      if (target instanceof Element && target.closest('.month-day-cell')) {
        setIsMonthPopoverPinned(false);
        return;
      }
      scheduleHoverClose();
    };

    document.addEventListener('pointermove', handlePointerMove, { passive: true });
    return () => document.removeEventListener('pointermove', handlePointerMove);
  }, [hoveredDay, isMonthPopoverPinned, activeLockedTaskId, duplicatePopoverTask]);

  useEffect(() => () => {
    clearHoverClose();
    clearDaySwitchTimer();
    clearActionCloseTimer();
  }, []);

  useLayoutEffect(() => {
    if (!hoveredDay) {
      setPopoverPosition(null);
      return;
    }

    const updatePopoverPosition = () => {
      const anchor = hoveredDay.anchor;
      const popover = popoverRef.current;
      if (!anchor.isConnected || !popover) return;

      const measuredHeight = popover.getBoundingClientRect().height || 160;
      const nextPos = computePopoverPos(anchor, measuredHeight);
      if (!nextPos) {
        scheduleHoverClose();
        return;
      }

      setPopoverPosition((current) => {
        if (
          current &&
          current.top === nextPos.top &&
          current.left === nextPos.left &&
          current.width === nextPos.width &&
          current.maxHeight === nextPos.maxHeight &&
          current.transformOrigin === nextPos.transformOrigin
        ) return current;
        return nextPos;
      });
    };

    updatePopoverPosition();
    window.addEventListener('resize', updatePopoverPosition);
    window.addEventListener('scroll', updatePopoverPosition, true);
    return () => {
      window.removeEventListener('resize', updatePopoverPosition);
      window.removeEventListener('scroll', updatePopoverPosition, true);
    };
  }, [hoveredDay]);
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();

  // First day of month
  const firstDay = new Date(year, month, 1);
  // Last day of month
  const lastDay = new Date(year, month + 1, 0);

  // Day of week for 1st day (0 is Sun, 1 is Mon, ...)
  const startDayOfWeek = firstDay.getDay();
  // Monday-based offset (0 for Mon, 6 for Sun)
  const mondayOffset = startDayOfWeek === 0 ? 6 : startDayOfWeek - 1;

  // Total days to display (padded to multiple of 7)
  const daysInMonth = lastDay.getDate();
  const totalSlots = Math.ceil((mondayOffset + daysInMonth) / 7) * 7;

  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  const weekHeaders = isEnglish
    ? ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
    : ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ Nhật'];

  const formatCalendarDate = (date: Date) => isEnglish
    ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(date)
    : formatDateDDMMYYYY(date);
  // Lập chỉ mục HashMap danh mục (O(1) lookup cho từng ô ngày trên lịch tháng)
  const categoryMaps = useMemo(() => buildCategoryLookupMaps(categories), [categories]);

  // Memoized filtered blocks grouped by YYYY-MM-DD so hovering across days is O(1)
  const tasksByDate = useMemo(() => {
    const nowTs = Date.now();
    const selectedCat = selectedCategory
      ? categoryMaps.byNameLower.get(selectedCategory.trim().toLowerCase()) || null
      : null;
    const map = new Map<string, typeof timeBlocks>();
    for (const b of timeBlocks) {
      if (statusFilter !== 'ALL') {
        if (statusFilter === 'OVERDUE') {
          const isPast = b.status === 'OVERDUE' || (b.status !== 'COMPLETED' && new Date(b.endTime || b.startTime).getTime() < nowTs);
          if (!isPast) continue;
        } else if (b.status !== statusFilter) {
          continue;
        }
      }
      if (selectedCat) {
        if (b.categoryId != null) {
          if (Number(b.categoryId) !== Number(selectedCat.id)) continue;
        } else if (b.categoryType !== selectedCat.type) {
          continue;
        }
      }
      const d = new Date(b.startTime);
      if (!Number.isFinite(d.getTime())) continue;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const list = map.get(key);
      if (list) list.push(b);
      else map.set(key, [b]);
    }
    for (const list of map.values()) {
      list.sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
    }
    return map;
  }, [timeBlocks, statusFilter, selectedCategory, categoryMaps]);

  const hoveredDayTasks = hoveredDay ? (tasksByDate.get(hoveredDay.dateStr) || []) : [];

  const getCategoryColor = (task: { categoryId?: number; categoryType?: string; colorOverride?: string }) => {
    const matchedCat = resolveCategoryFromMaps(categoryMaps, {
      categoryId: task.categoryId,
      categoryType: task.categoryType as Category['type'] | undefined,
    });
    if (matchedCat?.colorCode && /^#[0-9A-F]{6}$/i.test(matchedCat.colorCode.trim())) {
      return matchedCat.colorCode.trim();
    }
    const rawOverride = task.colorOverride ? task.colorOverride.trim() : '';
    if (rawOverride && rawOverride.toUpperCase() !== '#6C5CE7' && /^#[0-9A-F]{6}$/i.test(rawOverride)) {
      return rawOverride;
    }
    switch (task.categoryType) {
      case 'STUDY': return '#527CA0';
      case 'WORK': return '#74678D';
      case 'HEALTH': return '#4F806B';
      case 'ENTERTAINMENT': return '#A47743';
      default: return rawOverride && /^#[0-9A-F]{6}$/i.test(rawOverride) ? rawOverride : '#426C67';
    }
  };

  return (
    <div
      ref={calendarWrapperRef}
      className="month-calendar-wrapper"
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        border: '1px solid var(--border)',
        borderRadius: '14px 14px 0 0',
      }}
    >
      {/* ── Day Headers Wrapper ── */}
      <div
        className="calendar-header-wrapper"
        style={{
          display: 'flex',
          width: '100%',
          borderBottom: '1px solid var(--border)',
          flexShrink: 0,
          boxSizing: 'border-box',
        }}
      >
        <div
          className="calendar-header"
          style={{
            flex: 1,
            display: 'grid',
            gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
          }}
        >
          {weekHeaders.map((head, idx) => (
            <div
              key={head}
              style={{
                padding: '10px 8px',
                textAlign: 'center',
                fontSize: '0.78rem',
                fontWeight: 600,
                color: 'var(--text-muted)',
                borderRight: idx === 6 ? 'none' : '1px solid var(--border-light)',
                boxSizing: 'border-box',
                minWidth: 0,
                overflow: 'hidden',
                whiteSpace: 'nowrap',
                textOverflow: 'ellipsis',
              }}
            >
              {head}
            </div>
          ))}
        </div>
      </div>

      {/* ── Month Grid Body ── */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'grid',
          gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
          gridTemplateRows: `repeat(${totalSlots / 7}, minmax(0, 1fr))`,
          overflowY: 'hidden',
          overflowX: 'hidden',
        }}
      >
        {Array.from({ length: totalSlots }, (_, index) => {
          const dayNumber = index - mondayOffset + 1;
          const isCurrentMonth = dayNumber >= 1 && dayNumber <= daysInMonth;

          let cellDate: Date;
          if (isCurrentMonth) {
            cellDate = new Date(year, month, dayNumber);
          } else if (dayNumber < 1) {
            cellDate = new Date(year, month, dayNumber);
          } else {
            cellDate = new Date(year, month + 1, dayNumber - daysInMonth);
          }

          const cellDateStr = `${cellDate.getFullYear()}-${String(cellDate.getMonth() + 1).padStart(2, '0')}-${String(cellDate.getDate()).padStart(2, '0')}`;
          const isToday = cellDateStr === todayStr;

          // Find tasks on this date in O(1)
          const dayTasks = tasksByDate.get(cellDateStr) || [];

          return (
            <div
              key={index}
              className={`month-day-cell${isToday ? ' is-today' : ''}${!isCurrentMonth ? ' is-outside-month' : ''}`}
              style={{
                borderRight: (index % 7 === 6) ? 'none' : '1px solid var(--border-light)',
                borderBottom: '1px solid var(--border-light)',
                boxSizing: 'border-box',
                padding: '6px 8px',
                minWidth: 0,
                minHeight: 0,
                overflow: 'hidden',
                background: isToday
                  ? 'color-mix(in srgb, var(--primary) 15%, var(--surface))'
                  : isCurrentMonth
                  ? 'transparent'
                  : 'color-mix(in srgb, var(--surface) 42%, transparent)',
                opacity: isCurrentMonth ? 1 : 0.76,
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
                position: 'relative',
                transition: 'background 0.15s',
              }}
              onMouseEnter={(e) => {
                if (activeLockedTaskId !== null || duplicatePopoverTask !== null) return;
                if (dayTasks.length > 0) {
                  clearHoverClose();
                  clearActionCloseTimer();
                  setHoveredActionTask(null);
                  setIsPopoverClosing(false);
                  setIsMonthPopoverPinned(false);
                  clearDaySwitchTimer();
                  const anchorEl = e.currentTarget;
                  const estimatedH = Math.min(320, 48 + dayTasks.length * 44);
                  const immediatePos = computePopoverPos(anchorEl, estimatedH);
                  if (immediatePos) setPopoverPosition(immediatePos);
                  if (hoveredDay && hoveredDay.dateStr !== cellDateStr) {
                    setIsDaySwitching(true);
                    daySwitchTimer.current = window.setTimeout(() => {
                      setIsDaySwitching(false);
                      daySwitchTimer.current = null;
                    }, 120);
                  } else {
                    setIsDaySwitching(false);
                  }
                  setHoveredDay({ date: cellDate, dateStr: cellDateStr, anchor: anchorEl });
                } else if (hoveredDay && !isMonthPopoverPinned && hoveredActionTask === null) {
                  scheduleHoverClose();
                }
              }}
              onMouseLeave={() => {
                if (hoveredDay?.dateStr === cellDateStr && !isMonthPopoverPinned && activeLockedTaskId === null && duplicatePopoverTask === null) scheduleHoverClose();
              }}
            >
              {/* Day Header Row */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 2,
                }}
              >
                <span
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: '50%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '0.8rem',
                    fontWeight: isToday ? 700 : 600,
                    color: isToday ? 'var(--on-primary)' : 'var(--text)',
                    background: isToday ? 'var(--primary)' : 'transparent',
                  }}
                >
                  {cellDate.getDate()}
                </span>

                {isCurrentMonth && (
                  <button
                    type="button"
                    onClick={() => onAddAtDate(cellDateStr)}
                  title={tr(`Thêm công việc ngày ${formatDateDDMMYYYY(cellDate)}`, `Add a task on ${formatCalendarDate(cellDate)}`)}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'var(--text-muted)',
                      cursor: 'pointer',
                      padding: 2,
                      borderRadius: 4,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      opacity: 0.6,
                    }}
                  >
                    <Plus size={13} />
                  </button>
                )}
              </div>

              {/* Day Tasks Row: Chips on Left, +N Badge on Right */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'stretch',
                  gap: 4,
                  overflowY: 'hidden',
                  minWidth: 0,
                  width: '100%',
                  flex: 1,
                }}
              >
                {/* Left: Task chips stack (up to 3 items) */}
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 3,
                    overflowY: 'hidden',
                    minWidth: 0,
                    flex: 1,
                  }}
                >
                  {dayTasks.slice(0, 3).map((task) => {
                    const color = getCategoryColor(task);
                    const start = new Date(task.startTime);
                    const timeStr = `${start.getHours().toString().padStart(2, '0')}:${start.getMinutes().toString().padStart(2, '0')}`;
                    const isTaskLocked = Boolean(task.isLocked && !isPrivacyUnlocked && !(unlockedScheduleIds && unlockedScheduleIds.has(task.id)));
                    if (isTaskLocked) {
                      return (
                        <div
                          key={task.id}
                          className="month-task-chip locked-month-chip"
                          onClick={(e) => {
                            e.stopPropagation();
                            openLockedTaskUnlock(task.id, e.currentTarget);
                          }}
                          title={tr('Vui lòng nhập mật khẩu để mở khóa lịch trình này!', 'Enter your password to unlock this schedule.')}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 4,
                            padding: '2px 5px',
                            borderRadius: 4,
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            backgroundColor: 'rgba(148, 163, 184, 0.15)',
                            borderLeft: '2.5px solid #94A3B8',
                            color: 'var(--text-muted, #94A3B8)',
                            cursor: 'pointer',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            minWidth: 0,
                            maxWidth: '100%',
                          }}
                        >
                          <EyeLockIcon locked={true} size={12} color="#EF4444" />
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1, minWidth: 0 }}>
                            {tr('Đã khóa', 'Locked')}
                          </span>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={task.id}
                        className="month-task-chip"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectBlock(task);
                        }}
                        title={`${task.title} (${timeStr})`}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 5,
                          padding: '3px 6px',
                          borderRadius: 5,
                          fontSize: '0.78rem',
                          fontWeight: 650,
                          backgroundColor: `color-mix(in srgb, ${color} 18%, var(--surface))`,
                          border: `1px solid color-mix(in srgb, ${color} 42%, transparent)`,
                          borderLeft: `3.5px solid ${color}`,
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          minWidth: 0,
                          maxWidth: '100%',
                          transition: 'transform 0.1s',
                          textRendering: 'geometricPrecision',
                        }}
                      >
                        <span className="month-task-chip-time" style={{ fontSize: '0.72rem', fontWeight: 750, flexShrink: 0 }}>
                          {timeStr}
                        </span>
                        <span className="month-task-chip-title" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1, minWidth: 0, fontWeight: 650 }}>
                          {task.title}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* Right: +N Badge matching the user's design */}
                {dayTasks.length > 3 && (
                  <div
                    className="month-more-tasks-badge"
                    onClick={(e) => {
                      e.stopPropagation();
                      clearHoverClose();
                      const anchorEl = (e.currentTarget.closest('.month-day-cell') as HTMLDivElement) || e.currentTarget;
                      setHoveredDay({ date: cellDate, dateStr: cellDateStr, anchor: anchorEl });
                      setIsMonthPopoverPinned(true);
                    }}
                    title={tr(`Còn ${dayTasks.length - 3} công việc nữa trong ngày ${formatDateDDMMYYYY(cellDate)} (Bấm để xem tất cả)`, `${dayTasks.length - 3} more ${dayTasks.length === 4 ? "task" : "tasks"} on ${formatCalendarDate(cellDate)} (click to view all)`)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      minWidth: 26,
                      padding: '0 6px',
                      borderRadius: 8,
                      background: 'color-mix(in srgb, var(--primary) 22%, var(--surface))',
                      color: 'var(--primary)',
                      fontWeight: 800,
                      fontSize: '0.8rem',
                      letterSpacing: '-0.02em',
                      flexShrink: 0,
                      cursor: 'pointer',
                      userSelect: 'none',
                      transition: 'background 0.15s ease, border-color 0.15s ease',
                      transform: 'none',
                      border: '1px solid color-mix(in srgb, var(--primary) 32%, transparent)',
                    }}
                  >
                    +{dayTasks.length - 3}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {hoveredDay && typeof document !== 'undefined' && createPortal(
        <div
          ref={popoverRef}
          className={`month-day-popover${isPopoverClosing ? ' is-closing' : ''}${isDaySwitching ? ' is-day-switching' : ''}`}
          style={popoverPosition || {
            position: 'fixed',
            top: 0,
            left: 0,
            width: 250,
            maxHeight: 320,
            visibility: 'hidden',
            pointerEvents: 'none',
          }}
          onMouseEnter={() => {
            clearActionCloseTimer();
            clearHoverClose();
            setIsPopoverClosing(false);
            setIsMonthPopoverPinned(hoveredActionTask !== null);
          }}
          onMouseLeave={() => {
            if (!isMonthPopoverPinned && activeLockedTaskId === null) scheduleHoverClose();
          }}
          role="dialog"
          aria-label={tr(`Công việc ngày ${formatDateDDMMYYYY(hoveredDay.date)}`, `Tasks on ${formatCalendarDate(hoveredDay.date)}`)}
        >
          <div key={hoveredDay.dateStr} className="month-day-popover-content">
            <div className="month-day-popover-header">
              <div>
                <strong>{new Intl.DateTimeFormat(isEnglish ? 'en-GB' : 'vi-VN', { weekday: 'long' }).format(hoveredDay.date)}</strong>
                <span>{formatCalendarDate(hoveredDay.date)}</span>
              </div>
              <span className="month-day-popover-count">{tr(`${hoveredDayTasks.length} việc`, `${hoveredDayTasks.length} ${hoveredDayTasks.length === 1 ? 'task' : 'tasks'}`)}</span>
            </div>
            <div className="month-day-popover-list">
              {hoveredDayTasks.map((task) => {
              const color = getCategoryColor(task);
              const start = new Date(task.startTime);
              const end = new Date(task.endTime);
              const time = `${start.getHours().toString().padStart(2, '0')}:${start.getMinutes().toString().padStart(2, '0')} – ${end.getHours().toString().padStart(2, '0')}:${end.getMinutes().toString().padStart(2, '0')}`;
              const isTaskLocked = Boolean(task.isLocked && !isPrivacyUnlocked && !(unlockedScheduleIds && unlockedScheduleIds.has(task.id)));
              return (
                <div key={task.id} className="month-popover-task-wrap" onMouseEnter={() => clearActionCloseTimer()} onMouseLeave={() => {
                  actionCloseTimer.current = window.setTimeout(() => {
                    if (activeLockedTaskId !== null || duplicatePopoverTask !== null) return;
                    setHoveredActionTask(null);
                    setIsMonthPopoverPinned(false);
                  }, 260);
                }}>
                <button
                  type="button"
                  className="month-day-popover-task"
                  onMouseMove={(event) => {
                    clearActionCloseTimer();
                    clearHoverClose();
                    setIsPopoverClosing(false);
                    setIsMonthPopoverPinned(true);
                    const rect = event.currentTarget.getBoundingClientRect();
                    setHoveredActionTask((current) => current?.id === task.id ? current : { id: task.id, rect });
                  }}
                  title={isTaskLocked ? tr('Nhấn để nhập mật khẩu và xem lịch trình', 'Click to enter your password and view the schedule') : task.title}
                  onClick={(event) => {
                    if (isTaskLocked) {
                      openLockedTaskUnlock(task.id, event.currentTarget);
                    } else {
                      clearHoverClose();
                      setIsPopoverClosing(true);
                      hoverCloseTimer.current = window.setTimeout(() => {
                        setHoveredDay(null);
                        setPopoverPosition(null);
                        setIsPopoverClosing(false);
                        hoverCloseTimer.current = null;
                      }, 180);
                      onSelectBlock(task);
                    }
                  }}
                >
                  <span className="month-day-popover-color" style={{ background: isTaskLocked ? 'var(--text-muted)' : color }} />
                  <span className="month-day-popover-task-copy">
                    <span className="month-day-popover-time">{time}</span>
                    <span className="month-day-popover-title">
                      {isTaskLocked ? tr('Nhập mật khẩu', 'Enter password') : task.title}
                    </span>
                  </span>
                  {isTaskLocked && <EyeLockIcon locked size={14} color="var(--text-muted)" />}
                </button>
                </div>
              );
              })}
            </div>
          </div>
        </div>,
        document.body,
      )}
      {hoveredActionTask && hoveredDay && createPortal((() => {
        const task = hoveredDayTasks.find((item) => item.id === hoveredActionTask.id);
        if (!task) return null;
        const isTaskLocked = Boolean(task.isLocked && !isPrivacyUnlocked && !unlockedScheduleIds?.has(task.id));
        const width = 272;
        const height = 116;
        const rect = hoveredActionTask.rect;
        const popRect = popoverRef.current?.getBoundingClientRect();
        const anchorRight = popRect ? popRect.right : rect.right;
        const anchorLeft = popRect ? popRect.left : rect.left;
        const pointsLeft = anchorRight + width + 14 <= window.innerWidth;
        const left = pointsLeft ? anchorRight + 8 : Math.max(8, anchorLeft - width - 8);
        const top = Math.max(8, Math.min(rect.top - 8, window.innerHeight - height - 8));
        const arrowY = Math.max(16, Math.min(height - 16, rect.top + rect.height / 2 - top));
        const start = new Date(task.startTime);
        const end = new Date(task.endTime);
        const categoryColor = getCategoryColor(task);
        const timeRange = `${start.getHours().toString().padStart(2, '0')}:${start.getMinutes().toString().padStart(2, '0')} – ${end.getHours().toString().padStart(2, '0')}:${end.getMinutes().toString().padStart(2, '0')}`;
        const subtext = task.status === 'COMPLETED' ? tr('Đã hoàn thành', 'Completed') : task.status === 'IN_PROGRESS' ? tr('Đang làm', 'In progress') : tr('Cần làm', 'To do');
        const accentColor = isTaskLocked ? '#64748B' : categoryColor;
        return <div ref={taskHoverCardRef} data-custom-color="true" className={`event-block is-hovered month-task-hover-card ${pointsLeft ? 'points-left' : 'points-right'}`} style={{ position: 'fixed', top, left, right: 'auto', width, minWidth: 236, maxWidth: width, height: 'auto', zIndex: 100001, backgroundColor: `color-mix(in srgb, ${accentColor} 20%, var(--surface))`, border: `1px solid color-mix(in srgb, ${accentColor} 54%, var(--border))`, borderLeft: `4px solid ${accentColor}`, boxSizing: 'border-box', '--month-arrow-y': `${arrowY}px`, '--card-accent': accentColor } as CSSProperties} onMouseEnter={() => {
          clearActionCloseTimer();
          clearHoverClose();
          setIsPopoverClosing(false);
          setIsMonthPopoverPinned(true);
        }} onMouseLeave={() => {
          actionCloseTimer.current = window.setTimeout(() => {
            if (activeLockedTaskId !== null || duplicatePopoverTask !== null) return;
            setHoveredActionTask(null);
            setIsMonthPopoverPinned(false);
            scheduleHoverClose();
          }, 260);
        }} onClick={(event) => event.stopPropagation()}>
          {/* Invisible hover bridge spanning the gap between the day popover and this action card */}
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              top: -16,
              bottom: -16,
              width: 24,
              [pointsLeft ? 'left' : 'right']: -22,
              background: 'transparent',
            }}
          />
          <div className="event-title" style={{ fontWeight: 700 }}>{isTaskLocked ? tr('Lịch trình đã khóa', 'Locked schedule') : task.title}</div>
          <div className="event-time">{timeRange}</div>
          {!isTaskLocked && task.note?.trim() && <div className="event-note">💬 {task.note.trim()}</div>}
          {!isTaskLocked && <div className={`event-status ${task.status === 'COMPLETED' ? 'status-completed' : task.status === 'IN_PROGRESS' ? 'status-in_progress' : 'status-todo'}`}>{subtext}</div>}
          <div className="event-hover-bottom-bar" onClick={(event) => event.stopPropagation()}>
          {isTaskLocked ? (
            <button type="button" className="event-btn-action event-btn-unlock" title={tr('Nhập mật khẩu để mở khóa lịch trình', 'Enter your password to unlock this schedule')} onClick={(event) => openLockedTaskUnlock(task.id, event.currentTarget)}>
              <EyeLockIcon locked size={12} /><span>{tr('Mở khóa', 'Unlock')}</span>
            </button>
          ) : <>
            {!task.isShared && <button type="button" className="event-btn-action event-btn-delete" title={tr('Xóa công việc khỏi lịch', 'Remove task from calendar')} onClick={() => onDeleteTask?.(task.id)}><Trash2 size={11} /></button>}
            {!task.isShared && <button type="button" className="event-btn-action event-btn-duplicate" title={tr('Nhân bản lịch trình', 'Duplicate schedule')} onClick={(event) => {
              event.stopPropagation();
              const cardRect = taskHoverCardRef.current?.getBoundingClientRect() || event.currentTarget.getBoundingClientRect();
              setIsClosingDuplicatePopover(false);
              setIsMonthPopoverPinned(true);
              setDuplicatePopoverTask({ task, rect: cardRect });
            }}><Copy size={11} /></button>}
            {(!task.isShared || task.sharePermission === 'EDITOR') && <button type="button" className={`event-btn-action event-btn-complete ${task.status === 'COMPLETED' ? 'is-done' : ''}`} title={tr('Đánh dấu hoàn tất công việc', 'Mark task as complete')} onClick={() => onToggleTaskStatus?.(task.id, task.status === 'COMPLETED' ? 'TODO' : 'COMPLETED')}><Check size={11} /><span>{task.status === 'COMPLETED' ? tr('Đã xong', 'Done') : tr('Hoàn tất', 'Complete')}</span></button>}
            {!task.isShared && task.isLocked && <button type="button" className="event-btn-action event-btn-unlock" title={tr('Khóa lại để ẩn lịch trình này', 'Relock to hide this schedule')} onClick={() => { if (onLockSingle) onLockSingle(task.id); else onToggleTaskLock?.(task.id, false); }}><EyeLockIcon locked={false} size={11} /><span>{tr('Khóa lại', 'Relock')}</span></button>}
          </>}
          </div>
        </div>;
      })(), document.body)}
      {duplicatePopoverTask && createPortal(
        <DuplicateSchedulePopover
          task={duplicatePopoverTask.task}
          timeBlocks={timeBlocks}
          categories={categories}
          activeWorkspaceId={activeWorkspaceId}
          anchorRect={duplicatePopoverTask.rect}
          isClosing={isClosingDuplicatePopover}
          onClose={() => {
            closeDuplicatePopover();
            setIsMonthPopoverPinned(false);
          }}
          onReload={onReload}
          onShowToast={onShowToast}
          onJumpToDate={onJumpToDate}
        />,
        document.body
      )}
      <PrivacyCalloutPopover
        isOpen={activeLockedTaskId !== null}
        title={tr('Vui lòng nhập mật khẩu để mở khóa lịch trình này!', 'Enter your password to unlock this schedule.')}
        targetRect={activeLockedTaskRect}
        onClose={() => {
          setActiveLockedTaskId(null);
          setActiveLockedTaskRect(null);
        }}
        onSuccess={() => {
          const taskId = activeLockedTaskId;
          setActiveLockedTaskId(null);
          setActiveLockedTaskRect(null);
          if (taskId !== null && onUnlockSingle) {
            onUnlockSingle(taskId);
          }
        }}
      />
    </div>
  );
}
