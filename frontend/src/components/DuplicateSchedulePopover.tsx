import { CSSProperties, useEffect, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { isEnglishActive } from '../i18n/locale';
import { Copy, X } from 'lucide-react';
import { TimeBlock, Category } from '../types';
import { taskService } from '../services/taskService';

const translateToast = (vi: string, en: string) => isEnglishActive() ? en : vi;

interface DuplicateSchedulePopoverProps {
  task: TimeBlock & { priority?: string; colorOverride?: string };
  timeBlocks: TimeBlock[];
  categories: Category[];
  activeWorkspaceId?: number;
  anchorRect: DOMRect;
  isClosing?: boolean;
  onClose: () => void;
  onReload?: () => Promise<void> | void;
  onShowToast?: (msg: string) => void;
  onJumpToDate?: (date: Date) => void;
}

function formatOffset(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const tzOffset = -d.getTimezoneOffset();
  const sign = tzOffset >= 0 ? '+' : '-';
  const tzH = pad(Math.floor(Math.abs(tzOffset) / 60));
  const tzM = pad(Math.abs(tzOffset) % 60);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00${sign}${tzH}:${tzM}`;
}

export default function DuplicateSchedulePopover({
  task,
  timeBlocks,
  categories,
  activeWorkspaceId,
  anchorRect,
  isClosing = false,
  onClose,
  onReload,
  onShowToast,
  onJumpToDate,
}: DuplicateSchedulePopoverProps) {
  const { isEnglish } = useLanguage();
  const tr = (vi: string, en: string) => isEnglish ? en : vi;
  const [duplicateMode, setDuplicateMode] = useState<'days' | 'week' | 'day'>('days');
  const [duplicateTargetScope, setDuplicateTargetScope] = useState<'next_week' | 'this_week' | 'multi_week'>('next_week');
  const [customUnitsCount, setCustomUnitsCount] = useState<number>(1);
  const [isDuplicating, setIsDuplicating] = useState(false);

  const initialDay = (() => {
    const d = new Date(task.startTime);
    return Number.isFinite(d.getTime()) ? d.getDay() : 1;
  })();
  const [selectedDaysOfWeek, setSelectedDaysOfWeek] = useState<number[]>([initialDay]);
  const [duplicateCategoryType, setDuplicateCategoryType] = useState<string>(task.categoryType || 'WORK');

  useEffect(() => {
    const d = new Date(task.startTime);
    setSelectedDaysOfWeek([Number.isFinite(d.getTime()) ? d.getDay() : 1]);
    setDuplicateCategoryType(task.categoryType || 'WORK');
    setDuplicateMode('days');
    setDuplicateTargetScope('next_week');
    setCustomUnitsCount(1);
  }, [task.id, task.startTime, task.categoryType]);

  const executeDuplicateByDays = async () => {
    if (selectedDaysOfWeek.length === 0 || isDuplicating) return;
    setIsDuplicating(true);
    try {
      const startBase = new Date(task.startTime);
      const endBase = new Date(task.endTime);
      const startHour = startBase.getHours();
      const startMin = startBase.getMinutes();
      const endHour = endBase.getHours();
      const endMin = endBase.getMinutes();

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
          const daysFromMonday = targetDayOfWeek === 0 ? 6 : targetDayOfWeek - 1;
          const targetDate = new Date(targetMonday);
          targetDate.setDate(targetMonday.getDate() + daysFromMonday);

          const newStart = new Date(targetDate);
          newStart.setHours(startHour, startMin, 0, 0);
          const newEnd = new Date(targetDate);
          newEnd.setHours(endHour, endMin, 0, 0);

          if (duplicateTargetScope === 'this_week' && newStart.getTime() < now.getTime() - 3600000) {
            continue;
          }
          if (Math.abs(newStart.getTime() - startBase.getTime()) < 60000) {
            continue;
          }

          const isAlreadyScheduled = timeBlocks.some((existing) => {
            const existingStart = new Date(existing.startTime).getTime();
            return (
              Math.abs(existingStart - newStart.getTime()) < 60000 &&
              existing.title.trim().toLowerCase() === task.title.trim().toLowerCase()
            );
          });
          if (isAlreadyScheduled) continue;

          if (!firstCreatedDate) firstCreatedDate = newStart;

          const matchedCategory = categories.find(
            (c) =>
              c.type === duplicateCategoryType ||
              (c as any).categoryType === duplicateCategoryType ||
              c.name.toLowerCase() === duplicateCategoryType.toLowerCase()
          );

          await taskService.createTask({
            title: task.title,
            description: task.description || task.note,
            note: task.note || task.description,
            categoryType: duplicateCategoryType || task.categoryType || 'WORK',
            categoryId: matchedCategory?.id || task.categoryId,
            priority: task.priority || 'MEDIUM',
            status: 'TODO',
            eisenhowerQuadrant: task.eisenhowerQuadrant || 'SCHEDULE',
            startTime: formatOffset(newStart),
            endTime: formatOffset(newEnd),
            estimatedDurationMinutes: task.estimatedDurationMinutes,
            colorCode: matchedCategory?.colorCode || task.colorOverride,
            workspaceId: task.workspaceId ?? activeWorkspaceId,
          });
          createdCount++;
        }
      }

      onClose();
      if (createdCount > 0) {
        const dayLabels = selectedDaysOfWeek.map((d) => (isEnglishActive() ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] : ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'])[d]).join(', ');
        onShowToast?.(translateToast(`Đã nhân bản "${task.title}" sang [${dayLabels}] (${createdCount} lịch mới).`, `Duplicated "${task.title}" on [${dayLabels}] (${createdCount} new ${createdCount === 1 ? "entry" : "entries"}).`));
        if (firstCreatedDate && onJumpToDate) {
          onJumpToDate(firstCreatedDate);
        }
      } else {
        onShowToast?.(translateToast(`Các khung giờ đã chọn cho "${task.title}" đã có sẵn lịch hoặc không hợp lệ.`, `The selected times for "${task.title}" are already scheduled or invalid.`));
      }
      await onReload?.();
    } catch {
      onShowToast?.(translateToast('Không thể nhân bản lịch trình lúc này.', 'Could not duplicate the schedule right now.'));
    } finally {
      setIsDuplicating(false);
    }
  };

  const executeDuplicateWeekly = async (weeksCount: number) => {
    if (weeksCount < 1 || isDuplicating) return;
    setIsDuplicating(true);
    try {
      const startBase = new Date(task.startTime);
      const endBase = new Date(task.endTime);
      let createdCount = 0;
      let firstTargetDate: Date | null = null;

      for (let w = 1; w <= weeksCount; w++) {
        const newStart = new Date(startBase);
        newStart.setDate(startBase.getDate() + w * 7);
        const newEnd = new Date(endBase);
        newEnd.setDate(endBase.getDate() + w * 7);

        if (!firstTargetDate) firstTargetDate = newStart;

        const isAlreadyScheduled = timeBlocks.some((existing) => {
          const existingStart = new Date(existing.startTime).getTime();
          return (
            Math.abs(existingStart - newStart.getTime()) < 60000 &&
            existing.title.trim().toLowerCase() === task.title.trim().toLowerCase()
          );
        });
        if (isAlreadyScheduled) continue;

        await taskService.createTask({
          title: task.title,
          description: task.description || task.note,
          note: task.note || task.description,
          categoryType: task.categoryType || 'WORK',
          categoryId: task.categoryId,
          priority: task.priority || 'MEDIUM',
          status: 'TODO',
          eisenhowerQuadrant: task.eisenhowerQuadrant || 'SCHEDULE',
          startTime: formatOffset(newStart),
          endTime: formatOffset(newEnd),
          estimatedDurationMinutes: task.estimatedDurationMinutes,
          colorCode: task.colorOverride,
          workspaceId: task.workspaceId ?? activeWorkspaceId,
        });
        createdCount++;
      }

      onClose();
      if (createdCount > 0) {
        onShowToast?.(translateToast(`Đã nhân bản "${task.title}" sang ${createdCount} tuần tiếp theo.`, `Duplicated "${task.title}" in ${createdCount} upcoming ${createdCount === 1 ? "week" : "weeks"}.`));
        if (firstTargetDate && onJumpToDate) {
          onJumpToDate(firstTargetDate);
        }
      } else {
        onShowToast?.(translateToast(`Các tuần tiếp theo đã có sẵn lịch "${task.title}".`, `"${task.title}" is already scheduled in the upcoming weeks.`));
      }
      await onReload?.();
    } catch {
      onShowToast?.(translateToast('Không thể nhân bản lịch trình lúc này.', 'Could not duplicate the schedule right now.'));
    } finally {
      setIsDuplicating(false);
    }
  };

  const executeDuplicateDaily = async (daysCount: number) => {
    if (daysCount < 1 || isDuplicating) return;
    setIsDuplicating(true);
    try {
      const startBase = new Date(task.startTime);
      const endBase = new Date(task.endTime);
      let createdCount = 0;

      for (let d = 1; d <= daysCount; d++) {
        const newStart = new Date(startBase);
        newStart.setDate(startBase.getDate() + d);
        const newEnd = new Date(endBase);
        newEnd.setDate(endBase.getDate() + d);

        const isAlreadyScheduled = timeBlocks.some((existing) => {
          const existingStart = new Date(existing.startTime).getTime();
          return (
            Math.abs(existingStart - newStart.getTime()) < 60000 &&
            existing.title.trim().toLowerCase() === task.title.trim().toLowerCase()
          );
        });
        if (isAlreadyScheduled) continue;

        await taskService.createTask({
          title: task.title,
          description: task.description || task.note,
          note: task.note || task.description,
          categoryType: task.categoryType || 'WORK',
          categoryId: task.categoryId,
          priority: task.priority || 'MEDIUM',
          status: 'TODO',
          eisenhowerQuadrant: task.eisenhowerQuadrant || 'SCHEDULE',
          startTime: formatOffset(newStart),
          endTime: formatOffset(newEnd),
          estimatedDurationMinutes: task.estimatedDurationMinutes,
          colorCode: task.colorOverride,
          workspaceId: task.workspaceId ?? activeWorkspaceId,
        });
        createdCount++;
      }

      onClose();
      if (createdCount > 0) {
        onShowToast?.(translateToast(`Đã nhân bản "${task.title}" cho ${createdCount} ngày tiếp theo.`, `Duplicated "${task.title}" on ${createdCount} upcoming ${createdCount === 1 ? "day" : "days"}.`));
      } else {
        onShowToast?.(translateToast(`Các ngày tiếp theo đã có sẵn lịch "${task.title}".`, `"${task.title}" is already scheduled on the upcoming days.`));
      }
      await onReload?.();
    } catch {
      onShowToast?.(translateToast('Không thể nhân bản lịch trình lúc này.', 'Could not duplicate the schedule right now.'));
    } finally {
      setIsDuplicating(false);
    }
  };

  const popWidth = 288;
  const popHeight = 330;
  const canOpenRight = anchorRect.right + popWidth + 16 <= window.innerWidth;
  const left = canOpenRight
    ? anchorRect.right + 10
    : Math.max(10, anchorRect.left - popWidth - 10);
  const top = Math.max(10, Math.min(anchorRect.top - 12, window.innerHeight - popHeight - 12));

  const sortedDaysKey = [...selectedDaysOfWeek].sort((a, b) => a - b).join(',');

  return (
    <div
      className="duplicate-popover-flyout"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      style={{
        position: 'fixed',
        top,
        left,
        width: popWidth,
        zIndex: 100020,
        animation: `${isClosing ? 'popoverFadeOut' : 'popoverFadeIn'} 0.16s cubic-bezier(0.16, 1, 0.3, 1) forwards`,
        pointerEvents: isClosing ? 'none' : 'auto',
      }}
    >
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
            onClose();
          }}
          title={tr('Đóng', 'Close')}
        >
          <X size={14} />
        </button>
      </div>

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

      {duplicateMode === 'days' ? (
        <div className="dup-pop-section">
          <div className="dup-pop-field">
            <div className="dup-pop-label">{tr('Danh mục', 'Category')}</div>
            <div className="dup-cat-list">
              {(categories && categories.length > 0
                ? categories.slice(0, 5)
                : [
                    { id: 2, name: tr('Công việc', 'Work'), type: 'WORK' as const, colorCode: '#74678D' },
                    { id: 1, name: tr('Học tập', 'Study'), type: 'STUDY' as const, colorCode: '#527CA0' },
                    { id: 3, name: tr('Sức khỏe', 'Health'), type: 'HEALTH' as const, colorCode: '#4F806B' },
                    { id: 4, name: tr('Giải trí', 'Entertainment'), type: 'ENTERTAINMENT' as const, colorCode: '#A47743' },
                  ]
              ).map((cat: any) => {
                const catType = cat.type || cat.categoryType || cat.name;
                const isCatActive = duplicateCategoryType === catType || duplicateCategoryType === cat.name;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    className={`dup-cat-chip${isCatActive ? ' is-active' : ''}`}
                    style={{ '--chip-color': cat.colorCode } as CSSProperties}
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

          <div className="dup-pop-field">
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
                >
                  {tr('T2–T6', 'Mon–Fri')}
                </button>
              </div>
            </div>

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

          <button
            type="button"
            className="dup-submit-btn"
            disabled={isDuplicating || selectedDaysOfWeek.length === 0}
            onClick={(e) => {
              e.stopPropagation();
              void executeDuplicateByDays();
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
                  void executeDuplicateWeekly(item.weeks);
                }}
                disabled={isDuplicating}
                className="duplicate-popover-item"
              >
                <span className="duplicate-popover-item-title">+ {item.label}</span>
                <span className="duplicate-popover-item-desc">{item.desc}</span>
              </button>
            ))}
          </div>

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
                  void executeDuplicateWeekly(customUnitsCount);
                }
              }}
              className="dup-custom-input"
            />
            <span style={{ fontSize: '0.73rem', color: 'var(--text-3)', fontWeight: 500, flex: 1 }}>{tr('tuần sau', customUnitsCount === 1 ? 'week ahead' : 'weeks ahead')}</span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void executeDuplicateWeekly(customUnitsCount);
              }}
              disabled={isDuplicating}
              className="dup-custom-add-btn"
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
                void executeDuplicateDaily(item.days);
              }}
              disabled={isDuplicating}
              className="duplicate-popover-item"
            >
              <span className="duplicate-popover-item-title">{item.label}</span>
              <span className="duplicate-popover-item-desc">{item.desc}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
