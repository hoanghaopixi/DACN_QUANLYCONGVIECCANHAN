import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useLanguage } from '../i18n/LanguageContext';
import { Shield, ShieldAlert, ShieldCheck, X, Check, Lock, Home, Users } from 'lucide-react';
import { WorkspaceItem } from '../services/workspaceService';
import { TeamWorkspaceSummary, teamWorkspaceService } from '../services/teamWorkspaceService';
import { aiPrivacyService } from '../services/aiPrivacyService';
import { useModalAnimation } from '../hooks/useModalAnimation';
import { formatApiErrorMessage } from '../utils/apiErrorHandler';
import './AiPrivacyModal.css';

const EMPTY_TEAM_WORKSPACES: TeamWorkspaceSummary[] = [];

interface AiPrivacyModalProps {
  isOpen: boolean;
  onClose: () => void;
  scope?: 'PERSONAL' | 'TEAM';
  workspaces: WorkspaceItem[];
  activeWorkspace: WorkspaceItem | null;
  teamWorkspaces?: TeamWorkspaceSummary[];
  activeTeamWorkspace?: TeamWorkspaceSummary | null;
  onTeamWorkspaceUpdated?: (ws: TeamWorkspaceSummary) => void;
  onShowToast?: (msg: string) => void;
}

export default function AiPrivacyModal({
  isOpen,
  onClose,
  scope = 'PERSONAL',
  workspaces,
  activeWorkspace,
  teamWorkspaces = EMPTY_TEAM_WORKSPACES,
  activeTeamWorkspace = null,
  onTeamWorkspaceUpdated,
  onShowToast,
}: AiPrivacyModalProps) {
  const { isEnglish } = useLanguage();
  const tr = (vi: string, en: string) => isEnglish ? en : vi;
  const isEnglishRef = useRef(isEnglish);
  isEnglishRef.current = isEnglish;
  const trCurrent = (vi: string, en: string) => isEnglishRef.current ? en : vi;
  const isTeamMode = scope === 'TEAM';
  const { shouldRender, isClosing } = useModalAnimation(isOpen, 200);
  const [allowedIds, setAllowedIds] = useState<number[]>([]);
  const [busyIds, setBusyIds] = useState<number[]>([]);

  useEffect(() => {
    if (!shouldRender) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    if (isTeamMode) {
      setAllowedIds(
        teamWorkspaces
          .filter((w) => w.aiAllowed !== false)
          .map((w) => w.id)
      );
      return () => {
        document.body.style.overflow = prevOverflow;
      };
    }

    setAllowedIds(aiPrivacyService.getAllowedWorkspaceIds(workspaces));
    const unsubscribe = aiPrivacyService.subscribe((ids) => {
      setAllowedIds(ids);
    });
    return () => {
      unsubscribe();
      document.body.style.overflow = prevOverflow;
    };
  }, [shouldRender, isTeamMode, workspaces, teamWorkspaces]);

  if (!shouldRender || typeof document === 'undefined') return null;

  const canManageTeam = (ws: TeamWorkspaceSummary) =>
    ws.myRole === 'OWNER' || ws.myRole === 'ADMIN';

  const handleTogglePersonal = async (wsId: number) => {
    const ws = workspaces.find((w) => w.id === wsId);
    const prevIds = allowedIds;
    const optimisticNext = allowedIds.includes(wsId)
      ? allowedIds.filter((id) => id !== wsId)
      : [...allowedIds, wsId];
    setAllowedIds(optimisticNext);

    try {
      const isNowAllowed = await aiPrivacyService.toggleWorkspace(wsId, workspaces);
      if (ws) ws.aiAllowed = isNowAllowed;
      const wsName = ws ? ws.name : trCurrent(`Không gian #${wsId}`, `Workspace #${wsId}`);
      onShowToast?.(
        isNowAllowed
          ? trCurrent(`Đã cho phép AI truy cập "${wsName}"`, `AI access enabled for "${wsName}"`)
          : trCurrent(`Đã khóa quyền AI tại "${wsName}"`, `AI access disabled for "${wsName}"`)
      );
    } catch {
      setAllowedIds(prevIds);
      onShowToast?.(trCurrent('Không thể cập nhật quyền AI lúc này. Vui lòng thử lại.', "Could not update AI permissions. Please try again."));
    }
  };

  const handleToggleTeam = async (ws: TeamWorkspaceSummary) => {
    if (!canManageTeam(ws)) {
      onShowToast?.(trCurrent('Chỉ Trưởng nhóm hoặc Phó nhóm mới có thể thay đổi quyền AI của nhóm này.', "Only the team owner or an admin can change AI permissions for this team."));
      return;
    }
    if (busyIds.includes(ws.id)) return;
    const nextAllowed = !allowedIds.includes(ws.id);
    const prevIds = allowedIds;
    setAllowedIds(
      nextAllowed
        ? [...allowedIds, ws.id]
        : allowedIds.filter((id) => id !== ws.id)
    );
    setBusyIds((prev) => [...prev, ws.id]);
    try {
      const updated = await teamWorkspaceService.updateAiPermission(ws.id, nextAllowed);
      onTeamWorkspaceUpdated?.(updated);
      onShowToast?.(
        nextAllowed
          ? trCurrent(`Đã cho phép AI truy cập nhóm "${ws.name}"`, `AI access enabled for team "${ws.name}"`)
          : trCurrent(`Đã khóa quyền AI tại nhóm "${ws.name}"`, `AI access disabled for team "${ws.name}"`)
      );
    } catch (err: any) {
      setAllowedIds(prevIds);
      onShowToast?.(formatApiErrorMessage(err, trCurrent('Không thể cập nhật quyền AI của nhóm.', "Could not update team AI permissions.")));
    } finally {
      setBusyIds((prev) => prev.filter((id) => id !== ws.id));
    }
  };

  const handleAllowAll = async () => {
    if (isTeamMode) {
      const manageable = teamWorkspaces.filter((w) => canManageTeam(w) && !allowedIds.includes(w.id));
      if (manageable.length === 0) return;
      const prevIds = allowedIds;
      setAllowedIds((prev) => Array.from(new Set([...prev, ...manageable.map((w) => w.id)])));
      try {
        const results = await Promise.all(
          manageable.map((w) => teamWorkspaceService.updateAiPermission(w.id, true))
        );
        results.forEach((u) => onTeamWorkspaceUpdated?.(u));
        onShowToast?.(trCurrent('Đã cho phép AI truy cập các không gian nhóm bạn quản lý.', "AI access enabled for the team workspaces you manage."));
      } catch (err: any) {
        setAllowedIds(prevIds);
        onShowToast?.(formatApiErrorMessage(err, trCurrent('Không thể lưu quyền AI của nhóm.', "Could not save team AI permissions.")));
      }
      return;
    }

    const prevIds = allowedIds;
    const allIds = workspaces.map((w) => w.id);
    setAllowedIds(allIds);
    try {
      await aiPrivacyService.allowAll(workspaces);
      workspaces.forEach((w) => { w.aiAllowed = true; });
      onShowToast?.(trCurrent('Đã cho phép AI truy cập tất cả không gian.', "AI access enabled for all workspaces."));
    } catch {
      setAllowedIds(prevIds);
      onShowToast?.(trCurrent('Không thể lưu quyền AI. Vui lòng thử lại.', "Could not save AI permissions. Please try again."));
    }
  };

  const handleLockAllExceptCurrent = async () => {
    if (isTeamMode) {
      const keepId = activeTeamWorkspace?.id;
      const manageable = teamWorkspaces.filter((w) => canManageTeam(w));
      if (manageable.length === 0) {
        onShowToast?.(trCurrent('Chỉ Trưởng nhóm hoặc Phó nhóm mới có thể thay đổi quyền AI.', "Only team owners and admins can change AI permissions."));
        return;
      }
      const prevIds = allowedIds;
      const nextIds = teamWorkspaces
        .filter((w) => (canManageTeam(w) ? w.id === keepId : allowedIds.includes(w.id)))
        .map((w) => w.id);
      setAllowedIds(nextIds);
      try {
        const results = await Promise.all(
          manageable.map((w) => teamWorkspaceService.updateAiPermission(w.id, w.id === keepId))
        );
        results.forEach((u) => onTeamWorkspaceUpdated?.(u));
        onShowToast?.(
          activeTeamWorkspace && canManageTeam(activeTeamWorkspace)
            ? trCurrent(`Chỉ giữ quyền AI tại nhóm "${activeTeamWorkspace.name}".`, `AI access kept only for team "${activeTeamWorkspace.name}".`)
            : trCurrent('Đã khóa quyền AI trên các nhóm bạn quản lý.', "AI access disabled for the teams you manage.")
        );
      } catch (err: any) {
        setAllowedIds(prevIds);
        onShowToast?.(formatApiErrorMessage(err, trCurrent('Không thể lưu quyền AI của nhóm.', "Could not save team AI permissions.")));
      }
      return;
    }

    const prevIds = allowedIds;
    const targetIds = activeWorkspace ? [activeWorkspace.id] : [];
    setAllowedIds(targetIds);
    try {
      await aiPrivacyService.lockAllExcept(activeWorkspace?.id);
      workspaces.forEach((w) => { w.aiAllowed = targetIds.includes(w.id); });
      onShowToast?.(
        activeWorkspace
          ? trCurrent(`Chỉ cho phép AI tại "${activeWorkspace.name}".`, `AI access enabled only for "${activeWorkspace.name}".`)
          : trCurrent('Đã khóa quyền AI ở tất cả không gian.', "AI access disabled for all workspaces.")
      );
    } catch {
      setAllowedIds(prevIds);
      onShowToast?.(trCurrent('Không thể lưu quyền AI. Vui lòng thử lại.', "Could not save AI permissions. Please try again."));
    }
  };

  const itemsCount = isTeamMode ? teamWorkspaces.length : workspaces.length;
  const allowedCount = isTeamMode
    ? teamWorkspaces.filter((w) => allowedIds.includes(w.id)).length
    : allowedIds.length;
  const hasAnyManageableTeam = !isTeamMode || teamWorkspaces.some(canManageTeam);

  return createPortal(
    <div
      className={`apm-overlay${isClosing ? ' is-closing' : ''}`}
      onClick={onClose}
    >
      <div
        className={`apm-shell${isClosing ? ' is-closing' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={isTeamMode ? tr('Quyền AI truy cập Không gian nhóm', "AI access to team workspaces") : tr('Quyền AI truy cập Không gian', "Workspace AI permissions")}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="apm-header">
          <div className="apm-header-left">
            <div className="apm-header-icon">
              <Shield size={18} />
            </div>
            <div style={{ minWidth: 0 }}>
              <h3 className="apm-title">
                {isTeamMode ? tr('Quyền AI truy cập Đội nhóm', "Team AI permissions") : tr('Quyền AI truy cập Không gian', "Workspace AI permissions")}
              </h3>
              <p className="apm-subtitle">
                {isTeamMode
                  ? tr('Kiểm soát quyền Trợ lý AI đọc công việc và hỗ trợ phân công trong từng nhóm', "Control whether the AI assistant can read tasks and suggest assignments in each team")
                  : tr('Kiểm soát dữ liệu mà Trợ lý AI được đọc và xếp lịch', "Control which data the AI assistant can read and schedule")}
              </p>
            </div>
          </div>
          <button type="button" className="apm-close-btn" onClick={onClose} title={tr("Đóng", "Close")} aria-label={tr("Đóng", "Close")}>
            <X size={17} />
          </button>
        </div>

        <div className="apm-body">
          <div className="apm-note">
            <Lock size={14} style={{ color: 'var(--primary)', flexShrink: 0, marginTop: 2 }} />
            <span>
              {isTeamMode ? (
                <>
                  {tr("Nhóm bị", "Teams with")} <strong>{tr("khóa quyền", "AI access disabled")}</strong> {tr("sẽ được cách ly hoàn toàn: Trợ lý AI không đọc công việc và không tạo đầu việc trong nhóm đó.", "are isolated: the AI assistant cannot read or create tasks in those teams.")}
                </>
              ) : (
                <>
                  {tr("Không gian bị", "Workspaces with")} <strong>{tr("khóa quyền", "AI access disabled")}</strong> {tr("sẽ được cách ly hoàn toàn: AI không đọc công việc và không tự xếp lịch vào đó.", "are isolated: AI cannot read tasks or automatically schedule anything there.")}
                </>
              )}
            </span>
          </div>

          <div className="apm-toolbar">
            <span className="apm-count">
              {tr("Đang cho phép", "AI access enabled for")} <strong>{allowedCount}/{itemsCount}</strong> {isTeamMode
                 ? tr('nhóm', itemsCount === 1 ? 'team' : 'teams')
                 : tr('không gian', itemsCount === 1 ? 'workspace' : 'workspaces')}
            </span>
            {hasAnyManageableTeam && itemsCount > 0 && (
              <div className="apm-quick-actions">
                <button type="button" className="apm-quick-btn" onClick={handleAllowAll}>
                  {tr("Cho phép tất cả", "Allow all")}
                </button>
                <button type="button" className="apm-quick-btn" onClick={handleLockAllExceptCurrent}>
                  {tr("Chỉ hiện tại", "Only current")}
                </button>
              </div>
            )}
          </div>

          <div className="apm-list">
            {isTeamMode ? (
              teamWorkspaces.length === 0 ? (
                <div style={{ padding: '18px 8px', textAlign: 'center', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                  {tr("Bạn chưa tham gia không gian nhóm nào.", "You haven't joined a team workspace yet.")}
                </div>
              ) : (
                teamWorkspaces.map((ws) => {
                  const isAllowed = allowedIds.includes(ws.id);
                  const isCurrent = activeTeamWorkspace?.id === ws.id;
                  const canManage = canManageTeam(ws);

                  return (
                    <div key={ws.id} className={`apm-row${!isAllowed ? ' is-locked' : ''}`}>
                      <div className="apm-row-left">
                        <div className="apm-ws-icon">
                          {isAllowed ? <Users size={15} /> : <Lock size={15} />}
                        </div>
                        <div className="apm-ws-info">
                          <div className="apm-ws-name-row">
                            <span className="apm-ws-name" title={`${ws.name} (${ws.projectKey})`}>
                              {ws.name}
                            </span>
                            {isCurrent && <span className="apm-current-tag">{tr("Đang chọn", "Current")}</span>}
                          </div>
                          <div className="apm-ws-status">
                            {isAllowed ? (
                              <>
                                <ShieldCheck size={12} />
                                <span>{tr("Cho phép AI hỗ trợ nhóm", "AI can assist this team")}{!canManage ? tr(' · Thành viên', " · Member") : ''}</span>
                              </>
                            ) : (
                              <>
                                <ShieldAlert size={12} />
                                <span>{tr("Đã khóa với AI", "AI access disabled")}{!canManage ? tr(' · Chỉ Trưởng/Phó nhóm', " · Owner or admin only") : ''}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={isAllowed}
                        disabled={!canManage || busyIds.includes(ws.id)}
                        style={{ opacity: canManage ? 1 : 0.55, cursor: canManage ? 'pointer' : 'not-allowed' }}
                        className={`apm-switch${isAllowed ? ' is-on' : ''}`}
                        onClick={() => handleToggleTeam(ws)}
                        aria-label={tr(`Quyền AI: ${ws.name}`, `AI access: ${ws.name}`)}
                        title={
                          !canManage
                            ? tr('Chỉ Trưởng nhóm hoặc Phó nhóm mới có thể thay đổi quyền AI', "Only team owners and admins can change AI permissions")
                            : isAllowed
                              ? tr('Khóa quyền AI của nhóm', "Disable AI access for this team")
                              : tr('Cho phép AI truy cập nhóm', "Enable AI access for this team")
                        }
                      >
                        <span className="apm-switch-thumb">
                          {isAllowed ? (
                            <Check size={10} style={{ color: '#059669' }} />
                          ) : (
                            <Lock size={9} style={{ color: '#64748B' }} />
                          )}
                        </span>
                      </button>
                    </div>
                  );
                })
              )
            ) : (
              workspaces.map((ws) => {
                const isAllowed = allowedIds.includes(ws.id);
                const isCurrent = activeWorkspace?.id === ws.id;

                return (
                  <div key={ws.id} className={`apm-row${!isAllowed ? ' is-locked' : ''}`}>
                    <div className="apm-row-left">
                      <div className="apm-ws-icon">
                        {isAllowed ? <Home size={15} /> : <Lock size={15} />}
                      </div>
                      <div className="apm-ws-info">
                        <div className="apm-ws-name-row">
                          <span className="apm-ws-name" title={ws.name}>{ws.name}</span>
                          {isCurrent && <span className="apm-current-tag">{tr("Đang chọn", "Current")}</span>}
                        </div>
                        <div className="apm-ws-status">
                          {isAllowed ? (
                            <>
                              <ShieldCheck size={12} />
                              <span>{tr("Cho phép đọc & lên lịch", "AI can read and schedule tasks")}</span>
                            </>
                          ) : (
                            <>
                              <ShieldAlert size={12} />
                              <span>{tr("Đã khóa với AI", "AI access disabled")}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={isAllowed}
                      className={`apm-switch${isAllowed ? ' is-on' : ''}`}
                      onClick={() => handleTogglePersonal(ws.id)}
                      aria-label={tr(`Quyền AI: ${ws.name}`, `AI access: ${ws.name}`)}
                      title={isAllowed ? tr('Khóa quyền AI', "Disable AI access") : tr('Cho phép AI truy cập', "Enable AI access")}
                    >
                      <span className="apm-switch-thumb">
                        {isAllowed ? (
                          <Check size={10} style={{ color: '#059669' }} />
                        ) : (
                          <Lock size={9} style={{ color: '#64748B' }} />
                        )}
                      </span>
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="apm-footer">
          <button type="button" className="apm-done-btn" onClick={onClose}>
            {tr("Hoàn tất", "Done")}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
