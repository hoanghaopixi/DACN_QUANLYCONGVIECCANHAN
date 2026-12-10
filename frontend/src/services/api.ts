import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';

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

function getActiveStoredToken(): string | null {
  const savedUser =
    localStorage.getItem('smarttask_current_user') ||
    sessionStorage.getItem('smarttask_current_user');
  if (!savedUser) return null;
  try {
    const user = JSON.parse(savedUser);
    return typeof user?.token === 'string' && user.token.trim().length > 0
      ? user.token.trim()
      : null;
  } catch {
    return null;
  }
}

const TRANSIENT_RETRY_STATUSES = new Set([502, 503, 504]);
let lastSessionExpiredAt = 0;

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
  if (tracked.url?.includes('/ai/') && (!tracked.timeout || tracked.timeout <= 45000)) {
    tracked.timeout = 120000;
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
  const activeToken = getActiveStoredToken();
  if (activeToken) {
    if (typeof tracked.headers?.set === 'function') {
      tracked.headers.set('Authorization', `Bearer ${activeToken}`);
    } else if (tracked.headers) {
      tracked.headers.Authorization = `Bearer ${activeToken}`;
    }
    tracked._sentToken = activeToken;
  }
  return tracked;
});

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const config = error?.config as TrackedRequestConfig | undefined;
    const method = (config?.method || 'get').toLowerCase();
    const status = error?.response?.status;
    const isTransientFailure =
      (!error?.response && error?.code !== 'ERR_CANCELED') ||
      (status !== undefined && TRANSIENT_RETRY_STATUSES.has(status));

    if (config && method === 'get' && !config._retried && isTransientFailure) {
      config._retried = true;
      await new Promise((resolve) => setTimeout(resolve, 400));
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
