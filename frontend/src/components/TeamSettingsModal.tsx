import React, { useEffect, useState } from 'react';
import { getTeamLabels, useTeamTranslation } from './teamWorkspaceUtils';
import { createPortal } from 'react-dom';
import { X, Loader2, Save, Trash2, LogOut, Settings, Crown, ShieldCheck, ShieldAlert } from 'lucide-react';
import { TeamWorkspaceSummary, teamWorkspaceService } from '../services/teamWorkspaceService';
import { useModalAnimation } from '../hooks/useModalAnimation';
import { formatApiErrorMessage } from '../utils/apiErrorHandler';
import HoverSelect from './HoverSelect';

interface TeamSettingsModalProps {
  isOpen: boolean;
  workspace: TeamWorkspaceSummary;
  onClose: () => void;
  onUpdated: (ws: TeamWorkspaceSummary) => void;
  onRequestDeleteWorkspace: () => void;
  onRequestLeaveWorkspace: () => void;
  onShowToast?: (msg: string) => void;
}

export default function TeamSettingsModal({
  isOpen,
  workspace,
  onClose,
  onUpdated,
  onRequestDeleteWorkspace,
  onRequestLeaveWorkspace,
  onShowToast,
}: TeamSettingsModalProps) {
  const { tr } = useTeamTranslation();
  const { roles } = getTeamLabels(tr);
  const { shouldRender, isClosing } = useModalAnimation(isOpen, 200);
  const [name, setName] = useState(workspace.name);
  const [projectKey, setProjectKey] = useState(workspace.projectKey);
  const [description, setDescription] = useState(workspace.description || '');
  const [isSaving, setIsSaving] = useState(false);
  const [transferTargetId, setTransferTargetId] = useState('');
  const [isTransferConfirm, setIsTransferConfirm] = useState(false);
  const [isTransferring, setIsTransferring] = useState(false);
  const [aiAllowed, setAiAllowed] = useState(workspace.aiAllowed !== false);
  const [isUpdatingAi, setIsUpdatingAi] = useState(false);

  const canEdit = workspace.myRole === 'OWNER' || workspace.myRole === 'ADMIN';
  const isOwner = workspace.myRole === 'OWNER';
  const transferableMembers = workspace.members.filter((m) => m.role !== 'OWNER');

  useEffect(() => {
    if (isOpen) {
      setName(workspace.name);
      setProjectKey(workspace.projectKey);
      setDescription(workspace.description || '');
      setAiAllowed(workspace.aiAllowed !== false);
      setTransferTargetId('');
      setIsTransferConfirm(false);
    }
  }, [isOpen, workspace]);

  const handleToggleAiPermission = async () => {
    if (!canEdit || isUpdatingAi) return;
    const next = !aiAllowed;
    setAiAllowed(next);
    setIsUpdatingAi(true);
    try {
      const updated = await teamWorkspaceService.updateAiPermission(workspace.id, next);
      onUpdated(updated);
      onShowToast?.(
        next
          ? tr(`Đã bật quyền Trợ lý AI cho nhóm "${updated.name}".`, `Enabled AI Assistant access for "${updated.name}".`)
          : tr(`Đã khóa quyền Trợ lý AI đối với nhóm "${updated.name}".`, `Disabled AI Assistant access for "${updated.name}".`),
      );
    } catch (err: any) {
      setAiAllowed(!next);
      onShowToast?.(formatApiErrorMessage(err, tr('Không thể cập nhật quyền AI của nhóm.', 'Could not update AI Assistant access for this team.')));
    } finally {
      setIsUpdatingAi(false);
    }
  };

  const handleTransferOwnership = async () => {
    if (!isOwner || !transferTargetId || isTransferring) return;
    setIsTransferring(true);
    try {
      const updated = await teamWorkspaceService.transferOwnership(workspace.id, Number(transferTargetId));
      onUpdated(updated);
      onShowToast?.(tr('Đã chuyển nhượng quyền Trưởng nhóm thành công.', 'Transferred team ownership.'));
      onClose();
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, tr('Không thể chuyển quyền Trưởng nhóm.', 'Could not transfer team ownership.')));
    } finally {
      setIsTransferring(false);
    }
  };

  if (!shouldRender || typeof document === 'undefined') return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !name.trim() || isSaving) return;
    if (name.trim().length > 100) {
      onShowToast?.(tr('Tên dự án / nhóm không được vượt quá 100 ký tự.', 'The project or team name cannot exceed 100 characters.'));
      return;
    }
    if (projectKey.trim() && projectKey.trim().length < 2) {
      onShowToast?.(tr('Mã dự án cần tối thiểu 2 ký tự chữ hoặc số.', 'The project key needs at least two letters or digits.'));
      return;
    }
    if (description.trim().length > 500) {
      onShowToast?.(tr('Mô tả nhóm không được vượt quá 500 ký tự.', 'The team description cannot exceed 500 characters.'));
      return;
    }
    setIsSaving(true);
    try {
      const updated = await teamWorkspaceService.updateTeamWorkspace(workspace.id, {
        name: name.trim(),
        projectKey: projectKey.trim() || undefined,
        description: description.trim(),
      });
      onUpdated(updated);
      onShowToast?.(tr(`Đã lưu thông tin dự án nhóm "${updated.name}" (${updated.projectKey}).`, `Saved team workspace "${updated.name}" (${updated.projectKey}).`));
      onClose();
    } catch (err: any) {
      onShowToast?.(formatApiErrorMessage(err, tr('Không thể cập nhật thông tin nhóm.', 'Could not update the team workspace.')));
    } finally {
      setIsSaving(false);
    }
  };

  return createPortal(
    <div
      className={`team-modal-backdrop${isClosing ? ' is-closing' : ''}`}
      onClick={onClose}
    >
      <div
        className={`team-modal team-settings-modal${isClosing ? ' is-closing' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={tr('Cài đặt không gian nhóm', 'Team workspace settings')}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="team-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <div className="team-settings-icon">
              <Settings size={16} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 700, color: 'var(--text)' }}>
                {tr('Cài đặt không gian nhóm', 'Team workspace settings')}
              </h3>
              <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                {tr('Vai trò của bạn: ', 'Your role: ')}{isOwner ? roles.OWNER : workspace.myRole === 'ADMIN' ? roles.ADMIN : roles.MEMBER}
              </span>
            </div>
          </div>
          <button type="button" className="team-col-add-btn" onClick={onClose} aria-label={tr('Đóng', 'Close')}>
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
          <div className="team-modal-body">
            <div className="team-modal-grid-2">
              <div className="team-form-field">
                <label className="team-form-label" htmlFor="team-settings-name">{tr('Tên dự án / nhóm *', 'Project / team name *')}</label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  disabled={!canEdit}
                  className="team-form-input"
                  id="team-settings-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={tr('VD: Đồ án Chuyên ngành', 'e.g. Capstone project')}
                />
              </div>

              <div className="team-form-field">
                <label className="team-form-label" htmlFor="team-settings-key">{tr('Mã dự án (tiền tố mã việc)', 'Project key (work item prefix)')}</label>
                <input
                  type="text"
                  maxLength={8}
                  disabled={!canEdit}
                  className="team-form-input"
                  id="team-settings-key"
                  value={projectKey}
                  onChange={(e) => setProjectKey(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                  placeholder={tr('VD: SMT', 'e.g. SMT')}
                />
              </div>
            </div>

            <div className="team-form-field">
              <label className="team-form-label" htmlFor="team-settings-description">{tr('Mô tả mục tiêu dự án', 'Project goals')}</label>
              <textarea
                maxLength={500}
                disabled={!canEdit}
                className="team-form-textarea"
                style={{ minHeight: 72 }}
                id="team-settings-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={tr('Mô tả ngắn phạm vi công việc, sprint hiện tại hoặc link tài liệu nhóm...', 'Briefly describe the scope, current sprint, or team document links...')}
              />
            </div>

            <div
              className="team-form-field"
              style={{
                padding: '11px 13px',
                borderRadius: 12,
                border: '1px solid var(--border-light)',
                background: 'var(--surface-hover, rgba(148,163,184,0.06))',
              }}
            >
              <div
                className="team-schedule-toggle-row"
                role="switch"
                aria-checked={aiAllowed}
                aria-labelledby="team-settings-ai-label"
                tabIndex={canEdit ? 0 : -1}
                style={{ opacity: canEdit ? 1 : 0.72, cursor: canEdit ? 'pointer' : 'default' }}
                onClick={() => {
                  if (canEdit) handleToggleAiPermission();
                }}
                onKeyDown={(e) => {
                  if (canEdit && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    handleToggleAiPermission();
                  }
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
                  <span className="team-schedule-toggle-label" style={{ gap: 7 }}>
                    {aiAllowed ? (
                      <ShieldCheck size={15} style={{ color: '#10B981', flexShrink: 0 }} />
                    ) : (
                      <ShieldAlert size={15} style={{ color: '#EF4444', flexShrink: 0 }} />
                    )}
                    <span id="team-settings-ai-label">{tr('Quyền truy cập Trợ lý AI', 'AI Assistant access')}</span>
                  </span>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: 1.4 }}>
                    {aiAllowed
                      ? tr('Trợ lý AI được phép đọc danh sách công việc và hỗ trợ phân công trong nhóm này.', 'The AI Assistant can read the work item list and help assign work in this team.')
                      : tr('Trợ lý AI đang bị khóa và không thể đọc hay tạo công việc trong nhóm này.', 'The AI Assistant cannot read or create work items in this team.')}
                  </span>
                </div>
                <span className={`team-switch-track${aiAllowed ? ' is-on' : ''}`}>
                  <span className="team-switch-thumb" />
                </span>
              </div>
              {!canEdit && (
                <div style={{ marginTop: 6, fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                  {tr('Chỉ Trưởng nhóm hoặc Phó nhóm mới có thể thay đổi cài đặt này.', 'Only the owner or a team admin can change this setting.')}
                </div>
              )}
            </div>

            {isOwner && transferableMembers.length > 0 && (
              <div className="team-transfer-box">
                <div className="team-transfer-head">
                  <Crown size={14} />
                  <span>{tr('Chuyển nhượng quyền Trưởng nhóm (Owner)', 'Transfer team ownership')}</span>
                </div>
                <p className="team-transfer-desc">
                  {tr('Sau khi chuyển nhượng, bạn sẽ trở thành Phó nhóm của nhóm này.', 'You will become a team admin after the transfer.')}
                </p>
                <div className="team-transfer-controls">
                  <HoverSelect
                    className="team-form-input"
                    value={transferTargetId}
                    onChange={(e) => {
                      setTransferTargetId(e.target.value);
                      setIsTransferConfirm(false);
                    }}
                    aria-label={tr('Chọn thành viên nhận quyền Trưởng nhóm', 'Choose the new team owner')}
                  >
                    <option value="">{tr('-- Chọn thành viên nhận quyền --', '-- Select a member --')}</option>
                    {transferableMembers.map((m) => (
                      <option key={m.userId} value={String(m.userId)}>
                        {m.fullName} ({m.email})
                      </option>
                    ))}
                  </HoverSelect>
                  {!isTransferConfirm ? (
                    <button
                      type="button"
                      className="team-btn-danger-outline"
                      disabled={!transferTargetId}
                      onClick={() => setIsTransferConfirm(true)}
                    >
                      {tr('Chuyển quyền', 'Transfer ownership')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="team-btn-danger-outline"
                      disabled={isTransferring}
                      onClick={handleTransferOwnership}
                    >
                      {isTransferring ? <Loader2 size={13} className="auth-spin" /> : null}
                      <span>{tr('Xác nhận chuyển', 'Confirm transfer')}</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {!canEdit && (
              <div className="team-settings-note">
                {tr('Chỉ Trưởng nhóm hoặc Phó nhóm mới có thể chỉnh sửa tên, mã dự án và mô tả nhóm.', 'Only the owner or a team admin can edit the team name, project key, and description.')}
              </div>
            )}
          </div>

          <div className="team-modal-footer">
            <div>
              {isOwner ? (
                <button
                  type="button"
                  className="team-btn-danger-outline"
                  onClick={onRequestDeleteWorkspace}
                >
                  <Trash2 size={14} />
                  <span>{tr('Xóa nhóm', 'Delete team')}</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="team-btn-danger-outline"
                  onClick={onRequestLeaveWorkspace}
                >
                  <LogOut size={14} />
                  <span>{tr('Rời nhóm', 'Leave team')}</span>
                </button>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button type="button" className="team-btn-secondary" onClick={onClose}>
                {canEdit ? tr('Hủy', 'Cancel') : tr('Đóng', 'Close')}
              </button>
              {canEdit && (
                <button type="submit" className="team-btn-primary" disabled={isSaving || !name.trim()}>
                  {isSaving ? <Loader2 size={14} className="auth-spin" /> : <Save size={14} />}
                  <span>{tr('Lưu thay đổi', 'Save changes')}</span>
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
