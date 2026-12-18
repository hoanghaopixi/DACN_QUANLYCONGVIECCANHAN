import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useLanguage } from '../i18n/LanguageContext';
import { localizeBuiltInCategory } from '../i18n/locale';
import { X, Plus, Trash2, RotateCcw, Clock, Check, Loader2, Sparkles } from 'lucide-react';
import { aiService, KhungGioItemDto } from '../services/aiService';
import { categoryService } from '../services/categoryService';
import { Category } from '../types';
import { addMinutesClamped, clampStartTime, ensureValidEndTime, isValidTimeRange } from '../utils/timeRange';
import { useModalAnimation } from '../hooks/useModalAnimation';
import Time24Input from './Time24Input';
import HoverSelect from './HoverSelect';
import ConfirmModal from './ConfirmModal';
import { formatApiErrorMessage } from '../utils/apiErrorHandler';

type UiMessage = { render: (tr: (vi: string, en: string) => string, isEnglish: boolean) => string };

interface KhungGioModalProps {
  isOpen: boolean;
  onClose: () => void;
  onShowToast?: (message: string) => void;
}

export const KhungGioModal: React.FC<KhungGioModalProps> = ({ isOpen, onClose, onShowToast }) => {
  const { isEnglish } = useLanguage();
  const tr = (vi: string, en: string) => isEnglish ? en : vi;
  const isEnglishRef = useRef(isEnglish);
  isEnglishRef.current = isEnglish;
  const trCurrent = (vi: string, en: string) => isEnglishRef.current ? en : vi;
  const { shouldRender, isClosing } = useModalAnimation(isOpen, 200);
  const [slots, setSlots] = useState<KhungGioItemDto[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<UiMessage | null>(null);
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);

  const normalizeCategoryName = (val?: string) => {
    if (!val) return 'Học tập';
    if (val === 'HOC_TAP') return 'Học tập';
    if (val === 'CONG_VIEC') return 'Công việc';
    if (val === 'SUC_KHOE') return 'Sức khỏe';
    if (val === 'GIAI_TRI') return 'Giải trí';
    return val;
  };

  useEffect(() => {
    if (isOpen) {
      loadSlotsAndCategories();
    }
  }, [isOpen]);

  const loadSlotsAndCategories = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [data, cats] = await Promise.all([
        aiService.getTimeSlots(),
        categoryService.getCategories(),
      ]);
      const normalized = data.map((s) => ({
        ...s,
        slotType: normalizeCategoryName(s.slotType),
      }));
      setSlots(normalized);
      setCategories(cats);
    } catch (err: any) {
      setError({ render: (_tr, english) => english
        ? formatApiErrorMessage(err, 'Could not load fixed time slots.')
        : err?.response?.data?.message || 'Không thể tải danh sách khung giờ.' });
    } finally {
      setIsLoading(false);
    }
  };

  const handleSave = async () => {
    if (isSaving) return;
    if (slots.length === 0) {
      setError({ render: (tr) => tr('Cần có ít nhất 1 khung giờ trước khi lưu cấu hình.', "Add at least one time slot before saving.") });
      return;
    }
    if (slots.length > 30) {
      setError({ render: (tr) => tr('Số lượng khung giờ cố định không được vượt quá 30.', "You can save up to 30 fixed time slots.") });
      return;
    }
    for (const s of slots) {
      if (!s.slotName || !s.slotName.trim() || s.slotName.trim().length > 100) {
        setError({ render: (tr) => tr('Tên khung giờ phải từ 1 đến 100 ký tự.', "Time slot names must be 1–100 characters long.") });
        return;
      }
      if ((s.note || '').trim().length > 500) {
        setError({ render: (tr) => tr('Ghi chú khung giờ không được vượt quá 500 ký tự.', "Time slot notes cannot exceed 500 characters.") });
        return;
      }
      if (!isValidTimeRange(s.startTime, s.endTime)) {
        setError({ render: (tr) => tr(`Khung giờ "${s.slotName || 'Chưa đặt tên'}" có giờ kết thúc phải lớn hơn giờ bắt đầu.`, `The end time for "${s.slotName || 'Untitled'}" must be after its start time.`) });
        return;
      }
    }
    setIsSaving(true);
    setError(null);
    try {
      const normalizedPayload = slots.map((s, i) => ({
        ...s,
        slotName: s.slotName.trim(),
        note: (s.note || '').trim(),
        orderIndex: i + 1,
      }));
      const updated = await aiService.updateTimeSlots(normalizedPayload);
      const normalized = updated.map((s) => ({
        ...s,
        slotType: normalizeCategoryName(s.slotType),
      }));
      setSlots(normalized);
      onShowToast?.(trCurrent('Đã lưu cấu hình khung giờ thành công!', "Fixed time slots saved!"));
      onClose();
    } catch (err: any) {
      setError({ render: (_tr, english) => english
        ? formatApiErrorMessage(err, 'Could not save fixed time slots.')
        : err?.response?.data?.message || 'Không thể lưu khung giờ.' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleReset = async () => {
    setIsSaving(true);
    setError(null);
    try {
      const reset = await aiService.resetTimeSlots();
      const normalized = reset.map((s) => ({
        ...s,
        slotType: normalizeCategoryName(s.slotType),
      }));
      setSlots(normalized);
      setIsResetConfirmOpen(false);
      onShowToast?.(trCurrent('Đã khôi phục khung giờ về mặc định.', "Default time slots restored."));
    } catch (err: any) {
      setError({ render: (_tr, english) => english
        ? formatApiErrorMessage(err, 'Could not restore the default time slots.')
        : err?.response?.data?.message || 'Không thể khôi phục mặc định.' });
    } finally {
      setIsSaving(false);
    }
  };

  const updateSlot = (index: number, field: keyof KhungGioItemDto, value: any) => {
    setError(null);
    setSlots((prev) => {
      const clone = [...prev];
      const current = clone[index];
      if (!current) return prev;
      if (field === 'startTime') {
        const safeStart = clampStartTime(String(value));
        const safeEnd = ensureValidEndTime(safeStart, current.endTime, 50);
        clone[index] = { ...current, startTime: safeStart, endTime: safeEnd };
      } else if (field === 'endTime') {
        if (!isValidTimeRange(current.startTime, String(value))) {
          setError({ render: (tr) => tr('Giờ kết thúc phải lớn hơn giờ bắt đầu.', "End time must be after start time.") });
          return prev;
        }
        clone[index] = { ...current, endTime: String(value) };
      } else {
        clone[index] = { ...current, [field]: value };
      }
      return clone;
    });
  };

  const addSlot = () => {
    if (slots.length >= 30) {
      setError({ render: (tr) => tr('Tối đa 30 khung giờ cố định.', "You can add up to 30 fixed time slots.") });
      return;
    }
    const nextOrder = slots.length + 1;
    let fallbackStart = '07:30';
    let fallbackEnd = '08:20';
    if (slots.length > 0) {
      const last = slots[slots.length - 1];
      fallbackStart = clampStartTime(last.endTime || '12:00');
      fallbackEnd = addMinutesClamped(fallbackStart, 50);
    }
    const defaultCat = categories[0]?.name || 'Học tập';
    setSlots((prev) => [
      ...prev,
      {
        slotName: tr(`Khung giờ ${nextOrder}`, `Time slot ${nextOrder}`),
        orderIndex: nextOrder,
        startTime: fallbackStart,
        endTime: fallbackEnd,
        note: '',
        slotType: defaultCat,
        isActive: true,
      },
    ]);
  };

  const removeSlot = (index: number) => {
    setSlots((prev) => prev.filter((_, i) => i !== index));
  };

  if (!shouldRender || typeof document === 'undefined') return null;

  return createPortal(
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.65)',
        backdropFilter: 'blur(5px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 99999,
        padding: 16,
        animation: isClosing
          ? 'modalBackdropFadeOut 0.18s ease-in forwards'
          : 'modalBackdropFadeIn 0.2s ease-out both',
        pointerEvents: isClosing ? 'none' : 'auto',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="ai-modal-content kg-modal-shell"
        role="dialog"
        aria-modal="true"
        aria-label={tr('Cấu hình khung giờ cố định (KhungGio)', 'Fixed time slot settings')}
        style={{
          background: 'var(--surface)',
          color: 'var(--text)',
          borderRadius: 16,
          boxShadow: 'var(--shadow-lg)',
          width: '100%',
          maxWidth: 880,
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          border: '1px solid var(--border)',
          overflow: 'hidden',
          animation: isClosing
            ? 'modalSlideDown 0.18s cubic-bezier(0.4, 0, 1, 1) forwards'
            : 'modalSlideUp 0.22s cubic-bezier(0.16, 1, 0.3, 1) both',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid var(--border-light)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'var(--bg)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                background: 'var(--primary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--on-primary)',
                flexShrink: 0,
              }}
            >
              <Clock size={18} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: 'var(--text)' }}>
                {tr("Cấu hình khung giờ cố định (KhungGio)", "Fixed time slot settings")}
              </h3>
              <p style={{ margin: '2px 0 0', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                {tr("Đồng bộ tự động trên mọi thiết bị. Cột ghi chú giúp AI nhận diện lịch phù hợp", "Time slots sync across devices. Notes help AI match entries to the right slot.")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr("Đóng", "Close")}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--text-muted)',
              padding: 6,
              borderRadius: 8,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <X size={19} />
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: '16px 20px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {error && (
            <div
              role="alert"
              style={{
                padding: '8px 12px',
                borderRadius: 8,
                background: 'color-mix(in srgb, #EF4444 12%, var(--surface))',
                border: '1px solid color-mix(in srgb, #EF4444 35%, var(--border))',
                color: '#EF4444',
                fontSize: '0.8rem',
                fontWeight: 600,
              }}
            >
              {error.render(tr, isEnglish)}
            </div>
          )}

          <div
            style={{
              padding: '10px 14px',
              borderRadius: 10,
              background: 'var(--primary-bg)',
              border: '1px solid color-mix(in srgb, var(--primary) 26%, var(--border))',
              fontSize: '0.76rem',
              color: 'var(--text-2)',
              lineHeight: 1.5,
              display: 'flex',
              gap: 8,
              alignItems: 'flex-start',
            }}
          >
            <Sparkles size={16} style={{ color: 'var(--primary)', flexShrink: 0, marginTop: 2 }} />
            <div>
              <b>{tr("Cách AI nhận diện:", "How AI matches time slots:")}</b> {tr("Bạn thiết lập giờ bắt đầu, kết thúc và cột", "Set a start time, end time, and")} <b>{tr("Ghi chú", "Note")}</b> {tr("(Ví dụ:", "(for example:")} <i>{tr("7h30 | 8h20 | Đi học - tiết 2", "07:30 | 08:20 | Class – Period 2")}</i>{tr("). Khi bạn tải lên ảnh hoặc tệp TKB có các từ khóa như", "). When you upload a timetable with keywords such as")} <i>{tr("\"Tiết 2\"", "\"Period 2\"")}</i> {tr("hoặc", "or")} <i>{tr("\"Tiết 1-3\"", "\"Periods 1–3\"")}</i>{tr(", AI sẽ căn cứ vào đây để tự điền khung giờ chuẩn xác!", ", AI uses your notes to fill in the matching times.")}
            </div>
          </div>

          {isLoading ? (
            <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>
              <Loader2 size={24} className="animate-spin" style={{ margin: '0 auto 8px' }} />
              <div>{tr("Đang tải cấu hình khung giờ...", "Loading fixed time slots...")}</div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 6 }}>
              {/* Header labels */}
              <div className="kg-grid-head">
                <div>{tr("Tên khung giờ", "Time slot name")}</div>
                <div>{tr("Thời gian (24h)", "Time (24-hour)")}</div>
                <div>{tr("Nhóm của tôi", "My categories")}</div>
                <div>{tr("Ghi chú cho AI (Vd: Đi học - tiết 2)", "Notes for AI (e.g., Class – Period 2)")}</div>
                <div aria-hidden="true" />
              </div>

              {slots.map((s, idx) => (
                <div key={idx} className="kg-slot-row">
                  <input
                    type="text"
                    maxLength={100}
                    value={s.slotName}
                    onChange={(e) => updateSlot(idx, 'slotName', e.target.value)}
                    placeholder={tr("Tên khung giờ", "Time slot name")}
                    aria-label={tr("Tên khung giờ", "Time slot name")}
                    className="kg-input"
                    style={{ fontWeight: 600 }}
                  />

                  <div className="kg-time-pair">
                    <Time24Input
                      value={s.startTime}
                      maxTime="23:55"
                      onChange={(val) => updateSlot(idx, 'startTime', val)}
                      style={{ height: 34, fontSize: '0.8rem', background: 'var(--surface)' }}
                    />
                    <span className="kg-time-sep">–</span>
                    <Time24Input
                      value={s.endTime}
                      minTime={s.startTime}
                      align="right"
                      onChange={(val) => updateSlot(idx, 'endTime', val)}
                      style={{ height: 34, fontSize: '0.8rem', background: 'var(--surface)' }}
                    />
                  </div>

                  <HoverSelect
                    value={s.slotType || (categories[0]?.name || 'Học tập')}
                    onChange={(e) => updateSlot(idx, 'slotType', e.target.value)}
                    className="kg-select"
                    aria-label={tr("Nhóm công việc", "Task category")}
                  >
                    {categories.length > 0 ? (
                      categories.map((c) => (
                        <option key={c.id} value={c.name}>
                          {localizeBuiltInCategory(c.name, isEnglish)}
                        </option>
                      ))
                    ) : (
                      <>
                        <option value="Học tập">{tr('Học tập', 'Study')}</option>
                        <option value="Công việc">{tr('Công việc', 'Work')}</option>
                        <option value="Sức khỏe">{tr('Sức khỏe', 'Health')}</option>
                        <option value="Giải trí">{tr('Giải trí', 'Entertainment')}</option>
                      </>
                    )}
                  </HoverSelect>

                  <input
                    type="text"
                    maxLength={500}
                    value={s.note || ''}
                    onChange={(e) => updateSlot(idx, 'note', e.target.value)}
                    placeholder={tr("Vd: Đi học - tiết 2", "e.g., Class – Period 2")}
                    aria-label={tr("Ghi chú cho AI", "Notes for AI")}
                    className="kg-input"
                  />

                  <button
                    type="button"
                    onClick={() => removeSlot(idx)}
                    title={tr("Xóa khung giờ này", "Delete this time slot")}
                    aria-label={tr("Xóa khung giờ này", "Delete this time slot")}
                    className="kg-delete-btn"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}

              <button type="button" onClick={addSlot} className="kg-add-btn">
                <Plus size={16} /> {tr("Thêm khung giờ", "Add time slot")}
              </button>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '12px 20px',
            borderTop: '1px solid var(--border-light)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            background: 'var(--bg)',
          }}
        >
          <button
            type="button"
            onClick={() => setIsResetConfirmOpen(true)}
            disabled={isSaving || isLoading}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              background: 'none',
              border: 'none',
              color: 'var(--text-3)',
              fontSize: '0.78rem',
              cursor: 'pointer',
              fontWeight: 550,
            }}
          >
            <RotateCcw size={14} /> {tr("Khôi phục mặc định", "Restore defaults")}
          </button>

          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              style={{
                padding: '7px 14px',
                borderRadius: 8,
                border: '1px solid var(--border)',
                background: 'var(--surface)',
                color: 'var(--text-2)',
                fontSize: '0.8rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {tr("Hủy", "Cancel")}
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving || isLoading}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '7px 16px',
                borderRadius: 8,
                border: 'none',
                background: 'var(--primary)',
                color: 'var(--on-primary)',
                fontSize: '0.8rem',
                fontWeight: 650,
                cursor: isSaving ? 'wait' : 'pointer',
              }}
            >
              {isSaving ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
              <span>{tr("Lưu cấu hình", "Save settings")}</span>
            </button>
          </div>
        </div>
      </div>

      <ConfirmModal
        isOpen={isResetConfirmOpen}
        title={tr("Khôi phục khung giờ mặc định", "Restore default time slots")}
        message={tr("Bạn có chắc chắn muốn khôi phục toàn bộ danh sách khung giờ cố định về mặc định không?", "Restore all fixed time slots to their defaults?")}
        warningNote={tr("Các chỉnh sửa khung giờ và ghi chú nhận diện hiện tại chưa lưu hoặc đã tùy biến sẽ bị thay thế.", "Your custom time slots and matching notes will be replaced, including any unsaved changes.")}
        confirmText={tr("Khôi phục", "Restore")}
        cancelText={tr('Hủy bỏ', 'Cancel')}
        isDanger
        isLoading={isSaving}
        onConfirm={handleReset}
        onCancel={() => {
          if (!isSaving) setIsResetConfirmOpen(false);
        }}
      />
    </div>,
    document.body
  );
};
