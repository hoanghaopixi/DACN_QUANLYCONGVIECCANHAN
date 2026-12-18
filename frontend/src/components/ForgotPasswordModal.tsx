import { useLanguage } from '../i18n/LanguageContext';
import { authErrorFeedback, authFeedback, authText, type AuthFeedback } from '../utils/authValidation';
import React, { useState, useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Mail, KeyRound, Lock, ArrowRight, CheckCircle2, AlertCircle, RefreshCw } from 'lucide-react';
import { authService } from '../services/authService';
import { formatApiErrorMessage } from '../utils/apiErrorHandler';
import { validatePassword } from '../utils/authValidation';
import { useModalAnimation } from '../hooks/useModalAnimation';

interface ForgotPasswordModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccessReturnToLogin?: () => void;
}

export default function ForgotPasswordModal({
  isOpen,
  onClose,
  onSuccessReturnToLogin,
}: ForgotPasswordModalProps) {
  const { isEnglish } = useLanguage();
  const inputId = useId();
  const tr = (vi: string, en: string) => isEnglish ? en : vi;
  const { shouldRender, isClosing } = useModalAnimation(isOpen, 200);

  // Step 1: 'email', Step 2: 'otp_and_reset', Step 3: 'success'
  const [step, setStep] = useState<'email' | 'otp_and_reset' | 'success'>('email');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorFeedback, setError] = useState<AuthFeedback | null>(null);
  const error = errorFeedback?.();
  const [countdown, setCountdown] = useState(0);
  const backdropMouseDownRef = useRef(false);

  useEffect(() => {
    if (!shouldRender) {
      setStep('email');
      setEmail('');
      setOtp('');
      setNewPassword('');
      setConfirmPassword('');
      setError(null);
      setCountdown(0);
      backdropMouseDownRef.current = false;
      return;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [shouldRender]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isLoading) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isLoading, onClose]);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = setInterval(() => {
      setCountdown((prev) => prev - 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [countdown]);

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError(() => authFeedback('Vui lòng nhập email đăng ký tài khoản', 'Enter the email address associated with your account.'));
      return;
    }
    if (!/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(trimmedEmail)) {
      setError(() => authFeedback('Định dạng email không hợp lệ (ví dụ: yourname@gmail.com)', 'Enter a valid email address (e.g., yourname@gmail.com).'));
      return;
    }

    try {
      setIsLoading(true);
      const res = await authService.forgotPassword(trimmedEmail);
      if (res.success) {
        setCountdown(60);
        setStep('otp_and_reset');
      } else {
        setError(() => authFeedback('Không thể gửi mã OTP. Vui lòng thử lại sau.', 'Could not send the verification code. Please try again later.', res.message));
      }
    } catch (err: any) {
      setError(() => authErrorFeedback(err, formatApiErrorMessage, authFeedback('Gửi OTP thất bại. Vui lòng kiểm tra lại email.', 'Could not send the verification code. Check your email address and try again.')));
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (countdown > 0 || isLoading) return;
    setError(null);
    try {
      setIsLoading(true);
      const res = await authService.forgotPassword(email.trim());
      if (res.success) {
        setCountdown(60);
      }
    } catch (err: any) {
      setError(() => authErrorFeedback(err, formatApiErrorMessage, authFeedback('Không thể gửi lại mã OTP.', 'Could not resend the verification code.')));
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedOtp = otp.trim();
    if (!trimmedOtp || trimmedOtp.length < 6) {
      setError(() => authFeedback('Vui lòng nhập đủ 6 chữ số mã OTP đã gửi qua Gmail', 'Enter all 6 digits of the code sent to your Gmail inbox.'));
      return;
    }
    if (!newPassword || newPassword.length < 8) {
      setError(() => authFeedback('Mật khẩu mới phải có tối thiểu 8 ký tự', 'Your new password must be at least 8 characters long.'));
      return;
    }
    const pwdCheck = validatePassword(newPassword);
    if (!pwdCheck.isValid) {
      setError(() => () => pwdCheck.message || authText('Mật khẩu mới không hợp lệ', 'The new password is invalid.'));
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(() => authFeedback('Mật khẩu nhập lại không trùng khớp', 'The passwords do not match.'));
      return;
    }

    try {
      setIsLoading(true);
      const res = await authService.resetPassword({
        email: email.trim(),
        otp: trimmedOtp,
        newPassword,
      });
      if (res.success) {
        setStep('success');
      } else {
        setError(() => authFeedback('Đặt lại mật khẩu không thành công.', 'Could not reset your password.', res.message));
      }
    } catch (err: any) {
      setError(() => authErrorFeedback(err, formatApiErrorMessage, authFeedback('Mã OTP không đúng hoặc đã hết hạn.', 'The verification code is incorrect or has expired.')));
    } finally {
      setIsLoading(false);
    }
  };

  if (!shouldRender || typeof document === 'undefined') return null;

  return createPortal(
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        background: 'rgba(15, 23, 42, 0.65)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        animation: isClosing ? 'modalBackdropFadeOut 0.18s ease-in forwards' : 'modalBackdropFadeIn 0.2s ease-out both',
        pointerEvents: isClosing ? 'none' : 'auto',
      }}
      onMouseDown={(e) => {
        backdropMouseDownRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        const startedOnBackdrop = backdropMouseDownRef.current;
        backdropMouseDownRef.current = false;
        if (startedOnBackdrop && e.target === e.currentTarget && !isLoading) {
          onClose();
        }
      }}
    >
      <div
        style={{
          background: 'var(--surface)',
          borderRadius: 20,
          width: '100%',
          maxWidth: 440,
          boxShadow: 'var(--shadow-xl, 0 25px 50px -12px rgba(0, 0, 0, 0.25))',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          border: '1px solid var(--border)',
          position: 'relative',
          animation: isClosing
            ? 'modalSlideDown 0.18s cubic-bezier(0.4, 0, 1, 1) forwards'
            : 'modalSlideUp 0.22s cubic-bezier(0.16, 1, 0.3, 1) both',
        }}
        onMouseDown={() => {
          backdropMouseDownRef.current = false;
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            padding: '20px 24px',
            borderBottom: '1px solid var(--border-light)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 38,
                height: 38,
                borderRadius: 10,
                background: 'var(--primary-bg, #EEF2FF)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--primary, #4F46E5)',
              }}
            >
              <KeyRound size={20} />
            </div>
            <div>
              <h3 style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--text)', margin: 0 }}>
                {step === 'success' ? tr('Hoàn tất', 'Done') : tr('Khôi phục mật khẩu', 'Reset your password')}
              </h3>
              <p style={{ fontSize: '0.76rem', color: 'var(--text-3)', margin: '2px 0 0' }}>
                {tr('Xác thực mã OTP gửi về hòm thư Gmail của bạn', 'Verify the code sent to your Gmail inbox')}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            aria-label={tr('Đóng', 'Close')}
            style={{
              width: 32,
              height: 32,
              borderRadius: 8,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'transparent',
              border: 'none',
              color: 'var(--text-muted)',
              cursor: 'pointer',
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Content Body */}
        <div style={{ padding: '24px' }}>
          {error && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '10px 14px',
                borderRadius: 8,
                background: 'color-mix(in srgb, #EF4444 12%, var(--surface))',
                border: '1px solid color-mix(in srgb, #EF4444 35%, var(--border))',
                color: '#EF4444',
                fontSize: '0.82rem',
                fontWeight: 600,
                marginBottom: 16,
              }}
            >
              <AlertCircle size={16} />
              <span>{error}</span>
            </div>
          )}

          {/* STEP 1: Enter email */}
          {step === 'email' && (
            <form onSubmit={handleSendOtp} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div>
                <label htmlFor={`${inputId}-email`}
                  style={{
                    display: 'block',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    color: 'var(--text-2)',
                    marginBottom: 6,
                  }}
                >
                  {tr('Email tài khoản', 'Account email')}
                </label>
                <div style={{ position: 'relative' }}>
                  <Mail
                    size={16}
                    style={{
                      position: 'absolute',
                      left: 12,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: 'var(--text-muted)',
                    }}
                  />
                  <input
                    id={`${inputId}-email`}
                    type="email"
                    required
                    placeholder="name@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '10px 12px 10px 38px',
                      borderRadius: 10,
                      border: '1px solid var(--border)',
                      background: 'var(--surface)',
                      color: 'var(--text)',
                      fontSize: '0.88rem',
                      outline: 'none',
                    }}
                  />
                </div>
                <p style={{ fontSize: '0.74rem', color: 'var(--text-3)', margin: '6px 0 0' }}>
                  {tr('Mã xác thực gồm 6 chữ số sẽ được gửi đến email này (hiệu lực trong 5 phút).', 'A 6-digit verification code will be sent to this address. It expires in 5 minutes.')}
                </p>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                style={{
                  width: '100%',
                  padding: '11px',
                  borderRadius: 10,
                  background: 'var(--primary, #4F46E5)',
                  color: 'var(--on-primary, #FFFFFF)',
                  fontSize: '0.88rem',
                  fontWeight: 650,
                  border: 'none',
                  cursor: isLoading ? 'not-allowed' : 'pointer',
                  opacity: isLoading ? 0.7 : 1,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                }}
              >
                {isLoading ? tr('Đang gửi mã...', 'Sending code...') : tr('Gửi mã OTP qua Gmail', 'Send code via Gmail')}
                <ArrowRight size={16} />
              </button>
            </form>
          )}

          {/* STEP 2: Enter OTP & New Password */}
          {step === 'otp_and_reset' && (
            <form onSubmit={handleResetPassword} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 8,
                  background: 'var(--primary-bg, #EEF2FF)',
                  fontSize: '0.78rem',
                  color: 'var(--text-2)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <span>{tr('Mã đã gửi tới:', 'Code sent to:')}{' '}<strong>{email}</strong></span>
                <button
                  type="button"
                  onClick={handleResendOtp}
                  disabled={countdown > 0 || isLoading}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: countdown > 0 ? 'var(--text-muted)' : 'var(--primary, #4F46E5)',
                    fontSize: '0.76rem',
                    fontWeight: 600,
                    cursor: countdown > 0 ? 'default' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  <RefreshCw size={12} />
                  {countdown > 0 ? tr(`Gửi lại (${countdown}s)`, `Resend (${countdown}s)`) : tr('Gửi lại mã', 'Resend code')}
                </button>
              </div>

              <div>
                <label htmlFor={`${inputId}-otp`}
                  style={{
                    display: 'block',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    color: 'var(--text-2)',
                    marginBottom: 6,
                  }}
                >
                  {tr('Mã OTP 6 chữ số', '6-digit verification code')}
                </label>
                <input
                  id={`${inputId}-otp`}
                  type="text"
                  maxLength={6}
                  required
                  placeholder={tr('Nhập 6 số...', 'Enter 6 digits...')}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: 10,
                    border: '1px solid var(--border)',
                    background: 'var(--surface)',
                    color: 'var(--text)',
                    fontSize: '1.15rem',
                    fontWeight: 700,
                    letterSpacing: '4px',
                    textAlign: 'center',
                    outline: 'none',
                  }}
                />
              </div>

              <div>
                <label htmlFor={`${inputId}-password`}
                  style={{
                    display: 'block',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    color: 'var(--text-2)',
                    marginBottom: 6,
                  }}
                >
                  {tr('Mật khẩu mới', 'New password')}
                </label>
                <div style={{ position: 'relative' }}>
                  <Lock
                    size={16}
                    style={{
                      position: 'absolute',
                      left: 12,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: 'var(--text-muted)',
                    }}
                  />
                  <input
                    id={`${inputId}-password`}
                    type="password"
                    required
                    placeholder={tr('Tối thiểu 8 ký tự...', 'At least 8 characters...')}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '10px 12px 10px 38px',
                      borderRadius: 10,
                      border: '1px solid var(--border)',
                      background: 'var(--surface)',
                      color: 'var(--text)',
                      fontSize: '0.88rem',
                      outline: 'none',
                    }}
                  />
                </div>
              </div>

              <div>
                <label htmlFor={`${inputId}-confirm`}
                  style={{
                    display: 'block',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    color: 'var(--text-2)',
                    marginBottom: 6,
                  }}
                >
                  {tr('Xác nhận lại mật khẩu mới', 'Confirm new password')}
                </label>
                <div style={{ position: 'relative' }}>
                  <Lock
                    size={16}
                    style={{
                      position: 'absolute',
                      left: 12,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: 'var(--text-muted)',
                    }}
                  />
                  <input
                    id={`${inputId}-confirm`}
                    type="password"
                    required
                    placeholder={tr('Nhập lại mật khẩu mới...', 'Re-enter your new password...')}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '10px 12px 10px 38px',
                      borderRadius: 10,
                      border: '1px solid var(--border)',
                      background: 'var(--surface)',
                      color: 'var(--text)',
                      fontSize: '0.88rem',
                      outline: 'none',
                    }}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
                <button
                  type="button"
                  onClick={() => setStep('email')}
                  style={{
                    flex: 1,
                    padding: '10px',
                    borderRadius: 10,
                    background: 'transparent',
                    border: '1px solid var(--border)',
                    color: 'var(--text-2)',
                    fontSize: '0.84rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {tr('Quay lại', 'Back')}
                </button>
                <button
                  type="submit"
                  disabled={isLoading}
                  style={{
                    flex: 2,
                    padding: '10px',
                    borderRadius: 10,
                    background: 'var(--primary, #4F46E5)',
                    color: 'var(--on-primary, #FFFFFF)',
                    fontSize: '0.84rem',
                    fontWeight: 650,
                    border: 'none',
                    cursor: isLoading ? 'not-allowed' : 'pointer',
                    opacity: isLoading ? 0.7 : 1,
                  }}
                >
                  {isLoading ? tr('Đang cập nhật...', 'Updating...') : tr('Đặt lại mật khẩu', 'Reset password')}
                </button>
              </div>
            </form>
          )}

          {/* STEP 3: Success */}
          {step === 'success' && (
            <div style={{ textAlign: 'center', padding: '12px 0' }}>
              <div
                style={{
                  width: 52,
                  height: 52,
                  borderRadius: '50%',
                  background: 'color-mix(in srgb, #10B981 15%, var(--surface))',
                  color: '#10B981',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginBottom: 14,
                }}
              >
                <CheckCircle2 size={30} />
              </div>
              <h4 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text)', margin: '0 0 6px' }}>
                {tr('Đổi mật khẩu thành công!', 'Password changed successfully!')}
              </h4>
              <p style={{ fontSize: '0.84rem', color: 'var(--text-3)', margin: '0 0 20px', lineHeight: 1.5 }}>
                {tr('Mật khẩu mới của bạn đã được cập nhật an toàn. Bây giờ bạn có thể đăng nhập bằng mật khẩu mới.', 'Your password has been updated. You can now sign in with your new password.')}
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  if (onSuccessReturnToLogin) {
                    onSuccessReturnToLogin();
                  }
                }}
                style={{
                  width: '100%',
                  padding: '11px',
                  borderRadius: 10,
                  background: 'var(--primary, #4F46E5)',
                  color: 'var(--on-primary, #FFFFFF)',
                  fontSize: '0.88rem',
                  fontWeight: 650,
                  border: 'none',
                  cursor: 'pointer',
                }}
              >
                {tr('Đăng nhập ngay', 'Sign in')}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
