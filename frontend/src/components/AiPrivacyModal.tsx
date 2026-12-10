import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Shield, ShieldAlert, ShieldCheck, X, Check, Lock, Home, Users } from 'lucide-react';
import { WorkspaceItem } from '../services/workspaceService';
import { TeamWorkspaceSummary, teamWorkspaceService } from '../services/teamWorkspaceService';
import { aiPrivacyService } from '../services/aiPrivacyService';
import { useModalAnimation } from '../hooks/useModalAnimation';
import { formatApiErrorMessage } from '../utils/apiErrorHandler';
import './AiPrivacyModal.css';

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
  teamWorkspaces = [],
  activeTeamWorkspace = null,
  onTeamWorkspaceUpdated,
  onShowToast,
}: AiPrivacyModalProps) {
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
    const wsName = ws ? ws.name : `Không gian #${wsId}`;
    const prevIds = allowedIds;
    const optimisticNext = allowedIds.includes(wsId)
      ? allowedIds.filter((id) => id !== wsId)
      : [...allowedIds, wsId];
    setAllowedIds(optimisticNext);

    try {
      const isNowAllowed = await aiPrivacyService.toggleWorkspace(wsId, workspaces);
      if (ws) ws.aiAllowed = isNowAllowed;
      onShowToast?.(
        isNowAllowed
          ? `Đã cho phép AI truy cập "${wsName}"`
          : `Đã khóa quyền AI tại "${wsName}"`
      );
    } catch {
      setAllowedIds(prevIds);
      onShowToast?.('Không thể cập nhật quyền AI lúc này. Vui lòng thử lại.');
    }
  };

  const handleToggleTeam = async (ws: TeamWorkspaceSummary) => {
    if (!canManageTeam(ws)) {
      onShowToast?.('Chỉ Trưởng nhóm hoặc Phó nhóm mới có thể thay đổi quyền AI của nhóm này.');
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
          ? `Đã cho phép AI truy cập nhóm "${ws.name}"`
          : `Đã khóa quyền AI tại nhóm "${ws.name}"`
      );
    } catch (err: any) {
      setAllowedIds(prevIds);
      onShowToast?.(formatApiErrorMessage(err, 'Không thể cập nhật quyền AI của nhóm.'));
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
        onShowToast?.('Đã cho phép AI truy cập các không gian nhóm bạn quản lý.');
      } catch (err: any) {
        setAllowedIds(prevIds);
        onShowToast?.(formatApiErrorMessage(err, 'Không thể lưu quyền AI của nhóm.'));
      }
      return;
    }

    const prevIds = allowedIds;
    const allIds = workspaces.map((w) => w.id);
    setAllowedIds(allIds);
    try {
      await aiPrivacyService.allowAll(workspaces);
      workspaces.forEach((w) => { w.aiAllowed = true; });
      onShowToast?.('Đã cho phép AI truy cập tất cả không gian.');
    } catch {
      setAllowedIds(prevIds);
      onShowToast?.('Không thể lưu quyền AI. Vui lòng thử lại.');
    }
  };

  const handleLockAllExceptCurrent = async () => {
    if (isTeamMode) {
      const keepId = activeTeamWorkspace?.id;
      const manageable = teamWorkspaces.filter((w) => canManageTeam(w));
      if (manageable.length === 0) {
        onShowToast?.('Chỉ Trưởng nhóm hoặc Phó nhóm mới có thể thay đổi quyền AI.');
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
            ? `Chỉ giữ quyền AI tại nhóm "${activeTeamWorkspace.name}".`
            : 'Đã khóa quyền AI trên các nhóm bạn quản lý.'
        );
      } catch (err: any) {
        setAllowedIds(prevIds);
        onShowToast?.(formatApiErrorMessage(err, 'Không thể lưu quyền AI của nhóm.'));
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
          ? `Chỉ cho phép AI tại "${activeWorkspace.name}".`
          : 'Đã khóa quyền AI ở tất cả không gian.'
      );
    } catch {
      setAllowedIds(prevIds);
      onShowToast?.('Không thể lưu quyền AI. Vui lòng thử lại.');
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
        aria-label={isTeamMode ? 'Quyền AI truy cập Không gian nhóm' : 'Quyền AI truy cập Không gian'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="apm-header">
          <div className="apm-header-left">
            <div className="apm-header-icon">
              <Shield size={18} />
            </div>
            <div style={{ minWidth: 0 }}>
              <h3 className="apm-title">
                {isTeamMode ? 'Quyền AI truy cập Đội nhóm' : 'Quyền AI truy cập Không gian'}
              </h3>
              <p className="apm-subtitle">
                {isTeamMode
                  ? 'Kiểm soát quyền Trợ lý AI đọc công việc và hỗ trợ phân công trong từng nhóm'
                  : 'Kiểm soát dữ liệu mà Trợ lý AI được đọc và xếp lịch'}
              </p>
            </div>
          </div>
          <button type="button" className="apm-close-btn" onClick={onClose} title="Đóng" aria-label="Đóng">
            <X size={17} />
          </button>
        </div>

        <div className="apm-body">
          <div className="apm-note">
            <Lock size={14} style={{ color: 'var(--primary)', flexShrink: 0, marginTop: 2 }} />
            <span>
              {isTeamMode ? (
                <>
                  Nhóm bị <strong>khóa quyền</strong> sẽ được cách ly hoàn toàn: Trợ lý AI không đọc công việc và không tạo đầu việc trong nhóm đó.
                </>
              ) : (
                <>
                  Không gian bị <strong>khóa quyền</strong> sẽ được cách ly hoàn toàn: AI không đọc công việc và không tự xếp lịch vào đó.
                </>
              )}
            </span>
          </div>

          <div className="apm-toolbar">
            <span className="apm-count">
              Đang cho phép <strong>{allowedCount}/{itemsCount}</strong> {isTeamMode ? 'nhóm' : 'không gian'}
            </span>
            {hasAnyManageableTeam && itemsCount > 0 && (
              <div className="apm-quick-actions">
                <button type="button" className="apm-quick-btn" onClick={handleAllowAll}>
                  Cho phép tất cả
                </button>
                <button type="button" className="apm-quick-btn" onClick={handleLockAllExceptCurrent}>
                  Chỉ hiện tại
                </button>
              </div>
            )}
          </div>

          <div className="apm-list">
            {isTeamMode ? (
              teamWorkspaces.length === 0 ? (
                <div style={{ padding: '18px 8px', textAlign: 'center', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                  Bạn chưa tham gia không gian nhóm nào.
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
                            {isCurrent && <span className="apm-current-tag">Đang chọn</span>}
                          </div>
                          <div className="apm-ws-status">
                            {isAllowed ? (
                              <>
                                <ShieldCheck size={12} />
                                <span>Cho phép AI hỗ trợ nhóm{!canManage ? ' · Thành viên' : ''}</span>
                              </>
                            ) : (
                              <>
                                <ShieldAlert size={12} />
                                <span>Đã khóa với AI{!canManage ? ' · Chỉ Trưởng/Phó nhóm' : ''}</span>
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
                        title={
                          !canManage
                            ? 'Chỉ Trưởng nhóm hoặc Phó nhóm mới có thể thay đổi quyền AI'
                            : isAllowed
                              ? 'Khóa quyền AI của nhóm'
                              : 'Cho phép AI truy cập nhóm'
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
                          {isCurrent && <span className="apm-current-tag">Đang chọn</span>}
                        </div>
                        <div className="apm-ws-status">
                          {isAllowed ? (
                            <>
                              <ShieldCheck size={12} />
                              <span>Cho phép đọc & lên lịch</span>
                            </>
                          ) : (
                            <>
                              <ShieldAlert size={12} />
                              <span>Đã khóa với AI</span>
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
                      title={isAllowed ? 'Khóa quyền AI' : 'Cho phép AI truy cập'}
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
            Hoàn tất
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
