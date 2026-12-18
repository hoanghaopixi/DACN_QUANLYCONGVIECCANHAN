import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Lock, Mail, User, Eye, EyeOff,
  CheckCircle2, ArrowRight, Sun, Moon,
  RefreshCw, ArrowLeft, Check, UserPlus, X, Loader2, Clock, ChevronRight
} from 'lucide-react';
import { authService, AuthResponse, LoginHistoryAccount } from '../services/authService';
import { getSessionVersion } from '../services/api';
import { validateLoginForm, validateRegisterForm, formatAuthErrorMessage } from '../utils/authValidation';
import ForgotPasswordModal from '../components/ForgotPasswordModal';
import BrandLogo from '../components/BrandLogo';
import { openGoogleLoginPopup } from '../services/googleAuth';
import { useModalAnimation } from '../hooks/useModalAnimation';
import './AuthPage.css';

const GoogleIcon = ({ size = 17 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.8-2.4 3.65v3.03h3.88c2.27-2.09 3.665-5.17 3.665-9.12z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.03c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.26v3.13C3.27 21.39 7.33 24 12 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.28 14.29c-.25-.72-.38-1.49-.38-2.29s.13-1.57.38-2.29V6.58H1.26C.46 8.17 0 9.99 0 12s.46 3.83 1.26 5.42l4.02-3.13z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.27 2.61 1.26 6.58l4.02 3.13c.95-2.83 3.6-4.96 6.72-4.96z"
    />
  </svg>
);

const AVATAR_TONES = [
  { bg: 'var(--cat-health-bg)', fg: 'var(--cat-health-text)' },
  { bg: 'var(--cat-study-bg)', fg: 'var(--cat-study-text)' },
  { bg: 'var(--cat-work-bg)', fg: 'var(--cat-work-text)' },
  { bg: 'var(--cat-ent-bg)', fg: 'var(--cat-ent-text)' },
];

function getInitials(name?: string, email?: string): string {
  const source = (name && name.trim()) || (email ? email.split('@')[0] : 'ST');
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function getToneForEmail(email: string) {
  let hash = 0;
  for (let i = 0; i < email.length; i++) {
    hash = (hash * 31 + email.charCodeAt(i)) | 0;
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}

interface AuthPageProps {
  onLoginSuccess: (user: AuthResponse) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

export default function AuthPage({ onLoginSuccess, theme, onToggleTheme }: AuthPageProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [rememberLogin, setRememberLogin] = useState<boolean>(() => authService.getRememberPreference());
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorField, setErrorField] = useState<'email' | 'password' | 'fullName' | 'confirmPassword' | 'otp' | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isForgotPasswordOpen, setIsForgotPasswordOpen] = useState(false);

  // Recent Login History (Clean List inside Login Tab)
  const [historyAccounts, setHistoryAccounts] = useState<LoginHistoryAccount[]>(() => authService.getLoginHistory());
  const [useManualLoginForm, setUseManualLoginForm] = useState<boolean>(() => authService.getLoginHistory().length === 0);
  const [busyAccountEmail, setBusyAccountEmail] = useState<string | null>(null);
  const [quickAccount, setQuickAccount] = useState<LoginHistoryAccount | null>(null);
  const [cachedQuickAccount, setCachedQuickAccount] = useState<LoginHistoryAccount | null>(null);
  const { shouldRender: shouldRenderQuickModal, isClosing: isClosingQuickModal } = useModalAnimation(
    Boolean(quickAccount),
    180
  );
  useEffect(() => {
    if (quickAccount) {
      setCachedQuickAccount(quickAccount);
    }
  }, [quickAccount]);
  const displayQuickAccount = quickAccount ?? cachedQuickAccount;
  const [quickPassword, setQuickPassword] = useState('');
  const [quickShowPassword, setQuickShowPassword] = useState(false);
  const [quickRemember, setQuickRemember] = useState(true);
  const [quickError, setQuickError] = useState<string | null>(null);
  const [quickNotice, setQuickNotice] = useState<string | null>(null);
  const [quickLoading, setQuickLoading] = useState(false);

  const emailInputRef = useRef<HTMLInputElement>(null);
  const loginPickerSlideRef = useRef<HTMLDivElement>(null);
  const loginManualSlideRef = useRef<HTMLDivElement>(null);
  const registerSlideRef = useRef<HTMLDivElement>(null);
  const [sliderHeight, setSliderHeight] = useState<number | undefined>(undefined);
  const [sliderReady, setSliderReady] = useState(false);

  // OTP Verification for Registration
  const [isRegisterOtpStep, setIsRegisterOtpStep] = useState(false);
  const [registerOtp, setRegisterOtp] = useState('');
  const [resendCountdown, setResendCountdown] = useState(0);
  const [isSendingRegisterOtp, setIsSendingRegisterOtp] = useState(false);

  const isShowingManualLogin = useManualLoginForm || historyAccounts.length === 0;

  // Smooth height morphing when switching Login <-> Register, Picker <-> Manual Form, OTP step, or alerts
  useLayoutEffect(() => {
    const activeEl =
      mode === 'register'
        ? registerSlideRef.current
        : isShowingManualLogin
          ? loginManualSlideRef.current
          : loginPickerSlideRef.current;
    if (!activeEl) return;

    const measure = () => {
      const nextHeight = Math.ceil(activeEl.scrollHeight);
      if (nextHeight > 0) {
        setSliderHeight(nextHeight);
      }
    };

    measure();
    const frame = window.requestAnimationFrame(() => {
      measure();
      setSliderReady(true);
    });

    const observer = new ResizeObserver(() => {
      measure();
    });
    observer.observe(activeEl);

    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [mode, isShowingManualLogin, isRegisterOtpStep, errorMessage, successMessage, historyAccounts.length]);

  useEffect(() => {
    if (resendCountdown <= 0) return;
    const interval = setInterval(() => {
      setResendCountdown((prev) => prev - 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [resendCountdown]);

  useEffect(() => {
    if (!quickAccount) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !quickLoading) {
        setQuickAccount(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [quickAccount, quickLoading]);

  const handleGoogleLogin = async (rememberFlag = rememberLogin, loginHint?: string) => {
    setIsLoading(true);
    setErrorMessage(null);
    setQuickError(null);
    try {
      const response = await openGoogleLoginPopup(rememberFlag, loginHint);
      setHistoryAccounts(authService.getLoginHistory());
      setQuickAccount(null);
      setSuccessMessage(`Đăng nhập Google thành công. Chào mừng ${response.fullName}!`);
      setTimeout(() => {
        onLoginSuccess(response);
      }, 380);
    } catch (err: any) {
      const msg = formatAuthErrorMessage(err);
      if (
        msg.includes('đã được đóng') ||
        msg.includes('popup_closed') ||
        msg.includes('closed') ||
        msg.includes('user_closed_popup')
      ) {
        // Người dùng chủ động đóng popup
      } else if (quickAccount) {
        setQuickError(msg);
      } else {
        setErrorMessage(msg);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleSelectHistoryAccount = async (account: LoginHistoryAccount) => {
    if (busyAccountEmail || isLoading) return;
    setErrorMessage(null);
    setSuccessMessage(null);

    const isGoogleAccount = account.authProvider === 'GOOGLE';

    // Chỉ tài khoản đã tick "Lưu thông tin đăng nhập" mới được đăng nhập thẳng
    if (account.remembered && account.savedToken) {
      setBusyAccountEmail(account.email);
      const session = getSessionVersion();
      const restored = await authService.quickLoginFromHistory(account);
      setBusyAccountEmail(null);
      const history = authService.getLoginHistory();
      setHistoryAccounts(history);

      if (restored) {
        setSuccessMessage(`Chào mừng trở lại, ${restored.fullName}!`);
        setTimeout(() => {
          onLoginSuccess(restored);
        }, 320);
        return;
      }

      if (session !== getSessionVersion() || !history.some((item) => item.email === account.email)) return;
      // Phiên đã lưu trước đó bị hết hạn
      if (isGoogleAccount) {
        await handleGoogleLogin(true, account.email);
        return;
      }

      setQuickAccount({ ...account, remembered: false, savedToken: undefined });
      setQuickPassword('');
      setQuickShowPassword(false);
      setQuickRemember(true);
      setQuickError(null);
      setQuickNotice('Phiên đăng nhập đã hết hạn. Vui lòng nhập lại mật khẩu.');
      return;
    }

    // Tài khoản chưa tick "Lưu thông tin đăng nhập":
    // - Nếu là tài khoản Google -> mở cửa sổ đăng nhập Google bình thường
    if (isGoogleAccount) {
      setBusyAccountEmail(account.email);
      try {
        await handleGoogleLogin(false, account.email);
      } finally {
        setBusyAccountEmail(null);
      }
      return;
    }

    // - Tài khoản thường -> mở hộp thoại nhập mật khẩu cho tài khoản đó
    setQuickAccount(account);
    setQuickPassword('');
    setQuickShowPassword(false);
    setQuickRemember(false);
    setQuickError(null);
    setQuickNotice(null);
  };

  const handleRemoveHistoryAccount = (e: React.MouseEvent, targetEmail: string) => {
    e.stopPropagation();
    const updated = authService.removeLoginHistory(targetEmail);
    setHistoryAccounts(updated);
    if (updated.length === 0) {
      setUseManualLoginForm(true);
    }
    if (quickAccount?.email.toLowerCase() === targetEmail.toLowerCase()) {
      setQuickAccount(null);
    }
  };

  const handleQuickLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickAccount || quickLoading) return;
    setQuickError(null);

    const validation = validateLoginForm(quickAccount.email, quickPassword);
    if (!validation.isValid) {
      setQuickError(validation.message || 'Vui lòng nhập mật khẩu hợp lệ.');
      return;
    }

    setQuickLoading(true);
    try {
      const response = await authService.login(
        { email: quickAccount.email.trim(), password: quickPassword },
        quickRemember
      );
      setHistoryAccounts(authService.getLoginHistory());
      setQuickAccount(null);
      setSuccessMessage(`Đăng nhập thành công. Chào mừng ${response.fullName}!`);
      setTimeout(() => {
        onLoginSuccess(response);
      }, 360);
    } catch (err: any) {
      setQuickError(formatAuthErrorMessage(err));
    } finally {
      setQuickLoading(false);
    }
  };

  const handleAddAnotherAccount = () => {
    setErrorMessage(null);
    setErrorField(null);
    setSuccessMessage(null);
    setUseManualLoginForm(true);
    setEmail('');
    setPassword('');
    window.setTimeout(() => {
      emailInputRef.current?.focus();
    }, 220);
  };

  const switchMode = (newMode: 'login' | 'register') => {
    setMode(newMode);
    setIsRegisterOtpStep(false);
    setRegisterOtp('');
    setResendCountdown(0);
    setErrorMessage(null);
    setErrorField(null);
    setSuccessMessage(null);
  };

  const handleResendRegisterOtp = async () => {
    if (resendCountdown > 0 || isSendingRegisterOtp) return;
    setErrorMessage(null);
    setIsSendingRegisterOtp(true);
    try {
      await authService.sendRegisterOtp({
        fullName: fullName.trim(),
        email: email.trim(),
      });
      setResendCountdown(60);
      setSuccessMessage(`Đã gửi lại mã OTP mới đến ${email.trim()}. Vui lòng kiểm tra hộp thư.`);
    } catch (err: any) {
      setErrorMessage(formatAuthErrorMessage(err));
    } finally {
      setIsSendingRegisterOtp(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setErrorField(null);
    setSuccessMessage(null);

    if (mode === 'login') {
      const validation = validateLoginForm(email, password);
      if (!validation.isValid) {
        setErrorMessage(validation.message || 'Thông tin đăng nhập không hợp lệ.');
        setErrorField(validation.field || null);
        return;
      }

      setIsLoading(true);
      try {
        const response = await authService.login(
          { email: email.trim(), password },
          rememberLogin
        );
        setHistoryAccounts(authService.getLoginHistory());
        setSuccessMessage(`Đăng nhập thành công. Chào mừng ${response.fullName}!`);
        setTimeout(() => {
          onLoginSuccess(response);
        }, 380);
      } catch (err: any) {
        const msg = formatAuthErrorMessage(err);
        setErrorMessage(msg);
        if (err.response?.status === 401) {
          setErrorField('password');
        } else if (err.response?.status === 404 || err.response?.status === 409) {
          setErrorField('email');
        }
      } finally {
        setIsLoading(false);
      }
    } else {
      if (!isRegisterOtpStep) {
        const validation = validateRegisterForm(fullName, email, password, confirmPassword);
        if (!validation.isValid) {
          setErrorMessage(validation.message || 'Thông tin đăng ký không hợp lệ.');
          setErrorField(validation.field || null);
          return;
        }

        setIsSendingRegisterOtp(true);
        try {
          const res = await authService.sendRegisterOtp({
            fullName: fullName.trim(),
            email: email.trim(),
          });
          setIsRegisterOtpStep(true);
          setResendCountdown(60);
          setSuccessMessage(res.message || `Mã xác thực OTP đã được gửi đến ${email.trim()}.`);
        } catch (err: any) {
          setErrorMessage(formatAuthErrorMessage(err));
          if (err.response?.status === 409) {
            setErrorField('email');
          }
        } finally {
          setIsSendingRegisterOtp(false);
        }
      } else {
        const trimmedOtp = registerOtp.trim();
        if (!trimmedOtp || trimmedOtp.length < 6) {
          setErrorMessage('Vui lòng nhập đủ 6 chữ số mã OTP xác thực.');
          setErrorField('otp');
          return;
        }

        setIsLoading(true);
        try {
          const response = await authService.register(
            {
              fullName: fullName.trim(),
              email: email.trim(),
              password,
              otp: trimmedOtp,
            },
            rememberLogin
          );
          setHistoryAccounts(authService.getLoginHistory());
          setSuccessMessage('Đăng ký tài khoản và xác thực thành công. Đang mở không gian làm việc...');
          setTimeout(() => {
            onLoginSuccess(response);
          }, 480);
        } catch (err: any) {
          setErrorMessage(formatAuthErrorMessage(err));
          setErrorField('otp');
        } finally {
          setIsLoading(false);
        }
      }
    }
  };

  const hasHistory = historyAccounts.length > 0;

  return (
    <div className="auth-shell">
      {/* ── Minimalist Top Bar ── */}
      <header className="auth-topbar">
        <button
          type="button"
          className="auth-theme-btn"
          onClick={onToggleTheme}
          title="Chuyển chế độ Sáng / Tối"
        >
          {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          <span>{theme === 'dark' ? 'Giao diện Sáng' : 'Giao diện Tối'}</span>
        </button>
      </header>

      {/* ── Main Two-Column Stage ── */}
      <main className="auth-main">
        <div className="auth-stage">
          {/* ── Left Column: Editorial Intro & Calm Schedule Preview ── */}
          <section className="auth-left" aria-label="Giới thiệu SmartTask">
            <div className="auth-headline-block">
              <div className="auth-hero-logo-center">
                <BrandLogo variant="stacked" height={128} />
              </div>
              <h1 className="auth-title">
                Sắp xếp ngày mới nhẹ nhàng hơn.
              </h1>
              <p className="auth-subtitle">
                Quản lý công việc thông minh, sắp xếp lịch trình linh hoạt và tối ưu hiệu suất công việc mỗi ngày cùng SmartTask!
              </p>
            </div>

            <div className="auth-showcase-visual" aria-hidden="true">
              <img
                src="/brand/auth-schedule-showcase.png"
                alt="Minh họa lịch trình thông minh SmartTask"
                className="auth-showcase-img"
                draggable={false}
              />
            </div>
          </section>

          {/* ── Right Column: Crisp Auth Card ── */}
          <section className="auth-card" aria-label="Biểu mẫu xác thực">
            <div className="auth-tabs" role="tablist">
              <div
                className={`auth-tabs-indicator${mode === 'register' ? ' is-register' : ''}`}
                aria-hidden="true"
              />
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                className={`auth-tab${mode === 'login' ? ' active' : ''}`}
                onClick={() => switchMode('login')}
              >
                Đăng nhập
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                className={`auth-tab${mode === 'register' ? ' active' : ''}`}
                onClick={() => switchMode('register')}
              >
                Đăng ký tài khoản
              </button>
            </div>

            {errorMessage && (
              <div className="auth-alert error" role="alert">
                {errorMessage}
              </div>
            )}

            {successMessage && (
              <div className="auth-alert success" role="status">
                {successMessage}
              </div>
            )}

            {/* Smooth Height-Morphing + Horizontal Slide Container */}
            <div
              className={`auth-slider-viewport${sliderReady ? ' is-ready' : ''}`}
              style={sliderHeight !== undefined ? { height: sliderHeight } : undefined}
            >
              <div className={`auth-slider-track${mode === 'register' ? ' is-register' : ''}`}>
                {/* ── Slide 1: Recent Logins List <-> Manual Login Form ── */}
                <div
                  className={`auth-slide${mode === 'login' ? ' is-active' : ''}`}
                  aria-hidden={mode !== 'login'}
                >
                  <div className="auth-login-subviewport">
                    <div className={`auth-login-subtrack${isShowingManualLogin ? ' is-manual' : ''}`}>
                      {/* Sub-slide 1A: Account Picker List */}
                      <div
                        ref={loginPickerSlideRef}
                        className={`auth-login-subslide${!isShowingManualLogin ? ' is-active' : ''}`}
                        aria-hidden={mode !== 'login' || isShowingManualLogin}
                      >
                        <fieldset
                          className="auth-slide-fieldset"
                          disabled={mode !== 'login' || isShowingManualLogin}
                        >
                          <div className="auth-history-section">
                            <div className="auth-history-header">
                              <span className="auth-history-label">
                                <Clock size={14} />
                                <span>Chọn tài khoản để tiếp tục</span>
                              </span>
                            </div>

                            <div className="auth-account-list">
                              <div className="auth-account-list-scroll">
                                {historyAccounts.map((acc) => {
                                  const tone = getToneForEmail(acc.email);
                                  const isBusy = busyAccountEmail === acc.email;
                                  const isGoogle = acc.authProvider === 'GOOGLE';

                                  return (
                                    <div
                                      key={acc.email}
                                      role="button"
                                      tabIndex={mode === 'login' && !isShowingManualLogin ? 0 : -1}
                                      className={`auth-account-row${isBusy ? ' is-busy' : ''}${quickAccount?.email === acc.email ? ' is-selected' : ''
                                        }`}
                                      onClick={() => handleSelectHistoryAccount(acc)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === ' ') {
                                          e.preventDefault();
                                          handleSelectHistoryAccount(acc);
                                        }
                                      }}
                                      title={`Đăng nhập tài khoản ${acc.fullName} (${acc.email})`}
                                    >
                                      <div
                                        className="auth-account-row-avatar"
                                        style={!acc.avatarUrl ? { background: tone.bg, color: tone.fg } : undefined}
                                      >
                                        {acc.avatarUrl ? (
                                          <img src={acc.avatarUrl} alt={acc.fullName} />
                                        ) : (
                                          getInitials(acc.fullName, acc.email)
                                        )}
                                        {isGoogle && (
                                          <span className="auth-account-provider-dot" title="Tài khoản Google">
                                            <GoogleIcon size={10} />
                                          </span>
                                        )}
                                      </div>

                                      <div className="auth-account-row-info">
                                        <span className="auth-account-name">{acc.fullName}</span>
                                        <span className="auth-account-email">{acc.email}</span>
                                      </div>

                                      <div className="auth-account-row-actions">
                                        <button
                                          type="button"
                                          className="auth-account-remove"
                                          onClick={(e) => handleRemoveHistoryAccount(e, acc.email)}
                                          title="Gỡ tài khoản khỏi danh sách gần đây"
                                          aria-label={`Xóa ${acc.fullName} khỏi lịch sử đăng nhập`}
                                        >
                                          <X size={13} />
                                        </button>
                                        <span className="auth-account-chevron" aria-hidden="true">
                                          {isBusy ? (
                                            <Loader2 size={15} className="auth-spin" />
                                          ) : (
                                            <ChevronRight size={15} />
                                          )}
                                        </span>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>

                              <button
                                type="button"
                                className="auth-account-other-btn"
                                onClick={handleAddAnotherAccount}
                              >
                                <span className="auth-account-other-icon" aria-hidden="true">
                                  <UserPlus size={15} />
                                </span>
                                <span>Đăng nhập bằng tài khoản khác</span>
                              </button>
                            </div>

                            <div className="auth-divider">
                              <span>hoặc</span>
                            </div>

                            <button
                              type="button"
                              className="auth-google-btn"
                              onClick={() => handleGoogleLogin(rememberLogin)}
                              disabled={isLoading}
                            >
                              <GoogleIcon />
                              <span>Tiếp tục với Google</span>
                            </button>
                          </div>
                        </fieldset>
                      </div>

                      {/* Sub-slide 1B: Manual Email & Password Login Form */}
                      <div
                        ref={loginManualSlideRef}
                        className={`auth-login-subslide${isShowingManualLogin ? ' is-active' : ''}`}
                        aria-hidden={mode !== 'login' || !isShowingManualLogin}
                      >
                        <fieldset
                          className="auth-slide-fieldset"
                          disabled={mode !== 'login' || !isShowingManualLogin}
                        >
                          <form onSubmit={handleSubmit} className="auth-form">
                            {hasHistory && (
                              <button
                                type="button"
                                className="auth-back-to-history-btn"
                                onClick={() => {
                                  setErrorMessage(null);
                                  setErrorField(null);
                                  setUseManualLoginForm(false);
                                }}
                              >
                                <ArrowLeft size={14} />
                                <span>Tài khoản đăng nhập gần đây</span>
                              </button>
                            )}

                            <div className="auth-field">
                              <label className="auth-label" htmlFor="auth-email-login">
                                Email tài khoản
                              </label>
                              <div className="auth-input-wrap">
                                <span className="auth-input-icon">
                                  <Mail size={15} />
                                </span>
                                <input
                                  ref={emailInputRef}
                                  id="auth-email-login"
                                  type="email"
                                  required
                                  autoComplete="username"
                                  placeholder="name@example.com"
                                  value={email}
                                  onChange={(e) => {
                                    setEmail(e.target.value);
                                    if (errorMessage) setErrorMessage(null);
                                    if (errorField === 'email') setErrorField(null);
                                  }}
                                  className={`auth-input${errorField === 'email' && mode === 'login' ? ' has-error' : ''}`}
                                />
                              </div>
                            </div>

                            <div className="auth-field">
                              <div className="auth-field-header">
                                <label className="auth-label" htmlFor="auth-password-login">
                                  Mật khẩu
                                </label>
                                <button
                                  type="button"
                                  className="auth-link-btn"
                                  onClick={() => setIsForgotPasswordOpen(true)}
                                >
                                  Quên mật khẩu?
                                </button>
                              </div>
                              <div className="auth-input-wrap">
                                <span className="auth-input-icon">
                                  <Lock size={15} />
                                </span>
                                <input
                                  id="auth-password-login"
                                  type={showPassword ? 'text' : 'password'}
                                  required
                                  autoComplete="current-password"
                                  placeholder="Nhập mật khẩu"
                                  value={password}
                                  onChange={(e) => {
                                    setPassword(e.target.value);
                                    if (errorMessage) setErrorMessage(null);
                                    if (errorField === 'password') setErrorField(null);
                                  }}
                                  className={`auth-input has-trailing${errorField === 'password' && mode === 'login' ? ' has-error' : ''}`}
                                />
                                <button
                                  type="button"
                                  className="auth-eye-btn"
                                  onClick={() => setShowPassword((prev) => !prev)}
                                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                                >
                                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                                </button>
                              </div>
                            </div>

                            <div className="auth-options-row">
                              <label className="auth-checkbox-label">
                                <input
                                  type="checkbox"
                                  className="auth-checkbox-input"
                                  checked={rememberLogin}
                                  onChange={(e) => setRememberLogin(e.target.checked)}
                                />
                                <span className="auth-checkbox-box" aria-hidden="true">
                                  {rememberLogin && <Check size={12} strokeWidth={3} />}
                                </span>
                                <span>Lưu thông tin đăng nhập</span>
                              </label>
                            </div>

                            <button
                              type="submit"
                              className="auth-submit-btn"
                              disabled={isLoading}
                            >
                              {isLoading ? (
                                <>
                                  <Loader2 size={16} className="auth-spin" />
                                  <span>Đang xử lý...</span>
                                </>
                              ) : (
                                <>
                                  <span>Đăng nhập</span>
                                  <ArrowRight size={15} />
                                </>
                              )}
                            </button>

                            <div className="auth-divider">
                              <span>hoặc</span>
                            </div>

                            <button
                              type="button"
                              className="auth-google-btn"
                              onClick={() => handleGoogleLogin(rememberLogin)}
                              disabled={isLoading}
                            >
                              <GoogleIcon />
                              <span>Tiếp tục với Google</span>
                            </button>
                          </form>
                        </fieldset>
                      </div>
                    </div>
                  </div>
                </div>

                {/* ── Slide 2: Register Form (Step 1 + Step 2 OTP) ── */}
                <div
                  ref={registerSlideRef}
                  className={`auth-slide${mode === 'register' ? ' is-active' : ''}`}
                  aria-hidden={mode !== 'register'}
                >
                  <fieldset className="auth-slide-fieldset" disabled={mode !== 'register'}>
                    {isRegisterOtpStep ? (
                      <form onSubmit={handleSubmit} className="auth-form auth-otp-step-enter">
                        <div className="auth-otp-notice">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, overflow: 'hidden' }}>
                            <Mail size={15} style={{ color: 'var(--primary)', flexShrink: 0 }} />
                            <div
                              style={{
                                fontSize: '0.8rem',
                                color: 'var(--text-2)',
                                textOverflow: 'ellipsis',
                                overflow: 'hidden',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              Mã gửi tới: <strong style={{ color: 'var(--text)' }}>{email}</strong>
                            </div>
                          </div>
                          <button
                            type="button"
                            className="auth-link-btn"
                            onClick={() => {
                              setIsRegisterOtpStep(false);
                              setRegisterOtp('');
                              setErrorMessage(null);
                            }}
                            style={{ flexShrink: 0 }}
                          >
                            Đổi email
                          </button>
                        </div>

                        <div className="auth-field" style={{ alignItems: 'center' }}>
                          <label className="auth-label" htmlFor="auth-register-otp">
                            Nhập mã xác thực OTP (6 chữ số)
                          </label>
                          <input
                            id="auth-register-otp"
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            maxLength={6}
                            autoFocus
                            required
                            placeholder="••••••"
                            value={registerOtp}
                            onChange={(e) => {
                              const val = e.target.value.replace(/\D/g, '').slice(0, 6);
                              setRegisterOtp(val);
                              if (errorMessage) setErrorMessage(null);
                              if (errorField === 'otp') setErrorField(null);
                            }}
                            className={`auth-otp-input${errorField === 'otp' ? ' has-error' : ''}`}
                          />
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                            Mã xác thực có hiệu lực trong vòng <strong>5 phút</strong>.
                          </span>
                        </div>

                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'center',
                            alignItems: 'center',
                            gap: 6,
                            fontSize: '0.8rem',
                          }}
                        >
                          <span style={{ color: 'var(--text-muted)' }}>Chưa nhận được mã?</span>
                          {resendCountdown > 0 ? (
                            <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>
                              Gửi lại sau ({resendCountdown}s)
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="auth-link-btn"
                              onClick={handleResendRegisterOtp}
                              disabled={isSendingRegisterOtp}
                              style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                            >
                              <RefreshCw size={12} className={isSendingRegisterOtp ? 'auth-spin' : ''} />
                              <span>{isSendingRegisterOtp ? 'Đang gửi...' : 'Gửi lại mã'}</span>
                            </button>
                          )}
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
                          <button
                            type="submit"
                            className="auth-submit-btn"
                            disabled={isLoading || registerOtp.length < 6}
                          >
                            <span>{isLoading ? 'Đang xác thực...' : 'Xác nhận & Hoàn tất đăng ký'}</span>
                            {!isLoading && <CheckCircle2 size={16} />}
                          </button>

                          <button
                            type="button"
                            className="auth-secondary-btn"
                            onClick={() => {
                              setIsRegisterOtpStep(false);
                              setRegisterOtp('');
                              setErrorMessage(null);
                            }}
                          >
                            <ArrowLeft size={14} />
                            <span>Quay lại chỉnh sửa thông tin</span>
                          </button>
                        </div>
                      </form>
                    ) : (
                      <form onSubmit={handleSubmit} className="auth-form">
                        <div className="auth-field">
                          <label className="auth-label" htmlFor="auth-fullname">
                            Họ và tên
                          </label>
                          <div className="auth-input-wrap">
                            <span className="auth-input-icon">
                              <User size={15} />
                            </span>
                            <input
                              id="auth-fullname"
                              type="text"
                              required
                              autoComplete="name"
                              placeholder="VD: Nguyễn Minh Anh"
                              value={fullName}
                              onChange={(e) => {
                                setFullName(e.target.value);
                                if (errorMessage) setErrorMessage(null);
                                if (errorField === 'fullName') setErrorField(null);
                              }}
                              className={`auth-input${errorField === 'fullName' ? ' has-error' : ''}`}
                            />
                          </div>
                        </div>

                        <div className="auth-field">
                          <label className="auth-label" htmlFor="auth-email-register">
                            Địa chỉ Email
                          </label>
                          <div className="auth-input-wrap">
                            <span className="auth-input-icon">
                              <Mail size={15} />
                            </span>
                            <input
                              id="auth-email-register"
                              type="email"
                              required
                              autoComplete="email"
                              placeholder="name@example.com"
                              value={email}
                              onChange={(e) => {
                                setEmail(e.target.value);
                                if (errorMessage) setErrorMessage(null);
                                if (errorField === 'email') setErrorField(null);
                              }}
                              className={`auth-input${errorField === 'email' && mode === 'register' ? ' has-error' : ''}`}
                            />
                          </div>
                        </div>

                        <div className="auth-field">
                          <label className="auth-label" htmlFor="auth-password-register">
                            Mật khẩu
                          </label>
                          <div className="auth-input-wrap">
                            <span className="auth-input-icon">
                              <Lock size={15} />
                            </span>
                            <input
                              id="auth-password-register"
                              type={showPassword ? 'text' : 'password'}
                              required
                              autoComplete="new-password"
                              placeholder="Tối thiểu 8 ký tự"
                              value={password}
                              onChange={(e) => {
                                setPassword(e.target.value);
                                if (errorMessage) setErrorMessage(null);
                                if (errorField === 'password') setErrorField(null);
                              }}
                              className={`auth-input has-trailing${errorField === 'password' && mode === 'register' ? ' has-error' : ''}`}
                            />
                            <button
                              type="button"
                              className="auth-eye-btn"
                              onClick={() => setShowPassword((prev) => !prev)}
                              aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                            >
                              {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                            </button>
                          </div>
                        </div>

                        <div className="auth-field">
                          <label className="auth-label" htmlFor="auth-confirm-password">
                            Xác nhận mật khẩu
                          </label>
                          <div className="auth-input-wrap">
                            <span className="auth-input-icon">
                              <Lock size={15} />
                            </span>
                            <input
                              id="auth-confirm-password"
                              type={showPassword ? 'text' : 'password'}
                              required
                              autoComplete="new-password"
                              placeholder="Nhập lại mật khẩu"
                              value={confirmPassword}
                              onChange={(e) => {
                                setConfirmPassword(e.target.value);
                                if (errorMessage) setErrorMessage(null);
                                if (errorField === 'confirmPassword') setErrorField(null);
                              }}
                              className={`auth-input${errorField === 'confirmPassword' ? ' has-error' : ''}`}
                            />
                          </div>
                        </div>

                        <button
                          type="submit"
                          className="auth-submit-btn"
                          disabled={isLoading || isSendingRegisterOtp}
                        >
                          {isLoading || isSendingRegisterOtp ? (
                            <>
                              <Loader2 size={16} className="auth-spin" />
                              <span>Đang gửi mã OTP...</span>
                            </>
                          ) : (
                            <>
                              <span>Tiếp tục xác thực OTP</span>
                              <ArrowRight size={15} />
                            </>
                          )}
                        </button>

                        <div className="auth-divider">
                          <span>hoặc</span>
                        </div>

                        <button
                          type="button"
                          className="auth-google-btn"
                          onClick={() => handleGoogleLogin(rememberLogin)}
                          disabled={isLoading}
                        >
                          <GoogleIcon />
                          <span>Đăng ký nhanh với Google</span>
                        </button>
                      </form>
                    )}
                  </fieldset>
                </div>
              </div>
            </div>

            <div className="auth-switch-note">
              {mode === 'login' ? (
                <>
                  Chưa có tài khoản?{' '}
                  <button
                    type="button"
                    className="auth-link-btn"
                    onClick={() => switchMode('register')}
                    style={{ fontSize: '0.82rem' }}
                  >
                    Tạo tài khoản mới
                  </button>
                </>
              ) : (
                <>
                  Đã có tài khoản?{' '}
                  <button
                    type="button"
                    className="auth-link-btn"
                    onClick={() => switchMode('login')}
                    style={{ fontSize: '0.82rem' }}
                  >
                    Đăng nhập ngay
                  </button>
                </>
              )}
            </div>
          </section>
        </div>
      </main>

      {/* ── Quick Login Modal (when clicking an unsaved / expired recent account) ── */}
      {shouldRenderQuickModal &&
        displayQuickAccount &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className={`auth-quick-backdrop${isClosingQuickModal ? ' is-closing' : ''}`}
            onClick={() => {
              if (!quickLoading) setQuickAccount(null);
            }}
          >
            <div
              className={`auth-quick-modal${isClosingQuickModal ? ' is-closing' : ''}`}
              role="dialog"
              aria-modal="true"
              aria-labelledby="quick-login-title"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                className="auth-quick-close"
                onClick={() => {
                  if (!quickLoading) setQuickAccount(null);
                }}
                aria-label="Đóng"
              >
                <X size={16} />
              </button>

              <div className="auth-quick-profile">
                {(() => {
                  const tone = getToneForEmail(displayQuickAccount.email);
                  return (
                    <div
                      className="auth-quick-avatar"
                      style={!displayQuickAccount.avatarUrl ? { background: tone.bg, color: tone.fg } : undefined}
                    >
                      {displayQuickAccount.avatarUrl ? (
                        <img src={displayQuickAccount.avatarUrl} alt={displayQuickAccount.fullName} />
                      ) : (
                        getInitials(displayQuickAccount.fullName, displayQuickAccount.email)
                      )}
                    </div>
                  );
                })()}
                <h2 id="quick-login-title" className="auth-quick-name">
                  {displayQuickAccount.fullName}
                </h2>
                <p className="auth-quick-email">{displayQuickAccount.email}</p>
              </div>

              {quickNotice && (
                <div className="auth-alert" style={{ background: 'var(--primary-surface)', border: '1px solid var(--border)', color: 'var(--text-2)', marginBottom: 0 }}>
                  {quickNotice}
                </div>
              )}

              {quickError && (
                <div className="auth-alert error" role="alert" style={{ marginBottom: 0 }}>
                  {quickError}
                </div>
              )}

              <form onSubmit={handleQuickLoginSubmit} className="auth-form">
                <div className="auth-field">
                  <div className="auth-field-header">
                    <label className="auth-label" htmlFor="quick-login-password">
                      Mật khẩu
                    </label>
                    <button
                      type="button"
                      className="auth-link-btn"
                      onClick={() => {
                        setQuickAccount(null);
                        setIsForgotPasswordOpen(true);
                      }}
                    >
                      Quên mật khẩu?
                    </button>
                  </div>
                  <div className="auth-input-wrap">
                    <span className="auth-input-icon">
                      <Lock size={15} />
                    </span>
                    <input
                      id="quick-login-password"
                      type={quickShowPassword ? 'text' : 'password'}
                      autoFocus
                      required
                      autoComplete="current-password"
                      placeholder="Nhập mật khẩu để tiếp tục"
                      value={quickPassword}
                      onChange={(e) => {
                        setQuickPassword(e.target.value);
                        if (quickError) setQuickError(null);
                      }}
                      className={`auth-input has-trailing${quickError ? ' has-error' : ''}`}
                    />
                    <button
                      type="button"
                      className="auth-eye-btn"
                      onClick={() => setQuickShowPassword((prev) => !prev)}
                      aria-label={quickShowPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    >
                      {quickShowPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>

                <label className="auth-checkbox-label">
                  <input
                    type="checkbox"
                    className="auth-checkbox-input"
                    checked={quickRemember}
                    onChange={(e) => setQuickRemember(e.target.checked)}
                  />
                  <span className="auth-checkbox-box" aria-hidden="true">
                    {quickRemember && <Check size={12} strokeWidth={3} />}
                  </span>
                  <span>Lưu thông tin đăng nhập cho lần sau</span>
                </label>

                <button type="submit" className="auth-submit-btn" disabled={quickLoading}>
                  {quickLoading ? (
                    <>
                      <Loader2 size={16} className="auth-spin" />
                      <span>Đang đăng nhập...</span>
                    </>
                  ) : (
                    <>
                      <span>Đăng nhập</span>
                      <ArrowRight size={15} />
                    </>
                  )}
                </button>

                {displayQuickAccount.authProvider === 'GOOGLE' && (
                  <button
                    type="button"
                    className="auth-google-btn"
                    onClick={() => handleGoogleLogin(quickRemember)}
                    disabled={isLoading || quickLoading}
                  >
                    <GoogleIcon />
                    <span>Tiếp tục với Google</span>
                  </button>
                )}
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* Forgot Password OTP Modal */}
      <ForgotPasswordModal
        isOpen={isForgotPasswordOpen}
        onClose={() => setIsForgotPasswordOpen(false)}
        onSuccessReturnToLogin={() => {
          setIsForgotPasswordOpen(false);
          setMode('login');
        }}
      />

      {/* ── Minimal Footer ── */}
      <footer className="auth-footer">
        © 2026 SmartTask · Quản lý &amp; Tự động Lập lịch Công việc Cá nhân
      </footer>
    </div>
  );
}
