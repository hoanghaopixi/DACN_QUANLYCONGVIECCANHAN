import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X, Check, Loader2, Trash2, Sparkles, CheckSquare, CheckCircle2,
  Circle, AlertTriangle, Calendar, Clock, Share2, Search, ChevronDown, User
} from 'lucide-react';
import {
  TeamBoardStatus,
  TeamIssueItem,
  TeamIssueType,
  TeamPriority,
  TeamWorkspaceSummary,
  UpsertTeamIssuePayload,
  teamWorkspaceService,
} from '../services/teamWorkspaceService';
import { subtaskService } from '../services/subtaskService';
import { Subtask } from '../types';
import { useModalAnimation } from '../hooks/useModalAnimation';
import { clampStartTime, ensureValidEndTime, isValidTimeRange } from '../utils/timeRange';
import { formatApiErrorMessage } from '../utils/apiErrorHandler';
import { matchesSearch } from '../utils/vietnameseSearch';
import DateInput from './DateInput';
import Time24Input from './Time24Input';
import HoverSelect from './HoverSelect';
import {
  BOARD_COLUMNS,
  findTimeConflicts,
  formatTimeHHMM,
  getInitials,
  toLocalDateInput,
  toLocalOffsetIso,
} from './teamWorkspaceUtils';

interface TeamIssueModalProps {
  isOpen: boolean;
  workspace: TeamWorkspaceSummary;
  issue: TeamIssueItem | null;
  preset?: { status?: TeamBoardStatus; date?: Date; type?: TeamIssueType };
  allIssues: TeamIssueItem[];
  currentUserEmail?: string;
  canManageTeam: boolean;
  onClose: () => void;
  onSaved: (saved: TeamIssueItem, isNew: boolean) => Promise<void> | void;
  onRequestDelete: (issue: TeamIssueItem) => void;
  onCountsChanged: (issueId: number, patch: Partial<TeamIssueItem>) => void;
  onShareIssue?: (issue: TeamIssueItem) => void;
  onShowToast?: (msg: string) => void;
}

export default function TeamIssueModal({
  isOpen,
  workspace,
  issue,
  preset,
  allIssues,
  currentUserEmail,
  canManageTeam,
  onClose,
  onSaved,
  onRequestDelete,
  onCountsChanged,
  onShareIssue,
  onShowToast,
}: TeamIssueModalProps) {
  const { shouldRender, isClosing } = useModalAnimation(isOpen, 200);

  const [formTitle, setFormTitle] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formType, setFormType] = useState<TeamIssueType>('TASK');
  const [formStatus, setFormStatus] = useState<TeamBoardStatus>('TODO');
  const [formPriority, setFormPriority] = useState<TeamPriority>('MEDIUM');
  const [formAssigneeId, setFormAssigneeId] = useState<string>('');
  const [assigneeOpen, setAssigneeOpen] = useState(false);
  const [assigneeSearch, setAssigneeSearch] = useState('');
  const assigneeDropdownRef = useRef<HTMLDivElement | null>(null);
  const [formStoryPoints, setFormStoryPoints] = useState<string>('');
  const [formHasDueDate, setFormHasDueDate] = useState<boolean>(false);
  const [formDueDate, setFormDueDate] = useState<string>(() => toLocalDateInput(new Date()));
  const [formHasSchedule, setFormHasSchedule] = useState<boolean>(false);
  const getCurrentStartTimeHHMM = () => {
    const now = new Date();
    const h = now.getHours();
    const m = now.getMinutes();
    if (h === 23 && m >= 59) return '23:58';
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  };

  const [formDate, setFormDate] = useState<string>(() => toLocalDateInput(new Date()));
  const [formStartTime, setFormStartTime] = useState<string>(() => getCurrentStartTimeHHMM());
  const [formEndTime, setFormEndTime] = useState<string>('23:59');
  const [isSaving, setIsSaving] = useState(false);

  // Subtasks (live for existing issues; buffered for new issues)
  const [subtasks, setSubtasks] = useState<Subtask[]>([]);
  const [pendingSubtasks, setPendingSubtasks] = useState<Array<{ title: string; durationMinutes: number }>>([]);
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [isLoadingSubtasks, setIsLoadingSubtasks] = useState(false);
  const [isGeneratingSubtasks, setIsGeneratingSubtasks] = useState(false);

  const myMember = useMemo(
    () =>
      workspace.members.find(
        (m) => currentUserEmail && m.email.toLowerCase() === currentUserEmail.toLowerCase()
      ) || null,
    [workspace.members, currentUserEmail]
  );

  const canDeleteIssue = Boolean(
    issue && (canManageTeam || (myMember && issue.reporterId === myMember.userId))
  );

  useEffect(() => {
    if (!isOpen) return;

    setNewSubtaskTitle('');
    setPendingSubtasks([]);
    setAssigneeOpen(false);
    setAssigneeSearch('');

    if (issue) {
      setFormTitle(issue.title);
      setFormDesc(issue.description || '');
      setFormType(issue.issueType || 'TASK');
      setFormStatus(issue.boardStatus || 'TODO');
      setFormPriority(issue.priority || 'MEDIUM');
      setFormAssigneeId(issue.assigneeId ? String(issue.assigneeId) : '');
      setFormStoryPoints(issue.storyPoints != null ? String(issue.storyPoints) : '');

      if (issue.dueDate) {
        const d = new Date(issue.dueDate);
        setFormHasDueDate(!isNaN(d.getTime()));
        setFormDueDate(!isNaN(d.getTime()) ? toLocalDateInput(d) : toLocalDateInput(new Date()));
      } else {
        setFormHasDueDate(false);
        setFormDueDate(toLocalDateInput(new Date()));
      }

      if (issue.startTime && issue.endTime) {
        const s = new Date(issue.startTime);
        setFormHasSchedule(true);
        setFormDate(toLocalDateInput(s));
        setFormStartTime(formatTimeHHMM(issue.startTime) || getCurrentStartTimeHHMM());
        setFormEndTime(formatTimeHHMM(issue.endTime) || '23:59');
      } else {
        setFormHasSchedule(false);
        setFormDate(toLocalDateInput(new Date()));
        setFormStartTime(getCurrentStartTimeHHMM());
        setFormEndTime('23:59');
      }

      let cancelled = false;
      setSubtasks([]);
      setIsLoadingSubtasks(true);
      subtaskService
        .getSubtasks(issue.id)
        .then((list) => {
          if (!cancelled) setSubtasks(list);
        })
        .catch(() => {
          if (!cancelled) setSubtasks([]);
        })
        .finally(() => {
          if (!cancelled) setIsLoadingSubtasks(false);
        });
      return () => {
        cancelled = true;
      };
    } else {
      setFormTitle('');
      setFormDesc('');
      setFormType(preset?.type || 'TASK');
      setFormStatus(preset?.status || 'TODO');
      setFormPriority('MEDIUM');
      setFormAssigneeId('');
      setFormStoryPoints('');
      setFormHasDueDate(false);
      setFormDueDate(toLocalDateInput(preset?.date || new Date()));
      setFormHasSchedule(Boolean(preset?.date));
      setFormDate(toLocalDateInput(preset?.date || new Date()));
      setFormStartTime(getCurrentStartTimeHHMM());
      setFormEndTime('23:59');
      setSubtasks([]);
    }
  }, [isOpen, issue, preset, workspace.id]);

  useEffect(() => {
    if (!assigneeOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (assigneeDropdownRef.current && !assigneeDropdownRef.current.contains(e.target as Node)) {
        setAssigneeOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAssigneeOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [assigneeOpen]);

  const selectedAssignee = useMemo(
    () => workspace.members.find((m) => String(m.userId) === formAssigneeId) || null,
    [workspace.members, formAssigneeId]
  );

  const filteredAssignees = useMemo(() => {
    const q = assigneeSearch.trim();
    if (!q) return workspace.members;
    return workspace.members.filter((m) =>
      matchesSearch(`${m.fullName} ${m.email}`, q)
    );
  }, [workspace.members, assigneeSearch]);

  const scheduleConflicts = useMemo(() => {
    if (!formHasSchedule || !isValidTimeRange(formStartTime, formEndTime)) return [];
    return findTimeConflicts(
      toLocalOffsetIso(formDate, formStartTime),
      toLocalOffsetIso(formDate, formEndTime),
      allIssues,
      issue?.id
    );
  }, [formHasSchedule, formDate, formStartTime, formEndTime, allIssues, issue?.id]);

  if (!shouldRender || typeof document === 'undefined') return null;

  const hasInvalidTimeRange = formHasSchedule && !isValidTimeRange(formStartTime, formEndTime);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    if (!formTitle.trim()) {
      onShowToast?.('Vui lòng nhập tiêu đề công việc.');
      return;
    }
    if (formTitle.trim().length > 255) {
      onShowToast?.('Tiêu đề công việc nhóm không được vượt quá 255 ký tự.');
      return;
    }
    if (formDesc.trim().length > 5000) {
      onShowToast?.('Mô tả công việc nhóm không được vượt quá 5.000 ký tự.');
      return;
    }
    if (hasInvalidTimeRange) {
      onShowToast?.('Giờ kết thúc phải lớn hơn giờ bắt đầu.');
      return;
    }

    const trimmedSp = formStoryPoints.trim();
    let parsedPoints: number | null = null;
    if (trimmedSp !== '') {
      const n = Number(trimmedSp);
      if (!Number.isInteger(n) || n < 0 || n > 100) {
        onShowToast?.('Story Points phải là số nguyên từ 0 đến 100.');
        return;
      }
      parsedPoints = n;
    }

    const startIso = formHasSchedule ? toLocalOffsetIso(formDate, formStartTime) : null;
    const endIso = formHasSchedule ? toLocalOffsetIso(formDate, formEndTime) : null;
    const dueIso = formHasDueDate ? toLocalOffsetIso(formDueDate, '23:59') : null;
    const assigneeIdNum = formAssigneeId ? Number(formAssigneeId) : null;

    setIsSaving(true);
    try {
      if (issue) {
        const payload: UpsertTeamIssuePayload = {
          title: formTitle.trim(),
          description: formDesc.trim(),
          issueType: formType,
          boardStatus: formStatus,
          priority: formPriority,
          storyPoints: parsedPoints,
          clearStoryPoints: parsedPoints === null,
          assigneeId: assigneeIdNum,
          clearAssignee: assigneeIdNum === null,
          startTime: startIso,
          endTime: endIso,
          clearSchedule: !formHasSchedule,
          dueDate: dueIso,
          clearDueDate: !formHasDueDate,
        };
        const updated = await teamWorkspaceService.updateIssue(workspace.id, issue.id, payload);
        await onSaved(updated, false);
        onShowToast?.(`Đã cập nhật ${updated.issueKey}!`);
      } else {
        const created = await teamWorkspaceService.createIssue(workspace.id, {
          title: formTitle.trim(),
          description: formDesc.trim(),
          issueType: formType,
          boardStatus: formStatus,
          priority: formPriority,
          storyPoints: parsedPoints,
          assigneeId: assigneeIdNum,
          startTime: startIso,
          endTime: endIso,
          dueDate: dueIso,
        });

        let savedPendingCount = 0;
        if (pendingSubtasks.length > 0) {
          for (const st of pendingSubtasks) {
            try {
              await subtaskService.createSubtask(created.id, {
                title: st.title,
                durationMinutes: st.durationMinutes || 15,
              });
              savedPendingCount++;
            } catch {}
          }
        }
        const finalIssue: TeamIssueItem =
          savedPendingCount > 0 ? { ...created, subtasksCount: savedPendingCount } : created;
        await onSaved(finalIssue, true);
        onShowToast?.(`Đã tạo công việc ${created.issueKey}!`);
      }
      onClose();
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, 'Không thể lưu công việc nhóm.'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleAddSubtask = async () => {
    const title = newSubtaskTitle.trim();
    if (!title) return;
    setNewSubtaskTitle('');

    if (issue) {
      try {
        const created = await subtaskService.createSubtask(issue.id, { title, durationMinutes: 15 });
        const nextList = [...subtasks, created];
        setSubtasks(nextList);
        onCountsChanged(issue.id, {
          subtasksCount: nextList.length,
          completedSubtasksCount: nextList.filter((s) => s.isCompleted).length,
        });
        onShowToast?.('Đã thêm việc nhỏ mới.');
      } catch (err: any) {
        onShowToast?.(formatApiErrorMessage(err, 'Không thể thêm bước con.'));
      }
    } else {
      setPendingSubtasks((prev) => [...prev, { title, durationMinutes: 15 }]);
    }
  };

  const handleToggleSubtask = async (subtask: Subtask) => {
    if (!issue) return;
    try {
      const updated = await subtaskService.toggleSubtask(subtask.id);
      const nextList = subtasks.map((s) => (s.id === updated.id ? updated : s));
      setSubtasks(nextList);
      onCountsChanged(issue.id, {
        subtasksCount: nextList.length,
        completedSubtasksCount: nextList.filter((s) => s.isCompleted).length,
      });
      onShowToast?.(updated.isCompleted ? 'Đã hoàn thành việc nhỏ.' : 'Đã mở lại việc nhỏ.');
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, 'Không thể cập nhật checklist.'));
    }
  };

  const handleDeleteSubtask = async (subtaskId: number) => {
    if (!issue) return;
    try {
      await subtaskService.deleteSubtask(subtaskId);
      const nextList = subtasks.filter((s) => s.id !== subtaskId);
      setSubtasks(nextList);
      onCountsChanged(issue.id, {
        subtasksCount: nextList.length,
        completedSubtasksCount: nextList.filter((s) => s.isCompleted).length,
      });
      onShowToast?.('Đã xóa việc nhỏ.');
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, 'Không thể xóa bước con.'));
    }
  };

  const handleAiBreakdown = async () => {
    if (!formTitle.trim()) {
      onShowToast?.('Vui lòng nhập tiêu đề công việc để AI phân rã bước thực hiện.');
      return;
    }
    setIsGeneratingSubtasks(true);
    try {
      const generated = await subtaskService.breakdownWithAi(issue?.id, {
        title: formTitle.trim(),
        description: formDesc.trim(),
        durationMinutes: 60,
      });
      if (issue) {
        const refreshed = await subtaskService.getSubtasks(issue.id);
        setSubtasks(refreshed);
        onCountsChanged(issue.id, {
          subtasksCount: refreshed.length,
          completedSubtasksCount: refreshed.filter((s) => s.isCompleted).length,
        });
      } else {
        setPendingSubtasks((prev) => [
          ...prev,
          ...generated.map((s) => ({ title: s.title, durationMinutes: s.durationMinutes || 15 })),
        ]);
      }
      onShowToast?.(`AI đã phân rã ${generated.length} bước thực hiện.`);
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, 'AI phân rã đang bận, thử lại sau.'));
    } finally {
      setIsGeneratingSubtasks(false);
    }
  };

  const activeChecklistTotal = issue ? subtasks.length : pendingSubtasks.length;
  const activeChecklistDone = issue ? subtasks.filter((s) => s.isCompleted).length : 0;
  const checklistPct = activeChecklistTotal > 0 ? Math.round((activeChecklistDone / activeChecklistTotal) * 100) : 0;

  return createPortal(
    <div className={`team-modal-backdrop${isClosing ? ' is-closing' : ''}`} onClick={onClose}>
      <div
        className={`team-modal team-issue-modal${isClosing ? ' is-closing' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={issue ? 'Chỉnh sửa công việc nhóm' : 'Tạo công việc nhóm mới'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="team-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            {issue && <span className="workspace-key-pill">{issue.issueKey}</span>}
            <div style={{ minWidth: 0 }}>
              <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: 'var(--text)' }}>
                {issue ? 'Chi tiết công việc nhóm' : 'Tạo công việc nhóm mới'}
              </h3>
              {issue?.reporterName && (
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                  Người tạo: {issue.reporterName}
                </span>
              )}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {issue && onShareIssue && (
              <button
                type="button"
                className="team-btn-secondary"
                style={{ height: 30, padding: '0 10px', fontSize: '0.76rem' }}
                onClick={() => onShareIssue(issue)}
                title="Chia sẻ hoặc mời thêm người xem/chỉnh sửa lịch trình này"
              >
                <Share2 size={13} />
                <span>Chia sẻ lịch</span>
              </button>
            )}
            <button type="button" className="team-col-add-btn" onClick={onClose} aria-label="Đóng">
              <X size={16} />
            </button>
          </div>
        </div>

        <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
          <div className="team-modal-body">
            {/* Title */}
            <div className="team-form-field">
              <label className="team-form-label" htmlFor="team-issue-title">Tiêu đề *</label>
              <input
                id="team-issue-title"
                type="text"
                required
                maxLength={255}
                autoFocus
                className="team-form-input"
                placeholder="VD: Thiết kế API phân quyền thành viên..."
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
              />
            </div>

            {/* Type / Status / Priority */}
            <div className="team-modal-grid-3">
              <div className="team-form-field">
                <label className="team-form-label">Loại</label>
                <HoverSelect
                  className="form-select team-form-select"
                  value={formType}
                  onChange={(e) => setFormType(e.target.value as TeamIssueType)}
                  aria-label="Loại công việc"
                >
                  <option value="TASK">Task</option>
                  <option value="STORY">Story</option>
                  <option value="BUG">Bug</option>
                  <option value="MEETING">Họp nhóm</option>
                </HoverSelect>
              </div>

              <div className="team-form-field">
                <label className="team-form-label">Trạng thái</label>
                <HoverSelect
                  className="form-select team-form-select"
                  value={formStatus}
                  onChange={(e) => setFormStatus(e.target.value as TeamBoardStatus)}
                  aria-label="Trạng thái công việc"
                >
                  {formStatus === 'BACKLOG' && <option value="BACKLOG">Backlog</option>}
                  {BOARD_COLUMNS.map((c) => (
                    <option key={c.id} value={c.id}>{c.label}</option>
                  ))}
                </HoverSelect>
              </div>

              <div className="team-form-field">
                <label className="team-form-label">Độ ưu tiên</label>
                <HoverSelect
                  className="form-select team-form-select"
                  value={formPriority}
                  onChange={(e) => setFormPriority(e.target.value as TeamPriority)}
                  aria-label="Độ ưu tiên"
                >
                  <option value="LOW">Thấp</option>
                  <option value="MEDIUM">Trung bình</option>
                  <option value="HIGH">Cao</option>
                  <option value="URGENT">Khẩn cấp</option>
                </HoverSelect>
              </div>
            </div>

            {/* Assignee + Story Points + Due Date */}
            <div className="team-modal-grid-3 team-assign-due-grid">
              <div className="team-form-field">
                <label className="team-form-label">Người phụ trách</label>
                <div className="team-assignee-picker" ref={assigneeDropdownRef}>
                  <button
                    type="button"
                    className={`team-assignee-trigger${assigneeOpen ? ' is-open' : ''}`}
                    onClick={() => {
                      setAssigneeOpen((prev) => !prev);
                      setAssigneeSearch('');
                    }}
                    aria-haspopup="listbox"
                    aria-expanded={assigneeOpen}
                    aria-label="Người phụ trách"
                  >
                    <span className="team-assignee-trigger-content">
                      {selectedAssignee ? (
                        <>
                          <span className="team-assignee-avatar">
                            {selectedAssignee.avatarUrl ? (
                              <img src={selectedAssignee.avatarUrl} alt={selectedAssignee.fullName} />
                            ) : (
                              getInitials(selectedAssignee.fullName, selectedAssignee.email)
                            )}
                          </span>
                          <span className="team-assignee-name">{selectedAssignee.fullName}</span>
                        </>
                      ) : (
                        <>
                          <span className="team-assignee-avatar is-empty">
                            <User size={12} />
                          </span>
                          <span className="team-assignee-name is-placeholder">Chưa phân công</span>
                        </>
                      )}
                    </span>
                    <ChevronDown size={14} className={`team-assignee-chevron${assigneeOpen ? ' is-open' : ''}`} />
                  </button>

                  {assigneeOpen && (
                    <div className="team-assignee-menu" role="listbox">
                      <div className="team-assignee-search-wrap">
                        <Search size={13} className="team-assignee-search-icon" />
                        <input
                          type="text"
                          className="team-assignee-search-input"
                          placeholder="Tìm tên thành viên..."
                          value={assigneeSearch}
                          onChange={(e) => setAssigneeSearch(e.target.value)}
                          autoFocus
                        />
                        {assigneeSearch && (
                          <button
                            type="button"
                            className="team-assignee-search-clear"
                            onClick={() => setAssigneeSearch('')}
                            aria-label="Xóa tìm kiếm"
                          >
                            <X size={12} />
                          </button>
                        )}
                      </div>

                      <div className="team-assignee-list">
                        {!assigneeSearch.trim() && (
                          <button
                            type="button"
                            role="option"
                            aria-selected={formAssigneeId === ''}
                            className={`team-assignee-option${formAssigneeId === '' ? ' is-selected' : ''}`}
                            onClick={() => {
                              setFormAssigneeId('');
                              setAssigneeOpen(false);
                            }}
                          >
                            <span className="team-assignee-avatar is-empty">
                              <User size={12} />
                            </span>
                            <span className="team-assignee-option-name">Chưa phân công</span>
                            {formAssigneeId === '' && <Check size={14} className="team-assignee-check" />}
                          </button>
                        )}

                        {filteredAssignees.length === 0 ? (
                          <div className="team-assignee-empty">Không tìm thấy thành viên khớp tên</div>
                        ) : (
                          filteredAssignees.map((m) => {
                            const isSelected = String(m.userId) === formAssigneeId;
                            return (
                              <button
                                key={m.userId}
                                type="button"
                                role="option"
                                aria-selected={isSelected}
                                className={`team-assignee-option${isSelected ? ' is-selected' : ''}`}
                                onClick={() => {
                                  setFormAssigneeId(String(m.userId));
                                  setAssigneeOpen(false);
                                }}
                              >
                                <span className="team-assignee-avatar">
                                  {m.avatarUrl ? (
                                    <img src={m.avatarUrl} alt={m.fullName} />
                                  ) : (
                                    getInitials(m.fullName, m.email)
                                  )}
                                </span>
                                <span className="team-assignee-option-name">{m.fullName}</span>
                                {isSelected && <Check size={14} className="team-assignee-check" />}
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="team-form-field">
                <label className="team-form-label">Story Points (SP)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  className="team-form-input"
                  placeholder="VD: 1, 2, 3, 5, 8"
                  value={formStoryPoints}
                  onChange={(e) => setFormStoryPoints(e.target.value)}
                />
              </div>

              <div className="team-form-field">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                  <label className="team-form-label">Hạn chót</label>
                  {formHasDueDate && (
                    <button
                      type="button"
                      className="team-clear-link"
                      onClick={() => setFormHasDueDate(false)}
                    >
                      Bỏ hạn
                    </button>
                  )}
                </div>
                {formHasDueDate ? (
                  <DateInput value={formDueDate} onChange={setFormDueDate} ariaLabel="Hạn chót" />
                ) : (
                  <button
                    type="button"
                    className="team-outline-dashed-btn"
                    onClick={() => {
                      setFormDueDate(formHasSchedule ? formDate : toLocalDateInput(new Date()));
                      setFormHasDueDate(true);
                    }}
                  >
                    <Calendar size={13} />
                    <span>+ Đặt hạn chót</span>
                  </button>
                )}
              </div>
            </div>

            {/* Schedule Block */}
            <div className={`team-schedule-card${formHasSchedule ? ' is-active' : ''}`}>
              <div
                className="team-schedule-toggle-row"
                role="switch"
                aria-checked={formHasSchedule}
                tabIndex={0}
                onClick={() => setFormHasSchedule((prev) => !prev)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setFormHasSchedule((prev) => !prev);
                  }
                }}
              >
                <span className="team-schedule-toggle-label">
                  <Clock size={15} style={{ color: 'var(--primary)' }} />
                  <span>Đặt lịch trên Lịch trình nhóm</span>
                </span>
                <span className={`team-switch-track${formHasSchedule ? ' is-on' : ''}`}>
                  <span className="team-switch-thumb" />
                </span>
              </div>

              {formHasSchedule && (
                <>
                  <div className="team-modal-grid-3">
                    <div className="team-form-field">
                      <label className="team-form-label">Ngày</label>
                      <DateInput value={formDate} onChange={setFormDate} ariaLabel="Ngày thực hiện" />
                    </div>
                    <div className="team-form-field">
                      <label className="team-form-label">Bắt đầu</label>
                      <Time24Input
                        value={formStartTime}
                        maxTime="23:55"
                        onChange={(val) => {
                          const safeStart = clampStartTime(val);
                          setFormStartTime(safeStart);
                          setFormEndTime((prev) => ensureValidEndTime(safeStart, prev, 60));
                        }}
                      />
                    </div>
                    <div className="team-form-field">
                      <label className="team-form-label">Kết thúc</label>
                      <Time24Input
                        value={formEndTime}
                        minTime={formStartTime}
                        align="right"
                        onChange={(val) => {
                          if (isValidTimeRange(formStartTime, val)) setFormEndTime(val);
                        }}
                      />
                    </div>
                  </div>

                  {scheduleConflicts.length > 0 && (
                    <div className="team-conflict-alert" role="status">
                      <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                      <span>
                        Khung giờ này trùng với {scheduleConflicts.length} lịch khác trong nhóm (
                        {scheduleConflicts.map((c) => `${c.issueKey}: ${c.title}`).slice(0, 2).join(', ')}
                        {scheduleConflicts.length > 2 ? '...' : ''}).
                      </span>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Description */}
            <div className="team-form-field">
              <label className="team-form-label">Mô tả chi tiết</label>
              <textarea
                maxLength={5000}
                className="team-form-textarea"
                placeholder="Ghi chú yêu cầu, tiêu chí hoàn thành hoặc link họp..."
                value={formDesc}
                onChange={(e) => setFormDesc(e.target.value)}
              />
            </div>

            {/* Checklist Subtasks + AI Breakdown */}
            <div className="team-section-card">
              <div className="team-section-head">
                <span className="team-section-title">
                  <CheckSquare size={14} style={{ color: 'var(--primary)' }} />
                  <span>
                    Checklist việc con {activeChecklistTotal > 0 ? `(${activeChecklistDone}/${activeChecklistTotal})` : ''}
                  </span>
                </span>
                <button
                  type="button"
                  className="team-ai-breakdown-btn"
                  onClick={handleAiBreakdown}
                  disabled={isGeneratingSubtasks}
                >
                  {isGeneratingSubtasks ? (
                    <>
                      <Loader2 size={12} className="auth-spin" />
                      <span>Đang phân rã...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles size={12} />
                      <span>AI Phân rã</span>
                    </>
                  )}
                </button>
              </div>

              {activeChecklistTotal > 0 && (
                <div className="team-subtask-bar">
                  <div className="team-subtask-fill" style={{ width: `${checklistPct}%` }} />
                </div>
              )}

              {isLoadingSubtasks ? (
                <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', padding: '6px 0' }}>
                  Đang tải checklist...
                </div>
              ) : issue ? (
                subtasks.length > 0 && (
                  <div className="team-subtask-list">
                    {subtasks.map((st) => (
                      <div key={st.id} className="team-subtask-item">
                        <div
                          onClick={() => handleToggleSubtask(st)}
                          style={{ display: 'flex', alignItems: 'center', gap: 7, flex: 1, minWidth: 0, cursor: 'pointer' }}
                        >
                          {st.isCompleted ? (
                            <CheckCircle2 size={14} color="#10B981" style={{ flexShrink: 0 }} />
                          ) : (
                            <Circle size={14} color="var(--text-muted)" style={{ flexShrink: 0 }} />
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
                            {st.title} {st.durationMinutes ? `(${st.durationMinutes}p)` : ''}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteSubtask(st.id)}
                          className="team-icon-muted-btn"
                          aria-label="Xóa việc con"
                        >
                          <X size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                )
              ) : (
                pendingSubtasks.length > 0 && (
                  <div className="team-subtask-list">
                    {pendingSubtasks.map((st, idx) => (
                      <div key={idx} className="team-subtask-item">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 7, flex: 1, minWidth: 0 }}>
                          <Circle size={14} color="var(--text-muted)" style={{ flexShrink: 0 }} />
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {st.title} ({st.durationMinutes}p)
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setPendingSubtasks((prev) => prev.filter((_, i) => i !== idx))}
                          className="team-icon-muted-btn"
                          aria-label="Xóa bước"
                        >
                          <X size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                )
              )}

              <div className="team-add-inline-row">
                <input
                  type="text"
                  maxLength={255}
                  className="team-form-input"
                  placeholder="Thêm bước thực hiện mới..."
                  value={newSubtaskTitle}
                  onChange={(e) => setNewSubtaskTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddSubtask();
                    }
                  }}
                />
                <button type="button" className="team-btn-secondary" onClick={handleAddSubtask}>
                  + Thêm
                </button>
              </div>
            </div>
          </div>

          <div className="team-modal-footer">
            <div>
              {canDeleteIssue && issue && (
                <button
                  type="button"
                  className="team-btn-danger-outline"
                  onClick={() => onRequestDelete(issue)}
                >
                  <Trash2 size={14} />
                  <span>Xóa việc</span>
                </button>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button type="button" className="team-btn-secondary" onClick={onClose}>
                Hủy
              </button>
              <button type="submit" className="team-btn-primary" disabled={isSaving || hasInvalidTimeRange}>
                {isSaving ? <Loader2 size={14} className="auth-spin" /> : <Check size={14} />}
                <span>{issue ? 'Lưu thay đổi' : 'Tạo công việc'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
