import React, { useCallback, useEffect, useRef, useState } from 'react';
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

const formatTimeRange = (start?: string | null, end?: string | null, deadline?: string | null) => {
  if (start) {
    const s = new Date(start);
    const dateLabel = s.toLocaleDateString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
    const startTime = s.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
    if (end) {
      const e = new Date(end);
      const endTime = e.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
      return `${dateLabel} • ${startTime} - ${endTime}`;
    }
    return `${dateLabel} • ${startTime}`;
  }
  if (deadline) {
    return `Hạn chót: ${new Date(deadline).toLocaleDateString('vi-VN')}`;
  }
  return 'Chưa gắn khung giờ';
};

export const ScheduleInvitationsModal: React.FC<ScheduleInvitationsModalProps> = ({
  isOpen,
  onClose,
  onResponded,
  onOpenTaskOnCalendar,
}) => {
  const { shouldRender, isClosing } = useModalAnimation(isOpen, 200);
  const [filter, setFilter] = useState<'PENDING' | 'ACCEPTED' | 'ALL'>('PENDING');
  const [items, setItems] = useState<ScheduleInvitationItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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
      setError(formatApiErrorMessage(err, 'Không thể tải danh sách lời mời lịch trình.'));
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
      setNotice(accept ? 'Đã chấp nhận và đồng bộ vào lịch của bạn.' : 'Đã từ chối lời mời.');
      await loadInvitations(filter);
      onResponded?.();
    } catch (err) {
      setError(formatApiErrorMessage(err, 'Không thể xử lý phản hồi.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleLeave = async (item: ScheduleInvitationItem) => {
    setBusyId(item.shareId);
    setError(null);
    try {
      await scheduleShareService.leaveSharedTask(item.taskId);
      setNotice(`Đã rời khỏi lịch trình "${item.taskTitle}".`);
      await loadInvitations(filter);
      onResponded?.();
    } catch (err) {
      setError(formatApiErrorMessage(err, 'Không thể rời khỏi lịch trình.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleJoinCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = joinCode.trim();
    const codeMatch = raw.match(/shareSchedule=([^&\s]+)/i);
    const extracted = codeMatch ? decodeURIComponent(codeMatch[1]) : raw;
    if (!extracted) {
      setError('Vui lòng nhập mã chia sẻ (ví dụ SCH-ABCD1234) hoặc dán đường dẫn mời.');
      return;
    }
    setIsJoiningCode(true);
    setError(null);
    setNotice(null);
    try {
      const joined = await scheduleShareService.joinByShareLink(extracted);
      setJoinCode('');
      setNotice(`Đã tham gia lịch trình "${joined.taskTitle}".`);
      setFilter('ACCEPTED');
      await loadInvitations('ACCEPTED');
      onResponded?.();
    } catch (err) {
      setError(formatApiErrorMessage(err, 'Không thể tham gia bằng mã chia sẻ này.'));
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
              <h3>Lời mời & Lịch được chia sẻ</h3>
              <p>Quản lý lời mời tham gia lịch trình từ bạn bè, đồng nghiệp</p>
            </div>
          </div>
          <button type="button" className="sched-inv-close" onClick={onClose} aria-label="Đóng">
            <X size={17} />
          </button>
        </div>

        <div className="sched-inv-body">
          <form className="sched-inv-join-bar" onSubmit={handleJoinCode}>
            <Link2 size={14} className="sched-inv-join-ico" />
            <input
              type="text"
              placeholder="Nhập mã SCH-... hoặc dán link chia sẻ để tham gia nhanh..."
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
              disabled={isJoiningCode}
            />
            <button type="submit" disabled={isJoiningCode || !joinCode.trim()}>
              {isJoiningCode ? <Loader2 size={13} className="sched-inv-spin" /> : 'Tham gia'}
            </button>
          </form>

          <div className="sched-inv-tabs">
            <button
              type="button"
              className={filter === 'PENDING' ? 'active' : ''}
              onClick={() => setFilter('PENDING')}
            >
              Chờ phản hồi
            </button>
            <button
              type="button"
              className={filter === 'ACCEPTED' ? 'active' : ''}
              onClick={() => setFilter('ACCEPTED')}
            >
              Đã tham gia
            </button>
            <button
              type="button"
              className={filter === 'ALL' ? 'active' : ''}
              onClick={() => setFilter('ALL')}
            >
              Tất cả
            </button>
          </div>

          {error && <div className="sched-inv-alert is-error">{error}</div>}
          {notice && <div className="sched-inv-alert is-success">{notice}</div>}

          {isLoading ? (
            <div className="sched-inv-empty">
              <Loader2 size={18} className="sched-inv-spin" /> Đang tải lời mời...
            </div>
          ) : items.length === 0 ? (
            <div className="sched-inv-empty">
              <Calendar size={22} />
              <span>
                {filter === 'PENDING'
                  ? 'Bạn không có lời mời lịch trình nào đang chờ phản hồi.'
                  : 'Chưa có lịch trình được chia sẻ nào trong mục này.'}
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
                        {item.permission === 'EDITOR' ? 'Có thể sửa' : 'Chỉ xem'}
                      </span>
                    </div>
                    <span className={`sched-inv-status is-${item.status.toLowerCase()}`}>
                      {item.status === 'ACCEPTED'
                        ? 'Đã tham gia'
                        : item.status === 'DECLINED'
                          ? 'Đã từ chối'
                          : 'Chờ phản hồi'}
                    </span>
                  </div>

                  <div className="sched-inv-meta">
                    <span>
                      Từ: <b>{item.inviterName}</b>
                      {item.inviterEmail ? ` (${item.inviterEmail})` : ''}
                    </span>
                    <span className="sched-inv-meta-inline">
                      <Clock size={12} /> {formatTimeRange(item.startTime, item.endTime, item.deadline)}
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
                          <Check size={14} /> Chấp nhận
                        </button>
                        <button
                          type="button"
                          className="sched-inv-btn-outline"
                          disabled={busyId === item.shareId}
                          onClick={() => handleRespond(item.shareId, false)}
                        >
                          <XCircle size={14} /> Từ chối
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
                            <Calendar size={14} /> Xem trên lịch
                          </button>
                        )}
                        <button
                          type="button"
                          className="sched-inv-btn-danger"
                          disabled={busyId === item.shareId}
                          onClick={() => handleLeave(item)}
                        >
                          <LogOut size={14} /> Rời lịch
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
                        <Check size={14} /> Tham gia lại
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
