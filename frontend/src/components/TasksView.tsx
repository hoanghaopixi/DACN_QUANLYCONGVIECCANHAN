import { useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  CheckCircle2, Circle, Clock, Plus, Search, Edit3, Trash2,
  CheckSquare, Flame, List, LayoutGrid, X, MapPin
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

  // Sort: incomplete first chronologically, then completed chronologically
  const sortedTasks = [...filteredTasks].sort((a, b) => {
    const aCompleted = a.status === 'COMPLETED';
    const bCompleted = b.status === 'COMPLETED';
    if (aCompleted !== bCompleted) return aCompleted ? 1 : -1;
    const timeA = getTimeValue(a);
    const timeB = getTimeValue(b);
    if (timeA !== timeB) return timeA - timeB;
    return a.id - b.id;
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
        return { label: 'Khẩn cấp', cls: 'tv-prio-urgent' };
      case 'HIGH':
        return { label: 'Cao', cls: 'tv-prio-high' };
      case 'LOW':
        return { label: 'Thấp', cls: 'tv-prio-low' };
      case 'MEDIUM':
      default:
        return { label: 'Trung bình', cls: 'tv-prio-medium' };
    }
  };

  const getQuadrantMeta = (q?: string) => {
    switch (q) {
      case 'DO_FIRST':
        return { label: 'Q1 · Làm ngay', cls: 'tv-quad-q1' };
      case 'DELEGATE':
        return { label: 'Q3 · Xử lý nhanh', cls: 'tv-quad-q3' };
      case 'DONT_DO':
        return { label: 'Q4 · Cắt giảm', cls: 'tv-quad-q4' };
      case 'SCHEDULE':
      default:
        return { label: 'Q2 · Lên lịch', cls: 'tv-quad-q2' };
    }
  };

  const getCategoryMeta = (task: TimeBlock) => {
    const found = resolveCategoryFromMaps(categoryMaps, {
      categoryId: task.categoryId,
      subtextOrName: task.subtext,
      categoryType: task.categoryType,
    });
    return found || { name: 'Công việc', colorCode: task.colorOverride || '#426C67' };
  };

  const formatDateTimeDetails = (startStr?: string, endStr?: string) => {
    if (!startStr) {
      return { dateText: 'Chưa đặt lịch', timeText: '', fullText: 'Chưa đặt lịch' };
    }
    const s = new Date(startStr);
    if (isNaN(s.getTime())) {
      return { dateText: 'Chưa đặt lịch', timeText: '', fullText: 'Chưa đặt lịch' };
    }
    const dayNames = ['CN', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
    const dateText = `${dayNames[s.getDay()]}, ${formatDateDDMMYYYY(s)}`;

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
          <h1 className="tv-title">Danh sách công việc</h1>
          <p className="tv-subtitle">
            {totalCount === 0
              ? 'Chưa có công việc nào trong không gian hiện tại.'
              : `${totalCount} công việc · ${completedCount} đã hoàn thành${pastCount > 0 ? ` · ${pastCount} cần xử lý sớm` : ''}`}
          </p>
        </div>

        <div className="tv-header-actions">
          <div className="tv-segmented" role="tablist" aria-label="Chế độ hiển thị công việc">
            <button
              type="button"
              role="tab"
              aria-selected={viewLayout === 'LIST'}
              className={`tv-segmented-btn${viewLayout === 'LIST' ? ' is-active' : ''}`}
              onClick={() => handleViewLayoutChange('LIST')}
            >
              <List size={15} />
              <span>Danh sách</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewLayout === 'EISENHOWER'}
              className={`tv-segmented-btn${viewLayout === 'EISENHOWER' ? ' is-active' : ''}`}
              onClick={() => handleViewLayoutChange('EISENHOWER')}
            >
              <LayoutGrid size={15} />
              <span>Ma trận Eisenhower</span>
            </button>
          </div>

          <button type="button" className="tv-primary-btn" onClick={onAddTask}>
            <Plus size={16} />
            <span>Thêm công việc</span>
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
                      title: 'Lịch trình đã khóa',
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
                  onShowToast?.('Vui lòng mở khóa lịch trình trước khi chỉnh sửa.');
                  return;
                }
                onEditTask(original);
              }}
              onToggleStatus={(task) => {
                const original = tasksById.get(task.id) || task;
                if (isTaskCurrentlyLocked(original)) {
                  onShowToast?.('Vui lòng mở khóa lịch trình trước khi chỉnh sửa.');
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
            <div className="tv-kpi-strip" role="tablist" aria-label="Lọc theo trạng thái">
              {([
                { id: 'ALL' as const, label: 'Tất cả công việc', value: totalCount, tone: 'tone-all' },
                { id: 'TODO' as const, label: 'Đang thực hiện', value: todoCount, tone: 'tone-todo' },
                { id: 'OVERDUE' as const, label: 'Quá hạn', value: pastCount, tone: 'tone-overdue' },
                { id: 'COMPLETED' as const, label: 'Hoàn thành', value: completedCount, tone: 'tone-completed' },
                { id: 'HABITS' as const, label: 'Thói quen & chuỗi', value: habitCount, tone: 'tone-habits' },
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
                    placeholder="Tìm theo tên hoặc ghi chú..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  {search && (
                    <button
                      type="button"
                      className="tv-search-clear"
                      onClick={() => setSearch('')}
                      aria-label="Xóa từ khóa tìm kiếm"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>

                <div className="tv-cat-chips" role="group" aria-label="Lọc theo nhóm">
                  <button
                    type="button"
                    className={`tv-cat-chip${selectedCategory === 'ALL' ? ' is-active' : ''}`}
                    onClick={() => setSelectedCategory('ALL')}
                  >
                    Tất cả nhóm
                  </button>
                  {categoryOptions.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      className={`tv-cat-chip${selectedCategory === cat.id ? ' is-active' : ''}`}
                      onClick={() => setSelectedCategory(cat.id)}
                    >
                      <span className="tv-cat-chip-dot" style={{ background: cat.colorCode }} />
                      <span>{cat.name}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="tv-toolbar-right">
                <span className="tv-result-count">{sortedTasks.length} kết quả</span>
                {hasActiveFilters && (
                  <button type="button" className="tv-reset-btn" onClick={resetFilters}>
                    Đặt lại
                  </button>
                )}
                <HoverSelect
                  value={selectedPriority}
                  onChange={(e) => setSelectedPriority(e.target.value)}
                  className="tv-priority-select"
                >
                  <option value="ALL">Tất cả ưu tiên</option>
                  <option value="URGENT">Khẩn cấp</option>
                  <option value="HIGH">Cao</option>
                  <option value="MEDIUM">Trung bình</option>
                  <option value="LOW">Thấp</option>
                </HoverSelect>
              </div>
            </div>

            {/* ── Task Table ── */}
            {sortedTasks.length === 0 ? (
              <div className="tv-empty-state">
                <div className="tv-empty-icon">
                  <CheckSquare size={22} />
                </div>
                <div className="tv-empty-title">Không có công việc nào phù hợp</div>
                <p className="tv-empty-sub">
                  {hasActiveFilters
                    ? 'Hãy thử điều chỉnh bộ lọc hoặc từ khóa tìm kiếm.'
                    : 'Bắt đầu bằng cách thêm công việc mới vào lịch của bạn.'}
                </p>
              </div>
            ) : (
              <div className="tv-table-card" role="table" aria-label="Bảng công việc">
                <div className="tv-table-head" role="row">
                  <span aria-hidden="true" />
                  <span role="columnheader">Công việc</span>
                  <span role="columnheader">Thời gian</span>
                  <span role="columnheader" className="tv-th-center">Nhóm</span>
                  <span role="columnheader" className="tv-th-center">Ưu tiên</span>
                  <span role="columnheader" className="tv-th-center">Ma trận</span>
                  <span role="columnheader" className="tv-th-center">Trạng thái</span>
                  <span role="columnheader" className="tv-th-center">Thao tác</span>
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
                          <span>Đã hoàn thành ({completedInViewCount})</span>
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
                          title={isLocked ? 'Nhấp để mở khóa' : isCompleted ? 'Đánh dấu chưa hoàn thành' : 'Đánh dấu hoàn thành'}
                          aria-label={isLocked ? 'Mở khóa lịch trình' : isCompleted ? 'Đánh dấu chưa hoàn thành' : 'Đánh dấu hoàn thành'}
                        >
                          {isCompleted ? <CheckCircle2 size={19} /> : <Circle size={19} />}
                        </button>

                        <div className="tv-title-cell">
                          <div
                            className={`tv-task-title${isCompleted ? ' is-completed' : ''}`}
                            style={isLocked ? { display: 'inline-flex', alignItems: 'center', gap: 6, color: '#EF4444' } : undefined}
                            title={isLocked ? 'Nhấp để nhập mật khẩu mở khóa' : task.title}
                            onClick={(e) => {
                              if (isLocked) {
                                setLockedTaskUnlock({ id: task.id, rect: e.currentTarget.getBoundingClientRect() });
                                return;
                              }
                              onEditTask(task);
                            }}
                          >
                            {isLocked && <EyeLockIcon locked size={13} color="#EF4444" />}
                            <span>{isLocked ? 'Lịch trình đã khóa' : task.title}</span>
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
                                  {task.completedSubtasksCount || 0}/{task.subtasksCount} việc con
                                </span>
                              ) : null}
                              {((task.streakCount || 0) >= 2 || task.isRecurring) && (
                                <span
                                  className="tv-meta-chip is-streak"
                                  title="Chuỗi ngày liên tiếp (tự động gom các công việc tên tương đồng, chấp nhận khác vài ký tự và có/không có địa điểm)"
                                >
                                  <Flame size={11} fill="currentColor" />
                                  {(task.streakCount || 0) > 0 ? `${task.streakCount} ngày chuỗi` : 'Lặp lại'}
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
                            title={cat.name}
                          >
                            <span className="tv-pill-dot" style={{ background: cat.colorCode }} />
                            <span>{cat.name}</span>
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
                              ? 'Hoàn thành'
                              : isPast
                              ? 'Quá hạn'
                              : task.status === 'IN_PROGRESS'
                              ? 'Đang làm'
                              : 'Cần làm'}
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
                            title={isLocked ? 'Mở khóa lịch trình' : 'Chỉnh sửa công việc'}
                            aria-label={isLocked ? 'Mở khóa lịch trình' : 'Chỉnh sửa công việc'}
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
                            title={isLocked ? 'Mở khóa trước khi xóa' : 'Xóa công việc'}
                            aria-label="Xóa công việc"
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
        title="Xóa công việc"
        message={`Bạn có chắc chắn muốn xóa công việc "${taskToDelete?.title}" khỏi lịch không?`}
        confirmText="Xóa công việc"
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
        title="Vui lòng nhập mật khẩu để mở khóa lịch trình này!"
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
