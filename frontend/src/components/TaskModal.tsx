import { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  X, Trash2, AlertTriangle, Sparkles,
  Loader2, Flame, CheckCircle2, Circle, MapPin, ExternalLink, RotateCcw, Share2, Users, LogOut, Repeat, Plus
} from 'lucide-react';
import { Category, Priority, TaskStatus, EisenhowerQuadrant, RecurrenceRule, Subtask, NearbyPlaceItem } from '../types';
import { checkWorkHoursConstraint, WorkHoursValidationResult } from '../utils/workHoursConstraint';
import { subtaskService } from '../services/subtaskService';
import EyeLockIcon from './EyeLockIcon';
import Time24Input from './Time24Input';
import DateInput from './DateInput';
import HoverSelect from './HoverSelect';
import NearbyPlacesPopover from './NearbyPlacesPopover';
import { evaluateLocationEligibility } from '../utils/locationEligibility';
import { clampStartTime, ensureValidEndTime, isValidTimeRange } from '../utils/timeRange';
import { locationService } from '../services/locationService';
import { useModalAnimation } from '../hooks/useModalAnimation';
import { classifyEisenhower, detectHabitRecurrence } from '../utils/eisenhowerClassifier';
import { formatApiErrorMessage } from '../utils/apiErrorHandler';
import { authService } from '../services/authService';
import GoogleAccountLinkModal from './GoogleAccountLinkModal';
import { useLanguage } from '../i18n/LanguageContext';
import { localizeBuiltInCategory } from '../i18n/locale';
import './TaskModal.css';

type TaskModalError = { vi: string; en: string; cause?: unknown };

interface TaskModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (taskData: any) => Promise<any> | void;
  onDelete?: (id: number) => void;
  onOpenShare?: (taskId: number, title?: string) => void;
  onLeaveSharedTask?: (taskId: number) => Promise<void> | void;
  categories: Category[];
  initialData?: any;
}

export default function TaskModal({
  isOpen,
  onClose,
  onSave,
  onDelete,
  onOpenShare,
  onLeaveSharedTask,
  categories,
  initialData,
}: TaskModalProps) {
  const { isEnglish } = useLanguage();
  const tr = (vi: string, en: string) => isEnglish ? en : vi;
  const { shouldRender, isClosing } = useModalAnimation(isOpen, 200);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [offHoursWarning, setOffHoursWarning] = useState<WorkHoursValidationResult | null>(null);
  const [title, setTitle] = useState('');
  const [categoryType, setCategoryType] = useState('WORK');
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(null);
  const getTodayStr = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const [date, setDate] = useState(getTodayStr());
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('10:00');
  const hasInvalidTimeRange = startTime !== '' && endTime !== '' && endTime <= startTime;
  const [priority, setPriority] = useState<Priority>('MEDIUM');
  const [eisenhowerQuadrant, setEisenhowerQuadrant] = useState<EisenhowerQuadrant>('SCHEDULE');
  const [isQuadrantManual, setIsQuadrantManual] = useState(false);
  const [status, setStatus] = useState<TaskStatus>('TODO');
  const [isRecurring, setIsRecurring] = useState(false);
  const [recurrenceRule, setRecurrenceRule] = useState<RecurrenceRule>('DAILY');
  const [isRecurringManual, setIsRecurringManual] = useState(false);
  const [note, setNote] = useState('');
  const [isLocked, setIsLocked] = useState(false);
  const [locationName, setLocationName] = useState('');
  const [latitude, setLatitude] = useState<number | undefined>(undefined);
  const [longitude, setLongitude] = useState<number | undefined>(undefined);
  const [mapUrl, setMapUrl] = useState<string | undefined>(undefined);
  const [nearbyAnchorRect, setNearbyAnchorRect] = useState<DOMRect | null>(null);

  // Subtasks state
  const [subtasks, setSubtasks] = useState<Subtask[]>([]);
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [isGeneratingSubtasks, setIsGeneratingSubtasks] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<TaskModalError | null>(null);
  const [isGoogleLinkModalOpen, setIsGoogleLinkModalOpen] = useState(false);

  // Real-time 2-axis Eisenhower suggestion
  const eisenhowerAuto = useMemo(
    () =>
      classifyEisenhower({
        title,
        note,
        categoryType,
        priority,
        date,
        startTime,
        isRecurring,
      }),
    [title, note, categoryType, priority, date, startTime, isRecurring]
  );

  // Auto-sync Eisenhower quadrant unless user manually overrode it or editing an existing saved quadrant
  useEffect(() => {
    if (!isQuadrantManual) {
      setEisenhowerQuadrant(eisenhowerAuto.quadrant);
    }
  }, [eisenhowerAuto.quadrant, isQuadrantManual]);

  // Auto-detect recurring habit cadence when creating a task unless user toggled manually
  useEffect(() => {
    if (isRecurringManual) return;
    const detected = detectHabitRecurrence(title, note);
    if (detected) {
      setIsRecurring(true);
      setRecurrenceRule(detected);
    } else {
      setIsRecurring(false);
    }
  }, [title, note, isRecurringManual]);

  // Load subtasks when opening an existing task
  useEffect(() => {
    const taskId = initialData?.id || initialData?.taskId;
    if (taskId) {
      subtaskService.getSubtasks(taskId)
        .then((data) => setSubtasks(data || []))
        .catch(() => setSubtasks([]));
    } else {
      setSubtasks([]);
    }
  }, [initialData?.id, initialData?.taskId, isOpen]);

  useEffect(() => {
    if (initialData) {
      const initTitle = initialData.title || '';
      const initNote = initialData.note || initialData.description || '';
      const initCat = initialData.categoryType || 'WORK';
      const initPrio = (initialData.priority as Priority) || 'MEDIUM';
      const initRecurring = Boolean(initialData.isRecurring);
      let initDate = getTodayStr();
      let initStart = '09:00';
      let initEnd = '10:00';

      if (initialData.startTime) {
        const d = new Date(initialData.startTime);
        if (!isNaN(d.getTime())) {
          initDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
          initStart = `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
        }
      }
      if (initialData.endTime) {
        const d = new Date(initialData.endTime);
        if (!isNaN(d.getTime())) {
          initEnd = `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
        }
      }

      setTitle(initTitle);
      setNote(initNote);
      setCategoryType(initCat);
      const matchedCat =
        (initialData.categoryId
          ? categories.find((c) => Number(c.id) === Number(initialData.categoryId))
          : undefined) ||
        (initialData.subtext
          ? categories.find((c) => c.name?.trim().toLowerCase() === String(initialData.subtext).trim().toLowerCase())
          : undefined) ||
        categories.find((c) => c.type === initCat) ||
        null;
      setSelectedCategoryId(matchedCat ? matchedCat.id : null);
      setDate(initDate);
      setStartTime(initStart);
      setEndTime(initEnd);
      setPriority(initPrio);

      if (initialData.eisenhowerQuadrant) {
        setEisenhowerQuadrant(initialData.eisenhowerQuadrant);
        setIsQuadrantManual(true);
      } else {
        const classified = classifyEisenhower({
          title: initTitle,
          note: initNote,
          categoryType: initCat,
          priority: initPrio,
          date: initDate,
          startTime: initStart,
          isRecurring: initRecurring,
        });
        setEisenhowerQuadrant(classified.quadrant);
        setIsQuadrantManual(false);
      }

      setStatus(initialData.status || 'TODO');
      setIsRecurring(initRecurring);
      setRecurrenceRule(initialData.recurrenceRule || 'DAILY');
      setIsRecurringManual(Boolean(initialData.id || initialData.taskId || initialData.isRecurring !== undefined));
      setIsLocked(Boolean(initialData.isLocked));
      setLocationName(initialData.locationName || '');
      setLatitude(initialData.latitude);
      setLongitude(initialData.longitude);
      setMapUrl(initialData.mapUrl);
    } else {
      setTitle('');
      setNote('');
      setCategoryType('WORK');
      const defaultCat = categories.find((c) => c.type === 'WORK') || categories[0] || null;
      setSelectedCategoryId(defaultCat ? defaultCat.id : null);
      setDate(getTodayStr());
      setStartTime('09:00');
      setEndTime('10:00');
      setPriority('MEDIUM');
      setEisenhowerQuadrant('SCHEDULE');
      setIsQuadrantManual(false);
      setStatus('TODO');
      setIsRecurring(false);
      setRecurrenceRule('DAILY');
      setIsRecurringManual(false);
      setIsLocked(false);
      setLocationName('');
      setLatitude(undefined);
      setLongitude(undefined);
      setMapUrl(undefined);
    }
    setNearbyAnchorRect(null);
    setIsConfirmingDelete(false);
    setOffHoursWarning(null);
    setIsSaving(false);
    setSaveError(null);
  }, [initialData, isOpen]);

  useEffect(() => {
    if (!shouldRender) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [shouldRender]);

  if (!shouldRender || typeof document === 'undefined') return null;

  const validateTaskFields = (): TaskModalError | null => {
    const trimmedTitle = title.trim();
    if (!trimmedTitle) return { vi: "Vui lòng nhập tên công việc / sự kiện.", en: "Enter a task or event name." };
    if (trimmedTitle.length > 255) return { vi: "Tên công việc không được vượt quá 255 ký tự.", en: "The task name must be 255 characters or fewer." };
    if (note.trim().length > 5000) return { vi: "Ghi chú không được vượt quá 5.000 ký tự.", en: "Notes must be 5,000 characters or fewer." };
    if (locationName.trim().length > 255) return { vi: "Tên địa điểm không được vượt quá 255 ký tự.", en: "The location name must be 255 characters or fewer." };
    return null;
  };

  const doSaveTask = async () => {
    if (isSaving) return;
    const fieldError = validateTaskFields();
    if (fieldError) {
      setOffHoursWarning(null);
      setSaveError(fieldError);
      return;
    }

    if (isLocked && authService.needsPasswordSetupForPrivacyLock()) {
      setOffHoursWarning(null);
      setIsGoogleLinkModalOpen(true);
      return;
    }

    const fullStartTime = `${date}T${startTime}:00+07:00`;
    const fullEndTime = `${date}T${endTime}:00+07:00`;
    const selectedCat =
      (selectedCategoryId !== null
        ? categories.find((c) => Number(c.id) === Number(selectedCategoryId))
        : undefined) ||
      categories.find((c) => c.type === categoryType) ||
      (categories.length > 0 ? categories[0] : null);

    const taskPayload = {
      ...(initialData?.id ? { id: initialData.id } : initialData?.taskId ? { id: initialData.taskId } : {}),
      title: title.trim(),
      note: note.trim(),
      description: note.trim(),
      categoryId: selectedCat ? selectedCat.id : null,
      categoryType: selectedCat?.type || categoryType || 'WORK',
      startTime: fullStartTime,
      endTime: fullEndTime,
      priority,
      eisenhowerQuadrant,
      status,
      isRecurring,
      recurrenceRule: isRecurring ? recurrenceRule : undefined,
      isLocked,
      locationName: locationName.trim(),
      latitude: locationName.trim() ? latitude : undefined,
      longitude: locationName.trim() ? longitude : undefined,
      mapUrl: locationName.trim() ? mapUrl : undefined,
      enableNearbySuggestion: !locationName.trim() && evaluateLocationEligibility(title, note, '').eligible,
    };

    setIsSaving(true);
    setSaveError(null);
    try {
      const savedResult = await onSave(taskPayload);
      const targetTaskId = initialData?.id || initialData?.taskId || savedResult?.id || (savedResult as any)?.data?.id;

      if (targetTaskId) {
        const draftSubtasks = subtasks.filter((s) => s.id < 0);
        for (const st of draftSubtasks) {
          try {
            await subtaskService.createSubtask(targetTaskId, {
              title: st.title.slice(0, 255),
              durationMinutes: st.durationMinutes || 15,
            });
          } catch (subErr) {
            console.error('Lỗi khi lưu subtask nháp:', subErr);
          }
        }
      }

      setOffHoursWarning(null);
      onClose();
    } catch (err) {
      setOffHoursWarning(null);
      setSaveError({ vi: "Không thể lưu công việc. Vui lòng thử lại.", en: "Could not save the task. Please try again.", cause: err });
    } finally {
      setIsSaving(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving || !title.trim() || hasInvalidTimeRange) return;
    const fieldError = validateTaskFields();
    if (fieldError) {
      setSaveError(fieldError);
      return;
    }

    const fullStartTime = `${date}T${startTime}:00+07:00`;
    const fullEndTime = `${date}T${endTime}:00+07:00`;
    const validation = checkWorkHoursConstraint(fullStartTime, fullEndTime, categoryType);
    if (validation.isOutsideWorkHours) {
      setOffHoursWarning(validation);
      return;
    }

    doSaveTask();
  };

  const isReadOnlyViewer = Boolean(initialData?.isShared && initialData?.sharePermission !== 'EDITOR');

  const handleToggleSubtask = async (st: Subtask) => {
    if (isReadOnlyViewer) return;
    if (st.id < 0) {
      setSubtasks((prev) => prev.map((s) => (s.id === st.id ? { ...s, isCompleted: !s.isCompleted } : s)));
      return;
    }
    try {
      const updated = await subtaskService.toggleSubtask(st.id);
      setSubtasks((prev) => prev.map((s) => (s.id === st.id ? updated : s)));
    } catch (err) {
      setSaveError({ vi: "Không thể cập nhật trạng thái bước con.", en: "Could not update the subtask status.", cause: err });
    }
  };

  const handleAddSubtask = async () => {
    if (isReadOnlyViewer) return;
    const trimmedSub = newSubtaskTitle.trim();
    if (!trimmedSub) return;
    if (trimmedSub.length > 255) {
      setSaveError({ vi: "Tiêu đề bước thực hiện không được vượt quá 255 ký tự.", en: "The subtask name must be 255 characters or fewer." });
      return;
    }
    const taskId = initialData?.id || initialData?.taskId;
    if (!taskId) {
      const draftSubtask: Subtask = {
        id: -Date.now() - Math.floor(Math.random() * 1000),
        taskId: 0,
        title: trimmedSub,
        isCompleted: false,
        durationMinutes: 15,
        orderIndex: subtasks.length,
        createdAt: new Date().toISOString(),
      };
      setSubtasks((prev) => [...prev, draftSubtask]);
      setNewSubtaskTitle('');
      return;
    }
    try {
      const created = await subtaskService.createSubtask(taskId, {
        title: trimmedSub,
        durationMinutes: 15,
      });
      setSubtasks((prev) => [...prev, created]);
      setNewSubtaskTitle('');
    } catch (err) {
      setSaveError({ vi: "Không thể thêm bước con.", en: "Could not add the subtask.", cause: err });
    }
  };

  const handleDeleteSubtask = async (subtaskId: number) => {
    if (isReadOnlyViewer) return;
    if (subtaskId < 0) {
      setSubtasks((prev) => prev.filter((s) => s.id !== subtaskId));
      return;
    }
    try {
      await subtaskService.deleteSubtask(subtaskId);
      setSubtasks((prev) => prev.filter((s) => s.id !== subtaskId));
    } catch (err) {
      setSaveError({ vi: "Không thể xóa bước con.", en: "Could not delete the subtask.", cause: err });
    }
  };

  const handleAiBreakdown = async () => {
    if (isReadOnlyViewer) return;
    const taskId = initialData?.id || initialData?.taskId;
    if (!title.trim()) {
      setSaveError({ vi: "Vui lòng nhập tiêu đề công việc trước để AI phân rã các bước thực hiện.", en: "Enter a task name before asking AI to break it down." });
      return;
    }

    setIsGeneratingSubtasks(true);
    setSaveError(null);
    try {
      const generated = await subtaskService.breakdownWithAi(taskId, {
        title: title.trim().slice(0, 255),
        description: note.trim().slice(0, 5000),
        durationMinutes: 60,
      });
      if (generated && generated.length > 0) {
        setSubtasks((prev) => (taskId ? generated : [...prev, ...generated]));
      }
    } catch (err) {
      setSaveError({ vi: "AI phân rã đang bận, vui lòng thử lại sau.", en: "AI task breakdown is busy. Please try again later.", cause: err });
    } finally {
      setIsGeneratingSubtasks(false);
    }
  };

  const completedSubtasksCount = subtasks.filter((s) => s.isCompleted).length;
  const subtasksProgress = subtasks.length > 0 ? Math.round((completedSubtasksCount / subtasks.length) * 100) : 0;

  return createPortal(
    <div
      className={`task-modal-overlay ${isClosing ? 'is-closing' : ''}`}
      onClick={onClose}
    >
      <div
        className={`task-modal-shell ${isClosing ? 'is-closing' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={initialData?.id ? tr("Chỉnh sửa công việc", "Edit task") : tr("Thêm công việc mới", "Add a task")}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="task-modal-header">
          <div className="task-modal-header-left">
            <h2>{initialData?.id ? tr("Chỉnh sửa công việc", "Edit task") : tr("Thêm công việc mới", "Add a task")}</h2>
          </div>
          <div className="task-modal-header-actions">
            {initialData?.id && onOpenShare && (
              <button
                type="button"
                className="tm-header-share-btn"
                onClick={() => onOpenShare(initialData.id, title || initialData.title)}
                title={tr("Chia sẻ & mời người tham gia lịch trình này", "Share and invite people to this schedule")}
              >
                <Share2 size={14} />
                <span>{tr("Chia sẻ", "Share")}</span>
                {(initialData?.participantCount || 0) > 1 && (
                  <span className="tm-share-count-badge">{initialData.participantCount}</span>
                )}
              </button>
            )}
            <button type="button" className="task-modal-close-btn" onClick={onClose} title={tr("Đóng", "Close")} aria-label={tr("Đóng", "Close")}>
              <X size={17} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="task-modal-body">
          {isConfirmingDelete ? (
            <div className="tm-dialog-state">
              <div style={{ width: 42, height: 42, borderRadius: '50%', background: 'color-mix(in srgb, #EF4444 14%, var(--surface))', color: '#DC2626', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 12px' }}>
                <Trash2 size={20} />
              </div>
              <h3 style={{ fontSize: '0.98rem', fontWeight: 700, color: 'var(--text)', marginBottom: 6 }}>
                {tr("Xác nhận xóa công việc?", "Delete this task?")}
              </h3>
              <p style={{ fontSize: '0.83rem', color: 'var(--text-3)', marginBottom: 18 }}>
                {tr(`Bạn có chắc chắn muốn xóa công việc "${title}" khỏi lịch không?`, `Are you sure you want to remove "${title}" from the schedule?`)}
              </p>
              <div style={{ display: 'flex', justifyContent: 'center', gap: 10 }}>
                <button type="button" className="tm-btn-cancel" onClick={() => setIsConfirmingDelete(false)}>
                  {tr("Hủy", "Cancel")}
                </button>
                <button
                  type="button"
                  className="tm-btn-submit"
                  style={{ background: '#DC2626', color: '#fff' }}
                  onClick={() => {
                    if (initialData?.id && onDelete) onDelete(initialData.id);
                    onClose();
                  }}
                >
                  {tr("Xác nhận xóa", "Confirm deletion")}
                </button>
              </div>
            </div>
          ) : offHoursWarning ? (
            <div className="tm-dialog-state">
              <div style={{ width: 42, height: 42, borderRadius: '50%', background: 'color-mix(in srgb, #F59E0B 15%, var(--surface))', color: '#D97706', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 12px' }}>
                <AlertTriangle size={20} />
              </div>
              <h3 style={{ fontSize: '0.98rem', fontWeight: 700, color: 'var(--text)', marginBottom: 6 }}>
                {tr("Cảnh báo khung giờ làm việc", "Working hours warning")}
              </h3>
              <p style={{ fontSize: '0.83rem', color: 'var(--text-3)', marginBottom: 18 }}>
                {offHoursWarning.reasonForLanguage(isEnglish)}{' '}
                    {tr("Bạn có muốn tiếp tục lưu vào khung giờ này không?", "Do you want to save it in this time slot anyway?")}
              </p>
              <div style={{ display: 'flex', justifyContent: 'center', gap: 10 }}>
                <button type="button" className="tm-btn-cancel" onClick={() => setOffHoursWarning(null)}>
                  {tr("Chỉnh lại giờ", "Adjust time")}
                </button>
                <button
                  type="button"
                  className="tm-btn-submit"
                  style={{ background: '#D97706', color: '#fff' }}
                  onClick={doSaveTask}
                >
                  {tr("Đồng ý lưu ngoài giờ", "Save outside working hours")}
                </button>
              </div>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                if (initialData?.isShared && initialData?.sharePermission !== 'EDITOR') {
                  e.preventDefault();
                  return;
                }
                handleSubmit(e);
              }}
              className="task-modal-form"
            >
              {initialData?.isShared && (
                <div className={`tm-shared-banner ${initialData?.sharePermission === 'EDITOR' ? 'is-editor' : 'is-viewer'}`}>
                  <Users size={14} />
                  <span>
                    {tr("Được chia sẻ bởi", "Shared by")} <strong>{initialData.sharedByName || initialData.sharedByEmail || tr("Người dùng", "User")}</strong>
                    {' · '}
                    {initialData?.sharePermission === 'EDITOR' ? tr("Quyền chỉnh sửa", "Can edit") : tr("Chỉ xem (không thể sửa đổi)", "View only (cannot edit)")}
                  </span>
                </div>
              )}
              <div className={initialData?.isShared && initialData?.sharePermission !== 'EDITOR' ? 'tm-readonly-wrapper' : undefined} style={{ display: 'contents' }}>
              {saveError && (
                <div
                  role="alert"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '9px 12px',
                    borderRadius: 10,
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    background: 'color-mix(in srgb, #EF4444 12%, var(--surface))',
                    border: '1px solid color-mix(in srgb, #EF4444 35%, var(--border))',
                    color: 'var(--danger-text)',
                  }}
                >
                  <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                  <span style={{ flex: 1 }}>{formatApiErrorMessage(saveError.cause, tr(saveError.vi, saveError.en))}</span>
                </div>
              )}
              {/* 1. Tên công việc * */}
              <div className="tm-field-group">
                <div className="tm-label-row">
                  <label className="tm-label" htmlFor="tm-title">{tr("Tên công việc *", "Task name *")}</label>
                </div>
                <input
                  id="tm-title"
                  type="text"
                  required
                  maxLength={255}
                  className="tm-title-input"
                  placeholder={tr("VD: Họp sprint, Đi siêu thị, Ôn thi...", "E.g. sprint meeting, grocery shopping, study for an exam...")}
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    if (saveError) setSaveError(null);
                  }}
                />
              </div>

              {/* 2. Ghi chú / Mô tả (đặt ngay dưới tên công việc như Android) */}
              <div className="tm-field-group">
                <div className="tm-label-row">
                  <label className="tm-label" htmlFor="tm-note">{tr("Ghi chú / Mô tả", "Notes / Description")}</label>
                </div>
                <textarea
                  id="tm-note"
                  rows={2}
                  maxLength={5000}
                  className="tm-note-textarea"
                  placeholder={tr("Chi tiết công việc, tài liệu cần chuẩn bị...", "Task details, materials to prepare...")}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </div>

              {/* 3. Hàng Ngày | Từ | Đến (tỷ lệ 5 : 3 : 3 đồng bộ Android) */}
              <div className="task-modal-date-row">
                <div className="tm-field-group">
                  <div className="tm-label-row">
                    <label className="tm-label" htmlFor="task-date">{tr("Ngày", "Date")}</label>
                  </div>
                  <DateInput value={date} onChange={setDate} id="task-date" required />
                </div>

                <div className="tm-field-group">
                  <div className="tm-label-row">
                    <label className="tm-label" htmlFor="task-start-time">{tr("Từ", "From")}</label>
                  </div>
                  <Time24Input
                    id="task-start-time"
                    value={startTime}
                    maxTime="23:55"
                    onChange={(val) => {
                      const safeStart = clampStartTime(val);
                      setStartTime(safeStart);
                      setEndTime((curEnd) => ensureValidEndTime(safeStart, curEnd, 60));
                    }}
                  />
                  {hasInvalidTimeRange && <p role="alert" className="tm-error-msg">{tr("Phải trước giờ kết thúc", "Must be before the end time")}</p>}
                </div>

                <div className="tm-field-group">
                  <div className="tm-label-row">
                    <label className="tm-label" htmlFor="task-end-time">{tr("Đến", "To")}</label>
                  </div>
                  <Time24Input
                    id="task-end-time"
                    value={endTime}
                    minTime={startTime}
                    align="right"
                    onChange={(val) => {
                      if (isValidTimeRange(startTime, val)) setEndTime(val);
                    }}
                  />
                  {hasInvalidTimeRange && <p role="alert" className="tm-error-msg">{tr("Phải sau giờ bắt đầu", "Must be after the start time")}</p>}
                </div>
              </div>

              {/* 4. Phân loại (horizontal compact chips đồng bộ Android) */}
              <div className="tm-field-group">
                <div className="tm-label-row">
                  <span className="tm-label">{tr("Phân loại", "Category")}</span>
                </div>
                <div className="task-modal-categories">
                  {categories.map((cat) => {
                    const active = selectedCategoryId !== null
                      ? Number(selectedCategoryId) === Number(cat.id)
                      : categoryType === cat.type;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        className={`tm-cat-btn${active ? ' is-active' : ''}`}
                        onClick={() => {
                          setSelectedCategoryId(cat.id);
                          setCategoryType(cat.type);
                        }}
                        style={
                          active
                            ? {
                                borderColor: cat.colorCode,
                                background: `color-mix(in srgb, ${cat.colorCode} 18%, transparent)`,
                                color: 'var(--text)',
                              }
                            : undefined
                        }
                      >
                        <span className="tm-cat-dot" style={{ background: cat.colorCode }} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{localizeBuiltInCategory(cat.name, isEnglish)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 5. Độ ưu tiên | Trạng thái (2 cột gọn như Android) */}
              <div className="task-modal-classify-row">
                <div className="tm-field-group">
                  <div className="tm-label-row">
                    <span className="tm-label">{tr("Độ ưu tiên", "Priority")}</span>
                  </div>
                  <HoverSelect
                    className="form-select"
                    aria-label={tr("Độ ưu tiên", "Priority")}
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as Priority)}
                  >
                    <option value="LOW">{tr("Thấp", "Low")}</option>
                    <option value="MEDIUM">{tr("Trung bình", "Medium")}</option>
                    <option value="HIGH">{tr("Cao", "High")}</option>
                    <option value="URGENT">{tr("Khẩn cấp", "Urgent")}</option>
                  </HoverSelect>
                </div>

                <div className="tm-field-group">
                  <div className="tm-label-row">
                    <span className="tm-label">{tr("Trạng thái", "Status")}</span>
                  </div>
                  <HoverSelect
                    className="form-select"
                    aria-label={tr("Trạng thái", "Status")}
                    value={status}
                    onChange={(e) => setStatus(e.target.value as TaskStatus)}
                  >
                    <option value="TODO">{tr("Cần làm", "To do")}</option>
                    <option value="IN_PROGRESS">{tr("Đang làm", "In progress")}</option>
                    <option value="OVERDUE">{tr("Quá hạn", "Overdue")}</option>
                    <option value="COMPLETED">{tr("Hoàn thành", "Completed")}</option>
                  </HoverSelect>
                </div>
              </div>

              {/* 6. Ma trận Eisenhower | Địa điểm (2 cột đồng bộ Android) */}
              <div className="tm-details-row">
                <div className="tm-field-group">
                  <div className="tm-label-row">
                    <span className="tm-label">{tr("Ma trận Eisenhower", "Eisenhower matrix")}</span>
                    {!isQuadrantManual ? (
                      <span className="tm-auto-pill" title={tr(`Tự phân loại: ${eisenhowerAuto.reason}`, `Auto classification: ${eisenhowerAuto.reason}`)}>
                        {tr("Tự động", "Automatic")}
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="tm-auto-pill is-clickable"
                        onClick={() => {
                          setIsQuadrantManual(false);
                          setEisenhowerQuadrant(eisenhowerAuto.quadrant);
                        }}
                        title={tr(`Áp dụng gợi ý tự động (${eisenhowerAuto.reason})`, `Apply automatic suggestion (${eisenhowerAuto.reason})`)}
                      >
                        <RotateCcw size={10} />
                        <span>{tr("Tự động", "Automatic")}</span>
                      </button>
                    )}
                  </div>
                  <HoverSelect
                    className="form-select"
                    aria-label={tr("Ma trận Eisenhower", "Eisenhower matrix")}
                    value={eisenhowerQuadrant}
                    onChange={(e) => {
                      setIsQuadrantManual(true);
                      setEisenhowerQuadrant(e.target.value as EisenhowerQuadrant);
                    }}
                  >
                    <option value="DO_FIRST">{tr("Q1: Khẩn cấp & Quan trọng", "Q1: Urgent and important")}</option>
                    <option value="SCHEDULE">{tr("Q2: Lên lịch (Quan trọng)", "Q2: Schedule (important)")}</option>
                    <option value="DELEGATE">{tr("Q3: Ủy quyền / Xử lý nhanh", "Q3: Delegate / handle quickly")}</option>
                    <option value="DONT_DO">{tr("Q4: Có thể loại bỏ", "Q4: Consider dropping")}</option>
                  </HoverSelect>
                </div>

                <div className="tm-field-group">
                  <div className="tm-label-row">
                    <span className="tm-label">{tr("Địa điểm", "Location")}</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      {locationName.trim() && (
                        <button
                          type="button"
                          className="tm-mini-action"
                          onClick={() => {
                            const url =
                              mapUrl ||
                              `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(locationName.trim())}`;
                            window.open(url, '_blank', 'noopener,noreferrer');
                          }}
                          title={tr("Mở trên Google Maps", "Open in Google Maps")}
                        >
                          Maps <ExternalLink size={10} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="tm-mini-action is-nearby"
                        onClick={(e) => {
                          if (!title.trim()) {
                            setSaveError({ vi: "Hãy nhập tên công việc trước để tìm địa điểm gần bạn nhất!", en: "Enter a task name before searching for places near you." });
                            return;
                          }
                          setSaveError(null);
                          setNearbyAnchorRect(e.currentTarget.getBoundingClientRect());
                        }}
                        title={tr("Tìm địa điểm gần vị trí hiện tại", "Find places near your current location")}
                      >
                        <MapPin size={10} /> {tr("Gợi ý gần đây", "Nearby suggestions")}
                      </button>
                    </div>
                  </div>
                  <div style={{ position: 'relative' }}>
                    <input
                      type="text"
                      maxLength={255}
                      placeholder={tr("Nhập địa điểm...", "Enter a location...")}
                      value={locationName}
                      onChange={(e) => {
                        setLocationName(e.target.value);
                        setLatitude(undefined);
                        setLongitude(undefined);
                        setMapUrl(undefined);
                      }}
                      style={{ paddingRight: locationName ? 26 : 12 }}
                    />
                    {locationName && (
                      <button
                        type="button"
                        onClick={() => {
                          setLocationName('');
                          setLatitude(undefined);
                          setLongitude(undefined);
                          setMapUrl(undefined);
                        }}
                        title={tr("Xóa địa điểm", "Clear location")}
                        style={{
                          position: 'absolute',
                          right: 8,
                          top: '50%',
                          transform: 'translateY(-50%)',
                          color: 'var(--text-muted)',
                          display: 'flex',
                          padding: 2,
                        }}
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* 7. Smooth Switch Rows (Lặp lại & Khóa riêng tư — đồng bộ SmoothSwitchTile Android) */}
              <div className="tm-switch-list">
                <div className="tm-switch-block">
                  <div
                    className="tm-switch-row"
                    onClick={() => {
                      if (isReadOnlyViewer) return;
                      setIsRecurringManual(true);
                      setIsRecurring(!isRecurring);
                    }}
                  >
                    <div className="tm-switch-left">
                      <Repeat
                        size={17}
                        style={{ color: isRecurring ? 'var(--primary)' : 'var(--text-muted)', flexShrink: 0 }}
                      />
                      <div className="tm-switch-text">
                        <span className="tm-switch-title">{tr("Lặp lại / Thói quen định kỳ", "Repeat / Recurring habit")}</span>
                        {(isRecurring || (initialData?.streakCount || 0) >= 2) && (
                          <span className="tm-switch-sub is-streak">
                            <Flame size={11} fill="currentColor" />
                            {(initialData?.streakCount || 0) > 0
                              ? tr(`Chuỗi Streak: ${initialData!.streakCount} ngày`, `Streak: ${initialData!.streakCount} ${initialData!.streakCount === 1 ? 'day' : 'days'}`)
                              : tr("Tự tạo lịch lặp & theo dõi chuỗi ngày", "Create recurring events and track your streak")}
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={isRecurring}
                      aria-label={tr("Lặp lại / Thói quen định kỳ", "Repeat / Recurring habit")}
                      className={`tm-toggle-pill${isRecurring ? ' is-on' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsRecurringManual(true);
                        setIsRecurring(!isRecurring);
                      }}
                    >
                      <span className="tm-toggle-thumb" />
                    </button>
                  </div>

                  {isRecurring && (
                    <div className="tm-freq-grid">
                      {([
                        { id: 'DAILY' as const, label: tr("Hằng ngày", "Daily") },
                        { id: 'WEEKDAYS' as const, label: tr("T2 – T6", "Mon–Fri") },
                        { id: 'WEEKLY' as const, label: tr("Hàng tuần", "Weekly") },
                        { id: 'MONTHLY' as const, label: tr("Hàng tháng", "Monthly") },
                      ]).map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          className={`tm-freq-btn${recurrenceRule === r.id ? ' is-active' : ''}`}
                          onClick={() => {
                            setIsRecurringManual(true);
                            setRecurrenceRule(r.id);
                          }}
                        >
                          {r.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="tm-switch-block">
                  <div
                    className="tm-switch-row"
                    onClick={() => {
                      if (isReadOnlyViewer) return;
                      const next = !isLocked;
                      if (next && authService.needsPasswordSetupForPrivacyLock()) {
                        setIsGoogleLinkModalOpen(true);
                        return;
                      }
                      setIsLocked(next);
                    }}
                  >
                    <div className="tm-switch-left">
                      <EyeLockIcon
                        locked={isLocked}
                        size={17}
                        color={isLocked ? 'var(--warning-text)' : 'var(--text-muted)'}
                      />
                      <div className="tm-switch-text">
                        <span className="tm-switch-title">{tr("Khóa công việc riêng tư", "Lock private task")}</span>
                        {isLocked && (
                          <span className="tm-switch-sub is-warn">
                            {tr("Ẩn tiêu đề, yêu cầu mật khẩu để mở", "Hide the title and require a password to unlock")}
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={isLocked}
                      aria-label={tr("Khóa công việc riêng tư", "Lock private task")}
                      className={`tm-toggle-pill is-warn-tone${isLocked ? ' is-on' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        const next = !isLocked;
                        if (next && authService.needsPasswordSetupForPrivacyLock()) {
                          setIsGoogleLinkModalOpen(true);
                          return;
                        }
                        setIsLocked(next);
                      }}
                    >
                      <span className="tm-toggle-thumb" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="tm-section-divider" />

              {/* 8. Việc nhỏ (Subtasks) + AI Chia nhỏ (đồng bộ thiết kế thoáng của Android) */}
              <div className="task-modal-checklist">
                <div className="tm-checklist-head">
                  <span className="tm-subtask-heading">
                    {subtasks.length > 0
                      ? tr(`Việc nhỏ (${completedSubtasksCount}/${subtasks.length})`, `Subtasks (${completedSubtasksCount}/${subtasks.length})`)
                      : tr("Việc nhỏ (Subtasks)", "Subtasks")}
                  </span>
                  {!isReadOnlyViewer && (
                    <button
                      type="button"
                      className="tm-ai-breakdown-btn"
                      onClick={handleAiBreakdown}
                      disabled={isGeneratingSubtasks}
                    >
                      {isGeneratingSubtasks ? (
                        <>
                          <Loader2 size={13} className="spin-animate" />
                          <span>{tr("Đang chia nhỏ...", "Breaking down task...")}</span>
                        </>
                      ) : (
                        <>
                          <Sparkles size={13} />
                          <span>{tr("AI Chia nhỏ", "Break down with AI")}</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {subtasks.length > 0 && (
                  <div style={{ height: 3.5, borderRadius: 999, background: 'var(--border-light)', overflow: 'hidden', marginBottom: 8 }}>
                    <div style={{ height: '100%', width: `${subtasksProgress}%`, background: 'var(--primary)', transition: 'width 0.3s ease' }} />
                  </div>
                )}

                {subtasks.length > 0 && (
                  <div className="tm-subtask-list">
                    {subtasks.map((st) => (
                      <div key={st.id} className="tm-subtask-item">
                        <div
                          onClick={() => handleToggleSubtask(st)}
                          style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 0, cursor: isReadOnlyViewer ? 'default' : 'pointer' }}
                        >
                          {st.isCompleted ? (
                            <CheckCircle2 size={15} color="#10B981" style={{ flexShrink: 0 }} />
                          ) : (
                            <Circle size={15} color="var(--text-muted)" style={{ flexShrink: 0 }} />
                          )}
                          <span
                            style={{
                              color: st.isCompleted ? 'var(--text-muted)' : 'var(--text)',
                              textDecoration: st.isCompleted ? 'line-through' : 'none',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {st.title} {st.durationMinutes ? tr(`(${st.durationMinutes}p)`, `(${st.durationMinutes} min)`) : ''}
                          </span>
                        </div>
                        {!isReadOnlyViewer && (
                          <button
                            type="button"
                            onClick={() => handleDeleteSubtask(st.id)}
                            style={{ color: 'var(--text-muted)', padding: 2, display: 'flex' }}
                            aria-label={tr("Xóa việc con", "Delete subtask")}
                          >
                            <X size={13} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {!isReadOnlyViewer && (
                  <div className="tm-add-subtask-row">
                    <input
                      type="text"
                      maxLength={255}
                      aria-label={tr("Tên bước thực hiện mới", "New subtask name")}
                      placeholder={tr("Thêm bước thực hiện mới...", "Add a new subtask...")}
                      value={newSubtaskTitle}
                      onChange={(e) => setNewSubtaskTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddSubtask();
                        }
                      }}
                    />
                    <button type="button" className="tm-add-subtask-btn" onClick={handleAddSubtask}>
                      <Plus size={15} />
                      <span>{tr("Thêm", "Add")}</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Sticky Footer Actions */}
              </div>
              <div className="task-modal-actions">
                {initialData?.id && !initialData?.isShared && onDelete ? (
                  <button type="button" className="tm-btn-delete" onClick={() => setIsConfirmingDelete(true)} disabled={isSaving}>
                    <Trash2 size={14} />
                    <span>{tr("Xóa việc", "Delete task")}</span>
                  </button>
                ) : initialData?.id && initialData?.isShared && onLeaveSharedTask ? (
                  <button
                    type="button"
                    className="tm-btn-delete"
                    disabled={isSaving}
                    onClick={async () => {
                      await onLeaveSharedTask(initialData.id);
                      onClose();
                    }}
                  >
                    <LogOut size={14} />
                    <span>{tr("Rời lịch trình", "Leave schedule")}</span>
                  </button>
                ) : (
                  <div />
                )}

                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="tm-btn-cancel" onClick={onClose} disabled={isSaving}>
                    {initialData?.isShared && initialData?.sharePermission !== 'EDITOR' ? tr("Đóng", "Close") : tr("Hủy bỏ", "Cancel")}
                  </button>
                  {(!initialData?.isShared || initialData?.sharePermission === 'EDITOR') && (
                    <button type="submit" className="tm-btn-submit" disabled={hasInvalidTimeRange || isSaving}>
                      {isSaving ? tr("Đang lưu...", "Saving...") : initialData?.id ? tr("Lưu thay đổi", "Save changes") : tr("Thêm công việc", "Add task")}
                    </button>
                  )}
                </div>
              </div>
            </form>
          )}
        </div>
      </div>

      <NearbyPlacesPopover
        isOpen={Boolean(nearbyAnchorRect)}
        anchorRect={nearbyAnchorRect}
        title={title}
        note={note}
        locationName=""
        forceSearch={true}
        onClose={() => setNearbyAnchorRect(null)}
        onAddToNote={async (place: NearbyPlaceItem, activityKey?: string) => {
          const placeEntry = `📍 ${place.name}${place.address ? ` (${place.address})` : ''}`;
          setNote((prev) => {
            const trimmed = prev.trim();
            if (!trimmed) return placeEntry;
            return trimmed.includes(place.name) ? trimmed : `${trimmed}\n${placeEntry}`;
          });
          setLocationName(place.address ? `${place.name} - ${place.address}` : place.name);
          setLatitude(place.latitude);
          setLongitude(place.longitude);
          setMapUrl(place.googleMapsUrl);
          try {
            await locationService.recordPlaceVisit({
              taskTitle: title,
              taskNote: note,
              activityKey,
              placeName: place.name,
              address: place.address,
              placeId: place.placeId,
              cid: place.cid,
              latitude: place.latitude,
              longitude: place.longitude,
              rating: place.rating,
              ratingCount: place.ratingCount,
              mapUrl: place.googleMapsUrl,
            });
          } catch {
            // ignore background tracking errors
          }
          setNearbyAnchorRect(null);
        }}
      />

      <GoogleAccountLinkModal
        isOpen={isGoogleLinkModalOpen}
        onClose={() => setIsGoogleLinkModalOpen(false)}
        onSuccess={() => {
          setIsGoogleLinkModalOpen(false);
          setIsLocked(true);
        }}
      />
    </div>,
    document.body
  );
}
