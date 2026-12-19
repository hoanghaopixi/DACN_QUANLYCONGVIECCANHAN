import React, { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef } from 'react';
import {
  Bell, CheckCheck, Clock, Sparkles, CheckCircle2,
  AlertTriangle, Trash2, X, RefreshCw
} from 'lucide-react';
import { notificationService, NotificationItem } from '../services/notificationService';
import { getSessionVersion } from '../services/api';
import { authService } from '../services/authService';
import { realtimeService } from '../services/realtimeService';
import { formatDateDDMMYYYY } from '../utils/dateTimeFormat';
import { useLanguage } from '../i18n/LanguageContext';
import { localizeNotificationText } from '../i18n/notificationText';
import { useModalAnimation } from '../hooks/useModalAnimation';
import './NotificationDropdown.css';

export type { NotificationItem };

interface NotificationDropdownProps {
  sessionToken: string | undefined;
  sessionVersion?: number;
  isOpen: boolean;
  onClose: () => void;
  onSelectTask?: (taskId: number) => void;
  onUnreadCountChange?: (count: number) => void;
  lockedTaskIds?: Set<number>;
}

function stripLeadingEmojis(text: string): string {
  return (text || '').replace(/^[\s✓⚠️🎉⏳🔥❌ℹ️💡🔔]+/, '').trim();
}

function formatRelativeTime(dateStr: string | undefined, isEnglish: boolean): string {
  if (!dateStr) return isEnglish ? 'Recently' : 'Gần đây';
  try {
    const created = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - created.getTime();
    if (diffMs < 0) return isEnglish ? 'Just now' : 'Vừa xong';
    const diffSec = Math.floor(diffMs / 1000);
    const diffMin = Math.floor(diffSec / 60);
    const diffHours = Math.floor(diffMin / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffMin < 1) return isEnglish ? 'Just now' : 'Vừa xong';
    if (diffMin < 60) return isEnglish ? `${diffMin}m ago` : `${diffMin} phút trước`;
    if (diffHours < 24) return isEnglish ? `${diffHours}h ago` : `${diffHours} giờ trước`;
    if (diffDays === 1) return isEnglish ? 'Yesterday' : 'Hôm qua';
    if (diffDays < 7) return isEnglish ? `${diffDays}d ago` : `${diffDays} ngày trước`;
    return formatDateDDMMYYYY(created);
  } catch {
    return isEnglish ? 'Recently' : 'Gần đây';
  }
}

function getKindMeta(type: string, t: (key: string) => string): { label: string; toneClass: string; icon: React.ReactNode } {
  switch (type) {
    case 'reminder':
      return { label: t('notif.kindReminder'), toneClass: 'tone-reminder', icon: <Clock size={15} /> };
    case 'ai':
      return { label: t('notif.kindAi'), toneClass: 'tone-ai', icon: <Sparkles size={15} /> };
    case 'alert':
      return { label: t('notif.kindAlert'), toneClass: 'tone-alert', icon: <AlertTriangle size={15} /> };
    case 'success':
      return { label: t('notif.kindSuccess'), toneClass: 'tone-success', icon: <CheckCircle2 size={15} /> };
    default:
      return { label: t('notif.kindSystem'), toneClass: 'tone-ai', icon: <Bell size={15} /> };
  }
}

export default function NotificationDropdown({
  sessionToken,
  sessionVersion,
  isOpen,
  onClose,
  onSelectTask,
  onUnreadCountChange,
  lockedTaskIds,
}: NotificationDropdownProps) {
  const { t, isEnglish } = useLanguage();
  const [list, setList] = useState<NotificationItem[] | null>(null);
  const notifications = list ?? [];
  const sessionScope =
    sessionVersion !== undefined
      ? (sessionToken ? `v:${sessionVersion}` : undefined)
      : sessionToken;
  const activeScope = useRef(sessionScope);
  const latestLoad = useRef(0);
  const mutationRevision = useRef(0);
  const [loading, setLoading] = useState(false);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [activeFilter, setActiveFilter] = useState<'ALL' | 'UNREAD'>('ALL');
  const { shouldRender, isClosing: isExiting } = useModalAnimation(isOpen, 190);

  useLayoutEffect(() => {
    activeScope.current = sessionScope;
    setList(null);
    setIsEvaluating(false);
    return () => {
      activeScope.current = undefined;
      latestLoad.current++;
    };
  }, [sessionScope]);

  const isCurrent = useCallback(() => {
    if (!sessionScope || activeScope.current !== sessionScope) return false;
    const storedToken = authService.getCurrentUser()?.token;
    if (!storedToken) return false;
    return sessionVersion !== undefined
      ? sessionVersion === getSessionVersion()
      : storedToken === sessionScope;
  }, [sessionScope, sessionVersion]);

  const fetchNotifications = useCallback(async (mode: 'open' | 'silent' | 'evaluate') => {
    if (!isCurrent()) return;
    const request = ++latestLoad.current;
    const revision = mutationRevision.current;
    if (mode === 'open') setLoading(true);
    if (mode === 'evaluate') setIsEvaluating(true);
    try {
      const updated = mode === 'evaluate'
        ? await notificationService.evaluateNotifications()
        : await notificationService.getNotifications();
      if (!isCurrent() || request !== latestLoad.current) return;
      // A write committed during the read. Reconcile new arrivals without replaying a stale snapshot.
      if (mutationRevision.current !== revision) {
        void fetchNotifications('silent');
        return;
      }
      setList(updated);
    } catch (err) {
      console.error(mode === 'evaluate' ? 'Lỗi đánh giá thông báo:' : 'Lỗi khi tải thông báo từ CSDL:', err);
    } finally {
      if (isCurrent() && mode === 'open') setLoading(false);
      if (isCurrent() && mode === 'evaluate') setIsEvaluating(false);
    }
  }, [isCurrent]);

  useEffect(() => {
    if (!isOpen) return;
    void fetchNotifications('open');
    return realtimeService.subscribe((event) => {
      if (event.domain === 'NOTIFICATIONS' || event.domain === 'SHARES') {
        void fetchNotifications('silent');
      }
    });
  }, [isOpen, fetchNotifications]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications]
  );

  useLayoutEffect(() => {
    if (list && isCurrent()) onUnreadCountChange?.(unreadCount);
  }, [list, unreadCount, isCurrent, onUnreadCountChange]);

  const visibleNotifications = useMemo(
    () => (activeFilter === 'UNREAD' ? notifications.filter((n) => !n.isRead) : notifications),
    [notifications, activeFilter]
  );

  if (!shouldRender) return null;

  // Read/delete are monotonic: patch only the original targets in the latest list.
  const applyConfirmed = (ids: Set<number>, action: 'read' | 'delete') => {
    if (!isCurrent()) return;
    mutationRevision.current++;
    setList((prev) => {
      if (!prev) return prev;
      return action === 'delete'
        ? prev.filter((n) => !ids.has(n.id))
        : prev.map((n) => ids.has(n.id) ? { ...n, isRead: true } : n);
    });
  };

  const handleMarkAllRead = async () => {
    if (!isCurrent()) return;
    const ids = new Set(notifications.map((n) => n.id));
    try {
      await notificationService.markAllAsRead();
      applyConfirmed(ids, 'read');
    } catch (err) {
      console.error('Lỗi đánh dấu tất cả thông báo là đã đọc:', err);
    }
  };

  const handleItemClick = (item: NotificationItem) => {
    if (!isCurrent()) return;
    if (!item.isRead) {
      void notificationService.markAsRead(item.id)
        .then(() => applyConfirmed(new Set([item.id]), 'read'))
        .catch((err) => console.error('Lỗi cập nhật trạng thái đọc:', err));
    }
    // Navigate on the click, not from a potentially stale workspace callback after the write.
    if (item.taskId && onSelectTask) {
      onSelectTask(item.taskId);
      onClose();
    }
  };

  const handleDeleteItem = async (e: React.MouseEvent, id: number) => {
    e.stopPropagation();
    if (!isCurrent()) return;
    try {
      await notificationService.deleteNotification(id);
      applyConfirmed(new Set([id]), 'delete');
    } catch (err) {
      console.error('Lỗi xóa thông báo khỏi CSDL:', err);
    }
  };

  const handleClearAll = async () => {
    if (!isCurrent()) return;
    const ids = new Set(notifications.map((n) => n.id));
    try {
      await notificationService.clearAll();
      applyConfirmed(ids, 'delete');
    } catch (err) {
      console.error('Lỗi xóa toàn bộ thông báo khỏi CSDL:', err);
    }
  };

  return (
    <div
      className={`notif-panel${isExiting ? ' is-exiting' : ''}`}
      onClick={(e) => e.stopPropagation()}
      role="dialog"
      aria-label={isEnglish ? 'Notifications panel' : 'Bảng thông báo'}
    >
      {/* Header */}
      <div className="notif-header">
        <div className="notif-header-left">
          <Bell size={16} style={{ color: 'var(--primary)' }} />
          <span className="notif-title">{t('notif.title')}</span>
          {unreadCount > 0 && (
            <span className="notif-unread-badge">{unreadCount} {t('notif.newSuffix')}</span>
          )}
        </div>

        <div className="notif-header-actions">
          {unreadCount > 0 && (
            <button
              type="button"
              className="notif-text-btn"
              onClick={handleMarkAllRead}
              title={t('notif.markAllRead')}
            >
              <CheckCheck size={14} />
              <span>{t('notif.markAllRead')}</span>
            </button>
          )}

          <button
            type="button"
            className="notif-icon-btn"
            onClick={() => void fetchNotifications('evaluate')}
            disabled={isEvaluating}
            title={isEnglish ? 'Check for schedule notifications' : 'Quét & cập nhật thông báo theo lịch trình mới nhất'}
            aria-label={isEnglish ? 'Scan for notifications' : 'Quét lại thông báo'}
          >
            <RefreshCw size={14} className={isEvaluating ? 'auth-spin' : undefined} />
          </button>

          {notifications.length > 0 && (
            <button
              type="button"
              className="notif-icon-btn is-danger"
              onClick={handleClearAll}
              title={isEnglish ? 'Delete all notifications' : 'Xóa tất cả thông báo'}
              aria-label={isEnglish ? 'Delete all notifications' : 'Xóa tất cả thông báo'}
            >
              <Trash2 size={14} />
            </button>
          )}

          <button
            type="button"
            className="notif-icon-btn"
            onClick={onClose}
            title={isEnglish ? 'Close notifications' : 'Đóng bảng thông báo'}
            aria-label={isEnglish ? 'Close notifications panel' : 'Đóng bảng thông báo'}
          >
            <X size={15} />
          </button>
        </div>
      </div>

      {/* Filter Tabs */}
      {notifications.length > 0 && (
        <div className="notif-tabs">
          <div className="notif-tab-pills">
            <button
              type="button"
              className={`notif-tab-btn${activeFilter === 'ALL' ? ' is-active' : ''}`}
              onClick={() => setActiveFilter('ALL')}
            >
              {t('notif.all')} ({notifications.length})
            </button>
            <button
              type="button"
              className={`notif-tab-btn${activeFilter === 'UNREAD' ? ' is-active' : ''}`}
              onClick={() => setActiveFilter('UNREAD')}
            >
              {t('notif.unread')} ({unreadCount})
            </button>
          </div>
        </div>
      )}

      {/* List */}
      <div className="notif-list">
        {loading && notifications.length === 0 ? (
          <div className="notif-empty">
            <span>{isEnglish ? 'Loading notifications...' : 'Đang tải thông báo...'}</span>
          </div>
        ) : visibleNotifications.length === 0 ? (
          <div className="notif-empty">
            <Bell size={28} style={{ opacity: 0.3 }} />
            <span>
              {activeFilter === 'UNREAD'
                ? t('notif.emptyUnread')
                : t('notif.emptyAll')}
            </span>
          </div>
        ) : (
          visibleNotifications.map((item) => {
            const kind = getKindMeta(item.type, t);
            const isLockedNotice = item.taskId != null && Boolean(lockedTaskIds?.has(item.taskId));
            const text = isLockedNotice ? null : localizeNotificationText(item, isEnglish);
            const cleanTitle = text
              ? stripLeadingEmojis(text.title)
              : (isEnglish ? 'Locked schedule reminder' : 'Nhắc nhở lịch trình đã khóa');
            const cleanMessage = text
              ? stripLeadingEmojis(text.message)
              : (isEnglish ? 'Unlock this schedule to inspect its details.' : 'Mở khóa lịch trình để xem nội dung chi tiết.');

            return (
              <div
                key={item.id}
                onClick={() => handleItemClick(item)}
                className={`notif-item ${kind.toneClass}${item.isRead ? '' : ' is-unread'}`}
              >
                <div className={`notif-type-box ${kind.toneClass}`}>
                  {kind.icon}
                </div>

                <div className="notif-item-body">
                  <div className="notif-item-top">
                    <span className="notif-item-title">{cleanTitle}</span>
                    <div className="notif-item-controls">
                      {!item.isRead && <span className="notif-unread-dot" title={t('notif.unread')} />}
                      <button
                        type="button"
                        className="notif-del-btn"
                        onClick={(e) => handleDeleteItem(e, item.id)}
                        title={isEnglish ? 'Delete notification' : 'Xóa thông báo'}
                        aria-label={isEnglish ? 'Delete notification' : 'Xóa thông báo'}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>

                  {cleanMessage && <p className="notif-item-msg">{cleanMessage}</p>}

                  <div className="notif-item-meta">
                    <span className="notif-kind-tag">{kind.label}</span>
                    <span>·</span>
                    <span>{formatRelativeTime(item.createdAt, isEnglish)}</span>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Footer Info */}
      {notifications.length > 0 && (
        <div className="notif-footer">
          <span>
            {isEnglish
              ? `Showing ${visibleNotifications.length}/${notifications.length} notifications`
              : `Hiển thị ${visibleNotifications.length}/${notifications.length} thông báo`}
          </span>
        </div>
      )}
    </div>
  );
}
