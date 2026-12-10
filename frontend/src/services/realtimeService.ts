/**
 * Event-driven Realtime Sync Client (Server-Sent Events) cho Web Frontend.
 * Kết nối qua fetch ReadableStream kèm Authorization Bearer JWT (không gửi token qua URL),
 * tự động khôi phục kết nối theo exponential backoff và phát sự kiện tới các component đang mở.
 */

export type RealtimeDomain =
  | 'SYSTEM'
  | 'TASKS'
  | 'NOTES'
  | 'WORKSPACES'
  | 'CATEGORIES'
  | 'HABITS'
  | 'NOTIFICATIONS'
  | 'PREFERENCES'
  | 'TIME_SLOTS'
  | 'SHARES'
  | 'TEAM'
  | 'PROFILE';

export interface RealtimeSyncEvent {
  domain: RealtimeDomain | string;
  action: string;
  entityId?: number | null;
  workspaceId?: number | null;
  timestamp: number;
}

type RealtimeListener = (event: RealtimeSyncEvent) => void;

class RealtimeService {
  private abortController: AbortController | null = null;
  private reconnectTimer: number | null = null;
  private retryDelayMs = 1500;
  private isRunning = false;
  private listeners = new Set<RealtimeListener>();
  private onlineHandlerBound = false;

  private getToken(): string | null {
    const raw =
      localStorage.getItem('smarttask_current_user') ||
      sessionStorage.getItem('smarttask_current_user');
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      return typeof parsed?.token === 'string' && parsed.token.trim().length > 0
        ? parsed.token.trim()
        : null;
    } catch {
      return null;
    }
  }

  public start(): void {
    if (this.isRunning) return;
    if (!this.getToken()) return;
    this.isRunning = true;
    this.retryDelayMs = 1500;

    if (!this.onlineHandlerBound && typeof window !== 'undefined') {
      this.onlineHandlerBound = true;
      window.addEventListener('online', this.handleOnline);
    }

    this.connect();
  }

  public stop(): void {
    this.isRunning = false;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    if (this.onlineHandlerBound && typeof window !== 'undefined') {
      this.onlineHandlerBound = false;
      window.removeEventListener('online', this.handleOnline);
    }
  }

  public subscribe(listener: RealtimeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private handleOnline = () => {
    if (!this.isRunning) return;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.retryDelayMs = 1500;
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    this.connect();
  };

  private emit(event: RealtimeSyncEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // isolate subscriber errors
      }
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent<RealtimeSyncEvent>('smarttask:realtime', { detail: event }));
    }
  }

  private scheduleReconnect(): void {
    if (!this.isRunning) return;
    if (this.reconnectTimer !== null) return;
    const delay = this.retryDelayMs;
    this.retryDelayMs = Math.min(this.retryDelayMs * 2, 15000);
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.isRunning) {
        this.connect();
      }
    }, delay);
  }

  private async connect(): Promise<void> {
    if (!this.isRunning) return;
    const token = this.getToken();
    if (!token) {
      this.stop();
      return;
    }

    const controller = new AbortController();
    this.abortController = controller;

    try {
      const response = await fetch('/api/realtime/stream', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'text/event-stream',
          'Cache-Control': 'no-cache',
        },
        signal: controller.signal,
      });

      if (response.status === 401 || response.status === 403) {
        this.stop();
        return;
      }

      if (!response.ok || !response.body) {
        this.scheduleReconnect();
        return;
      }

      // Connected cleanly -> reset backoff
      this.retryDelayMs = 1500;

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let currentEventName = '';
      let currentDataLines: string[] = [];

      const flushFrame = () => {
        if (currentDataLines.length === 0) {
          currentEventName = '';
          return;
        }
        const payloadText = currentDataLines.join('\n').trim();
        const eventName = currentEventName || 'message';
        currentEventName = '';
        currentDataLines = [];

        if (!payloadText || eventName === 'connected') {
          return;
        }

        try {
          const parsed = JSON.parse(payloadText) as RealtimeSyncEvent;
          if (parsed && parsed.domain) {
            this.emit(parsed);
          }
        } catch {
          // ignore malformed frames
        }
      };

      while (this.isRunning) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let newlineIdx = buffer.indexOf('\n');
        while (newlineIdx !== -1) {
          const rawLine = buffer.slice(0, newlineIdx);
          buffer = buffer.slice(newlineIdx + 1);
          const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;

          if (line === '') {
            flushFrame();
          } else if (line.startsWith(':')) {
            // heartbeat comment, ignore
          } else if (line.startsWith('event:')) {
            currentEventName = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            currentDataLines.push(line.slice(5).trimStart());
          }

          newlineIdx = buffer.indexOf('\n');
        }
      }
    } catch (err: any) {
      if (err?.name === 'AbortError' || !this.isRunning) {
        return;
      }
    } finally {
      if (this.abortController === controller) {
        this.abortController = null;
      }
    }

    if (this.isRunning) {
      this.scheduleReconnect();
    }
  }
}

export const realtimeService = new RealtimeService();
