import { isEnglishActive } from '../i18n/locale';
import { useLanguage } from '../i18n/LanguageContext';
import { localizeBuiltInCategory } from '../i18n/locale';
import { localizeProductivityFeedback, localizeProductivityStrengths, localizeProductivityTips } from '../i18n/productivityText';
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

type ReportLoadError = 'timeout' | 'unavailable';

function reportLoadErrorMessage(error: ReportLoadError, isEnglish: boolean): string {
  if (error === 'timeout') {
    return isEnglish ? 'The report took too long to load. Please refresh and try again.'
      : 'Hệ thống phản hồi chậm. Vui lòng thử làm mới lại.';
  }
  return isEnglish ? 'Could not load the productivity report right now.'
    : 'Không thể tải báo cáo năng suất lúc này.';
}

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

function formatReportDate(dateStr: string, isEnglish: boolean, shortWeekday = false): string {
  try {
    const [year, month, day] = dateStr.split('-').map(Number);
    const d = new Date(year, month - 1, day);
    if (isEnglish) {
      return d.toLocaleDateString('en-GB', shortWeekday
        ? { weekday: 'short' }
        : { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    }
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
  const { isEnglish } = useLanguage();
  const tr = (vi: string, en: string) => isEnglish ? en : vi;
  const [selectedDate, setSelectedDate] = useState<string>(getTodayStr);
  const [report, setReport] = useState<ProductivityReport | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<ReportLoadError | null>(null);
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
      const error = err?.code === 'ECONNABORTED' ? 'timeout' : 'unavailable';
      setLoadError(error);
      onShowToast(reportLoadErrorMessage(error, isEnglishActive()));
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
    ? tr("Chưa có dữ liệu", "No data yet")
    : !hasAnyMetric
    ? tr("Ngày trống lịch", "Nothing scheduled")
    : score >= 85
    ? tr("Rất tốt", "Excellent")
    : score >= 70
    ? tr("Tốt", "Good")
    : score >= 50
    ? tr("Ổn định", "Steady")
    : tr("Cần cải thiện", "Needs improvement");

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
    if (isEnglish) {
      const h = Math.floor(mins / 60);
      const m = mins % 60;
      return h ? `${h} hr${h === 1 ? '' : 's'}${m ? ` ${m} min` : ''}` : `${m} min`;
    }
    if (mins >= 60) {
      const h = Math.floor(mins / 60);
      const m = mins % 60;
      return m > 0 ? `${h}h ${m}p` : `${h}h`;
    }
    return `${mins}p`;
  };

  const focusSessionCount = report?.totalFocusSessions || 0;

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
            <h1 className="pd-title">{tr("Báo cáo năng suất", "Productivity report")}</h1>
            {isToday && <span className="pd-today-pill">{tr("Hôm nay", "Today")}</span>}
          </div>
          <p className="pd-subtitle">
            {formatReportDate(selectedDate, isEnglish)} · {tr("Tổng hợp tiến độ và thời gian tập trung từ lịch trình cá nhân", "Progress and focus time from your personal schedule")}
          </p>
        </div>

        <div className="pd-controls">
          <div className="pd-date-stepper">
            <button
              type="button"
              className="pd-stepper-btn"
              onClick={handlePrevDay}
              title={tr("Ngày trước", "Previous day")}
              aria-label={tr("Ngày trước", "Previous day")}
            >
              <ChevronLeft size={16} />
            </button>

            <DateInput
              value={selectedDate}
              onChange={changeSelectedDate}
              maxDate={todayStr}
              id="productivity-date"
              className="productivity-date-input"
              ariaLabel={tr("Chọn ngày báo cáo", "Choose the report date")}
            />

            <button
              type="button"
              className="pd-stepper-btn"
              onClick={handleNextDay}
              disabled={isToday}
              title={tr("Ngày tiếp theo", "Next day")}
              aria-label={tr("Ngày tiếp theo", "Next day")}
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
              {tr("Hôm nay", "Today")}
            </button>
          )}

          <button type="button" className="pd-header-btn" onClick={onNavigateToCalendar}>
            <Calendar size={14} />
            <span>{tr("Lịch trình", "Schedule")}</span>
          </button>

          <button
            type="button"
            className="pd-header-btn is-icon"
            onClick={() => loadReport(selectedDate, true)}
            disabled={isLoading}
            title={tr("Làm mới & phân tích lại bằng AI", "Refresh and analyze again with AI")}
            aria-label={tr("Làm mới số liệu", "Refresh report")}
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
            <span>{reportLoadErrorMessage(loadError, isEnglish)}</span>
          </div>
          <button type="button" className="pd-retry-btn" onClick={() => loadReport(selectedDate)}>
            {tr("Thử lại", "Try again")}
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
                    <span className="pd-card-eyebrow">{tr("Tổng quan trong ngày", "Daily overview")}</span>
                    <div className="pd-summary-headline">
                      <span className="pd-summary-fraction">
                        {completedTasks} / {totalTasks}
                      </span>
                      <span className="pd-summary-fraction-sub">{tr("công việc hoàn thành", "tasks completed")}</span>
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
                        ? tr("Nhận xét từ SmartTask AI Coach", "Feedback from SmartTask AI Coach")
                        : tr("Tổng hợp tự động từ lịch trình", "Automatically summarized from your schedule")}
                    </span>
                  </div>
                  {report.aiFeedback && (
                    <p className="pd-insights-feedback">{localizeProductivityFeedback(report.aiFeedback, isEnglish)}</p>
                  )}
                  {(report.aiStrengths || report.aiImprovementTips) && (
                    <div className="pd-insights-split">
                      {report.aiStrengths && (
                        <div>
                          <div className="pd-insight-item-label">{tr("Điểm mạnh", "Strengths")}</div>
                          <p className="pd-insight-item-text">{localizeProductivityStrengths(report.aiStrengths, isEnglish)}</p>
                        </div>
                      )}
                      {report.aiImprovementTips && (
                        <div>
                          <div className="pd-insight-item-label">{tr("Gợi ý tối ưu", "Suggestions for improvement")}</div>
                          <p className="pd-insight-item-text">{localizeProductivityTips(report.aiImprovementTips, isEnglish)}</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="pd-card pd-score-card">
              <span className="pd-card-eyebrow">{tr("Điểm năng suất", "Productivity score")}</span>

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
                  <span className="pd-gauge-unit">{tr("/ 100 điểm", "/ 100 points")}</span>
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
                    {tr(`${streakDays} ngày liên tiếp`, `${streakDays} ${streakDays === 1 ? 'day' : 'days'} in a row`)}
                  </span>
                )}
                <span>
                  {completedTasks + overdueTasks > 0 ? tr(`Đúng hạn ${onTimeRate}%`, `${onTimeRate}% on time`) : tr("Chưa phát sinh hạn chót", "No deadlines yet")}
                </span>
              </div>
            </div>
          </section>

          {/* ── 4 Balanced KPI Cards ── */}
          <section className="pd-kpi-grid">
            <div className="pd-card pd-kpi-card">
              <div className="pd-kpi-head">
                <span className="pd-kpi-title">{tr("Đã hoàn thành", "Completed")}</span>
                <span
                  className="pd-kpi-icon"
                  style={{ background: 'color-mix(in srgb, #10B981 13%, transparent)', color: '#059669' }}
                >
                  <CheckCircle2 size={16} />
                </span>
              </div>
              <div className="pd-kpi-value">
                {completedTasks} <small>{tr(`/ ${totalTasks} việc`, `/ ${totalTasks} ${totalTasks === 1 ? 'task' : 'tasks'}`)}</small>
              </div>
              <div className="pd-kpi-sub">
                {totalTasks === 0
                  ? tr("Chưa có đầu việc trong ngày", "No tasks for this day")
                  : tr(`Đạt ${completionPct}% kế hoạch ngày`, `${completionPct}% of your daily plan completed`)}
              </div>
            </div>

            <div className="pd-card pd-kpi-card">
              <div className="pd-kpi-head">
                <span className="pd-kpi-title">{tr("Thời gian tập trung", "Focus time")}</span>
                <span
                  className="pd-kpi-icon"
                  style={{ background: 'var(--primary-bg)', color: 'var(--primary)' }}
                >
                  <Clock size={16} />
                </span>
              </div>
              <div className="pd-kpi-value">{formatFocusDuration(focusMinutes)}</div>
              <div className="pd-kpi-sub">
                {tr(`${focusSessionCount} phiên làm việc được ghi nhận`, `${focusSessionCount} focus ${focusSessionCount === 1 ? 'session' : 'sessions'} recorded`)}
              </div>
            </div>

            <div className="pd-card pd-kpi-card">
              <div className="pd-kpi-head">
                <span className="pd-kpi-title">{tr("Kỷ luật đúng hạn", "On-time performance")}</span>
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
                  ? tr("Chưa có đầu việc đến hạn", "No tasks due yet")
                  : onTimeRate >= 90
                  ? tr("Kiểm soát hạn chót ổn định", "Keeping up with deadlines")
                  : tr("Cần cân đối lại thời lượng", "Consider adjusting your schedule")}
              </div>
            </div>

            <div className="pd-card pd-kpi-card">
              <div className="pd-kpi-head">
                <span className="pd-kpi-title">{tr("Việc quá hạn", "Overdue tasks")}</span>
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
                {overdueTasks} <small>{tr("việc", overdueTasks === 1 ? "task" : "tasks")}</small>
              </div>
              <div className="pd-kpi-sub">
                {overdueTasks > 0 ? tr("Nên dời lịch hoặc xử lý sớm", "Reschedule or handle these soon") : tr("Không có công việc quá hạn", "No overdue tasks")}
              </div>
            </div>
          </section>

          {/* ── Analytics Row: 7-Day Trend & Category Distribution ── */}
          <section className="pd-analytics-grid">
            <div className="pd-card pd-section-card">
              <div className="pd-section-head">
                <h2 className="pd-section-title">
                  <BarChart3 size={16} color="var(--primary)" />
                  <span>{tr("Xu hướng 7 ngày gần nhất", "Last 7 days")}</span>
                </h2>
                <span className="pd-section-hint">{tr("Chọn một cột để xem ngày đó", "Select a bar to view that day")}</span>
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
                      title={tr(`Ngày ${d.date}: ${d.completedTasks} việc xong · ${d.focusMinutes}p tập trung · ${d.score}/100 điểm`, `${formatReportDate(d.date, true)}: ${d.completedTasks} completed · ${d.focusMinutes} min focused · ${d.score}/100 points`)}
                    >
                      <span className="pd-bar-score">{d.score}</span>
                      <div
                        className="pd-bar-pillar"
                        style={{
                          height: barHeight,
                          ...(isRestDay ? { opacity: 0.5 } : {}),
                        }}
                      />
                      <span className="pd-bar-day">{isEnglish ? formatReportDate(d.date, true, true) : d.dayOfWeek}</span>
                      <span className="pd-bar-mins">{tr(`${d.focusMinutes}p`, `${d.focusMinutes} min`)}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pd-card pd-section-card">
              <div className="pd-section-head">
                <h2 className="pd-section-title">
                  <Layers size={16} color="var(--primary)" />
                  <span>{tr("Phân bổ theo nhóm", "Tasks by category")}</span>
                </h2>
                <span className="pd-section-hint">
                  {totalTasks === 0 && totalCatCount > 0
                    ? tr(`7 ngày qua · ${totalCatCount} đầu việc`, `Last 7 days · ${totalCatCount} ${totalCatCount === 1 ? 'task' : 'tasks'}`)
                    : tr(`${totalCatCount} đầu việc`, `${totalCatCount} ${totalCatCount === 1 ? 'task' : 'tasks'}`)}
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
                          {localizeBuiltInCategory(catName, isEnglish)}
                        </span>
                        <span className="pd-cat-stat">
                          {tr(`${count} việc · ${pct}%`, `${count} ${count === 1 ? 'task' : 'tasks'} · ${pct}%`)}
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
                  <span>{tr("Chi tiết công việc trong ngày", "Daily task breakdown")}</span>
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
                    <span>{tr(`Đã hoàn thành (${completedItems.length})`, `Completed (${completedItems.length})`)}</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTaskTab === 'pending'}
                    className={`pd-tab-btn${activeTaskTab === 'pending' ? ' is-active' : ''}`}
                    onClick={() => setActiveTaskTab('pending')}
                  >
                    <Clock size={13} />
                    <span>{tr(`Kế hoạch còn lại (${pendingItems.length})`, `Remaining (${pendingItems.length})`)}</span>
                  </button>
                </div>
              </div>

              <button type="button" className="pd-link-btn" onClick={onNavigateToCalendar}>
                <span>{tr("Xem trên lịch trình", "View on schedule")}</span>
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
                    const displayTitle = isItemLocked ? tr("Lịch trình đã khóa", "Locked schedule") : item.title;
                    return (
                      <div key={item.id} className="pd-task-row">
                        <div className="pd-task-main">
                          <CheckCircle2 size={18} color="#059669" style={{ flexShrink: 0 }} />
                          <div style={{ minWidth: 0 }}>
                            <div
                              className={`pd-task-title${isItemLocked ? ' is-locked' : ''}`}
                              title={isItemLocked ? tr("Lịch trình riêng tư đã bị khóa", "This private schedule is locked") : item.title}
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
                                {localizeBuiltInCategory(item.categoryName, isEnglish) || tr("Chung", "General")}
                              </span>
                              <span>{item.dueTimeStr}</span>
                              <span>·</span>
                              <span>{tr(`${item.durationMinutes} phút`, `${item.durationMinutes} min`)}</span>
                            </div>
                          </div>
                        </div>
                        <span className="pd-status-tag is-done">{tr("Đã xong", "Done")}</span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="pd-empty">
                  <CheckCircle2 size={28} color="var(--text-muted)" />
                  <div className="pd-empty-title">
                    {tr(`Chưa có công việc nào hoàn thành ngày ${formatReportDate(selectedDate, false)}`, `No tasks completed on ${formatReportDate(selectedDate, true)}`)}
                  </div>
                  <div className="pd-empty-sub">
                    {tr("Đánh dấu hoàn thành công việc trên lịch trình để hệ thống tự động tổng hợp.", "Mark tasks as complete in your schedule to include them in this report.")}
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
                  const displayTitle = isItemLocked ? tr("Lịch trình đã khóa", "Locked schedule") : item.title;
                  return (
                    <div key={item.id} className="pd-task-row">
                      <div className="pd-task-main">
                        <Circle size={18} color="var(--text-muted)" style={{ flexShrink: 0 }} />
                        <div style={{ minWidth: 0 }}>
                          <div
                            className={`pd-task-title${isItemLocked ? ' is-locked' : ''}`}
                            title={isItemLocked ? tr("Lịch trình riêng tư đã bị khóa", "This private schedule is locked") : item.title}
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
                              {localizeBuiltInCategory(item.categoryName, isEnglish) || tr("Chung", "General")}
                            </span>
                            <span>{item.dueTimeStr}</span>
                            <span>·</span>
                            <span>{tr(`Dự kiến ${item.durationMinutes} phút`, `Estimated: ${item.durationMinutes} min`)}</span>
                          </div>
                        </div>
                      </div>
                      <span className={`pd-status-tag ${isHigh ? 'is-high' : 'is-normal'}`}>
                        {item.priority === 'URGENT'
                          ? tr("Khẩn cấp", "Urgent")
                          : item.priority === 'HIGH'
                          ? tr("Ưu tiên cao", "High priority")
                          : tr("Bình thường", "Normal")}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="pd-empty">
                <Calendar size={28} color="var(--text-muted)" />
                <div className="pd-empty-title">
                  {tr("Không còn công việc dang dở trong ngày này", "No remaining tasks for this day")}
                </div>
                <div className="pd-empty-sub">
                  {tr("Toàn bộ kế hoạch đã được hoàn tất hoặc ngày này chưa có lịch trình mới.", "Everything is complete, or nothing new was scheduled.")}
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
