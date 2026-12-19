import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { createPortal } from 'react-dom';
import { Clock } from 'lucide-react';
import { useModalAnimation } from '../hooks/useModalAnimation';
import { timeToMinutes } from '../utils/timeRange';

interface Time24InputProps {
  value: string; // "HH:mm" (24h)
  onChange: (val: string) => void;
  id?: string;
  name?: string;
  disabled?: boolean;
  align?: 'left' | 'right' | 'auto';
  style?: React.CSSProperties;
  className?: string;
  /** Ràng buộc chặt: giá trị chọn phải lớn hơn minTime (VD: truyền startTime vào ô endTime) */
  minTime?: string;
  /** Ràng buộc chặt: giá trị chọn phải nhỏ hơn maxTime */
  maxTime?: string;
}

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES = ['00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55'];

export default function Time24Input({
  value,
  onChange,
  id,
  name,
  disabled = false,
  align = 'left',
  style = {},
  className = '',
  minTime,
  maxTime,
}: Time24InputProps) {
  const { isEnglish } = useLanguage();
  const tr = (vi: string, en: string) => isEnglish ? en : vi;
  const [isOpen, setIsOpen] = useState(false);
  const { shouldRender, isClosing } = useModalAnimation(isOpen, 170);
  const [textValue, setTextValue] = useState(value || '09:00');
  const [popoverCoords, setPopoverCoords] = useState<{ top: number; left: number; openUp: boolean }>({
    top: 0,
    left: 0,
    openUp: false,
  });
  const containerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const hoursColRef = useRef<HTMLDivElement>(null);
  const minutesColRef = useRef<HTMLDivElement>(null);
  const hoverCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const updatePopoverPosition = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const popWidth = 215;
    const popHeight = 252;
    const margin = 8;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < popHeight + 12 && rect.top > spaceBelow;
    const top = openUp
      ? Math.max(margin, rect.top - popHeight - 6)
      : Math.min(window.innerHeight - popHeight - margin, rect.bottom + 5);
    let left = align === 'right' ? rect.right - popWidth : rect.left;
    left = Math.max(margin, Math.min(window.innerWidth - popWidth - margin, left));
    setPopoverCoords({ top, left, openUp });
  }, [align]);

  useEffect(() => () => {
    if (hoverCloseTimerRef.current) clearTimeout(hoverCloseTimerRef.current);
  }, []);

  // Sync prop value
  useEffect(() => {
    if (value) {
      setTextValue(value);
    }
  }, [value]);

  // Reposition portaled popover while open
  useEffect(() => {
    if (!isOpen) return;
    updatePopoverPosition();
    const onViewportChange = () => updatePopoverPosition();
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [isOpen, updatePopoverPosition]);

  // Handle click outside to close popover
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!popoverRef.current || !popoverRef.current.contains(target))
      ) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  // Scroll active hour/minute into view when opening
  useEffect(() => {
    if (isOpen) {
      const parts = (value || textValue || '09:00').split(':');
      const curHour = parts[0] || '09';
      const curMin = parts[1] || '00';

      const timer = setTimeout(() => {
        if (hoursColRef.current) {
          const activeHourEl = hoursColRef.current.querySelector(`[data-hour="${curHour}"]`) as HTMLElement;
          if (activeHourEl) {
            hoursColRef.current.scrollTop = activeHourEl.offsetTop - hoursColRef.current.offsetTop - 40;
          }
        }
        if (minutesColRef.current) {
          const activeMinEl = minutesColRef.current.querySelector(`[data-min="${curMin}"]`) as HTMLElement;
          if (activeMinEl) {
            minutesColRef.current.scrollTop = activeMinEl.offsetTop - minutesColRef.current.offsetTop - 40;
          }
        }
      }, 30);
      return () => clearTimeout(timer);
    }
  }, [isOpen, value, textValue]);

  const currentHour = (textValue || '09:00').split(':')[0] || '09';
  const currentMinute = (textValue || '09:00').split(':')[1] || '00';

  const minMins = timeToMinutes(minTime);
  const maxMins = timeToMinutes(maxTime);

  const isCandidateValid = (hh: string, mm: string): boolean => {
    const mins = parseInt(hh, 10) * 60 + parseInt(mm, 10);
    if (minMins >= 0 && mins <= minMins) return false;
    if (maxMins >= 0 && mins >= maxMins) return false;
    return true;
  };

  const isHourDisabled = (hh: string): boolean => {
    return !MINUTES.some((mm) => isCandidateValid(hh, mm));
  };

  const handleSelectHour = (h: string) => {
    if (isHourDisabled(h)) return;
    let nextMin = currentMinute;
    if (!isCandidateValid(h, nextMin)) {
      const firstValidMin = MINUTES.find((mm) => isCandidateValid(h, mm));
      if (!firstValidMin) return;
      nextMin = firstValidMin;
    }
    const nextVal = `${h}:${nextMin}`;
    setTextValue(nextVal);
    onChange(nextVal);
  };

  const handleSelectMinute = (m: string) => {
    if (!isCandidateValid(currentHour, m)) return;
    const nextVal = `${currentHour}:${m}`;
    setTextValue(nextVal);
    onChange(nextVal);
    setIsOpen(false);
  };

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let raw = e.target.value.replace(/[^0-9:]/g, '');
    if (raw.length > 5) raw = raw.slice(0, 5);
    setTextValue(raw);

    // Auto-colon if user types 2 digits
    if (raw.length === 2 && !raw.includes(':') && e.target.value.length > textValue.length) {
      raw = raw + ':';
      setTextValue(raw);
    }

    // If matches complete HH:mm
    if (/^([01]\d|2[0-3]):[0-5]\d$/.test(raw)) {
      onChange(raw);
    }
  };

  const handleBlur = () => {
    // Sanitize on blur
    const raw = textValue.trim();
    if (!raw) {
      setTextValue(value || '09:00');
      return;
    }

    if (/^([01]\d|2[0-3]):[0-5]\d$/.test(raw)) {
      onChange(raw);
      return;
    }

    // Try parsing single number e.g. "9" -> "09:00", "14" -> "14:00"
    const num = parseInt(raw.replace(':', ''), 10);
    if (!isNaN(num)) {
      if (raw.length <= 2 && num >= 0 && num <= 23) {
        const formatted = `${String(num).padStart(2, '0')}:00`;
        setTextValue(formatted);
        onChange(formatted);
        return;
      } else if (raw.length === 3 || raw.length === 4) {
        const digits = raw.replace(':', '').padStart(4, '0');
        const h = Math.min(23, parseInt(digits.slice(0, 2), 10));
        const m = Math.min(59, parseInt(digits.slice(2, 4), 10));
        const formatted = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
        setTextValue(formatted);
        onChange(formatted);
        return;
      }
    }

    // Fallback to previous valid value
    setTextValue(value || '09:00');
  };

  return (
    <div
      ref={containerRef}
      className={`time24-input-container ${className}`}
      onMouseEnter={() => {
        if (hoverCloseTimerRef.current) clearTimeout(hoverCloseTimerRef.current);
        if (!disabled) {
          updatePopoverPosition();
          setIsOpen(true);
        }
      }}
      onMouseLeave={() => {
        if (hoverCloseTimerRef.current) clearTimeout(hoverCloseTimerRef.current);
        hoverCloseTimerRef.current = setTimeout(() => setIsOpen(false), 220);
      }}
      style={{
        position: 'relative',
        display: 'inline-block',
        width: '100%',
        boxSizing: 'border-box',
      }}
    >
      <div style={{ position: 'relative', width: '100%', display: 'flex', alignItems: 'center' }}>
        <input
          type="text"
          id={id}
          name={name}
          disabled={disabled}
          value={textValue}
          onChange={handleTextChange}
          onBlur={handleBlur}
          onFocus={() => {
            updatePopoverPosition();
            setIsOpen(true);
          }}
          title={tr('Nhập giờ theo định dạng 24 giờ (HH:mm)', 'Enter time in 24-hour format (HH:mm)')}
          placeholder="HH:mm"
          maxLength={5}
          autoComplete="off"
          style={{
            width: '100%',
            height: 36,
            padding: '6px 28px 6px 10px',
            border: '1px solid var(--border)',
            borderRadius: 8,
            fontSize: '0.84rem',
            fontWeight: 600,
            background: 'var(--surface)',
            color: 'var(--text)',
            outline: 'none',
            boxSizing: 'border-box',
            fontFamily: 'inherit',
            letterSpacing: '0.5px',
            cursor: 'pointer',
            ...style,
          }}
        />
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled}
          onClick={() => {
            updatePopoverPosition();
            setIsOpen(true);
          }}
          style={{
            position: 'absolute',
            right: 7,
            top: '50%',
            transform: 'translateY(-50%)',
            background: 'none',
            border: 'none',
            padding: 3,
            cursor: 'pointer',
            color: 'var(--text-muted)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: 4,
            transition: 'color 0.15s ease, transform 0.15s ease',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.color = 'var(--primary, #6C5CE7)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.color = 'var(--text-muted)';
          }}
          title={tr('Chọn giờ', 'Choose time')}
          aria-label={tr('Chọn giờ', 'Choose time')}
          aria-expanded={isOpen}
        >
          <Clock size={15} />
        </button>
      </div>

      {/* 24-Hour Picker Dropdown Popover (Portaled to body to never clip inside modals) */}
      {shouldRender && !disabled && typeof document !== 'undefined' && createPortal(
        <div
          ref={popoverRef}
          className="time24-dropdown-popover"
          onMouseEnter={() => {
            if (hoverCloseTimerRef.current) clearTimeout(hoverCloseTimerRef.current);
          }}
          onMouseLeave={() => {
            if (hoverCloseTimerRef.current) clearTimeout(hoverCloseTimerRef.current);
            hoverCloseTimerRef.current = setTimeout(() => setIsOpen(false), 220);
          }}
          style={{
            position: 'fixed',
            top: popoverCoords.top,
            left: popoverCoords.left,
            width: 215,
            background: 'var(--surface, #FFFFFF)',
            border: '1px solid var(--border)',
            borderRadius: 12,
            boxShadow: '0 14px 32px -4px rgba(0, 0, 0, 0.42), 0 6px 14px rgba(0, 0, 0, 0.2)',
            zIndex: 999999,
            padding: 8,
            boxSizing: 'border-box',
            animation: isClosing
              ? (popoverCoords.openUp
                ? 'hoverSelectFadeOutDown 0.15s cubic-bezier(0.4, 0, 1, 1) forwards'
                : 'dropdownFadeOut 0.15s cubic-bezier(0.4, 0, 1, 1) forwards')
              : (popoverCoords.openUp
                ? 'dropdownSpringUp 0.18s cubic-bezier(0.16, 1.15, 0.3, 1) both'
                : 'dropdownSpringDown 0.18s cubic-bezier(0.16, 1.15, 0.3, 1) both'),
            pointerEvents: isClosing ? 'none' : 'auto',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '2px 8px 6px 8px',
              borderBottom: '1px solid var(--border-light)',
              marginBottom: 6,
              fontSize: '0.74rem',
              fontWeight: 700,
              color: 'var(--text-muted)',
            }}
          >
            <span>{tr('GIỜ', 'HOURS')}</span>
            <span>{tr('PHÚT', 'MINUTES')}</span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, height: 165 }}>
            {/* Hours Column (00 giờ to 23 giờ) */}
            <div
              ref={hoursColRef}
              style={{
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: 2,
                paddingRight: 2,
              }}
            >
              {HOURS.map((h) => {
                const isSelected = h === currentHour;
                const hourBlocked = isHourDisabled(h);
                return (
                  <button
                    key={h}
                    type="button"
                    data-hour={h}
                    disabled={hourBlocked}
                    onClick={() => handleSelectHour(h)}
                    style={{
                      padding: '5px 6px',
                      borderRadius: 6,
                      border: 'none',
                      background: isSelected ? 'var(--primary, #6C5CE7)' : 'transparent',
                      color: isSelected ? 'var(--on-primary)' : 'var(--text)',
                      fontSize: '0.78rem',
                      fontWeight: isSelected ? 700 : 500,
                      cursor: hourBlocked ? 'not-allowed' : 'pointer',
                      opacity: hourBlocked ? 0.3 : 1,
                      textAlign: 'center',
                      transition: 'all 0.12s ease',
                      whiteSpace: 'nowrap',
                    }}
                    onMouseEnter={(e) => {
                      if (!isSelected && !hourBlocked) {
                        e.currentTarget.style.background = 'var(--border-light)';
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (!isSelected) {
                        e.currentTarget.style.background = 'transparent';
                      }
                    }}
                  >
                    {tr(`${h} giờ`, `${h} h`)}
                  </button>
                );
              })}
            </div>

            {/* Minutes Column (00 phút, 05 phút, ..., 55 phút) */}
            <div
              ref={minutesColRef}
              style={{
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: 2,
                paddingRight: 2,
              }}
            >
              {MINUTES.map((m) => {
                const isSelected = m === currentMinute;
                const minBlocked = !isCandidateValid(currentHour, m);
                return (
                  <button
                    key={m}
                    type="button"
                    data-min={m}
                    disabled={minBlocked}
                    onClick={() => handleSelectMinute(m)}
                    style={{
                      padding: '5px 6px',
                      borderRadius: 6,
                      border: 'none',
                      background: isSelected ? 'var(--primary, #6C5CE7)' : 'transparent',
                      color: isSelected ? 'var(--on-primary)' : 'var(--text)',
                      fontSize: '0.78rem',
                      fontWeight: isSelected ? 700 : 500,
                      cursor: minBlocked ? 'not-allowed' : 'pointer',
                      opacity: minBlocked ? 0.3 : 1,
                      textAlign: 'center',
                      transition: 'all 0.12s ease',
                      whiteSpace: 'nowrap',
                    }}
                    onMouseEnter={(e) => {
                      if (!isSelected && !minBlocked) {
                        e.currentTarget.style.background = 'var(--border-light)';
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (!isSelected) {
                        e.currentTarget.style.background = 'transparent';
                      }
                    }}
                  >
                    {tr(`${m} phút`, `${m} min`)}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            style={{
              borderTop: '1px solid var(--border-light)',
              marginTop: 6,
              paddingTop: 6,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
              {tr('Đang chọn:', 'Selected:')} <strong style={{ color: 'var(--primary, #6C5CE7)' }}>{currentHour}:{currentMinute}</strong>
            </span>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              style={{
                padding: '3px 8px',
                borderRadius: 4,
                border: 'none',
                background: 'var(--border-light)',
                color: 'var(--text)',
                fontSize: '0.72rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {tr('Xong', 'Done')}
            </button>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
