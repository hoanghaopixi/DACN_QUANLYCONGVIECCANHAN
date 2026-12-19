import { useState, useRef, useEffect, useMemo } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { isEnglishActive } from '../i18n/locale';
import { RotateCw, MoreVertical, GripVertical, Trash2, Copy, Check, X, MapPin, Flame, Share2, Users } from 'lucide-react';
import { TimeBlock, Category, TaskStatus, NearbyPlaceItem } from '../types';
import { checkWorkHoursConstraint } from '../utils/workHoursConstraint';
import { buildCategoryLookupMaps, resolveCategoryFromMaps } from '../utils/lookupMaps';
import { taskService } from '../services/taskService';
import PrivacyCalloutTooltip from './PrivacyCalloutTooltip';
import PrivacyCalloutPopover from './PrivacyCalloutPopover';
import EyeLockIcon from './EyeLockIcon';
import NearbyPlacesPopover from './NearbyPlacesPopover';
import { evaluateLocationEligibility } from '../utils/locationEligibility';
import { locationService } from '../services/locationService';
import { formatApiErrorMessage } from '../utils/apiErrorHandler';
import { authService } from '../services/authService';
import GoogleAccountLinkModal from './GoogleAccountLinkModal';
import ConfirmModal from './ConfirmModal';

const translateToast = (vi: string, en: string) => isEnglishActive() ? en : vi;

interface WeeklyCalendarProps {
  timeBlocks: (TimeBlock & { isRecurring?: boolean; subtext?: string; colorOverride?: string })[];
  categories: Category[];
  selectedCategory: string | null;
  statusFilter: string;
  onSelectBlock: (block: TimeBlock) => void;
  onAddAtSlot: (dayIndex: number, hour: number) => void;
  onRescheduleTask?: (blockId: number, newStartTime: string, newEndTime: string) => void;
  days?: { name: string; dateNum: number; dateStr: string; isToday: boolean }[];
  onReload?: () => Promise<void> | void;
  onShowToast?: (msg: string) => void;
  onJumpToDate?: (date: Date) => void;
  onDeleteTask?: (taskId: number) => Promise<void> | void;
  onToggleTaskStatus?: (taskId: number, newStatus: TaskStatus) => Promise<boolean | void> | void;
  isPrivacyUnlocked?: boolean;
  unlockedScheduleIds?: Set<number>;
  onUnlockSingle?: (id: number) => void;
  onLockSingle?: (id: number) => void;
  onUnlockPrivacy?: () => void;
  onUnlockSuccess?: () => void;
  onTogglePrivacyLock?: () => void;
  onShareBlock?: (block: TimeBlock) => void;
  focusedTaskId?: number | null;
}

// Full 24 hours: 0:00 to 23:59
const HOURS = Array.from({ length: 24 }, (_, i) => i);
// 60px per hour = exact 1px per minute
const HOUR_HEIGHT = 60;
// Localize the validator's presentation text without changing its scheduling rules.
function localizeOffHoursReason(reason: string): string {
  const times = reason.match(/\b\d{2}:\d{2}\b/g) ?? [];
  if (reason.startsWith('Lịch trình diễn ra vào sáng rất sớm') && times[0]) {
    return `The schedule starts very early (before ${times[0]}).`;
  }
  if (reason.startsWith('Lịch trình diễn ra khá muộn') && times[0]) {
    return `The schedule ends late (after ${times[0]}). Make sure to leave enough time to sleep.`;
  }
  if (reason.startsWith('Công việc kết thúc lúc') && times.length === 2) {
    return `The task ends at ${times[0]}, after your usual working hours (${times[1]}).`;
  }
  if (reason.startsWith('Công việc bắt đầu lúc') && times.length === 2) {
    return `The task starts at ${times[0]}, before your usual working hours (${times[1]}).`;
  }
  if (reason.includes('giờ nghỉ trưa') && times.length === 2) {
    return `The schedule overlaps your lunch break (${times[0]} – ${times[1]}).`;
  }
  if (reason.startsWith('Hôm nay là ngày nghỉ cuối tuần')) {
    return 'You do not usually work on this weekend day.';
  }
  return 'The selected time is outside your usual working hours.';
}

const TOTAL_GRID_HEIGHT = 24 * HOUR_HEIGHT + 24; // 1464px (24 hours * 60px + 24px end label spacer)

const getBaseWeekDays = () => {
  const now = new Date();
  const day = now.getDay();
  const diff = now.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(now.getFullYear(), now.getMonth(), diff);
  const names = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ Nhật'];
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return {
      name: names[i],
      dateNum: d.getDate(),
      dateStr: ymd,
    };
  });
};
const DAYS_BASE = getBaseWeekDays();
const WEEKDAY_SHORT_VI = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const WEEKDAY_SHORT_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAY_LONG_EN = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'Asia/Ho_Chi_Minh' });

const SUBTEXT_EN: Record<string, string> = {
  '✓ Đã hoàn thành': '✓ Completed',
  'Đã đánh dấu hoàn thành': 'Marked complete',
  'Đã qua': 'Overdue',
  '• Đang làm': '• In progress',
  'Đang làm': 'In progress',
  'Cần làm': 'To do',
};

interface PositionedBlock {
  block: any;
  startHour: number;
  endHour: number;
  durationMs: number;
  top: number;
  height: number;
  colIndex: number;
  totalCols: number;
}

function computeLayoutBlocks(blocks: any[]): PositionedBlock[] {
  if (!blocks || blocks.length === 0) return [];

  const parsed = blocks.map((b) => {
    const s = new Date(b.startTime);
    const e = new Date(b.endTime);
    const startH = s.getHours() + s.getMinutes() / 60;
    const spansNextDay =
      e.getFullYear() !== s.getFullYear() ||
      e.getMonth() !== s.getMonth() ||
      e.getDate() !== s.getDate();
    let endH = spansNextDay ? 24 : e.getHours() + e.getMinutes() / 60;
    if (endH <= startH) endH = Math.min(24, startH + 1);
    const topPx = Math.min(24 * HOUR_HEIGHT - 36, Math.round(startH * HOUR_HEIGHT));
    const maxHeight = Math.max(36, 24 * HOUR_HEIGHT - topPx - 2);
    const durMs = Math.max(1800000, e.getTime() - s.getTime());
    return {
      block: b,
      startHour: startH,
      endHour: endH,
      durationMs: durMs,
      top: topPx,
      height: Math.min(maxHeight, Math.max(36, Math.round((endH - startH) * HOUR_HEIGHT) - 2)),
    };
  });

  parsed.sort((a, b) => {
    if (Math.abs(a.startHour - b.startHour) > 0.001) return a.startHour - b.startHour;
    return (b.endHour - b.startHour) - (a.endHour - a.startHour);
  });

  const clusters: (typeof parsed)[] = [];
  let currentCluster: typeof parsed = [];
  let clusterEnd = -1;

  for (const item of parsed) {
    if (currentCluster.length === 0) {
      currentCluster.push(item);
      clusterEnd = item.endHour;
    } else {
      if (item.startHour < clusterEnd - 0.001) {
        currentCluster.push(item);
        clusterEnd = Math.max(clusterEnd, item.endHour);
      } else {
        clusters.push(currentCluster);
        currentCluster = [item];
        clusterEnd = item.endHour;
      }
    }
  }
  if (currentCluster.length > 0) {
    clusters.push(currentCluster);
  }

  const result: PositionedBlock[] = [];

  for (const cluster of clusters) {
    const colEnds: number[] = [];
    const assigned: { item: typeof parsed[0]; colIndex: number }[] = [];

    for (const item of cluster) {
      let placedCol = -1;
      for (let c = 0; c < colEnds.length; c++) {
        if (item.startHour >= colEnds[c] - 0.001) {
          placedCol = c;
          colEnds[c] = item.endHour;
          break;
        }
      }
      if (placedCol === -1) {
        placedCol = colEnds.length;
        colEnds.push(item.endHour);
      }
      assigned.push({ item, colIndex: placedCol });
    }

    const totalCols = Math.max(1, colEnds.length);
    for (const a of assigned) {
      result.push({
        block: a.item.block,
        startHour: a.item.startHour,
        endHour: a.item.endHour,
        durationMs: a.item.durationMs,
        top: a.item.top,
        height: a.item.height,
        colIndex: a.colIndex,
        totalCols,
      });
    }
  }

  return result;
}

export default function WeeklyCalendar({
  timeBlocks,
  categories,
  selectedCategory,
  statusFilter,
  onSelectBlock,
  onAddAtSlot,
  onRescheduleTask,
  days,
  onReload,
  onShowToast,
  onJumpToDate,
  onDeleteTask,
  onToggleTaskStatus,
  isPrivacyUnlocked = false,
  unlockedScheduleIds,
  onUnlockSingle,
  onLockSingle,
  onTogglePrivacyLock,
  onShareBlock,
  focusedTaskId,
}: WeeklyCalendarProps) {
  const { isEnglish } = useLanguage();
  const tr = (vi: string, en: string) => isEnglish ? en : vi;
  const [hoveredBlockId, setHoveredBlockId] = useState<number | null>(null);
  const [hoveredBlockRect, setHoveredBlockRect] = useState<DOMRect | null>(null);
  const [draggingBlockId, setDraggingBlockId] = useState<number | null>(null);
  const [dragPreview, setDragPreview] = useState<{ dateStr: string; startMinutes: number; durationMs: number } | null>(null);
  const draggingMetaRef = useRef<{ id: number; durationMs: number } | null>(null);
  const autoScrollRafRef = useRef<number | null>(null);
  const autoScrollVelRef = useRef<number>(0);
  const dragHoverPointRef = useRef<{ clientY: number; dateStr: string; colEl: HTMLElement } | null>(null);
  const [activeLockedBlockId, setActiveLockedBlockId] = useState<number | null>(null);
  const [activeLockedBlockRect, setActiveLockedBlockRect] = useState<DOMRect | null>(null);
  const [pendingLockBlockForGoogleLink, setPendingLockBlockForGoogleLink] = useState<any | null>(null);
  const [pendingOffHoursDrop, setPendingOffHoursDrop] = useState<{
    id: number;
    newStartIso: string;
    newEndIso: string;
    reason: string;
    promptMessage: string;
  } | null>(null);
  const [cachedOffHoursDrop, setCachedOffHoursDrop] = useState<{
    id: number;
    newStartIso: string;
    newEndIso: string;
    reason: string;
    promptMessage: string;
  } | null>(null);
  useEffect(() => {
    if (pendingOffHoursDrop) {
      setCachedOffHoursDrop(pendingOffHoursDrop);
    }
  }, [pendingOffHoursDrop]);
  const offHoursDrop = pendingOffHoursDrop ?? cachedOffHoursDrop;
  const hoverLeaveTimerRef = useRef<number | null>(null);

  const clearHoverLeaveTimer = () => {
    if (hoverLeaveTimerRef.current !== null) {
      window.clearTimeout(hoverLeaveTimerRef.current);
      hoverLeaveTimerRef.current = null;
    }
  };

  const handleBlockMouseEnter = (blockId: number, rect?: DOMRect) => {
    if (draggingBlockId !== null) return;
    clearHoverLeaveTimer();
    setHoveredBlockId(blockId);
    if (rect) setHoveredBlockRect(rect);
  };

  const handleBlockMouseLeave = (blockId: number) => {
    clearHoverLeaveTimer();
    hoverLeaveTimerRef.current = window.setTimeout(() => {
      setHoveredBlockId((curr) => (curr === blockId ? null : curr));
      setHoveredBlockRect(null);
      hoverLeaveTimerRef.current = null;
    }, 180);
  };

  useEffect(() => {
    return () => {
      clearHoverLeaveTimer();
    };
  }, []);

  useEffect(() => {
    const scrollEl = scrollRef.current;
    if (!scrollEl) return;
    const handleScroll = () => {
      clearHoverLeaveTimer();
      if (hoveredBlockId !== null) {
        setHoveredBlockId(null);
        setHoveredBlockRect(null);
      }
    };
    scrollEl.addEventListener('scroll', handleScroll, { passive: true });
    return () => scrollEl.removeEventListener('scroll', handleScroll);
  }, [hoveredBlockId]);

  const handleLockTaskImmediately = (e: React.MouseEvent, block: any) => {
    e.stopPropagation();
    // Đóng hover popover ngay lập tức để thẻ co lại về trạng thái tĩnh và chuyển thành card xám
    setHoveredBlockId(null);
    setHoveredBlockRect(null);
    clearHoverLeaveTimer();

    // Khóa lại lịch trình này để ẩn về card xám ngay lập tức
    if (onLockSingle) {
      onLockSingle(block.id);
    } else {
      onTogglePrivacyLock?.();
    }
  };

  const performLockTask = async (block: any, customSuccessMsg?: readonly [string, string]) => {
    try {
      await taskService.updateTask(block.id, { isLocked: true });
      if (onLockSingle) {
        onLockSingle(block.id);
      } else {
        onTogglePrivacyLock?.();
      }
      if (onReload) {
        await onReload();
      }
      if (onShowToast) {
        onShowToast(customSuccessMsg ? translateToast(...customSuccessMsg) : translateToast('Đã khóa lịch trình này vào chế độ riêng tư!', 'This schedule is now private.'));
      }
    } catch (err: any) {
      if (onShowToast) {
        onShowToast(formatApiErrorMessage(err, translateToast('Lỗi khi khóa lịch trình!', 'Could not lock this schedule.')));
      }
    }
  };

  const handleLockNewTaskImmediately = async (e: React.MouseEvent, block: any) => {
    e.stopPropagation();
    // Đóng hover popover ngay lập tức
    setHoveredBlockId(null);
    setHoveredBlockRect(null);
    clearHoverLeaveTimer();

    if (authService.needsPasswordSetupForPrivacyLock()) {
      setPendingLockBlockForGoogleLink(block);
      return;
    }

    await performLockTask(block);
  };



  const computeSnappedStartMinutesForCol = (clientY: number, colEl: HTMLElement) => {
    const rect = colEl.getBoundingClientRect();
    const offsetY = Math.max(0, Math.min(1425, clientY - rect.top));
    return Math.floor(offsetY / 15) * 15;
  };

  const stopDragAutoScroll = () => {
    autoScrollVelRef.current = 0;
    if (autoScrollRafRef.current !== null) {
      window.cancelAnimationFrame(autoScrollRafRef.current);
      autoScrollRafRef.current = null;
    }
  };

  const stepDragAutoScroll = () => {
    const scrollEl = scrollRef.current;
    const vel = autoScrollVelRef.current;
    if (!scrollEl || vel === 0 || !draggingMetaRef.current) {
      autoScrollRafRef.current = null;
      return;
    }
    const maxScrollTop = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
    const prevTop = scrollEl.scrollTop;
    const nextTop = Math.max(0, Math.min(maxScrollTop, prevTop + vel));
    if (nextTop === prevTop) {
      autoScrollRafRef.current = null;
      return;
    }
    scrollEl.scrollTop = nextTop;
    if (dragHoverPointRef.current && dragHoverPointRef.current.colEl.isConnected) {
      const { clientY, dateStr, colEl } = dragHoverPointRef.current;
      const startMinutes = computeSnappedStartMinutesForCol(clientY, colEl);
      const durationMs = draggingMetaRef.current?.durationMs || 3600000;
      setDragPreview((prev) =>
        prev && prev.dateStr === dateStr && prev.startMinutes === startMinutes
          ? prev
          : { dateStr, startMinutes, durationMs }
      );
    }
    autoScrollRafRef.current = window.requestAnimationFrame(stepDragAutoScroll);
  };

  const updateDragAutoScroll = (clientY: number) => {
    const scrollEl = scrollRef.current;
    if (!scrollEl || !draggingMetaRef.current) {
      stopDragAutoScroll();
      return;
    }
    const maxScrollTop = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
    if (maxScrollTop <= 0) {
      stopDragAutoScroll();
      return;
    }
    const rect = scrollEl.getBoundingClientRect();
    const hotZone = Math.min(72, Math.max(36, rect.height * 0.16));
    let vel = 0;
    if (clientY < rect.top + hotZone && scrollEl.scrollTop > 0) {
      const ratio = Math.min(1, Math.max(0.18, (rect.top + hotZone - clientY) / hotZone));
      vel = -Math.round(5 + 14 * ratio);
    } else if (clientY > rect.bottom - hotZone && scrollEl.scrollTop < maxScrollTop) {
      const ratio = Math.min(1, Math.max(0.18, (clientY - (rect.bottom - hotZone)) / hotZone));
      vel = Math.round(5 + 14 * ratio);
    }
    autoScrollVelRef.current = vel;
    if (vel !== 0 && autoScrollRafRef.current === null) {
      autoScrollRafRef.current = window.requestAnimationFrame(stepDragAutoScroll);
    } else if (vel === 0 && autoScrollRafRef.current !== null) {
      window.cancelAnimationFrame(autoScrollRafRef.current);
      autoScrollRafRef.current = null;
    }
  };

  // Global drag-end cleanup to ensure dragged card never stays faded
  useEffect(() => {
    const handleClearDrag = () => {
      stopDragAutoScroll();
      dragHoverPointRef.current = null;
      setDraggingBlockId(null);
      setDragPreview(null);
      draggingMetaRef.current = null;
    };
    window.addEventListener('dragend', handleClearDrag);
    window.addEventListener('drop', handleClearDrag);
    window.addEventListener('mouseup', handleClearDrag);
    return () => {
      stopDragAutoScroll();
      window.removeEventListener('dragend', handleClearDrag);
      window.removeEventListener('drop', handleClearDrag);
      window.removeEventListener('mouseup', handleClearDrag);
    };
  }, []);

  // ── Quick Duplicate Popover (Bấm vào nút Nhân bản -> Hiện ngay bên cạnh thẻ lịch trình) ──
  const [duplicateBlockId, setDuplicateBlockId] = useState<number | null>(null);
  const [isClosingDuplicate, setIsClosingDuplicate] = useState(false);
  const duplicateClosingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Nearby Places Floating Popover (Gợi ý 10 địa điểm gần nhất ngay bên cạnh thẻ lịch trình) ──
  const [nearbyState, setNearbyState] = useState<{
    block: any;
    rect: DOMRect;
    activityLabel?: string;
    activityIcon?: string;
  } | null>(null);

  const handleOpenNearbyPlaces = (
    e: React.MouseEvent,
    block: any,
    activityLabel?: string,
    activityIcon?: string
  ) => {
    e.stopPropagation();
    e.preventDefault();
    closeDuplicatePopover();
    if (nearbyState?.block?.id === block.id) {
      setNearbyState(null);
      return;
    }
    const cardEl = (e.currentTarget as HTMLElement).closest('.event-block') as HTMLElement | null;
    const rect = cardEl ? cardEl.getBoundingClientRect() : e.currentTarget.getBoundingClientRect();
    setNearbyState({ block, rect, activityLabel, activityIcon });
  };

  const handleAddNearbyPlaceToNote = async (block: any, place: NearbyPlaceItem, activityKey?: string) => {
    const targetId = Number(block.taskId || block.id);
    if (!targetId) return;
    try {
      const placeEntry = `📍 ${place.name}${place.address ? ` (${place.address})` : ''}`;
      const existingNote = (block.note || block.description || '').trim();
      const updatedNote = existingNote
        ? (existingNote.includes(place.name) ? existingNote : `${existingNote}\n${placeEntry}`)
        : placeEntry;

      await taskService.updateTask(targetId, {
        note: updatedNote,
        description: updatedNote,
        locationName: place.address ? `${place.name} - ${place.address}` : place.name,
        latitude: place.latitude,
        longitude: place.longitude,
        mapUrl: place.googleMapsUrl,
        enableNearbySuggestion: false,
      });

      // Ghi nhận tần suất ghé thăm vào bảng lichsudiadiem để gợi ý ưu tiên cho các lịch trình tương tự sau này
      try {
        await locationService.recordPlaceVisit({
          taskTitle: block.title,
          taskNote: updatedNote,
          activityKey,
          placeName: place.name,
          address: place.address,
          placeId: place.placeId,
          cid: place.cid,
          latitude: place.latitude,
          longitude: place.longitude,
          rating: place.rating,
          ratingCount: place.ratingCount,
          mapUrl: place.googleMapsUrl,
        });
      } catch {
        // Không làm gián đoạn luồng lưu ghi chú nếu ghi nhận tần suất tạm lỗi
      }

      onShowToast?.(translateToast(`📝 Đã thêm "${place.name}" vào ghi chú lịch trình!`, `📝 Added "${place.name}" to the schedule note!`));
      await onReload?.();
    } catch (err) {
      console.error('Lỗi khi thêm địa điểm vào ghi chú:', err);
      onShowToast?.(formatApiErrorMessage(err, translateToast('Không thể thêm địa điểm vào ghi chú', 'Could not add the place to the note.')));
    }
  };

  const openDuplicatePopover = (id: number) => {
    if (duplicateClosingTimer.current) {
      clearTimeout(duplicateClosingTimer.current);
      duplicateClosingTimer.current = null;
    }
    setIsClosingDuplicate(false);
    setDuplicateBlockId(id);
  };

  const closeDuplicatePopover = () => {
    if (!duplicateBlockId || isClosingDuplicate) return;
    setIsClosingDuplicate(true);
    duplicateClosingTimer.current = setTimeout(() => {
      setDuplicateBlockId(null);
      setIsClosingDuplicate(false);
    }, 160);
  };

  const [duplicateMode, setDuplicateMode] = useState<'days' | 'week' | 'day'>('days');
  const [customUnitsCount, setCustomUnitsCount] = useState<number>(1);
  const [selectedDaysOfWeek, setSelectedDaysOfWeek] = useState<number[]>([1, 3, 5]); // 1: T2, 3: T4, 5: T6
  const [duplicateTargetScope, setDuplicateTargetScope] = useState<'this_week' | 'next_week' | 'multi_week'>('next_week');
  const [duplicateCategoryType, setDuplicateCategoryType] = useState<string>('WORK');
  const [isDuplicating, setIsDuplicating] = useState<boolean>(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollbarWidth, setScrollbarWidth] = useState<number>(0);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const updateScrollbar = () => {
      const sw = el.offsetWidth - el.clientWidth;
      setScrollbarWidth(Math.max(0, sw));
    };
    updateScrollbar();
    const ro = new ResizeObserver(updateScrollbar);
    ro.observe(el);
    window.addEventListener('resize', updateScrollbar);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateScrollbar);
    };
  }, []);

  // Close duplicate popover on outside click
  useEffect(() => {
    if (!duplicateBlockId || isClosingDuplicate) return;
    const handleDismiss = () => closeDuplicatePopover();
    window.addEventListener('click', handleDismiss);
    return () => window.removeEventListener('click', handleDismiss);
  }, [duplicateBlockId, isClosingDuplicate]);

  // ── Action Handlers: Delete, Complete, Duplicate ──
  const handleDeleteBlock = async (e: React.MouseEvent, block: any) => {
    e.stopPropagation();
    e.preventDefault();
    const targetId = Number(block.taskId || block.id);
    if (!targetId) return;

    // Reset local hover & duplicate states immediately
    setHoveredBlockId(null);
    setDuplicateBlockId(null);

    try {
      if (onDeleteTask) {
        await onDeleteTask(targetId);
      } else {
        await taskService.deleteTask(targetId);
        onShowToast?.(translateToast(`✓ Đã xóa công việc "${block.title}" khỏi lịch!`, `✓ Removed "${block.title}" from the calendar!`));
        await onReload?.();
      }
    } catch (err) {
      console.error('Lỗi khi xóa lịch trình:', err);
      onShowToast?.(translateToast('Không thể xóa công việc lúc này. Vui lòng thử lại.', 'Could not remove the task. Please try again.'));
    }
  };

  const handleToggleComplete = async (e: React.MouseEvent, block: any) => {
    e.stopPropagation();
    const targetId = Number(block.taskId || block.id);
    const isCompleted = block.status === 'COMPLETED';
    const newStatus = isCompleted ? 'TODO' : 'COMPLETED';
    try {
      if (onToggleTaskStatus) {
        if ((await onToggleTaskStatus(targetId, newStatus)) === false) return;
      } else {
        await taskService.updateTask(targetId, { status: newStatus });
        await onReload?.();
      }
      if (newStatus === 'COMPLETED') {
        onShowToast?.(translateToast(`🎉 Đã hoàn tất công việc "${block.title}"!`, `🎉 Completed "${block.title}"!`));
      } else {
        onShowToast?.(translateToast(`Đã chuyển công việc "${block.title}" về Cần làm`, `Moved "${block.title}" back to To do.`));
      }
    } catch (err) {
      console.error('Lỗi cập nhật trạng thái:', err);
      onShowToast?.(translateToast('Lỗi khi cập nhật trạng thái công việc', 'Could not update the task status.'));
    }
  };

  const handleOpenDuplicate = (e: React.MouseEvent, block: any) => {
    e.stopPropagation();
    e.preventDefault();
    if (duplicateBlockId === block.id) {
      closeDuplicatePopover();
      return;
    }
    openDuplicatePopover(block.id);
    setDuplicateMode('days'); // Mặc định mở tab "Theo Thứ" (cấu hình Thứ riêng biệt theo yêu cầu)
    setCustomUnitsCount(1);
    setDuplicateTargetScope('next_week');
    setDuplicateCategoryType(block.categoryType || 'WORK');

    const startD = new Date(block.startTime);
    const dayOfWeek = startD.getDay(); // 0 = CN, 1 = T2, ..., 6 = T7
    if (dayOfWeek === 1 || dayOfWeek === 3 || dayOfWeek === 5) {
      setSelectedDaysOfWeek([1, 3, 5]);
    } else if (dayOfWeek === 2 || dayOfWeek === 4 || dayOfWeek === 6) {
      setSelectedDaysOfWeek([2, 4, 6]);
    } else {
      setSelectedDaysOfWeek([dayOfWeek]);
    }
  };

  const formatOffset = (d: Date) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const date = String(d.getDate()).padStart(2, '0');
    const h = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    const s = String(d.getSeconds()).padStart(2, '0');
    return `${y}-${m}-${date}T${h}:${min}:${s}+07:00`;
  };

  // ── Nhân bản theo THỨ & PHÂN LOẠI CÔNG VIỆC: Cho phép chọn riêng từng Thứ (T2, T3, T4, T5, T6, T7, CN) ──
  const executeDuplicateByDays = async (block: any) => {
    if (!block || selectedDaysOfWeek.length === 0) return;
    setDuplicateBlockId(null);
    setIsDuplicating(true);
    try {
      const startBase = new Date(block.startTime);
      const endBase = new Date(block.endTime);
      const startHour = startBase.getHours();
      const startMin = startBase.getMinutes();
      const endHour = endBase.getHours();
      const endMin = endBase.getMinutes();

      // Tìm ngày Thứ Hai của tuần gốc
      const baseDayOfWeek = startBase.getDay();
      const diffToMonday = baseDayOfWeek === 0 ? -6 : 1 - baseDayOfWeek;
      const baseMonday = new Date(startBase);
      baseMonday.setDate(startBase.getDate() + diffToMonday);
      baseMonday.setHours(0, 0, 0, 0);

      let startWeekOffset = 0;
      let totalWeeks = 1;
      if (duplicateTargetScope === 'this_week') {
        startWeekOffset = 0;
        totalWeeks = 1;
      } else if (duplicateTargetScope === 'next_week') {
        startWeekOffset = 1;
        totalWeeks = 1;
      } else {
        startWeekOffset = 1;
        totalWeeks = Math.max(1, customUnitsCount);
      }

      let createdCount = 0;
      let firstCreatedDate: Date | null = null;
      const now = new Date();

      for (let w = 0; w < totalWeeks; w++) {
        const weekOffset = startWeekOffset + w;
        const targetMonday = new Date(baseMonday);
        targetMonday.setDate(baseMonday.getDate() + weekOffset * 7);

        for (const targetDayOfWeek of selectedDaysOfWeek) {
          // targetDayOfWeek: 1: T2, 2: T3, 3: T4, 4: T5, 5: T6, 6: T7, 0: CN
          const daysFromMonday = targetDayOfWeek === 0 ? 6 : targetDayOfWeek - 1;
          const targetDate = new Date(targetMonday);
          targetDate.setDate(targetMonday.getDate() + daysFromMonday);

          const newStart = new Date(targetDate);
          newStart.setHours(startHour, startMin, 0, 0);

          const newEnd = new Date(targetDate);
          newEnd.setHours(endHour, endMin, 0, 0);

          // Nếu chọn tuần này và thời gian đã qua trong quá khứ -> bỏ qua
          if (duplicateTargetScope === 'this_week' && newStart.getTime() < now.getTime() - 3600000) {
            continue;
          }

          // Tránh tạo trùng lặp với chính block này nếu cùng thời gian
          if (Math.abs(newStart.getTime() - startBase.getTime()) < 60000) {
            continue;
          }

          // Kiểm tra xem đã có công việc cùng tên trong khung giờ đó chưa
          const isAlreadyScheduled = timeBlocks.some((existing) => {
            const existingStart = new Date(existing.startTime).getTime();
            return (
              Math.abs(existingStart - newStart.getTime()) < 60000 &&
              existing.title.trim().toLowerCase() === block.title.trim().toLowerCase()
            );
          });
          if (isAlreadyScheduled) continue;

          if (!firstCreatedDate) firstCreatedDate = newStart;

          // Tìm category tương ứng với duplicateCategoryType đã chọn
          const matchedCategory = categories.find(
            (c) => c.type === duplicateCategoryType || (c as any).categoryType === duplicateCategoryType || c.name.toLowerCase() === duplicateCategoryType.toLowerCase()
          );

          await taskService.createTask({
            title: block.title,
            description: block.description || block.note,
            note: block.note || block.description,
            categoryType: duplicateCategoryType || block.categoryType || 'WORK',
            categoryId: matchedCategory?.id || block.categoryId,
            priority: block.priority || 'MEDIUM',
            status: 'TODO',
            eisenhowerQuadrant: block.eisenhowerQuadrant || 'SCHEDULE',
            startTime: formatOffset(newStart),
            endTime: formatOffset(newEnd),
            estimatedDurationMinutes: block.estimatedDurationMinutes,
            colorCode: matchedCategory?.colorCode || block.colorOverride,
            workspaceId: block.workspaceId,
          });

          createdCount++;
        }
      }

      if (createdCount > 0) {
        const dayLabels = selectedDaysOfWeek.map((d) => (isEnglishActive() ? WEEKDAY_SHORT_EN : WEEKDAY_SHORT_VI)[d]).join(', ');
        onShowToast?.(translateToast(`🎉 Đã nhân bản "${block.title}" sang [${dayLabels}] thành công (${createdCount} lịch mới)!`, `🎉 Duplicated "${block.title}" on [${dayLabels}] (${createdCount} new ${createdCount === 1 ? "entry" : "entries"})!`));
        if (firstCreatedDate && onJumpToDate) {
          onJumpToDate(firstCreatedDate);
        }
      } else {
        onShowToast?.(translateToast(`Các khung giờ đã chọn cho "${block.title}" đã có sẵn lịch hoặc không hợp lệ.`, `The selected times for "${block.title}" are already scheduled or invalid.`));
      }

      await onReload?.();
    } catch (err) {
      console.error('Lỗi khi nhân bản công việc theo Thứ:', err);
      onShowToast?.(translateToast('Lỗi khi nhân bản công việc theo Thứ', 'Could not duplicate the task on the selected weekdays.'));
    } finally {
      setIsDuplicating(false);
    }
  };

  // ── Nhân bản theo TUẦN: Sang tuần sau & các tuần tới (Cùng thứ & giờ này) ──
  const executeDuplicateWeekly = async (block: any, weeksCount: number) => {
    if (!block || weeksCount < 1) return;
    setDuplicateBlockId(null);
    setIsDuplicating(true);
    try {
      const startBase = new Date(block.startTime);
      const endBase = new Date(block.endTime);
      let createdCount = 0;
      let firstTargetDate: Date | null = null;

      for (let w = 1; w <= weeksCount; w++) {
        const newStart = new Date(startBase);
        newStart.setDate(startBase.getDate() + w * 7);

        const newEnd = new Date(endBase);
        newEnd.setDate(endBase.getDate() + w * 7);

        if (!firstTargetDate) firstTargetDate = newStart;

        // Tránh dồn cục: Kiểm tra xem ngày đó và khung giờ đó đã có công việc này chưa
        const isAlreadyScheduled = timeBlocks.some((existing) => {
          const existingStart = new Date(existing.startTime).getTime();
          const targetStart = newStart.getTime();
          return (
            Math.abs(existingStart - targetStart) < 60000 &&
            existing.title.trim().toLowerCase() === block.title.trim().toLowerCase()
          );
        });

        if (isAlreadyScheduled) continue; // Bỏ qua không tạo trùng

        await taskService.createTask({
          title: block.title,
          description: block.description || block.note,
          note: block.note || block.description,
          categoryType: block.categoryType || 'WORK',
          categoryId: block.categoryId,
          priority: block.priority || 'MEDIUM',
          status: 'TODO',
          eisenhowerQuadrant: block.eisenhowerQuadrant || 'SCHEDULE',
          startTime: formatOffset(newStart),
          endTime: formatOffset(newEnd),
          estimatedDurationMinutes: block.estimatedDurationMinutes,
          colorCode: block.colorOverride,
          workspaceId: block.workspaceId,
        });

        createdCount++;
      }

      if (createdCount > 0) {
        const dayNames = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
        const targetDayName = (isEnglishActive() ? ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] : dayNames)[startBase.getDay()];
        if (weeksCount === 1) {
          onShowToast?.(translateToast(`🎉 Đã nhân bản "${block.title}" sang tuần sau (${targetDayName})!`, `🎉 Duplicated "${block.title}" for next ${targetDayName}!`));
        } else {
          onShowToast?.(translateToast(`🎉 Đã nhân bản "${block.title}" sang ${weeksCount} tuần tới (${targetDayName} hàng tuần)!`, `🎉 Duplicated "${block.title}" for the next ${weeksCount} weeks (every ${targetDayName})!`));
        }
        // Chuyển view lịch sang tuần sau để người dùng nhìn thấy ngay
        if (firstTargetDate && onJumpToDate) {
          onJumpToDate(firstTargetDate);
        }
      } else {
        onShowToast?.(translateToast(`Công việc "${block.title}" đã có sẵn trong các tuần được chọn.`, `"${block.title}" is already scheduled in the selected weeks.`));
      }

      await onReload?.();
    } catch (err) {
      console.error('Lỗi khi nhân bản công việc theo tuần:', err);
      onShowToast?.(translateToast('Lỗi khi nhân bản công việc sang tuần sau', 'Could not duplicate the task for the upcoming weeks.'));
    } finally {
      setIsDuplicating(false);
    }
  };

  // ── Nhân bản theo NGÀY: Ngày mai hoặc các ngày liên tiếp ──
  const executeDuplicateDaily = async (block: any, daysCount: number) => {
    if (!block || daysCount < 1) return;
    setDuplicateBlockId(null);
    setIsDuplicating(true);
    try {
      const startBase = new Date(block.startTime);
      const endBase = new Date(block.endTime);
      let createdCount = 0;
      let targetCrossDate: Date | null = null;

      const currentWeekEndStr = DAYS[DAYS.length - 1]?.dateStr;

      for (let i = 1; i <= daysCount; i++) {
        const newStart = new Date(startBase);
        newStart.setDate(startBase.getDate() + i);

        const newEnd = new Date(endBase);
        newEnd.setDate(endBase.getDate() + i);

        // Tránh dồn cục: Kiểm tra trùng lịch
        const isAlreadyScheduled = timeBlocks.some((existing) => {
          const existingStart = new Date(existing.startTime).getTime();
          const targetStart = newStart.getTime();
          return (
            Math.abs(existingStart - targetStart) < 60000 &&
            existing.title.trim().toLowerCase() === block.title.trim().toLowerCase()
          );
        });

        if (isAlreadyScheduled) continue; // Bỏ qua không tạo trùng

        const ymd = `${newStart.getFullYear()}-${String(newStart.getMonth() + 1).padStart(2, '0')}-${String(newStart.getDate()).padStart(2, '0')}`;
        if (currentWeekEndStr && ymd > currentWeekEndStr && !targetCrossDate) {
          targetCrossDate = newStart;
        }

        await taskService.createTask({
          title: block.title,
          description: block.description || block.note,
          note: block.note || block.description,
          categoryType: block.categoryType || 'WORK',
          categoryId: block.categoryId,
          priority: block.priority || 'MEDIUM',
          status: 'TODO',
          eisenhowerQuadrant: block.eisenhowerQuadrant || 'SCHEDULE',
          startTime: formatOffset(newStart),
          endTime: formatOffset(newEnd),
          estimatedDurationMinutes: block.estimatedDurationMinutes,
          colorCode: block.colorOverride,
          workspaceId: block.workspaceId,
        });

        createdCount++;
      }

      if (createdCount > 0) {
        if (daysCount === 1) {
          onShowToast?.(translateToast(`✓ Đã nhân bản "${block.title}" sang ngày mai!`, `✓ Duplicated "${block.title}" for tomorrow!`));
        } else {
          onShowToast?.(translateToast(`✓ Đã nhân bản "${block.title}" cho ${createdCount} ngày tới${targetCrossDate ? ' (đã qua tuần sau)' : ''}!`, `✓ Duplicated "${block.title}" on ${createdCount} upcoming ${createdCount === 1 ? "day" : "days"}${targetCrossDate ? " (extends into next week)" : ""}!`));
        }
        // Nếu nhân bản nhiều ngày vượt qua tuần sau, tự chuyển view để xem
        if (targetCrossDate && onJumpToDate && daysCount >= 7) {
          onJumpToDate(targetCrossDate);
        }
      } else {
        onShowToast?.(translateToast(`Công việc "${block.title}" đã có sẵn trong các ngày được chọn.`, `"${block.title}" is already scheduled on the selected days.`));
      }

      await onReload?.();
    } catch (err) {
      console.error('Lỗi khi nhân bản công việc theo ngày:', err);
      onShowToast?.(translateToast('Lỗi khi nhân bản công việc', 'Could not duplicate the task.'));
    } finally {
      setIsDuplicating(false);
    }
  };

  const now = new Date();
  const currentYMD = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const DAYS_EN = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const DAYS = days && days.length > 0 ? days : DAYS_BASE.map((day, i) => ({
    ...day,
    name: isEnglish ? DAYS_EN[i] : day.name,
    isToday: day.dateStr === currentYMD,
  }));

  const currentHour = now.getHours();
  const currentMinute = now.getMinutes();
  // Live GMT+7 line across full 24-hour range
  const currentTimeTop = currentHour * HOUR_HEIGHT + (currentMinute / 60) * HOUR_HEIGHT;

  // Auto-scroll to morning / current time on initial mount
  useEffect(() => {
    if (scrollRef.current) {
      const currentH = now.getHours();
      const targetHour = Math.max(0, Math.min(18, currentH >= 7 ? currentH - 1 : 7));
      scrollRef.current.scrollTop = targetHour * HOUR_HEIGHT;
    }
  }, []);

  useEffect(() => {
    if (focusedTaskId == null) return;
    const frame = window.requestAnimationFrame(() => {
      const scrollElement = scrollRef.current;
      const target = scrollElement?.querySelector<HTMLElement>(`[data-task-id="${focusedTaskId}"]`);
      if (!scrollElement || !target) return;
      const targetTop = scrollElement.scrollTop + target.getBoundingClientRect().top - scrollElement.getBoundingClientRect().top;
      scrollElement.scrollTo({
        top: Math.max(0, targetTop - scrollElement.clientHeight * 0.32),
        behavior: 'smooth',
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusedTaskId, days, timeBlocks]);

  // Lập chỉ mục HashMap danh mục (O(1) lookup thay vì categories.find() lặp lại cho từng block)
  const categoryMaps = useMemo(() => buildCategoryLookupMaps(categories), [categories]);

  // Resolve live category color from the task's group (Category) first
  const resolveBlockColor = (block: any): string => {
    const matchedCat = resolveCategoryFromMaps(categoryMaps, {
      categoryId: block.categoryId,
      categoryType: block.categoryType,
    });
    if (matchedCat?.colorCode && /^#[0-9A-F]{6}$/i.test(matchedCat.colorCode.trim())) {
      return matchedCat.colorCode.trim().toUpperCase();
    }
    const rawOverride = block.colorOverride ? String(block.colorOverride).trim().toUpperCase() : '';
    if (rawOverride && rawOverride !== '#6C5CE7' && /^#[0-9A-F]{6}$/.test(rawOverride)) {
      return rawOverride;
    }
    switch (block.categoryType) {
      case 'STUDY': return '#527CA0';
      case 'WORK': return '#74678D';
      case 'HEALTH': return '#4F806B';
      case 'ENTERTAINMENT': return '#A47743';
      default: return rawOverride && /^#[0-9A-F]{6}$/.test(rawOverride) ? rawOverride : '#426C67';
    }
  };

  const getCategoryStyles = (block: any) => {
    const hex = resolveBlockColor(block);
    return {
      accentHex: hex,
      border: `1px solid color-mix(in srgb, ${hex} 46%, var(--border))`,
      borderLeft: `4.5px solid ${hex}`,
      backgroundColor: `color-mix(in srgb, ${hex} 18%, var(--surface))`,
      titleColor: 'var(--text)',
      timeColor: 'var(--text-2)',
    };
  };

  // Filter blocks (tra cứu danh mục lọc O(1) ngoài vòng lặp)
  const selectedCategoryObj = selectedCategory
    ? categoryMaps.byNameLower.get(selectedCategory.trim().toLowerCase())
    : undefined;
  const filteredBlocks = timeBlocks.filter((b) => {
    if (statusFilter !== 'ALL') {
      if (statusFilter === 'OVERDUE') {
        const isPast = b.status === 'OVERDUE' || (b.status !== 'COMPLETED' && new Date(b.endTime || b.startTime).getTime() < Date.now());
        if (!isPast) return false;
      } else if (b.status !== statusFilter) {
        return false;
      }
    }
    if (selectedCategoryObj) {
      if (b.categoryId != null) {
        if (Number(b.categoryId) !== Number(selectedCategoryObj.id)) return false;
      } else if (b.categoryType !== selectedCategoryObj.type) {
        return false;
      }
    }
    return true;
  });

  return (
    <div
      className="weekly-calendar"
      onDragOver={(e) => {
        if (!draggingMetaRef.current) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        updateDragAutoScroll(e.clientY);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          stopDragAutoScroll();
          dragHoverPointRef.current = null;
        }
      }}
    >
      {/* ── Days Header Wrapper (Khớp 100% cột dọc với bảng giờ bên dưới, bù chính xác bề rộng thanh cuộn scrollbar) ── */}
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
            gridTemplateColumns: `60px repeat(${DAYS.length}, minmax(0, 1fr))`,
            borderBottom: 'none',
          }}
        >
          <div className="time-gutter-header">GMT+7</div>
          {DAYS.map((day) => (
            <div key={day.dateStr} className={`day-header ${day.isToday ? 'today' : ''}`}>
              <span className="day-name">{isEnglish && !days?.length ? WEEKDAY_LONG_EN.format(new Date(`${day.dateStr}T00:00:00+07:00`)) : day.name}</span>
              <span className={`day-number ${day.isToday ? 'today-number' : ''}`}>
                {day.dateNum}
              </span>
            </div>
          ))}
        </div>
        {scrollbarWidth > 0 && (
          <div
            className="calendar-scrollbar-spacer"
            style={{
              width: `${scrollbarWidth}px`,
              flexShrink: 0,
              borderLeft: '1px solid var(--border-light)',
            }}
          />
        )}
      </div>

      {/* ── Scrollable Grid Body ── */}
      <div className="calendar-scroll" ref={scrollRef}>
        <div className="calendar-body">
          {/* Time Gutter (0:00 to 23:59) */}
          <div className="time-gutter">
            {HOURS.map((hour) => (
              <div key={hour} className="time-label">
                {hour.toString().padStart(2, '0')}:00
              </div>
            ))}
            <div className="time-label time-label-end" style={{ height: 24, fontSize: '0.68rem', color: 'var(--text-muted)' }}>
              23:59
            </div>
          </div>

          {/* Days Columns */}
          <div className={`days-grid ${draggingBlockId !== null ? 'is-drag-active' : ''}`} style={{ gridTemplateColumns: `repeat(${DAYS.length}, minmax(0, 1fr))` }}>
            {DAYS.map((day, dayIndex) => {
              // Find events on this day
              const dayBlocks = filteredBlocks.filter((b) => {
                const d = new Date(b.startTime);
                const y = d.getFullYear();
                const m = String(d.getMonth() + 1).padStart(2, '0');
                const date = String(d.getDate()).padStart(2, '0');
                return `${y}-${m}-${date}` === day.dateStr;
              });

              return (
                <div
                  key={day.dateStr}
                  className={`day-column ${day.isToday ? 'today-column' : ''}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    dragHoverPointRef.current = {
                      clientY: e.clientY,
                      dateStr: day.dateStr,
                      colEl: e.currentTarget,
                    };
                    updateDragAutoScroll(e.clientY);
                    const startMinutes = computeSnappedStartMinutesForCol(e.clientY, e.currentTarget);
                    const durationMs = draggingMetaRef.current?.durationMs || 3600000;
                    setDragPreview((prev) =>
                      prev && prev.dateStr === day.dateStr && prev.startMinutes === startMinutes
                        ? prev
                        : { dateStr: day.dateStr, startMinutes, durationMs }
                    );
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      if (dragHoverPointRef.current?.dateStr === day.dateStr) {
                        dragHoverPointRef.current = null;
                      }
                      setDragPreview((prev) => (prev?.dateStr === day.dateStr ? null : prev));
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    stopDragAutoScroll();
                    dragHoverPointRef.current = null;
                    const startMinutes = computeSnappedStartMinutesForCol(e.clientY, e.currentTarget);
                    const fallbackMeta = draggingMetaRef.current;
                    setDragPreview(null);
                    setDraggingBlockId(null);
                    draggingMetaRef.current = null;
                    try {
                      const raw = e.dataTransfer.getData('text/plain');
                      const parsed = raw ? JSON.parse(raw) : fallbackMeta;
                      if (!parsed?.id) return;
                      const { id, durationMs } = parsed;
                      const targetDate = day.dateStr;
                      const startHour = Math.floor(startMinutes / 60);
                      const startMin = startMinutes % 60;
                      const newStartIso = `${targetDate}T${String(startHour).padStart(2, '0')}:${String(startMin).padStart(2, '0')}:00+07:00`;

                      const startDate = new Date(newStartIso);
                      const endDate = new Date(startDate.getTime() + (durationMs || 3600000));
                      let endHourStr = String(endDate.getHours()).padStart(2, '0');
                      let endMinStr = String(endDate.getMinutes()).padStart(2, '0');
                      if (endDate.getDate() !== startDate.getDate()) {
                        endHourStr = '23';
                        endMinStr = '59';
                      }
                      const newEndIso = `${targetDate}T${endHourStr}:${endMinStr}:00+07:00`;

                      const targetBlock = timeBlocks.find((b) => b.id === id);
                      if (targetBlock?.isShared && targetBlock.sharePermission !== 'EDITOR') {
                        onShowToast?.(translateToast('Bạn đang có quyền Chỉ xem, không thể thay đổi giờ lịch trình này.', 'You have view-only access and cannot reschedule this item.'));
                        return;
                      }
                      const validation = checkWorkHoursConstraint(newStartIso, newEndIso, targetBlock?.categoryType || 'WORK');
                      if (validation.isOutsideWorkHours) {
                        setPendingOffHoursDrop({
                          id,
                          newStartIso,
                          newEndIso,
                          reason: validation.reason || 'Khung giờ bạn chọn nằm ngoài giờ làm việc tiêu chuẩn.',
                          promptMessage: validation.promptMessage || 'Bạn có vẫn muốn dời lịch trình vào khung giờ này không?',
                        });
                        return;
                      }

                      if (onRescheduleTask) {
                        onRescheduleTask(id, newStartIso, newEndIso);
                      }
                    } catch (err) {
                      console.error('Error handling task drop:', err);
                    }
                  }}
                >
                  {/* Hour cells (clickable to add task) */}
                  {HOURS.map((hour) => (
                    <div
                      key={hour}
                      className="hour-cell"
                      onClick={() => onAddAtSlot(dayIndex, hour)}
                      title={tr(`Nhấp để thêm công việc lúc ${hour}:00 · Hoặc thả công việc vào đây để dời giờ`, `Click to add a task at ${hour}:00 · Or drop a task here to reschedule`)}
                    />
                  ))}

                  {/* Drop Target Preview Bar (15-min precision) */}
                  {dragPreview && dragPreview.dateStr === day.dateStr && (() => {
                    const durationMin = Math.max(15, Math.round(dragPreview.durationMs / 60000));
                    const clampedEndMin = Math.min(1439, dragPreview.startMinutes + durationMin);
                    const previewHeight = Math.max(22, clampedEndMin - dragPreview.startMinutes);
                    const sH = String(Math.floor(dragPreview.startMinutes / 60)).padStart(2, '0');
                    const sM = String(dragPreview.startMinutes % 60).padStart(2, '0');
                    const eH = String(Math.floor(clampedEndMin / 60)).padStart(2, '0');
                    const eM = String(clampedEndMin % 60).padStart(2, '0');
                    return (
                      <div
                        className="drag-drop-preview"
                        style={{
                          top: `${dragPreview.startMinutes}px`,
                          height: `${previewHeight}px`,
                        }}
                      >
                        <span>{`${sH}:${sM}–${eH}:${eM}`}</span>
                      </div>
                    );
                  })()}

                  {/* Current GMT+7 time indicator line on today */}
                  {day.isToday && currentTimeTop !== null && (
                    <div
                      style={{
                        position: 'absolute',
                        top: `${currentTimeTop}px`,
                        left: 0,
                        right: 0,
                        height: 2,
                        backgroundColor: '#EF4444',
                        zIndex: 25,
                        pointerEvents: 'none',
                        display: 'flex',
                        alignItems: 'center',
                      }}
                      title={tr(`Thời gian hiện tại: ${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')} (GMT+7)`, `Current time: ${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')} (GMT+7)`)}
                    >
                      <div
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: '50%',
                          backgroundColor: '#EF4444',
                          marginLeft: -4,
                          boxShadow: '0 0 0 2px rgba(239,68,68,0.25)',
                        }}
                      />
                    </div>
                  )}

                  {/* Event Blocks - Tự động chia cột bên cạnh nhau khi trùng giờ, không chèn đè lên nhau */}
                  {computeLayoutBlocks(dayBlocks).map(({ block, top, height, durationMs, colIndex, totalCols }) => {
                    const start = new Date(block.startTime);
                    const end = new Date(block.endTime);
                    const styles = getCategoryStyles(block);
                    const timeRangeStr = `${start.getHours().toString().padStart(2, '0')}:${start.getMinutes().toString().padStart(2, '0')}–${end.getHours().toString().padStart(2, '0')}:${end.getMinutes().toString().padStart(2, '0')}`;

                    const isShortBlock = height <= 44;
                    const isSuperTiny = height < 26;
                    const isNearbyOpen = nearbyState?.block?.id === block.id;
                    const isDragging = draggingBlockId === block.id;
                    const isHovered = !isDragging && (hoveredBlockId === block.id || duplicateBlockId === block.id || isNearbyOpen);
                    const locEligibility = evaluateLocationEligibility(
                      block.title,
                      block.note || block.description,
                      block.locationName,
                      block.enableNearbySuggestion,
                      isEnglish
                    );

                    const colWidthPercent = 100 / totalCols;
                    const leftPercent = colIndex * colWidthPercent;

                    // Kích thước tối ưu cho thẻ hover: 215px đảm bảo hiển thị trọn vẹn tiêu đề, ghi chú và thanh 3 nút thao tác
                    const hoverCardWidth = 215;
                    const ESTIMATED_HOVER_HEIGHT = 152;

                    const isScheduleUnlocked = isPrivacyUnlocked || Boolean(unlockedScheduleIds && unlockedScheduleIds.has(block.id));
                    const isLockedSchedule = Boolean(block.isLocked && !isScheduleUnlocked);
                    const canEditBlock = !block.isShared || block.sharePermission === 'EDITOR';


                    // Phân loại vị trí cột để xử lý hướng bung nở khi hover:
                    // 1. Cột sát biên trái lịch (Thứ Hai / Day 0 khi ở cột đầu tiên): neo trái, bung sang phải
                    const isFarLeftEdge = DAYS.length > 1 ? (dayIndex === 0 && colIndex === 0) : (totalCols > 1 && colIndex === 0);
                    // 2. Cột sát biên phải lịch (Chủ Nhật / Day cuối khi ở cột cuối cùng): neo phải, bung sang trái
                    const isFarRightEdge = DAYS.length > 1 ? (dayIndex === DAYS.length - 1 && colIndex === totalCols - 1) : (totalCols > 1 && colIndex === totalCols - 1);
                    // 3. Các lịch trình NẰM PHÍA BÊN TRONG CALENDAR (Thứ Ba, Thứ Tư, Thứ Năm, Thứ Sáu, Thứ Bảy):
                    // CĂN GIỮA (CENTERED) hoàn hảo theo đúng trục cột, bung nở cân đối 2 phía, không bị lệch lẹo!
                    const isInnerCol = !isFarLeftEdge && !isFarRightEdge && (DAYS.length > 1 || totalCols > 1);

                    // Chỉ neo cạnh đáy (để nở ngược lên trên) khi task thực sự quá sát đáy 1440px và nở xuống dưới sẽ tràn qua footer!
                    const wouldOverflowBottom = top + ESTIMATED_HOVER_HEIGHT > TOTAL_GRID_HEIGHT - 6;
                    const isNearBottom = wouldOverflowBottom;

                    let calculatedTop: number | undefined = top;
                    let calculatedBottom: string | undefined = undefined;
                    let calculatedLeft: string | undefined = '3px';
                    let calculatedRight: string | undefined = 'auto';
                    let calculatedWidth = 'calc(100% - 6px)';
                    let calculatedTransform = 'none';

                    // Tính toán hướng mở linh động cho Quick Duplicate Popover (Nhân bản lịch trình):
                    // - Nửa phải của tuần (T5, T6, T7, CN): Mở sang TRÁI (right: calc(100% + 8px)) để không tràn ra ngoài calendar
                    // - Nửa trái của tuần (T2, T3, T4): Mở sang PHẢI (left: calc(100% + 8px))
                    // - View 1 ngày đơn: Căn lề trong thẻ (right: 8px) và nở lên trên / xuống dưới
                    const isSingleDayView = DAYS.length === 1;
                    const isFlyoutOpensLeft = !isSingleDayView && (dayIndex >= 3 || (dayIndex === 2 && colIndex > 0));
                    const isFlyoutNearBottom = isNearBottom || top > 900;

                    const duplicateFlyoutStyle: React.CSSProperties = {
                      position: 'absolute',
                      width: 288,
                      zIndex: 99999,
                    };

                    if (isSingleDayView) {
                      if (totalCols > 1) {
                        const isColRight = colIndex >= totalCols / 2;
                        duplicateFlyoutStyle[isColRight ? 'right' : 'left'] = 'calc(100% + 8px)';
                        if (isFlyoutNearBottom) duplicateFlyoutStyle.bottom = 0;
                        else duplicateFlyoutStyle.top = 0;
                      } else {
                        duplicateFlyoutStyle.right = 8;
                        if (isFlyoutNearBottom) duplicateFlyoutStyle.bottom = 'calc(100% + 8px)';
                        else duplicateFlyoutStyle.top = 'calc(100% + 8px)';
                      }
                    } else {
                      if (isFlyoutOpensLeft) {
                        duplicateFlyoutStyle.right = 'calc(100% + 8px)';
                      } else {
                        duplicateFlyoutStyle.left = 'calc(100% + 8px)';
                      }
                      if (isFlyoutNearBottom) duplicateFlyoutStyle.bottom = 0;
                      else duplicateFlyoutStyle.top = 0;
                    }

                    if (isHovered && !isLockedSchedule) {
                      if (isNearBottom) {
                        // Neo ở cạnh dưới để thẻ tự động nở lên trên (upwards)
                        const taskBottom = Math.min(top + height, TOTAL_GRID_HEIGHT - 4);
                        const bottomOffset = Math.max(4, TOTAL_GRID_HEIGHT - taskBottom);
                        calculatedBottom = `${bottomOffset}px`;
                        calculatedTop = undefined;
                      } else {
                        // Neo ở cạnh trên: nở xuống dưới tự nhiên, đỉnh không tràn lên trên 0px
                        calculatedTop = Math.max(2, top);
                        calculatedBottom = undefined;
                      }

                      if (isInnerCol) {
                        // CÁC LỊCH TRÌNH NẰM PHÍA BÊN TRONG CALENDAR:
                        // Căn giữa trục ngang cân đối (centered), bung nở đều sang 2 bên
                        calculatedLeft = `calc(${leftPercent + colWidthPercent / 2}%)`;
                        calculatedRight = 'auto';
                        calculatedWidth = `max(calc(${colWidthPercent}% - 4px), ${hoverCardWidth}px)`;
                        calculatedTransform = 'translateX(-50%)';
                      } else if (isFarRightEdge) {
                        // CỘT SÁT BIÊN PHẢI (Chủ Nhật):
                        // Neo sát lề phải, mở rộng sang TRÁI -> 100% không tràn ra ngoài calendar
                        calculatedRight = totalCols > 1 ? `calc(${100 - leftPercent - colWidthPercent}% + 2px)` : '2px';
                        calculatedLeft = 'auto';
                        calculatedWidth = `max(calc(${colWidthPercent}% - 4px), ${hoverCardWidth}px)`;
                        calculatedTransform = 'none';
                      } else if (isFarLeftEdge) {
                        // CỘT SÁT BIÊN TRÁI (Thứ Hai):
                        // Neo sát lề trái, mở rộng sang PHẢI -> 100% không tràn sang time-gutter
                        calculatedLeft = totalCols > 1 ? `calc(${leftPercent}% + 2px)` : '2px';
                        calculatedRight = 'auto';
                        calculatedWidth = `max(calc(${colWidthPercent}% - 4px), ${hoverCardWidth}px)`;
                        calculatedTransform = 'none';
                      } else {
                        // Chế độ 1 ngày đơn cột:
                        calculatedLeft = '2px';
                        calculatedRight = 'auto';
                        calculatedWidth = 'calc(100% - 4px)';
                        calculatedTransform = 'none';
                      }
                    } else {
                      // KHI KHÔNG HOVER (Trạng thái tĩnh bình thường) HOẶC LÀ LOCKED SCHEDULE:
                      // Tuyệt đối không dùng transform: translateX(-50%) ở trạng thái tĩnh để triệt tiêu 100% hiện tượng subpixel blur trên màn hình Windows
                      if (totalCols > 1) {
                        calculatedLeft = `calc(${leftPercent}% + 2px)`;
                        calculatedRight = 'auto';
                        calculatedWidth = `calc(${colWidthPercent}% - 4px)`;
                      } else {
                        calculatedLeft = '2px';
                        calculatedRight = 'auto';
                        calculatedWidth = 'calc(100% - 4px)';
                      }
                      calculatedTransform = (isHovered && isLockedSchedule) ? 'translateY(-2px)' : 'none';
                    }

                    if (isLockedSchedule) {
                      // Placement: Nếu card ở sát đỉnh lịch (< 170px) -> đặt popup bên dưới ('bottom'), mũi tên ở trên chĩa lên
                      // Nếu card ở dưới -> đặt popup bên trên ('top'), mũi tên ở dưới chĩa xuống
                      const isNearTop = (calculatedTop ?? top) < 170;
                      const dynamicPlacement: 'top' | 'bottom' = isNearTop ? 'bottom' : 'top';

                      // ArrowAlign: Linh động theo cột của ngày để mũi tên luôn chỉ vào card và không bao giờ tràn lề màn hình
                      let dynamicArrowAlign: 'start' | 'center' | 'end' = 'center';
                      if (DAYS.length === 1) {
                        if (totalCols > 1) {
                          dynamicArrowAlign = colIndex === 0 ? 'start' : (colIndex === totalCols - 1 ? 'end' : 'center');
                        } else {
                          dynamicArrowAlign = 'center';
                        }
                      } else {
                        // 7-day week view:
                        if (dayIndex === 0) {
                          dynamicArrowAlign = 'start';
                        } else if (dayIndex === DAYS.length - 1) {
                          dynamicArrowAlign = 'end';
                        } else {
                          dynamicArrowAlign = 'center';
                        }
                      }

                      const isLockPopoverOpen = activeLockedBlockId === block.id;

                      return (
                        <div
                          key={block.id}
                          data-task-id={block.id}
                          draggable={false}
                          className={`event-block locked-schedule-card ${focusedTaskId === block.id ? 'is-search-target' : ''} ${isShortBlock ? 'short-block' : ''} ${isHovered ? 'is-hovered' : ''}`}
                          style={{
                            position: 'absolute',
                            top: calculatedTop !== undefined ? `${calculatedTop}px` : 'auto',
                            bottom: calculatedBottom || 'auto',
                            height: `${height}px`,
                            minHeight: 32,
                            left: calculatedLeft,
                            right: calculatedRight,
                            width: calculatedWidth,
                            transform: calculatedTransform,
                            zIndex: isLockPopoverOpen ? 9999 : (isHovered ? 200 : (2 + colIndex)),
                            padding: height <= 44 ? '2px 4px' : (height < 75 ? '4px 6px' : '6px 8px'),
                            boxSizing: 'border-box',
                            borderRadius: '8px',
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'center',
                            alignItems: 'center',
                            cursor: 'pointer',
                            overflow: 'hidden',
                          }}
                          onMouseEnter={(e) => {
                            handleBlockMouseEnter(block.id, e.currentTarget.getBoundingClientRect());
                          }}
                          onMouseLeave={() => {
                            handleBlockMouseLeave(block.id);
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            clearHoverLeaveTimer();
                            const rect = e.currentTarget.getBoundingClientRect();
                            setActiveLockedBlockId(block.id);
                            setActiveLockedBlockRect(rect);
                            setHoveredBlockId(null);
                            setHoveredBlockRect(null);
                          }}
                          title={tr('Lịch trình riêng tư đã bị khóa. Nhấp để mở khóa lịch trình này!', 'This private schedule is locked. Click to unlock it.')}
                        >
                          {/* Nội dung bên trong thẻ ĐÃ KHÓA: Thẻ hẹp (tuần 7 ngày) hoặc ngắn thì chỉ hiện Đã khóa + Thời gian */}
                          {(height < 100 || DAYS.length > 3 || totalCols > 1) ? (
                            /* 1. Thẻ hẹp (chế độ tuần) hoặc ngắn: Hiển thị gọn gàng sạch sẽ Đã khóa và Thời gian */
                            <div
                              style={{
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                justifyContent: 'center',
                                width: '100%',
                                minWidth: 0,
                                gap: 3,
                                padding: '2px 4px',
                                boxSizing: 'border-box',
                              }}
                            >
                              <span
                                className="locked-badge-pill"
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  gap: 4,
                                  fontSize: height < 55 ? '0.65rem' : '0.70rem',
                                  color: '#EF4444',
                                  background: 'rgba(239, 68, 68, 0.12)',
                                  border: '1px solid rgba(239, 68, 68, 0.25)',
                                  padding: '1px 6px',
                                  borderRadius: 4,
                                  fontWeight: 700,
                                  maxWidth: '100%',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                <EyeLockIcon locked={true} size={11} color="#EF4444" />
                                <span>{tr('Đã khóa', 'Locked')}</span>
                              </span>
                              <span
                                style={{
                                  fontSize: height < 55 ? '0.65rem' : '0.70rem',
                                  fontWeight: 600,
                                  opacity: 0.85,
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  maxWidth: '100%',
                                }}
                              >
                                {timeRangeStr}
                              </span>
                            </div>
                          ) : (
                            /* 2. Thẻ rộng & cao (ví dụ chế độ Ngày, width rộng và height >= 100px): Hiển thị đầy đủ Badge + Thời gian + Dòng thông báo */
                            <div
                              style={{
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                justifyContent: 'center',
                                width: '100%',
                                minWidth: 0,
                                gap: 4,
                                padding: '4px 6px',
                                boxSizing: 'border-box',
                              }}
                            >
                              <span
                                className="locked-badge-pill"
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  gap: 5,
                                  fontSize: '0.74rem',
                                  color: '#EF4444',
                                  background: 'rgba(239, 68, 68, 0.12)',
                                  border: '1px solid rgba(239, 68, 68, 0.25)',
                                  padding: '2px 7px',
                                  borderRadius: 5,
                                  fontWeight: 700,
                                  maxWidth: '100%',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                <EyeLockIcon locked={true} size={11} color="#EF4444" />
                                <span>{tr('Đã khóa', 'Locked')}</span>
                              </span>
                              <span
                                style={{
                                  fontSize: '0.72rem',
                                  fontWeight: 600,
                                  opacity: 0.85,
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  maxWidth: '100%',
                                }}
                              >
                                {timeRangeStr}
                              </span>
                              <div
                                style={{
                                  display: '-webkit-box',
                                  WebkitLineClamp: 2,
                                  WebkitBoxOrient: 'vertical',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  textAlign: 'center',
                                  fontSize: '0.68rem',
                                  color: isHovered ? 'var(--primary, #6C5CE7)' : 'var(--text-muted, #64748B)',
                                  fontWeight: 600,
                                  lineHeight: 1.25,
                                  padding: '0 2px',
                                  maxWidth: '100%',
                                  marginTop: 2,
                                }}
                              >
                                {tr('Vui lòng nhập mật khẩu để mở khóa lịch trình này!', 'Enter your password to unlock this schedule.')}
                              </div>
                            </div>
                          )}

                          {/* Hover Callout Tooltip - Mở từng lịch trình */}
                          {isHovered && !isLockPopoverOpen && (
                            <PrivacyCalloutTooltip
                              title={tr('Vui lòng nhập mật khẩu để mở khóa lịch trình này!', 'Enter your password to unlock this schedule.')}
                              targetRect={hoveredBlockRect}
                              placement={dynamicPlacement}
                              arrowAlign={dynamicArrowAlign}
                              onClick={(e) => {
                                e.stopPropagation();
                                setActiveLockedBlockId(block.id);
                                setActiveLockedBlockRect(hoveredBlockRect);
                                setHoveredBlockId(null);
                                setHoveredBlockRect(null);
                              }}
                            />
                          )}

                          {/* Click Popover - Mở khóa riêng cho lịch trình này */}
                          {isLockPopoverOpen && (
                            <PrivacyCalloutPopover
                              isOpen={true}
                              title={tr('Vui lòng nhập mật khẩu để mở khóa lịch trình này!', 'Enter your password to unlock this schedule.')}
                              targetRect={activeLockedBlockRect}
                              placement={dynamicPlacement}
                              arrowAlign={dynamicArrowAlign}
                              onClose={() => {
                                setActiveLockedBlockId(null);
                                setActiveLockedBlockRect(null);
                              }}
                              onSuccess={() => {
                                const targetId = Number(block.id);
                                setActiveLockedBlockId(null);
                                setActiveLockedBlockRect(null);
                                if (onUnlockSingle) {
                                  onUnlockSingle(targetId);
                                }
                              }}
                            />
                          )}
                        </div>
                      );
                    }

                    return (
                      <div
                        key={block.id}
                        data-task-id={block.id}
                        data-category={block.categoryType || 'WORK'}
                        data-color-override={styles.accentHex}
                        data-custom-color="true"
                        draggable={canEditBlock}
                        onDragStart={(e) => {
                          if (!canEditBlock) {
                            e.preventDefault();
                            return;
                          }
                          clearHoverLeaveTimer();
                          e.dataTransfer.setData(
                            'text/plain',
                            JSON.stringify({ id: block.id, durationMs })
                          );
                          e.dataTransfer.effectAllowed = 'move';
                          draggingMetaRef.current = { id: block.id, durationMs };
                          window.requestAnimationFrame(() => {
                            setDraggingBlockId(block.id);
                            setHoveredBlockId(null);
                            setHoveredBlockRect(null);
                          });
                        }}
                        onDragEnd={() => {
                          stopDragAutoScroll();
                          dragHoverPointRef.current = null;
                          setDraggingBlockId(null);
                          setDragPreview(null);
                          draggingMetaRef.current = null;
                        }}
                        className={`event-block ${focusedTaskId === block.id ? 'is-search-target' : ''} ${isShortBlock ? 'short-block' : ''} ${isSuperTiny ? 'super-tiny-block' : ''} ${isHovered ? 'is-hovered' : ''} ${isDragging ? 'is-dragging' : ''}`}
                        style={{
                          top: calculatedTop !== undefined ? `${calculatedTop}px` : 'auto',
                          bottom: calculatedBottom || 'auto',
                          height: isHovered ? 'auto' : `${height}px`,
                          minHeight: `${height}px`,
                          left: calculatedLeft,
                          right: calculatedRight,
                          width: calculatedWidth,
                          minWidth: isHovered && DAYS.length > 1 ? `${hoverCardWidth}px` : undefined,
                          maxWidth: isHovered && DAYS.length > 1 ? '260px' : undefined,
                          transform: calculatedTransform,
                          zIndex: isDragging ? 120 : (duplicateBlockId === block.id ? 9999 : (isHovered ? 100 : 2 + colIndex)),
                          border: styles.border,
                          borderLeft: styles.borderLeft,
                          backgroundColor: styles.backgroundColor,
                          boxSizing: 'border-box',
                          paddingBottom: isHovered && isNearBottom ? 8 : undefined,
                          ['--card-accent' as any]: styles.accentHex,
                        }}
                        onMouseEnter={(e) => {
                          handleBlockMouseEnter(block.id, e.currentTarget.getBoundingClientRect());
                        }}
                        onMouseLeave={() => {
                          handleBlockMouseLeave(block.id);
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectBlock(block);
                        }}
                        title={`${block.title} (${timeRangeStr})${block.note ? `\n💬 ${block.note}` : ''} · ${tr('Kéo thả để dời giờ', 'Drag to reschedule')}`}
                      >
                        {/* 1. Tên công việc & Icon ổ khóa bên cạnh dấu tick tròn */}
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
                          <div className="event-title" style={{ color: styles.titleColor, flex: 1, fontWeight: 700 }}>
                            {block.title}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                            {block.isLocked && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  handleLockTaskImmediately(e, block);
                                }}
                                className="event-card-lock-btn is-locked"
                                title={tr('Khóa lại để ẩn lịch trình này', 'Relock to hide this schedule')}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  width: height <= 55 ? 18 : 20,
                                  height: height <= 55 ? 18 : 20,
                                  borderRadius: 6,
                                  border: 'none',
                                  background: 'rgba(239, 68, 68, 0.14)',
                                  color: '#EF4444',
                                  cursor: 'pointer',
                                  padding: 0,
                                  transition: 'transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
                                  transform: isHovered ? 'scale(1.18) translateY(-1px)' : 'scale(1)',
                                  boxShadow: isHovered ? '0 2px 8px rgba(0,0,0,0.18)' : 'none',
                                }}
                              >
                                <EyeLockIcon
                                  locked={true}
                                  size={height <= 55 ? 12 : 14}
                                  color="#EF4444"
                                />
                              </button>
                            )}

                            {block.status === 'COMPLETED' && (
                              <span
                                title={tr('Đã hoàn thành', 'Completed')}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  width: height <= 55 ? 16 : 18,
                                  height: height <= 55 ? 16 : 18,
                                  borderRadius: '50%',
                                  backgroundColor: '#10B981',
                                  color: '#FFFFFF',
                                  flexShrink: 0,
                                  boxShadow: '0 1px 3px rgba(16, 185, 129, 0.35)',
                                }}
                              >
                                <Check size={height <= 55 ? 10 : 12} strokeWidth={3.2} />
                              </span>
                            )}
                          </div>
                        </div>

                        {/* 2. Thời gian: luôn hiển thị dưới tên công việc */}
                        <div className="event-time" style={{ color: styles.timeColor, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 4 }}>
                          <span>{timeRangeStr}</span>
                          {block.isRecurring && (
                            <RotateCw
                              size={10}
                              style={{ display: 'inline', flexShrink: 0 }}
                            />
                          )}
                          {(block.streakCount || 0) >= 2 && (
                            <span
                              title={tr(`Chuỗi ${block.streakCount} ngày liên tiếp (tự động nhận diện công việc cùng hoạt động, bỏ qua địa điểm và sai khác nhỏ)`, `${block.streakCount}-day streak (similar activities are grouped regardless of location or minor differences)`)}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 2,
                                padding: '0px 5px',
                                borderRadius: 999,
                                fontSize: '0.64rem',
                                fontWeight: 700,
                                lineHeight: 1.45,
                                color: '#EA580C',
                                background: 'rgba(234, 88, 12, 0.14)',
                                flexShrink: 0,
                              }}
                            >
                              <Flame size={9} fill="#EA580C" />
                              <span>{block.streakCount}d</span>
                            </span>
                          )}
                          {(block.isShared || (block.participantCount || 0) > 1) && (
                            <span
                              title={
                                block.isShared
                                  ? tr(`Được chia sẻ bởi ${block.sharedByName || block.sharedByEmail || 'người dùng'} (${block.sharePermission === 'EDITOR' ? 'Có thể sửa' : 'Chỉ xem'})`, `Shared by ${block.sharedByName || block.sharedByEmail || 'a user'} (${block.sharePermission === 'EDITOR' ? 'Can edit' : 'View only'})`)
                                  : tr(`Đang chia sẻ với ${(block.participantCount || 1) - 1} người`, `Shared with ${(block.participantCount || 1) - 1} ${(block.participantCount || 1) === 2 ? "person" : "people"}`)
                              }
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 2,
                                padding: '0px 5px',
                                borderRadius: 999,
                                fontSize: '0.62rem',
                                fontWeight: 700,
                                lineHeight: 1.45,
                                color: 'var(--primary, #4F7B72)',
                                background: 'color-mix(in srgb, var(--primary, #4F7B72) 15%, transparent)',
                                flexShrink: 0,
                              }}
                            >
                              <Users size={9} />
                              <span>{(block.participantCount || 0) > 1 ? block.participantCount : tr('Chia sẻ', 'Shared')}</span>
                            </span>
                          )}
                        </div>

                        {/* 3. Chú thích: Khi thẻ ngắn (<90px), chỉ hiện chú thích khi hover bung to ra để không làm chật thẻ */}
                        {block.note && block.note.trim() ? (
                          <div
                            className={`event-note ${height < 90 ? 'hover-only-note' : ''}`}
                            title={block.note}
                          >
                            <span style={{ fontStyle: 'normal', marginRight: 3 }}>💬</span>
                            <span>{block.note.trim()}</span>
                          </div>
                        ) : null}

                        {/* 3b. Địa điểm đã gắn cụ thể -> bấm mở thẳng Google Maps */}
                        {block.locationName && block.locationName.trim() ? (
                          <button
                            type="button"
                            className="event-location-chip"
                            draggable={false}
                            onMouseDown={(e) => e.stopPropagation()}
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              const targetUrl =
                                block.mapUrl ||
                                `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(block.locationName)}`;
                              window.open(targetUrl, '_blank', 'noopener,noreferrer');
                            }}
                            title={tr(`Mở "${block.locationName}" trên Google Maps`, `Open "${block.locationName}" in Google Maps`)}
                          >
                            <MapPin size={10} style={{ flexShrink: 0 }} />
                            <span>{block.locationName}</span>
                          </button>
                        ) : null}

                        {/* 4. Trạng thái / Subtext badge:
                            Chỉ hiện badge text đầy đủ ở đáy khi thẻ đủ cao (>= 72px) hoặc khi đang hover bung to.
                            Với thẻ thấp (< 72px như 30-60 phút), dấu tick V tròn màu xanh đã nằm gọn gàng bên phải tiêu đề! */}
                        {block.subtext && (isHovered || height >= 72) && (
                          <div
                            className={`event-status ${
                              block.status === 'COMPLETED'
                                ? 'status-completed'
                                : block.status === 'IN_PROGRESS'
                                ? 'status-in_progress'
                                : 'status-todo'
                            }`}
                            style={{ marginTop: 2 }}
                          >
                            {isEnglish ? SUBTEXT_EN[block.subtext] ?? block.subtext : block.subtext}
                          </div>
                        )}

                        {/* 5. Micro Action Buttons Row on Hover: Luôn hiển thị Xóa, Nhân bản, Hoàn tất, và nếu lịch đã mở khóa thì kèm thêm nút Khóa lại */}
                        <div
                          className="event-hover-bottom-bar"
                          draggable={false}
                          onMouseDown={(e) => e.stopPropagation()}
                          onPointerDown={(e) => e.stopPropagation()}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            width: '100%',
                            boxSizing: 'border-box',
                            gap: 3,
                          }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          {!block.isShared && (
                            <button
                              type="button"
                              draggable={false}
                              onMouseDown={(e) => e.stopPropagation()}
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteBlock(e, block);
                              }}
                              className="event-btn-action event-btn-delete"
                              style={{ flex: '0 0 28px', minWidth: 0, padding: '3px 4px', fontSize: '0.68rem' }}
                              title={tr('Xóa công việc khỏi lịch', 'Remove task from calendar')}
                              aria-label={tr('Xóa công việc', 'Remove task')}
                            >
                              <Trash2 size={11} style={{ flexShrink: 0 }} />
                            </button>
                          )}

                          {!block.isShared && (
                            <button
                              type="button"
                              draggable={false}
                              onMouseDown={(e) => e.stopPropagation()}
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenDuplicate(e, block);
                              }}
                              className="event-btn-action event-btn-duplicate"
                              style={{ flex: '0 0 28px', minWidth: 0, padding: '3px 4px', fontSize: '0.68rem' }}
                              title={tr('Nhân bản công việc sang các ngày tiếp theo', 'Duplicate task on upcoming days')}
                              aria-label={tr('Nhân bản công việc', 'Duplicate task')}
                            >
                              <Copy size={11} style={{ flexShrink: 0 }} />
                            </button>
                          )}

                          {/* Nút Ổ khóa / Mở khóa nằm ngay cạnh nút Nhân bản */}
                          {!block.isShared && (
                            <button
                              type="button"
                              draggable={false}
                              onMouseDown={(e) => e.stopPropagation()}
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (block.isLocked) {
                                  if (isScheduleUnlocked) {
                                    // Đã mở khóa trước đó -> Bấm để KHÓA LẠI (ẩn về card xám ngay lập tức!)
                                    handleLockTaskImmediately(e, block);
                                  } else {
                                    // Đang bị khóa -> mở popover nhập mật khẩu để mở khóa
                                    setActiveLockedBlockId(block.id);
                                    setActiveLockedBlockRect(e.currentTarget.getBoundingClientRect());
                                  }
                                } else {
                                  // Chưa khóa -> Bấm để KHÓA VÀO CHẾ ĐỘ RIÊNG TƯ và ẨN VỀ CARD XÁM NGAY LẬP TỨC!
                                  handleLockNewTaskImmediately(e, block);
                                }
                              }}
                              className={`event-btn-action event-btn-lock ${block.isLocked ? 'is-locked' : ''}`}
                              style={{
                                flex: '0 0 28px',
                                minWidth: 0,
                                padding: '3px 4px',
                                fontSize: '0.68rem',
                                background: block.isLocked ? 'rgba(239, 68, 68, 0.14)' : 'rgba(100, 116, 139, 0.12)',
                                color: block.isLocked ? '#EF4444' : 'var(--text-3, #64748B)',
                                border: `1px solid ${block.isLocked ? 'rgba(239, 68, 68, 0.35)' : 'rgba(100, 116, 139, 0.25)'}`,
                              }}
                              title={
                                block.isLocked
                                  ? (isScheduleUnlocked ? tr('Khóa lại để ẩn lịch trình này', 'Relock to hide this schedule') : tr('Nhập mật khẩu để mở khóa lịch trình này', 'Enter your password to unlock this schedule'))
                                  : tr('Khóa lịch trình này vào chế độ riêng tư', 'Make this schedule private')
                              }
                              aria-label={block.isLocked ? (isScheduleUnlocked ? tr('Khóa lại', 'Relock') : tr('Mở khóa', 'Unlock')) : tr('Khóa riêng tư', 'Make private')}
                            >
                              <EyeLockIcon
                                locked={block.isLocked ? !isScheduleUnlocked : false}
                                size={11}
                                color={block.isLocked ? '#EF4444' : '#64748B'}
                              />
                            </button>
                          )}

                          {onShareBlock && (
                            <button
                              type="button"
                              draggable={false}
                              onMouseDown={(e) => e.stopPropagation()}
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                onShareBlock(block);
                              }}
                              className={`event-btn-action event-btn-share${(block.participantCount || 0) > 1 ? ' is-shared' : ''}`}
                              style={{
                                flex: '0 0 28px',
                                minWidth: 0,
                                padding: '3px 4px',
                                fontSize: '0.68rem',
                              }}
                              title={tr('Chia sẻ & mời người khác vào lịch trình', 'Share this schedule and invite others')}
                              aria-label={tr('Chia sẻ lịch trình', 'Share schedule')}
                            >
                              <Share2 size={11} style={{ flexShrink: 0 }} />
                            </button>
                          )}

                          {locEligibility.eligible && (
                            <button
                              type="button"
                              draggable={false}
                              onMouseDown={(e) => e.stopPropagation()}
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) =>
                                handleOpenNearbyPlaces(
                                  e,
                                  block,
                                  locEligibility.activityLabel,
                                  locEligibility.activityIcon
                                )
                              }
                              className={`event-btn-action event-btn-nearby ${isNearbyOpen ? 'is-active' : ''}`}
                              style={{ flex: '0 0 28px', minWidth: 0, padding: '3px 4px', fontSize: '0.68rem' }}
                              title={tr(`Gợi ý 10 địa điểm ${locEligibility.activityLabel || 'liên quan'} gần bạn nhất`, `Suggest 10 nearby places for this activity`)}
                              aria-label={tr('Địa điểm gần đây', 'Nearby places')}
                            >
                              <MapPin size={11} style={{ flexShrink: 0 }} />
                            </button>
                          )}

                          {canEditBlock && (() => {
                            const isTightActionBar = Boolean(locEligibility.eligible);
                            return (
                              <button
                                type="button"
                                draggable={false}
                                onMouseDown={(e) => e.stopPropagation()}
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleToggleComplete(e, block);
                                }}
                                className={`event-btn-action event-btn-complete ${block.status === 'COMPLETED' ? 'is-done' : ''}`}
                                style={{
                                  flex: isTightActionBar ? '0 0 30px' : '1.2 1 0',
                                  minWidth: 0,
                                  padding: '3px 4px',
                                  fontSize: '0.68rem',
                                  color: block.status === 'COMPLETED' ? '#059669' : undefined,
                                  fontWeight: block.status === 'COMPLETED' ? 700 : undefined,
                                }}
                                title={block.status === 'COMPLETED' ? tr('Đã xong (nhấn để hoàn tác)', 'Done (click to undo)') : tr('Đánh dấu hoàn tất công việc', 'Mark task as complete')}
                                aria-label={block.status === 'COMPLETED' ? tr('Đã xong', 'Done') : tr('Hoàn tất', 'Complete')}
                              >
                                <Check size={12} style={{ flexShrink: 0 }} />
                                {!isTightActionBar && (
                                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {block.status === 'COMPLETED' ? tr('Đã xong', 'Done') : tr('Hoàn tất', 'Complete')}
                                  </span>
                                )}
                              </button>
                            );
                          })()}
                        </div>

                        {/* 6. Quick Duplicate Flyout Popover (Cấu hình riêng từng Thứ & Phân loại công việc) */}
                        {duplicateBlockId === block.id && (
                          <div
                            className={`duplicate-popover-flyout ${isFlyoutOpensLeft ? 'opens-left' : 'opens-right'}`}
                            onClick={(e) => e.stopPropagation()}
                            onMouseDown={(e) => e.stopPropagation()}
                            style={{
                              ...duplicateFlyoutStyle,
                              animation: `${isClosingDuplicate ? 'popoverFadeOut' : 'popoverFadeIn'} 0.16s cubic-bezier(0.16, 1, 0.3, 1) forwards`,
                              pointerEvents: isClosingDuplicate ? 'none' : 'auto',
                            }}
                          >
                            {/* Popover Header */}
                            <div className="dup-pop-header">
                              <div className="dup-pop-title">
                                <span className="dup-pop-icon">
                                  <Copy size={12} />
                                </span>
                                <span>{tr('Nhân bản lịch trình', 'Duplicate schedule')}</span>
                              </div>
                              <button
                                type="button"
                                className="dup-pop-close"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  closeDuplicatePopover();
                                }}
                                title={tr('Đóng', 'Close')}
                              >
                                <X size={14} />
                              </button>
                            </div>

                            {/* 3 Tabs: Theo Thứ (Mặc định) vs Theo tuần vs Ngày mai */}
                            <div className="dup-pop-tabs">
                              <button
                                type="button"
                                className={`dup-pop-tab${duplicateMode === 'days' ? ' is-active' : ''}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDuplicateMode('days');
                                }}
                              >
                                {tr('Theo thứ', 'By weekday')}
                              </button>
                              <button
                                type="button"
                                className={`dup-pop-tab${duplicateMode === 'week' ? ' is-active' : ''}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDuplicateMode('week');
                                  setCustomUnitsCount(1);
                                }}
                              >
                                {tr('Theo tuần', 'By week')}
                              </button>
                              <button
                                type="button"
                                className={`dup-pop-tab${duplicateMode === 'day' ? ' is-active' : ''}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDuplicateMode('day');
                                  setCustomUnitsCount(1);
                                }}
                              >
                                {tr('Ngày mai', 'Tomorrow')}
                              </button>
                            </div>

                            {/* Tab Body */}
                            {duplicateMode === 'days' ? (
                              <div className="dup-pop-section">
                                {/* 1. Danh mục */}
                                <div className="dup-pop-field">
                                  <div className="dup-pop-label">{tr('Danh mục', 'Category')}</div>
                                  <div className="dup-cat-list">
                                    {(categories && categories.length > 0 ? categories.slice(0, 5) : [
                                      { id: 2, name: tr('Công việc', 'Work'), type: 'WORK' as const, colorCode: '#74678D' },
                                      { id: 1, name: tr('Học tập', 'Study'), type: 'STUDY' as const, colorCode: '#527CA0' },
                                      { id: 3, name: tr('Sức khỏe', 'Health'), type: 'HEALTH' as const, colorCode: '#4F806B' },
                                      { id: 4, name: tr('Giải trí', 'Entertainment'), type: 'ENTERTAINMENT' as const, colorCode: '#A47743' },
                                    ]).map((cat: any) => {
                                      const catType = cat.type || cat.categoryType || cat.name;
                                      const isCatActive = duplicateCategoryType === catType || duplicateCategoryType === cat.name;
                                      return (
                                        <button
                                          key={cat.id}
                                          type="button"
                                          className={`dup-cat-chip${isCatActive ? ' is-active' : ''}`}
                                          style={{ '--chip-color': cat.colorCode } as React.CSSProperties}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setDuplicateCategoryType(catType);
                                          }}
                                        >
                                          <span className="dup-cat-dot" style={{ backgroundColor: cat.colorCode }} />
                                          <span>{cat.name}</span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>

                                {/* 2. Chọn ngày thứ */}
                                <div className="dup-pop-field">
                                  {(() => {
                                    const sortedDaysKey = [...selectedDaysOfWeek].sort((a, b) => a - b).join(',');
                                    return (
                                      <div className="dup-pop-label-row">
                                        <span className="dup-pop-label">{tr('Chọn thứ', 'Choose weekdays')}</span>
                                        <div className="dup-preset-group">
                                          <button
                                            type="button"
                                            className={`dup-preset-btn${sortedDaysKey === '1,3,5' ? ' is-active' : ''}`}
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setSelectedDaysOfWeek([1, 3, 5]);
                                            }}
                                            title={tr('Thứ Hai, Thứ Tư, Thứ Sáu', 'Monday, Wednesday, Friday')}
                                          >
                                            {tr('2-4-6', 'M/W/F')}
                                          </button>
                                          <button
                                            type="button"
                                            className={`dup-preset-btn${sortedDaysKey === '2,4,6' ? ' is-active' : ''}`}
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setSelectedDaysOfWeek([2, 4, 6]);
                                            }}
                                            title={tr('Thứ Ba, Thứ Năm, Thứ Bảy', 'Tuesday, Thursday, Saturday')}
                                          >
                                            {tr('3-5-7', 'Tu/Th/Sa')}
                                          </button>
                                          <button
                                            type="button"
                                            className={`dup-preset-btn${sortedDaysKey === '1,2,3,4,5' ? ' is-active' : ''}`}
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setSelectedDaysOfWeek([1, 2, 3, 4, 5]);
                                            }}
                                            title={tr('Thứ Hai đến Thứ Sáu', 'Monday through Friday')}
                                          >
                                            {tr('T2–T6', 'Mon–Fri')}
                                          </button>
                                        </div>
                                      </div>
                                    );
                                  })()}

                                  {/* 7 Days Button Row */}
                                  <div className="dup-days-grid">
                                    {[
                                      { day: 1, label: tr('T2', 'Mon') },
                                      { day: 2, label: tr('T3', 'Tue') },
                                      { day: 3, label: tr('T4', 'Wed') },
                                      { day: 4, label: tr('T5', 'Thu') },
                                      { day: 5, label: tr('T6', 'Fri') },
                                      { day: 6, label: tr('T7', 'Sat') },
                                      { day: 0, label: tr('CN', 'Sun') },
                                    ].map((item) => {
                                      const isDayActive = selectedDaysOfWeek.includes(item.day);
                                      return (
                                        <button
                                          key={item.day}
                                          type="button"
                                          className={`dup-day-btn${isDayActive ? ' is-active' : ''}`}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setSelectedDaysOfWeek((prev) =>
                                              prev.includes(item.day) ? prev.filter((d) => d !== item.day) : [...prev, item.day]
                                            );
                                          }}
                                        >
                                          {item.label}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>

                                {/* 3. Phạm vi tuần */}
                                <div className="dup-scope-row">
                                  <button
                                    type="button"
                                    className={`dup-scope-btn${duplicateTargetScope === 'next_week' ? ' is-active' : ''}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setDuplicateTargetScope('next_week');
                                    }}
                                  >
                                    {tr('Tuần tới', 'Next week')}
                                  </button>
                                  <button
                                    type="button"
                                    className={`dup-scope-btn${duplicateTargetScope === 'this_week' ? ' is-active' : ''}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setDuplicateTargetScope('this_week');
                                    }}
                                  >
                                    {tr('Tuần này', 'This week')}
                                  </button>
                                  <button
                                    type="button"
                                    className={`dup-scope-btn${duplicateTargetScope === 'multi_week' ? ' is-active' : ''}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setDuplicateTargetScope('multi_week');
                                      setCustomUnitsCount(2);
                                    }}
                                  >
                                    {tr('2 tuần tới', 'Next 2 weeks')}
                                  </button>
                                </div>

                                {/* Nút thực thi nhân bản */}
                                <button
                                  type="button"
                                  className="dup-submit-btn"
                                  disabled={isDuplicating || selectedDaysOfWeek.length === 0}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    executeDuplicateByDays(block);
                                  }}
                                >
                                  <Copy size={13} />
                                  <span>
                                    {isDuplicating
                                      ? tr('Đang nhân bản...', 'Duplicating…')
                                      : selectedDaysOfWeek.length === 0
                                        ? tr('Chọn ít nhất 1 thứ', 'Choose at least one weekday')
                                        : tr(`Nhân bản sang ${selectedDaysOfWeek.length} thứ đã chọn`, `Duplicate on ${selectedDaysOfWeek.length} selected ${selectedDaysOfWeek.length === 1 ? "weekday" : "weekdays"}`)}
                                  </span>
                                </button>
                              </div>
                            ) : duplicateMode === 'week' ? (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                {/* Quick Weekly Options */}
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                                  {[
                                    { weeks: 1, label: tr('1 tuần', '1 week'), desc: tr('Tuần sau (cùng thứ)', 'Next week (same weekday)') },
                                    { weeks: 2, label: tr('2 tuần', '2 weeks'), desc: tr('2 tuần tới', 'Next 2 weeks') },
                                    { weeks: 4, label: tr('4 tuần', '4 weeks'), desc: tr('Cả tháng tới', 'Next 4 weeks') },
                                  ].map((item) => (
                                    <button
                                      key={item.weeks}
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        executeDuplicateWeekly(block, item.weeks);
                                      }}
                                      disabled={isDuplicating}
                                      className="duplicate-popover-item"
                                      title={tr(`Bấm để nhân bản công việc sang ${item.desc}`, `Click to duplicate: ${item.desc}`)}
                                    >
                                      <span className="duplicate-popover-item-title">+ {item.label}</span>
                                      <span className="duplicate-popover-item-desc">{item.desc}</span>
                                    </button>
                                  ))}
                                </div>

                                {/* Custom Weeks */}
                                <div className="dup-custom-row" onClick={(e) => e.stopPropagation()}>
                                  <input
                                    type="number"
                                    aria-label={tr('Số tuần để nhân bản', 'Number of weeks to duplicate')}
                                    min={1}
                                    max={12}
                                    value={customUnitsCount}
                                    onChange={(e) => setCustomUnitsCount(Math.max(1, Math.min(12, Number(e.target.value) || 1)))}
                                    onClick={(e) => e.stopPropagation()}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.stopPropagation();
                                        executeDuplicateWeekly(block, customUnitsCount);
                                      }
                                    }}
                                    className="dup-custom-input"
                                  />
                                  <span style={{ fontSize: '0.73rem', color: 'var(--text-3)', fontWeight: 500, flex: 1 }}>{tr('tuần sau', customUnitsCount === 1 ? 'week ahead' : 'weeks ahead')}</span>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      executeDuplicateWeekly(block, customUnitsCount);
                                    }}
                                    disabled={isDuplicating}
                                    className="dup-custom-add-btn"
                                    title={tr('Nhân bản sang các tuần tiếp theo', 'Duplicate in upcoming weeks')}
                                  >
                                    {isDuplicating ? '...' : tr('Nhân bản', 'Duplicate')}
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                                {[
                                  { days: 1, label: tr('Ngày mai', 'Tomorrow'), desc: tr('+1 ngày', '+1 day') },
                                  { days: 2, label: tr('Ngày mốt', 'In 2 days'), desc: tr('+2 ngày', '+2 days') },
                                ].map((item) => (
                                  <button
                                    key={item.days}
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      executeDuplicateDaily(block, item.days);
                                    }}
                                    disabled={isDuplicating}
                                    className="duplicate-popover-item"
                                    title={tr(`Bấm để nhân bản công việc cho ${item.label}`, `Click to duplicate: ${item.label}`)}
                                  >
                                    <span className="duplicate-popover-item-title">{item.label}</span>
                                    <span className="duplicate-popover-item-desc">{item.desc}</span>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        {/* 3 dots icon for active item */}
                        {block.status === 'IN_PROGRESS' && !isHovered && (
                          <MoreVertical
                            size={13}
                            style={{
                              position: 'absolute',
                              bottom: 4,
                              right: 4,
                              color: '#64748B',
                              cursor: 'pointer',
                            }}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* ── Footer Bar ── */}
      <div className="calendar-footer-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <GripVertical size={14} />
          <span>{tr('Kéo thả để đổi giờ · Rê chuột lên thẻ để thao tác nhanh · Nhấp ô trống để thêm lịch', 'Drag to reschedule · Hover over a card for quick actions · Click an empty slot to add an item')}</span>
        </div>
        <div>
          <span>{tr(`${filteredBlocks.length} lịch trình · Đã đồng bộ`, `${filteredBlocks.length} ${filteredBlocks.length === 1 ? 'entry' : 'entries'} · Synced`)}</span>
        </div>
      </div>

      {/* ── Nearby Places Floating Popover (Portal ra ngoài để không bị cắt bởi overflow lịch) ── */}
      <NearbyPlacesPopover
        isOpen={Boolean(nearbyState)}
        anchorRect={nearbyState?.rect ?? null}
        title={nearbyState?.block.title || ''}
        note={nearbyState?.block.note || nearbyState?.block.description}
        locationName={nearbyState?.block.locationName}
        activityLabel={nearbyState?.activityLabel}
        activityIcon={nearbyState?.activityIcon}
        forceSearch={true}
        onClose={() => setNearbyState(null)}
        onAddToNote={(place, activityKey) => {
          if (nearbyState) {
            return handleAddNearbyPlaceToNote(nearbyState.block, place, activityKey);
          }
        }}
      />

      {/* ── Yêu cầu tạo tài khoản SmartTask (username + password) trước khi Google user khóa lịch ── */}
      <GoogleAccountLinkModal
        isOpen={Boolean(pendingLockBlockForGoogleLink)}
        onClose={() => setPendingLockBlockForGoogleLink(null)}
        onSuccess={async () => {
          const targetBlock = pendingLockBlockForGoogleLink;
          setPendingLockBlockForGoogleLink(null);
          if (targetBlock) {
            await performLockTask(targetBlock, ['Đã liên kết tài khoản SmartTask và khóa lịch trình!', 'SmartTask account linked and schedule locked.']);
          }
        }}
      />

      {/* ── Xác nhận dời lịch ra ngoài khung giờ làm việc (thay window.confirm) ── */}
      <ConfirmModal
        isOpen={Boolean(pendingOffHoursDrop)}
        title={tr('Lịch trình ngoài giờ làm việc', 'Schedule outside working hours')}
        message={
          tr(
            offHoursDrop?.promptMessage || 'Bạn có vẫn muốn dời lịch trình vào khung giờ này không?',
            'Do you still want to move the schedule to this time?'
          )
        }
        warningNote={offHoursDrop ? (isEnglish ? localizeOffHoursReason(offHoursDrop.reason) : offHoursDrop.reason) : undefined}
        confirmText={tr('Vẫn xếp lịch', 'Schedule anyway')}
        cancelText={tr('Hủy bỏ', 'Cancel')}
        isDanger={false}
        onConfirm={() => {
          const drop = pendingOffHoursDrop;
          setPendingOffHoursDrop(null);
          if (drop && onRescheduleTask) {
            onRescheduleTask(drop.id, drop.newStartIso, drop.newEndIso);
          }
        }}
        onCancel={() => setPendingOffHoursDrop(null)}
      />
    </div>
  );
}
