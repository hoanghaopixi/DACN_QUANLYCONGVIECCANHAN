import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useLanguage } from '../i18n/LanguageContext';
import {
  X, Sparkles, CheckCircle2,
  Loader2, Zap
} from 'lucide-react';
import { AutoScheduleResponse } from '../types';
import { autoScheduleService } from '../services/autoScheduleService';
import { aiPrivacyService } from '../services/aiPrivacyService';
import { useModalAnimation } from '../hooks/useModalAnimation';
import { formatApiErrorMessage } from '../utils/apiErrorHandler';

// The optimizer returns fixed server copy, not Gemini text. Adapt only known
// templates at display time; leave any unfamiliar response unchanged.
const timeOfDay: Record<string, string> = {
  'buổi sáng': 'morning', 'buổi chiều': 'afternoon', 'buổi tối': 'evening', 'cả ngày': 'all day',
};

function englishScheduleSummary(message: string, date: string) {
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
  const { shouldRender, isClosing } = useModalAnimation(isOpen, 220);

  const getTodayStr = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const getTomorrowStr = () => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const [targetDate, setTargetDate] = useState<string>(getTodayStr());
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
      onShowToast(trCurrent('Không gian này đang bị khóa quyền riêng tư để bảo vệ dữ liệu bí mật.', "AI access is disabled for this workspace to protect private data."));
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
        onShowToast(trCurrent('Không có công việc nào cần xếp lịch hoặc không còn khoảng trống phù hợp!', "There are no tasks to schedule or no suitable time slots left."));
      } else {
        onShowToast(trCurrent(`Đã tìm thấy ${res.proposals.length} vị trí sắp xếp tối ưu!`, `Found ${res.proposals.length} suitable time ${res.proposals.length === 1 ? 'slot' : 'slots'}!`));
      }
    } catch (err) {
      console.error('Lỗi khi chạy tự động xếp lịch:', err);
      onShowToast(formatApiErrorMessage(err, trCurrent('Lỗi khi gọi trợ lý AI xếp lịch!', "Could not generate an AI schedule preview.")));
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
        applyImmediately: true,
      });
      if (!appliedResult.applied || !appliedResult.scheduledCount) {
        setPreviewResult(null);
        setPreviewContext(null);
        onShowToast(trCurrent('Lịch đã thay đổi nên kế hoạch cũ không còn áp dụng được. Hãy tạo bản xem trước mới nhé.', "Your calendar changed, so this plan no longer applies. Generate a new preview."));
        return;
      }
      onShowToast(trCurrent(`🎉 Đã áp dụng ${appliedResult.scheduledCount || 0} công việc vào lịch trình thành công!`, `🎉 Scheduled ${appliedResult.scheduledCount || 0} ${appliedResult.scheduledCount === 1 ? 'task' : 'tasks'} successfully!`));
      onApplied();
      onClose();
    } catch (err) {
      console.error('Lỗi khi áp dụng lịch trình:', err);
      onShowToast(formatApiErrorMessage(err, trCurrent('Không thể áp dụng lịch trình lúc này. Vui lòng thử lại!', "Could not apply the schedule. Please try again.")));
    } finally {
      setIsApplying(false);
    }
  };

  const displayDate = (date: string) => isEnglish
    ? new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    : date;

  const formatSlotTime = (startStr: string, endStr: string) => {
    const s = new Date(startStr);
    const e = new Date(endStr);
    return `${s.getHours().toString().padStart(2, '0')}:${s.getMinutes().toString().padStart(2, '0')} – ${e.getHours().toString().padStart(2, '0')}:${e.getMinutes().toString().padStart(2, '0')}`;
  };

  return createPortal(
    <div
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
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.65)',
        backdropFilter: 'blur(5px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999,
        padding: 16,
        animation: isClosing ? 'modalBackdropFadeOut 0.2s ease-in forwards' : 'modalBackdropFadeIn 0.2s ease-out both',
        pointerEvents: isClosing ? 'none' : 'auto',
      }}
    >
      <div
        onMouseDown={() => {
          backdropMouseDownRef.current = false;
        }}
        role="dialog"
        aria-modal="true"
        aria-label={tr('Tự động xếp lịch thông minh 1 chạm', 'One-click AI scheduling')}
        onClick={(e) => e.stopPropagation()}
        style={{
          background: 'var(--surface)',
          borderRadius: 20,
          border: '1px solid var(--border)',
          width: '100%',
          maxWidth: 620,
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: 'var(--shadow-lg)',
          overflow: 'hidden',
          animation: isClosing
            ? 'modalSlideDown 0.2s cubic-bezier(0.4, 0, 1, 1) forwards'
            : 'modalSlideUp 0.22s cubic-bezier(0.16, 1, 0.3, 1) both',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '18px 24px',
            borderBottom: '1px solid var(--border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'linear-gradient(135deg, rgba(108, 92, 231, 0.08), rgba(59, 130, 246, 0.05))',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                background: 'linear-gradient(135deg, #6C5CE7, #3B82F6)',
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Zap size={20} />
            </div>
            <div>
              <h2 style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--text)' }}>
                {tr("Tự động xếp lịch thông minh 1 chạm", "One-click AI scheduling")}
              </h2>
              <p style={{ fontSize: '0.78rem', color: 'var(--text-3)' }}>
                {tr("AI phân tích thời gian trống và xếp việc theo Ma trận Eisenhower & Giờ làm việc.", "AI finds open time slots and schedules tasks based on the Eisenhower Matrix and your working hours.")}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={tr('Đóng', 'Close')}
            style={{
              padding: 6,
              borderRadius: 8,
              border: 'none',
              background: 'transparent',
              color: 'var(--text-muted)',
              cursor: 'pointer',
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Body content */}
        <div style={{ padding: '20px 24px', overflowY: 'auto', flex: 1 }}>
          {/* Target Date Selector */}
          <div style={{ marginBottom: 18 }}>
            <label style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text)', display: 'block', marginBottom: 8 }}>
              {tr("CHỌN NGÀY CẦN XẾP LỊCH:", "SELECT A DAY TO SCHEDULE:")}
            </label>
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                onClick={() => handleTargetDateChange(getTodayStr())}
                style={{
                  flex: 1,
                  padding: '10px 14px',
                  borderRadius: 10,
                  border: targetDate === getTodayStr() ? '1.5px solid var(--primary)' : '1px solid var(--border)',
                  background: targetDate === getTodayStr() ? 'var(--primary-bg)' : 'var(--surface)',
                  color: targetDate === getTodayStr() ? 'var(--primary)' : 'var(--text)',
                  fontWeight: 700,
                  fontSize: '0.84rem',
                  cursor: 'pointer',
                }}
              >
                {tr("📅 Hôm nay (", "📅 Today (")}{displayDate(getTodayStr())})
              </button>
              <button
                type="button"
                onClick={() => handleTargetDateChange(getTomorrowStr())}
                style={{
                  flex: 1,
                  padding: '10px 14px',
                  borderRadius: 10,
                  border: targetDate === getTomorrowStr() ? '1.5px solid var(--primary)' : '1px solid var(--border)',
                  background: targetDate === getTomorrowStr() ? 'var(--primary-bg)' : 'var(--surface)',
                  color: targetDate === getTomorrowStr() ? 'var(--primary)' : 'var(--text)',
                  fontWeight: 700,
                  fontSize: '0.84rem',
                  cursor: 'pointer',
                }}
              >
                {tr("🚀 Ngày mai (", "🚀 Tomorrow (")}{displayDate(getTomorrowStr())})
              </button>
            </div>
          </div>

          {/* Action Trigger Button */}
          {!previewResult && (
            <button
              type="button"
              onClick={handleGeneratePreview}
              disabled={isLoading}
              style={{
                width: '100%',
                padding: '12px 20px',
                borderRadius: 12,
                background: 'var(--primary)',
                color: 'var(--on-primary)',
                fontSize: '0.92rem',
                fontWeight: 700,
                border: 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 10,
                cursor: isLoading ? 'not-allowed' : 'pointer',
                marginBottom: 16,
              }}
            >
              {isLoading ? (
                <>
                  <Loader2 size={18} className="spin-animate" />
                  <span>{tr("AI đang tìm khoảng trống & tối ưu ma trận...", "AI is finding open time slots and prioritizing tasks...")}</span>
                </>
              ) : (
                <>
                  <Sparkles size={18} />
                  <span>{tr("Phân tích & Tự động tạo lịch trình", "Generate AI schedule")}</span>
                </>
              )}
            </button>
          )}

          {/* AI Strategy Preview */}
          {previewResult && (
            <div>
              <div
                style={{
                  padding: '12px 16px',
                  borderRadius: 12,
                  background: 'var(--primary-bg)',
                  border: '1px solid color-mix(in srgb, var(--primary) 26%, var(--border))',
                  marginBottom: 16,
                  fontSize: '0.84rem',
                  color: 'var(--text)',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 10,
                }}
              >
                <Sparkles size={18} style={{ flexShrink: 0, marginTop: 2, color: 'var(--primary)' }} />
                <div>
                  <div style={{ fontWeight: 700, marginBottom: 2 }}>{tr("Kế hoạch xếp lịch của AI:", "AI scheduling plan:")}</div>
                  <div>{isEnglish ? englishScheduleSummary(previewResult.aiStrategySummary, displayDate(previewResult.targetDate)) : previewResult.aiStrategySummary}</div>
                </div>
              </div>

              <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text)', marginBottom: 8, display: 'flex', justifyContent: 'space-between' }}>
                <span>{tr(
                  `DANH SÁCH ${previewResult.proposals.length} CÔNG VIỆC ĐƯỢC XẾP:`,
                  `${previewResult.proposals.length} ${previewResult.proposals.length === 1 ? 'TASK' : 'TASKS'} TO SCHEDULE:`,
                )}</span>
                <button
                  type="button"
                  onClick={handleGeneratePreview}
                  style={{ color: 'var(--primary)', cursor: 'pointer', fontSize: '0.78rem' }}
                >
                  {tr("Xếp lại", "Regenerate")}
                </button>
              </div>

              {previewResult.proposals.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '24px 0', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
                  {tr("Không còn công việc chờ xử lý trong danh sách.", "No pending tasks to schedule.")}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 300, overflowY: 'auto', paddingRight: 4 }}>
                  {previewResult.proposals.map((p, idx) => (
                    <div
                      key={idx}
                      style={{
                        padding: '12px 14px',
                        borderRadius: 12,
                        background: 'var(--border-light)',
                        border: '1px solid var(--border)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text)' }}>
                          {p.title}
                        </div>
                        <div
                          style={{
                            fontSize: '0.74rem',
                            fontWeight: 700,
                            padding: '3px 8px',
                            borderRadius: 6,
                            background: 'var(--surface)',
                            color: 'var(--primary)',
                            border: '1px solid var(--border)',
                          }}
                        >
                          ⏰ {formatSlotTime(p.startTime, p.endTime)} ({p.durationMinutes}{tr('p', ' min')})
                        </div>
                      </div>

                      <div style={{ fontSize: '0.76rem', color: 'var(--text-3)', display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span
                          style={{
                            padding: '2px 7px',
                            borderRadius: 5,
                            background: p.eisenhowerQuadrant === 'DO_FIRST'
                              ? 'color-mix(in srgb, #EF4444 15%, var(--surface))'
                              : 'color-mix(in srgb, #6366F1 15%, var(--surface))',
                            color: p.eisenhowerQuadrant === 'DO_FIRST' ? '#EF4444' : 'var(--primary)',
                            fontWeight: 700,
                            fontSize: '0.7rem',
                          }}
                        >
                          {p.eisenhowerQuadrant === 'DO_FIRST'
                            ? tr('Q1: Làm ngay', 'Q1: Do first')
                            : isEnglish && p.eisenhowerQuadrant === 'DELEGATE'
                              ? 'Q3: Delegate'
                              : isEnglish && p.eisenhowerQuadrant === 'DONT_DO'
                                ? 'Q4: Do not do'
                                : tr('Q2: Lên lịch', 'Q2: Schedule')}
                        </span>
                        <span>• {isEnglish ? englishSlotRationale(p.slotRationale) : p.slotRationale}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '14px 24px',
            borderTop: '1px solid var(--border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: 12,
            background: 'var(--surface)',
          }}
        >
          <button
            type="button"
            onClick={onClose}
            style={{
              padding: '9px 18px',
              borderRadius: 10,
              border: '1px solid var(--border)',
              background: 'transparent',
              color: 'var(--text-3)',
              fontWeight: 600,
              fontSize: '0.86rem',
              cursor: 'pointer',
            }}
          >
            {tr("Đóng", "Close")}
          </button>

          {previewResult && previewResult.proposals.length > 0 && (
            <button
              type="button"
              onClick={handleApplySchedule}
              disabled={isApplying || isLoading}
              style={{
                padding: '9px 24px',
                borderRadius: 10,
                border: 'none',
                background: '#10B981',
                color: '#fff',
                fontWeight: 700,
                fontSize: '0.88rem',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                cursor: isApplying || isLoading ? 'not-allowed' : 'pointer',
                boxShadow: '0 4px 12px rgba(16, 185, 129, 0.3)',
              }}
            >
              {isApplying ? (
                <>
                  <Loader2 size={16} className="spin-animate" />
                  <span>{tr("Đang ghi vào lịch trình...", "Saving to your calendar...")}</span>
                </>
              ) : (
                <>
                  <CheckCircle2 size={16} />
                  <span>{tr("Xác nhận áp dụng vào Lịch trình", "Confirm and apply schedule")}</span>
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
