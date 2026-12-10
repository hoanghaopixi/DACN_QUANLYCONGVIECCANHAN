import { useState, useEffect, useRef, useCallback } from 'react';
import {
  TrendingUp, CheckCircle2, Clock, AlertTriangle, BarChart3,
  RefreshCw, Calendar, ChevronLeft, ChevronRight, CheckSquare,
  ListTodo, ArrowUpRight, Flame, Circle, Layers, Sparkles
} from 'lucide-react';
import { ProductivityReport } from '../types';
import { productivityService } from '../services/productivityService';
import DateInput from './DateInput';
import EyeLockIcon from './EyeLockIcon';
import './ProductivityDashboard.css';

interface ProductivityDashboardProps {
  onShowToast: (msg: string) => void;
  onNavigateToCalendar: () => void;
  isPrivacyUnlocked?: boolean;
  unlockedScheduleIds?: Set<number>;
}

function getTodayStr(): string {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function shiftDateStr(dateStr: string, deltaDays: number): string {
  const [year, month, day] = dateStr.split('-').map(Number);
  const d = new Date(year, month - 1, day);
  d.setDate(d.getDate() + deltaDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatVietnameseDate(dateStr: string): string {
  try {
    const [year, month, day] = dateStr.split('-').map(Number);
    const d = new Date(year, month - 1, day);
    const days = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
    return `${days[d.getDay()]}, ${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
  } catch {
    return dateStr;
  }
}

export default function ProductivityDashboard({
  onShowToast,
  onNavigateToCalendar,
  isPrivacyUnlocked = false,
  unlockedScheduleIds,
}: ProductivityDashboardProps) {
  const [selectedDate, setSelectedDate] = useState<string>(getTodayStr);
  const [report, setReport] = useState<ProductivityReport | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTaskTab, setActiveTaskTab] = useState<'completed' | 'pending'>('completed');

  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const loadReport = useCallback(async (dateStr: string, forceRefresh = false) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++requestSeqRef.current;

    setIsLoading(true);
    setLoadError(null);
    try {
      const data = await productivityService.getDailyReport(dateStr, controller.signal, forceRefresh);
      if (seq !== requestSeqRef.current) return;
      setReport(data);
    } catch (err: any) {
      if (controller.signal.aborted || err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') {
        return;
      }
      if (seq !== requestSeqRef.current) return;
      console.error('Lỗi khi tải báo cáo năng suất:', err);
      const msg =
        err?.code === 'ECONNABORTED'
          ? 'Hệ thống phản hồi chậm. Vui lòng thử làm mới lại.'
          : 'Không thể tải báo cáo năng suất lúc này.';
      setLoadError(msg);
      onShowToast(msg);
    } finally {
      if (seq === requestSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, [onShowToast]);

  useEffect(() => {
    loadReport(selectedDate);
    return () => {
      abortRef.current?.abort();
    };
  }, [selectedDate, loadReport]);

  const todayStr = getTodayStr();
  const isToday = selectedDate === todayStr;

  const changeSelectedDate = (nextDate: string) => {
    if (!nextDate || nextDate > todayStr || nextDate === selectedDate) return;
    setSelectedDate(nextDate);
  };

  const handlePrevDay = () => changeSelectedDate(shiftDateStr(selectedDate, -1));
  const handleNextDay = () => {
    if (!isToday) changeSelectedDate(shiftDateStr(selectedDate, 1));
  };

  const score = report?.productivityScore ?? 0;
  const hasAnyMetric =
    (report?.totalTasks ?? 0) > 0 ||
    (report?.totalCompletedTasks ?? 0) > 0 ||
    (report?.overdueTaskCount ?? 0) > 0 ||
    (report?.totalFocusMinutes ?? 0) > 0;
  const scoreColor =
    !hasAnyMetric
      ? 'var(--primary)'
      : score >= 80
      ? '#059669'
      : score >= 60
      ? 'var(--primary)'
      : '#D97706';
  const scoreLabel = !report
    ? 'Chưa có dữ liệu'
    : !hasAnyMetric
    ? 'Ngày trống lịch'
    : score >= 85
    ? 'Rất tốt'
    : score >= 70
    ? 'Tốt'
    : score >= 50
    ? 'Ổn định'
    : 'Cần cải thiện';

  const totalTasks = report?.totalTasks ?? 0;
  const completedTasks = report?.totalCompletedTasks ?? 0;
  const overdueTasks = report?.overdueTaskCount ?? 0;
  const focusMinutes = report?.totalFocusMinutes ?? 0;
  const onTimeRate = report?.onTimeRate ?? 0;
  const streakDays = report?.currentStreakDays ?? 0;

  const completionPct =
    totalTasks > 0
      ? Math.min(100, Math.round((completedTasks / totalTasks) * 100))
      : completedTasks > 0
      ? 100
      : 0;

  const categoryColors: Record<string, string> = {
    'Công việc': '#74678D',
    'Học tập': '#527CA0',
    'Sức khỏe': '#4F806B',
    'Giải trí': '#A47743',
    'Chung': '#426C67',
    'Khác': '#64748B',
  };

  const formatFocusDuration = (mins: number) => {
    if (mins >= 60) {
      const h = Math.floor(mins / 60);
      const m = mins % 60;
      return m > 0 ? `${h}h ${m}p` : `${h}h`;
    }
    return `${mins}p`;
  };

  const radius = 56;
  const circumference = 2 * Math.PI * radius;

  const completedItems = report?.completedTaskItems || [];
  const pendingItems = report?.pendingTaskItems || [];
  const categoryEntries = Object.entries(report?.categoryDistribution || {});
  const totalCatCount = categoryEntries.reduce((sum, [, count]) => sum + count, 0);

  return (
    <div className="pd-page">
      {isLoading && report && <div className="pd-loading-bar" aria-hidden="true" />}

      {/* ── Unified Page Header ── */}
      <header className="pd-header">
        <div className="pd-heading-group">
          <div className="pd-title-row">
            <h1 className="pd-title">Báo cáo năng suất</h1>
            {isToday && <span className="pd-today-pill">Hôm nay</span>}
          </div>
          <p className="pd-subtitle">
            {formatVietnameseDate(selectedDate)} · Tổng hợp tiến độ và thời gian tập trung từ lịch trình cá nhân
          </p>
        </div>

        <div className="pd-controls">
          <div className="pd-date-stepper">
            <button
              type="button"
              className="pd-stepper-btn"
              onClick={handlePrevDay}
              title="Ngày trước"
              aria-label="Ngày trước"
            >
              <ChevronLeft size={16} />
            </button>

            <DateInput
              value={selectedDate}
              onChange={changeSelectedDate}
              maxDate={todayStr}
              id="productivity-date"
              className="productivity-date-input"
              ariaLabel="Chọn ngày báo cáo"
            />

            <button
              type="button"
              className="pd-stepper-btn"
              onClick={handleNextDay}
              disabled={isToday}
              title="Ngày tiếp theo"
              aria-label="Ngày tiếp theo"
            >
              <ChevronRight size={16} />
            </button>
          </div>

          {!isToday && (
            <button
              type="button"
              className="pd-header-btn is-accent"
              onClick={() => changeSelectedDate(todayStr)}
            >
              Hôm nay
            </button>
          )}

          <button type="button" className="pd-header-btn" onClick={onNavigateToCalendar}>
            <Calendar size={14} />
            <span>Lịch trình</span>
          </button>

          <button
            type="button"
            className="pd-header-btn is-icon"
            onClick={() => loadReport(selectedDate, true)}
            disabled={isLoading}
            title="Làm mới & phân tích lại bằng AI"
            aria-label="Làm mới số liệu"
          >
            <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
          </button>
        </div>
      </header>

      {/* Inline Error Banner */}
      {loadError && (
        <div className="pd-error-banner" role="alert">
          <div className="pd-error-left">
            <AlertTriangle size={16} />
            <span>{loadError}</span>
          </div>
          <button type="button" className="pd-retry-btn" onClick={() => loadReport(selectedDate)}>
            Thử lại
          </button>
        </div>
      )}

      {/* Initial Loading Skeleton */}
      {!report && isLoading ? (
        <div>
          <div className="pd-overview-grid">
            <div className="pd-skeleton-block" style={{ height: 220 }} />
            <div className="pd-skeleton-block" style={{ height: 220 }} />
          </div>
          <div className="pd-kpi-grid">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="pd-skeleton-block" style={{ height: 112 }} />
            ))}
          </div>
          <div className="pd-analytics-grid">
            <div className="pd-skeleton-block" style={{ height: 260 }} />
            <div className="pd-skeleton-block" style={{ height: 260 }} />
          </div>
        </div>
      ) : (
        <div className={`pd-content${isLoading ? ' is-refreshing' : ''}`}>
          {/* ── Top Overview Bento ── */}
          <section className="pd-overview-grid">
            <div className="pd-card pd-summary-card">
              <div>
                <div className="pd-summary-top">
                  <div>
                    <span className="pd-card-eyebrow">Tổng quan trong ngày</span>
                    <div className="pd-summary-headline">
                      <span className="pd-summary-fraction">
                        {completedTasks} / {totalTasks}
                      </span>
                      <span className="pd-summary-fraction-sub">công việc hoàn thành</span>
                    </div>
                  </div>
                  <span className="pd-summary-pct">{completionPct}%</span>
                </div>

                <div className="pd-progress-track">
                  <div className="pd-progress-fill" style={{ width: `${completionPct}%` }} />
                </div>
              </div>

              {(report?.aiFeedback || report?.aiStrengths || report?.aiImprovementTips) && (
                <div className="pd-insights-box">
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      color: report.aiFeedbackGenerated ? 'var(--primary)' : 'var(--text-muted)',
                      marginBottom: 4,
                    }}
                  >
                    <Sparkles size={12} />
                    <span>
                      {report.aiFeedbackGenerated
                        ? 'Nhận xét từ SmartTask AI Coach'
                        : 'Tổng hợp tự động từ lịch trình'}
                    </span>
                  </div>
                  {report.aiFeedback && (
                    <p className="pd-insights-feedback">{report.aiFeedback}</p>
                  )}
                  {(report.aiStrengths || report.aiImprovementTips) && (
                    <div className="pd-insights-split">
                      {report.aiStrengths && (
                        <div>
                          <div className="pd-insight-item-label">Điểm mạnh</div>
                          <p className="pd-insight-item-text">{report.aiStrengths}</p>
                        </div>
                      )}
                      {report.aiImprovementTips && (
                        <div>
                          <div className="pd-insight-item-label">Gợi ý tối ưu</div>
                          <p className="pd-insight-item-text">{report.aiImprovementTips}</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="pd-card pd-score-card">
              <span className="pd-card-eyebrow">Điểm năng suất</span>

              <div className="pd-gauge-wrap">
                <svg width={142} height={142} className="pd-gauge-svg">
                  <circle cx={71} cy={71} r={radius} strokeWidth={10} className="pd-gauge-track" />
                  <circle
                    cx={71}
                    cy={71}
                    r={radius}
                    strokeWidth={10}
                    stroke={scoreColor}
                    strokeDasharray={circumference}
                    strokeDashoffset={circumference * (1 - score / 100)}
                    className="pd-gauge-arc"
                  />
                </svg>
                <div className="pd-gauge-center">
                  <span className="pd-gauge-number" style={{ color: scoreColor }}>
                    {score}
                  </span>
                  <span className="pd-gauge-unit">/ 100 điểm</span>
                </div>
              </div>

              <span
                className="pd-score-badge"
                style={{
                  color: scoreColor,
                  background: `color-mix(in srgb, ${scoreColor} 13%, transparent)`,
                }}
              >
                {scoreLabel}
              </span>

              <div className="pd-score-meta">
                {streakDays > 0 && (
                  <span className="pd-streak-inline">
                    <Flame size={13} fill="currentColor" />
                    {streakDays} ngày liên tiếp
                  </span>
                )}
                <span>
                  {completedTasks + overdueTasks > 0 ? `Đúng hạn ${onTimeRate}%` : 'Chưa phát sinh hạn chót'}
                </span>
              </div>
            </div>
          </section>

          {/* ── 4 Balanced KPI Cards ── */}
          <section className="pd-kpi-grid">
            <div className="pd-card pd-kpi-card">
              <div className="pd-kpi-head">
                <span className="pd-kpi-title">Đã hoàn thành</span>
                <span
                  className="pd-kpi-icon"
                  style={{ background: 'color-mix(in srgb, #10B981 13%, transparent)', color: '#059669' }}
                >
                  <CheckCircle2 size={16} />
                </span>
              </div>
              <div className="pd-kpi-value">
                {completedTasks} <small>/ {totalTasks} việc</small>
              </div>
              <div className="pd-kpi-sub">
                {totalTasks === 0
                  ? 'Chưa có đầu việc trong ngày'
                  : `Đạt ${completionPct}% kế hoạch ngày`}
              </div>
            </div>

            <div className="pd-card pd-kpi-card">
              <div className="pd-kpi-head">
                <span className="pd-kpi-title">Thời gian tập trung</span>
                <span
                  className="pd-kpi-icon"
                  style={{ background: 'var(--primary-bg)', color: 'var(--primary)' }}
                >
                  <Clock size={16} />
                </span>
              </div>
              <div className="pd-kpi-value">{formatFocusDuration(focusMinutes)}</div>
              <div className="pd-kpi-sub">
                {report?.totalFocusSessions || 0} phiên làm việc được ghi nhận
              </div>
            </div>

            <div className="pd-card pd-kpi-card">
              <div className="pd-kpi-head">
                <span className="pd-kpi-title">Kỷ luật đúng hạn</span>
                <span
                  className="pd-kpi-icon"
                  style={{ background: 'color-mix(in srgb, #527CA0 15%, transparent)', color: '#527CA0' }}
                >
                  <TrendingUp size={16} />
                </span>
              </div>
              <div className="pd-kpi-value">
                {completedTasks + overdueTasks > 0 ? `${onTimeRate}%` : '--'}
              </div>
              <div className="pd-kpi-sub">
                {completedTasks + overdueTasks === 0
                  ? 'Chưa có đầu việc đến hạn'
                  : onTimeRate >= 90
                  ? 'Kiểm soát hạn chót ổn định'
                  : 'Cần cân đối lại thời lượng'}
              </div>
            </div>

            <div className="pd-card pd-kpi-card">
              <div className="pd-kpi-head">
                <span className="pd-kpi-title">Việc quá hạn</span>
                <span
                  className="pd-kpi-icon"
                  style={{
                    background:
                      overdueTasks > 0
                        ? 'color-mix(in srgb, #EF4444 13%, transparent)'
                        : 'color-mix(in srgb, #10B981 13%, transparent)',
                    color: overdueTasks > 0 ? '#DC2626' : '#059669',
                  }}
                >
                  <AlertTriangle size={16} />
                </span>
              </div>
              <div
                className="pd-kpi-value"
                style={{ color: overdueTasks > 0 ? '#DC2626' : 'var(--text)' }}
              >
                {overdueTasks} <small>việc</small>
              </div>
              <div className="pd-kpi-sub">
                {overdueTasks > 0 ? 'Nên dời lịch hoặc xử lý sớm' : 'Không có công việc quá hạn'}
              </div>
            </div>
          </section>

          {/* ── Analytics Row: 7-Day Trend & Category Distribution ── */}
          <section className="pd-analytics-grid">
            <div className="pd-card pd-section-card">
              <div className="pd-section-head">
                <h2 className="pd-section-title">
                  <BarChart3 size={16} color="var(--primary)" />
                  <span>Xu hướng 7 ngày gần nhất</span>
                </h2>
                <span className="pd-section-hint">Chọn một cột để xem ngày đó</span>
              </div>

              <div className="pd-bars-area">
                {(report?.pastWeekTrends || []).map((d) => {
                  const barHeight = Math.max(18, Math.round((d.score / 100) * 130));
                  const isRestDay = d.completedTasks === 0 && d.focusMinutes === 0;
                  const isSelected = d.date === selectedDate;
                  const isTodayCol = d.date === todayStr;

                  return (
                    <button
                      key={d.date}
                      type="button"
                      className={`pd-bar-col${isSelected ? ' is-selected' : ''}${isTodayCol ? ' is-today' : ''}`}
                      onClick={() => changeSelectedDate(d.date)}
                      title={`Ngày ${d.date}: ${d.completedTasks} việc xong · ${d.focusMinutes}p tập trung · ${d.score}/100 điểm`}
                    >
                      <span className="pd-bar-score">{d.score}</span>
                      <div
                        className="pd-bar-pillar"
                        style={{
                          height: barHeight,
                          ...(isRestDay ? { opacity: 0.5 } : {}),
                        }}
                      />
                      <span className="pd-bar-day">{d.dayOfWeek}</span>
                      <span className="pd-bar-mins">{d.focusMinutes}p</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pd-card pd-section-card">
              <div className="pd-section-head">
                <h2 className="pd-section-title">
                  <Layers size={16} color="var(--primary)" />
                  <span>Phân bổ theo nhóm</span>
                </h2>
                <span className="pd-section-hint">
                  {totalTasks === 0 && totalCatCount > 0
                    ? `7 ngày qua · ${totalCatCount} đầu việc`
                    : `${totalCatCount} đầu việc`}
                </span>
              </div>

              <div className="pd-cat-list">
                {categoryEntries.map(([catName, count]) => {
                  const pct = totalCatCount > 0 ? Math.round((count / totalCatCount) * 100) : 0;
                  const color = categoryColors[catName] || '#426C67';
                  return (
                    <div key={catName}>
                      <div className="pd-cat-row-top">
                        <span className="pd-cat-name">
                          <span className="pd-cat-dot" style={{ background: color }} />
                          {catName}
                        </span>
                        <span className="pd-cat-stat">
                          {count} việc · {pct}%
                        </span>
                      </div>
                      <div className="pd-cat-track">
                        <div className="pd-cat-fill" style={{ width: `${pct}%`, background: color }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* ── Daily Task Breakdown ── */}
          <section className="pd-card pd-section-card">
            <div className="pd-tasks-header">
              <div className="pd-tasks-header-left">
                <h2 className="pd-section-title">
                  <ListTodo size={16} color="var(--primary)" />
                  <span>Chi tiết công việc trong ngày</span>
                </h2>

                <div className="pd-tabs" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTaskTab === 'completed'}
                    className={`pd-tab-btn${activeTaskTab === 'completed' ? ' is-active' : ''}`}
                    onClick={() => setActiveTaskTab('completed')}
                  >
                    <CheckSquare size={13} />
                    <span>Đã hoàn thành ({completedItems.length})</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTaskTab === 'pending'}
                    className={`pd-tab-btn${activeTaskTab === 'pending' ? ' is-active' : ''}`}
                    onClick={() => setActiveTaskTab('pending')}
                  >
                    <Clock size={13} />
                    <span>Kế hoạch còn lại ({pendingItems.length})</span>
                  </button>
                </div>
              </div>

              <button type="button" className="pd-link-btn" onClick={onNavigateToCalendar}>
                <span>Xem trên lịch trình</span>
                <ArrowUpRight size={14} />
              </button>
            </div>

            {activeTaskTab === 'completed' ? (
              completedItems.length > 0 ? (
                <div className="pd-task-list">
                  {completedItems.map((item) => {
                    const catColor = item.categoryColor || '#426C67';
                    const isItemLocked =
                      Boolean(item.isLocked) &&
                      !isPrivacyUnlocked &&
                      !unlockedScheduleIds?.has(item.id);
                    const displayTitle = isItemLocked ? 'Lịch trình đã khóa' : item.title;
                    return (
                      <div key={item.id} className="pd-task-row">
                        <div className="pd-task-main">
                          <CheckCircle2 size={18} color="#059669" style={{ flexShrink: 0 }} />
                          <div style={{ minWidth: 0 }}>
                            <div
                              className={`pd-task-title${isItemLocked ? ' is-locked' : ''}`}
                              title={isItemLocked ? 'Lịch trình riêng tư đã bị khóa' : item.title}
                            >
                              {isItemLocked && <EyeLockIcon locked size={14} color="#EF4444" />}
                              <span>{displayTitle}</span>
                            </div>
                            <div className="pd-task-meta">
                              <span
                                className="pd-cat-pill"
                                style={{
                                  background: `color-mix(in srgb, ${catColor} 14%, transparent)`,
                                  color: catColor,
                                }}
                              >
                                {item.categoryName || 'Chung'}
                              </span>
                              <span>{item.dueTimeStr}</span>
                              <span>·</span>
                              <span>{item.durationMinutes} phút</span>
                            </div>
                          </div>
                        </div>
                        <span className="pd-status-tag is-done">Đã xong</span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="pd-empty">
                  <CheckCircle2 size={28} color="var(--text-muted)" />
                  <div className="pd-empty-title">
                    Chưa có công việc nào hoàn thành ngày {formatVietnameseDate(selectedDate)}
                  </div>
                  <div className="pd-empty-sub">
                    Đánh dấu hoàn thành công việc trên lịch trình để hệ thống tự động tổng hợp.
                  </div>
                </div>
              )
            ) : pendingItems.length > 0 ? (
              <div className="pd-task-list">
                {pendingItems.map((item) => {
                  const catColor = item.categoryColor || '#426C67';
                  const isHigh = item.priority === 'HIGH' || item.priority === 'URGENT';
                  const isItemLocked =
                    Boolean(item.isLocked) &&
                    !isPrivacyUnlocked &&
                    !unlockedScheduleIds?.has(item.id);
                  const displayTitle = isItemLocked ? 'Lịch trình đã khóa' : item.title;
                  return (
                    <div key={item.id} className="pd-task-row">
                      <div className="pd-task-main">
                        <Circle size={18} color="var(--text-muted)" style={{ flexShrink: 0 }} />
                        <div style={{ minWidth: 0 }}>
                          <div
                            className={`pd-task-title${isItemLocked ? ' is-locked' : ''}`}
                            title={isItemLocked ? 'Lịch trình riêng tư đã bị khóa' : item.title}
                          >
                            {isItemLocked && <EyeLockIcon locked size={14} color="#EF4444" />}
                            <span>{displayTitle}</span>
                          </div>
                          <div className="pd-task-meta">
                            <span
                              className="pd-cat-pill"
                              style={{
                                background: `color-mix(in srgb, ${catColor} 14%, transparent)`,
                                color: catColor,
                              }}
                            >
                              {item.categoryName || 'Chung'}
                            </span>
                            <span>{item.dueTimeStr}</span>
                            <span>·</span>
                            <span>Dự kiến {item.durationMinutes} phút</span>
                          </div>
                        </div>
                      </div>
                      <span className={`pd-status-tag ${isHigh ? 'is-high' : 'is-normal'}`}>
                        {item.priority === 'URGENT'
                          ? 'Khẩn cấp'
                          : item.priority === 'HIGH'
                          ? 'Ưu tiên cao'
                          : 'Bình thường'}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="pd-empty">
                <Calendar size={28} color="var(--text-muted)" />
                <div className="pd-empty-title">
                  Không còn công việc dang dở trong ngày này
                </div>
                <div className="pd-empty-sub">
                  Toàn bộ kế hoạch đã được hoàn tất hoặc ngày này chưa có lịch trình mới.
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
