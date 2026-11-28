import React, { useState, useEffect } from 'react';
import { X, Plus, Trash2, RotateCcw, Clock, Check, Loader2, Sparkles } from 'lucide-react';
import { aiService, KhungGioItemDto } from '../services/aiService';
import { categoryService } from '../services/categoryService';
import { Category } from '../types';

interface KhungGioModalProps {
  isOpen: boolean;
  onClose: () => void;
  onShowToast?: (message: string) => void;
}

export const KhungGioModal: React.FC<KhungGioModalProps> = ({ isOpen, onClose, onShowToast }) => {
  const [slots, setSlots] = useState<KhungGioItemDto[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      setError(err?.response?.data?.message || 'Không thể tải danh sách khung giờ.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSave = async () => {
    setIsSaving(true);
    setError(null);
    try {
      const updated = await aiService.updateTimeSlots(slots);
      const normalized = updated.map((s) => ({
        ...s,
        slotType: normalizeCategoryName(s.slotType),
      }));
      setSlots(normalized);
      onShowToast?.('Đã lưu cấu hình khung giờ thành công!');
      onClose();
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Không thể lưu khung giờ.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleReset = async () => {
    if (!window.confirm('Bạn có chắc muốn khôi phục về danh sách khung giờ mặc định?')) return;
    setIsSaving(true);
    setError(null);
    try {
      const reset = await aiService.resetTimeSlots();
      const normalized = reset.map((s) => ({
        ...s,
        slotType: normalizeCategoryName(s.slotType),
      }));
      setSlots(normalized);
      onShowToast?.('Đã khôi phục khung giờ về mặc định.');
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Không thể khôi phục mặc định.');
    } finally {
      setIsSaving(false);
    }
  };

  const updateSlot = (index: number, field: keyof KhungGioItemDto, value: any) => {
    setSlots((prev) => {
      const clone = [...prev];
      clone[index] = { ...clone[index], [field]: value };
      return clone;
    });
  };

  const addSlot = () => {
    const nextOrder = slots.length + 1;
    let fallbackStart = '07:30';
    let fallbackEnd = '08:20';
    if (slots.length > 0) {
      const last = slots[slots.length - 1];
      fallbackStart = last.endTime || '12:00';
      fallbackEnd = last.endTime || '12:50';
    }
    const defaultCat = categories[0]?.name || 'Học tập';
    setSlots((prev) => [
      ...prev,
      {
        slotName: `Khung giờ ${nextOrder}`,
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

  if (!isOpen) return null;

  return (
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
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="ai-modal-content"
        style={{
          background: 'var(--bg-card, #FFFFFF)',
          color: 'var(--text-1, #0F172A)',
          borderRadius: 16,
          boxShadow: '0 20px 40px rgba(0, 0, 0, 0.25)',
          width: '100%',
          maxWidth: 800,
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          border: '1px solid var(--border-color, #E2E8F0)',
          overflow: 'hidden',
          animation: 'fadeInScale 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid var(--border-color, #E2E8F0)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'var(--bg-secondary, #F8FAFC)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                background: 'linear-gradient(135deg, #6C5CE7, #805AD5)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#fff',
              }}
            >
              <Clock size={18} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>
                Cấu hình khung giờ cố định (KhungGio)
              </h3>
              <p style={{ margin: '2px 0 0', fontSize: '0.75rem', color: 'var(--text-3, #64748B)' }}>
                Đồng bộ CSDL đa thiết bị. Cột ghi chú giúp AI tự động nhận diện lịch phù hợp
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--text-3, #64748B)',
              padding: 4,
              borderRadius: 6,
            }}
          >
            <X size={20} />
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
                background: 'rgba(239, 68, 68, 0.1)',
                border: '1px solid rgba(239, 68, 68, 0.25)',
                color: '#EF4444',
                fontSize: '0.8rem',
              }}
            >
              {error}
            </div>
          )}

          <div
            style={{
              padding: '10px 14px',
              borderRadius: 10,
              background: 'rgba(108, 92, 231, 0.08)',
              border: '1px solid rgba(108, 92, 231, 0.2)',
              fontSize: '0.76rem',
              color: 'var(--text-2, #334155)',
              lineHeight: 1.5,
              display: 'flex',
              gap: 8,
              alignItems: 'flex-start',
            }}
          >
            <Sparkles size={16} style={{ color: '#6C5CE7', flexShrink: 0, marginTop: 2 }} />
            <div>
              <b>Cách AI nhận diện:</b> Bạn thiết lập giờ bắt đầu, kết thúc và cột <b>Ghi chú</b> (Ví dụ: <i>7h30 | 8h20 | Đi học - tiết 2</i>). Khi bạn tải lên ảnh hoặc tệp TKB có các từ khóa như <i>"Tiết 2"</i> hoặc <i>"Tiết 1-3"</i>, AI sẽ căn cứ vào đây để tự điền khung giờ chuẩn xác!
            </div>
          </div>

          {isLoading ? (
            <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-3, #64748B)' }}>
              <Loader2 size={24} className="animate-spin" style={{ margin: '0 auto 8px' }} />
              <div>Đang tải cấu hình khung giờ...</div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 6 }}>
              {/* Header labels */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '4px 10px',
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  color: 'var(--text-3, #94A3B8)',
                  textTransform: 'uppercase',
                }}
              >
                <div style={{ flex: 1.1, minWidth: 85 }}>Tên khung giờ</div>
                <div style={{ width: 156 }}>Thời gian</div>
                <div style={{ width: 110 }}>Nhóm của tôi</div>
                <div style={{ flex: 1.8 }}>Ghi chú cho AI (Vd: Đi học - tiết 2)</div>
                <div style={{ width: 26 }}></div>
              </div>

              {slots.map((s, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '8px 10px',
                    borderRadius: 10,
                    background: 'var(--bg-secondary, #F8FAFC)',
                    border: '1px solid var(--border-color, #E2E8F0)',
                  }}
                >
                  <input
                    type="text"
                    value={s.slotName}
                    onChange={(e) => updateSlot(idx, 'slotName', e.target.value)}
                    placeholder="Tên khung giờ"
                    style={{
                      flex: 1.1,
                      minWidth: 85,
                      padding: '5px 8px',
                      borderRadius: 6,
                      border: '1px solid var(--border-color, #CBD5E1)',
                      background: 'var(--bg-card, #FFFFFF)',
                      color: 'var(--text-1, #0F172A)',
                      fontSize: '0.8rem',
                      fontWeight: 600,
                    }}
                  />

                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, width: 156 }}>
                    <input
                      type="time"
                      value={s.startTime}
                      onChange={(e) => updateSlot(idx, 'startTime', e.target.value)}
                      style={{
                        padding: '5px 4px',
                        borderRadius: 6,
                        border: '1px solid var(--border-color, #CBD5E1)',
                        background: 'var(--bg-card, #FFFFFF)',
                        color: 'var(--text-1, #0F172A)',
                        fontSize: '0.78rem',
                        width: 70,
                      }}
                    />
                    <span style={{ fontSize: '0.72rem', color: 'var(--text-3, #94A3B8)' }}>-</span>
                    <input
                      type="time"
                      value={s.endTime}
                      onChange={(e) => updateSlot(idx, 'endTime', e.target.value)}
                      style={{
                        padding: '5px 4px',
                        borderRadius: 6,
                        border: '1px solid var(--border-color, #CBD5E1)',
                        background: 'var(--bg-card, #FFFFFF)',
                        color: 'var(--text-1, #0F172A)',
                        fontSize: '0.78rem',
                        width: 70,
                      }}
                    />
                  </div>

                  <select
                    value={s.slotType || (categories[0]?.name || 'Học tập')}
                    onChange={(e) => updateSlot(idx, 'slotType', e.target.value)}
                    style={{
                      width: 110,
                      padding: '5px 6px',
                      borderRadius: 6,
                      border: '1px solid var(--border-color, #CBD5E1)',
                      background: 'var(--bg-card, #FFFFFF)',
                      color: 'var(--text-1, #0F172A)',
                      fontSize: '0.78rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {categories.length > 0 ? (
                      categories.map((c) => (
                        <option key={c.id} value={c.name}>
                          {c.name}
                        </option>
                      ))
                    ) : (
                      <>
                        <option value="Học tập">Học tập</option>
                        <option value="Công việc">Công việc</option>
                        <option value="Sức khỏe">Sức khỏe</option>
                        <option value="Giải trí">Giải trí</option>
                      </>
                    )}
                  </select>

                  <input
                    type="text"
                    value={s.note || ''}
                    onChange={(e) => updateSlot(idx, 'note', e.target.value)}
                    placeholder="Vd: Đi học - tiết 2"
                    style={{
                      flex: 1.8,
                      padding: '5px 8px',
                      borderRadius: 6,
                      border: '1px solid var(--border-color, #CBD5E1)',
                      background: 'var(--bg-card, #FFFFFF)',
                      color: 'var(--text-1, #0F172A)',
                      fontSize: '0.8rem',
                    }}
                  />

                  <button
                    type="button"
                    onClick={() => removeSlot(idx)}
                    title="Xóa khung giờ này"
                    style={{
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      color: '#EF4444',
                      padding: 4,
                      borderRadius: 6,
                      width: 26,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}

              <button
                type="button"
                onClick={addSlot}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  padding: '8px 12px',
                  borderRadius: 8,
                  border: '1.5px dashed var(--border-color, #CBD5E1)',
                  background: 'none',
                  color: 'var(--primary-color, #6C5CE7)',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  marginTop: 4,
                }}
              >
                <Plus size={16} /> Thêm khung giờ
              </button>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '12px 20px',
            borderTop: '1px solid var(--border-color, #E2E8F0)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'var(--bg-secondary, #F8FAFC)',
          }}
        >
          <button
            type="button"
            onClick={handleReset}
            disabled={isSaving || isLoading}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              background: 'none',
              border: 'none',
              color: 'var(--text-3, #64748B)',
              fontSize: '0.76rem',
              cursor: 'pointer',
              fontWeight: 500,
            }}
          >
            <RotateCcw size={14} /> Khôi phục mặc định
          </button>

          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              style={{
                padding: '7px 14px',
                borderRadius: 8,
                border: '1px solid var(--border-color, #CBD5E1)',
                background: 'var(--bg-card, #FFFFFF)',
                color: 'var(--text-1, #0F172A)',
                fontSize: '0.8rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Hủy
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving || isLoading}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '7px 16px',
                borderRadius: 8,
                border: 'none',
                background: '#6C5CE7',
                color: '#fff',
                fontSize: '0.8rem',
                fontWeight: 600,
                cursor: isSaving ? 'wait' : 'pointer',
                boxShadow: '0 2px 6px rgba(108, 92, 231, 0.35)',
              }}
            >
              {isSaving ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
              Lưu cấu hình
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
