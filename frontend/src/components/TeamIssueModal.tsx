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
  getTeamLabels,
  useTeamTranslation,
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
  const { tr } = useTeamTranslation();
  const { columns, priorities, types } = getTeamLabels(tr);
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
      onShowToast?.(tr('Vui lòng nhập tiêu đề công việc.', 'Enter a work item title.'));
      return;
    }
    if (formTitle.trim().length > 255) {
      onShowToast?.(tr('Tiêu đề công việc nhóm không được vượt quá 255 ký tự.', 'The team work item title cannot exceed 255 characters.'));
      return;
    }
    if (formDesc.trim().length > 5000) {
      onShowToast?.(tr('Mô tả công việc nhóm không được vượt quá 5.000 ký tự.', 'The team work item description cannot exceed 5,000 characters.'));
      return;
    }
    if (hasInvalidTimeRange) {
      onShowToast?.(tr('Giờ kết thúc phải lớn hơn giờ bắt đầu.', 'End time must be after start time.'));
      return;
    }

    const trimmedSp = formStoryPoints.trim();
    let parsedPoints: number | null = null;
    if (trimmedSp !== '') {
      const n = Number(trimmedSp);
      if (!Number.isInteger(n) || n < 0 || n > 100) {
        onShowToast?.(tr('Story Points phải là số nguyên từ 0 đến 100.', 'Story points must be a whole number from 0 to 100.'));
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
        onShowToast?.(tr(`Đã cập nhật ${updated.issueKey}!`, `Updated ${updated.issueKey}!`));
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
        onShowToast?.(tr(`Đã tạo công việc ${created.issueKey}!`, `Created work item ${created.issueKey}!`));
      }
      onClose();
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, tr('Không thể lưu công việc nhóm.', 'Could not save the team work item.')));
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
        onShowToast?.(tr('Đã thêm việc nhỏ mới.', 'Added a checklist step.'));
      } catch (err: any) {
        onShowToast?.(formatApiErrorMessage(err, tr('Không thể thêm bước con.', 'Could not add the checklist step.')));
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
      onShowToast?.(updated.isCompleted ? tr('Đã hoàn thành việc nhỏ.', 'Completed the checklist step.') : tr('Đã mở lại việc nhỏ.', 'Reopened the checklist step.'));
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, tr('Không thể cập nhật checklist.', 'Could not update the checklist.')));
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
      onShowToast?.(tr('Đã xóa việc nhỏ.', 'Deleted the checklist step.'));
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, tr('Không thể xóa bước con.', 'Could not delete the checklist step.')));
    }
  };

  const handleAiBreakdown = async () => {
    if (!formTitle.trim()) {
      onShowToast?.(tr('Vui lòng nhập tiêu đề công việc để AI phân rã bước thực hiện.', 'Enter a work item title before generating checklist steps with AI.'));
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
      onShowToast?.(tr(`AI đã phân rã ${generated.length} bước thực hiện.`, `AI generated ${generated.length} ${generated.length === 1 ? 'step' : 'steps'}.`));
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, tr('AI phân rã đang bận, thử lại sau.', 'AI checklist generation is busy. Try again later.')));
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
        aria-label={issue ? tr('Chỉnh sửa công việc nhóm', 'Edit team work item') : tr('Tạo công việc nhóm mới', 'Create a new team work item')}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="team-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            {issue && <span className="workspace-key-pill">{issue.issueKey}</span>}
            <div style={{ minWidth: 0 }}>
              <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: 'var(--text)' }}>
                {issue ? tr('Chi tiết công việc nhóm', 'Team work item details') : tr('Tạo công việc nhóm mới', 'Create a new team work item')}
              </h3>
              {issue?.reporterName && (
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                  {tr('Người tạo: ', 'Created by: ')}{issue.reporterName}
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
                title={tr('Chia sẻ hoặc mời thêm người xem/chỉnh sửa lịch trình này', 'Share this schedule or invite others to view or edit it')}
              >
                <Share2 size={13} />
                <span>{tr('Chia sẻ lịch', 'Share schedule')}</span>
              </button>
            )}
            <button type="button" className="team-col-add-btn" onClick={onClose} aria-label={tr('Đóng', 'Close')}>
              <X size={16} />
            </button>
          </div>
        </div>

        <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
          <div className="team-modal-body">
            {/* Title */}
            <div className="team-form-field">
              <label className="team-form-label" htmlFor="team-issue-title">{tr('Tiêu đề *', 'Title *')}</label>
              <input
                id="team-issue-title"
                type="text"
                required
                maxLength={255}
                autoFocus
                className="team-form-input"
                placeholder={tr('VD: Thiết kế API phân quyền thành viên...', 'e.g. Design the member permissions API...')}
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
              />
            </div>

            {/* Type / Status / Priority */}
            <div className="team-modal-grid-3">
              <div className="team-form-field">
                <label className="team-form-label">{tr('Loại', 'Type')}</label>
                <HoverSelect
                  className="form-select team-form-select"
                  value={formType}
                  onChange={(e) => setFormType(e.target.value as TeamIssueType)}
                  aria-label={tr('Loại công việc', 'Work item type')}
                >
                  <option value="TASK">Task</option>
                  <option value="STORY">Story</option>
                  <option value="BUG">Bug</option>
                  <option value="MEETING">{types.MEETING}</option>
                </HoverSelect>
              </div>

              <div className="team-form-field">
                <label className="team-form-label">{tr('Trạng thái', 'Status')}</label>
                <HoverSelect
                  className="form-select team-form-select"
                  value={formStatus}
                  onChange={(e) => setFormStatus(e.target.value as TeamBoardStatus)}
                  aria-label={tr('Trạng thái công việc', 'Work item status')}
                >
                  {formStatus === 'BACKLOG' && <option value="BACKLOG">Backlog</option>}
                  {columns.map((c) => (
                    <option key={c.id} value={c.id}>{c.label}</option>
                  ))}
                </HoverSelect>
              </div>

              <div className="team-form-field">
                <label className="team-form-label">{tr('Độ ưu tiên', 'Priority')}</label>
                <HoverSelect
                  className="form-select team-form-select"
                  value={formPriority}
                  onChange={(e) => setFormPriority(e.target.value as TeamPriority)}
                  aria-label={tr('Độ ưu tiên', 'Priority')}
                >
                  <option value="LOW">{priorities.LOW}</option>
                  <option value="MEDIUM">{priorities.MEDIUM}</option>
                  <option value="HIGH">{priorities.HIGH}</option>
                  <option value="URGENT">{priorities.URGENT}</option>
                </HoverSelect>
              </div>
            </div>

            {/* Assignee + Story Points + Due Date */}
            <div className="team-modal-grid-3 team-assign-due-grid">
              <div className="team-form-field">
                <label className="team-form-label">{tr('Người phụ trách', 'Assignee')}</label>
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
                    aria-label={tr('Người phụ trách', 'Assignee')}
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
                          <span className="team-assignee-name is-placeholder">{tr('Chưa phân công', 'Unassigned')}</span>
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
                          placeholder={tr('Tìm tên thành viên...', 'Search members by name...')}
                          aria-label={tr('Tìm người phụ trách', 'Search assignees')}
                          value={assigneeSearch}
                          onChange={(e) => setAssigneeSearch(e.target.value)}
                          autoFocus
                        />
                        {assigneeSearch && (
                          <button
                            type="button"
                            className="team-assignee-search-clear"
                            onClick={() => setAssigneeSearch('')}
                            aria-label={tr('Xóa tìm kiếm', 'Clear search')}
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
                            <span className="team-assignee-option-name">{tr('Chưa phân công', 'Unassigned')}</span>
                            {formAssigneeId === '' && <Check size={14} className="team-assignee-check" />}
                          </button>
                        )}

                        {filteredAssignees.length === 0 ? (
                          <div className="team-assignee-empty">{tr('Không tìm thấy thành viên khớp tên', 'No member names match your search')}</div>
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
                <label className="team-form-label" htmlFor="team-issue-points">Story Points (SP)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  className="team-form-input"
                  placeholder={tr('VD: 1, 2, 3, 5, 8', 'e.g. 1, 2, 3, 5, 8')}
                  id="team-issue-points"
                  value={formStoryPoints}
                  onChange={(e) => setFormStoryPoints(e.target.value)}
                />
              </div>

              <div className="team-form-field">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                  <label className="team-form-label">{tr('Hạn chót', 'Due date')}</label>
                  {formHasDueDate && (
                    <button
                      type="button"
                      className="team-clear-link"
                      onClick={() => setFormHasDueDate(false)}
                    >
                      {tr('Bỏ hạn', 'Remove due date')}
                    </button>
                  )}
                </div>
                {formHasDueDate ? (
                  <DateInput value={formDueDate} onChange={setFormDueDate} ariaLabel={tr('Hạn chót', 'Due date')} />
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
                    <span>{tr('+ Đặt hạn chót', '+ Set due date')}</span>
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
                aria-labelledby="team-issue-schedule-label"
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
                  <span id="team-issue-schedule-label">{tr('Đặt lịch trên Lịch trình nhóm', 'Schedule on the team calendar')}</span>
                </span>
                <span className={`team-switch-track${formHasSchedule ? ' is-on' : ''}`}>
                  <span className="team-switch-thumb" />
                </span>
              </div>

              {formHasSchedule && (
                <>
                  <div className="team-modal-grid-3">
                    <div className="team-form-field">
                      <label className="team-form-label">{tr('Ngày', 'Date')}</label>
                      <DateInput value={formDate} onChange={setFormDate} ariaLabel={tr('Ngày thực hiện', 'Scheduled date')} />
                    </div>
                    <div className="team-form-field">
                      <label className="team-form-label" htmlFor="team-issue-start-time">{tr('Bắt đầu', 'Start')}</label>
                      <Time24Input
                        id="team-issue-start-time"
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
                      <label className="team-form-label" htmlFor="team-issue-end-time">{tr('Kết thúc', 'End')}</label>
                      <Time24Input
                        id="team-issue-end-time"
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
                        {tr(
                          `Khung giờ này trùng với ${scheduleConflicts.length} lịch khác trong nhóm (`,
                          `This time overlaps ${scheduleConflicts.length} other team ${scheduleConflicts.length === 1 ? 'item' : 'items'} (`,
                        )}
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
              <label className="team-form-label" htmlFor="team-issue-description">{tr('Mô tả chi tiết', 'Detailed description')}</label>
              <textarea
                maxLength={5000}
                className="team-form-textarea"
                placeholder={tr('Ghi chú yêu cầu, tiêu chí hoàn thành hoặc link họp...', 'Add requirements, completion criteria, or meeting links...')}
                id="team-issue-description"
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
                    {tr('Checklist việc con ', 'Checklist ')}{activeChecklistTotal > 0 ? `(${activeChecklistDone}/${activeChecklistTotal})` : ''}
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
                      <span>{tr('Đang phân rã...', 'Generating steps...')}</span>
                    </>
                  ) : (
                    <>
                      <Sparkles size={12} />
                      <span>{tr('AI Phân rã', 'Generate steps with AI')}</span>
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
                  {tr('Đang tải checklist...', 'Loading checklist...')}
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
                            {st.title} {st.durationMinutes ? `(${st.durationMinutes}${tr('p', ' min')})` : ''}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteSubtask(st.id)}
                          className="team-icon-muted-btn"
                          aria-label={tr('Xóa việc con', 'Delete checklist step')}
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
                            {st.title} ({st.durationMinutes}{tr('p', ' min')})
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setPendingSubtasks((prev) => prev.filter((_, i) => i !== idx))}
                          className="team-icon-muted-btn"
                          aria-label={tr('Xóa bước', 'Delete step')}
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
                  placeholder={tr('Thêm bước thực hiện mới...', 'Add a checklist step...')}
                  aria-label={tr('Tiêu đề bước thực hiện', 'Checklist step title')}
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
                  {tr('+ Thêm', '+ Add')}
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
                  <span>{tr('Xóa việc', 'Delete work item')}</span>
                </button>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button type="button" className="team-btn-secondary" onClick={onClose}>
                {tr('Hủy', 'Cancel')}
              </button>
              <button type="submit" className="team-btn-primary" disabled={isSaving || hasInvalidTimeRange}>
                {isSaving ? <Loader2 size={14} className="auth-spin" /> : <Check size={14} />}
                <span>{issue ? tr('Lưu thay đổi', 'Save changes') : tr('Tạo công việc', 'Create work item')}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
