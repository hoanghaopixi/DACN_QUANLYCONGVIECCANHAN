import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { createPortal } from 'react-dom';
import {
  Calendar,
  Check,
  Clock,
  Inbox,
  Link2,
  Loader2,
  LogOut,
  MapPin,
  X,
  XCircle,
} from 'lucide-react';
import {
  ScheduleInvitationItem,
  scheduleShareService,
  ScheduleShareStatus,
} from '../services/scheduleShareService';
import { formatApiErrorMessage } from '../utils/apiErrorHandler';
import { useModalAnimation } from '../hooks/useModalAnimation';
import './ScheduleInvitationsModal.css';

interface ScheduleInvitationsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onResponded?: () => void;
  onOpenTaskOnCalendar?: (taskId: number, startTime?: string | null) => void;
}

const formatTimeRange = (isEnglish: boolean, start?: string | null, end?: string | null, deadline?: string | null) => {
  const dateLocale = isEnglish ? 'en-GB' : 'vi-VN';
  const timeOptions: Intl.DateTimeFormatOptions = {
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Ho_Chi_Minh',
  };
  if (start) {
    const s = new Date(start);
    const dateLabel = s.toLocaleDateString(dateLocale, {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: isEnglish ? 'short' : '2-digit',
      year: 'numeric',
    });
    const startTime = s.toLocaleTimeString(dateLocale, timeOptions);
    if (end) {
      const e = new Date(end);
      const endTime = e.toLocaleTimeString(dateLocale, timeOptions);
      return `${dateLabel} • ${startTime} - ${endTime}`;
    }
    return `${dateLabel} • ${startTime}`;
  }
  if (deadline) {
    const label = new Date(deadline).toLocaleDateString(dateLocale, isEnglish
      ? { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' }
      : { timeZone: 'Asia/Ho_Chi_Minh' });
    return isEnglish ? `Deadline: ${label}` : `Hạn chót: ${label}`;
  }
  return isEnglish ? 'Not scheduled' : 'Chưa gắn khung giờ';
};

export const ScheduleInvitationsModal: React.FC<ScheduleInvitationsModalProps> = ({
  isOpen,
  onClose,
  onResponded,
  onOpenTaskOnCalendar,
}) => {
  const { isEnglish } = useLanguage();
  const tr = (vi: string, en: string) => isEnglish ? en : vi;
  const { shouldRender, isClosing } = useModalAnimation(isOpen, 200);
  const [filter, setFilter] = useState<'PENDING' | 'ACCEPTED' | 'ALL'>('PENDING');
  const [items, setItems] = useState<ScheduleInvitationItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<{ labels: readonly [string, string]; cause?: unknown } | null>(null);
  const [notice, setNotice] = useState<readonly [string, string] | null>(null);

  const [joinCode, setJoinCode] = useState('');
  const [isJoiningCode, setIsJoiningCode] = useState(false);

  const loadSeqRef = useRef(0);

  const loadInvitations = useCallback(async (tabFilter: 'PENDING' | 'ACCEPTED' | 'ALL') => {
    const seq = ++loadSeqRef.current;
    setIsLoading(true);
    setError(null);
    try {
      const data = await scheduleShareService.getIncomingInvitations(tabFilter as ScheduleShareStatus | 'ALL');
      if (seq !== loadSeqRef.current) return;
      setItems(data);
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError({ cause: err, labels: ['Không thể tải danh sách lời mời lịch trình.', 'Could not load schedule invitations.'] });
    } finally {
      if (seq === loadSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!isOpen) {
      loadSeqRef.current++;
      setError(null);
      setNotice(null);
      return;
    }
    void loadInvitations(filter);
  }, [isOpen, filter, loadInvitations]);

  if (!shouldRender || typeof document === 'undefined') return null;

  const handleRespond = async (shareId: number, accept: boolean) => {
    setBusyId(shareId);
    setError(null);
    setNotice(null);
    try {
      await (accept
        ? scheduleShareService.acceptInvitation(shareId)
        : scheduleShareService.declineInvitation(shareId));
      setNotice(accept
        ? ['Đã chấp nhận và đồng bộ vào lịch của bạn.', 'Invitation accepted and synced to your calendar.']
        : ['Đã từ chối lời mời.', 'Invitation declined.']);
      await loadInvitations(filter);
      onResponded?.();
    } catch (err) {
      setError({ cause: err, labels: ['Không thể xử lý phản hồi.', 'Could not respond to the invitation.'] });
    } finally {
      setBusyId(null);
    }
  };

  const handleLeave = async (item: ScheduleInvitationItem) => {
    setBusyId(item.shareId);
    setError(null);
    try {
      await scheduleShareService.leaveSharedTask(item.taskId);
      setNotice([`Đã rời khỏi lịch trình "${item.taskTitle}".`, `You left "${item.taskTitle}".`]);
      await loadInvitations(filter);
      onResponded?.();
    } catch (err) {
      setError({ cause: err, labels: ['Không thể rời khỏi lịch trình.', 'Could not leave the schedule.'] });
    } finally {
      setBusyId(null);
    }
  };

  const handleJoinCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = joinCode.trim();
    const codeMatch = raw.match(/shareSchedule=([^&\s]+)/i);
    let extracted = raw;
    if (codeMatch) {
      try {
        extracted = decodeURIComponent(codeMatch[1]);
      } catch {
        setError({ labels: ['Đường dẫn mời không hợp lệ.', 'The invitation link is invalid.'] });
        return;
      }
    }
    if (!extracted) {
      setError({ labels: ['Vui lòng nhập mã chia sẻ (ví dụ SCH-ABCD1234) hoặc dán đường dẫn mời.', 'Enter a share code (e.g. SCH-ABCD1234) or paste an invitation link.'] });
      return;
    }
    setIsJoiningCode(true);
    setError(null);
    setNotice(null);
    try {
      const joined = await scheduleShareService.joinByShareLink(extracted);
      setJoinCode('');
      setNotice([`Đã tham gia lịch trình "${joined.taskTitle}".`, `You joined "${joined.taskTitle}".`]);
      setFilter('ACCEPTED');
      await loadInvitations('ACCEPTED');
      onResponded?.();
    } catch (err) {
      setError({ cause: err, labels: ['Không thể tham gia bằng mã chia sẻ này.', 'Could not join using this share code.'] });
    } finally {
      setIsJoiningCode(false);
    }
  };

  return createPortal(
    <div
      className={`sched-inv-backdrop ${isClosing ? 'closing' : ''}`}
      onClick={onClose}
    >
      <div
        className={`sched-inv-modal ${isClosing ? 'closing' : ''}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sched-inv-header">
          <div className="sched-inv-header-left">
            <span className="sched-inv-icon">
              <Inbox size={16} />
            </span>
            <div>
              <h3>{tr('Lời mời & Lịch được chia sẻ', 'Invitations & shared schedules')}</h3>
              <p>{tr('Quản lý lời mời tham gia lịch trình từ bạn bè, đồng nghiệp', 'Manage schedule invitations from friends and colleagues')}</p>
            </div>
          </div>
          <button type="button" className="sched-inv-close" onClick={onClose} aria-label={tr('Đóng', 'Close')}>
            <X size={17} />
          </button>
        </div>

        <div className="sched-inv-body">
          <form className="sched-inv-join-bar" onSubmit={handleJoinCode}>
            <Link2 size={14} className="sched-inv-join-ico" />
            <input
              type="text"
              aria-label={tr('Mã chia sẻ hoặc link mời', 'Share code or invitation link')}
              placeholder={tr('Nhập mã SCH-... hoặc dán link chia sẻ để tham gia nhanh...', 'Enter a SCH-… code or paste an invitation link…')}
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
              disabled={isJoiningCode}
            />
            <button type="submit" disabled={isJoiningCode || !joinCode.trim()}>
              {isJoiningCode ? <Loader2 size={13} className="sched-inv-spin" /> : tr('Tham gia', 'Join')}
            </button>
          </form>

          <div className="sched-inv-tabs">
            <button
              type="button"
              className={filter === 'PENDING' ? 'active' : ''}
              onClick={() => setFilter('PENDING')}
            >
              {tr('Chờ phản hồi', 'Pending')}
            </button>
            <button
              type="button"
              className={filter === 'ACCEPTED' ? 'active' : ''}
              onClick={() => setFilter('ACCEPTED')}
            >
              {tr('Đã tham gia', 'Joined')}
            </button>
            <button
              type="button"
              className={filter === 'ALL' ? 'active' : ''}
              onClick={() => setFilter('ALL')}
            >
              {tr('Tất cả', 'All')}
            </button>
          </div>

          {error && <div className="sched-inv-alert is-error">{formatApiErrorMessage(error.cause, tr(...error.labels))}</div>}
          {notice && <div className="sched-inv-alert is-success">{tr(...notice)}</div>}

          {isLoading ? (
            <div className="sched-inv-empty">
              <Loader2 size={18} className="sched-inv-spin" /> {tr('Đang tải lời mời...', 'Loading invitations…')}
            </div>
          ) : items.length === 0 ? (
            <div className="sched-inv-empty">
              <Calendar size={22} />
              <span>
                {filter === 'PENDING'
                  ? tr('Bạn không có lời mời lịch trình nào đang chờ phản hồi.', 'You have no pending schedule invitations.')
                  : tr('Chưa có lịch trình được chia sẻ nào trong mục này.', 'There are no shared schedules in this tab.')}
              </span>
            </div>
          ) : (
            <div className="sched-inv-list">
              {items.map((item) => (
                <div key={item.shareId} className="sched-inv-card">
                  <div className="sched-inv-card-top">
                    <div className="sched-inv-title-row">
                      <strong>{item.taskTitle}</strong>
                      <span className={`sched-inv-perm is-${item.permission.toLowerCase()}`}>
                        {item.permission === 'EDITOR' ? tr('Có thể sửa', 'Can edit') : tr('Chỉ xem', 'View only')}
                      </span>
                    </div>
                    <span className={`sched-inv-status is-${item.status.toLowerCase()}`}>
                      {item.status === 'ACCEPTED'
                        ? tr('Đã tham gia', 'Joined')
                        : item.status === 'DECLINED'
                          ? tr('Đã từ chối', 'Declined')
                          : tr('Chờ phản hồi', 'Pending')}
                    </span>
                  </div>

                  <div className="sched-inv-meta">
                    <span>
                      {tr('Từ:', 'From:')} <b>{item.inviterName}</b>
                      {item.inviterEmail ? ` (${item.inviterEmail})` : ''}
                    </span>
                    <span className="sched-inv-meta-inline">
                      <Clock size={12} /> {formatTimeRange(isEnglish, item.startTime, item.endTime, item.deadline)}
                    </span>
                    {item.locationName && (
                      <span className="sched-inv-meta-inline">
                        <MapPin size={12} /> {item.locationName}
                      </span>
                    )}
                  </div>

                  {item.message && <div className="sched-inv-msg">"{item.message}"</div>}

                  <div className="sched-inv-actions">
                    {item.status === 'PENDING' && (
                      <>
                        <button
                          type="button"
                          className="sched-inv-btn-primary"
                          disabled={busyId === item.shareId}
                          onClick={() => handleRespond(item.shareId, true)}
                        >
                          <Check size={14} /> {tr('Chấp nhận', 'Accept')}
                        </button>
                        <button
                          type="button"
                          className="sched-inv-btn-outline"
                          disabled={busyId === item.shareId}
                          onClick={() => handleRespond(item.shareId, false)}
                        >
                          <XCircle size={14} /> {tr('Từ chối', 'Decline')}
                        </button>
                      </>
                    )}
                    {item.status === 'ACCEPTED' && (
                      <>
                        {onOpenTaskOnCalendar && (
                          <button
                            type="button"
                            className="sched-inv-btn-primary"
                            onClick={() => {
                              onOpenTaskOnCalendar(item.taskId, item.startTime);
                              onClose();
                            }}
                          >
                            <Calendar size={14} /> {tr('Xem trên lịch', 'View on calendar')}
                          </button>
                        )}
                        <button
                          type="button"
                          className="sched-inv-btn-danger"
                          disabled={busyId === item.shareId}
                          onClick={() => handleLeave(item)}
                        >
                          <LogOut size={14} /> {tr('Rời lịch', 'Leave schedule')}
                        </button>
                      </>
                    )}
                    {item.status === 'DECLINED' && (
                      <button
                        type="button"
                        className="sched-inv-btn-outline"
                        disabled={busyId === item.shareId}
                        onClick={() => handleRespond(item.shareId, true)}
                      >
                        <Check size={14} /> {tr('Tham gia lại', 'Rejoin')}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
