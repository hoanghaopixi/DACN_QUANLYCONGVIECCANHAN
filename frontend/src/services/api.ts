import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { isEnglishActive } from '../i18n/locale';
import { sanitizeRequestParams } from '../utils/inputSecurity';

const AUTH_CREDENTIAL_PATHS = [
  '/auth/login',
  '/auth/logout',
  '/auth/register',
  '/auth/google',
  '/auth/forgot-password',
  '/auth/verify-otp',
  '/auth/reset-password',
  '/auth/verify-password',
  '/auth/change-password',
  '/auth/set-password',
  '/auth/email-verification',
];

export const CURRENT_USER_KEY = 'smarttask_current_user';
const CLIENT_LOGIN_ID_FIELD = '_clientLoginId';
const PROFILE_WRITE_ID_FIELD = '_profileWriteId';

export interface ActiveStoredSession {
  token: string | null;
  email: string | null;
  clientLoginId: string | null;
  profileWriteId: string | null;
  storageType: 'local' | 'session' | null;
  parsed: Record<string, any> | null;
}

export function generateOpaqueSessionId(): string {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.crypto) {
      if (typeof globalThis.crypto.randomUUID === 'function') {
        return globalThis.crypto.randomUUID();
      }
      if (typeof globalThis.crypto.getRandomValues === 'function') {
        const bytes = new Uint8Array(16);
        globalThis.crypto.getRandomValues(bytes);
        return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      }
    }
  } catch {
    // Fallback below
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function stripInternalSessionFields<T extends Record<string, any>>(user: T): T {
  if (!user || typeof user !== 'object') return user;
  if (!(CLIENT_LOGIN_ID_FIELD in user) && !(PROFILE_WRITE_ID_FIELD in user)) {
    return user;
  }
  const clone = { ...user };
  delete clone[CLIENT_LOGIN_ID_FIELD];
  delete clone[PROFILE_WRITE_ID_FIELD];
  return clone;
}

export function writeActiveSessionRecord(
  storageType: 'local' | 'session',
  user: Record<string, any>,
  clientLoginId: string | null,
  profileWriteId: string | null
): void {
  const payload: Record<string, any> = { ...stripInternalSessionFields(user) };
  if (clientLoginId) payload[CLIENT_LOGIN_ID_FIELD] = clientLoginId;
  if (profileWriteId) payload[PROFILE_WRITE_ID_FIELD] = profileWriteId;
  const serialized = JSON.stringify(payload);
  if (storageType === 'local') {
    localStorage.setItem(CURRENT_USER_KEY, serialized);
  } else {
    sessionStorage.setItem(CURRENT_USER_KEY, serialized);
  }
}

export function getActiveStoredSession(): ActiveStoredSession {
  const localRaw = localStorage.getItem(CURRENT_USER_KEY);
  const savedUser = localRaw || sessionStorage.getItem(CURRENT_USER_KEY);
  if (!savedUser) {
    return {
      token: null,
      email: null,
      clientLoginId: null,
      profileWriteId: null,
      storageType: null,
      parsed: null,
    };
  }
  const storageType = localRaw !== null ? 'local' : 'session';
  try {
    const user = JSON.parse(savedUser);
    const token =
      typeof user?.token === 'string' && user.token.trim().length > 0
        ? user.token.trim()
        : null;
    const email =
      typeof user?.email === 'string' && user.email.trim().length > 0
        ? user.email.trim().toLowerCase()
        : null;
    const clientLoginId =
      typeof user?.[CLIENT_LOGIN_ID_FIELD] === 'string' && user[CLIENT_LOGIN_ID_FIELD].trim().length > 0
        ? user[CLIENT_LOGIN_ID_FIELD].trim()
        : null;
    const profileWriteId =
      typeof user?.[PROFILE_WRITE_ID_FIELD] === 'string' && user[PROFILE_WRITE_ID_FIELD].trim().length > 0
        ? user[PROFILE_WRITE_ID_FIELD].trim()
        : null;
    return {
      token,
      email,
      clientLoginId,
      profileWriteId,
      storageType,
      parsed: user && typeof user === 'object' ? user : null,
    };
  } catch {
    return {
      token: null,
      email: null,
      clientLoginId: null,
      profileWriteId: null,
      storageType: null,
      parsed: null,
    };
  }
}

function getActiveStoredToken(): string | null {
  return getActiveStoredSession().token;
}

const TRANSIENT_RETRY_STATUSES = new Set([502, 503, 504]);
let lastSessionExpiredAt = 0;
let sessionVersion = 0;
let knownToken: string | null = null;
let knownEmail: string | null = null;
let knownClientLoginId: string | null = null;

// A remembered login can reuse a token; a profile refresh can rotate it without
// changing accounts or client login identity. Only login/logout (or an external replacement) ends a session.
export function trackSessionToken(
  token: string | null,
  refresh = false,
  email?: string | null,
  clientLoginId?: string | null
): void {
  const normalizedToken = token?.trim() || null;
  knownToken = normalizedToken;
  if (normalizedToken === null) {
    knownEmail = null;
    knownClientLoginId = null;
  } else {
    const active = email === undefined || clientLoginId === undefined ? getActiveStoredSession() : null;
    knownEmail = email !== undefined ? (email?.trim().toLowerCase() || null) : active!.email;
    knownClientLoginId =
      clientLoginId !== undefined ? (clientLoginId?.trim() || null) : active!.clientLoginId;
  }
  if (!refresh) {
    sessionVersion++;
    lastSessionExpiredAt = 0;
  }
}

export function getSessionVersion(): number {
  const { token, email, clientLoginId } = getActiveStoredSession();
  if (token !== knownToken || clientLoginId !== knownClientLoginId || email !== knownEmail) {
    // Cùng một lần đăng nhập và cùng email thì xoay JWT không làm đổi phiên;
    // vẫn giữ tương thích với bản ghi cũ không gắn _clientLoginId ở cả hai phía.
    const sameClientSession =
      clientLoginId !== null && knownClientLoginId !== null
        ? clientLoginId === knownClientLoginId
        : clientLoginId === null && knownClientLoginId === null;
    const sameAccountRefresh = Boolean(
      token &&
      knownToken &&
      email &&
      knownEmail &&
      email === knownEmail &&
      sameClientSession
    );
    trackSessionToken(token, sameAccountRefresh, email, clientLoginId);
  }
  return sessionVersion;
}

export function assertCurrentSession(version: number): void {
  if (version !== getSessionVersion()) throw new axios.CanceledError('Session changed');
}

const api = axios.create({
  baseURL: '/api',
  timeout: 45000,
  headers: {
    'Content-Type': 'application/json',
  },
});

type TrackedRequestConfig = InternalAxiosRequestConfig & {
  _retried?: boolean;
  _sentToken?: string;
  _sessionVersion?: number;
};

function extractBearerToken(rawHeader: unknown): string | null {
  if (typeof rawHeader !== 'string') return null;
  const trimmed = rawHeader.trim();
  if (trimmed.toLowerCase().startsWith('bearer ')) {
    const token = trimmed.slice(7).trim();
    return token.length > 0 ? token : null;
  }
  return null;
}

// Attach only the signed bearer token; the API derives the user identity from it.
api.interceptors.request.use((config) => {
  const tracked = config as TrackedRequestConfig;
  tracked._sessionVersion = getSessionVersion();
  if (tracked.params) {
    tracked.params = sanitizeRequestParams(tracked.params);
  }
  if (tracked.url?.includes('/ai/') && (!tracked.timeout || tracked.timeout <= 45000)) {
    tracked.timeout = 120000;
  }
  const appLangHeader = isEnglishActive() ? 'en' : 'vi';
  if (typeof tracked.headers?.set === 'function') {
    tracked.headers.set('X-App-Language', appLangHeader);
  } else if (tracked.headers) {
    (tracked.headers as Record<string, unknown>)['X-App-Language'] = appLangHeader;
  }
  const existingHeader =
    typeof tracked.headers?.get === 'function'
      ? tracked.headers.get('Authorization')
      : tracked.headers?.Authorization ??
        (tracked.headers as Record<string, unknown> | undefined)?.authorization;
  const existingToken = extractBearerToken(existingHeader);
  if (existingToken) {
    tracked._sentToken = existingToken;
    return tracked;
  }
  const activeToken = knownToken;
  if (activeToken) {
    if (typeof tracked.headers?.set === 'function') {
      tracked.headers.set('Authorization', `Bearer ${activeToken}`);
    } else if (tracked.headers) {
      tracked.headers.Authorization = `Bearer ${activeToken}`;
    }
    tracked._sentToken = activeToken;
  }
  return tracked;
}, undefined, { synchronous: true });

api.interceptors.response.use(
  (response) => {
    const version = (response.config as TrackedRequestConfig)._sessionVersion;
    if (version !== undefined) assertCurrentSession(version);
    return response;
  },
  async (error: AxiosError) => {
    const config = error?.config as TrackedRequestConfig | undefined;
    const version = config?._sessionVersion;
    if (version !== undefined) assertCurrentSession(version);
    const method = (config?.method || 'get').toLowerCase();
    const status = error?.response?.status;
    const isTransientFailure =
      (!error?.response && error?.code !== 'ERR_CANCELED') ||
      (status !== undefined && TRANSIENT_RETRY_STATUSES.has(status));

    if (config && method === 'get' && !config._retried && isTransientFailure) {
      config._retried = true;
      await new Promise((resolve) => setTimeout(resolve, 400));
      if (version !== undefined) assertCurrentSession(version);
      return api.request(config);
    }

    const url = String(config?.url || '');
    const isCredentialForm = AUTH_CREDENTIAL_PATHS.some((path) => url.includes(path));
    if (status === 401 && !isCredentialForm) {
      const headerVal =
        typeof config?.headers?.get === 'function'
          ? config.headers.get('Authorization')
          : config?.headers?.Authorization ??
            (config?.headers as Record<string, unknown> | undefined)?.authorization;
      const sentToken = config?._sentToken || extractBearerToken(headerVal);
      const activeToken = getActiveStoredToken();
      // Chỉ đá ra màn hình đăng nhập nếu request bị 401 thực sự dùng đúng token đang active.
      // Tránh việc request cũ, request trước lúc login hoặc quick-login history làm đá nhầm phiên mới.
      if (activeToken && sentToken && sentToken === activeToken) {
        const now = Date.now();
        if (now - lastSessionExpiredAt > 1500) {
          lastSessionExpiredAt = now;
          window.dispatchEvent(new Event('smarttask:session-expired'));
        }
      }
    }
    return Promise.reject(error);
  }
);

export default api;
