import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Bell, CheckCheck, Clock, Sparkles, CheckCircle2,
  AlertTriangle, Trash2, X, RefreshCw
} from 'lucide-react';
import { notificationService, NotificationItem } from '../services/notificationService';
import { realtimeService } from '../services/realtimeService';
import { formatDateDDMMYYYY } from '../utils/dateTimeFormat';
import { useLanguage } from '../i18n/LanguageContext';
import { useModalAnimation } from '../hooks/useModalAnimation';
import './NotificationDropdown.css';

export type { NotificationItem };

interface NotificationDropdownProps {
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
  isOpen,
  onClose,
  onSelectTask,
  onUnreadCountChange,
  lockedTaskIds,
}: NotificationDropdownProps) {
  const { t, isEnglish } = useLanguage();
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [activeFilter, setActiveFilter] = useState<'ALL' | 'UNREAD'>('ALL');
  const { shouldRender, isClosing: isExiting } = useModalAnimation(isOpen, 190);

  const fetchNotifications = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const list = await notificationService.getNotifications();
      setNotifications(list);
      onUnreadCountChange?.(list.filter((n) => !n.isRead).length);
    } catch (err) {
      console.error('Lỗi khi tải thông báo từ CSDL:', err);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [onUnreadCountChange]);

  useEffect(() => {
    if (!isOpen) return;
    const unsubscribe = realtimeService.subscribe((event) => {
      if (event.domain === 'NOTIFICATIONS' || event.domain === 'SHARES') {
        void fetchNotifications(true);
      }
    });
    return () => unsubscribe();
  }, [isOpen, fetchNotifications]);

  useEffect(() => {
    if (isOpen) {
      fetchNotifications();
    }
  }, [isOpen, fetchNotifications]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications]
  );

  const visibleNotifications = useMemo(
    () => (activeFilter === 'UNREAD' ? notifications.filter((n) => !n.isRead) : notifications),
    [notifications, activeFilter]
  );

  if (!shouldRender) return null;

  const handleEvaluateNow = async () => {
    if (isEvaluating) return;
    setIsEvaluating(true);
    try {
      const updated = await notificationService.evaluateNotifications();
      setNotifications(updated);
      onUnreadCountChange?.(updated.filter((n) => !n.isRead).length);
    } catch (err) {
      console.error('Lỗi đánh giá thông báo:', err);
    } finally {
      setIsEvaluating(false);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await notificationService.markAllAsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      onUnreadCountChange?.(0);
    } catch (err) {
      console.error('Lỗi đánh dấu tất cả thông báo là đã đọc:', err);
    }
  };

  const handleItemClick = async (item: NotificationItem) => {
    if (!item.isRead) {
      try {
        await notificationService.markAsRead(item.id);
        const updated = notifications.map((n) =>
          n.id === item.id ? { ...n, isRead: true } : n
        );
        setNotifications(updated);
        onUnreadCountChange?.(updated.filter((n) => !n.isRead).length);
      } catch (err) {
        console.error('Lỗi cập nhật trạng thái đọc:', err);
      }
    }
    if (item.taskId && onSelectTask) {
      onSelectTask(item.taskId);
      onClose();
    }
  };

  const handleDeleteItem = async (e: React.MouseEvent, id: number) => {
    e.stopPropagation();
    try {
      await notificationService.deleteNotification(id);
      const updated = notifications.filter((n) => n.id !== id);
      setNotifications(updated);
      onUnreadCountChange?.(updated.filter((n) => !n.isRead).length);
    } catch (err) {
      console.error('Lỗi xóa thông báo khỏi CSDL:', err);
    }
  };

  const handleClearAll = async () => {
    try {
      await notificationService.clearAll();
      setNotifications([]);
      onUnreadCountChange?.(0);
    } catch (err) {
      console.error('Lỗi xóa toàn bộ thông báo khỏi CSDL:', err);
    }
  };

  return (
    <div
      className={`notif-panel${isExiting ? ' is-exiting' : ''}`}
      onClick={(e) => e.stopPropagation()}
      role="dialog"
      aria-label="Thông báo"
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
            onClick={handleEvaluateNow}
            disabled={isEvaluating}
            title="Quét & cập nhật thông báo theo lịch trình mới nhất"
            aria-label="Quét lại thông báo"
          >
            <RefreshCw size={14} className={isEvaluating ? 'auth-spin' : undefined} />
          </button>

          {notifications.length > 0 && (
            <button
              type="button"
              className="notif-icon-btn is-danger"
              onClick={handleClearAll}
              title="Xóa tất cả thông báo"
              aria-label="Xóa tất cả thông báo"
            >
              <Trash2 size={14} />
            </button>
          )}

          <button
            type="button"
            className="notif-icon-btn"
            onClick={onClose}
            title="Đóng bảng thông báo"
            aria-label="Đóng"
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
            const cleanTitle = isLockedNotice
              ? (isEnglish ? 'Locked schedule reminder' : 'Nhắc nhở lịch trình đã khóa')
              : stripLeadingEmojis(item.title);
            const cleanMessage = isLockedNotice
              ? (isEnglish ? 'Unlock this schedule to inspect its details.' : 'Mở khóa lịch trình để xem nội dung chi tiết.')
              : stripLeadingEmojis(item.message);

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
