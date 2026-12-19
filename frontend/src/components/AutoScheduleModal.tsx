import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useLanguage } from '../i18n/LanguageContext';
import {
  X, Sparkles, CheckCircle2, Loader2, Calendar,
  CalendarDays, Clock, RotateCcw, ShieldCheck, Repeat
} from 'lucide-react';
import { AutoScheduleResponse } from '../types';
import { autoScheduleService } from '../services/autoScheduleService';
import { aiPrivacyService } from '../services/aiPrivacyService';
import { useModalAnimation } from '../hooks/useModalAnimation';
import { formatApiErrorMessage } from '../utils/apiErrorHandler';
import { formatDateDDMMYYYY } from '../utils/dateTimeFormat';
import DateInput from './DateInput';
import './AutoScheduleModal.css';

// The optimizer returns fixed server copy, not Gemini text. Adapt only known
// templates at display time; leave any unfamiliar response unchanged.
const timeOfDay: Record<string, string> = {
  'buổi sáng': 'morning', 'buổi chiều': 'afternoon', 'buổi tối': 'evening', 'cả ngày': 'all day',
};

function englishScheduleSummary(message: string, date: string) {
  const offDay = /^Ngày \d{2}\/\d{2}\/\d{4} không nằm trong ngày làm việc đã cài đặt và tùy chọn cuối tuần đang tắt, nên chưa xếp thêm hoạt động thường ngày\.$/.test(message);
  if (offDay) {
    return `${date} is outside your configured working days and weekend scheduling is turned off, so no daily routines were added.`;
  }
  const burnoutEmpty = /^Lịch ngày \d{2}\/\d{2}\/\d{4} đã đủ tải nên AI không xếp thêm hoạt động thường ngày để tránh quá sức\.$/.test(message);
  if (burnoutEmpty) {
    return `Your schedule on ${date} is already full, so AI skipped adding more daily routines to prevent overload.`;
  }
  const routineEmpty = /^Không còn hoạt động thường ngày nào cần xếp thêm cho ngày \d{2}\/\d{2}\/\d{4} \(các thói quen đã có lịch hoặc chưa có thói quen lặp lại\)\.$/.test(message);
  if (routineEmpty) {
    return `No daily routines left to schedule for ${date} (your routines are already on the calendar or none are set up yet).`;
  }
  const routinePaused = /^Đã xếp (\d+) hoạt động thường ngày \((\d+) phút\) cho ngày \d{2}\/\d{2}\/\d{4} với khoảng nghỉ tối thiểu (\d+) phút; tạm dừng xếp thêm (\d+) hoạt động để tránh quá sức\.$/.exec(message);
  if (routinePaused) {
    const [, scheduled, mins, buffer, remaining] = routinePaused;
    return `Scheduled ${scheduled} daily ${scheduled === '1' ? 'routine' : 'routines'} (${mins} min) for ${date} with at least ${buffer} min between sessions. Paused ${remaining} more to prevent overload.`;
  }
  const routineDone = /^Đã xếp (\d+) hoạt động thường ngày \((\d+) phút\) cho ngày \d{2}\/\d{2}\/\d{4} với khoảng nghỉ tối thiểu (\d+) phút giữa các phiên để giữ nhịp bền bỉ\.$/.exec(message);
  if (routineDone) {
    const [, scheduled, mins, buffer] = routineDone;
    return `Scheduled ${scheduled} daily ${scheduled === '1' ? 'routine' : 'routines'} (${mins} min) for ${date} with at least ${buffer} min between sessions to keep a sustainable pace.`;
  }
  const weekend = /^Cuối tuần \(\d{2}\/\d{2}\/\d{4}\): đã xếp (\d+) hoạt động cá nhân, sức khỏe hoặc giải trí theo khoảng nghỉ (\d+) phút; còn (\d+) việc chưa có khung phù hợp\.$/.exec(message);
  if (weekend) {
    const [, scheduled, buffer, remaining] = weekend;
    return `Weekend (${date}): Scheduled ${scheduled} personal, health, or leisure ${scheduled === '1' ? 'activity' : 'activities'} with a ${buffer}-minute buffer. No suitable slot was found for ${remaining} ${remaining === '1' ? 'task' : 'tasks'}.`;
  }
  if (/^Ngày \d{2}\/\d{2}\/\d{4} không nằm trong ngày làm việc đã cài đặt\. Lịch cố định được giữ nguyên; không xếp thêm việc linh hoạt\.$/.test(message)) {
    return `${date} is not one of your working days. Fixed entries are unchanged and no flexible tasks were added.`;
  }
  const workday = /^Đã xếp (\d+) việc cho ngày \d{2}\/\d{2}\/\d{4} theo hạn chót, mức ưu tiên và ma trận Eisenhower; việc cần tập trung được ưu tiên vào khung hiệu suất cao \((buổi sáng|buổi chiều|buổi tối|cả ngày)\)\. Đã chừa (\d+) phút giữa các phiên; còn (\d+) việc chưa có khung phù hợp\.$/.exec(message);
  if (workday) {
    const [, scheduled, peak, buffer, remaining] = workday;
    return `Scheduled ${scheduled} ${scheduled === '1' ? 'task' : 'tasks'} for ${date} by deadline, priority, and Eisenhower quadrant. Focus tasks favor your peak hours (${timeOfDay[peak]}). A ${buffer}-minute buffer separates sessions. No suitable slot was found for ${remaining} ${remaining === '1' ? 'task' : 'tasks'}.`;
  }
  return message;
}

const optimizerSentences = new Map([
  ['Giữ nguyên khung giờ cố định đã chọn.', 'Kept the selected fixed time slot.'],
  ['Đã tự động dời khung giờ cố định bị trùng sang khoảng trống khả dụng (theo thiết lập Quyền AI).', 'Moved the conflicting fixed entry to an open slot, as allowed by AI permissions.'],
  ['Ưu tiên đầu ngày cho việc khẩn cấp và quan trọng (Q1).', 'Prioritized this urgent and important task early in the day (Q1).'],
  ['Xếp việc Q3 sau các nhiệm vụ ưu tiên cao.', 'Scheduled this Q3 task after higher-priority tasks.'],
  ['Xếp việc Q4 sau khi đã phân bổ các nhiệm vụ ưu tiên hơn.', 'Scheduled this Q4 task after higher-priority tasks.'],
  ['Xếp theo mức ưu tiên và khung giờ còn trống.', 'Scheduled by priority and available time.'],
  ['Mức ưu tiên khẩn cấp.', 'Urgent priority.'],
  ['Mức ưu tiên cao.', 'High priority.'],
  ['Không còn khung trống trước hạn chót, đã xếp vào khung sớm nhất có thể.', 'No slot was available before the deadline, so the earliest available slot was used.'],
  ['Đảm bảo hoàn thành trước hạn chót trong ngày.', 'Scheduled to finish before the deadline that day.'],
  ['Ưu tiên khung giờ hiệu suất cao đã cài đặt.', 'Prioritized your configured peak hours.'],
]);

function englishSlotRationale(message: string) {
  if (!message) return message;
  const sentences = message.split(/(?<=\.) /);
  const translated = sentences.map((sentence) => {
    const fixed = optimizerSentences.get(sentence);
    if (fixed) return fixed;
    const recurringRoutine = /^Duy trì thói quen định kỳ vào khung (buổi sáng|buổi chiều|buổi tối)\.$/.exec(sentence);
    if (recurringRoutine) return `Maintains your recurring habit in the ${timeOfDay[recurringRoutine[1]]}.`;
    const dailyRoutine = /^Xếp hoạt động thường ngày vào khung (buổi sáng|buổi chiều|buổi tối) cân bằng tải\.$/.exec(sentence);
    if (dailyRoutine) return `Placed this daily routine in a balanced ${timeOfDay[dailyRoutine[1]]} slot.`;
    const priority = /^Dành khung (buổi sáng|buổi chiều|buổi tối) cho việc quan trọng cần lên lịch \(Q2\)\.$/.exec(sentence);
    if (priority) return `Reserved a ${timeOfDay[priority[1]]} slot for this important task (Q2).`;
    const session = /^Tự động chia nhỏ công việc dài \(Phiên (\d+), (\d+) phút\)\.$/.exec(sentence);
    if (session) return `Split this long task into sessions (session ${session[1]}, ${session[2]} min).`;
    const learned = /^Khớp thói quen lịch sử AI \(~(\d{2}:00)\)\.$/.exec(sentence);
    if (learned) return `Matches your scheduling history (around ${learned[1]}).`;
    const deadline = /^Hạn chót: (\d{2})\/(\d{2})\/(\d{4}) (\d{2}:\d{2})\.$/.exec(sentence);
    if (deadline) return `Deadline: ${deadline[2]}/${deadline[1]}/${deadline[3]} at ${deadline[4]}.`;
    return sentence;
  });
  return translated.join(' ');
}

interface AutoScheduleModalProps {
  isOpen: boolean;
  onClose: () => void;
  workspaceId?: number;
  onApplied: () => void;
  onShowToast: (msg: string) => void;
}

export default function AutoScheduleModal({
  isOpen,
  onClose,
  workspaceId,
  onApplied,
  onShowToast,
}: AutoScheduleModalProps) {
  const { isEnglish } = useLanguage();
  const tr = (vi: string, en: string) => isEnglish ? en : vi;
  const isEnglishRef = useRef(isEnglish);
  isEnglishRef.current = isEnglish;
  const trCurrent = (vi: string, en: string) => isEnglishRef.current ? en : vi;
  const { shouldRender, isClosing } = useModalAnimation(isOpen, 200);

  const getTodayStr = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const getTomorrowStr = () => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const todayStr = getTodayStr();
  const tomorrowStr = getTomorrowStr();

  const [targetDate, setTargetDate] = useState<string>(todayStr);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isApplying, setIsApplying] = useState<boolean>(false);
  const [previewResult, setPreviewResult] = useState<AutoScheduleResponse | null>(null);
  const [previewContext, setPreviewContext] = useState<{
    targetDate: string;
    workspaceId?: number;
    breakStartTime: string;
    breakEndTime: string;
  } | null>(null);
  const backdropMouseDownRef = useRef(false);

  const getBreakTimeSettings = () => {
    try {
      const stored = localStorage.getItem('smarttask_settings_full');
      const settings = stored ? JSON.parse(stored) as { lunchBreak?: string } : null;
      const match = settings?.lunchBreak?.match(/^\s*(\d{2}:\d{2})\s*-\s*(\d{2}:\d{2})\s*$/);
      if (match) return { breakStartTime: match[1], breakEndTime: match[2] };
    } catch {
      // Use the app's standard lunch window when stored settings are unavailable.
    }
    return { breakStartTime: '12:00', breakEndTime: '13:00' };
  };

  const handleTargetDateChange = (date: string) => {
    if (!date) return;
    setTargetDate(date);
    setPreviewResult(null);
    setPreviewContext(null);
  };

  useEffect(() => {
    setPreviewResult(null);
    setPreviewContext(null);
  }, [workspaceId]);

  useEffect(() => {
    if (!shouldRender) {
      setPreviewResult(null);
      setPreviewContext(null);
      backdropMouseDownRef.current = false;
      return;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [shouldRender]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isLoading && !isApplying) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isLoading, isApplying, onClose]);

  if (!shouldRender || typeof document === 'undefined') return null;

  const isWorkspaceAllowed = aiPrivacyService.isWorkspaceAllowed(workspaceId);

  const handleGeneratePreview = async () => {
    if (!isWorkspaceAllowed) {
      onShowToast(trCurrent('Không gian này đang bị khóa quyền riêng tư để bảo vệ dữ liệu bí mật.', 'AI access is disabled for this workspace to protect private data.'));
      return;
    }
    setIsLoading(true);
    setPreviewResult(null);
    setPreviewContext(null);
    try {
      const context = { targetDate, workspaceId, ...getBreakTimeSettings() };
      const res = await autoScheduleService.autoSchedule({
        ...context,
        applyImmediately: false,
      });
      setPreviewResult(res);
      setPreviewContext(context);
      if (res.proposals.length === 0) {
        onShowToast(trCurrent('Không còn hoạt động thường ngày nào cần xếp hoặc lịch ngày đã đủ tải.', 'No daily routines left to schedule or your day is already balanced.'));
      } else {
        onShowToast(trCurrent(`Đã đề xuất ${res.proposals.length} hoạt động thường ngày cân bằng tải!`, `Suggested ${res.proposals.length} balanced daily ${res.proposals.length === 1 ? 'routine' : 'routines'}!`));
      }
    } catch (err) {
      console.error('Lỗi khi chạy tự động xếp lịch:', err);
      onShowToast(formatApiErrorMessage(err, trCurrent('Lỗi khi gọi trợ lý AI xếp lịch!', 'Could not generate an AI schedule preview.')));
    } finally {
      setIsLoading(false);
    }
  };

  const handleApplySchedule = async () => {
    if (!previewResult || !previewContext || previewResult.proposals.length === 0) return;
    setIsApplying(true);
    try {
      const appliedResult = await autoScheduleService.autoSchedule({
        ...previewContext,
        targetDate: previewResult.targetDate,
        taskIds: previewResult.proposals.map((proposal) => proposal.taskId),
        plannedSlots: previewResult.proposals.map((proposal) => ({
          taskId: proposal.taskId,
          startTime: proposal.startTime,
          endTime: proposal.endTime,
          slotRationale: proposal.slotRationale,
        })),
        applyImmediately: true,
      });
      if (!appliedResult.applied || !appliedResult.scheduledCount) {
        setPreviewResult(null);
        setPreviewContext(null);
        onShowToast(trCurrent('Lịch đã thay đổi nên kế hoạch cũ không còn áp dụng được. Hãy tạo bản xem trước mới nhé.', 'Your calendar changed, so this plan no longer applies. Generate a new preview.'));
        return;
      }
      onShowToast(trCurrent(`Đã áp dụng ${appliedResult.scheduledCount || 0} hoạt động thường ngày vào lịch trình!`, `Scheduled ${appliedResult.scheduledCount || 0} daily ${appliedResult.scheduledCount === 1 ? 'routine' : 'routines'} successfully!`));
      onApplied();
      onClose();
    } catch (err) {
      console.error('Lỗi khi áp dụng lịch trình:', err);
      onShowToast(formatApiErrorMessage(err, trCurrent('Không thể áp dụng lịch trình lúc này. Vui lòng thử lại!', 'Could not apply the schedule. Please try again.')));
    } finally {
      setIsApplying(false);
    }
  };

  const displayDate = (date: string) => isEnglish
    ? new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    : formatDateDDMMYYYY(date);

  const formatSlotTime = (startStr: string, endStr: string) => {
    const s = new Date(startStr);
    const e = new Date(endStr);
    return `${s.getHours().toString().padStart(2, '0')}:${s.getMinutes().toString().padStart(2, '0')} – ${e.getHours().toString().padStart(2, '0')}:${e.getMinutes().toString().padStart(2, '0')}`;
  };

  const getQuadrantBadge = (quadrant?: string) => {
    switch (quadrant) {
      case 'DO_FIRST':
        return { label: tr('Q1 · Làm ngay', 'Q1 · Do first'), cls: 'is-q1' };
      case 'DELEGATE':
        return { label: tr('Q3 · Xử lý nhanh', 'Q3 · Delegate'), cls: 'is-q3' };
      case 'DONT_DO':
        return { label: tr('Q4 · Nhẹ nhàng', 'Q4 · Light'), cls: 'is-q4' };
      case 'SCHEDULE':
      default:
        return { label: tr('Q2 · Lên lịch', 'Q2 · Schedule'), cls: 'is-q2' };
    }
  };

  return createPortal(
    <div
      className={`asm-overlay${isClosing ? ' is-closing' : ''}`}
      onMouseDown={(e) => {
        backdropMouseDownRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        const startedOnBackdrop = backdropMouseDownRef.current;
        backdropMouseDownRef.current = false;
        if (startedOnBackdrop && e.target === e.currentTarget && !isLoading && !isApplying) {
          onClose();
        }
      }}
    >
      <div
        className={`asm-shell${isClosing ? ' is-closing' : ''}`}
        onMouseDown={() => {
          backdropMouseDownRef.current = false;
        }}
        role="dialog"
        aria-modal="true"
        aria-label={tr('Tự động xếp lịch hoạt động thường ngày', 'Auto-schedule daily routines')}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="asm-header">
          <div className="asm-header-left">
            <div className="asm-header-icon">
              <Sparkles size={18} />
            </div>
            <div>
              <h2 className="asm-title">
                {tr('Tự động xếp lịch hoạt động thường ngày', 'Auto-schedule daily routines')}
              </h2>
              <p className="asm-subtitle">
                {tr(
                  'AI phân tích lịch sử 30 ngày gần nhất để xếp thói quen & hoạt động thường ngày vào khung giờ phù hợp, tự giới hạn tải tránh đuối việc.',
                  'AI analyzes your past 30 days of history to schedule daily routines into optimal slots with anti-burnout workload caps.',
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            className="asm-close-btn"
            onClick={onClose}
            aria-label={tr('Đóng', 'Close')}
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="asm-body">
          {/* Date Selector */}
          <div>
            <span className="asm-section-label">
              {tr('Chọn ngày cần xếp lịch', 'Select a day to schedule')}
            </span>
            <div className="asm-date-row">
              <button
                type="button"
                className={`asm-date-btn${targetDate === todayStr ? ' is-active' : ''}`}
                onClick={() => handleTargetDateChange(todayStr)}
              >
                <Calendar size={14} />
                <span>{tr('Hôm nay', 'Today')}</span>
                <span className="asm-date-sub">({displayDate(todayStr)})</span>
              </button>
              <button
                type="button"
                className={`asm-date-btn${targetDate === tomorrowStr ? ' is-active' : ''}`}
                onClick={() => handleTargetDateChange(tomorrowStr)}
              >
                <CalendarDays size={14} />
                <span>{tr('Ngày mai', 'Tomorrow')}</span>
                <span className="asm-date-sub">({displayDate(tomorrowStr)})</span>
              </button>
              <div className="asm-date-picker-wrap">
                <DateInput
                  value={targetDate}
                  onChange={handleTargetDateChange}
                  ariaLabel={tr('Chọn ngày khác', 'Pick another date')}
                />
              </div>
            </div>
          </div>

          {/* Workload Guard Summary Pills */}
          <div className="asm-policy-bar">
            <span className="asm-policy-pill">
              <Sparkles size={12} />
              <span>{tr('AI phân tích lịch sử 30 ngày', '30-day history AI analysis')}</span>
            </span>
            <span className="asm-policy-pill">
              <Repeat size={12} />
              <span>{tr('Chỉ hoạt động thường ngày', 'Daily routines only')}</span>
            </span>
            <span className="asm-policy-pill">
              <ShieldCheck size={12} />
              <span>{tr('Giới hạn tải chống đuối việc', 'Anti-burnout daily cap')}</span>
            </span>
            <span className="asm-policy-pill">
              <Clock size={12} />
              <span>{tr('Nghỉ tối thiểu 15p/phiên', 'Min 15 min buffer')}</span>
            </span>
          </div>

          {/* Primary Action Button */}
          {!previewResult && (
            <button
              type="button"
              className="asm-generate-btn"
              onClick={handleGeneratePreview}
              disabled={isLoading}
            >
              {isLoading ? (
                <>
                  <Loader2 size={17} className="spin-animate" />
                  <span>{tr('AI đang phân tích lịch sử 30 ngày & cân bằng tải...', 'AI is analyzing your 30-day history & workload...')}</span>
                </>
              ) : (
                <>
                  <Sparkles size={17} />
                  <span>{tr('Phân tích lịch sử 30 ngày & Đề xuất lịch', 'Analyze 30-day history & suggest schedule')}</span>
                </>
              )}
            </button>
          )}

          {/* Preview Result */}
          {previewResult && (
            <>
              <div className="asm-strategy-card">
                <Sparkles size={17} className="asm-strategy-icon" />
                <div>
                  <div className="asm-strategy-title">
                    {tr('Kế hoạch cân bằng của AI', 'Balanced AI plan')}
                  </div>
                  <div>
                    {isEnglish
                      ? englishScheduleSummary(previewResult.aiStrategySummary, displayDate(previewResult.targetDate))
                      : previewResult.aiStrategySummary}
                  </div>
                </div>
              </div>

              <div className="asm-list-head">
                <span className="asm-list-title">
                  {tr(
                    `Danh sách ${previewResult.proposals.length} hoạt động đề xuất`,
                    `${previewResult.proposals.length} suggested ${previewResult.proposals.length === 1 ? 'routine' : 'routines'}`,
                  )}
                </span>
                <button
                  type="button"
                  className="asm-regen-btn"
                  onClick={handleGeneratePreview}
                  disabled={isLoading || isApplying}
                >
                  <RotateCcw size={13} />
                  <span>{tr('Xếp lại', 'Regenerate')}</span>
                </button>
              </div>

              {previewResult.proposals.length === 0 ? (
                <div className="asm-empty-box">
                  <div className="asm-empty-icon">
                    <Repeat size={18} />
                  </div>
                  <div className="asm-empty-title">
                    {tr('Chưa có hoạt động thường ngày nào cần xếp thêm', 'No daily routines to add')}
                  </div>
                  <p className="asm-empty-sub">
                    {tr(
                      'Các thói quen của ngày này đã nằm trên lịch, ngày đã đủ tải, hoặc bạn chưa bật lặp lại / tạo hoạt động thường ngày (vd: Đọc sách, Tập gym, Học tiếng Anh...).',
                      'Your routines for this day are already scheduled, your daily load is full, or you have not added recurring/daily routines yet.',
                    )}
                  </p>
                </div>
              ) : (
                <div className="asm-proposals">
                  {previewResult.proposals.map((p, idx) => {
                    const quad = getQuadrantBadge(p.eisenhowerQuadrant);
                    return (
                      <div key={`${p.taskId}-${idx}`} className="asm-proposal-card">
                        <div className="asm-proposal-top">
                          <div className="asm-proposal-title" title={p.title}>{p.title}</div>
                          <span className="asm-time-badge">
                            <Clock size={12} />
                            <span>{formatSlotTime(p.startTime, p.endTime)} ({p.durationMinutes}{tr('p', ' min')})</span>
                          </span>
                        </div>
                        <div className="asm-proposal-meta">
                          <span className={`asm-quad-badge ${quad.cls}`}>{quad.label}</span>
                          <span>{isEnglish ? englishSlotRationale(p.slotRationale) : p.slotRationale}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="asm-footer">
          <button
            type="button"
            className="asm-btn-secondary"
            onClick={onClose}
            disabled={isApplying}
          >
            {tr('Đóng', 'Close')}
          </button>

          {previewResult && previewResult.proposals.length > 0 && (
            <button
              type="button"
              className="asm-btn-apply"
              onClick={handleApplySchedule}
              disabled={isApplying || isLoading}
            >
              {isApplying ? (
                <>
                  <Loader2 size={15} className="spin-animate" />
                  <span>{tr('Đang áp dụng...', 'Applying...')}</span>
                </>
              ) : (
                <>
                  <CheckCircle2 size={15} />
                  <span>{tr('Áp dụng vào lịch trình', 'Apply to calendar')}</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
