import { useLanguage } from '../i18n/LanguageContext';
import { authErrorFeedback, authFeedback, authText, type AuthFeedback } from '../utils/authValidation';
import React, { useState, useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { KeyRound, X, Eye, EyeOff, Loader2, ShieldCheck } from 'lucide-react';
import { authService, AuthResponse } from '../services/authService';
import { validatePassword } from '../utils/authValidation';
import { useModalAnimation } from '../hooks/useModalAnimation';

interface GoogleAccountLinkModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (updatedUser: AuthResponse) => void | Promise<void>;
  purposeMessage?: string;
}

export default function GoogleAccountLinkModal({
  isOpen,
  onClose,
  onSuccess,
  purposeMessage,
}: GoogleAccountLinkModalProps) {
  const { isEnglish } = useLanguage();
  const inputId = useId();
  const tr = (vi: string, en: string) => isEnglish ? en : vi;
  const { shouldRender, isClosing } = useModalAnimation(isOpen, 200);
  const currentUser = authService.getCurrentUser();

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [errorFeedback, setError] = useState<AuthFeedback | null>(null);
  const error = errorFeedback?.();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const backdropMouseDownRef = useRef(false);

  useEffect(() => {
    if (isOpen) {
      setPassword('');
      setConfirmPassword('');
      setShowPassword(false);
      setShowConfirm(false);
      setError(null);
      setIsSubmitting(false);
      backdropMouseDownRef.current = false;
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  if (!shouldRender || typeof document === 'undefined') return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setError(null);

    if (password.length < 8) {
      setError(() => authFeedback('Mật khẩu phải có từ 8 đến 50 ký tự.', 'Your password must be 8 to 50 characters long.'));
      return;
    }

    const passCheck = validatePassword(password);
    if (!passCheck.isValid) {
      setError(() => () => passCheck.message || authText('Mật khẩu phải có từ 8 đến 50 ký tự.', 'Your password must be 8 to 50 characters long.'));
      return;
    }

    if (password !== confirmPassword) {
      setError(() => authFeedback('Xác nhận mật khẩu không khớp.', 'The passwords do not match.'));
      return;
    }

    const user = authService.getCurrentUser();
    const rawName = (user?.fullName || user?.email?.split('@')[0] || 'Google User').trim();
    const googleUsername = rawName.length >= 2 ? rawName.slice(0, 100) : 'Google User';

    setIsSubmitting(true);
    try {
      const updatedUser = await authService.setPassword({
        username: googleUsername,
        newPassword: password,
      });
      await onSuccess(updatedUser);
    } catch (err: any) {
      setError(() => authErrorFeedback(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div
      className={`password-modal-backdrop${isClosing ? ' is-closing' : ''}`}
      data-google-link-modal="true"
      style={{
        zIndex: 100250,
      }}
      onMouseDown={(e) => {
        e.stopPropagation();
        backdropMouseDownRef.current = e.target === e.currentTarget;
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
      }}
      onClick={(e) => {
        e.stopPropagation();
        const startedOnBackdrop = backdropMouseDownRef.current;
        backdropMouseDownRef.current = false;
        if (startedOnBackdrop && e.target === e.currentTarget && !isSubmitting) {
          onClose();
        }
      }}
    >
      <div
        className={`password-modal${isClosing ? ' is-closing' : ''}`}
        onMouseDown={(e) => {
          e.stopPropagation();
          backdropMouseDownRef.current = false;
        }}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 440, width: '100%' }}
      >
        <div className="password-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <KeyRound size={18} style={{ color: 'var(--primary)' }} />
            <h3 style={{ fontSize: '1.02rem', fontWeight: 700, margin: 0 }}>
              {tr('Tạo tài khoản SmartTask liên kết Google', 'Create a SmartTask account linked to Google')}
            </h3>
          </div>
          <button
            type="button"
            className="close-btn"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label={tr('Đóng', 'Close')}
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div style={{ padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div
              style={{
                fontSize: '0.82rem',
                color: 'var(--text-2)',
                lineHeight: 1.5,
                background: 'var(--primary-bg)',
                padding: '10px 12px',
                borderRadius: 10,
                border: '1px solid color-mix(in srgb, var(--primary) 24%, transparent)',
                display: 'flex',
                alignItems: 'flex-start',
                gap: 8,
              }}
            >
              <ShieldCheck size={16} style={{ color: 'var(--primary)', flexShrink: 0, marginTop: 2 }} />
              <span>{purposeMessage ?? tr('Bạn đang đăng nhập bằng Google nên chưa có mật khẩu SmartTask để khóa và mở khóa lịch trình riêng tư. Hãy tạo mật khẩu liên kết với tài khoản Google này để tiếp tục.', 'You signed in with Google and don’t yet have a SmartTask password to lock or unlock private schedules. Create a password linked to this Google account to continue.')}</span>
            </div>

            {error && <div className="password-alert error">{error}</div>}

            <div className="form-group">
              <label htmlFor={`${inputId}-email`} className="form-label">{tr('Email Google đang liên kết - sẽ dùng để tạo tài khoản SmartTask!', 'Linked Google email (used to create your SmartTask account)')}</label>
              <input
                id={`${inputId}-email`}
                type="text"
                className="form-input"
                value={currentUser?.email || ''}
                disabled
                style={{ opacity: 0.72, cursor: 'not-allowed', background: 'var(--border-light)' }}
              />
            </div>

            <div className="form-group">
              <label htmlFor={`${inputId}-password`} className="form-label">{tr('Mật khẩu SmartTask * (từ 8 đến 50 ký tự)', 'SmartTask password * (8 to 50 characters)')}</label>
              <div style={{ position: 'relative' }}>
                <input
                  id={`${inputId}-password`}
                  type={showPassword ? 'text' : 'password'}
                  className="form-input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={tr('Tạo mật khẩu dùng để khóa/mở lịch trình', 'Create a password to lock or unlock your schedule')}
                  maxLength={50}
                  autoFocus
                  disabled={isSubmitting}
                  required
                  style={{ paddingRight: 36 }}
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? tr('Ẩn mật khẩu', 'Hide password') : tr('Hiện mật khẩu', 'Show password')}
                  style={{
                    position: 'absolute',
                    right: 8,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-muted)',
                    cursor: 'pointer',
                    padding: 4,
                    display: 'flex',
                  }}
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            <div className="form-group">
              <label htmlFor={`${inputId}-confirm`} className="form-label">{tr('Xác nhận mật khẩu *', 'Confirm password *')}</label>
              <div style={{ position: 'relative' }}>
                <input
                  id={`${inputId}-confirm`}
                  type={showConfirm ? 'text' : 'password'}
                  className="form-input"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder={tr('Nhập lại mật khẩu', 'Re-enter your password')}
                  maxLength={50}
                  disabled={isSubmitting}
                  required
                  style={{ paddingRight: 36 }}
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowConfirm((prev) => !prev)}
                  aria-label={showConfirm ? tr('Ẩn mật khẩu', 'Hide password') : tr('Hiện mật khẩu', 'Show password')}
                  style={{
                    position: 'absolute',
                    right: 8,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-muted)',
                    cursor: 'pointer',
                    padding: 4,
                    display: 'flex',
                  }}
                >
                  {showConfirm ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>
          </div>

          <div className="password-modal-footer">
            <button
              type="button"
              className="btn-secondary"
              disabled={isSubmitting}
              onClick={onClose}
            >
              {tr('Hủy', 'Cancel')}
            </button>
            <button
              type="submit"
              className="btn-primary-save"
              disabled={isSubmitting}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              {isSubmitting && <Loader2 size={14} className="animate-spin" />}
              <span>{isSubmitting ? tr('Đang liên kết...', 'Linking...') : tr('Tạo tài khoản & Tiếp tục', 'Create account and continue')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
