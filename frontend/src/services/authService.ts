import { CanceledError } from 'axios';
import api, {
  CURRENT_USER_KEY,
  assertCurrentSession,
  generateOpaqueSessionId,
  getActiveStoredSession,
  getSessionVersion,
  stripInternalSessionFields,
  trackSessionToken,
  writeActiveSessionRecord,
} from './api';

export interface AuthResponse {
  token: string;
  email: string;
  fullName: string;
  role: string;
  roles?: string[];
  isAdmin?: boolean;
  avatarUrl?: string;
  phone?: string;
  authProvider?: string;
  hasPassword?: boolean;
  emailVerified?: boolean;
}

export function isAdminUser(user?: Partial<AuthResponse> | null): boolean {
  if (!user) return false;
  if (typeof user.isAdmin === 'boolean') return user.isAdmin;
  if (Array.isArray(user.roles)) return user.roles.includes('ROLE_ADMIN');
  return user.role === 'Quản trị viên';
}

export interface LoginHistoryAccount {
  email: string;
  fullName: string;
  avatarUrl?: string;
  authProvider?: string;
  lastLoginAt: string;
  remembered: boolean;
  savedToken?: string;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface RegisterPayload {
  fullName: string;
  email: string;
  password: string;
  otp?: string;
}

export interface SendRegisterOtpPayload {
  fullName: string;
  email: string;
}

export interface SetPasswordPayload {
  username: string;
  newPassword: string;
}

export interface ChangePasswordPayload {
  currentPassword: string;
  newPassword: string;
}

export interface UpdateProfilePayload {
  fullName?: string;
  phone?: string;
  avatarUrl?: string;
}

export interface ForgotPasswordPayload {
  email: string;
}

export interface VerifyOtpPayload {
  email: string;
  otp: string;
}

export interface ResetPasswordPayload {
  email: string;
  otp: string;
  newPassword: string;
}

export interface GoogleLoginPayload {
  accessToken: string;
}

export interface OtpResponse {
  success: boolean;
  message: string;
  email?: string;
  expiresInSeconds?: number;
}

export interface UserSessionItem {
  id: number;
  deviceName: string;
  deviceType: 'DESKTOP' | 'MOBILE' | 'TABLET' | string;
  browser: string;
  operatingSystem: string;
  ipAddress: string;
  location: string;
  createdAt?: string;
  lastActiveAt?: string;
  current: boolean;
}

const LOGIN_HISTORY_KEY = 'smarttask_login_history';
const REMEMBER_PREF_KEY = 'smarttask_remember_login';
const MAX_HISTORY_ACCOUNTS = 6;

function readRawHistory(): LoginHistoryAccount[] {
  try {
    const raw = localStorage.getItem(LOGIN_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && typeof item.email === 'string' && item.email.trim());
  } catch {
    return [];
  }
}

function writeRawHistory(list: LoginHistoryAccount[]): void {
  try {
    localStorage.setItem(LOGIN_HISTORY_KEY, JSON.stringify(list.slice(0, MAX_HISTORY_ACCOUNTS)));
  } catch {
    // Ignore storage quota errors
  }
}

function upsertHistory(user: AuthResponse, rememberLogin: boolean): void {
  if (!user?.email) return;
  const emailNorm = user.email.trim().toLowerCase();
  const existing = readRawHistory();
  const prev = existing.find((item) => item.email.trim().toLowerCase() === emailNorm);

  const entry: LoginHistoryAccount = {
    email: user.email.trim(),
    fullName: user.fullName || prev?.fullName || user.email.split('@')[0],
    avatarUrl: user.avatarUrl ?? prev?.avatarUrl,
    authProvider: user.authProvider || prev?.authProvider || 'LOCAL',
    lastLoginAt: new Date().toISOString(),
    remembered: rememberLogin,
    savedToken: rememberLogin ? (user.token || prev?.savedToken) : undefined,
  };

  const next = [
    entry,
    ...existing.filter((item) => item.email.trim().toLowerCase() !== emailNorm),
  ].slice(0, MAX_HISTORY_ACCOUNTS);

  writeRawHistory(next);
}

function syncHistoryProfile(user: Partial<AuthResponse>): void {
  if (!user?.email) return;
  const emailNorm = user.email.trim().toLowerCase();
  const existing = readRawHistory();
  let changed = false;
  const next = existing.map((item) => {
    if (item.email.trim().toLowerCase() !== emailNorm) return item;
    changed = true;
    return {
      ...item,
      fullName: user.fullName || item.fullName,
      avatarUrl: user.avatarUrl !== undefined ? user.avatarUrl : item.avatarUrl,
      authProvider: user.authProvider || item.authProvider,
      savedToken: item.remembered && localStorage.getItem(CURRENT_USER_KEY)
        ? (user.token || item.savedToken) : undefined,
    };
  });
  if (changed) writeRawHistory(next);
}

let loginAttempt = 0;

function beginLogin() {
  return { version: getSessionVersion(), attempt: ++loginAttempt };
}

function persistActiveSession(user: AuthResponse, rememberLogin: boolean, login: ReturnType<typeof beginLogin>): void {
  assertCurrentSession(login.version);
  if (login.attempt !== loginAttempt) throw new CanceledError('Login superseded');
  const cleanUser = stripInternalSessionFields(user);
  const clientLoginId = generateOpaqueSessionId();
  const profileWriteId = generateOpaqueSessionId();
  if (rememberLogin) {
    writeActiveSessionRecord('local', cleanUser, clientLoginId, profileWriteId);
    sessionStorage.removeItem(CURRENT_USER_KEY);
  } else {
    writeActiveSessionRecord('session', cleanUser, clientLoginId, profileWriteId);
    localStorage.removeItem(CURRENT_USER_KEY);
  }
  trackSessionToken(cleanUser.token, false, cleanUser.email, clientLoginId);
  try {
    localStorage.setItem(REMEMBER_PREF_KEY, rememberLogin ? '1' : '0');
  } catch {
    // ignore
  }
  upsertHistory(cleanUser, rememberLogin);
}

let profileRequest = 0;
let lastAppliedProfile = 0;
let lastProfileWrite = 0;

function beginProfileRequest() {
  const version = getSessionVersion();
  const stored = getActiveStoredSession();
  return {
    version,
    order: ++profileRequest,
    clientLoginId: stored.clientLoginId,
    profileWriteId: stored.profileWriteId,
  };
}

function applyProfile(request: ReturnType<typeof beginProfileRequest>, data: Partial<AuthResponse>, readOnly = false): AuthResponse {
  assertCurrentSession(request.version);
  const stored = getActiveStoredSession();
  const current = stored.parsed ? stripInternalSessionFields(stored.parsed as AuthResponse) : null;
  if (!current || !stored.token || (data.email && data.email.trim().toLowerCase() !== current.email.trim().toLowerCase())) {
    throw new CanceledError('Profile does not match active session');
  }
  // Nếu một tab khác đã cập nhật hồ sơ (hoặc đổi lần đăng nhập) trong lúc đang tải GET /auth/me, bỏ qua phản hồi đọc cũ.
  if (readOnly && (stored.clientLoginId !== request.clientLoginId || stored.profileWriteId !== request.profileWriteId)) {
    return current;
  }
  // An overlapping read may finish before a write commits. Never let that
  // snapshot suppress the write or replace it when the read finishes later.
  if (request.order < (readOnly ? lastAppliedProfile : lastProfileWrite)) return current;
  const cleanData = stripInternalSessionFields(data);
  const merged: AuthResponse = { ...current, ...cleanData, token: cleanData.token || current.token };
  // An explicit role update must not inherit a previously cached admin flag.
  if (cleanData.isAdmin !== undefined || cleanData.roles !== undefined || cleanData.role !== undefined) {
    merged.isAdmin = isAdminUser(cleanData);
    merged.roles = cleanData.roles;
    merged.role = cleanData.role || (merged.isAdmin ? 'Quản trị viên' : 'Người dùng');
  }
  const clientLoginId = stored.clientLoginId;
  const nextProfileWriteId = readOnly ? stored.profileWriteId : generateOpaqueSessionId();
  const storageType = stored.storageType === 'session' ? 'session' : 'local';
  writeActiveSessionRecord(storageType, merged, clientLoginId, nextProfileWriteId);
  trackSessionToken(merged.token, true, merged.email, clientLoginId);
  if (!readOnly) lastProfileWrite = request.order;
  lastAppliedProfile = readOnly ? request.order : ++profileRequest;
  syncHistoryProfile(merged);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('smarttask:user-updated', { detail: merged }));
  }
  return merged;
}

export const authService = {
  async login(payload: LoginPayload, rememberLogin = true): Promise<AuthResponse> {
    const login = beginLogin();
    const response = await api.post<AuthResponse>('/auth/login', payload);
    const data = response.data;
    persistActiveSession(data, rememberLogin, login);
    return data;
  },

  async sendRegisterOtp(payload: SendRegisterOtpPayload): Promise<OtpResponse> {
    const response = await api.post<OtpResponse>('/auth/register/send-otp', payload);
    return response.data;
  },

  async register(payload: RegisterPayload, rememberLogin = true): Promise<AuthResponse> {
    const login = beginLogin();
    const response = await api.post<AuthResponse>('/auth/register', payload);
    const data = response.data;
    persistActiveSession(data, rememberLogin, login);
    return data;
  },

  async loginWithGoogle(payload: GoogleLoginPayload, rememberLogin = true): Promise<AuthResponse> {
    const login = beginLogin();
    const response = await api.post<AuthResponse>('/auth/google', payload);
    const data: AuthResponse = {
      ...response.data,
      authProvider: response.data.authProvider || 'GOOGLE',
    };
    persistActiveSession(data, rememberLogin, login);
    return data;
  },

  async quickLoginFromHistory(account: LoginHistoryAccount): Promise<AuthResponse | null> {
    if (!account.remembered || !account.savedToken) {
      return null;
    }
    const login = beginLogin();
    try {
      const response = await api.get<AuthResponse>('/auth/me', {
        headers: {
          Authorization: `Bearer ${account.savedToken}`,
        },
      });
      const profile = response.data;
      const restored: AuthResponse = {
        ...profile,
        token: profile.token || account.savedToken,
        email: profile.email || account.email,
        fullName: profile.fullName || account.fullName,
        avatarUrl: profile.avatarUrl ?? account.avatarUrl,
        authProvider: profile.authProvider || account.authProvider,
      };
      const email = account.email.trim().toLowerCase();
      if (restored.email.trim().toLowerCase() !== email) return null;
      if (!readRawHistory().some((item) => item.email.trim().toLowerCase() === email &&
          item.remembered && item.savedToken === account.savedToken)) return null;
      persistActiveSession(restored, true, login);
      return restored;
    } catch (err: any) {
      // Only clear savedToken when backend explicitly rejects it with 401 (expired/revoked).
      // Keep savedToken intact on transient network/5xx errors (e.g. backend still starting).
      if (login.version !== getSessionVersion() || login.attempt !== loginAttempt) return null;
      if (err?.response?.status === 401) {
        const emailNorm = account.email.trim().toLowerCase();
        const updated = readRawHistory().map((item) =>
          item.email.trim().toLowerCase() === emailNorm && item.savedToken === account.savedToken
            ? { ...item, remembered: false, savedToken: undefined }
            : item
        );
        writeRawHistory(updated);
      }
      return null;
    }
  },

  getLoginHistory(): LoginHistoryAccount[] {
    return readRawHistory();
  },

  removeLoginHistory(email: string): LoginHistoryAccount[] {
    const emailNorm = email.trim().toLowerCase();
    const existing = readRawHistory();
    const target = existing.find((item) => item.email.trim().toLowerCase() === emailNorm);
    if (target?.savedToken) {
      api
        .post('/auth/logout', null, {
          headers: { Authorization: `Bearer ${target.savedToken}` },
        })
        .catch(() => {});
    }
    const next = existing.filter((item) => item.email.trim().toLowerCase() !== emailNorm);
    writeRawHistory(next);
    return next;
  },

  getRememberPreference(): boolean {
    const pref = localStorage.getItem(REMEMBER_PREF_KEY);
    if (pref === '0') return false;
    return true;
  },

  async forgotPassword(email: string): Promise<OtpResponse> {
    const response = await api.post<OtpResponse>('/auth/forgot-password', { email });
    return response.data;
  },

  async verifyOtp(payload: VerifyOtpPayload): Promise<OtpResponse> {
    const response = await api.post<OtpResponse>('/auth/verify-otp', payload);
    return response.data;
  },

  async resetPassword(payload: ResetPasswordPayload): Promise<OtpResponse> {
    const response = await api.post<OtpResponse>('/auth/reset-password', payload);
    return response.data;
  },

  async changePassword(payload: ChangePasswordPayload): Promise<{ success: boolean; message: string }> {
    const response = await api.post<{ success: boolean; message: string }>('/auth/change-password', payload);
    return response.data;
  },

  needsPasswordSetupForPrivacyLock(user?: Partial<AuthResponse> | null): boolean {
    const target = user ?? authService.getCurrentUser();
    if (!target) return false;
    return (target.authProvider || '').toUpperCase() === 'GOOGLE' && target.hasPassword !== true;
  },

  async setPassword(payload: SetPasswordPayload): Promise<AuthResponse> {
    const request = beginProfileRequest();
    const response = await api.post<AuthResponse>('/auth/set-password', payload);
    return applyProfile(request, response.data);
  },

  async verifyPassword(password: string): Promise<{ success: boolean; message: string }> {
    const response = await api.post<{ success: boolean; message: string }>('/auth/verify-password', { password });
    return response.data;
  },

  async updateProfile(payload: UpdateProfilePayload): Promise<AuthResponse> {
    const request = beginProfileRequest();
    const response = await api.put<AuthResponse>('/auth/profile', payload);
    return applyProfile(request, response.data);
  },

  async uploadAvatar(file: File): Promise<{ success: boolean; avatarUrl: string; message: string; fileName: string }> {
    const request = beginProfileRequest();
    const formData = new FormData();
    formData.append('file', file);
    const response = await api.post<{ success: boolean; avatarUrl: string; message: string; fileName: string }>(
      '/auth/upload-avatar',
      formData,
      {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      }
    );
    const data = response.data;
    if (data.avatarUrl) {
      applyProfile(request, { avatarUrl: data.avatarUrl });
    }
    return data;
  },

  async getProfile(): Promise<AuthResponse> {
    const request = beginProfileRequest();
    const response = await api.get<AuthResponse>('/auth/me');
    return applyProfile(request, response.data, true);
  },

  async sendEmailVerificationOtp(): Promise<OtpResponse & { alreadyVerified?: boolean; mailSent?: boolean }> {
    const response = await api.post<OtpResponse & { alreadyVerified?: boolean; mailSent?: boolean }>(
      '/auth/email-verification/send-otp'
    );
    return response.data;
  },

  async verifyAccountEmail(otp: string): Promise<AuthResponse> {
    const request = beginProfileRequest();
    const response = await api.post<AuthResponse>('/auth/email-verification/verify', { otp });
    return applyProfile(request, { ...response.data, emailVerified: true });
  },

  async getActiveSessions(): Promise<UserSessionItem[]> {
    const response = await api.get<UserSessionItem[]>('/auth/sessions');
    return Array.isArray(response.data) ? response.data : [];
  },

  async revokeSession(sessionId: number): Promise<{ success: boolean; revokedId: number; message: string }> {
    const response = await api.delete<{ success: boolean; revokedId: number; message: string }>(
      `/auth/sessions/${sessionId}`
    );
    return response.data;
  },

  async revokeOtherSessions(): Promise<{ success: boolean; revokedCount: number; message: string }> {
    const response = await api.delete<{ success: boolean; revokedCount: number; message: string }>(
      '/auth/sessions/others'
    );
    return response.data;
  },

  clearLocalSession(): void {
    localStorage.removeItem(CURRENT_USER_KEY);
    sessionStorage.removeItem(CURRENT_USER_KEY);
    trackSessionToken(null);
  },

  logout(): void {
    const current = authService.getCurrentUser();
    const tokenToRevoke = current?.token?.trim();
    const existing = readRawHistory();
    const emailNorm = current?.email?.trim().toLowerCase() || '';
    const found = emailNorm
      ? existing.find((item) => item.email.trim().toLowerCase() === emailNorm)
      : undefined;
    const shouldKeepRemembered = Boolean(localStorage.getItem(CURRENT_USER_KEY) &&
      found?.remembered && (tokenToRevoke || found?.savedToken));

    if (tokenToRevoke && !shouldKeepRemembered) {
      api
        .post('/auth/logout', null, {
          headers: { Authorization: `Bearer ${tokenToRevoke}` },
        })
        .catch(() => {});
    }
    if (current?.email) {
      if (!found) {
        upsertHistory({ ...current, token: '' }, false);
      } else {
        const updated = existing.map((item) =>
          item.email.trim().toLowerCase() === emailNorm
            ? {
                ...item,
                fullName: current.fullName || item.fullName,
                avatarUrl: current.avatarUrl !== undefined ? current.avatarUrl : item.avatarUrl,
                remembered: shouldKeepRemembered,
                savedToken: shouldKeepRemembered ? (tokenToRevoke || item.savedToken) : undefined,
              }
            : item
        );
        writeRawHistory(updated);
      }
    }
    authService.clearLocalSession();
  },

  updateCurrentUserProfile(
    expectedVersion: number,
    expectedEmail: string,
    updated: { fullName: string; phone?: string; avatarUrl?: string }
  ): AuthResponse | null {
    if (expectedVersion !== getSessionVersion()) return null;
    const stored = getActiveStoredSession();
    const current = stored.parsed ? stripInternalSessionFields(stored.parsed as AuthResponse) : null;
    if (!current || !stored.token || !stored.storageType) return null;
    if (stored.email !== expectedEmail.trim().toLowerCase()) return null;
    const merged: AuthResponse = {
      ...current,
      token: stored.token,
      fullName: updated.fullName,
      phone: updated.phone !== undefined ? updated.phone : current.phone,
      avatarUrl: updated.avatarUrl !== undefined ? updated.avatarUrl : current.avatarUrl,
    };
    const nextWriteId = generateOpaqueSessionId();
    writeActiveSessionRecord(stored.storageType, merged, stored.clientLoginId, nextWriteId);
    lastProfileWrite = ++profileRequest;
    lastAppliedProfile = profileRequest;
    trackSessionToken(merged.token, true, merged.email, stored.clientLoginId);
    syncHistoryProfile(merged);
    return merged;
  },

  getCurrentUser(): AuthResponse | null {
    const saved =
      localStorage.getItem(CURRENT_USER_KEY) ||
      sessionStorage.getItem(CURRENT_USER_KEY);
    if (!saved) return null;
    try {
      const parsed = JSON.parse(saved);
      if (!parsed || typeof parsed.token !== 'string' || parsed.token.trim().length === 0) {
        localStorage.removeItem(CURRENT_USER_KEY);
        sessionStorage.removeItem(CURRENT_USER_KEY);
        return null;
      }
      return stripInternalSessionFields(parsed as AuthResponse);
    } catch {
      localStorage.removeItem(CURRENT_USER_KEY);
      sessionStorage.removeItem(CURRENT_USER_KEY);
      return null;
    }
  },
};
