import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  Link2,
  Loader2,
  LogOut,
  Mail,
  RefreshCw,
  Send,
  Share2,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  scheduleShareService,
  TaskShareDetails,
} from '../services/scheduleShareService';
import { formatApiErrorMessage } from '../utils/apiErrorHandler';
import { buildScheduleShareUrl } from '../utils/appUrl';
import { useModalAnimation } from '../hooks/useModalAnimation';
import './ScheduleShareModal.css';

interface ScheduleShareModalProps {
  isOpen: boolean;
  taskId: number | null;
  initialTitle?: string;
  onClose: () => void;
  onShareUpdated?: () => void;
}

const getInitials = (name?: string | null) => {
  const parts = (name || 'U').trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return (name || 'U').slice(0, 2).toUpperCase();
};

export const ScheduleShareModal: React.FC<ScheduleShareModalProps> = ({
  isOpen,
  taskId,
  initialTitle,
  onClose,
  onShareUpdated,
}) => {
  const { shouldRender, isClosing } = useModalAnimation(isOpen, 200);
  const [cachedTaskId, setCachedTaskId] = useState<number | null>(taskId);
  const [cachedTitle, setCachedTitle] = useState<string | undefined>(initialTitle);
  const effectiveTaskId = taskId ?? cachedTaskId;
  const effectiveTitle = initialTitle || cachedTitle;

  useEffect(() => {
    if (taskId) setCachedTaskId(taskId);
    if (initialTitle) setCachedTitle(initialTitle);
  }, [taskId, initialTitle]);

  const [details, setDetails] = useState<TaskShareDetails | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteMessage, setInviteMessage] = useState('');
  const [isInviting, setIsInviting] = useState(false);

  const [isLinkBusy, setIsLinkBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState<'url' | 'code' | null>(null);
  const [busyShareId, setBusyShareId] = useState<number | null>(null);

  const loadSeqRef = useRef(0);

  const loadDetails = useCallback(async () => {
    if (!effectiveTaskId) return;
    const seq = ++loadSeqRef.current;
    setIsLoading(true);
    setError(null);
    try {
      const data = await scheduleShareService.getTaskShareDetails(effectiveTaskId);
      if (seq !== loadSeqRef.current) return;
      setDetails(data);
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError(formatApiErrorMessage(err, 'Không thể tải thông tin chia sẻ lịch trình.'));
    } finally {
      if (seq === loadSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, [effectiveTaskId]);

  useEffect(() => {
    setDetails(null);
    if (!isOpen || !effectiveTaskId) {
      loadSeqRef.current++;
      setError(null);
      setNotice(null);
      return;
    }
    void loadDetails();
  }, [isOpen, effectiveTaskId, loadDetails]);

  if (!shouldRender || !effectiveTaskId || typeof document === 'undefined') return null;

  const shareUrl = details?.shareCode
    ? buildScheduleShareUrl(details.shareCode)
    : '';

  const handleCopy = async (text: string, type: 'url' | 'code') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(type);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setNotice('Không thể tự động sao chép, vui lòng bôi đen để copy thủ công.');
    }
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) {
      setError('Vui lòng nhập email người nhận.');
      return;
    }
    setIsInviting(true);
    setError(null);
    setNotice(null);
    try {
      await scheduleShareService.inviteByEmail(effectiveTaskId, {
        email: inviteEmail.trim(),
        permission: 'VIEWER',
        message: inviteMessage.trim() || undefined,
      });
      setInviteEmail('');
      setInviteMessage('');
      setNotice('Đã gửi lời mời chia sẻ lịch (chỉ xem & lưu vào lịch).');
      await loadDetails();
      onShareUpdated?.();
    } catch (err) {
      setError(formatApiErrorMessage(err, 'Không thể gửi lời mời.'));
    } finally {
      setIsInviting(false);
    }
  };

  const handleConfigureLink = async (payload: {
    enabled: boolean;
    regenerate?: boolean;
  }) => {
    setIsLinkBusy(true);
    setError(null);
    try {
      const updated = await scheduleShareService.configureShareLink(effectiveTaskId, {
        ...payload,
        permission: 'VIEWER',
      });
      setDetails(updated);
      onShareUpdated?.();
    } catch (err) {
      setError(formatApiErrorMessage(err, 'Không thể cập nhật liên kết chia sẻ.'));
    } finally {
      setIsLinkBusy(false);
    }
  };

  const handleRemoveParticipant = async (shareId: number) => {
    setBusyShareId(shareId);
    setError(null);
    try {
      await scheduleShareService.removeParticipant(effectiveTaskId, shareId);
      await loadDetails();
      onShareUpdated?.();
    } catch (err) {
      setError(formatApiErrorMessage(err, 'Không thể xóa người tham gia.'));
    } finally {
      setBusyShareId(null);
    }
  };

  const handleLeave = async () => {
    setIsLoading(true);
    setError(null);
    try {
      await scheduleShareService.leaveSharedTask(effectiveTaskId);
      onShareUpdated?.();
      onClose();
    } catch (err) {
      setError(formatApiErrorMessage(err, 'Không thể rời khỏi lịch trình này.'));
      setIsLoading(false);
    }
  };

  const statusLabel = (st: string) => {
    if (st === 'ACCEPTED') return 'Đã lưu vào lịch';
    if (st === 'DECLINED') return 'Đã từ chối';
    return 'Chờ phản hồi';
  };

  return createPortal(
    <div
      className={`schedule-share-backdrop ${isClosing ? 'closing' : ''}`}
      onClick={onClose}
    >
      <div
        className={`schedule-share-modal ${isClosing ? 'closing' : ''}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="schedule-share-header">
          <div className="schedule-share-header-left">
            <span className="schedule-share-icon-badge">
              <Share2 size={16} />
            </span>
            <div>
              <h3>Chia sẻ lịch trình</h3>
              <p className="schedule-share-subtitle">
                {details?.taskTitle || effectiveTitle || 'Lịch trình cá nhân'}
              </p>
            </div>
          </div>
          <button type="button" className="schedule-share-close" onClick={onClose} aria-label="Đóng">
            <X size={17} />
          </button>
        </div>

        <div className="schedule-share-body">
          {error && <div className="schedule-share-alert is-error">{error}</div>}
          {notice && <div className="schedule-share-alert is-success">{notice}</div>}

          {isLoading && !details ? (
            <div className="schedule-share-loading">
              <Loader2 size={18} className="schedule-share-spin" />
              <span>Đang tải danh sách chia sẻ...</span>
            </div>
          ) : details ? (
            <>
              {details.canManage && (
                <form className="schedule-share-invite-card" onSubmit={handleInviteSubmit}>
                  <div className="schedule-share-section-title">
                    <Mail size={14} /> Mời qua email SmartTask
                  </div>
                  <div className="schedule-share-invite-row">
                    <input
                      type="email"
                      className="schedule-share-input"
                      placeholder="banbe@gmail.com..."
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      disabled={isInviting}
                    />
                    <button
                      type="submit"
                      className="schedule-share-btn-primary"
                      disabled={isInviting || !inviteEmail.trim()}
                    >
                      {isInviting ? <Loader2 size={14} className="schedule-share-spin" /> : <Send size={14} />}
                      Chia sẻ
                    </button>
                  </div>
                  <p className="schedule-share-hint">
                    Người nhận chỉ có quyền xem và lưu lịch này vào lịch cá nhân của họ.
                  </p>
                  <input
                    type="text"
                    className="schedule-share-input schedule-share-message-input"
                    placeholder="Lời nhắn kèm theo lời mời (tùy chọn)..."
                    value={inviteMessage}
                    onChange={(e) => setInviteMessage(e.target.value)}
                    maxLength={255}
                    disabled={isInviting}
                  />
                </form>
              )}

              {details.canManage && (
                <div className="schedule-share-link-card">
                  <div className="schedule-share-link-top">
                    <div className="schedule-share-section-title">
                      <Link2 size={14} /> Liên kết mời nhanh
                    </div>
                    <button
                      type="button"
                      className={`schedule-share-toggle-btn ${details.shareCode ? 'is-on' : ''}`}
                      disabled={isLinkBusy}
                      onClick={() =>
                        handleConfigureLink({
                          enabled: !details.shareCode,
                        })
                      }
                    >
                      {details.shareCode ? 'Đang bật chia sẻ' : 'Bật liên kết'}
                    </button>
                  </div>

                  {details.shareCode ? (
                    <div className="schedule-share-link-active">
                      <div className="schedule-share-link-url-row">
                        <input
                          type="text"
                          readOnly
                          className="schedule-share-input is-readonly"
                          value={shareUrl}
                          onFocus={(e) => e.target.select()}
                        />
                        <button
                          type="button"
                          className="schedule-share-btn-outline"
                          onClick={() => handleCopy(shareUrl, 'url')}
                          title="Sao chép liên kết"
                        >
                          {copiedKey === 'url' ? <Check size={14} /> : <Copy size={14} />}
                          {copiedKey === 'url' ? 'Đã chép' : 'Chép link'}
                        </button>
                      </div>
                      <div className="schedule-share-link-meta-row">
                        <button
                          type="button"
                          className="schedule-share-code-pill"
                          onClick={() => handleCopy(details.shareCode!, 'code')}
                          title="Bấm để sao chép mã chia sẻ"
                        >
                          Mã: <strong>{details.shareCode}</strong>
                          {copiedKey === 'code' ? <Check size={12} /> : <Copy size={12} />}
                        </button>
                        <div className="schedule-share-link-controls">
                          <span className="schedule-share-perm-pill">Chỉ xem & lưu lịch</span>
                          <button
                            type="button"
                            className="schedule-share-icon-btn"
                            disabled={isLinkBusy}
                            onClick={() =>
                              handleConfigureLink({
                                enabled: true,
                                regenerate: true,
                              })
                            }
                            title="Tạo mã mới (vô hiệu hóa link cũ)"
                          >
                            <RefreshCw size={13} className={isLinkBusy ? 'schedule-share-spin' : ''} />
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p className="schedule-share-hint">
                      Bật liên kết để người có link hoặc mã <code>SCH-...</code> có thể xem trước và lưu vào lịch của họ (chỉ xem).
                    </p>
                  )}
                </div>
              )}

              {details.participants.length > 0 && (
                <div className="schedule-share-participants">
                  <div className="schedule-share-section-title">
                    <Users size={14} /> Đã chia sẻ với ({details.participants.length})
                  </div>

                  <div className="schedule-share-person-list">
                    {details.participants.map((p) => (
                      <div key={p.shareId} className="schedule-share-person-row">
                        <div className="schedule-share-avatar is-guest">
                          {p.avatarUrl ? <img src={p.avatarUrl} alt={p.fullName} /> : getInitials(p.fullName)}
                        </div>
                        <div className="schedule-share-person-info">
                          <div className="schedule-share-person-name">
                            <span>{p.fullName}</span>
                            <span className={`schedule-share-status is-${p.status.toLowerCase()}`}>
                              {statusLabel(p.status)}
                            </span>
                          </div>
                          {p.email && <div className="schedule-share-person-email">{p.email}</div>}
                          {p.message && <div className="schedule-share-person-msg">"{p.message}"</div>}
                        </div>

                        <div className="schedule-share-person-actions">
                          <span className="schedule-share-perm-pill">Chỉ xem</span>
                          {details.canManage && (
                            <button
                              type="button"
                              className="schedule-share-icon-btn is-danger"
                              disabled={busyShareId === p.shareId}
                              onClick={() => handleRemoveParticipant(p.shareId)}
                              title="Thu hồi chia sẻ"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : null}
        </div>

        <div className="schedule-share-footer">
          {details && !details.canManage && details.myPermission !== 'NONE' && (
            <button type="button" className="schedule-share-btn-danger" onClick={handleLeave}>
              <LogOut size={14} /> Rời khỏi lịch trình
            </button>
          )}
          <button type="button" className="schedule-share-btn-outline" onClick={onClose}>
            Đóng
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
