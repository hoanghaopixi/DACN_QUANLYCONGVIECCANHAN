import { useLanguage } from '../i18n/LanguageContext';
import { localizeBuiltInCategory } from '../i18n/locale';
import { useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  CheckCircle2, Circle, Clock, Plus, Search, Edit3, Trash2,
  CheckSquare, Flame, List, LayoutGrid, X, MapPin, ArrowUp, ArrowDown
} from 'lucide-react';
import { TimeBlock, Category, EisenhowerQuadrant } from '../types';
import { matchesSearch } from '../utils/vietnameseSearch';
import { formatDateDDMMYYYY } from '../utils/dateTimeFormat';
import { buildByIdMap, buildCategoryLookupMaps, resolveCategoryFromMaps } from '../utils/lookupMaps';
import ConfirmModal from './ConfirmModal';
import EisenhowerMatrix from './EisenhowerMatrix';
import HoverSelect from './HoverSelect';
import PrivacyCalloutPopover from './PrivacyCalloutPopover';
import EyeLockIcon from './EyeLockIcon';
import './TasksView.css';

interface TasksViewProps {
  tasks: (TimeBlock & { isRecurring?: boolean; subtext?: string; colorOverride?: string; priority?: string })[];
  categories: Category[];
  isPrivacyUnlocked?: boolean;
  unlockedScheduleIds?: Set<number>;
  onUnlockSingle?: (id: number) => void;
  onAddTask: () => void;
  onAddQuadrantTask?: (quadrant: EisenhowerQuadrant) => void;
  onEditTask: (task: TimeBlock) => void;
  onDeleteTask: (id: number) => void;
  onToggleStatus: (task: TimeBlock) => void;
  onShowToast?: (msg: string) => void;
  onReload?: () => void;
}

export default function TasksView({
  tasks,
  categories,
  isPrivacyUnlocked = false,
  unlockedScheduleIds,
  onUnlockSingle,
  onAddTask,
  onAddQuadrantTask,
  onEditTask,
  onDeleteTask,
  onToggleStatus,
  onShowToast,
  onReload,
}: TasksViewProps) {
  const { isEnglish } = useLanguage();
  const tr = (vi: string, en: string) => isEnglish ? en : vi;
  const [lockedTaskUnlock, setLockedTaskUnlock] = useState<{ id: number; rect: DOMRect } | null>(null);
  const isTaskCurrentlyLocked = (task: TimeBlock) =>
    Boolean(task.isLocked && !isPrivacyUnlocked && !unlockedScheduleIds?.has(task.id));
  const [viewLayout, setViewLayout] = useState<'LIST' | 'EISENHOWER'>('LIST');
  const [isLayoutTransitioning, setIsLayoutTransitioning] = useState(false);
  const layoutStageRef = useRef<HTMLDivElement | null>(null);
  const [taskToDelete, setTaskToDelete] = useState<TimeBlock | null>(null);
  const [search, setSearch] = useState('');
  const [statusTab, setStatusTab] = useState<'ALL' | 'TODO' | 'IN_PROGRESS' | 'OVERDUE' | 'COMPLETED' | 'HABITS'>('ALL');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [selectedPriority, setSelectedPriority] = useState<string>('ALL');
  const [timeSortOrder, setTimeSortOrder] = useState<'asc' | 'desc'>('desc');

  const handleViewLayoutChange = (nextLayout: 'LIST' | 'EISENHOWER') => {
    if (nextLayout === viewLayout || isLayoutTransitioning) return;

    const stage = layoutStageRef.current;
    if (!stage?.animate) {
      setViewLayout(nextLayout);
      return;
    }

    setIsLayoutTransitioning(true);
    stage.getAnimations().forEach((animation) => animation.cancel());
    const exitAnimation = stage.animate(
      [
        { opacity: 1, transform: 'translateY(0) scale(1)' },
        { opacity: 0, transform: 'translateY(6px) scale(0.985)' },
      ],
      { duration: 150, easing: 'cubic-bezier(.4, 0, .8, .3)', fill: 'forwards' },
    );

    exitAnimation.onfinish = () => {
      flushSync(() => setViewLayout(nextLayout));
      requestAnimationFrame(() => {
        const updatedStage = layoutStageRef.current;
        if (!updatedStage) {
          setIsLayoutTransitioning(false);
          return;
        }
        const enterAnimation = updatedStage.animate(
          [
            { opacity: 0, transform: 'translateY(8px) scale(0.985)' },
            { opacity: 1, transform: 'none' },
          ],
          { duration: 240, easing: 'cubic-bezier(.18, .72, .24, 1)', fill: 'backwards' },
        );
        enterAnimation.onfinish = () => {
          exitAnimation.cancel();
          enterAnimation.cancel();
          setIsLayoutTransitioning(false);
        };
      });
    };
  };

  const isTaskPast = (t: TimeBlock) => {
    if (t.status === 'COMPLETED') return false;
    if (t.status === 'OVERDUE') return true;
    const end = t.endTime ? new Date(t.endTime).getTime() : new Date(t.startTime).getTime();
    return end < Date.now();
  };

  const getTimeValue = (t: TimeBlock) => {
    if (t.startTime) {
      const ms = new Date(t.startTime).getTime();
      if (!isNaN(ms)) return ms;
    }
    if (t.endTime) {
      const ms = new Date(t.endTime).getTime();
      if (!isNaN(ms)) return ms;
    }
    return 0;
  };

  // Stats
  const totalCount = tasks.length;
  const completedCount = tasks.filter((t) => t.status === 'COMPLETED').length;
  const pastCount = tasks.filter((t) => isTaskPast(t)).length;
  const todoCount = tasks.filter((t) => t.status !== 'COMPLETED' && !isTaskPast(t)).length;
  const habitCount = tasks.filter((t) => t.isRecurring || (t.streakCount || 0) >= 2).length;

  // Category filter chips keyed by unique category ID so custom categories never collide
  const categoryOptions = categories.map((c) => ({
    id: String(c.id),
    type: c.type,
    name: c.name,
    colorCode: c.colorCode,
  }));

  // Chỉ mục HashMap O(1) cho danh mục và công việc theo id
  const categoryMaps = useMemo(() => buildCategoryLookupMaps(categories), [categories]);
  const tasksById = useMemo(() => buildByIdMap(tasks), [tasks]);
  const selectedCategoryObj = selectedCategory !== 'ALL'
    ? categoryMaps.byId.get(Number(selectedCategory))
    : undefined;

  // Filtered tasks
  const filteredTasks = tasks.filter((t) => {
    if (statusTab === 'TODO') {
      if (t.status === 'COMPLETED' || isTaskPast(t)) return false;
    } else if (statusTab === 'IN_PROGRESS') {
      if (t.status !== 'IN_PROGRESS' || isTaskPast(t)) return false;
    } else if (statusTab === 'OVERDUE') {
      if (!isTaskPast(t)) return false;
    } else if (statusTab === 'COMPLETED') {
      if (t.status !== 'COMPLETED') return false;
    } else if (statusTab === 'HABITS') {
      if (!t.isRecurring && (t.streakCount || 0) < 2) return false;
    }
    if (selectedCategory !== 'ALL') {
      if (selectedCategoryObj) {
        if (t.categoryId != null) {
          if (Number(t.categoryId) !== Number(selectedCategoryObj.id)) return false;
        } else if (t.categoryType !== selectedCategoryObj.type) {
          return false;
        }
      } else if (t.categoryType !== selectedCategory) {
        return false;
      }
    }
    if (selectedPriority !== 'ALL' && t.priority !== selectedPriority) return false;
    if (
      search.trim()
      && !matchesSearch(t.title, search)
      && !matchesSearch(t.description, search)
      && !matchesSearch(t.note, search)
    ) {
      return false;
    }
    return true;
  });

  // Sort: incomplete first, then by scheduled time (A-Z ascending or Z-A descending)
  const sortedTasks = [...filteredTasks].sort((a, b) => {
    const aCompleted = a.status === 'COMPLETED';
    const bCompleted = b.status === 'COMPLETED';
    if (aCompleted !== bCompleted) return aCompleted ? 1 : -1;
    const timeA = getTimeValue(a);
    const timeB = getTimeValue(b);
    if (timeA !== timeB) {
      return timeSortOrder === 'asc' ? timeA - timeB : timeB - timeA;
    }
    return timeSortOrder === 'asc' ? a.id - b.id : b.id - a.id;
  });

  const hasActiveFilters =
    statusTab !== 'ALL' || selectedCategory !== 'ALL' || selectedPriority !== 'ALL' || search.trim() !== '';

  const resetFilters = () => {
    setStatusTab('ALL');
    setSelectedCategory('ALL');
    setSelectedPriority('ALL');
    setSearch('');
  };

  const getPriorityMeta = (p?: string) => {
    switch (p) {
      case 'URGENT':
        return { label: tr("Khẩn cấp", "Urgent"), cls: 'tv-prio-urgent' };
      case 'HIGH':
        return { label: tr("Cao", "High"), cls: 'tv-prio-high' };
      case 'LOW':
        return { label: tr("Thấp", "Low"), cls: 'tv-prio-low' };
      case 'MEDIUM':
      default:
        return { label: tr("Trung bình", "Medium"), cls: 'tv-prio-medium' };
    }
  };

  const getQuadrantMeta = (q?: string) => {
    switch (q) {
      case 'DO_FIRST':
        return { label: tr("Q1 · Làm ngay", "Q1 · Do first"), cls: 'tv-quad-q1' };
      case 'DELEGATE':
        return { label: tr("Q3 · Xử lý nhanh", "Q3 · Delegate"), cls: 'tv-quad-q3' };
      case 'DONT_DO':
        return { label: tr("Q4 · Cắt giảm", "Q4 · Drop"), cls: 'tv-quad-q4' };
      case 'SCHEDULE':
      default:
        return { label: tr("Q2 · Lên lịch", "Q2 · Schedule"), cls: 'tv-quad-q2' };
    }
  };

  const getCategoryMeta = (task: TimeBlock) => {
    const found = resolveCategoryFromMaps(categoryMaps, {
      categoryId: task.categoryId,
      subtextOrName: task.subtext,
      categoryType: task.categoryType,
    });
    return found || { name: tr("Công việc", "Work"), colorCode: task.colorOverride || '#426C67' };
  };

  const formatDateTimeDetails = (startStr?: string, endStr?: string) => {
    if (!startStr) {
      return { dateText: tr("Chưa đặt lịch", "Not scheduled"), timeText: '', fullText: tr("Chưa đặt lịch", "Not scheduled") };
    }
    const s = new Date(startStr);
    if (isNaN(s.getTime())) {
      return { dateText: tr("Chưa đặt lịch", "Not scheduled"), timeText: '', fullText: tr("Chưa đặt lịch", "Not scheduled") };
    }
    const dayNames = ['CN', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
    const dateText = isEnglish
      ? s.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
      : `${dayNames[s.getDay()]}, ${formatDateDDMMYYYY(s)}`;

    const startTimeText = `${s.getHours().toString().padStart(2, '0')}:${s.getMinutes().toString().padStart(2, '0')}`;
    let timeText = startTimeText;
    if (endStr) {
      const e = new Date(endStr);
      if (!isNaN(e.getTime())) {
        const endTimeText = `${e.getHours().toString().padStart(2, '0')}:${e.getMinutes().toString().padStart(2, '0')}`;
        timeText = `${startTimeText} – ${endTimeText}`;
      }
    }

    return {
      dateText,
      timeText,
      fullText: `${dateText} · ${timeText}`,
    };
  };

  const completedInViewCount = sortedTasks.filter((t) => t.status === 'COMPLETED').length;

  return (
    <div className={`tv-page${viewLayout === 'EISENHOWER' ? ' is-eisenhower' : ''}`}>
      {/* ── Unified Page Header ── */}
      <header className="tv-header">
        <div className="tv-heading-group">
          <h1 className="tv-title">{tr("Danh sách công việc", "Task list")}</h1>
          <p className="tv-subtitle">
            {totalCount === 0
              ? tr("Chưa có công việc nào trong không gian hiện tại.", "No tasks in the current workspace.")
              : tr(`${totalCount} công việc · ${completedCount} đã hoàn thành${pastCount > 0 ? ` · ${pastCount} cần xử lý sớm` : ''}`, `${totalCount} ${totalCount === 1 ? 'task' : 'tasks'} · ${completedCount} completed${pastCount > 0 ? ` · ${pastCount} need attention` : ''}`)}
          </p>
        </div>

        <div className="tv-header-actions">
          <div className="tv-segmented" role="tablist" aria-label={tr("Chế độ hiển thị công việc", "Task view mode")}>
            <button
              type="button"
              role="tab"
              aria-selected={viewLayout === 'LIST'}
              className={`tv-segmented-btn${viewLayout === 'LIST' ? ' is-active' : ''}`}
              onClick={() => handleViewLayoutChange('LIST')}
            >
              <List size={15} />
              <span>{tr("Danh sách", "List")}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewLayout === 'EISENHOWER'}
              className={`tv-segmented-btn${viewLayout === 'EISENHOWER' ? ' is-active' : ''}`}
              onClick={() => handleViewLayoutChange('EISENHOWER')}
            >
              <LayoutGrid size={15} />
              <span>{tr("Ma trận Eisenhower", "Eisenhower matrix")}</span>
            </button>
          </div>

          <button type="button" className="tv-primary-btn" onClick={onAddTask}>
            <Plus size={16} />
            <span>{tr("Thêm công việc", "Add task")}</span>
          </button>
        </div>
      </header>

      {/* ── Stage ── */}
      <div ref={layoutStageRef} className="tv-stage">
        {viewLayout === 'EISENHOWER' ? (
          <div className="tv-eisenhower-host">
            <EisenhowerMatrix
              tasks={tasks.map((t) =>
                isTaskCurrentlyLocked(t)
                  ? {
                      ...t,
                      title: tr("Lịch trình đã khóa", "Locked schedule"),
                      description: undefined,
                      note: undefined,
                      locationName: undefined,
                      mapUrl: undefined,
                    }
                  : t
              )}
              categories={categories}
              lockedTaskIds={new Set(tasks.filter(isTaskCurrentlyLocked).map((t) => t.id))}
              showHeader={false}
              onAddTask={(quadrant) => {
                if (onAddQuadrantTask) {
                  onAddQuadrantTask(quadrant);
                } else {
                  onAddTask();
                }
              }}
              onEditTask={(task) => {
                const original = tasksById.get(task.id) || task;
                if (isTaskCurrentlyLocked(original)) {
                  onShowToast?.(tr("Vui lòng mở khóa lịch trình trước khi chỉnh sửa.", "Unlock the schedule before editing."));
                  return;
                }
                onEditTask(original);
              }}
              onToggleStatus={(task) => {
                const original = tasksById.get(task.id) || task;
                if (isTaskCurrentlyLocked(original)) {
                  onShowToast?.(tr("Vui lòng mở khóa lịch trình trước khi chỉnh sửa.", "Unlock the schedule before editing."));
                  return;
                }
                onToggleStatus(original);
              }}
              onShowToast={onShowToast || (() => {})}
              onReload={onReload || (() => {})}
            />
          </div>
        ) : (
          <>
            {/* ── 5 KPI Status Filters ── */}
            <div className="tv-kpi-strip" role="tablist" aria-label={tr("Lọc theo trạng thái", "Filter by status")}>
              {([
                { id: 'ALL' as const, label: tr("Tất cả công việc", "All tasks"), value: totalCount, tone: 'tone-all' },
                { id: 'TODO' as const, label: tr("Đang thực hiện", "Active tasks"), value: todoCount, tone: 'tone-todo' },
                { id: 'OVERDUE' as const, label: tr("Quá hạn", "Overdue"), value: pastCount, tone: 'tone-overdue' },
                { id: 'COMPLETED' as const, label: tr("Hoàn thành", "Completed"), value: completedCount, tone: 'tone-completed' },
                { id: 'HABITS' as const, label: tr("Thói quen & chuỗi", "Habits and streaks"), value: habitCount, tone: 'tone-habits' },
              ]).map((kpi) => (
                <button
                  key={kpi.id}
                  type="button"
                  role="tab"
                  aria-selected={statusTab === kpi.id}
                  className={`tv-kpi-card ${kpi.tone}${statusTab === kpi.id ? ' is-active' : ''}`}
                  onClick={() => setStatusTab(kpi.id)}
                >
                  <div className="tv-kpi-top">
                    <span className="tv-kpi-label">{kpi.label}</span>
                    <span className="tv-kpi-dot" aria-hidden="true" />
                  </div>
                  <div className="tv-kpi-value">{kpi.value}</div>
                </button>
              ))}
            </div>

            {/* ── Search, Category & Priority Toolbar ── */}
            <div className="tv-toolbar">
              <div className="tv-toolbar-left">
                <div className="tv-search-box">
                  <Search size={15} className="tv-search-icon" />
                  <input
                    type="text"
                    className="tv-search-input"
                    placeholder={tr("Tìm theo tên hoặc ghi chú...", "Search by name or note...")}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  {search && (
                    <button
                      type="button"
                      className="tv-search-clear"
                      onClick={() => setSearch('')}
                      aria-label={tr("Xóa từ khóa tìm kiếm", "Clear search")}
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>

                <div className="tv-cat-chips" role="group" aria-label={tr("Lọc theo nhóm", "Filter by category")}>
                  <button
                    type="button"
                    className={`tv-cat-chip${selectedCategory === 'ALL' ? ' is-active' : ''}`}
                    onClick={() => setSelectedCategory('ALL')}
                  >
                    {tr("Tất cả nhóm", "All categories")}
                  </button>
                  {categoryOptions.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      className={`tv-cat-chip${selectedCategory === cat.id ? ' is-active' : ''}`}
                      onClick={() => setSelectedCategory(cat.id)}
                    >
                      <span className="tv-cat-chip-dot" style={{ background: cat.colorCode }} />
                      <span>{localizeBuiltInCategory(cat.name, isEnglish)}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="tv-toolbar-right">
                <span className="tv-result-count">{tr(`${sortedTasks.length} kết quả`, `${sortedTasks.length} ${sortedTasks.length === 1 ? 'result' : 'results'}`)}</span>
                {hasActiveFilters && (
                  <button type="button" className="tv-reset-btn" onClick={resetFilters}>
                    {tr("Đặt lại", "Reset")}
                  </button>
                )}
                <HoverSelect
                  aria-label={tr("Lọc theo mức ưu tiên", "Filter by priority")}
                  value={selectedPriority}
                  onChange={(e) => setSelectedPriority(e.target.value)}
                  className="tv-priority-select"
                >
                  <option value="ALL">{tr("Tất cả ưu tiên", "All priorities")}</option>
                  <option value="URGENT">{tr("Khẩn cấp", "Urgent")}</option>
                  <option value="HIGH">{tr("Cao", "High")}</option>
                  <option value="MEDIUM">{tr("Trung bình", "Medium")}</option>
                  <option value="LOW">{tr("Thấp", "Low")}</option>
                </HoverSelect>
              </div>
            </div>

            {/* ── Task Table ── */}
            {sortedTasks.length === 0 ? (
              <div className="tv-empty-state">
                <div className="tv-empty-icon">
                  <CheckSquare size={22} />
                </div>
                <div className="tv-empty-title">{tr("Không có công việc nào phù hợp", "No matching tasks")}</div>
                <p className="tv-empty-sub">
                  {hasActiveFilters
                    ? tr("Hãy thử điều chỉnh bộ lọc hoặc từ khóa tìm kiếm.", "Try changing your filters or search terms.")
                    : tr("Bắt đầu bằng cách thêm công việc mới vào lịch của bạn.", "Start by adding a task to your schedule.")}
                </p>
              </div>
            ) : (
              <div className="tv-table-card" role="table" aria-label={tr("Bảng công việc", "Task table")}>
                <div className="tv-table-head" role="row">
                  <span aria-hidden="true" />
                  <span role="columnheader">{tr("Công việc", "Task")}</span>
                  <span role="columnheader" aria-sort={timeSortOrder === 'asc' ? 'ascending' : 'descending'}>
                    <button
                      type="button"
                      className="tv-th-sort-btn"
                      onClick={() => setTimeSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
                      title={
                        timeSortOrder === 'asc'
                          ? tr('Thời gian: tăng dần (A → Z) — Bấm để đảo chiều Z → A', 'Time: ascending (oldest first) — Click to sort descending')
                          : tr('Thời gian: giảm dần (Z → A) — Bấm để đảo chiều A → Z', 'Time: descending (newest first) — Click to sort ascending')
                      }
                      aria-label={
                        timeSortOrder === 'asc'
                          ? tr('Sắp xếp thời gian giảm dần (Z đến A)', 'Sort time descending')
                          : tr('Sắp xếp thời gian tăng dần (A đến Z)', 'Sort time ascending')
                      }
                    >
                      <span>{tr("Thời gian", "Time")}</span>
                      <span className="tv-sort-arrows" aria-hidden="true">
                        <ArrowUp size={11} className={`tv-sort-arrow${timeSortOrder === 'asc' ? ' is-active' : ''}`} />
                        <ArrowDown size={11} className={`tv-sort-arrow${timeSortOrder === 'desc' ? ' is-active' : ''}`} />
                      </span>
                    </button>
                  </span>
                  <span role="columnheader" className="tv-th-center">{tr("Nhóm", "Category")}</span>
                  <span role="columnheader" className="tv-th-center">{tr("Ưu tiên", "Priority")}</span>
                  <span role="columnheader" className="tv-th-center">{tr("Ma trận", "Quadrant")}</span>
                  <span role="columnheader" className="tv-th-center">{tr("Trạng thái", "Status")}</span>
                  <span role="columnheader" className="tv-th-center">{tr("Thao tác", "Actions")}</span>
                </div>

                {sortedTasks.map((task, index) => {
                  const cat = getCategoryMeta(task);
                  const prio = getPriorityMeta(task.priority);
                  const quad = getQuadrantMeta(task.eisenhowerQuadrant);
                  const isLocked = isTaskCurrentlyLocked(task);
                  const isCompleted = task.status === 'COMPLETED';
                  const isPast = isTaskPast(task);
                  const isFirstCompleted =
                    isCompleted && index > 0 && sortedTasks[index - 1].status !== 'COMPLETED';
                  const dt = formatDateTimeDetails(task.startTime, task.endTime);

                  return (
                    <div key={task.id} className="tv-row-wrapper">
                      {isFirstCompleted && (
                        <div className="tv-completed-divider">
                          <span>{tr(`Đã hoàn thành (${completedInViewCount})`, `Completed (${completedInViewCount})`)}</span>
                        </div>
                      )}

                      <div className={`tv-row${isCompleted ? ' is-completed' : ''}`} role="row">
                        <button
                          type="button"
                          className={`tv-check-btn${isCompleted ? ' is-completed' : ''}`}
                          onClick={(e) => {
                            if (isLocked) {
                              setLockedTaskUnlock({ id: task.id, rect: e.currentTarget.getBoundingClientRect() });
                              return;
                            }
                            onToggleStatus(task);
                          }}
                          title={isLocked ? tr("Nhấp để mở khóa", "Click to unlock") : isCompleted ? tr("Đánh dấu chưa hoàn thành", "Mark as incomplete") : tr("Đánh dấu hoàn thành", "Mark as complete")}
                          aria-label={isLocked ? tr("Mở khóa lịch trình", "Unlock schedule") : isCompleted ? tr("Đánh dấu chưa hoàn thành", "Mark as incomplete") : tr("Đánh dấu hoàn thành", "Mark as complete")}
                        >
                          {isCompleted ? <CheckCircle2 size={19} /> : <Circle size={19} />}
                        </button>

                        <div className="tv-title-cell">
                          <div
                            className={`tv-task-title${isCompleted ? ' is-completed' : ''}`}
                            style={isLocked ? { display: 'inline-flex', alignItems: 'center', gap: 6, color: '#EF4444' } : undefined}
                            title={isLocked ? tr("Nhấp để nhập mật khẩu mở khóa", "Click to enter the unlock password") : task.title}
                            onClick={(e) => {
                              if (isLocked) {
                                setLockedTaskUnlock({ id: task.id, rect: e.currentTarget.getBoundingClientRect() });
                                return;
                              }
                              onEditTask(task);
                            }}
                          >
                            {isLocked && <EyeLockIcon locked size={13} color="#EF4444" />}
                            <span>{isLocked ? tr("Lịch trình đã khóa", "Locked schedule") : task.title}</span>
                          </div>
                          {!isLocked && task.note && (
                            <div className="tv-task-note" title={task.note}>
                              {task.note}
                            </div>
                          )}
                          {!isLocked && (task.subtasksCount || task.isRecurring || (task.streakCount || 0) >= 2 || task.locationName) && (
                            <div className="tv-meta-row">
                              {task.subtasksCount ? (
                                <span className="tv-meta-chip">
                                  <CheckSquare size={11} />
                                  {tr(`${task.completedSubtasksCount || 0}/${task.subtasksCount} việc con`, `${task.completedSubtasksCount || 0}/${task.subtasksCount} ${task.subtasksCount === 1 ? 'subtask' : 'subtasks'}`)}
                                </span>
                              ) : null}
                              {((task.streakCount || 0) >= 2 || task.isRecurring) && (
                                <span
                                  className="tv-meta-chip is-streak"
                                  title={tr("Chuỗi ngày liên tiếp (tự động gom các công việc tên tương đồng, chấp nhận khác vài ký tự và có/không có địa điểm)", "Consecutive days (similar task names are grouped, ignoring minor differences and location)")}
                                >
                                  <Flame size={11} fill="currentColor" />
                                  {(task.streakCount || 0) > 0 ? tr(`${task.streakCount} ngày chuỗi`, `${task.streakCount}-day streak`) : tr("Lặp lại", "Repeats")}
                                </span>
                              )}
                              {task.locationName && (
                                <span className="tv-meta-chip" title={task.locationName}>
                                  <MapPin size={11} />
                                  {task.locationName}
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="tv-time-cell" title={dt.fullText}>
                          <span className={`tv-time-day${isPast ? ' is-overdue' : ''}`}>
                            {dt.dateText}
                          </span>
                          {dt.timeText && (
                            <span className="tv-time-range">
                              <Clock size={11} />
                              {dt.timeText}
                            </span>
                          )}
                        </div>

                        <div className="tv-cell-center">
                          <span
                            className="tv-pill"
                            style={{
                              background: `color-mix(in srgb, ${cat.colorCode} 14%, transparent)`,
                              color: cat.colorCode,
                            }}
                            title={localizeBuiltInCategory(cat.name, isEnglish)}
                          >
                            <span className="tv-pill-dot" style={{ background: cat.colorCode }} />
                            <span>{localizeBuiltInCategory(cat.name, isEnglish)}</span>
                          </span>
                        </div>

                        <div className="tv-cell-center">
                          <span className={`tv-pill ${prio.cls}`}>{prio.label}</span>
                        </div>

                        <div className="tv-cell-center">
                          <span className={`tv-pill ${quad.cls}`} title={quad.label}>
                            {quad.label}
                          </span>
                        </div>

                        <div className="tv-cell-center">
                          <span
                            className={`tv-pill ${
                              isCompleted
                                ? 'tv-status-completed'
                                : isPast
                                ? 'tv-status-overdue'
                                : task.status === 'IN_PROGRESS'
                                ? 'tv-status-in-progress'
                                : 'tv-status-todo'
                            }`}
                          >
                            {isCompleted
                              ? tr("Hoàn thành", "Completed")
                              : isPast
                              ? tr("Quá hạn", "Overdue")
                              : task.status === 'IN_PROGRESS'
                              ? tr("Đang làm", "In progress")
                              : tr("Cần làm", "To do")}
                          </span>
                        </div>

                        <div className="tv-actions-cell">
                          <button
                            type="button"
                            className="tv-icon-btn"
                            onClick={(e) => {
                              if (isLocked) {
                                setLockedTaskUnlock({ id: task.id, rect: e.currentTarget.getBoundingClientRect() });
                                return;
                              }
                              onEditTask(task);
                            }}
                            title={isLocked ? tr("Mở khóa lịch trình", "Unlock schedule") : tr("Chỉnh sửa công việc", "Edit task")}
                            aria-label={isLocked ? tr("Mở khóa lịch trình", "Unlock schedule") : tr("Chỉnh sửa công việc", "Edit task")}
                          >
                            {isLocked ? <EyeLockIcon locked size={14} color="#EF4444" /> : <Edit3 size={14} />}
                          </button>
                          <button
                            type="button"
                            className="tv-icon-btn is-danger"
                            onClick={(e) => {
                              if (isLocked) {
                                setLockedTaskUnlock({ id: task.id, rect: e.currentTarget.getBoundingClientRect() });
                                return;
                              }
                              setTaskToDelete(task);
                            }}
                            title={isLocked ? tr("Mở khóa trước khi xóa", "Unlock before deleting") : tr("Xóa công việc", "Delete task")}
                            aria-label={tr("Xóa công việc", "Delete task")}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      {/* Confirm Delete Task Modal */}
      <ConfirmModal
        isOpen={taskToDelete !== null}
        title={tr("Xóa công việc", "Delete task")}
        message={tr(`Bạn có chắc chắn muốn xóa công việc "${taskToDelete?.title}" khỏi lịch không?`, `Are you sure you want to remove "${taskToDelete?.title}" from the schedule?`)}
        confirmText={tr("Xóa công việc", "Delete task")}
        cancelText={tr("Hủy bỏ", "Cancel")}
        onConfirm={() => {
          if (taskToDelete) {
            onDeleteTask(taskToDelete.id);
            setTaskToDelete(null);
          }
        }}
        onCancel={() => setTaskToDelete(null)}
      />

      <PrivacyCalloutPopover
        isOpen={lockedTaskUnlock !== null}
        title={tr("Vui lòng nhập mật khẩu để mở khóa lịch trình này!", "Enter your password to unlock this schedule.")}
        targetRect={lockedTaskUnlock?.rect ?? null}
        onClose={() => setLockedTaskUnlock(null)}
        onSuccess={() => {
          const id = lockedTaskUnlock?.id;
          setLockedTaskUnlock(null);
          if (id !== undefined) onUnlockSingle?.(id);
        }}
      />
    </div>
  );
}
