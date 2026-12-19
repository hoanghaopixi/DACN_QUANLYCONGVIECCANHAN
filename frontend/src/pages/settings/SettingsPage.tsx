import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  User, Clock, Sparkles, Bell, ShieldCheck, Moon,
  Check, Info, LogOut, Lock, X, Camera, Upload, Trash2,
  Palette, LucideIcon, Sun, Film, KeyRound, Search, Plus, Loader2, AlertTriangle, ArrowLeft, RefreshCw,
  Mail, Send, BellRing, ShieldAlert, Monitor, Smartphone, Tablet, Globe, MapPin
} from 'lucide-react';
import { authService, AuthResponse, UserSessionItem } from '../../services/authService';
import { getSessionVersion } from '../../services/api';
import { preferenceService } from '../../services/preferenceService';
import { mediaService, MediaHistoryItem } from '../../services/mediaService';
import { WorkspaceItem, workspaceService } from '../../services/workspaceService';
import { aiService, KhungGioItemDto } from '../../services/aiService';
import { categoryService } from '../../services/categoryService';
import { browserNotificationService, BrowserNotifPermission } from '../../services/browserNotificationService';
import { Category } from '../../types';
import AiPrivacyModal from '../../components/AiPrivacyModal';
import HoverSelect from '../../components/HoverSelect';
import {
  addMinutesClamped,
  clampStartTime,
  ensureValidEndTime,
  filterEndTimeOptions,
  filterStartTimeOptions,
  isValidTimeRange,
} from '../../utils/timeRange';
import { formatDateDDMMYYYY } from '../../utils/dateTimeFormat';
import { TIMEZONE_OPTIONS, normalizeTimezoneIana, getTimezoneOption, setStoredTimezone } from '../../utils/timezones';
import { useLanguage } from '../../i18n/LanguageContext';
import { isEnglishActive, localizeBuiltInCategory } from '../../i18n/locale';
import { runViewTransition } from '../../utils/viewTransition';
import { formatApiErrorMessage } from '../../utils/apiErrorHandler';
import { validateFullName, validatePhoneNumber } from '../../utils/authValidation';
import { useSafeMediaBlob } from '../../utils/safeMedia';
import { useModalAnimation } from '../../hooks/useModalAnimation';
import './SettingsPage.css';

export type SettingsTabId = 'account' | 'schedule' | 'ai' | 'appearance' | 'notifications';

interface SettingsTabItem {
  id: SettingsTabId;
  label: string;
  icon: LucideIcon;
}

export const SETTINGS_TABS: SettingsTabItem[] = [
  { id: 'account', label: 'Hồ sơ & Tài khoản', icon: User },
  { id: 'schedule', label: 'Giờ làm việc & Lịch', icon: Clock },
  { id: 'ai', label: 'Trợ lý AI & Quyền', icon: Sparkles },
  { id: 'appearance', label: 'Hình nền & Giao diện', icon: Palette },
  { id: 'notifications', label: 'Thông báo & Nhắc hẹn', icon: Bell },
];

interface SettingsPageProps {
  currentUser: AuthResponse | null;
  theme: 'light' | 'dark';
  onThemeChange: (theme: 'light' | 'dark') => void;
  onUpdateProfile?: (updated: { fullName: string; phone?: string; avatarUrl?: string }, silent?: boolean) => void;
  onUpdateBackground?: (bg: { backgroundUrl?: string; backgroundType?: 'NONE' | 'IMAGE' | 'VIDEO'; overlayDarkness?: number }) => void;
  onLogout: () => void;
  onShowToast?: (msg: string) => void;
  onBackToCalendar?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onSaveRef?: (saveFn: () => Promise<boolean>) => void;
  onCancelRef?: (cancelFn: () => void) => void;
}

// Preset placeholders removed - user uploads their own media and saves history to database
export const PRESET_BACKGROUNDS: any[] = [];

export interface UserSettingsData {
  fullName: string;
  email: string;
  phone: string;
  avatarUrl?: string;
  backgroundUrl?: string;
  backgroundType?: 'NONE' | 'IMAGE' | 'VIDEO';
  overlayDarkness?: number; // 0 to 100 percentage (default 50)
  language: string;
  timezone: string;
  workingDays: string[];
  workHours: string;
  lunchBreak: string;
  bufferMinutes: string;
  allowWeekend: boolean;
  autoRescheduleOverdue: boolean;
  autoScheduleUnscheduled: boolean;
  alwaysAskBeforeChange: boolean;
  allowSplitLongTasks: boolean;
  autoMoveFixedTasks: boolean;
  reminderBefore: string;
  browserNotifications: boolean;
  morningSummaryEmail: boolean;
  morningSummaryTime: string;
  dndHours: string;
  peakProductivityTime?: string;
}

const DEFAULT_SETTINGS: UserSettingsData = {
  fullName: 'Minh Anh',
  email: 'minhanh.nguyen@gmail.com',
  phone: '0901234567',
  avatarUrl: '',
  backgroundUrl: '',
  backgroundType: 'NONE',
  overlayDarkness: 50,
  language: 'Tiếng Việt',
  timezone: 'Asia/Ho_Chi_Minh',
  workingDays: ['MON', 'TUE', 'WED', 'THU', 'FRI'],
  workHours: '07:00 - 20:00',
  lunchBreak: '12:00 - 13:00',
  bufferMinutes: '15 phút',
  allowWeekend: true,
  autoRescheduleOverdue: true,
  autoScheduleUnscheduled: true,
  alwaysAskBeforeChange: true,
  allowSplitLongTasks: true,
  autoMoveFixedTasks: false,
  reminderBefore: '15 phút',
  browserNotifications: true,
  morningSummaryEmail: false,
  morningSummaryTime: '07:30',
  dndHours: '22:00 - 07:00',
  peakProductivityTime: 'MORNING',
};

function detectClientEnvironment(): { browser: string; os: string } {
  if (typeof navigator === 'undefined') return { browser: 'Browser', os: 'Desktop' };
  const ua = navigator.userAgent || '';
  let browser = 'Browser';
  if (ua.includes('Edg/')) browser = 'Microsoft Edge';
  else if (ua.includes('Chrome/') && !ua.includes('Edg/')) browser = 'Google Chrome';
  else if (ua.includes('Firefox/')) browser = 'Firefox';
  else if (ua.includes('Safari/') && !ua.includes('Chrome/')) browser = 'Safari';

  let os = 'Desktop';
  if (ua.includes('Windows')) os = 'Windows';
  else if (ua.includes('Mac OS X') || ua.includes('Macintosh')) os = 'macOS';
  else if (ua.includes('Linux')) os = 'Linux';
  else if (ua.includes('Android')) os = 'Android';
  else if (ua.includes('iPhone') || ua.includes('iPad')) os = 'iOS';

  return { browser, os };
}

const DAYS_OF_WEEK = [
  { id: 'MON', labelVi: 'T2', labelEn: 'Mon' },
  { id: 'TUE', labelVi: 'T3', labelEn: 'Tue' },
  { id: 'WED', labelVi: 'T4', labelEn: 'Wed' },
  { id: 'THU', labelVi: 'T5', labelEn: 'Thu' },
  { id: 'FRI', labelVi: 'T6', labelEn: 'Fri' },
  { id: 'SAT', labelVi: 'T7', labelEn: 'Sat' },
  { id: 'SUN', labelVi: 'CN', labelEn: 'Sun' },
];

const BASE_TIME_OPTIONS = Array.from({ length: 288 }, (_, i) => {
  const h = Math.floor(i / 12);
  const m = (i % 12) * 5;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
});

function parseTimeRange(rangeStr: string, defaultStart: string, defaultEnd: string): [string, string] {
  if (!rangeStr) return [defaultStart, defaultEnd];
  const parts = rangeStr.split('-').map((s) => s.trim());
  return [parts[0] || defaultStart, parts[1] || defaultEnd];
}

function calcDurationHours(startStr: string, endStr: string, unitLabel = 'giờ/ngày'): string {
  const [sh, sm] = (startStr || '08:00').split(':').map(Number);
  const [eh, em] = (endStr || '18:00').split(':').map(Number);
  let totalMin = (eh * 60 + em) - (sh * 60 + sm);
  if (totalMin < 0) totalMin += 24 * 60;
  const hours = (totalMin / 60).toFixed(1).replace('.0', '');
  return `${hours} ${unitLabel}`;
}
function messagePair(vi: string, en: string) {
  return (isEnglish: boolean) => isEnglish ? en : vi;
}

type SettingsMessage = ReturnType<typeof messagePair>;

function settingsApiMessage(error: unknown, vi: string, en: string): SettingsMessage {
  return (isEnglish) => formatApiErrorMessage(error, isEnglish ? en : vi);
}

function activeText(vi: string, en: string): string {
  return isEnglishActive() ? en : vi;
}

const FALLBACK_SLOT_CATEGORIES = [
  { value: 'Học tập', en: 'Study' },
  { value: 'Công việc', en: 'Work' },
  { value: 'Sức khỏe', en: 'Health' },
  { value: 'Giải trí', en: 'Leisure' },
];

function getTimeOptions(currentVal?: string) {
  if (!currentVal || BASE_TIME_OPTIONS.includes(currentVal)) {
    return BASE_TIME_OPTIONS;
  }
  return [...BASE_TIME_OPTIONS, currentVal].sort();
}

export default function SettingsPage({
  currentUser,
  theme,
  onThemeChange,
  onUpdateProfile,
  onUpdateBackground,
  onLogout,
  onShowToast,
  onBackToCalendar,
  onDirtyChange,
  onSaveRef,
  onCancelRef,
}: SettingsPageProps) {
  const { t, isEnglish, setLanguage } = useLanguage();
  const tr = (vi: string, en: string) => isEnglish ? en : vi;
  const formatSettingsDate = (value: string) => {
    const formatted = formatDateDDMMYYYY(value);
    if (!isEnglish || !formatted) return formatted;
    const [day, month, year] = formatted.split('/').map(Number);
    return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }).format(new Date(year, month - 1, day));
  };

  // Load saved settings or fall back to default + currentUser
  const [initialSettings, setInitialSettings] = useState<UserSettingsData>(() => {
    const defaults = {
      ...DEFAULT_SETTINGS,
      fullName: currentUser?.fullName || DEFAULT_SETTINGS.fullName,
      email: currentUser?.email || DEFAULT_SETTINGS.email,
      phone: currentUser?.phone || DEFAULT_SETTINGS.phone,
      avatarUrl: currentUser?.avatarUrl || DEFAULT_SETTINGS.avatarUrl,
    };
    const saved = localStorage.getItem('smarttask_settings_full');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (currentUser && parsed?.email?.toLowerCase() !== currentUser.email.toLowerCase()) return defaults;
        if (currentUser) {
          parsed.fullName = currentUser.fullName || parsed.fullName;
          parsed.email = currentUser.email || parsed.email;
          parsed.phone = currentUser.phone || parsed.phone || '';
          parsed.avatarUrl = currentUser.avatarUrl || parsed.avatarUrl || '';
        }
        return {
          ...DEFAULT_SETTINGS,
          ...parsed,
          timezone: normalizeTimezoneIana(parsed.timezone),
          morningSummaryTime: parsed.morningSummaryTime || '07:30',
        };
      } catch (e) {
        console.error('Error parsing settings:', e);
      }
    }
    return defaults;
  });

  const [settings, setSettings] = useState<UserSettingsData>(initialSettings);
  const latestSettingsRef = useRef<UserSettingsData>(initialSettings);
  latestSettingsRef.current = settings;
  const [initialTheme, setInitialTheme] = useState<'light' | 'dark'>(theme);
  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isSavedRecently, setIsSavedRecently] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const bgFileInputRef = useRef<HTMLInputElement>(null);

  // Email Verification State (Real DB XacThucEmail status)
  const [emailVerified, setEmailVerified] = useState<boolean>(Boolean(currentUser?.emailVerified));
  const [isVerifyEmailModalOpen, setIsVerifyEmailModalOpen] = useState(false);
  const [verifyEmailOtp, setVerifyEmailOtp] = useState('');
  const [verifyEmailError, setVerifyEmailError] = useState<SettingsMessage | null>(null);
  const [verifyEmailInfo, setVerifyEmailInfo] = useState<SettingsMessage | null>(null);
  const [verifyEmailSuccess, setVerifyEmailSuccess] = useState(false);
  const [isSendingVerifyOtp, setIsSendingVerifyOtp] = useState(false);
  const [isVerifyingEmail, setIsVerifyingEmail] = useState(false);
  const [verifyOtpCountdown, setVerifyOtpCountdown] = useState(0);

  // Browser Notification API Permission & Daily Digest Test Send State
  const [browserNotifPerm, setBrowserNotifPerm] = useState<BrowserNotifPermission>(() =>
    browserNotificationService.getPermission()
  );
  const [isSendingDigestNow, setIsSendingDigestNow] = useState(false);

  // Active Sessions & Devices State
  const [sessions, setSessions] = useState<UserSessionItem[]>([]);
  const [isSessionsLoading, setIsSessionsLoading] = useState(false);
  const [revokingSessionId, setRevokingSessionId] = useState<number | null>(null);
  const [isRevokingOthers, setIsRevokingOthers] = useState(false);

  const loadActiveSessions = async () => {
    setIsSessionsLoading(true);
    try {
      const list = await authService.getActiveSessions();
      setSessions(list);
    } catch (err) {
      console.error('Lỗi tải danh sách phiên đăng nhập:', err);
    } finally {
      setIsSessionsLoading(false);
    }
  };

  useEffect(() => {
    loadActiveSessions();
  }, [currentUser?.email]);

  const handleRevokeSession = async (session: UserSessionItem) => {
    if (revokingSessionId !== null) return;
    setRevokingSessionId(session.id);
    try {
      const res = await authService.revokeSession(session.id);
      setSessions((prev) => prev.filter((item) => item.id !== session.id));
      onShowToast?.(
        (!isEnglishActive() && res.message) ||
          (isEnglishActive()
            ? `Revoked session on "${session.deviceName}".`
            : `Đã thu hồi phiên đăng nhập trên "${session.deviceName}".`)
      );
    } catch (err: any) {
      onShowToast?.(
        formatApiErrorMessage(
          err,
          isEnglishActive() ? 'Failed to revoke session.' : 'Không thể thu hồi phiên đăng nhập.'
        )
      );
    } finally {
      setRevokingSessionId(null);
    }
  };

  const handleRevokeOtherSessions = async () => {
    if (isRevokingOthers) return;
    setIsRevokingOthers(true);
    try {
      const res = await authService.revokeOtherSessions();
      setSessions((prev) => prev.filter((item) => item.current));
      onShowToast?.(
        (!isEnglishActive() && res.message) ||
          (isEnglishActive() ? 'Signed out all other devices.' : 'Đã đăng xuất tất cả thiết bị khác.')
      );
    } catch (err: any) {
      onShowToast?.(
        formatApiErrorMessage(
          err,
          isEnglishActive() ? 'Failed to sign out other devices.' : 'Không thể đăng xuất các thiết bị khác.'
        )
      );
    } finally {
      setIsRevokingOthers(false);
    }
  };

  const formatSessionRelativeTime = (iso?: string, isCurrent?: boolean) => {
    if (isCurrent) return t('settings.sessions.activeNow');
    if (!iso) return t('notif.recent');
    const diffMs = Date.now() - new Date(iso).getTime();
    if (!Number.isFinite(diffMs) || diffMs < 60_000) return t('settings.sessions.activeNow');
    const mins = Math.floor(diffMs / 60_000);
    if (mins < 60) return isEnglish ? `${mins}m ago` : `${mins} phút trước`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return isEnglish ? `${hours}h ago` : `${hours} giờ trước`;
    const days = Math.floor(hours / 24);
    if (days === 1) return t('notif.yesterday');
    if (days < 7) return isEnglish ? `${days}d ago` : `${days} ngày trước`;
    return formatSettingsDate(iso);
  };

  useEffect(() => {
    if (verifyOtpCountdown <= 0) return;
    const timer = setInterval(() => {
      setVerifyOtpCountdown((prev) => prev - 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [verifyOtpCountdown]);

  // Avatar Management State
  const [showPresets, setShowPresets] = useState(false);
  const [avatarHistory, setAvatarHistory] = useState<MediaHistoryItem[]>([]);
  const [bgHistory, setBgHistory] = useState<MediaHistoryItem[]>([]);

  // Load uploaded media history from server
  const loadMediaHistory = async () => {
    try {
      const [avatars, bgs] = await Promise.all([
        mediaService.getHistory('AVATAR'),
        mediaService.getHistory('BACKGROUND'),
      ]);
      setAvatarHistory(avatars);
      setBgHistory(bgs);
    } catch (err) {
      console.error('Lỗi tải lịch sử media từ máy chủ:', err);
    }
  };

  useEffect(() => {
    loadMediaHistory();
  }, []);

  // Safe blob URL for live video background preview in settings (prevents IDM triggers)
  const safeSettingsVideoUrl = useSafeMediaBlob(
    settings.backgroundUrl,
    settings.backgroundType === 'VIDEO'
  );

  // Password Change Modal
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [passwordModalMode, setPasswordModalMode] = useState<'normal' | 'otp'>('normal');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordOtp, setPasswordOtp] = useState('');
  const [otpResendCountdown, setOtpResendCountdown] = useState(0);
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [passwordError, setPasswordError] = useState<SettingsMessage | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  useEffect(() => {
    if (otpResendCountdown <= 0) return;
    const timer = setInterval(() => {
      setOtpResendCountdown((prev) => prev - 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [otpResendCountdown]);

  // Google Account Credentials Setup Modal (Tạo username & mật khẩu cho tài khoản Google)
  const [isGoogleSetupModalOpen, setIsGoogleSetupModalOpen] = useState(false);
  const [setupUsername, setSetupUsername] = useState(currentUser?.fullName || '');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirmPassword, setSetupConfirmPassword] = useState('');
  const [setupError, setSetupError] = useState<SettingsMessage | null>(null);
  const [setupSuccess, setSetupSuccess] = useState(false);
  const [isSubmittingSetup, setIsSubmittingSetup] = useState(false);

  // Active Tab State (Browser-style tabs)
  const [activeTab, setActiveTab] = useState<SettingsTabId>('account');
  const [isTabExiting, setIsTabExiting] = useState(false);
  const tabExitTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (tabExitTimerRef.current !== null) {
        window.clearTimeout(tabExitTimerRef.current);
      }
    };
  }, []);

  const switchSettingsTabSmoothly = (nextTab: SettingsTabId) => {
    if (nextTab === activeTab) return;
    if (tabExitTimerRef.current !== null) {
      window.clearTimeout(tabExitTimerRef.current);
    }
    setIsTabExiting(true);
    tabExitTimerRef.current = window.setTimeout(() => {
      setActiveTab(nextTab);
      setIsTabExiting(false);
      tabExitTimerRef.current = null;
    }, 110);
  };

  // Time Slots (KhungGio) State for Right Panel of "Giờ làm việc & Lịch"
  const [slots, setSlots] = useState<KhungGioItemDto[]>([]);
  const [initialSlots, setInitialSlots] = useState<KhungGioItemDto[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [isSlotsLoading, setIsSlotsLoading] = useState(false);
  const [slotSearch, setSlotSearch] = useState('');
  const [slotCategoryFilter, setSlotCategoryFilter] = useState('ALL');

  const normalizeCategoryName = (val?: string) => {
    if (!val) return 'Học tập';
    if (val === 'HOC_TAP') return 'Học tập';
    if (val === 'CONG_VIEC') return 'Công việc';
    if (val === 'SUC_KHOE') return 'Sức khỏe';
    if (val === 'GIAI_TRI') return 'Giải trí';
    return val;
  };

  useEffect(() => {
    const loadSlotsAndCategories = async () => {
      setIsSlotsLoading(true);
      try {
        const [fetchedSlots, fetchedCategories] = await Promise.all([
          aiService.getTimeSlots(),
          categoryService.getCategories(),
        ]);
        const normalized = fetchedSlots.map((s) => ({
          ...s,
          slotType: normalizeCategoryName(s.slotType),
        }));
        setSlots(normalized);
        setInitialSlots(normalized);
        const uniqueCategories = fetchedCategories.filter(
          (cat, index, arr) => arr.findIndex((item) => item.name === cat.name) === index,
        );
        setCategories(uniqueCategories);
      } catch (err) {
        console.error('Lỗi khi tải khung giờ hoặc danh mục:', err);
      } finally {
        setIsSlotsLoading(false);
      }
    };
    loadSlotsAndCategories();
  }, [currentUser?.email]);

  const updateSlot = (index: number, field: keyof KhungGioItemDto, value: any) => {
    setSlots((prev) => {
      const next = [...prev];
      const current = next[index];
      if (!current) return prev;

      if (field === 'startTime') {
        const safeStart = clampStartTime(String(value));
        const safeEnd = ensureValidEndTime(safeStart, current.endTime, 50);
        next[index] = { ...current, startTime: safeStart, endTime: safeEnd };
      } else if (field === 'endTime') {
        const candidateEnd = String(value);
        if (!isValidTimeRange(current.startTime, candidateEnd)) {
          onShowToast?.(activeText("⚠️ Giờ kết thúc phải lớn hơn giờ bắt đầu.", "⚠️ End time must be later than start time."));
          return prev;
        }
        next[index] = { ...current, endTime: candidateEnd };
      } else {
        next[index] = { ...current, [field]: value };
      }
      return next;
    });
    setIsDirty(true);
  };

  // Add Slot Modal State
  const [isAddSlotModalOpen, setIsAddSlotModalOpen] = useState(false);
  const [newSlotName, setNewSlotName] = useState('');
  const [newSlotStart, setNewSlotStart] = useState('07:30');
  const [newSlotEnd, setNewSlotEnd] = useState('08:20');
  const [newSlotCategory, setNewSlotCategory] = useState('');
  const [newSlotNote, setNewSlotNote] = useState('');
  const [addSlotError, setAddSlotError] = useState<SettingsMessage | null>(null);

  // Unsaved Tab Switching Modal State
  const [isUnsavedTabModalOpen, setIsUnsavedTabModalOpen] = useState(false);
  const [pendingTab, setPendingTab] = useState<SettingsTabId | null>(null);

  // Smooth open/close animation lifecycles for all Settings inline modals
  const { shouldRender: showPasswordModal, isClosing: isClosingPasswordModal } = useModalAnimation(
    isPasswordModalOpen,
    200
  );
  const { shouldRender: showGoogleSetupModal, isClosing: isClosingGoogleSetupModal } = useModalAnimation(
    isGoogleSetupModalOpen,
    200
  );
  const { shouldRender: showAddSlotModal, isClosing: isClosingAddSlotModal } = useModalAnimation(
    isAddSlotModalOpen,
    200
  );
  const { shouldRender: showVerifyEmailModal, isClosing: isClosingVerifyEmailModal } = useModalAnimation(
    isVerifyEmailModalOpen,
    200
  );
  const { shouldRender: showUnsavedTabModal, isClosing: isClosingUnsavedTabModal } = useModalAnimation(
    isUnsavedTabModalOpen,
    200
  );

  const openAddSlotModal = () => {
    let fallbackStart = '07:30';
    let fallbackEnd = '08:20';
    if (slots.length > 0) {
      const last = slots[slots.length - 1];
      if (last.endTime) {
        fallbackStart = clampStartTime(last.endTime);
        fallbackEnd = addMinutesClamped(fallbackStart, 50);
      }
    }
    const nextOrder = slots.length + 1;
    setNewSlotName(tr(`Khung giờ ${nextOrder}`, `Time slot ${nextOrder}`));
    setNewSlotStart(fallbackStart);
    setNewSlotEnd(fallbackEnd);
    setNewSlotCategory(categories[0]?.name || 'Học tập');
    setNewSlotNote('');
    setAddSlotError(null);
    setIsAddSlotModalOpen(true);
  };

  const handleConfirmAddSlot = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!newSlotName.trim()) {
      setAddSlotError(messagePair("Vui lòng nhập tên khung giờ.", "Please enter a time slot name."));
      return;
    }
    if (!isValidTimeRange(newSlotStart, newSlotEnd)) {
      setAddSlotError(messagePair("Giờ kết thúc phải lớn hơn giờ bắt đầu.", "End time must be later than start time."));
      return;
    }
    const nextOrder = slots.length + 1;
    const newSlot: KhungGioItemDto = {
      slotName: newSlotName.trim(),
      orderIndex: nextOrder,
      startTime: newSlotStart,
      endTime: newSlotEnd,
      slotType: newSlotCategory || (categories[0]?.name || 'Học tập'),
      note: newSlotNote.trim() || undefined,
      isActive: true,
    };
    setSlots((prev) => [...prev, newSlot]);
    setIsDirty(true);
    setIsAddSlotModalOpen(false);
    onShowToast?.(activeText(`✓ Đã thêm khung giờ "${newSlotName.trim()}"! Bấm "Lưu thiết lập" để cập nhật.`, `✓ Added time slot "${newSlotName.trim()}". Select "Save settings" to apply it.`));
  };

  const handleRemoveSlot = (index: number) => {
    setSlots((prev) => prev.filter((_, i) => i !== index));
    setIsDirty(true);
  };

  const handleTabSelect = (tabId: SettingsTabId) => {
    if (tabId === activeTab) return;
    if (isDirty) {
      setPendingTab(tabId);
      setIsUnsavedTabModalOpen(true);
    } else {
      switchSettingsTabSmoothly(tabId);
    }
  };

  const handleConfirmSaveAndSwitchTab = async () => {
    const saved = await handleSave();
    if (!saved) return;
    setIsUnsavedTabModalOpen(false);
    if (pendingTab) {
      const target = pendingTab;
      setPendingTab(null);
      switchSettingsTabSmoothly(target);
    }
  };

  const handleConfirmDiscardAndSwitchTab = () => {
    handleCancel();
    setIsUnsavedTabModalOpen(false);
    if (pendingTab) {
      const target = pendingTab;
      setPendingTab(null);
      switchSettingsTabSmoothly(target);
    }
  };

  // AI Workspace Privacy Modal State
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [workspaces, setWorkspaces] = useState<WorkspaceItem[]>([]);

  useEffect(() => {
    workspaceService.getWorkspaces().then((list) => {
      if (list) setWorkspaces(list);
    }).catch(() => { });
  }, []);

  // Sync when currentUser changes and load profile + preferences atomically from PostgreSQL
  useEffect(() => {
    let cancelled = false;

    const loadAllSettings = async () => {
      const session = getSessionVersion();
      const [profileRes, prefRes] = await Promise.allSettled([
        authService.getProfile(),
        preferenceService.getPreferences(),
      ]);

      if (cancelled || session !== getSessionVersion()) return;

      const profile = profileRes.status === 'fulfilled' ? profileRes.value : null;
      const pref = prefRes.status === 'fulfilled' ? prefRes.value : null;

      if (profile && typeof profile.emailVerified === 'boolean') {
        setEmailVerified(profile.emailVerified);
      } else if (currentUser && typeof currentUser.emailVerified === 'boolean') {
        setEmailVerified(currentUser.emailVerified);
      }

      const prev = latestSettingsRef.current;
      const updated: UserSettingsData = {
        ...prev,
        fullName: profile?.fullName || pref?.fullName || currentUser?.fullName || prev.fullName,
        email: currentUser?.email || prev.email,
        phone: profile?.phone ?? pref?.phone ?? currentUser?.phone ?? prev.phone ?? '',
        avatarUrl: profile?.avatarUrl ?? pref?.avatarUrl ?? currentUser?.avatarUrl ?? prev.avatarUrl ?? '',
        workHours: pref ? `${pref.workStartTime || '08:00'} - ${pref.workEndTime || '18:00'}` : prev.workHours,
        bufferMinutes: pref ? `${pref.bufferMinutes ?? 15} phút` : prev.bufferMinutes,
        workingDays: pref && pref.workDays !== undefined && pref.workDays !== null
          ? pref.workDays.split(',').filter(Boolean)
          : prev.workingDays,
        backgroundUrl: pref ? (pref.backgroundUrl || '') : prev.backgroundUrl,
        backgroundType: pref ? ((pref.backgroundType as any) || 'NONE') : prev.backgroundType,
        overlayDarkness: pref && pref.overlayDarkness !== undefined ? pref.overlayDarkness : (prev.overlayDarkness ?? 50),
        lunchBreak: pref && pref.lunchBreakStart && pref.lunchBreakEnd
          ? `${pref.lunchBreakStart} - ${pref.lunchBreakEnd}`
          : prev.lunchBreak,
        allowWeekend: pref ? (pref.allowWeekendTasks ?? pref.allowWeekends ?? prev.allowWeekend) : prev.allowWeekend,
        autoRescheduleOverdue: pref ? (pref.autoReschedule ?? prev.autoRescheduleOverdue) : prev.autoRescheduleOverdue,
        autoScheduleUnscheduled: pref ? (pref.aiAutoFindSlot ?? pref.autoFindGaps ?? prev.autoScheduleUnscheduled) : prev.autoScheduleUnscheduled,
        alwaysAskBeforeChange: pref ? (pref.aiAlwaysAskBeforeChange ?? pref.alwaysAskBeforeReschedule ?? prev.alwaysAskBeforeChange) : prev.alwaysAskBeforeChange,
        allowSplitLongTasks: pref ? (pref.aiAllowSplitLongTasks ?? pref.allowTaskBreakdown ?? prev.allowSplitLongTasks) : prev.allowSplitLongTasks,
        autoMoveFixedTasks: pref ? (pref.aiAutoMoveFixedTasks ?? pref.autoRescheduleFixedTasks ?? prev.autoMoveFixedTasks) : prev.autoMoveFixedTasks,
        reminderBefore: pref && (pref.reminderMinutesBefore ?? pref.reminderBeforeMinutes) !== undefined
          ? `${pref.reminderMinutesBefore ?? pref.reminderBeforeMinutes} phút`
          : prev.reminderBefore,
        dndHours: pref && pref.dndStartTime && pref.dndEndTime
          ? `${pref.dndStartTime} - ${pref.dndEndTime}`
          : pref && pref.doNotDisturbStart && pref.doNotDisturbEnd
            ? `${pref.doNotDisturbStart} - ${pref.doNotDisturbEnd}`
            : prev.dndHours,
        browserNotifications: pref ? (pref.enableDeviceNotifications ?? pref.deviceNotifications ?? prev.browserNotifications) : prev.browserNotifications,
        morningSummaryEmail: pref ? (pref.enableMorningSummaryEmail ?? pref.morningBriefingEmail ?? prev.morningSummaryEmail) : prev.morningSummaryEmail,
        morningSummaryTime: pref?.morningSummaryTime || prev.morningSummaryTime || '07:30',
        language: pref?.language || prev.language,
        peakProductivityTime: pref?.peakProductivityTime || prev.peakProductivityTime || 'MORNING',
        timezone: pref?.timeZone ? normalizeTimezoneIana(pref.timeZone) : normalizeTimezoneIana(prev.timezone),
      };
      setSettings(updated);
      setInitialSettings(updated);
      if (updated.language) setLanguage(updated.language);
      if (updated.timezone) setStoredTimezone(updated.timezone);

      if (pref?.theme) {
        const loadedTheme = pref.theme.toLowerCase() === 'dark' ? 'dark' : 'light';
        setInitialTheme(loadedTheme);
        if (loadedTheme !== theme && onThemeChange) {
          onThemeChange(loadedTheme);
        }
      }
      if (pref && onUpdateBackground) {
        onUpdateBackground({
          backgroundUrl: pref.backgroundUrl || '',
          backgroundType: (pref.backgroundType as any) || 'NONE',
          overlayDarkness: pref.overlayDarkness !== undefined ? pref.overlayDarkness : 50,
        });
      }
    };

    loadAllSettings();
    return () => { cancelled = true; };
  }, [currentUser?.email]);

  // Check if dirty (settings, slots, and theme)
  useEffect(() => {
    const settingsDirty = JSON.stringify(settings) !== JSON.stringify(initialSettings);
    const slotsDirty = JSON.stringify(slots) !== JSON.stringify(initialSlots);
    const themeDirty = theme !== initialTheme;
    const overallDirty = settingsDirty || slotsDirty || themeDirty;
    setIsDirty(overallDirty);
    onDirtyChange?.(overallDirty);
  }, [settings, initialSettings, slots, initialSlots, theme, initialTheme, onDirtyChange]);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isDirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  useEffect(() => {
    onSaveRef?.(handleSave);
    onCancelRef?.(handleCancel);
  });

  const handleChange = <K extends keyof UserSettingsData>(field: K, value: UserSettingsData[K]) => {
    setSettings((prev) => ({
      ...prev,
      [field]: value,
    }));
    if (field === 'language' && typeof value === 'string') {
      setLanguage(value);
    }
    if (field === 'timezone' && typeof value === 'string') {
      setStoredTimezone(value);
    }
  };

  // ── Email Verification (OTP) Handlers ──
  const handleOpenVerifyEmailModal = async () => {
    setVerifyEmailOtp('');
    setVerifyEmailError(null);
    setVerifyEmailInfo(null);
    setVerifyEmailSuccess(false);
    setIsVerifyEmailModalOpen(true);
    setIsSendingVerifyOtp(true);
    try {
      const res = await authService.sendEmailVerificationOtp();
      if (res.alreadyVerified) {
        setEmailVerified(true);
        setIsVerifyEmailModalOpen(false);
        onShowToast?.(isEnglishActive() ? 'Your email is already verified.' : 'Email của bạn đã được xác minh.');
        return;
      }
      setVerifyEmailInfo(res.message ? messagePair(res.message, res.mailSent === false || !res.success
        ? 'We could not confirm delivery of the verification email.'
        : 'A verification code was sent to your email.') : null);
      setVerifyOtpCountdown(60);
    } catch (err: any) {
      setVerifyEmailError(settingsApiMessage(err, "Không thể gửi mã OTP xác minh.", "Failed to send verification code."));
    } finally {
      setIsSendingVerifyOtp(false);
    }
  };

  const handleResendVerifyEmailOtp = async () => {
    if (verifyOtpCountdown > 0 || isSendingVerifyOtp) return;
    setIsSendingVerifyOtp(true);
    setVerifyEmailError(null);
    try {
      const res = await authService.sendEmailVerificationOtp();
      setVerifyEmailInfo(res.message ? messagePair(res.message, res.mailSent === false || !res.success
        ? 'We could not confirm delivery of the verification email.'
        : 'A verification code was sent to your email.') : null);
      setVerifyOtpCountdown(60);
    } catch (err: any) {
      setVerifyEmailError(settingsApiMessage(err, "Không thể gửi lại mã OTP.", "Failed to resend code."));
    } finally {
      setIsSendingVerifyOtp(false);
    }
  };

  const handleSubmitVerifyEmailOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = verifyEmailOtp.trim();
    if (code.length !== 6) {
      setVerifyEmailError(messagePair("Vui lòng nhập đủ 6 chữ số mã OTP.", "Please enter all 6 digits."));
      return;
    }
    setIsVerifyingEmail(true);
    setVerifyEmailError(null);
    try {
      await authService.verifyAccountEmail(code);
      setEmailVerified(true);
      setVerifyEmailSuccess(true);
      onShowToast?.(activeText("Xác minh địa chỉ email thành công!", "Email address verified successfully!"));
      setTimeout(() => {
        setIsVerifyEmailModalOpen(false);
        setVerifyEmailSuccess(false);
        setVerifyEmailOtp('');
      }, 900);
    } catch (err: any) {
      setVerifyEmailError(settingsApiMessage(err, "Mã OTP không chính xác hoặc đã hết hạn.", "Invalid or expired OTP code."));
    } finally {
      setIsVerifyingEmail(false);
    }
  };

  // ── Browser & OS Notification Center Handlers ──
  const handleToggleBrowserNotifications = async (checked: boolean) => {
    if (!checked) {
      handleChange('browserNotifications', false);
      return;
    }
    if (!browserNotificationService.isSupported()) {
      setBrowserNotifPerm('unsupported');
      onShowToast?.(t('settings.notif.permUnsupported'));
      return;
    }
    const perm = await browserNotificationService.requestPermission();
    setBrowserNotifPerm(perm);
    if (perm === 'granted') {
      handleChange('browserNotifications', true);
      onShowToast?.(
        isEnglishActive()
          ? 'Browser & OS notifications authorized! Remember to save settings.'
          : 'Đã cấp quyền thông báo hệ điều hành! Bấm "Lưu thiết lập" để đồng bộ.'
      );
    } else if (perm === 'denied') {
      handleChange('browserNotifications', false);
      onShowToast?.(activeText("Trình duyệt đang chặn thông báo — hãy bật lại tại biểu tượng ổ khóa trên thanh địa chỉ", "Notifications are blocked by your browser. Re-enable them in the address bar site settings."));
    } else {
      handleChange('browserNotifications', false);
    }
  };

  const handleSendTestOsNotification = async () => {
    let perm = browserNotificationService.getPermission();
    if (perm === 'default') {
      perm = await browserNotificationService.requestPermission();
      setBrowserNotifPerm(perm);
    }
    if (perm !== 'granted') {
      onShowToast?.(activeText("Trình duyệt đang chặn thông báo — hãy bật lại tại biểu tượng ổ khóa trên thanh địa chỉ", "Notifications are blocked by your browser. Re-enable them in the address bar site settings."));
      return;
    }
    const sent = await browserNotificationService.sendOsNotification({
      title: isEnglishActive() ? 'SmartTask · Notification Active' : 'SmartTask · Thông báo hoạt động',
      body: isEnglishActive()
        ? 'Reminders and schedule alerts will now appear directly in your OS Notification Center.'
        : 'Các lời nhắc công việc và cảnh báo trùng lịch sẽ hiển thị trực tiếp tại Trung tâm thông báo của hệ điều hành.',
      tag: 'smarttask-test-push',
      bypassQuietHours: true,
    });
    if (sent) {
      onShowToast?.(
        isEnglishActive()
          ? 'Test notification sent to your OS Notification Center!'
          : 'Đã gửi thông báo thử tới Trung tâm thông báo của hệ điều hành!'
      );
    } else {
      onShowToast?.(
        isEnglishActive()
          ? 'Could not display OS notification. Please check your OS Focus Assist / Do Not Disturb settings.'
          : 'Không thể hiển thị thông báo hệ điều hành. Hãy kiểm tra chế độ Tập trung (Focus Assist) trên Windows/macOS.'
      );
    }
  };

  // ── Daily Email Summary Handlers ──
  const handleToggleMorningSummaryEmail = (checked: boolean) => {
    if (checked && !emailVerified) {
      onShowToast?.(t('settings.notif.digestNeedVerify'));
      return;
    }
    handleChange('morningSummaryEmail', checked);
  };

  const handleSendDailyDigestNow = async () => {
    if (!emailVerified) {
      onShowToast?.(t('settings.notif.digestNeedVerify'));
      return;
    }
    if (isSendingDigestNow) return;
    setIsSendingDigestNow(true);
    try {
      const res = await preferenceService.sendDailyDigestNow();
      onShowToast?.((!isEnglishActive() && res.message) || (isEnglishActive() ? (res.mailSent ? 'Daily summary email sent!' : 'The daily summary email was not sent.') : 'Đã gửi email tổng hợp lịch trình!'));
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, isEnglishActive() ? 'Could not send summary email.' : 'Không thể gửi email tổng hợp.'));
    } finally {
      setIsSendingDigestNow(false);
    }
  };

  const handleAvatarFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      onShowToast?.(activeText("⚠️ Kích thước ảnh không được vượt quá 15MB", "⚠️ The image must not exceed 15 MB."));
      return;
    }
    try {
      onShowToast?.(activeText("⏳ Đang tải ảnh đại diện lên...", "⏳ Uploading your profile photo..."));
      const uploadRes = await authService.uploadAvatar(file);
      if (uploadRes.success && uploadRes.avatarUrl) {
        handleChange('avatarUrl', uploadRes.avatarUrl);
        if (onUpdateProfile) {
          onUpdateProfile({ fullName: settings.fullName, phone: settings.phone, avatarUrl: uploadRes.avatarUrl });
        }
        onShowToast?.(activeText("✓ Đã tải ảnh đại diện và đồng bộ thành công!", "✓ Profile photo uploaded and synced!"));
        await loadMediaHistory();
      }
    } catch (err: any) {
      console.error('Lỗi upload avatar lên backend:', err);
      onShowToast?.(formatApiErrorMessage(err, activeText("⚠️ Không thể tải ảnh đại diện lên. Vui lòng thử ảnh PNG/JPG nhỏ hơn.", "⚠️ Could not upload the profile photo. Try a smaller PNG or JPG.")));
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };




  const handleRemoveAvatar = () => {
    handleChange('avatarUrl', '');
    onShowToast?.(activeText("✓ Đã xóa ảnh đại diện. Nhớ bấm \"Lưu thiết lập\" để cập nhật.", "✓ Profile photo removed. Select \"Save settings\" to apply the change."));
  };

  const toggleDay = (dayId: string) => {
    const currentDays = settings.workingDays;
    const exists = currentDays.includes(dayId);
    if (exists && currentDays.length <= 1) {
      onShowToast?.(activeText("⚠️ Cần giữ lại ít nhất 1 ngày làm việc trong tuần.", "⚠️ Keep at least one working day each week."));
      return;
    }
    const updated = exists ? currentDays.filter((d) => d !== dayId) : [...currentDays, dayId];
    handleChange('workingDays', updated);
  };

  // ── Background Personalization Handlers ──
  const handleDarknessChange = (value: number) => {
    handleChange('overlayDarkness', value);
    if (onUpdateBackground) {
      onUpdateBackground({
        backgroundUrl: settings.backgroundUrl,
        backgroundType: settings.backgroundType,
        overlayDarkness: value,
      });
    }
  };

  const handleBackgroundFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const maxBytes = file.type.startsWith('video/') ? 50 * 1024 * 1024 : 10 * 1024 * 1024;
    if (file.size > maxBytes) {
      onShowToast?.(activeText(`⚠️ ${file.type.startsWith('video/') ? 'Video' : 'Ảnh'} không được vượt quá ${file.type.startsWith('video/') ? 50 : 10}MB`, `⚠️ ${file.type.startsWith('video/') ? 'Videos' : 'Images'} must not exceed ${file.type.startsWith('video/') ? 50 : 10} MB`));
      return;
    }
    try {
      onShowToast?.(activeText("⏳ Đang tải hình nền / video lên...", "⏳ Uploading your wallpaper..."));
      const res = await preferenceService.uploadBackground(file);
      if (res.success && res.backgroundUrl) {
        setSettings((prev) => ({
          ...prev,
          backgroundUrl: res.backgroundUrl,
          backgroundType: res.backgroundType,
          overlayDarkness: res.overlayDarkness ?? 50,
        }));
        if (onUpdateBackground) {
          onUpdateBackground({
            backgroundUrl: res.backgroundUrl,
            backgroundType: res.backgroundType,
            overlayDarkness: res.overlayDarkness ?? 50,
          });
        }
        onShowToast?.(activeText(`✓ Đã tải và lưu ${res.backgroundType === 'VIDEO' ? 'video' : 'hình ảnh'} nền vào lịch sử thành công!`, `✓ Uploaded and saved your wallpaper ${res.backgroundType === 'VIDEO' ? 'video' : 'image'} to history!`));
        await loadMediaHistory();
      }
    } catch (err: any) {
      console.error('Lỗi khi tải hình nền:', err);
      onShowToast?.(activeText("⚠️ Không thể tải tệp hình nền lên. Vui lòng thử lại.", "⚠️ Could not upload the wallpaper. Please try again."));
    }
    if (bgFileInputRef.current) bgFileInputRef.current.value = '';
  };

  const handleSelectHistoryAvatar = (url: string) => {
    handleChange('avatarUrl', url);
    if (onUpdateProfile) {
      onUpdateProfile({ fullName: settings.fullName, phone: settings.phone, avatarUrl: url });
    }
    onShowToast?.(activeText("✓ Đã áp dụng ảnh đại diện từ lịch sử!", "✓ Profile photo applied from history!"));
  };

  const handleSelectHistoryBg = (item: MediaHistoryItem) => {
    const bgType = item.mediaType === 'BACKGROUND_VIDEO' ? 'VIDEO' : 'IMAGE';
    setSettings((prev) => ({
      ...prev,
      backgroundUrl: item.url,
      backgroundType: bgType,
      overlayDarkness: prev.overlayDarkness ?? 50,
    }));
    if (onUpdateBackground) {
      onUpdateBackground({
        backgroundUrl: item.url,
        backgroundType: bgType,
        overlayDarkness: settings.overlayDarkness ?? 50,
      });
    }
    onShowToast?.(activeText(`✓ Đã áp dụng ${bgType === 'VIDEO' ? 'video' : 'hình ảnh'} nền từ lịch sử!`, `✓ Wallpaper ${bgType === 'VIDEO' ? 'video' : 'image'} applied from history!`));
  };

  const handleDeleteMediaHistory = async (e: React.MouseEvent, id: number, type: 'AVATAR' | 'BACKGROUND') => {
    e.stopPropagation();
    try {
      await mediaService.deleteHistory(id);
      if (type === 'AVATAR') {
        setAvatarHistory((prev) => prev.filter((item) => item.id !== id));
      } else {
        setBgHistory((prev) => prev.filter((item) => item.id !== id));
      }
      onShowToast?.(activeText("✓ Đã xóa khỏi lịch sử lưu trữ", "✓ Removed from upload history."));
    } catch (err) {
      console.error('Lỗi xóa media history:', err);
    }
  };

  const handleRemoveBackground = () => {
    setSettings((prev) => ({
      ...prev,
      backgroundUrl: '',
      backgroundType: 'NONE',
    }));
    if (onUpdateBackground) {
      onUpdateBackground({
        backgroundUrl: '',
        backgroundType: 'NONE',
        overlayDarkness: settings.overlayDarkness ?? 50,
      });
    }
    onShowToast?.(activeText("✓ Đã xóa hình nền cá nhân. Bấm \"Lưu thiết lập\" để cập nhật.", "✓ Custom wallpaper removed. Select \"Save settings\" to apply the change."));
  };

  const handleSave = async (): Promise<boolean> => {
    const session = getSessionVersion();
    if (isSaving) return false;

    const nameValidation = validateFullName(settings.fullName);
    if (!nameValidation.isValid) {
      onShowToast?.(`⚠️ ${activeText(nameValidation.message ?? "", "Enter a full name between 2 and 100 characters.")}`);
      return false;
    }
    const phoneValidation = validatePhoneNumber(settings.phone);
    if (!phoneValidation.isValid) {
      onShowToast?.(`⚠️ ${activeText(phoneValidation.message ?? "", "Use at most 20 characters: digits, spaces, plus signs, parentheses, periods, or hyphens.")}`);
      return false;
    }
    if (slots.length > 30) {
      onShowToast?.(activeText("⚠️ Số lượng khung giờ cố định không được vượt quá 30.", "⚠️ You can have at most 30 fixed time slots."));
      return false;
    }

    const workStartCheck = settings.workHours.split('-')[0]?.trim() || '08:00';
    const workEndCheck = settings.workHours.split('-')[1]?.trim() || '18:00';
    if (!isValidTimeRange(workStartCheck, workEndCheck)) {
      onShowToast?.(activeText("⚠️ Giờ kết thúc làm việc phải lớn hơn giờ bắt đầu.", "⚠️ Work end time must be later than work start time."));
      return false;
    }

    const [lunchStartCheck, lunchEndCheck] = parseTimeRange(settings.lunchBreak, '12:00', '13:00');
    if (!isValidTimeRange(lunchStartCheck, lunchEndCheck)) {
      onShowToast?.(activeText("⚠️ Giờ kết thúc nghỉ trưa phải lớn hơn giờ bắt đầu.", "⚠️ Lunch break end time must be later than its start time."));
      return false;
    }

    const invalidSlot = slots.find((s) => !isValidTimeRange(s.startTime, s.endTime));
    if (invalidSlot) {
      onShowToast?.(activeText(`⚠️ Khung giờ "${invalidSlot.slotName || 'Chưa đặt tên'}" có giờ kết thúc chưa lớn hơn giờ bắt đầu.`, `⚠️ The end time for "${invalidSlot.slotName || 'Untitled'}" must be later than its start time.`));
      return false;
    }

    setIsSaving(true);
    setIsSavedRecently(false);
    const saveStartedAt = Date.now();

    const legacyPrefs = {
      workStartTime: workStartCheck,
      workEndTime: workEndCheck,
      bufferTime: parseInt(settings.bufferMinutes, 10) || 15,
      workingDays: settings.workingDays,
    };

    const [dndStartVal, dndEndVal] = parseTimeRange(settings.dndHours, '22:00', '07:00');
    if (dndStartVal === dndEndVal) {
      onShowToast?.(activeText("⚠️ Giờ kết thúc Không làm phiền phải khác giờ bắt đầu.", "⚠️ Do Not Disturb start and end times must differ."));
      setIsSaving(false);
      return false;
    }
    const reminderMin = parseInt(settings.reminderBefore, 10) || 15;
    const normalizedSlotsPayload: KhungGioItemDto[] = slots.map((s, idx) => ({
      ...s,
      orderIndex: idx + 1,
      slotName: (s.slotName || activeText(`Khung giờ ${idx + 1}`, `Time slot ${idx + 1}`)).trim(),
      slotType: normalizeCategoryName(s.slotType),
      note: s.note?.trim() || undefined,
      isActive: s.isActive !== false,
    }));

    try {
      const [, , updatedSlots] = await Promise.all([
        authService.updateProfile({
          fullName: settings.fullName,
          phone: settings.phone,
          avatarUrl: settings.avatarUrl,
        }),
        preferenceService.updatePreferences({
          workStartTime: legacyPrefs.workStartTime,
          workEndTime: legacyPrefs.workEndTime,
          workDays: settings.workingDays.join(','),
          bufferMinutes: legacyPrefs.bufferTime,
          peakProductivityTime: settings.peakProductivityTime || 'MORNING',
          autoReschedule: settings.autoRescheduleOverdue,
          timeZone: normalizeTimezoneIana(settings.timezone),
          backgroundUrl: settings.backgroundUrl,
          backgroundType: settings.backgroundType,
          overlayDarkness: settings.overlayDarkness,
          lunchBreakStart: lunchStartCheck,
          lunchBreakEnd: lunchEndCheck,
          allowWeekendTasks: settings.allowWeekend,
          allowWeekends: settings.allowWeekend,
          aiAutoFindSlot: settings.autoScheduleUnscheduled,
          autoFindGaps: settings.autoScheduleUnscheduled,
          aiAlwaysAskBeforeChange: settings.alwaysAskBeforeChange,
          alwaysAskBeforeReschedule: settings.alwaysAskBeforeChange,
          aiAllowSplitLongTasks: settings.allowSplitLongTasks,
          allowTaskBreakdown: settings.allowSplitLongTasks,
          aiAutoMoveFixedTasks: settings.autoMoveFixedTasks,
          autoRescheduleFixedTasks: settings.autoMoveFixedTasks,
          reminderMinutesBefore: reminderMin,
          reminderBeforeMinutes: reminderMin,
          dndStartTime: dndStartVal,
          doNotDisturbStart: dndStartVal,
          dndEndTime: dndEndVal,
          doNotDisturbEnd: dndEndVal,
          enableDeviceNotifications: settings.browserNotifications,
          deviceNotifications: settings.browserNotifications,
          enableMorningSummaryEmail: settings.morningSummaryEmail,
          morningBriefingEmail: settings.morningSummaryEmail,
          morningSummaryTime: settings.morningSummaryTime || '07:30',
          language: settings.language,
          theme: theme.toUpperCase(),
        }),
        aiService.updateTimeSlots(normalizedSlotsPayload),
      ]);

      // Đảm bảo hiệu ứng vòng xoay đồng bộ hiển thị mượt tối thiểu 420ms để người dùng thấy rõ quá trình đồng bộ
      const elapsed = Date.now() - saveStartedAt;
      if (elapsed < 420) {
        await new Promise((resolve) => setTimeout(resolve, 420 - elapsed));
      }

      if (session !== getSessionVersion()) return false;
      const syncedSlots = (updatedSlots || normalizedSlotsPayload).map((s, idx) => ({
        ...s,
        orderIndex: s.orderIndex ?? idx + 1,
        slotType: normalizeCategoryName(s.slotType),
      }));

      localStorage.setItem('smarttask_settings_full', JSON.stringify(settings));
      localStorage.setItem('smarttask_preferences', JSON.stringify(legacyPrefs));
      setLanguage(settings.language);
      setStoredTimezone(settings.timezone);
      browserNotificationService.savePrefSnapshot({
        enabled: settings.browserNotifications,
        reminderMinutesBefore: reminderMin,
        dndStartTime: dndStartVal,
        dndEndTime: dndEndVal,
      });
      try {
        localStorage.setItem('smarttask_auto_schedule', String(!settings.alwaysAskBeforeChange));
      } catch {}
      window.dispatchEvent(
        new CustomEvent('smarttask:ai-prefs-changed', {
          detail: { alwaysAskBeforeChange: settings.alwaysAskBeforeChange },
        })
      );

      setSlots(syncedSlots);
      setInitialSlots(syncedSlots);
      setInitialSettings(settings);
      setInitialTheme(theme);
      setIsDirty(false);
      setIsSavedRecently(true);

      if (onUpdateBackground) {
        onUpdateBackground({
          backgroundUrl: settings.backgroundUrl,
          backgroundType: settings.backgroundType,
          overlayDarkness: settings.overlayDarkness,
        });
      }

      onShowToast?.(isEnglishActive() ? 'All settings saved and synced!' : '✓ Đã lưu và đồng bộ toàn bộ thiết lập thành công!');
      setTimeout(() => {
        setIsSavedRecently(false);
      }, 2600);
      return true;
    } catch (err: any) {
      console.error('Lỗi khi đồng bộ thiết lập lên máy chủ:', err);
      onShowToast?.(formatApiErrorMessage(err, activeText("⚠️ Không thể lưu thiết lập lúc này. Vui lòng thử lại!", "⚠️ Could not save settings. Please try again.")));
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancel = () => {
    setSettings(initialSettings);
    setSlots(initialSlots);
    setLanguage(initialSettings.language);
    setStoredTimezone(initialSettings.timezone);
    if (theme !== initialTheme && onThemeChange) {
      onThemeChange(initialTheme);
    }
    if (onUpdateBackground) {
      onUpdateBackground({
        backgroundUrl: initialSettings.backgroundUrl || '',
        backgroundType: initialSettings.backgroundType || 'NONE',
        overlayDarkness: initialSettings.overlayDarkness ?? 50,
      });
    }
    const wasDirty = isDirty;
    setIsDirty(false);
    if (wasDirty && onShowToast) {
      onShowToast(activeText("Đã hủy các thay đổi chưa lưu.", "Unsaved changes discarded."));
    }
    if (onBackToCalendar && !wasDirty) {
      onBackToCalendar();
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);

    if (passwordModalMode === 'otp') {
      const trimmedOtp = passwordOtp.trim();
      if (!trimmedOtp || trimmedOtp.length < 6) {
        setPasswordError(messagePair("Vui lòng nhập đủ 6 chữ số mã OTP xác thực", "Please enter all 6 digits of the verification code."));
        return;
      }
      if (newPassword.length < 8 || newPassword.length > 50
        || new TextEncoder().encode(newPassword).length > 72) {
        setPasswordError(messagePair("Mật khẩu mới phải có từ 8 đến 50 ký tự và không vượt quá giới hạn mã hóa.", "The new password must be 8–50 characters and at most 72 UTF-8 bytes."));
        return;
      }
      if (newPassword !== confirmPassword) {
        setPasswordError(messagePair("Xác nhận mật khẩu mới không khớp", "The new passwords do not match."));
        return;
      }

      setIsChangingPassword(true);
      try {
        const userEmail = currentUser?.email || settings.email;
        await authService.resetPassword({
          email: userEmail,
          otp: trimmedOtp,
          newPassword,
        });
        setPasswordSuccess(true);
        setTimeout(() => {
          setPasswordSuccess(false);
          setIsPasswordModalOpen(false);
          setPasswordModalMode('normal');
          setCurrentPassword('');
          setNewPassword('');
          setConfirmPassword('');
          setPasswordOtp('');
          if (onShowToast) {
            onShowToast(activeText("✓ Đổi mật khẩu tài khoản thành công!", "✓ Account password changed!"));
          }
        }, 1000);
      } catch (err: any) {
        const msg = settingsApiMessage(err, "Mã OTP không chính xác hoặc đã hết hạn.", "The verification code is invalid or has expired.");
        setPasswordError(msg);
      } finally {
        setIsChangingPassword(false);
      }
      return;
    }

    if (!currentPassword) {
      setPasswordError(messagePair("Vui lòng nhập mật khẩu hiện tại", "Please enter your current password."));
      return;
    }
    if (newPassword.length < 8 || newPassword.length > 50
      || new TextEncoder().encode(newPassword).length > 72) {
      setPasswordError(messagePair("Mật khẩu mới phải có từ 8 đến 50 ký tự và không vượt quá giới hạn mã hóa.", "The new password must be 8–50 characters and at most 72 UTF-8 bytes."));
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError(messagePair("Xác nhận mật khẩu mới không khớp", "The new passwords do not match."));
      return;
    }

    setIsChangingPassword(true);
    try {
      await authService.changePassword({
        currentPassword,
        newPassword,
      });
      setPasswordSuccess(true);
      setTimeout(() => {
        setPasswordSuccess(false);
        setIsPasswordModalOpen(false);
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        if (onShowToast) {
          onShowToast(activeText("✓ Đổi mật khẩu tài khoản thành công!", "✓ Account password changed!"));
        }
      }, 1000);
    } catch (err: any) {
      const msg = settingsApiMessage(err, "Mật khẩu hiện tại không chính xác. Vui lòng thử lại.", "Your current password is incorrect. Please try again.");
      setPasswordError(msg);
    } finally {
      setIsChangingPassword(false);
    }
  };

  const handleStartForgotPasswordOtp = async () => {
    const userEmail = currentUser?.email || settings.email;
    if (!userEmail) {
      setPasswordError(messagePair("Không tìm thấy địa chỉ email tài khoản.", "No email address was found for this account."));
      return;
    }
    setPasswordModalMode('otp');
    setPasswordError(null);
    setPasswordOtp('');
    setIsSendingOtp(true);
    try {
      await authService.forgotPassword(userEmail);
      setOtpResendCountdown(60);
    } catch (err: any) {
      const msg = settingsApiMessage(err, "Không thể gửi mã OTP. Vui lòng thử lại sau.", "Could not send the verification code. Please try again later.");
      setPasswordError(msg);
    } finally {
      setIsSendingOtp(false);
    }
  };

  const handleResendOtpInSettings = async () => {
    if (otpResendCountdown > 0 || isSendingOtp) return;
    const userEmail = currentUser?.email || settings.email;
    if (!userEmail) return;
    setIsSendingOtp(true);
    setPasswordError(null);
    try {
      await authService.forgotPassword(userEmail);
      setOtpResendCountdown(60);
    } catch (err: any) {
      const msg = settingsApiMessage(err, "Không thể gửi lại mã OTP.", "Could not resend the verification code.");
      setPasswordError(msg);
    } finally {
      setIsSendingOtp(false);
    }
  };

  const handleOpenPasswordAction = () => {
    const user = currentUser || authService.getCurrentUser();
    const isGoogleWithoutPassword = user?.authProvider === 'GOOGLE' && user?.hasPassword !== true;

    if (isGoogleWithoutPassword) {
      setSetupUsername('');
      setSetupPassword('');
      setSetupConfirmPassword('');
      setSetupError(null);
      setSetupSuccess(false);
      setIsGoogleSetupModalOpen(true);
    } else {
      setPasswordModalMode('normal');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordOtp('');
      setOtpResendCountdown(0);
      setPasswordError(null);
      setPasswordSuccess(false);
      setIsPasswordModalOpen(true);
    }
  };

  const handleGoogleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSetupError(null);

    if (!setupUsername || setupUsername.trim().length < 2) {
      setSetupError(messagePair("Tên người dùng / họ và tên phải từ 2 đến 100 ký tự", "Your username or full name must be 2–100 characters."));
      return;
    }
    if (setupPassword.length < 8 || setupPassword.length > 50
      || new TextEncoder().encode(setupPassword).length > 72) {
      setSetupError(messagePair("Mật khẩu mới phải có từ 8 đến 50 ký tự và không vượt quá giới hạn mã hóa.", "The new password must be 8–50 characters and at most 72 UTF-8 bytes."));
      return;
    }
    if (setupPassword !== setupConfirmPassword) {
      setSetupError(messagePair("Xác nhận mật khẩu mới không khớp", "The new passwords do not match."));
      return;
    }

    setIsSubmittingSetup(true);
    try {
      const updatedUser = await authService.setPassword({
        username: setupUsername.trim(),
        newPassword: setupPassword,
      });

      setSetupSuccess(true);
      setSettings((prev) => ({
        ...prev,
        fullName: updatedUser.fullName || prev.fullName,
      }));

      if (onUpdateProfile) {
        onUpdateProfile({
          fullName: updatedUser.fullName,
          phone: updatedUser.phone,
          avatarUrl: updatedUser.avatarUrl,
        });
      }
      onShowToast?.(activeText("✓ Đã tạo tên người dùng và mật khẩu thành công! Bây giờ bạn đã có thể đổi mật khẩu bất cứ lúc nào.", "✓ Username and password created. You can now change your password at any time."));

      setTimeout(() => {
        setSetupSuccess(false);
        setIsGoogleSetupModalOpen(false);
      }, 1000);
    } catch (err: any) {
      const msg = settingsApiMessage(err, "Không thể thiết lập mật khẩu cho tài khoản Google.", "Could not set a password for your Google account.");
      setSetupError(msg);
    } finally {
      setIsSubmittingSetup(false);
    }
  };

  // Get user initials for avatar
  const initials = (settings.fullName || 'Minh Anh')
    .split(' ')
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  // Parse time ranges for dropdown selection
  const [workStart, workEnd] = parseTimeRange(settings.workHours, '08:00', '18:00');
  const [lunchStart, lunchEnd] = parseTimeRange(settings.lunchBreak, '12:00', '13:00');
  const [dndStart, dndEnd] = parseTimeRange(settings.dndHours, '22:00', '07:00');

  const updateWorkHours = (start: string, end: string) => {
    const safeStart = clampStartTime(start);
    const safeEnd = ensureValidEndTime(safeStart, end, 60);
    handleChange('workHours', `${safeStart} - ${safeEnd}`);
  };

  const updateLunchBreak = (start: string, end: string) => {
    const safeStart = clampStartTime(start);
    const safeEnd = ensureValidEndTime(safeStart, end, 60);
    handleChange('lunchBreak', `${safeStart} - ${safeEnd}`);
  };

  const updateDndHours = (start: string, end: string) => {
    if (start === end) {
      onShowToast?.(activeText("⚠️ Giờ kết thúc Không làm phiền phải khác giờ bắt đầu.", "⚠️ Do Not Disturb start and end times must differ."));
      return;
    }
    handleChange('dndHours', `${start} - ${end}`);
  };


  // ── Settings Cards Definition ──
  const clientEnv = detectClientEnvironment();
  const activeTimezoneOpt = getTimezoneOption(settings.timezone);

  // Card 1: Thông tin tài khoản
  const accountInfoCard = (
    <div className="settings-card">
      <div className="settings-card-header">
        <div className="card-icon-badge user-badge">
          <User size={18} />
        </div>
        <div>
          <h2 className="card-title">{t('settings.account.title')}</h2>
          <p className="card-subtitle">{t('settings.account.subtitle')}</p>
        </div>
      </div>

      <div className="avatar-section-wrapper">
        <div className="avatar-section">
          <input
            type="file"
            ref={fileInputRef}
            style={{ display: 'none' }}
            accept="image/*"
            onChange={handleAvatarFile}
          />
          <div
            className="avatar-circle-wrapper"
            onClick={() => fileInputRef.current?.click()}
            title={t('settings.account.uploadAvatar')}
          >
            <div className="avatar-circle">
              {settings.avatarUrl ? (
                <img
                  src={settings.avatarUrl}
                  alt={tr("Ảnh đại diện", "Profile photo")}
                  className="avatar-image-preview"
                />
              ) : (
                initials
              )}
            </div>
            <div className="avatar-badge-btn" title={t('settings.account.uploadAvatar')}>
              <Camera size={13} />
            </div>
          </div>

          <div className="avatar-details">
            <div className="avatar-name">{settings.fullName || (isEnglish ? 'User' : 'Người dùng')}</div>
            <div className="avatar-email-sub">{settings.email}</div>
            <div className="avatar-actions-row">
              <button
                type="button"
                className="avatar-action-btn primary"
                onClick={() => fileInputRef.current?.click()}
                title={t('settings.account.uploadAvatar')}
              >
                <Upload size={13} />
                <span>{t('settings.account.uploadAvatar')}</span>
              </button>
              {avatarHistory.length > 0 && (
                <button
                  type="button"
                  className={`avatar-action-btn ${showPresets ? 'active' : ''}`}
                  onClick={() => setShowPresets(!showPresets)}
                  title={t('settings.account.avatarHistory')}
                >
                  <Clock size={13} />
                  <span>{t('settings.account.avatarHistory')} ({avatarHistory.length})</span>
                </button>
              )}
              {settings.avatarUrl && (
                <button
                  type="button"
                  className="avatar-action-btn danger"
                  onClick={handleRemoveAvatar}
                  title={t('settings.account.removeAvatar')}
                >
                  <Trash2 size={13} />
                  <span>{t('settings.account.removeAvatar')}</span>
                </button>
              )}
            </div>
          </div>

          {emailVerified ? (
            <div className="verified-badge" title={isEnglish ? 'Email verified' : 'Địa chỉ email đã được xác minh'}>
              <Check size={12} />
              <span>{t('settings.account.emailVerified')}</span>
            </div>
          ) : (
            <div className="email-verify-cluster">
              <div className="unverified-badge">
                <ShieldAlert size={12} />
                <span>{t('settings.account.emailUnverified')}</span>
              </div>
              <button
                type="button"
                className="btn-verify-email-inline"
                onClick={handleOpenVerifyEmailModal}
                disabled={isSendingVerifyOtp}
              >
                <Mail size={12} />
                <span>{t('settings.account.verifyEmailBtn')}</span>
              </button>
            </div>
          )}
        </div>

        {/* Lịch sử ảnh đại diện của người dùng (tự tải lên và lưu vào CSDL) */}
        {showPresets && (
          <div className="avatar-drawer">
            <div className="avatar-drawer-title">
              <Clock size={14} />
              <span>{tr(`Lịch sử ảnh đại diện đã tải lên (${avatarHistory.length}):`, `Uploaded profile photos (${avatarHistory.length}):`)}</span>
            </div>
            {avatarHistory.length === 0 ? (
              <div style={{ fontSize: '0.80rem', color: 'var(--text-muted)', padding: '12px 6px', textAlign: 'center' }}>
                {tr("Chưa có ảnh nào trong lịch sử. Hãy bấm ", "No uploaded profile photos yet. Select ")}<strong>{tr("\"Tải ảnh lên\"", "\"Upload photo\"")}</strong>{tr(" để thêm ảnh từ máy của bạn!", " to add one from your device.")}
              </div>
            ) : (
              <div className="preset-avatars-grid">
                {avatarHistory.map((item) => {
                  const isSelected = settings.avatarUrl === item.url;
                  return (
                    <div
                      key={item.id}
                      className={`preset-avatar-item ${isSelected ? 'selected' : ''}`}
                      onClick={() => handleSelectHistoryAvatar(item.url)}
                      style={{ position: 'relative' }}
                      title={tr(`Bấm để chọn ảnh này (Tải lên ngày: ${formatSettingsDate(item.createdAt)})`, `Select this photo (uploaded ${formatSettingsDate(item.createdAt)})`)}
                    >
                      <img src={item.url} alt={tr("Ảnh đại diện lịch sử", "Uploaded profile photo")} />
                      {isSelected && (
                        <div className="preset-selected-check">
                          <Check size={10} />
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={(e) => handleDeleteMediaHistory(e, item.id, 'AVATAR')}
                        title={tr("Xóa ảnh này khỏi lịch sử", "Remove this photo from history")}
                        aria-label={tr("Xóa ảnh này khỏi lịch sử", "Remove this photo from history")}
                        style={{
                          position: 'absolute',
                          top: -4,
                          right: -4,
                          width: 16,
                          height: 16,
                          borderRadius: '50%',
                          background: '#EF4444',
                          color: '#fff',
                          border: 'none',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                          padding: 0,
                        }}
                      >
                        <X size={10} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="form-grid-2x2">
        <div className="form-group">
          <label className="form-label">{t('settings.account.fullName')}</label>
          <input
            type="text"
            className="form-input"
            value={settings.fullName}
            aria-label={t('settings.account.fullName')}
            onChange={(e) => handleChange('fullName', e.target.value)}
            placeholder={t('settings.account.fullNamePlaceholder')}
          />
        </div>

        <div className="form-group">
          <label className="form-label">{t('settings.account.phone')}</label>
          <input
            type="tel"
            className="form-input"
            value={settings.phone || ''}
            aria-label={t('settings.account.phone')}
            onChange={(e) => handleChange('phone', e.target.value)}
            placeholder="0901234567"
          />
        </div>

        <div className="form-group">
          <label className="form-label">{t('settings.account.emailLabel')}</label>
          <input
            type="email"
            className="form-input"
            value={settings.email}
            aria-label={t('settings.account.emailLabel')}
            disabled
            readOnly
            title={t('settings.account.emailLabel')}
            style={{ opacity: 0.75, cursor: 'not-allowed', background: 'var(--border-light)' }}
          />
        </div>

        <div className="form-group">
          <label className="form-label">{t('settings.account.language')}</label>
          <HoverSelect
            className="form-select"
            value={settings.language}
            aria-label={t('settings.account.language')}
            onChange={(e) => handleChange('language', e.target.value)}
          >
            <option value="Tiếng Việt">Tiếng Việt</option>
            <option value="English">English</option>
          </HoverSelect>
        </div>

        <div className="form-group" style={{ gridColumn: 'span 2' }}>
          <label className="form-label">{t('settings.account.timezone')}</label>
          <HoverSelect
            className="form-select"
            value={normalizeTimezoneIana(settings.timezone)}
            aria-label={t('settings.account.timezone')}
            onChange={(e) => handleChange('timezone', e.target.value)}
          >
            {TIMEZONE_OPTIONS.map((tz) => (
              <option key={tz.iana} value={tz.iana}>
                {isEnglish ? tz.labelEn : tz.labelVi}
              </option>
            ))}
          </HoverSelect>
        </div>
      </div>
    </div>
  );

  // Card 2: Giờ làm việc & khoảng nghỉ (Left Panel)
  const workDurationText = calcDurationHours(workStart, workEnd, t('settings.schedule.hoursPerDay'));

  const workHoursCard = (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 18 }}>
      {/* Header */}
      <div className="settings-card-header" style={{ marginBottom: 0 }}>
        <div className="card-icon-badge clock-badge">
          <Clock size={18} />
        </div>
        <div>
          <h2 className="card-title">{t('settings.schedule.title')}</h2>
          <p className="card-subtitle">{t('settings.schedule.subtitle')}</p>
        </div>
      </div>

      {/* 1. Ngày làm việc trong tuần */}
      <div className="settings-field-group" style={{ marginBottom: 0 }}>
        <div className="field-group-header">
          <span className="field-label" style={{ fontWeight: 600 }}>{t('settings.schedule.workDays')}</span>
          <div className="days-picker">
            {DAYS_OF_WEEK.map((d) => {
              const isSelected = settings.workingDays.includes(d.id);
              return (
                <button
                  key={d.id}
                  type="button"
                  className={`day-btn ${isSelected ? 'selected' : ''}`}
                  onClick={() => toggleDay(d.id)}
                >
                  {isEnglish ? d.labelEn : d.labelVi}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 2. Khung giờ làm việc chính */}
      <div className="form-group">
        <label className="form-label" style={{ fontWeight: 600, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{t('settings.schedule.mainWorkHours')}</span>
          <span style={{ fontSize: '0.74rem', color: 'var(--text-3)' }}>{t('settings.schedule.allSelectedDays')}</span>
        </label>
        <div className="schedule-work-hours-pill-row">
          <div className="schedule-work-hours-picker">
            <HoverSelect
              className="time-select"
              value={workStart}
              onChange={(e) => updateWorkHours(e.target.value, workEnd)}
              aria-label={tr("Giờ bắt đầu làm việc", "Work start time")}
            >
              {filterStartTimeOptions(getTimeOptions(workStart)).map((tOpt) => (
                <option key={tOpt} value={tOpt}>{tOpt}</option>
              ))}
            </HoverSelect>
            <span className="time-range-separator">–</span>
            <HoverSelect
              className="time-select"
              value={workEnd}
              onChange={(e) => updateWorkHours(workStart, e.target.value)}
              aria-label={tr("Giờ kết thúc làm việc", "Work end time")}
            >
              {filterEndTimeOptions(getTimeOptions(workEnd), workStart, workEnd).map((tOpt) => (
                <option key={tOpt} value={tOpt}>{tOpt}</option>
              ))}
            </HoverSelect>
            <Clock size={16} className="time-range-icon" />
          </div>
          <div className="schedule-hours-badge" title={t('settings.schedule.mainWorkHours')}>
            <Clock size={12} />
            <span>{workDurationText}</span>
          </div>
        </div>
      </div>

      {/* 3. Nghỉ trưa & Thời gian đệm (2 cột thoáng đãng) */}
      <div className="schedule-sub-grid-2cols">
        <div className="form-group">
          <label className="form-label" style={{ fontWeight: 600 }}>{t('settings.schedule.lunchBreak')}</label>
          <div className="time-range-picker">
            <HoverSelect
              className="time-select"
              value={lunchStart}
              onChange={(e) => updateLunchBreak(e.target.value, lunchEnd)}
              aria-label={tr("Giờ bắt đầu nghỉ trưa", "Lunch break start time")}
            >
              {filterStartTimeOptions(getTimeOptions(lunchStart)).map((tOpt) => (
                <option key={tOpt} value={tOpt}>{tOpt}</option>
              ))}
            </HoverSelect>
            <span className="time-range-separator">–</span>
            <HoverSelect
              className="time-select"
              value={lunchEnd}
              onChange={(e) => updateLunchBreak(lunchStart, e.target.value)}
              aria-label={tr("Giờ kết thúc nghỉ trưa", "Lunch break end time")}
            >
              {filterEndTimeOptions(getTimeOptions(lunchEnd), lunchStart, lunchEnd).map((tOpt) => (
                <option key={tOpt} value={tOpt}>{tOpt}</option>
              ))}
            </HoverSelect>
            <Clock size={16} className="time-range-icon" />
          </div>
        </div>

        <div className="form-group">
          <label className="form-label" style={{ fontWeight: 600 }}>{t('settings.schedule.buffer')}</label>
          <HoverSelect
            className="form-select"
            value={settings.bufferMinutes}
            aria-label={t('settings.schedule.buffer')}
            onChange={(e) => handleChange('bufferMinutes', e.target.value)}
          >
            <option value="5 phút">5 {t('settings.schedule.minutes')}</option>
            <option value="10 phút">10 {t('settings.schedule.minutes')}</option>
            <option value="15 phút">15 {t('settings.schedule.minutes')}</option>
            <option value="20 phút">20 {t('settings.schedule.minutes')}</option>
            <option value="30 phút">30 {t('settings.schedule.minutes')}</option>
          </HoverSelect>
        </div>
      </div>

      {/* 4. Khung giờ hiệu suất cao & Tùy chọn dời lịch */}
      <div className="form-group">
        <label className="form-label" style={{ fontWeight: 600 }}>{t('settings.schedule.peakTime')}</label>
        <HoverSelect
          className="form-select"
          value={settings.peakProductivityTime || 'MORNING'}
          aria-label={t('settings.schedule.peakTime')}
          onChange={(e) => handleChange('peakProductivityTime' as any, e.target.value)}
        >
          <option value="MORNING">{t('settings.schedule.peakMorning')}</option>
          <option value="AFTERNOON">{t('settings.schedule.peakAfternoon')}</option>
          <option value="EVENING">{t('settings.schedule.peakEvening')}</option>
          <option value="ALL_DAY">{t('settings.schedule.peakAllDay')}</option>
        </HoverSelect>
      </div>

      {/* 5. Tùy chọn đề xuất thông minh & Cuối tuần */}
      <div className="schedule-toggles-card">
        <div className="toggle-row" style={{ padding: '2px 0' }}>
          <div className="toggle-text">
            <div className="toggle-title" style={{ fontSize: '0.86rem' }}>{t('settings.schedule.allowWeekendTitle')}</div>
            <div className="toggle-subtitle" style={{ fontSize: '0.74rem' }}>{t('settings.schedule.allowWeekendSub')}</div>
          </div>
          <label className="switch">
            <input
              type="checkbox"
              checked={settings.allowWeekend}
              aria-label={t('settings.schedule.allowWeekendTitle')}
              onChange={(e) => handleChange('allowWeekend', e.target.checked)}
            />
            <span className="slider round"></span>
          </label>
        </div>

        <div className="toggle-row" style={{ padding: '8px 0 2px 0', borderTop: '1px solid var(--border-light)' }}>
          <div className="toggle-text">
            <div className="toggle-title" style={{ fontSize: '0.86rem' }}>{t('settings.schedule.autoRescheduleTitle')}</div>
            <div className="toggle-subtitle" style={{ fontSize: '0.74rem' }}>{t('settings.schedule.autoRescheduleSub')}</div>
          </div>
          <label className="switch">
            <input
              type="checkbox"
              checked={settings.autoRescheduleOverdue}
              aria-label={t('settings.schedule.autoRescheduleTitle')}
              onChange={(e) => handleChange('autoRescheduleOverdue', e.target.checked)}
            />
            <span className="slider round"></span>
          </label>
        </div>
      </div>
    </div>
  );

  // Card 2b: Quản lý khung giờ cố định (Right Panel)
  const filteredSlots = slots
    .map((slot, origIdx) => ({ slot, origIdx }))
    .filter(({ slot }) => {
      const matchCat =
        slotCategoryFilter === 'ALL' ||
        (slot.slotType || 'Học tập') === slotCategoryFilter;
      const q = slotSearch.trim().toLowerCase();
      const matchSearch =
        !q ||
        slot.slotName?.toLowerCase().includes(q) ||
        slot.note?.toLowerCase().includes(q);
      return matchCat && matchSearch;
    });

  const khungGioCard = (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      {/* Header */}
      <div className="settings-card-header" style={{ marginBottom: 12, flexShrink: 0 }}>
        <div className="card-icon-badge clock-badge">
          <Sparkles size={18} />
        </div>
        <div>
          <h2 className="card-title">{t('settings.slots.title')}</h2>
          <p className="card-subtitle">
            {t('settings.slots.subtitle')}
          </p>
        </div>
      </div>

      {/* Toolbar: Tìm kiếm khung giờ, Tất cả phân loại, button thêm khung giờ mới */}
      <div className="slot-toolbar-row" style={{ flexShrink: 0 }}>
        <div className="slot-search-box">
          <Search size={15} className="slot-search-icon" />
          <input
            type="text"
            className="form-input slot-search-input"
            value={slotSearch}
            onChange={(e) => setSlotSearch(e.target.value)}
            placeholder={t('settings.slots.searchPlaceholder')}
            aria-label={t('settings.slots.searchPlaceholder')}
          />
          {slotSearch && (
            <button
              type="button"
              className="slot-search-clear-btn"
              onClick={() => setSlotSearch('')}
              title={t('topbar.clearSearch')}
              aria-label={t('topbar.clearSearch')}
            >
              <X size={13} />
            </button>
          )}
        </div>

        <div className="slot-filter-box">
          <HoverSelect
            className="form-select slot-filter-select"
            value={slotCategoryFilter}
            onChange={(e) => setSlotCategoryFilter(e.target.value)}
            aria-label={t('settings.slots.allCategories')}
          >
            <option value="ALL">{t('settings.slots.allCategories')}</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.name}>
                {localizeBuiltInCategory(cat.name, isEnglish)}
              </option>
            ))}
          </HoverSelect>
        </div>

        <button
          type="button"
          className="btn-add-slot"
          onClick={openAddSlotModal}
          title={t('settings.slots.addSlot')}
        >
          <Plus size={15} />
          <span>{t('settings.slots.addSlot')}</span>
        </button>
      </div>

      {/* List of Time Slots */}
      {isSlotsLoading ? (
        <div className="slot-loading-state" style={{ flex: 1 }}>
          <Loader2 size={24} className="animate-spin" />
          <span>{t('settings.slots.loading')}</span>
        </div>
      ) : filteredSlots.length === 0 ? (
        <div className="slot-empty-state" style={{ flex: 1 }}>
          <Clock size={28} className="slot-empty-icon" />
          <div className="slot-empty-title">
            {slotSearch || slotCategoryFilter !== 'ALL'
              ? t('settings.slots.emptyFiltered')
              : t('settings.slots.empty')}
          </div>
          <div className="slot-empty-sub">
            {slotSearch || slotCategoryFilter !== 'ALL' ? (
              <button
                type="button"
                className="slot-btn-clear-filter"
                onClick={() => {
                  setSlotSearch('');
                  setSlotCategoryFilter('ALL');
                }}
              >
                {t('settings.slots.clearFilter')}
              </button>
            ) : (
              <button
                type="button"
                className="slot-btn-clear-filter"
                onClick={openAddSlotModal}
              >
                {t('settings.slots.addFirst')}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="slot-list-container">
          {filteredSlots.map(({ slot, origIdx }) => {
            const currentCat = categories.find((c) => c.name === slot.slotType);
            const catColor = currentCat?.colorCode || '#6C5CE7';
            return (
              <div className="slot-item-card" key={origIdx}>
                {/* Main Row: Tên khung giờ, Thời gian (HoverSelect), Nhóm của tôi, Xóa */}
                <div className="slot-item-main-row">
                  <div className="slot-field-name">
                    <label className="slot-field-mini-label">{t('settings.slots.slotName')}</label>
                    <input
                      type="text"
                      className="form-input slot-input-name"
                      value={slot.slotName}
                      aria-label={t('settings.slots.slotName')}
                      onChange={(e) => updateSlot(origIdx, 'slotName', e.target.value)}
                      placeholder={tr("VD: Tiết 1, Ca sáng...", "e.g., Period 1, Morning shift...")}
                    />
                  </div>

                  <div className="slot-field-time">
                    <label className="slot-field-mini-label">{t('settings.slots.startEnd')}</label>
                    <div className="slot-time-range-row">
                      <div className="slot-time-pill">
                        <HoverSelect
                          className="time-select slot-time-hover-select"
                          value={slot.startTime}
                          onChange={(e) => updateSlot(origIdx, 'startTime', e.target.value)}
                          aria-label={tr("Giờ bắt đầu", "Start time")}
                        >
                          {filterStartTimeOptions(getTimeOptions(slot.startTime)).map((t) => (
                            <option key={t} value={t}>{t}</option>
                          ))}
                        </HoverSelect>
                      </div>
                      <span className="slot-time-sep">–</span>
                      <div className="slot-time-pill">
                        <HoverSelect
                          className="time-select slot-time-hover-select"
                          value={slot.endTime}
                          onChange={(e) => updateSlot(origIdx, 'endTime', e.target.value)}
                          aria-label={tr("Giờ kết thúc", "End time")}
                        >
                          {filterEndTimeOptions(getTimeOptions(slot.endTime), slot.startTime, slot.endTime).map((t) => (
                            <option key={t} value={t}>{t}</option>
                          ))}
                        </HoverSelect>
                      </div>
                    </div>
                  </div>

                  <div className="slot-field-category">
                    <label className="slot-field-mini-label">
                      <span
                        className="slot-cat-dot-indicator"
                        style={{ backgroundColor: catColor }}
                      />
                      {t('settings.slots.myGroup')}
                    </label>
                    <HoverSelect
                      className="form-select slot-select-category"
                      value={slot.slotType || (categories[0]?.name || 'Học tập')}
                      onChange={(e) => updateSlot(origIdx, 'slotType', e.target.value)}
                      aria-label={tr("Loại khung giờ theo Nhóm của tôi", "Time slot category")}
                    >
                      {categories.map((cat) => (
                        <option key={cat.id} value={cat.name}>
                          {localizeBuiltInCategory(cat.name, isEnglish)}
                        </option>
                      ))}
                    </HoverSelect>
                  </div>

                  <button
                    type="button"
                    className="slot-btn-delete"
                    onClick={() => handleRemoveSlot(origIdx)}
                    title={tr("Xóa khung giờ này", "Delete this time slot")}
                    aria-label={tr("Xóa khung giờ", "Delete time slot")}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>

                {/* Note Row: Ghi chú */}
                <div className="slot-item-note-row">
                  <div className="slot-note-icon-tag" title={tr("Ghi chú", "Note")}>
                    <span>{t('settings.slots.noteLabel')}</span>
                  </div>
                  <input
                    type="text"
                    className="form-input slot-input-note"
                    value={slot.note || ''}
                    onChange={(e) => updateSlot(origIdx, 'note', e.target.value)}
                    placeholder={t('settings.slots.notePlaceholder')}
                    aria-label={tr("Ghi chú", "Note")}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  // Card 3: Quyền kiểm soát trợ lý AI
  const aiControlCard = (
    <div className="settings-card">
      <div className="settings-card-header">
        <div className="card-icon-badge ai-badge">
          <Sparkles size={18} />
        </div>
        <div>
          <h2 className="card-title">{t('settings.ai.title')}</h2>
          <p className="card-subtitle">{t('settings.ai.subtitle')}</p>
        </div>
      </div>

      <div className="toggle-list">
        <div className="toggle-row">
          <div className="toggle-text">
            <div className="toggle-title">{t('settings.ai.autoFindTitle')}</div>
            <div className="toggle-subtitle">{t('settings.ai.autoFindSub')}</div>
          </div>
          <label className="switch">
            <input
              type="checkbox"
              checked={settings.autoScheduleUnscheduled}
              aria-label={t('settings.ai.autoFindTitle')}
              onChange={(e) => handleChange('autoScheduleUnscheduled', e.target.checked)}
            />
            <span className="slider round"></span>
          </label>
        </div>

        <div className="toggle-row">
          <div className="toggle-text">
            <div className="toggle-title">{t('settings.ai.alwaysAskTitle')}</div>
            <div className="toggle-subtitle">{t('settings.ai.alwaysAskSub')}</div>
          </div>
          <label className="switch">
            <input
              type="checkbox"
              checked={settings.alwaysAskBeforeChange}
              aria-label={t('settings.ai.alwaysAskTitle')}
              onChange={(e) => handleChange('alwaysAskBeforeChange', e.target.checked)}
            />
            <span className="slider round"></span>
          </label>
        </div>

        <div className="toggle-row">
          <div className="toggle-text">
            <div className="toggle-title">{t('settings.ai.splitLongTitle')}</div>
            <div className="toggle-subtitle">{t('settings.ai.splitLongSub')}</div>
          </div>
          <label className="switch">
            <input
              type="checkbox"
              checked={settings.allowSplitLongTasks}
              aria-label={t('settings.ai.splitLongTitle')}
              onChange={(e) => handleChange('allowSplitLongTasks', e.target.checked)}
            />
            <span className="slider round"></span>
          </label>
        </div>

        <div className="toggle-row">
          <div className="toggle-text">
            <div className="toggle-title">{t('settings.ai.moveFixedTitle')}</div>
            <div className="toggle-subtitle">
              {settings.autoMoveFixedTasks
                ? t('settings.ai.moveFixedOn')
                : t('settings.ai.moveFixedOff')}
            </div>
          </div>
          <label className="switch">
            <input
              type="checkbox"
              checked={settings.autoMoveFixedTasks}
              aria-label={t('settings.ai.moveFixedTitle')}
              onChange={(e) => handleChange('autoMoveFixedTasks', e.target.checked)}
            />
            <span className="slider round"></span>
          </label>
        </div>

        {/* Row: Quản lý quyền AI truy cập Không gian làm việc */}
        <div
          style={{
            marginTop: 14,
            paddingTop: 14,
            borderTop: '1px solid var(--border-light)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div>
            <div style={{ fontWeight: 600, fontSize: '0.86rem', color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <ShieldCheck size={16} style={{ color: 'var(--primary)' }} />
              <span>{t('settings.ai.workspaceAccessTitle')}</span>
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 2 }}>
              {t('settings.ai.workspaceAccessSub')}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowPrivacyModal(true)}
            style={{
              padding: '6px 14px',
              fontSize: '0.78rem',
              fontWeight: 600,
              borderRadius: 8,
              border: '1px solid var(--primary)',
              background: 'var(--primary-bg)',
              color: 'var(--primary)',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              transition: 'all 0.15s ease',
            }}
          >
            {t('settings.ai.workspaceAccessBtn')}
          </button>
        </div>
      </div>
    </div>
  );

  // Card 4: Hình nền cá nhân hóa & Video
  const appearanceCard = (
    <div className="settings-card bg-customizer-card">
      <div className="settings-card-header bg-customizer-header">
        <div className="card-icon-badge" style={{ background: 'var(--primary-bg)', color: 'var(--primary)' }}>
          <Palette size={18} />
        </div>
        <div className="bg-customizer-title">
          <h2 className="card-title">{t('settings.appearance.title')}</h2>
          <p className="card-subtitle">
            {t('settings.appearance.subtitle')}
          </p>
        </div>
        <div className="theme-preference-controls">
          <div className="theme-preference-label">
            <Palette size={16} />
            <span>{t('settings.appearance.themeLabel')}</span>
          </div>
          <div className="theme-preference-options" role="group" aria-label={t('settings.appearance.themeLabel')}>
            <button
              type="button"
              className={theme === 'light' ? 'active' : ''}
              aria-pressed={theme === 'light'}
              onClick={() => runViewTransition(() => onThemeChange('light'), 'theme')}
            >
              <Sun size={15} />
              <span>{t('settings.appearance.light')}</span>
            </button>
            <button
              type="button"
              className={theme === 'dark' ? 'active' : ''}
              aria-pressed={theme === 'dark'}
              onClick={() => runViewTransition(() => onThemeChange('dark'), 'theme')}
            >
              <Moon size={15} />
              <span>{t('settings.appearance.dark')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Hidden file input for Image / Video */}
      <input
        type="file"
        ref={bgFileInputRef}
        style={{ display: 'none' }}
        accept="image/jpeg,image/png,image/gif,image/webp,video/mp4,video/webm"
        onChange={handleBackgroundFile}
      />

      <div className="bg-customizer-layout">
        <div className="bg-customizer-controls">
          {/* Current Background Preview & Controls */}
          {settings.backgroundUrl && settings.backgroundType !== 'NONE' ? (
            <div className="bg-preview-box">
              {settings.backgroundType === 'VIDEO' ? (
                <video
                  src={safeSettingsVideoUrl || undefined}
                  autoPlay
                  loop
                  muted
                  playsInline
                  className="bg-preview-media"
                />
              ) : (
                <img
                  src={settings.backgroundUrl}
                  alt={tr("Xem trước hình nền", "Wallpaper preview")}
                  className="bg-preview-media"
                />
              )}
              {/* Live overlay on preview (Phủ sáng ở light mode, Phủ tối ở dark mode) */}
              <div
                className="bg-preview-overlay"
                style={{
                  backgroundColor: theme === 'dark'
                    ? `rgba(10, 15, 30, ${(settings.overlayDarkness ?? 50) / 100})`
                    : `rgba(248, 250, 252, ${(settings.overlayDarkness ?? 50) / 100})`,
                }}
              >
                <span className="bg-preview-badge">
                  {settings.backgroundType === 'VIDEO' ? tr("▶ Video nền động", "▶ Animated wallpaper") : tr(" Ảnh nền đang áp dụng", " Current wallpaper image")}
                </span>
                <span
                  className="bg-preview-overlay-info"
                  style={{
                    color: theme === 'dark' ? '#FFFFFF' : '#17252A',
                    backgroundColor: theme === 'dark'
                      ? 'rgba(15, 23, 42, .9)'
                      : 'rgba(255, 255, 255, .96)',
                    fontWeight: 700,
                  }}
                >
                  {tr(`Độ phủ ${theme === 'dark' ? 'tối' : 'sáng'}`, theme === 'dark' ? 'Dark overlay' : 'Light overlay')}: {settings.overlayDarkness ?? 50}%
                </span>
              </div>
            </div>
          ) : (
            <div className="bg-empty-box">
              <Palette size={26} style={{ opacity: 0.5, marginBottom: 4 }} />
              <div style={{ fontWeight: 600, fontSize: '0.86rem' }}>{tr("Chưa có hình nền cá nhân hóa", "No custom wallpaper set")}</div>
              <div style={{ fontSize: '0.76rem', opacity: 0.8 }}>{tr("Ứng dụng đang dùng giao diện màu nền mặc định.", "SmartTask is using the default background.")}</div>
            </div>
          )}

          {/* Actions: Upload or Remove */}
          <div className="bg-actions-row">
            <button
              type="button"
              className="btn-upload-bg"
              onClick={() => bgFileInputRef.current?.click()}
              title={tr("Tải tệp ảnh hoặc video từ máy tính", "Upload an image or video from your device")}
            >
              <Upload size={14} />
              <span>{tr("Tải ảnh / Video từ máy", "Upload Image / Video")}</span>
            </button>
            {settings.backgroundUrl && settings.backgroundType !== 'NONE' && (
              <button
                type="button"
                className="btn-remove-bg"
                onClick={handleRemoveBackground}
                title={tr("Xóa hình nền quay về mặc định", "Remove the custom wallpaper and reset to the default")}
              >
                <Trash2 size={14} />
                <span>{tr("Xóa hình nền", "Remove wallpaper")}</span>
              </button>
            )}
          </div>

          {/* Overlay Slider (Độ phủ: Phủ sáng ở giao diện sáng, Phủ tối ở giao diện tối) */}
          <div className="darkness-slider-section">
            <div className="darkness-header">
              <div className="darkness-title-group">
                <span className="darkness-label">
                  {t('settings.appearance.overlayLabel')} ({t(typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'dark' ? 'settings.appearance.overlayDark' : 'settings.appearance.overlayLight')})
                </span>
                <span className="darkness-value-badge">{settings.overlayDarkness ?? 50}%</span>
              </div>
              <div className="darkness-hint">
                {(typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'dark') ? (
                  (settings.overlayDarkness ?? 50) === 45
                    ? tr("45% (Cân bằng lý tưởng cho giao diện tối: ảnh nền nổi bật, chữ rõ nét)", "45% (Keeps the wallpaper visible and text readable in dark mode)")
                    : (settings.overlayDarkness ?? 50) === 50
                      ? tr("50% (Đề xuất chuẩn cho giao diện tối)", "50% (Recommended for dark mode)")
                      : tr("Tùy chỉnh linh hoạt độ phủ từ 0% đến 100%", "Adjust the overlay from 0% to 100%")
                ) : (
                  (settings.overlayDarkness ?? 50) === 45
                    ? tr("45% (Cân bằng lý tưởng cho giao diện sáng: ảnh nền dịu mắt)", "45% (Softens the wallpaper in light mode)")
                    : (settings.overlayDarkness ?? 50) === 50
                      ? tr("50% (Đề xuất chuẩn cho giao diện sáng)", "50% (Recommended for light mode)")
                      : tr("Tùy chỉnh linh hoạt độ phủ từ 0% đến 100%", "Adjust the overlay from 0% to 100%")
                )}
              </div>
            </div>

            <div className="slider-container">
              <span className="slider-limit">0%</span>
              <input
                type="range"
                aria-label={t('settings.appearance.overlayLabel')}
                min="0"
                max="100"
                step="1"
                value={settings.overlayDarkness ?? 50}
                onChange={(e) => handleDarknessChange(parseInt(e.target.value, 10))}
                className="darkness-range-slider"
              />
              <span className="slider-limit">100%</span>
            </div>

            {/* Nút bấm thiết lập nhanh các mốc phổ biến */}
            <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              {[
                { val: 30, label: tr("30% (Nhẹ)", "30% (Subtle)") },
                { val: 45, label: tr("45% (Cân bằng)", "45% (Balanced)") },
                { val: 50, label: tr("50% (Đề xuất)", "50% (Recommended)") },
                { val: 65, label: tr("65% (Đậm)", "65% (Strong)") },
                { val: 80, label: tr("80% (Tối sâu)", "80% (Deep)") },
              ].map((preset) => (
                <button
                  key={preset.val}
                  type="button"
                  onClick={() => handleDarknessChange(preset.val)}
                  style={{
                    padding: '4px 10px',
                    borderRadius: 8,
                    fontSize: '0.78rem',
                    fontWeight: (settings.overlayDarkness ?? 50) === preset.val ? 700 : 500,
                    background: (settings.overlayDarkness ?? 50) === preset.val ? 'var(--primary)' : 'var(--surface-hover)',
                    color: (settings.overlayDarkness ?? 50) === preset.val ? '#fff' : 'var(--text)',
                    border: (settings.overlayDarkness ?? 50) === preset.val ? '1px solid var(--primary)' : '1px solid var(--border)',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Lịch sử hình nền & video cá nhân đã tải lên */}
        <div className="preset-bg-section">
          <div className="preset-bg-title">
            <Clock size={14} style={{ color: 'var(--primary)' }} />
            <span>{tr(`Lịch sử hình nền & video đã tải lên (${bgHistory.length}):`, `Uploaded wallpapers and videos (${bgHistory.length}):`)}</span>
          </div>
          {bgHistory.length === 0 ? (
            <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', padding: '16px 8px', textAlign: 'center', background: 'var(--border-light)', borderRadius: 10 }}>
              {tr("Chưa có hình nền nào trong lịch sử. Hãy bấm ", "No uploaded wallpapers yet. Select ")}<strong>{tr("\"Tải ảnh / Video từ máy\"", "\"Upload Image / Video\"")}</strong>{tr(" để lưu trữ và đồng bộ qua mọi thiết bị!", " to save and sync one across devices.")}
            </div>
          ) : (
            <div className="preset-bg-grid">
              {bgHistory.map((bg) => {
                const isSelected = settings.backgroundUrl === bg.url;
                const isVideo = bg.mediaType === 'BACKGROUND_VIDEO';
                return (
                  <div
                    key={bg.id}
                    className={`preset-bg-card ${isSelected ? 'selected' : ''}`}
                    onClick={() => handleSelectHistoryBg(bg)}
                    title={tr(`Bấm để áp dụng (Tải lên ngày: ${formatSettingsDate(bg.createdAt)})`, `Apply this wallpaper (uploaded ${formatSettingsDate(bg.createdAt)})`)}
                    style={{ position: 'relative' }}
                  >
                    {isVideo ? (
                      <div className="preset-bg-thumb preset-bg-video-thumb">
                        <Film size={26} className="preset-bg-video-icon" />
                        <span className="preset-bg-video-text">{tr("Video nền", "Wallpaper video")}</span>
                      </div>
                    ) : (
                      <img src={bg.url} alt={tr("Hình nền lịch sử", "Uploaded wallpaper")} className="preset-bg-thumb" loading="lazy" />
                    )}
                    <div className="preset-bg-badge">
                      {isVideo ? '▶ Video' : tr("Ảnh", "Image")}
                    </div>
                    <div className="preset-bg-name">{bg.fileName || (isVideo ? tr("Video nền", "Wallpaper video") : tr("Ảnh nền", "Wallpaper image"))}</div>
                    {isSelected && (
                      <div className="preset-bg-check">
                        <Check size={12} />
                      </div>
                    )}
                    <button
                      type="button"
                      className="preset-bg-delete-btn"
                      onClick={(e) => handleDeleteMediaHistory(e, bg.id, 'BACKGROUND')}
                      title={tr("Xóa hình nền này khỏi lịch sử", "Remove this wallpaper from history")}
                      aria-label={tr("Xóa hình nền này khỏi lịch sử", "Remove this wallpaper from history")}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  // Card 5: Thông báo
  const notificationsCard = (
    <div className="settings-card notifications-card">
      <div className="settings-card-header">
        <div className="card-icon-badge bell-badge">
          <Bell size={18} />
        </div>
        <div>
          <h2 className="card-title">{t('settings.notif.title')}</h2>
          <p className="card-subtitle">{t('settings.notif.subtitle')}</p>
        </div>
      </div>

      <div className="notification-settings-columns">
        <div className="notification-reminder-column">
          <div className="form-group">
            <label className="form-label">{t('settings.notif.remindBefore')}</label>
            <HoverSelect
              className="form-select"
              value={settings.reminderBefore}
              aria-label={t('settings.notif.remindBefore')}
              onChange={(e) => handleChange('reminderBefore', e.target.value)}
            >
              <option value="5 phút">5 {t('settings.schedule.minutes')}</option>
              <option value="10 phút">10 {t('settings.schedule.minutes')}</option>
              <option value="15 phút">15 {t('settings.schedule.minutes')}</option>
              <option value="30 phút">30 {t('settings.schedule.minutes')}</option>
              <option value="60 phút">60 {t('settings.schedule.minutes')}</option>
            </HoverSelect>
          </div>

          <div className="dnd-section">
            <div className="dnd-header">
              <span className="dnd-label">{t('settings.notif.dnd')}</span>
            </div>
            <div className="time-range-picker dnd-picker">
              <HoverSelect
                className="time-select"
                value={dndStart}
                onChange={(e) => updateDndHours(e.target.value, dndEnd)}
                aria-label={tr("Giờ bắt đầu Không làm phiền", "Do Not Disturb start time")}
              >
                {getTimeOptions(dndStart).map((tOpt) => <option key={tOpt} value={tOpt}>{tOpt}</option>)}
              </HoverSelect>
              <span className="time-range-separator">–</span>
              <HoverSelect
                className="time-select"
                value={dndEnd}
                onChange={(e) => updateDndHours(dndStart, e.target.value)}
                aria-label={tr("Giờ kết thúc Không làm phiền", "Do Not Disturb end time")}
              >
                {getTimeOptions(dndEnd).map((tOpt) => <option key={tOpt} value={tOpt}>{tOpt}</option>)}
              </HoverSelect>
              <Moon size={16} className="time-range-icon" />
            </div>
            <p className="dnd-note">{t('settings.notif.dndNote')}</p>
          </div>
        </div>

        <div className="notification-options-column">
          {/* 1. Thông báo trên trình duyệt -> OS Notification Center */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingBottom: 14, borderBottom: '1px solid var(--border-light)' }}>
            <div className="toggle-row" style={{ padding: 0, border: 'none' }}>
              <div className="toggle-text">
                <div className="toggle-title">{t('settings.notif.browserTitle')}</div>
                <div className="toggle-subtitle">{t('settings.notif.browserSub')}</div>
              </div>
              <label className="switch">
                <input
                  type="checkbox"
                  checked={settings.browserNotifications}
                  aria-label={t('settings.notif.browserTitle')}
                  onChange={(e) => void handleToggleBrowserNotifications(e.target.checked)}
                />
                <span className="slider round"></span>
              </label>
            </div>

            <div className="notif-subpanel">
              <div className="notif-status-row">
                <span
                  className={`notif-perm-pill ${
                    browserNotifPerm === 'granted'
                      ? 'is-granted'
                      : browserNotifPerm === 'denied'
                      ? 'is-denied'
                      : 'is-default'
                  }`}
                >
                  {browserNotifPerm === 'granted' && <Check size={12} />}
                  {browserNotifPerm === 'denied' && <AlertTriangle size={12} />}
                  {browserNotifPerm === 'granted'
                    ? t('settings.notif.permGranted')
                    : browserNotifPerm === 'denied'
                    ? t('settings.notif.permDenied')
                    : browserNotifPerm === 'unsupported'
                    ? t('settings.notif.permUnsupported')
                    : t('settings.notif.permDefault')}
                </span>

                {browserNotifPerm !== 'unsupported' && (
                  <button
                    type="button"
                    className="notif-action-mini-btn"
                    onClick={() => void handleSendTestOsNotification()}
                  >
                    <BellRing size={13} />
                    <span>{t('settings.notif.testPushBtn')}</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* 2. Tổng hợp gửi mail mỗi ngày + Chọn giờ trong ngày + Gửi thử */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 14 }}>
            <div className="toggle-row" style={{ padding: 0, border: 'none' }}>
              <div className="toggle-text">
                <div className="toggle-title">{t('settings.notif.digestTitle')}</div>
                <div className="toggle-subtitle">
                  {t('settings.notif.digestSubPrefix')} <strong>{settings.morningSummaryTime || '07:30'}</strong> {t('settings.notif.digestSubSuffix')}
                </div>
              </div>
              <label className="switch">
                <input
                  type="checkbox"
                  checked={settings.morningSummaryEmail}
                  aria-label={t('settings.notif.digestTitle')}
                  onChange={(e) => handleToggleMorningSummaryEmail(e.target.checked)}
                />
                <span className="slider round"></span>
              </label>
            </div>

            <div className="notif-subpanel">
              {!emailVerified && (
                <div className="digest-verify-warning">
                  <span>{t('settings.notif.digestNeedVerify')}</span>
                  <button
                    type="button"
                    className="btn-verify-email-inline"
                    onClick={handleOpenVerifyEmailModal}
                    disabled={isSendingVerifyOtp}
                  >
                    <Mail size={12} />
                    <span>{t('settings.account.verifyEmailBtn')}</span>
                  </button>
                </div>
              )}

              <div className="digest-time-controls">
                <span className="digest-time-label">
                  <Clock size={14} style={{ color: 'var(--primary)' }} />
                  <span>{t('settings.notif.digestTimeLabel')}</span>
                </span>
                <div className="digest-time-actions">
                  <HoverSelect
                    className="time-select"
                    value={settings.morningSummaryTime || '07:30'}
                    onChange={(e) => handleChange('morningSummaryTime', e.target.value)}
                    aria-label={t('settings.notif.digestTimeLabel')}
                    style={{ minWidth: 96 }}
                  >
                    {getTimeOptions(settings.morningSummaryTime).map((tOpt) => (
                      <option key={tOpt} value={tOpt}>{tOpt}</option>
                    ))}
                  </HoverSelect>

                  <button
                    type="button"
                    className="notif-action-mini-btn"
                    onClick={() => void handleSendDailyDigestNow()}
                    disabled={isSendingDigestNow || !emailVerified}
                    title={emailVerified ? t('settings.notif.digestSendNow') : t('settings.notif.digestNeedVerify')}
                  >
                    {isSendingDigestNow ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                    <span>{isSendingDigestNow ? t('settings.notif.digestSending') : t('settings.notif.digestSendNow')}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  // Card 6: Đổi mật khẩu
  const securityCard = (
    <div className="settings-card security-card">
      <div className="settings-card-header">
        <div className="card-icon-badge" style={{ background: 'var(--primary-bg)', color: 'var(--primary)' }}>
          <KeyRound size={18} />
        </div>
        <div>
          <h2 className="card-title">{t('settings.security.title')}</h2>
          <p className="card-subtitle">{t('settings.security.subtitle')}</p>
        </div>
      </div>

      <div className="security-row">
        <div className="security-info">
          <span className="security-label">{t('settings.security.password')}</span>
          <span className="security-mask">
            {currentUser?.authProvider === 'GOOGLE' && !currentUser?.hasPassword
              ? t('settings.security.noPasswordGoogle')
              : '••••••••'}
          </span>
        </div>
        <button
          type="button"
          className="btn-change-password"
          onClick={handleOpenPasswordAction}
        >
          {currentUser?.authProvider === 'GOOGLE' && !currentUser?.hasPassword
            ? t('settings.security.createCreds')
            : t('settings.security.changePassword')}
        </button>
      </div>

      <div className="sessions-panel">
        <div className="sessions-panel-header">
          <div className="sessions-panel-title-wrap">
            <span className="sessions-panel-title">{t('settings.sessions.title')}</span>
            <span className="sessions-count-pill">
              {sessions.length || 1} {t('settings.sessions.activeCount')}
            </span>
          </div>
          <div className="sessions-panel-actions">
            <button
              type="button"
              className="sessions-refresh-btn"
              onClick={() => void loadActiveSessions()}
              disabled={isSessionsLoading}
              title={t('settings.sessions.refresh')}
              aria-label={t('settings.sessions.refresh')}
            >
              <RefreshCw size={13} className={isSessionsLoading ? 'status-spin-icon' : ''} />
            </button>
          </div>
        </div>

        <div className="sessions-list">
          {isSessionsLoading && sessions.length === 0 ? (
            <div className="sessions-loading-row">
              <Loader2 size={14} className="animate-spin" />
              <span>{t('settings.sessions.loading')}</span>
            </div>
          ) : (
            (sessions.length > 0
              ? sessions
              : [
                  {
                    id: 0,
                    deviceName: `${clientEnv.browser} · ${clientEnv.os}`,
                    deviceType: 'DESKTOP',
                    browser: clientEnv.browser,
                    operatingSystem: clientEnv.os,
                    ipAddress: '127.0.0.1',
                    location: `${activeTimezoneOpt.iana} (${activeTimezoneOpt.offset})`,
                    current: true,
                  } as UserSessionItem,
                ]
            ).map((session) => {
              const DeviceIcon =
                session.deviceType === 'MOBILE'
                  ? Smartphone
                  : session.deviceType === 'TABLET'
                  ? Tablet
                  : Monitor;
              const isRevokingThis = revokingSessionId === session.id;
              const signedInTitle = session.createdAt
                ? `${t('settings.sessions.signedInAt')}: ${new Date(session.createdAt).toLocaleString(isEnglish ? 'en-GB' : 'vi-VN')}`
                : undefined;

              return (
                <div
                  key={session.id || 'current-fallback'}
                  className={`session-device-card${session.current ? ' is-current' : ''}`}
                  title={signedInTitle}
                >
                  <div className={`session-device-icon${session.current ? ' is-current' : ''}`}>
                    <DeviceIcon size={17} />
                  </div>

                  <div className="session-device-body">
                    <div className="session-device-top">
                      <span className="session-device-name">{session.deviceName}</span>
                      {session.current && (
                        <span className="session-current-badge">
                          <span className="session-live-dot" />
                          <span>{t('settings.sessions.thisDevice')}</span>
                        </span>
                      )}
                    </div>

                    <div className="session-device-meta">
                      <span className="session-meta-item">
                        <MapPin size={11} />
                        <span>{session.location || `${activeTimezoneOpt.iana} (${activeTimezoneOpt.offset})`}</span>
                      </span>
                      <span className="session-meta-sep">·</span>
                      <span className="session-meta-item">
                        <Globe size={11} />
                        <span>{session.ipAddress || '127.0.0.1'}</span>
                      </span>
                      <span className="session-meta-sep">·</span>
                      <span className={`session-meta-item${session.current ? ' is-live-text' : ''}`}>
                        <Clock size={11} />
                        <span>{formatSessionRelativeTime(session.lastActiveAt, session.current)}</span>
                      </span>
                    </div>
                  </div>

                  {!session.current && session.id > 0 && (
                    <button
                      type="button"
                      className="session-revoke-btn"
                      onClick={() => void handleRevokeSession(session)}
                      disabled={isRevokingThis || isRevokingOthers}
                    >
                      {isRevokingThis ? (
                        <>
                          <Loader2 size={12} className="animate-spin" />
                          <span>{t('settings.sessions.revoking')}</span>
                        </>
                      ) : (
                        <span>{t('settings.sessions.revoke')}</span>
                      )}
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      <div className="logout-row">
        <button type="button" className="btn-logout" onClick={onLogout}>
          <LogOut size={16} />
          <span>{t('settings.security.logout')}</span>
        </button>

        <button
          type="button"
          className="btn-logout-others"
          onClick={() => void handleRevokeOtherSessions()}
          disabled={isRevokingOthers || sessions.filter((s) => !s.current).length === 0}
          title={
            sessions.filter((s) => !s.current).length > 0
              ? (isEnglish
                  ? 'Sign out all other devices while keeping this device signed in'
                  : 'Đăng xuất khỏi tất cả các thiết bị khác, giữ lại thiết bị hiện tại')
              : (isEnglish
                  ? 'No other devices are currently signed in'
                  : 'Hiện không có thiết bị nào khác đang đăng nhập')
          }
        >
          {isRevokingOthers ? <Loader2 size={15} className="animate-spin" /> : <ShieldAlert size={15} />}
          <span>
            {isEnglish ? 'Sign out other devices' : 'Đăng xuất tất cả thiết bị khác'}
            {sessions.filter((s) => !s.current).length > 0
              ? ` (${sessions.filter((s) => !s.current).length})`
              : ''}
          </span>
        </button>
      </div>
    </div>
  );

  const tabLabelMap: Record<SettingsTabId, string> = {
    account: t('settings.tab.account'),
    schedule: t('settings.tab.schedule'),
    ai: t('settings.tab.ai'),
    appearance: t('settings.tab.appearance'),
    notifications: t('settings.tab.notifications'),
  };

  return (
    <div className={`settings-page-wrapper${isTabExiting ? ' settings-tab-stage-exiting' : ''}`}>
      {/* ── Page Header ── */}
      <div className="settings-page-header">
        <div className="settings-page-title-group">
          <h1 className="settings-page-title">{t('settings.pageTitle')}</h1>
          <p className="settings-page-subtitle">
            {t('settings.pageSubtitle')}
          </p>
        </div>

        <div className="settings-status-badge">
          {isSaving ? (
            <span className="status-text syncing">
              <RefreshCw size={13} className="status-spin-icon" />
              <span>{t('settings.syncing')}</span>
            </span>
          ) : isDirty ? (
            <span className="status-text dirty">{t('settings.unsaved')}</span>
          ) : (
            <span className="status-text clean">
              <Check size={13} strokeWidth={2.6} />
              <span>{t('settings.synced')}</span>
            </span>
          )}
        </div>
      </div>

      {/* ── Browser-style Horizontal Tabs Bar ── */}
      <div className="settings-browser-tabs-container">
        <div className="settings-browser-tabs-bar" role="tablist">
          {SETTINGS_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`settings-tab-${tab.id}`}
                aria-selected={isActive}
                className={`browser-tab ${isActive ? 'active' : ''}`}
                onClick={() => handleTabSelect(tab.id)}
              >
                <span className="browser-tab-icon">
                  <Icon size={16} />
                </span>
                <span className="browser-tab-label">{tabLabelMap[tab.id]}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ── Tab Content Views ── */}
      {activeTab === 'account' && (
        <div className="settings-grid settings-grid-account" key="tab-account">
          <div className="settings-col-left">
            {accountInfoCard}
          </div>
          <div className="settings-col-right">
            {securityCard}
          </div>
        </div>
      )}

      {activeTab === 'schedule' && (
        <div className="settings-schedule-container" key="tab-schedule">
          <div className="settings-panel-card settings-panel-left">
            {workHoursCard}
          </div>
          <div className="settings-panel-card settings-panel-right">
            {khungGioCard}
          </div>
        </div>
      )}

      {activeTab === 'ai' && (
        <div className="settings-single-tab-view" key="tab-ai">
          {aiControlCard}
        </div>
      )}

      {activeTab === 'appearance' && (
        <div className="settings-single-tab-view" key="tab-appearance">
          {appearanceCard}
        </div>
      )}

      {activeTab === 'notifications' && (
        <div className="settings-single-tab-view" key="tab-notifications">
          {notificationsCard}
        </div>
      )}

      {/* ── Bottom Sticky Action Bar ── */}
      <div className="settings-bottom-bar">
        <div className="bottom-bar-info">
          {isSaving ? (
            <RefreshCw size={15} className="info-icon status-spin-icon" style={{ color: 'var(--primary)' }} />
          ) : (
            <Info size={16} className="info-icon" />
          )}
          <span>
            {isSaving
              ? t('settings.bottom.syncing')
              : isDirty
                ? t('settings.bottom.dirty')
                : isSavedRecently
                  ? t('settings.bottom.saved')
                  : t('settings.bottom.clean')}
          </span>
        </div>

        <div className="bottom-bar-actions">
          <button
            type="button"
            className="btn-secondary"
            onClick={handleCancel}
            disabled={isSaving}
          >
            {t('settings.bottom.cancel')}
          </button>

          <button
            type="button"
            className="btn-primary-save"
            onClick={handleSave}
            disabled={isSaving}
          >
            {isSaving ? (
              <>
                <RefreshCw size={15} className="status-spin-icon" />
                <span>{t('settings.syncing')}</span>
              </>
            ) : (
              <>
                <Check size={16} />
                <span>{t('settings.bottom.save')}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* ── Password Change Modal ── */}
      {showPasswordModal && typeof document !== 'undefined' && createPortal(
        <div
          className={`password-modal-backdrop${isClosingPasswordModal ? ' is-closing' : ''}`}
          onClick={() => setIsPasswordModalOpen(false)}
        >
          <div
            className={`password-modal${isClosingPasswordModal ? ' is-closing' : ''}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="password-modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                {passwordModalMode === 'otp' ? (
                  <KeyRound size={18} style={{ color: 'var(--primary)' }} />
                ) : (
                  <Lock size={18} style={{ color: 'var(--primary)' }} />
                )}
                <h3 style={{ fontSize: '1.05rem', fontWeight: 600, margin: 0 }}>
                  {passwordModalMode === 'otp' ? tr("Đặt lại mật khẩu bằng OTP", "Reset password with a code") : tr("Đổi mật khẩu tài khoản", "Change account password")}
                </h3>
              </div>
              <button
                type="button"
                className="close-btn"
                onClick={() => setIsPasswordModalOpen(false)}
                aria-label={t('common.close')}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleChangePassword}>
              <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 14 }}>
                {passwordError && (
                  <div className="password-alert error">{passwordError(isEnglish)}</div>
                )}
                {passwordSuccess && (
                  <div className="password-alert success">
                    {passwordModalMode === 'otp' ? tr("Đặt lại mật khẩu thành công!", "Password reset successfully!") : tr("Đổi mật khẩu thành công!", "Password changed successfully!")}
                  </div>
                )}

                {passwordModalMode === 'otp' ? (
                  /* GIAO DIỆN ĐỔI MẬT KHẨU BẰNG MÃ OTP */
                  <>
                    <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
                      <button
                        type="button"
                        onClick={() => {
                          setPasswordModalMode('normal');
                          setPasswordError(null);
                          setPasswordOtp('');
                        }}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: 'var(--primary)',
                          fontSize: '0.8rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                          padding: 0,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                        }}
                      >
                        <ArrowLeft size={14} />
                        <span>{tr("Quay lại dùng mật khẩu hiện tại", "Use your current password instead")}</span>
                      </button>
                    </div>

                    <div
                      style={{
                        padding: '10px 14px',
                        borderRadius: 8,
                        background: 'rgba(59, 130, 246, 0.08)',
                        border: '1px solid rgba(59, 130, 246, 0.25)',
                        color: 'var(--text-2)',
                        fontSize: '0.82rem',
                        lineHeight: 1.5,
                      }}
                    >
                      {tr("Mã xác nhận 6 số đã được gửi đến email ", "A 6-digit verification code was sent to ")}<strong>{currentUser?.email || settings.email}</strong>{tr(". Vui lòng nhập mã để tạo mật khẩu mới:", ". Enter the code to set a new password:")}
                    </div>

                    <div className="form-group">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                        <label className="form-label" style={{ margin: 0 }}>{tr("Mã OTP (6 chữ số) *", "Verification code (6 digits) *")}</label>
                        {otpResendCountdown > 0 ? (
                          <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                            {tr(`Gửi lại sau (${otpResendCountdown}s)`, `Resend in (${otpResendCountdown}s)`)}
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={handleResendOtpInSettings}
                            disabled={isSendingOtp}
                            style={{
                              background: 'none',
                              border: 'none',
                              color: 'var(--primary)',
                              fontSize: '0.74rem',
                              fontWeight: 600,
                              cursor: isSendingOtp ? 'not-allowed' : 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              padding: 0,
                            }}
                          >
                            <RefreshCw size={11} className={isSendingOtp ? 'spin' : ''} />
                            <span>{isSendingOtp ? tr("Đang gửi...", "Sending...") : tr("Gửi lại mã", "Resend code")}</span>
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={6}
                        className="form-input"
                        value={passwordOtp}
                        aria-label={tr("Mã OTP (6 chữ số)", "Verification code (6 digits)")}
                        onChange={(e) => {
                          const val = e.target.value.replace(/\D/g, '').slice(0, 6);
                          setPasswordOtp(val);
                          if (passwordError) setPasswordError(null);
                        }}
                        placeholder="••••••"
                        style={{
                          letterSpacing: '6px',
                          textAlign: 'center',
                          fontSize: '1.15rem',
                          fontWeight: 700,
                        }}
                        autoFocus
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label">{tr("Mật khẩu mới", "New password")}</label>
                      <input
                        type="password"
                        className="form-input"
                        value={newPassword}
                        aria-label={tr("Mật khẩu mới", "New password")}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder={tr("Nhập mật khẩu mới (tối thiểu 8 ký tự)", "Enter a new password (at least 8 characters)")}
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label">{tr("Xác nhận mật khẩu mới", "Confirm new password")}</label>
                      <input
                        type="password"
                        className="form-input"
                        value={confirmPassword}
                        aria-label={tr("Xác nhận mật khẩu mới", "Confirm new password")}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder={tr("Nhập lại mật khẩu mới", "Re-enter your new password")}
                      />
                    </div>
                  </>
                ) : (
                  /* GIAO DIỆN ĐỔI MẬT KHẨU BẰNG MẬT KHẨU HIỆN TẠI */
                  <>
                    <div className="form-group">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                        <label className="form-label" style={{ margin: 0 }}>{tr("Mật khẩu hiện tại", "Current password")}</label>
                        <button
                          type="button"
                          onClick={handleStartForgotPasswordOtp}
                          disabled={isSendingOtp}
                          style={{
                            background: 'none',
                            border: 'none',
                            color: 'var(--primary)',
                            fontSize: '0.78rem',
                            fontWeight: 600,
                            cursor: isSendingOtp ? 'not-allowed' : 'pointer',
                            padding: 0,
                            textDecoration: 'underline',
                          }}
                        >
                          {isSendingOtp ? tr("Đang gửi mã OTP...", "Sending code...") : tr("Bạn quên mật khẩu?", "Forgot your password?")}
                        </button>
                      </div>
                      <input
                        type="password"
                        className="form-input"
                        value={currentPassword}
                        aria-label={tr("Mật khẩu hiện tại", "Current password")}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        placeholder={tr("Nhập mật khẩu hiện tại", "Enter your current password")}
                        autoFocus
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label">{tr("Mật khẩu mới", "New password")}</label>
                      <input
                        type="password"
                        className="form-input"
                        value={newPassword}
                        aria-label={tr("Mật khẩu mới", "New password")}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder={tr("Nhập mật khẩu mới", "Enter your new password")}
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label">{tr("Xác nhận mật khẩu mới", "Confirm new password")}</label>
                      <input
                        type="password"
                        className="form-input"
                        value={confirmPassword}
                        aria-label={tr("Xác nhận mật khẩu mới", "Confirm new password")}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder={tr("Nhập lại mật khẩu mới", "Re-enter your new password")}
                      />
                    </div>
                  </>
                )}
              </div>

              <div className="password-modal-footer">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setIsPasswordModalOpen(false)}
                >
                  {t('common.close')}
                </button>
                <button
                  type="submit"
                  className="btn-primary-save"
                  disabled={isChangingPassword || isSendingOtp || (passwordModalMode === 'otp' && passwordOtp.length < 6)}
                >
                  {isChangingPassword
                    ? tr("Đang xử lý...", "Processing...")
                    : passwordModalMode === 'otp'
                    ? tr("Xác nhận đặt lại mật khẩu", "Confirm password reset")
                    : tr("Xác nhận đổi mật khẩu", "Confirm password change")}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ── Google Account Credentials Setup Modal ── */}
      {showGoogleSetupModal && typeof document !== 'undefined' && createPortal(
        <div
          className={`password-modal-backdrop${isClosingGoogleSetupModal ? ' is-closing' : ''}`}
          onClick={() => setIsGoogleSetupModalOpen(false)}
        >
          <div
            className={`password-modal${isClosingGoogleSetupModal ? ' is-closing' : ''}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="password-modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <KeyRound size={18} style={{ color: 'var(--primary)' }} />
                <h3 style={{ fontSize: '1.05rem', fontWeight: 600, margin: 0 }}>{tr("Tạo tên người dùng & Mật khẩu tài khoản", "Create a username and password")}</h3>
              </div>
              <button
                type="button"
                className="close-btn"
                onClick={() => setIsGoogleSetupModalOpen(false)}
                aria-label={t('common.close')}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleGoogleSetupSubmit}>
              <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)', lineHeight: 1.5, background: 'var(--primary-bg)', padding: '10px 14px', borderRadius: 8, border: '1px solid color-mix(in srgb, var(--primary) 20%, transparent)' }}>
                  {tr("Tài khoản của bạn hiện đang đăng nhập qua ", "You currently sign in with ")}<strong>Google</strong>{tr(" nên chưa có mật khẩu cá nhân. Vui lòng đặt tên người dùng và mật khẩu để có thể đổi mật khẩu và đăng nhập trực tiếp bất cứ lúc nào!", ". Set a username and password so you can also sign in directly and change your password at any time.")}
                </div>

                {setupError && (
                  <div className="password-alert error">{setupError(isEnglish)}</div>
                )}
                {setupSuccess && (
                  <div className="password-alert success">{tr("Tạo tài khoản và mật khẩu thành công!", "Username and password created!")}</div>
                )}

                <div className="form-group">
                  <label className="form-label">{tr("Email tài khoản", "Account email")}</label>
                  <input
                    type="text"
                    className="form-input"
                    value={currentUser?.email || settings.email}
                    aria-label={tr("Email tài khoản", "Account email")}
                    disabled
                    style={{ opacity: 0.7, cursor: 'not-allowed', background: 'var(--border-light)' }}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">{tr("Tên người dùng / Họ và tên *", "Username / Full name *")}</label>
                  <input
                    type="text"
                    className="form-input"
                    value={setupUsername}
                    aria-label={tr("Tên người dùng / Họ và tên", "Username / Full name")}
                    onChange={(e) => setSetupUsername(e.target.value)}
                    placeholder={tr("Nhập tên người dùng hoặc họ tên", "Enter your username or full name")}
                    autoFocus
                    required
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">{tr("Mật khẩu mới * (tối thiểu 8 ký tự)", "New password * (at least 8 characters)")}</label>
                  <input
                    type="password"
                    className="form-input"
                    value={setupPassword}
                    aria-label={tr("Mật khẩu mới", "New password")}
                    onChange={(e) => setSetupPassword(e.target.value)}
                    placeholder={tr("Nhập mật khẩu mới", "Enter your new password")}
                    required
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">{tr("Xác nhận mật khẩu mới *", "Confirm new password *")}</label>
                  <input
                    type="password"
                    className="form-input"
                    value={setupConfirmPassword}
                    aria-label={tr("Xác nhận mật khẩu mới", "Confirm new password")}
                    onChange={(e) => setSetupConfirmPassword(e.target.value)}
                    placeholder={tr("Nhập lại mật khẩu mới", "Re-enter your new password")}
                    required
                  />
                </div>
              </div>

              <div className="password-modal-footer">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setIsGoogleSetupModalOpen(false)}
                >
                  {t('common.close')}
                </button>
                <button type="submit" className="btn-primary-save" disabled={isSubmittingSetup}>
                  {isSubmittingSetup ? tr("Đang lưu...", "Saving...") : tr("Tạo tài khoản & Mật khẩu", "Create username and password")}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ── AI Workspace Privacy Permission Modal ── */}
      <AiPrivacyModal
        isOpen={showPrivacyModal}
        onClose={() => setShowPrivacyModal(false)}
        workspaces={workspaces}
        activeWorkspace={null}
        onShowToast={onShowToast}
      />

      {/* ── Modal Thêm khung giờ mới ── */}
      {showAddSlotModal && typeof document !== 'undefined' && createPortal(
        <div
          className={`settings-custom-modal-backdrop${isClosingAddSlotModal ? ' is-closing' : ''}`}
          onClick={() => setIsAddSlotModalOpen(false)}
        >
          <div
            className={`settings-custom-modal${isClosingAddSlotModal ? ' is-closing' : ''}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="settings-modal-header">
              <div className="settings-modal-title-group">
                <Sparkles size={18} style={{ color: 'var(--primary)' }} />
                <h3 className="settings-modal-title">{tr("Thêm khung giờ mới", "Add a time slot")}</h3>
              </div>
              <button
                type="button"
                className="close-btn"
                onClick={() => setIsAddSlotModalOpen(false)}
                aria-label={t('common.close')}
                title={t('common.close')}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleConfirmAddSlot}>
              <div className="settings-modal-body">
                {addSlotError && (
                  <div className="password-alert error">{addSlotError(isEnglish)}</div>
                )}

                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>{t('settings.slots.slotName')}</label>
                  <input
                    type="text"
                    className="form-input"
                    value={newSlotName}
                    aria-label={t('settings.slots.slotName')}
                    onChange={(e) => {
                      setNewSlotName(e.target.value);
                      if (addSlotError) setAddSlotError(null);
                    }}
                    placeholder={tr("VD: Tiết 5, Ca sáng, Học thêm...", "e.g., Period 5, Morning shift, Tutoring...")}
                    autoFocus
                  />
                </div>

                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>{t('settings.slots.startEnd')}</label>
                  <div className="slot-time-range-row">
                    <div className="slot-time-pill" style={{ height: 38 }}>
                      <HoverSelect
                        className="time-select slot-time-hover-select"
                        value={newSlotStart}
                        onChange={(e) => {
                          const nextStart = clampStartTime(e.target.value);
                          setNewSlotStart(nextStart);
                          setNewSlotEnd((curEnd) => ensureValidEndTime(nextStart, curEnd, 50));
                          setAddSlotError(null);
                        }}
                        aria-label={tr("Giờ bắt đầu", "Start time")}
                      >
                        {filterStartTimeOptions(getTimeOptions(newSlotStart)).map((t) => (
                          <option key={t} value={t}>{t}</option>
                        ))}
                      </HoverSelect>
                    </div>
                    <span className="slot-time-sep">–</span>
                    <div className="slot-time-pill" style={{ height: 38 }}>
                      <HoverSelect
                        className="time-select slot-time-hover-select"
                        value={newSlotEnd}
                        onChange={(e) => {
                          setNewSlotEnd(e.target.value);
                          setAddSlotError(null);
                        }}
                        aria-label={tr("Giờ kết thúc", "End time")}
                      >
                        {filterEndTimeOptions(getTimeOptions(newSlotEnd), newSlotStart, newSlotEnd).map((t) => (
                          <option key={t} value={t}>{t}</option>
                        ))}
                      </HoverSelect>
                    </div>
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>{tr("Nhóm của tôi (Loại khung giờ)", "Time slot category")}</label>
                  <HoverSelect
                    className="form-select"
                    value={newSlotCategory || (categories[0]?.name || 'Học tập')}
                    onChange={(e) => setNewSlotCategory(e.target.value)}
                    aria-label={tr("Chọn danh mục", "Choose a category")}
                  >
                    {(categories.length > 0
                      ? categories.map((cat) => cat.name)
                      : FALLBACK_SLOT_CATEGORIES.map(({ value }) => value)
                    ).map((catName) => (
                      <option key={catName} value={catName}>
                        {localizeBuiltInCategory(catName, isEnglish)}
                      </option>
                    ))}
                  </HoverSelect>
                </div>

                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>{t('settings.slots.noteLabel')}</label>
                  <input
                    type="text"
                    className="form-input"
                    value={newSlotNote}
                    aria-label={tr("Ghi chú", "Note")}
                    onChange={(e) => setNewSlotNote(e.target.value)}
                    placeholder={tr("VD: Đi học - tiết 5, Học lập trình Java...", "e.g., Class – Period 5, Java programming...")}
                  />
                </div>
              </div>

              <div className="settings-modal-footer">
                <button
                  type="button"
                  className="btn-modal-cancel"
                  onClick={() => setIsAddSlotModalOpen(false)}
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  className="btn-modal-confirm"
                >
                  <Plus size={15} />
                  <span>{t('settings.slots.addSlot')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ── Modal Xác minh Email (OTP 6 chữ số) ── */}
      {showVerifyEmailModal && typeof document !== 'undefined' && createPortal(
        <div
          className={`password-modal-backdrop${isClosingVerifyEmailModal ? ' is-closing' : ''}`}
          onClick={() => setIsVerifyEmailModalOpen(false)}
        >
          <div
            className={`password-modal${isClosingVerifyEmailModal ? ' is-closing' : ''}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="password-modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Mail size={18} style={{ color: 'var(--primary)' }} />
                <h3 style={{ fontSize: '1.05rem', fontWeight: 600, margin: 0 }}>{t('settings.verifyEmail.title')}</h3>
              </div>
              <button type="button" className="close-btn" aria-label={t('common.close')} onClick={() => setIsVerifyEmailModalOpen(false)}>
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmitVerifyEmailOtp}>
              <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 14 }}>
                <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-2)', lineHeight: 1.55 }}>
                  {t('settings.verifyEmail.desc')}
                </p>

                {verifyEmailInfo && (
                  <div style={{ padding: '10px 14px', borderRadius: 8, background: 'rgba(59, 130, 246, 0.08)', border: '1px solid rgba(59, 130, 246, 0.25)', fontSize: '0.82rem', color: 'var(--text-2)' }}>
                    {verifyEmailInfo(isEnglish)}
                  </div>
                )}
                {verifyEmailError && <div className="password-alert error">{verifyEmailError(isEnglish)}</div>}
                {verifyEmailSuccess && <div className="password-alert success">{t('settings.verifyEmail.success')}</div>}

                <div className="form-group">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <label className="form-label" style={{ margin: 0 }}>{t('settings.verifyEmail.otpLabel')}</label>
                    {verifyOtpCountdown > 0 ? (
                      <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                        {t('settings.verifyEmail.resendIn')} ({verifyOtpCountdown}s)
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={handleResendVerifyEmailOtp}
                        disabled={isSendingVerifyOtp}
                        style={{ background: 'none', border: 'none', color: 'var(--primary)', fontSize: '0.74rem', fontWeight: 600, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4, padding: 0 }}
                      >
                        <RefreshCw size={11} className={isSendingVerifyOtp ? 'spin' : ''} />
                        <span>{isSendingVerifyOtp ? t('settings.verifyEmail.sending') : t('settings.verifyEmail.resend')}</span>
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={6}
                    className="form-input"
                    value={verifyEmailOtp}
                    aria-label={t('settings.verifyEmail.otpLabel')}
                    onChange={(e) => {
                      setVerifyEmailOtp(e.target.value.replace(/\D/g, '').slice(0, 6));
                      if (verifyEmailError) setVerifyEmailError(null);
                    }}
                    placeholder="••••••"
                    style={{ letterSpacing: '6px', textAlign: 'center', fontSize: '1.15rem', fontWeight: 700 }}
                    autoFocus
                  />
                </div>
              </div>

              <div className="password-modal-footer">
                <button type="button" className="btn-secondary" onClick={() => setIsVerifyEmailModalOpen(false)}>
                  {t('common.close')}
                </button>
                <button
                  type="submit"
                  className="btn-primary-save"
                  disabled={isVerifyingEmail || isSendingVerifyOtp || verifyEmailOtp.length < 6}
                >
                  {isVerifyingEmail ? t('settings.verifyEmail.verifying') : t('settings.verifyEmail.confirm')}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ── Modal Cảnh báo thay đổi chưa lưu khi đổi tab ── */}
      {showUnsavedTabModal && typeof document !== 'undefined' && createPortal(
        <div
          className={`settings-custom-modal-backdrop${isClosingUnsavedTabModal ? ' is-closing' : ''}`}
          onClick={() => setIsUnsavedTabModalOpen(false)}
        >
          <div
            className={`settings-custom-modal${isClosingUnsavedTabModal ? ' is-closing' : ''}`}
            style={{ maxWidth: 460 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="settings-modal-header">
              <div className="settings-modal-title-group">
                <AlertTriangle size={20} style={{ color: '#F59E0B' }} />
                <h3 className="settings-modal-title">{t('settings.unsavedModal.title')}</h3>
              </div>
              <button
                type="button"
                className="close-btn"
                onClick={() => setIsUnsavedTabModalOpen(false)}
                aria-label={t('common.close')}
                title={t('common.close')}
              >
                <X size={18} />
              </button>
            </div>

            <div className="settings-modal-body">
              <p className="settings-modal-desc">
                {t('settings.unsavedModal.desc')}
              </p>
            </div>

            <div className="settings-modal-footer">
              <button
                type="button"
                className="btn-modal-cancel"
                onClick={() => setIsUnsavedTabModalOpen(false)}
              >
                {t('common.stay')}
              </button>
              <button
                type="button"
                className="btn-modal-discard"
                onClick={handleConfirmDiscardAndSwitchTab}
              >
                {t('common.discard')}
              </button>
              <button
                type="button"
                className="btn-modal-confirm"
                onClick={handleConfirmSaveAndSwitchTab}
              >
                <Check size={15} />
                <span>{t('settings.bottom.save')}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
