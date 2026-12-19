import { useLanguage } from '../i18n/LanguageContext';
import { authErrorFeedback, authFeedback, type AuthFeedback } from '../utils/authValidation';
import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import EyeLockIcon from './EyeLockIcon';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { authService } from '../services/authService';
import PrivacyCalloutFrame, { CalloutPlacement, CalloutArrowAlign } from './PrivacyCalloutFrame';
import { useModalAnimation } from '../hooks/useModalAnimation';
import GoogleAccountLinkModal from './GoogleAccountLinkModal';

interface PrivacyCalloutPopoverProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  title?: string;
  placement?: CalloutPlacement;
  arrowAlign?: CalloutArrowAlign;
  targetRect?: DOMRect | null;
  style?: React.CSSProperties;
}

export default function PrivacyCalloutPopover({
  isOpen,
  onClose,
  onSuccess,
  title = 'Vui lòng nhập mật khẩu để mở khóa toàn bộ lịch trình!',
  placement = 'bottom',
  arrowAlign = 'end',
  targetRect,
  style = {},
}: PrivacyCalloutPopoverProps) {
  const { isEnglish } = useLanguage();
  const tr = (vi: string, en: string) => isEnglish ? en : vi;
  // Translate the stock prompts passed by calendar/task callers; leave custom titles alone.
  const displayTitle = title === 'Vui lòng nhập mật khẩu để mở khóa lịch trình này!'
    ? tr(title, 'Enter your password to unlock this schedule.')
    : title === 'Vui lòng nhập mật khẩu để mở khóa toàn bộ lịch trình!'
      ? tr(title, 'Enter your password to unlock all schedules.')
      : title;
  const { shouldRender, isClosing } = useModalAnimation(isOpen, 180);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorFeedback, setError] = useState<AuthFeedback | null>(null);
  const error = errorFeedback?.();
  const [isLoading, setIsLoading] = useState(false);
  const [showGoogleSetup, setShowGoogleSetup] = useState(false);
  const [measuredHeight, setMeasuredHeight] = useState<number | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const isGoogleNoPassword = authService.needsPasswordSetupForPrivacyLock();
  const isUnlockDisabled = isLoading || isGoogleNoPassword;

  useEffect(() => {
    if (isOpen) {
      setPassword('');
      setError(null);
      setIsLoading(false);
      setShowPassword(false);
      setShowGoogleSetup(false);
      const timer = setTimeout(() => {
        if (inputRef.current) {
          inputRef.current.value = '';
          inputRef.current.focus();
        }
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || isClosing || showGoogleSetup) return;

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-google-link-modal="true"]')) {
        return;
      }
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onClose();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, isClosing, showGoogleSetup, onClose]);

  useLayoutEffect(() => {
    if (!shouldRender || !formRef.current) {
      setMeasuredHeight(null);
      return;
    }
    const measure = () => {
      if (!formRef.current) return;
      const nextHeight = Math.ceil(formRef.current.offsetHeight);
      if (nextHeight > 0) {
        setMeasuredHeight((prev) => (prev === nextHeight ? prev : nextHeight));
      }
    };
    measure();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (observer && formRef.current) {
      observer.observe(formRef.current);
    }
    return () => observer?.disconnect();
  }, [shouldRender, isGoogleNoPassword, error, displayTitle, placement]);

  if (!shouldRender) return null;

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (isLoading || isGoogleNoPassword) {
      return;
    }
    setError(null);

    const trimmed = (password || '').trim();
    if (!trimmed) {
      setError(() => authFeedback('Vui lòng nhập mật khẩu.', 'Please enter your password.'));
      inputRef.current?.focus();
      return;
    }

    try {
      setIsLoading(true);
      await authService.verifyPassword(trimmed);
      setIsLoading(false);
      onSuccess();
      onClose();
    } catch (err: any) {
      setIsLoading(false);
      setError(() => authErrorFeedback(err));
      inputRef.current?.focus();
    }
  };

  const width = isGoogleNoPassword ? 364 : 318;
  const fallbackHeight = (isGoogleNoPassword ? 196 : 154) + (error ? 22 : 0);
  const height = measuredHeight ?? fallbackHeight;

  let computedPlacement = placement;
  let computedArrowOffset: number | undefined = undefined;

  let posStyle: React.CSSProperties = {
    position: 'absolute',
    width: `${width}px`,
    height: `${height}px`,
    // Password callouts must sit above month/weekly task hover cards and shields.
    zIndex: 100100,
    filter: 'drop-shadow(0 16px 36px rgba(0, 0, 0, 0.5))',
    pointerEvents: isClosing ? 'none' : 'auto',
  };

  if (targetRect) {
    // Dynamic viewport-based positioning via Portal (không bao giờ bị scroll container hay header che khuất)
    const cardCenterX = targetRect.left + targetRect.width / 2;
    const edge = 12;
    const gap = 16;
    const roomAbove = targetRect.top - edge;
    const roomBelow = window.innerHeight - targetRect.bottom - edge;
    const canFitAbove = roomAbove >= height + gap;
    const canFitBelow = roomBelow >= height + gap;
    computedPlacement = canFitAbove && (!canFitBelow || roomAbove >= roomBelow) ? 'top' : 'bottom';
    const preferredTop = computedPlacement === 'bottom'
      ? targetRect.bottom + gap
      : targetRect.top - height - gap;
    const top = Math.max(edge, Math.min(preferredTop, window.innerHeight - height - edge));

    // Căn giữa theo card nhưng giữ an toàn trong màn hình (cách mép ít nhất 12px)
    let left = cardCenterX - width / 2;
    left = Math.max(edge, Math.min(window.innerWidth - width - edge, left));

    // Mũi tên trỏ chính xác vào tâm card
    computedArrowOffset = cardCenterX - left;

    posStyle = {
      ...posStyle,
      position: 'fixed',
      top: `${top}px`,
      left: `${left}px`,
    };
  } else {
    // Positioning relative to parent
    if (placement === 'bottom') {
      posStyle.top = 'calc(100% + 8px)';
    } else if (placement === 'left') {
      posStyle.right = 'calc(100% + 8px)';
      posStyle.top = '50%';
      posStyle.transform = 'translateY(-50%)';
    } else if (placement === 'right') {
      posStyle.left = 'calc(100% + 8px)';
      posStyle.top = '50%';
      posStyle.transform = 'translateY(-50%)';
    } else {
      // default 'top'
      posStyle.bottom = 'calc(100% + 8px)';
    }

    if (placement === 'top' || placement === 'bottom') {
      if (arrowAlign === 'start') {
        posStyle.left = '0px';
      } else if (arrowAlign === 'end') {
        posStyle.right = '0px';
      } else {
        posStyle.left = '50%';
        posStyle.transform = 'translateX(-50%)';
      }
    }
  }

  const contentPadding =
    computedPlacement === 'bottom'
      ? '21px 14px 12px 14px' // arrow at top
      : '12px 14px 21px 14px'; // arrow at bottom

  const content = (
    <div
      ref={containerRef}
      className="privacy-callout-popover"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      style={{
        ...posStyle,
        ...style,
      }}
    >
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: '100%',
          animation: isClosing
            ? 'privacyModalScaleDown 0.16s cubic-bezier(0.4, 0, 1, 1) forwards'
            : 'privacyModalScaleUp 0.18s cubic-bezier(0.16, 1.25, 0.3, 1) both',
        }}
      >
      <PrivacyCalloutFrame
        width={width}
        height={height}
        placement={computedPlacement}
        arrowAlign={arrowAlign}
        arrowOffset={computedArrowOffset}
        fill="#141B2D"
        stroke="rgba(255, 255, 255, 0.4)"
        strokeWidth={2}
      />

      {/* Popover Content */}
      <form
        ref={formRef}
        onSubmit={handleSubmit}
        autoComplete="off"
        style={{
          position: 'relative',
          zIndex: 2,
          padding: contentPadding,
          display: 'flex',
          flexDirection: 'column',
          boxSizing: 'border-box',
          gap: 7,
        }}
      >
        {/* Dummy inputs to absorb browser password autofill */}
        <input
          type="text"
          name="prevent_autofill_username"
          tabIndex={-1}
          autoComplete="off"
          style={{ position: 'absolute', opacity: 0, height: 0, width: 0, pointerEvents: 'none', border: 'none', padding: 0 }}
        />
        <input
          type="password"
          name="prevent_autofill_password"
          tabIndex={-1}
          autoComplete="new-password"
          style={{ position: 'absolute', opacity: 0, height: 0, width: 0, pointerEvents: 'none', border: 'none', padding: 0 }}
        />

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            fontSize: '0.8rem',
            fontWeight: 700,
            color: '#FFFFFF',
            lineHeight: 1.35,
          }}
        >
          <EyeLockIcon locked={true} size={15} color="#EF4444" />
          <span>{displayTitle}</span>
        </div>

        <div style={{ position: 'relative', width: '100%' }}>
          <input
            ref={inputRef}
            name="privacy_unlock_token_code"
            id="privacy_unlock_token_code"
            aria-label={tr('Mật khẩu tài khoản', 'Account password')}
            autoComplete="new-password"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck="false"
            data-lpignore="true"
            data-1p-ignore="true"
            data-form-type="other"
            type={showPassword ? 'text' : 'password'}
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              if (error) setError(null);
            }}
            placeholder={tr('Nhập mật khẩu tài khoản...', 'Enter your account password...')}
            disabled={isLoading}
            style={{
              width: '100%',
              boxSizing: 'border-box',
              padding: '8px 32px 8px 11px',
              borderRadius: 8,
              border: error ? '1.5px solid #EF4444' : '1px solid rgba(255, 255, 255, 0.18)',
              background: 'rgba(11, 15, 25, 0.85)',
              color: '#FFFFFF',
              fontSize: '0.82rem',
              outline: 'none',
            }}
            onFocus={(e) => {
              if (!error) e.target.style.borderColor = 'var(--primary, #6C5CE7)';
            }}
            onBlur={(e) => {
              if (!error) e.target.style.borderColor = 'rgba(255, 255, 255, 0.18)';
            }}
          />
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            aria-label={showPassword ? tr('Ẩn mật khẩu', 'Hide password') : tr('Hiện mật khẩu', 'Show password')}
            tabIndex={-1}
            style={{
              position: 'absolute',
              right: 6,
              top: '50%',
              transform: 'translateY(-50%)',
              background: 'transparent',
              border: 'none',
              padding: 4,
              color: '#94A3B8',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
          </button>
        </div>

        {error && (
          <div style={{ color: '#EF4444', fontSize: '0.72rem', fontWeight: 600, lineHeight: 1.2 }}>
            {error}
          </div>
        )}

        {isGoogleNoPassword && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setShowGoogleSetup(true);
            }}
            style={{
              background: 'rgba(108, 92, 231, 0.16)',
              border: '1px solid rgba(108, 92, 231, 0.45)',
              color: '#C4B5FD',
              fontSize: '0.72rem',
              fontWeight: 600,
              lineHeight: 1.4,
              borderRadius: 6,
              padding: '6px 10px',
              cursor: 'pointer',
              textAlign: 'center',
            }}
          >
            {tr('Tài khoản Google của bạn chưa liên kết với tài khoản SmartTask. Vui lòng tạo tài khoản SmartTask để có thể khóa lịch trình!', 'Your Google account isn’t linked to a SmartTask account. Create a SmartTask account to lock schedules.')}
          </button>
        )}

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6, marginTop: 2 }}>
          <button
            type="button"
            onClick={onClose}
            disabled={isLoading}
            style={{
              padding: '5px 14px',
              borderRadius: 6,
              border: '1px solid rgba(255, 255, 255, 0.18)',
              background: 'rgba(255, 255, 255, 0.06)',
              color: '#CBD5E1',
              fontSize: '0.76rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {tr('Hủy', 'Cancel')}
          </button>
          <button
            type="submit"
            disabled={isUnlockDisabled}
            title={isGoogleNoPassword ? tr('Vui lòng tạo tài khoản SmartTask trước khi mở khóa', 'Create a SmartTask account before unlocking') : undefined}
            style={{
              padding: '5px 15px',
              borderRadius: 6,
              border: isGoogleNoPassword ? '1px solid rgba(255, 255, 255, 0.12)' : 'none',
              background: isGoogleNoPassword ? 'rgba(148, 163, 184, 0.18)' : 'var(--primary, #6C5CE7)',
              color: isGoogleNoPassword ? 'rgba(203, 213, 225, 0.45)' : '#FFFFFF',
              fontSize: '0.76rem',
              fontWeight: 600,
              cursor: isUnlockDisabled ? 'not-allowed' : 'pointer',
              opacity: isGoogleNoPassword ? 0.65 : isLoading ? 0.75 : 1,
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              boxShadow: isUnlockDisabled ? 'none' : '0 2px 6px rgba(108, 92, 231, 0.3)',
            }}
          >
            {isLoading ? <Loader2 size={12} className="spin-animate" /> : tr('Mở khóa', 'Unlock')}
          </button>
        </div>
      </form>
      <GoogleAccountLinkModal
        isOpen={showGoogleSetup}
        onClose={() => setShowGoogleSetup(false)}
        onSuccess={() => {
          setShowGoogleSetup(false);
          onSuccess();
          onClose();
        }}
      />
      </div>
    </div>
  );

  if (targetRect && typeof document !== 'undefined') {
    return createPortal(content, document.body);
  }

  return content;
}
