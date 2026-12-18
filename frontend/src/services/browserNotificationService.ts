import type { NotificationItem } from './notificationService';
import { isEnglishActive } from '../i18n/locale';
import { localizeNotificationText } from '../i18n/notificationText';
import { TimeBlock } from '../types';

export type BrowserNotifPermission = NotificationPermission | 'unsupported';

export interface NotificationPrefSnapshot {
  enabled: boolean;
  reminderMinutesBefore: number;
  dndStartTime: string; // HH:mm
  dndEndTime: string;   // HH:mm
}

const NOTIFIED_BACKEND_IDS_KEY = 'smarttask_os_notified_backend_ids';
const NOTIFIED_BLOCK_KEYS_KEY = 'smarttask_os_notified_block_keys';
const PREF_SNAPSHOT_KEY = 'smarttask_os_notif_prefs';

let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;

function parseMinutes(hhmm?: string): number | null {
  if (!hhmm) return null;
  const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function isWithinQuietHours(dndStart?: string, dndEnd?: string, now = new Date()): boolean {
  const start = parseMinutes(dndStart);
  const end = parseMinutes(dndEnd);
  if (start === null || end === null || start === end) return false;
  const current = now.getHours() * 60 + now.getMinutes();
  if (start < end) {
    return current >= start && current < end;
  }
  return current >= start || current < end;
}

function readIdSet(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function writeIdSet(key: string, set: Set<string>, maxEntries = 200): void {
  try {
    const arr = Array.from(set).slice(-maxEntries);
    localStorage.setItem(key, JSON.stringify(arr));
  } catch {
    // ignore quota errors
  }
}

export const browserNotificationService = {
  isSupported(): boolean {
    return typeof window !== 'undefined' && 'Notification' in window;
  },

  getPermission(): BrowserNotifPermission {
    if (!this.isSupported()) return 'unsupported';
    return window.Notification.permission;
  },

  async ensureServiceWorker(): Promise<ServiceWorkerRegistration | null> {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
    if (!swRegistrationPromise) {
      swRegistrationPromise = navigator.serviceWorker
        .register('/sw-notifications.js')
        .catch(() => null);
    }
    return swRegistrationPromise;
  },

  async requestPermission(): Promise<BrowserNotifPermission> {
    if (!this.isSupported()) return 'unsupported';
    if (window.Notification.permission === 'granted') {
      await this.ensureServiceWorker();
      return 'granted';
    }
    try {
      const result = await window.Notification.requestPermission();
      if (result === 'granted') {
        await this.ensureServiceWorker();
      }
      return result;
    } catch {
      return window.Notification.permission;
    }
  },

  savePrefSnapshot(snapshot: NotificationPrefSnapshot): void {
    try {
      localStorage.setItem(PREF_SNAPSHOT_KEY, JSON.stringify(snapshot));
    } catch {
      // ignore
    }
  },

  getPrefSnapshot(): NotificationPrefSnapshot {
    try {
      const raw = localStorage.getItem(PREF_SNAPSHOT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          enabled: parsed.enabled !== false,
          reminderMinutesBefore: Number(parsed.reminderMinutesBefore) || 15,
          dndStartTime: parsed.dndStartTime || '22:00',
          dndEndTime: parsed.dndEndTime || '07:00',
        };
      }
    } catch {
      // ignore
    }
    return {
      enabled: true,
      reminderMinutesBefore: 15,
      dndStartTime: '22:00',
      dndEndTime: '07:00',
    };
  },

  async sendOsNotification(options: {
    title: string;
    body: string;
    tag?: string;
    taskId?: number;
    bypassQuietHours?: boolean;
  }): Promise<boolean> {
    if (!this.isSupported() || window.Notification.permission !== 'granted') {
      return false;
    }

    const prefs = this.getPrefSnapshot();
    if (!options.bypassQuietHours) {
      if (!prefs.enabled) return false;
      if (isWithinQuietHours(prefs.dndStartTime, prefs.dndEndTime)) return false;
    }

    const notifOptions: NotificationOptions = {
      body: options.body,
      icon: '/brand/favicon.png',
      badge: '/brand/favicon.png',
      tag: options.tag,
      silent: false,
      data: options.taskId ? { taskId: options.taskId } : undefined,
    };

    try {
      const reg = await this.ensureServiceWorker();
      if (reg && 'showNotification' in reg) {
        await reg.showNotification(options.title, notifOptions);
        return true;
      }
    } catch {
      // fallback to direct Notification constructor below
    }

    try {
      const n = new window.Notification(options.title, notifOptions);
      n.onclick = () => {
        window.focus();
        if (options.taskId) {
          window.dispatchEvent(new CustomEvent('smarttask:focus-task', { detail: options.taskId }));
        }
        n.close();
      };
      return true;
    } catch {
      return false;
    }
  },

  /**
   * Đẩy các thông báo mới chưa đọc từ máy chủ lên Notification Center của hệ điều hành (khử trùng lặp theo ID).
   */
  async dispatchNewBackendNotifications(items: NotificationItem[]): Promise<void> {
    if (!this.isSupported() || window.Notification.permission !== 'granted') return;
    const prefs = this.getPrefSnapshot();
    if (!prefs.enabled || isWithinQuietHours(prefs.dndStartTime, prefs.dndEndTime)) return;

    const seen = readIdSet(NOTIFIED_BACKEND_IDS_KEY);
    // Lần đầu tiên chạy trên máy: chỉ đánh dấu các thông báo cũ hơn 5 phút là đã thấy để tránh xả hàng loạt
    const fiveMinAgo = Date.now() - 5 * 60 * 1000;
    const unreadFresh = items.filter((item) => !item.isRead && !seen.has(String(item.id)));

    let pushed = 0;
    for (const item of unreadFresh) {
      const createdMs = item.createdAt ? new Date(item.createdAt).getTime() : Date.now();
      seen.add(String(item.id));
      if (Number.isFinite(createdMs) && createdMs < fiveMinAgo && seen.size <= items.length) {
        continue;
      }
      if (pushed < 3) {
        const text = localizeNotificationText(item, isEnglishActive());
        await this.sendOsNotification({
          title: `SmartTask · ${text.title}`,
          body: text.message,
          tag: `smarttask-notif-${item.id}`,
          taskId: item.taskId,
        });
        pushed++;
      }
    }
    writeIdSet(NOTIFIED_BACKEND_IDS_KEY, seen);
  },

  /**
   * Kiểm tra cục bộ các lịch trình sắp bắt đầu trong vòng `reminderMinutesBefore` phút và đẩy thông báo ra OS.
   */
  async checkUpcomingBlocks(blocks: TimeBlock[], isEnglish = false): Promise<void> {
    if (!this.isSupported() || window.Notification.permission !== 'granted') return;
    const prefs = this.getPrefSnapshot();
    if (!prefs.enabled || isWithinQuietHours(prefs.dndStartTime, prefs.dndEndTime)) return;

    const nowMs = Date.now();
    const leadMs = Math.max(1, prefs.reminderMinutesBefore) * 60 * 1000;
    const seenBlocks = readIdSet(NOTIFIED_BLOCK_KEYS_KEY);

    for (const block of blocks) {
      if (!block.startTime || block.status === 'COMPLETED' || block.status === 'CANCELLED') continue;
      const startMs = new Date(block.startTime).getTime();
      if (!Number.isFinite(startMs)) continue;
      const diffMs = startMs - nowMs;
      if (diffMs > 0 && diffMs <= leadMs) {
        const dedupKey = `${block.id}:${block.startTime}`;
        if (seenBlocks.has(dedupKey)) continue;
        seenBlocks.add(dedupKey);
        const minsLeft = Math.max(1, Math.round(diffMs / 60000));
        const timeStr = new Date(block.startTime).toLocaleTimeString(isEnglish ? 'en-US' : 'vi-VN', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        });
        const title = block.isLocked
          ? (isEnglish ? 'Upcoming Private Event' : 'Lịch trình riêng tư sắp diễn ra')
          : block.title;
        await this.sendOsNotification({
          title: isEnglish ? `Upcoming in ${minsLeft}m: ${title}` : `Sắp diễn ra (${minsLeft} phút nữa): ${title}`,
          body: isEnglish
            ? `Starts at ${timeStr}. Click to open SmartTask.`
            : `Bắt đầu lúc ${timeStr}. Nhấn để mở trong SmartTask.`,
          tag: `smarttask-block-${block.id}`,
          taskId: block.taskId || block.id,
        });
      }
    }
    writeIdSet(NOTIFIED_BLOCK_KEYS_KEY, seenBlocks);
  },
};
