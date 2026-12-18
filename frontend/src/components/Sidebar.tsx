import { useState, useEffect, useRef, useCallback } from 'react';
import {
  Calendar, CheckSquare, Settings, ChevronDown, ChevronsUpDown,
  LogOut, UserCircle, Plus, Pencil, Trash2, Check, X,
  BarChart3, PanelLeftClose, PanelLeftOpen, Home, Layers,
  User, Users, Kanban, CalendarRange, ListTodo, Link2, StickyNote
} from 'lucide-react';
import { Category } from '../types';
import { isAdminUser } from '../services/authService';
import { workspaceService, WorkspaceItem } from '../services/workspaceService';
import { aiPrivacyService } from '../services/aiPrivacyService';
import { teamWorkspaceService, TeamWorkspaceSummary, TeamIssueItem } from '../services/teamWorkspaceService';
import { formatApiErrorMessage } from '../utils/apiErrorHandler';
import ConfirmModal from './ConfirmModal';
import BrandLogo from './BrandLogo';
import { useModalAnimation } from '../hooks/useModalAnimation';
import { useLanguage } from '../i18n/LanguageContext';
import { isEnglishActive, localizeBuiltInCategory, localizeBuiltInWorkspace } from '../i18n/locale';
import './SidebarScope.css';

export type WorkspaceScope = 'PERSONAL' | 'TEAM';

interface SidebarProps {
  categories: Category[];
  userName: string;
  activeNav: string;
  onNavChange: (nav: string) => void;
  selectedCategory: string | null;
  onSelectCategory: (categoryName: string | null) => void;
  onAddCategory: () => void;
  onEditCategory: (cat: Category) => void;
  onDeleteCategory: (id: number) => void;
  currentUser: { email: string; fullName: string; role: string; roles?: string[]; isAdmin?: boolean; avatarUrl?: string } | null;
  onOpenAuthModal: () => void;
  onOpenSettingsModal: () => void;
  onLogout: () => void;
  activeWorkspace: WorkspaceItem | null;
  onWorkspaceChange: (ws: WorkspaceItem) => void;
  workspaceScope: WorkspaceScope;
  onWorkspaceScopeChange: (scope: WorkspaceScope) => void;
  teamWorkspaces: TeamWorkspaceSummary[];
  activeTeamWorkspace: TeamWorkspaceSummary | null;
  teamIssues?: TeamIssueItem[];
  onSelectTeamWorkspace: (ws: TeamWorkspaceSummary | null) => void;
  onReloadTeamWorkspaces: () => Promise<void>;
  onShowToast?: (msg: string) => void;
}

export default function Sidebar({
  categories,
  userName,
  activeNav,
  onNavChange,
  selectedCategory,
  onSelectCategory,
  onAddCategory,
  onEditCategory,
  onDeleteCategory,
  currentUser,
  onOpenAuthModal,
  onOpenSettingsModal,
  onLogout,
  activeWorkspace,
  onWorkspaceChange,
  workspaceScope,
  onWorkspaceScopeChange,
  teamWorkspaces,
  activeTeamWorkspace,
  teamIssues = [],
  onSelectTeamWorkspace,
  onReloadTeamWorkspaces,
  onShowToast,
}: SidebarProps) {
  const { t, isEnglish } = useLanguage();
  const tr = (vi: string, en: string) => isEnglish ? en : vi;
  const trNow = (vi: string, en: string) => isEnglishActive() ? en : vi;
  const accountRole = currentUser
    ? (isEnglish ? ({ 'Quản trị viên': 'Administrator', 'Người dùng': 'User' } as Record<string, string>)[currentUser.role] ?? currentUser.role : currentUser.role)
    : tr('Tài khoản cá nhân', 'Personal account');
  const accountSubline = currentUser?.email || accountRole;
  const isWebsiteAdmin = isAdminUser(currentUser);
  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('smarttask_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [sidebarAnimPhase, setSidebarAnimPhase] = useState<'idle' | 'opening' | 'closing'>('idle');
  const prevCollapsedRef = useRef<boolean>(isCollapsed);
  const animTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (prevCollapsedRef.current === isCollapsed) return;
    prevCollapsedRef.current = isCollapsed;

    if (animTimerRef.current !== null) {
      window.clearTimeout(animTimerRef.current);
      animTimerRef.current = null;
    }

    const nextPhase = isCollapsed ? 'closing' : 'opening';
    setSidebarAnimPhase(nextPhase);
    animTimerRef.current = window.setTimeout(() => {
      setSidebarAnimPhase('idle');
      animTimerRef.current = null;
    }, isCollapsed ? 410 : 490);

    return () => {
      if (animTimerRef.current !== null) {
        window.clearTimeout(animTimerRef.current);
        animTimerRef.current = null;
      }
    };
  }, [isCollapsed]);

  const isJustToggled = prevCollapsedRef.current !== isCollapsed;
  const effectiveAnimPhase: 'idle' | 'opening' | 'closing' = isJustToggled
    ? (isCollapsed ? 'closing' : 'opening')
    : sidebarAnimPhase;
  const isSidebarAnimating = effectiveAnimPhase !== 'idle';

  const handleToggleCollapse = () => {
    if (wsTimerRef.current) clearTimeout(wsTimerRef.current);
    if (catTimerRef.current) clearTimeout(catTimerRef.current);
    if (profileTimerRef.current) clearTimeout(profileTimerRef.current);
    setShowWorkspaceMenu(false);
    setShowCategoryMenu(false);
    setShowProfileMenu(false);
    setIsAddingWs(false);
    setIsJoiningTeam(false);
    setEditingWsId(null);
    setIsCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('smarttask_sidebar_collapsed', String(next));
      } catch {}
      return next;
    });
  };

  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [showWorkspaceMenu, setShowWorkspaceMenu] = useState(false);
  const [showCategoryMenu, setShowCategoryMenu] = useState(false);
  const [workspaces, setWorkspaces] = useState<WorkspaceItem[]>([]);
  const [editingWsId, setEditingWsId] = useState<number | null>(null);
  const [editingWsText, setEditingWsText] = useState('');
  const [isAddingWs, setIsAddingWs] = useState(false);
  const { shouldRender: shouldRenderWsForm, isClosing: isClosingWsForm } = useModalAnimation(isAddingWs, 190);
  const [newWsText, setNewWsText] = useState('');
  const [newTeamKey, setNewTeamKey] = useState('');
  const [isJoiningTeam, setIsJoiningTeam] = useState(false);
  const { shouldRender: shouldRenderJoinForm, isClosing: isClosingJoinForm } = useModalAnimation(isJoiningTeam, 190);
  const [joinTeamCode, setJoinTeamCode] = useState('');
  const [isJoiningSubmit, setIsJoiningSubmit] = useState(false);

  const profileMenuRef = useRef<HTMLDivElement>(null);
  const workspaceMenuRef = useRef<HTMLDivElement>(null);
  const categoryMenuRef = useRef<HTMLDivElement>(null);
  const categoryListRef = useRef<HTMLDivElement>(null);
  const [catFade, setCatFade] = useState<{ top: boolean; bottom: boolean }>({ top: false, bottom: false });

  const syncCategoryListFade = useCallback(() => {
    const el = categoryListRef.current;
    if (!el) {
      setCatFade((prev) => (prev.top || prev.bottom ? { top: false, bottom: false } : prev));
      return;
    }
    const overflow = el.scrollHeight - el.clientHeight > 2;
    const top = overflow && el.scrollTop > 2;
    const bottom = overflow && el.scrollTop + el.clientHeight < el.scrollHeight - 2;
    setCatFade((prev) => (prev.top === top && prev.bottom === bottom ? prev : { top, bottom }));
  }, []);

  useEffect(() => {
    syncCategoryListFade();
    const el = categoryListRef.current;
    if (!el) return;
    const ro = new ResizeObserver(syncCategoryListFade);
    ro.observe(el);
    window.addEventListener('resize', syncCategoryListFade);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', syncCategoryListFade);
    };
  }, [categories.length, isCollapsed, workspaceScope, syncCategoryListFade]);

  const wsTimerRef = useRef<NodeJS.Timeout | null>(null);
  const catTimerRef = useRef<NodeJS.Timeout | null>(null);
  const profileTimerRef = useRef<NodeJS.Timeout | null>(null);

  const handleWsMouseEnter = () => {
    if (isSidebarAnimating) return;
    if (wsTimerRef.current) clearTimeout(wsTimerRef.current);
    setShowWorkspaceMenu(true);
  };
  const handleWsMouseLeave = () => {
    if (wsTimerRef.current) clearTimeout(wsTimerRef.current);
    wsTimerRef.current = setTimeout(() => {
      if (!isAddingWs && editingWsId === null) {
        setShowWorkspaceMenu(false);
      }
    }, 220);
  };

  const handleCatMouseEnter = () => {
    if (isSidebarAnimating) return;
    if (catTimerRef.current) clearTimeout(catTimerRef.current);
    if (isCollapsed) {
      setShowCategoryMenu(true);
    }
  };
  const handleCatMouseLeave = () => {
    if (catTimerRef.current) clearTimeout(catTimerRef.current);
    catTimerRef.current = setTimeout(() => {
      setShowCategoryMenu(false);
    }, 220);
  };

  const handleProfileMouseEnter = () => {
    if (isSidebarAnimating) return;
    if (profileTimerRef.current) clearTimeout(profileTimerRef.current);
    setShowProfileMenu(true);
  };
  const handleProfileMouseLeave = () => {
    if (profileTimerRef.current) clearTimeout(profileTimerRef.current);
    profileTimerRef.current = setTimeout(() => {
      setShowProfileMenu(false);
    }, 220);
  };

  // Close profile, workspace & category dropdown when clicking outside
  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target as Node)) {
        setShowProfileMenu(false);
      }
      if (workspaceMenuRef.current && !workspaceMenuRef.current.contains(event.target as Node)) {
        setShowWorkspaceMenu(false);
        setIsAddingWs(false);
      }
      if (categoryMenuRef.current && !categoryMenuRef.current.contains(event.target as Node)) {
        setShowCategoryMenu(false);
      }
    };
    if (showProfileMenu || showWorkspaceMenu || showCategoryMenu) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [showProfileMenu, showWorkspaceMenu, showCategoryMenu]);

  const loadWorkspaces = async () => {
    try {
      const list = await workspaceService.getWorkspaces();
      if (list && list.length > 0) {
        setWorkspaces(list);
        aiPrivacyService.syncFromWorkspaces(list);
        if (!activeWorkspace || !list.some((w) => w.id === activeWorkspace.id)) {
          onWorkspaceChange(list[0]);
        }
      } else {
        setWorkspaces([]);
      }
    } catch (err) {
      console.error('Lỗi khi tải không gian làm việc từ CSDL:', err);
    }
  };

  useEffect(() => {
    loadWorkspaces();
  }, [currentUser]);



  const handleStartEditWs = (ws: WorkspaceItem, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingWsId(ws.id);
    setEditingWsText(ws.name);
  };

  const handleSaveEditWs = async (ws: { id: number; name: string }, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!editingWsText.trim()) return;
    try {
      if (workspaceScope === 'TEAM') {
        const updated = await teamWorkspaceService.updateTeamWorkspace(ws.id, { name: editingWsText.trim() });
        if (activeTeamWorkspace?.id === ws.id) {
          onSelectTeamWorkspace(updated);
        }
        setEditingWsId(null);
        await onReloadTeamWorkspaces();
        onShowToast?.(trNow(`Đã đổi tên không gian nhóm thành "${updated.name}"!`, `Renamed the team workspace to "${updated.name}".`));
      } else {
        const updated = await workspaceService.updateWorkspace(ws.id, editingWsText.trim());
        if (activeWorkspace?.id === ws.id) {
          onWorkspaceChange(updated);
        }
        setEditingWsId(null);
        await loadWorkspaces();
        onShowToast?.(trNow(`Đã đổi tên không gian thành "${updated.name}"!`, `Renamed the workspace to "${updated.name}".`));
      }
    } catch (err: any) {
      console.error('Lỗi khi sửa không gian:', err);
      onShowToast?.(formatApiErrorMessage(err, trNow('Lỗi khi sửa tên không gian làm việc!', "Could not rename the workspace.")));
    }
  };

  // In-App Confirm Delete Modal State (for Workspace, Team Workspace, and Category)
  const [deleteTarget, setDeleteTarget] = useState<{
    type: 'workspace' | 'team-workspace' | 'category';
    id: number;
    name: string;
    projectKey?: string;
  } | null>(null);
  const [deleteError, setDeleteError] = useState<{ cause: unknown } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const deleteFallback = (type: 'workspace' | 'team-workspace' | 'category', translate: typeof tr) => {
    if (type === 'team-workspace') return translate('Không thể xóa không gian nhóm.', 'Could not delete the team workspace.');
    if (type === 'workspace') return translate('Lỗi khi xóa không gian làm việc.', 'Could not delete the workspace.');
    return translate('Không thể xóa nhóm này vì đang có công việc đang sử dụng!', 'Could not delete this category because it is in use.');
  };
  const deleteCopy = (() => {
    if (!deleteTarget) return null;
    const { type, name, projectKey } = deleteTarget;
    switch (type) {
      case 'team-workspace':
        return {
          title: tr('Xóa không gian nhóm', 'Delete team workspace'),
          message: tr(`Bạn có chắc chắn muốn xóa không gian nhóm "${name}" (${projectKey}) không?`, `Delete the team workspace "${name}" (${projectKey})?`),
          warning: tr('Toàn bộ công việc, lịch trình và danh sách thành viên trong nhóm này sẽ bị xóa vĩnh viễn.', 'All tasks, schedules, and memberships in this workspace will be permanently deleted.'),
          confirm: tr('Xóa nhóm việc', 'Delete team workspace'),
        };
      case 'workspace':
        return {
          title: tr('Xóa không gian làm việc', 'Delete workspace'),
          message: tr(`Bạn có chắc chắn muốn xóa không gian "${name}" khỏi cơ sở dữ liệu không?`, `Delete the workspace "${name}"?`),
          warning: tr('Lưu ý: Không thể xóa không gian nếu đang có công việc thuộc không gian này.', 'You cannot delete a workspace that contains tasks.'),
          confirm: tr('Xóa không gian', 'Delete workspace'),
        };
      case 'category':
        return {
          title: tr('Xóa nhóm công việc', 'Delete category'),
          message: tr(`Bạn có chắc chắn muốn xóa nhóm "${name}" khỏi danh mục không?`, `Delete the category "${name}"?`),
          warning: tr('Lưu ý: Không thể xóa nhóm nếu đang có công việc sử dụng nhóm này.', 'You cannot delete a category that is assigned to any tasks.'),
          confirm: tr('Xóa nhóm việc', 'Delete category'),
        };
    }
  })();

  const handleExecuteDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    setDeleteError(null);

    if (deleteTarget.type === 'team-workspace') {
      try {
        await teamWorkspaceService.deleteTeamWorkspace(deleteTarget.id);
        await onReloadTeamWorkspaces();
        onShowToast?.(trNow(`Đã xóa không gian nhóm "${deleteTarget.name}"!`, `Deleted the team workspace "${deleteTarget.name}".`));
        setDeleteTarget(null);
      } catch (err: any) {
        const msg = formatApiErrorMessage(err, deleteFallback(deleteTarget.type, trNow));
        setDeleteError({ cause: err });
        onShowToast?.(msg);
      } finally {
        setIsDeleting(false);
      }
    } else if (deleteTarget.type === 'workspace') {
      try {
        await workspaceService.deleteWorkspace(deleteTarget.id);
        const remaining = workspaces.filter((w) => w.id !== deleteTarget.id);
        setWorkspaces(remaining);
        if (activeWorkspace?.id === deleteTarget.id && remaining.length > 0) {
          onWorkspaceChange(remaining[0]);
        }
        await loadWorkspaces();
        window.dispatchEvent(new CustomEvent('smarttask:workspaces-changed'));
        onShowToast?.(trNow(`✓ Đã xóa không gian "${deleteTarget.name}" thành công!`, `Deleted the workspace "${deleteTarget.name}".`));
        setDeleteTarget(null);
      } catch (err: any) {
        console.error('Lỗi khi xóa không gian:', err);
        const msg = formatApiErrorMessage(err, deleteFallback(deleteTarget.type, trNow));
        setDeleteError({ cause: err });
        onShowToast?.(`⚠️ ${msg}`);
      } finally {
        setIsDeleting(false);
      }
    } else {
      // Category delete
      try {
        await onDeleteCategory(deleteTarget.id);
        setDeleteTarget(null);
      } catch (err: any) {
        console.error('Lỗi khi xóa nhóm:', err);
        setDeleteError({ cause: err });
      } finally {
        setIsDeleting(false);
      }
    }
  };

  const handleCreateWs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWsText.trim()) return;
    try {
      if (workspaceScope === 'TEAM') {
        const created = await teamWorkspaceService.createTeamWorkspace({
          name: newWsText.trim(),
          projectKey: newTeamKey.trim() || undefined,
        });
        await onReloadTeamWorkspaces();
        onSelectTeamWorkspace(created);
        setNewWsText('');
        setNewTeamKey('');
        setIsAddingWs(false);
        setShowWorkspaceMenu(false);
        onShowToast?.(trNow(`Đã tạo không gian nhóm "${created.name}" (${created.projectKey})!`, `Created the team workspace "${created.name}" (${created.projectKey}).`));
      } else {
        const created = await workspaceService.createWorkspace(newWsText.trim());
        onWorkspaceChange(created);
        setNewWsText('');
        setIsAddingWs(false);
        await loadWorkspaces();
        window.dispatchEvent(new CustomEvent('smarttask:workspaces-changed'));
        onShowToast?.(trNow(`✓ Đã tạo không gian làm việc mới "${created.name}"!`, `Created the workspace "${created.name}".`));
      }
    } catch (err: any) {
      console.error('Lỗi khi tạo không gian:', err);
      onShowToast?.(formatApiErrorMessage(err, trNow('Lỗi khi tạo không gian làm việc!', "Could not create the workspace.")));
    }
  };

  return (
    <aside
      className={`sidebar ${isCollapsed ? 'collapsed' : ''} ${
        isSidebarAnimating ? `is-animating is-${effectiveAnimPhase}` : ''
      }`}
    >
      <div className="sidebar-content-shell">
      {/* ── Brand Logo & Collapse Toggle Button ── */}
      <div className="sidebar-logo">
        {isCollapsed ? (
          <button
            type="button"
            className="sidebar-collapse-toggle-btn collapsed"
            onClick={handleToggleCollapse}
            title={tr("Mở rộng thanh bên (Click để mở)", "Expand sidebar (click to open)")}
            aria-label={tr("Mở rộng thanh bên", "Expand sidebar")}
          >
            <PanelLeftOpen size={20} />
          </button>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative', width: '100%', minHeight: 40 }}>
            <button
              type="button"
              className="sidebar-brand-home-btn"
              onClick={() => onNavChange(workspaceScope === 'TEAM' ? 'team-board' : 'calendar')}
              title={tr("Trở về trang chủ SmartTask", "Go to the SmartTask home page")}
              aria-label={tr("Trở về trang chủ SmartTask", "Go to the SmartTask home page")}
            >
              <BrandLogo variant="horizontal" height={24} />
            </button>
            <button
              type="button"
              className="sidebar-collapse-toggle-btn"
              style={{ position: 'absolute', right: 0 }}
              onClick={handleToggleCollapse}
              title={tr("Thu gọn thanh bên", "Collapse sidebar")}
              aria-label={tr("Thu gọn thanh bên", "Collapse sidebar")}
            >
              <PanelLeftClose size={18} />
            </button>
          </div>
        )}
      </div>

      {/* ── Personal / Team Mode Switcher (Outside hover container so hovering tabs never pops dropdown) ── */}
      {!isCollapsed && (
        <div className="workspace-scope-tabs" role="tablist" aria-label={tr("Chế độ không gian", "Workspace scope")}>
          <div
            className={`workspace-scope-indicator${workspaceScope === 'TEAM' ? ' is-team' : ''}`}
            aria-hidden="true"
          />
          <button
            type="button"
            role="tab"
            aria-selected={workspaceScope === 'PERSONAL'}
            className={`workspace-scope-tab${workspaceScope === 'PERSONAL' ? ' active' : ''}`}
            onClick={() => {
              setShowWorkspaceMenu(false);
              setIsAddingWs(false);
              setEditingWsId(null);
              onWorkspaceScopeChange('PERSONAL');
            }}
          >
            <User size={13} />
            <span>{tr("Cá nhân", "Personal")}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={workspaceScope === 'TEAM'}
            className={`workspace-scope-tab${workspaceScope === 'TEAM' ? ' active' : ''}`}
            onClick={() => {
              setShowWorkspaceMenu(false);
              setIsAddingWs(false);
              setEditingWsId(null);
              onWorkspaceScopeChange('TEAM');
            }}
          >
            <Users size={13} />
            <span>{tr("Nhóm", "Team")}</span>
          </button>
        </div>
      )}

      {/* ── Workspace Selector Dropdown ── */}
      <div
        className="workspace-hover-container"
        style={{ position: 'relative', marginBottom: 10, width: '100%' }}
        ref={workspaceMenuRef}
        onMouseEnter={handleWsMouseEnter}
        onMouseLeave={handleWsMouseLeave}
      >

        {isCollapsed ? (
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <button
              type="button"
              className={`workspace-collapsed-btn ${showWorkspaceMenu ? 'active' : ''}`}
              title={
                workspaceScope === 'TEAM'
                  ? tr(`Không gian nhóm: ${activeTeamWorkspace?.name || tr('Chưa chọn nhóm', "No team selected")}`, `Team workspace: ${activeTeamWorkspace?.name || tr('Chưa chọn nhóm', "No team selected")}`)
                  : tr(`Không gian cá nhân: ${activeWorkspace?.name || tr('Không gian cá nhân', "Personal workspace")}`, `Personal workspace: ${activeWorkspace?.name || tr('Không gian cá nhân', "Personal workspace")}`)
              }
              onClick={() => setShowWorkspaceMenu(!showWorkspaceMenu)}
              onMouseEnter={handleWsMouseEnter}
            >
              {workspaceScope === 'TEAM' ? <Users size={20} /> : <Home size={20} />}
            </button>
          </div>
        ) : (
          <div className="workspace-selector-row">
            <button
              type="button"
              className={`workspace-selector ${showWorkspaceMenu ? 'active' : ''}`}
              title={
                workspaceScope === 'TEAM'
                  ? (activeTeamWorkspace?.name || tr('Chọn không gian nhóm', "Select a team workspace"))
                  : (activeWorkspace?.name || tr('Chọn không gian cá nhân', "Select a personal workspace"))
              }
              onClick={() => setShowWorkspaceMenu(!showWorkspaceMenu)}
              onMouseEnter={handleWsMouseEnter}
            >
              <span className="workspace-selector-name">
                {workspaceScope === 'TEAM' && activeTeamWorkspace?.projectKey && (
                  <span className="workspace-key-pill">{activeTeamWorkspace.projectKey}</span>
                )}
                <span className="workspace-selector-label">
                  {workspaceScope === 'TEAM'
                    ? (activeTeamWorkspace?.name || tr('Tạo nhóm đầu tiên', "Create your first team"))
                    : (activeWorkspace?.name || tr('Không gian cá nhân', "Personal workspace"))}
                </span>
              </span>
              <ChevronsUpDown
                size={15}
                className="workspace-selector-chevron"
              />
            </button>

            <button
              type="button"
              className="add-category-btn"
              onClick={() => {
                setShowWorkspaceMenu(true);
                setIsAddingWs(true);
              }}
              title={workspaceScope === 'TEAM' ? tr('Tạo không gian nhóm mới', "Create team workspace") : tr('Thêm không gian cá nhân mới', "Add personal workspace")}
            >
              <Plus size={16} />
            </button>
          </div>
        )}

        {/* Workspace Dropdown with Rename & Delete */}
        <div className={`workspace-dropdown-menu ${showWorkspaceMenu ? 'open' : ''}`}>
          {isCollapsed && (
            <div className="workspace-scope-tabs" style={{ marginBottom: 8 }}>
              <div
                className={`workspace-scope-indicator${workspaceScope === 'TEAM' ? ' is-team' : ''}`}
                aria-hidden="true"
              />
              <button
                type="button"
                className={`workspace-scope-tab${workspaceScope === 'PERSONAL' ? ' active' : ''}`}
                onClick={() => onWorkspaceScopeChange('PERSONAL')}
              >
                <User size={13} />
                <span>{tr("Cá nhân", "Personal")}</span>
              </button>
              <button
                type="button"
                className={`workspace-scope-tab${workspaceScope === 'TEAM' ? ' active' : ''}`}
                onClick={() => onWorkspaceScopeChange('TEAM')}
              >
                <Users size={13} />
                <span>{tr("Nhóm", "Team")}</span>
              </button>
            </div>
          )}

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '4px 8px 6px',
              borderBottom: '1px solid var(--border-light)',
              fontSize: '0.72rem',
              fontWeight: 700,
              color: 'var(--text-muted)',
              letterSpacing: '0.04em',
              textTransform: 'uppercase',
            }}
          >
            <span style={{ whiteSpace: 'nowrap' }}>{workspaceScope === 'TEAM' ? tr('Không gian nhóm', "Team workspaces") : tr('Không gian cá nhân', "Personal workspaces")}</span>
            <button
              type="button"
              onClick={() => {
                setIsAddingWs(!isAddingWs);
                setIsJoiningTeam(false);
              }}
              style={{
                background: 'none',
                border: 'none',
                color: 'var(--primary)',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 3,
                fontSize: '0.72rem',
                fontWeight: 600,
                padding: '2px 6px',
                borderRadius: 4,
                whiteSpace: 'nowrap',
                flexShrink: 0,
                transition: 'background 0.15s ease',
              }}
            >
              <Plus size={12} />
              <span>{tr("Thêm", "Add")}</span>
            </button>
          </div>

          {workspaceScope === 'TEAM' && (
            <div style={{ padding: '4px 0 6px', borderBottom: '1px solid var(--border-light)', marginBottom: 4 }}>
              <button
                type="button"
                onClick={() => {
                  setIsJoiningTeam((prev) => !prev);
                  setIsAddingWs(false);
                }}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  height: 28,
                  padding: '0 8px',
                  borderRadius: 6,
                  border: '1px dashed var(--border)',
                  background: isJoiningTeam ? 'var(--primary-bg)' : 'transparent',
                  color: isJoiningTeam ? 'var(--primary)' : 'var(--text-3)',
                  fontSize: '0.74rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
                title={tr("Tham gia nhóm bằng mã mời", "Join a team with an invite code")}
              >
                <Link2 size={12} />
                <span>{tr("Tham gia bằng mã mời", "Join with a code")}</span>
              </button>

              {shouldRenderJoinForm && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const raw = joinTeamCode.trim();
                    const m = raw.match(/joinTeam=([^&\s]+)/i);
                    const code = m ? decodeURIComponent(m[1]) : raw;
                    if (!code || isJoiningSubmit) return;
                    setIsJoiningSubmit(true);
                    try {
                      const joined = await teamWorkspaceService.joinByInviteCode(code);
                      setJoinTeamCode('');
                      setIsJoiningTeam(false);
                      await onReloadTeamWorkspaces();
                      onSelectTeamWorkspace(joined);
                      setShowWorkspaceMenu(false);
                      onShowToast?.(trNow(`Đã tham gia nhóm "${joined.name}" (${joined.projectKey})!`, `You joined "${joined.name}" (${joined.projectKey}).`));
                    } catch (err: any) {
                      onShowToast?.(formatApiErrorMessage(err, trNow('Không thể tham gia nhóm bằng mã này.', "Could not join the team with this invite code.")));
                    } finally {
                      setIsJoiningSubmit(false);
                    }
                  }}
                  style={{
                    marginTop: 6,
                    padding: '6px',
                    background: 'var(--border-light)',
                    borderRadius: 7,
                    display: 'flex',
                    gap: 5,
                    animation: isClosingJoinForm
                      ? 'slideUpSmooth 0.17s cubic-bezier(0.4, 0, 1, 1) forwards'
                      : 'slideDownSmooth 0.2s cubic-bezier(0.16, 1, 0.3, 1) both',
                    pointerEvents: isClosingJoinForm ? 'none' : 'auto',
                  }}
                >
                  <input
                    aria-label={tr('Mã mời nhóm', 'Team invite code')}
                    type="text"
                    placeholder={tr("Nhập mã SMT-...", "Enter an SMT-… code")}
                    value={joinTeamCode}
                    onChange={(e) => setJoinTeamCode(e.target.value)}
                    autoFocus
                    style={{
                      flex: 1,
                      minWidth: 0,
                      fontSize: '0.76rem',
                      padding: '5px 7px',
                      border: '1px solid var(--primary)',
                      borderRadius: 6,
                      background: 'var(--surface)',
                      color: 'var(--text)',
                      outline: 'none',
                    }}
                  />
                  <button
                    type="submit"
                    disabled={isJoiningSubmit || !joinTeamCode.trim()}
                    style={{
                      background: 'var(--primary)',
                      color: 'var(--on-primary, #fff)',
                      border: 'none',
                      borderRadius: 6,
                      padding: '0 10px',
                      fontSize: '0.74rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {tr("Vào", "Join")}
                  </button>
                </form>
              )}
            </div>
          )}

          {/* List of Workspaces (Personal OR Team) */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, maxHeight: 196, overflowY: 'auto' }}>
            {workspaceScope === 'TEAM' ? (
              teamWorkspaces.length === 0 ? (
                <div style={{ padding: '12px 8px', fontSize: '0.78rem', color: 'var(--text-muted)', textAlign: 'center' }}>
                        {tr('Chưa có không gian nhóm nào. Bấm', 'No team workspaces yet. Click')} <strong>{tr('+ Thêm', '+ Add')}</strong> {tr('để tạo dự án nhóm.', 'to create a team project.')}
                </div>
              ) : (
                teamWorkspaces.map((tws) => {
                  const isSelected = activeTeamWorkspace?.id === tws.id;
                  const isEditing = editingWsId === tws.id;
                  const canManage = tws.myRole === 'OWNER' || tws.myRole === 'ADMIN';

                  if (isEditing) {
                    return (
                      <div
                        key={tws.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 4,
                          padding: '4px 6px',
                          background: 'var(--border-light)',
                          borderRadius: 6,
                        }}
                      >
                        <input
                          aria-label={tr('Tên không gian nhóm', 'Team workspace name')}
                          type="text"
                          value={editingWsText}
                          onChange={(e) => setEditingWsText(e.target.value)}
                          autoFocus
                          style={{
                            flex: 1,
                            minWidth: 0,
                            fontSize: '0.8rem',
                            padding: '4px 6px',
                            border: '1px solid var(--primary)',
                            borderRadius: 4,
                            background: 'var(--surface)',
                            color: 'var(--text)',
                            outline: 'none',
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveEditWs(tws, e as any);
                            if (e.key === 'Escape') setEditingWsId(null);
                          }}
                        />
                        <button
                          type="button"
                          onClick={(e) => handleSaveEditWs(tws, e)}
                          style={{ color: '#10B981', cursor: 'pointer', padding: '3px 4px', borderRadius: 4 }}
                          title={tr("Lưu tên (Enter)", "Save name (Enter)")}
                        >
                          <Check size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingWsId(null)}
                          style={{ color: 'var(--text-muted)', cursor: 'pointer', padding: '3px 4px', borderRadius: 4 }}
                          title={tr("Hủy (Esc)", "Cancel (Esc)")}
                        >
                          <X size={14} />
                        </button>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={tws.id}
                      className={`workspace-dropdown-item ${isSelected ? 'selected' : ''}`}
                      onClick={() => {
                        onSelectTeamWorkspace(tws);
                        setShowWorkspaceMenu(false);
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, overflow: 'hidden', flex: 1 }}>
                        <span className="workspace-key-pill">{tws.projectKey}</span>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {tws.name}
                        </span>
                      </span>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
                        {canManage && (
                          <button
                            type="button"
                            className="cat-action-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              e.preventDefault();
                              setEditingWsId(tws.id);
                              setEditingWsText(tws.name);
                            }}
                            title={tr(`Đổi tên nhóm "${tws.name}"`, `Rename team "${tws.name}"`)}
                            style={{ width: 24, height: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 4 }}
                          >
                            <Pencil size={13} />
                          </button>
                        )}
                        {tws.myRole === 'OWNER' && (
                          <button
                            type="button"
                            className="cat-action-btn delete-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              e.preventDefault();
                              setDeleteError(null);
                              setDeleteTarget({
                                type: 'team-workspace',
                                id: tws.id,
                                name: tws.name,
                            projectKey: tws.projectKey,
                              });
                            }}
                            title={tr(`Xóa nhóm "${tws.name}"`, `Delete team "${tws.name}"`)}
                            style={{ width: 24, height: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 4 }}
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )
            ) : (
              workspaces.map((ws) => {
                const isSelected = activeWorkspace?.id === ws.id;
                const isEditing = editingWsId === ws.id;

                if (isEditing) {
                  return (
                    <div
                      key={ws.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 4,
                        padding: '4px 6px',
                        background: 'var(--border-light)',
                        borderRadius: 6,
                      }}
                    >
                      <input
                        aria-label={tr('Tên không gian cá nhân', 'Personal workspace name')}
                        type="text"
                        value={editingWsText}
                        onChange={(e) => setEditingWsText(e.target.value)}
                        autoFocus
                        style={{
                          flex: 1,
                          minWidth: 0,
                          fontSize: '0.8rem',
                          padding: '4px 6px',
                          border: '1px solid var(--primary)',
                          borderRadius: 4,
                          background: 'var(--surface)',
                          color: 'var(--text)',
                          outline: 'none',
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSaveEditWs(ws, e as any);
                          if (e.key === 'Escape') setEditingWsId(null);
                        }}
                      />
                      <button
                        type="button"
                        onClick={(e) => handleSaveEditWs(ws, e)}
                        style={{ color: '#10B981', cursor: 'pointer', padding: '3px 4px', borderRadius: 4 }}
                        title={tr("Lưu tên (Enter)", "Save name (Enter)")}
                      >
                        <Check size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingWsId(null)}
                        style={{ color: 'var(--text-muted)', cursor: 'pointer', padding: '3px 4px', borderRadius: 4 }}
                        title={tr("Hủy (Esc)", "Cancel (Esc)")}
                      >
                        <X size={14} />
                      </button>
                    </div>
                  );
                }

                return (
                  <div
                    key={ws.id}
                    className={`workspace-dropdown-item ${isSelected ? 'selected' : ''}`}
                    onClick={() => {
                      onWorkspaceChange(ws);
                      setShowWorkspaceMenu(false);
                    }}
                  >
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                      {localizeBuiltInWorkspace(ws.name, isEnglish)}
                    </span>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
                      <button
                        type="button"
                        className="cat-action-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          e.preventDefault();
                          handleStartEditWs(ws, e);
                        }}
                        title={tr(`Sửa tên không gian "${localizeBuiltInWorkspace(ws.name, isEnglish)}"`, `Rename workspace "${localizeBuiltInWorkspace(ws.name, isEnglish)}"`)}
                        style={{
                          width: 24,
                          height: 24,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                          borderRadius: 4,
                        }}
                      >
                        <Pencil size={13} />
                      </button>

                      {workspaces.length > 1 && (
                        <button
                          type="button"
                          className="cat-action-btn delete-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            setDeleteError(null);
                            setDeleteTarget({
                              type: 'workspace',
                              id: ws.id,
                              name: ws.name,
                            });
                          }}
                          title={tr(`Xóa không gian "${localizeBuiltInWorkspace(ws.name, isEnglish)}"`, `Delete workspace "${localizeBuiltInWorkspace(ws.name, isEnglish)}"`)}
                          style={{
                            width: 24,
                            height: 24,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                            borderRadius: 4,
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Inline Add Workspace form */}
          {shouldRenderWsForm && (
            <form
              onSubmit={handleCreateWs}
              style={{
                marginTop: 4,
                padding: '8px',
                background: 'var(--border-light)',
                borderRadius: 8,
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                animation: isClosingWsForm
                  ? 'slideUpSmooth 0.17s cubic-bezier(0.4, 0, 1, 1) forwards'
                  : 'slideDownSmooth 0.2s cubic-bezier(0.16, 1, 0.3, 1) both',
                pointerEvents: isClosingWsForm ? 'none' : 'auto',
              }}
            >
              <input
                aria-label={tr('Tên không gian mới', 'New workspace name')}
                type="text"
                placeholder={workspaceScope === 'TEAM' ? tr('Tên nhóm / dự án (VD: Đồ án Web)...', "Team or project name (e.g. Web project)…") : tr('Tên không gian mới...', "New workspace name…")}
                value={newWsText}
                onChange={(e) => setNewWsText(e.target.value)}
                autoFocus
                style={{
                  width: '100%',
                  fontSize: '0.82rem',
                  padding: '6px 8px',
                  border: '1px solid var(--primary)',
                  borderRadius: 6,
                  background: 'var(--surface)',
                  color: 'var(--text)',
                  outline: 'none',
                  boxSizing: 'border-box',
                }}
              />
              {workspaceScope === 'TEAM' && (
                <input
                  aria-label={tr('Mã dự án', 'Project key')}
                  type="text"
                  placeholder={tr("Mã dự án (tùy chọn, VD: WEB)", "Project key (optional, e.g. WEB)")}
                  maxLength={8}
                  value={newTeamKey}
                  onChange={(e) => setNewTeamKey(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                  style={{
                    width: '100%',
                    fontSize: '0.78rem',
                    padding: '5px 8px',
                    border: '1px solid var(--border)',
                    borderRadius: 6,
                    background: 'var(--surface)',
                    color: 'var(--text)',
                    outline: 'none',
                    boxSizing: 'border-box',
                  }}
                />
              )}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6 }}>
                <button
                  type="button"
                  onClick={() => {
                    setIsAddingWs(false);
                    setNewWsText('');
                    setNewTeamKey('');
                  }}
                  style={{
                    padding: '4px 8px',
                    fontSize: '0.75rem',
                    color: 'var(--text-muted)',
                    background: 'none',
                    border: 'none',
                    borderRadius: 4,
                    cursor: 'pointer',
                    fontWeight: 500,
                  }}
                >
                  {tr("Hủy", "Cancel")}
                </button>
                <button
                  type="submit"
                  disabled={!newWsText.trim()}
                  style={{
                    background: newWsText.trim() ? 'var(--primary)' : '#94A3B8',
                    color: newWsText.trim() ? 'var(--on-primary)' : '#fff',
                    border: 'none',
                    borderRadius: 6,
                    padding: '4px 12px',
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    cursor: newWsText.trim() ? 'pointer' : 'not-allowed',
                    transition: 'background 0.15s ease',
                  }}
                >
                  {workspaceScope === 'TEAM' ? tr('Tạo nhóm', "Create team") : tr('Thêm không gian', "Add workspace")}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* ── Navigation (Adapts smoothly between Personal & Team mode) ── */}
      {workspaceScope === 'TEAM' ? (
        <nav key="nav-team" className="sidebar-nav sidebar-nav-animate">
          <button
            className={`nav-item ${activeNav === 'team-board' ? 'active' : ''}`}
            onClick={() => onNavChange('team-board')}
            title={t('nav.teamBoard')}
          >
            <Kanban size={18} />
            <span>{t('nav.teamBoard')}</span>
          </button>

          <button
            className={`nav-item ${activeNav === 'team-schedule' ? 'active' : ''}`}
            onClick={() => onNavChange('team-schedule')}
            title={t('nav.teamCalendar')}
          >
            <CalendarRange size={18} />
            <span>{t('nav.teamCalendar')}</span>
          </button>

          <button
            className={`nav-item ${activeNav === 'team-list' ? 'active' : ''}`}
            onClick={() => onNavChange('team-list')}
            title={t('nav.teamBacklog')}
          >
            <ListTodo size={18} />
            <span>{isEnglish ? 'List' : 'Danh sách'}</span>
          </button>

          <button
            className={`nav-item ${activeNav === 'team-members' ? 'active' : ''}`}
            onClick={() => onNavChange('team-members')}
            title={t('nav.teamSettings')}
          >
            <Users size={18} />
            <span>{isEnglish ? 'Members' : 'Thành viên'}</span>
          </button>

          <button
            className={`nav-item ${activeNav === 'team-analytics' ? 'active' : ''}`}
            onClick={() => onNavChange('team-analytics')}
            title={isEnglish ? 'Performance Summary' : 'Tóm tắt hiệu suất'}
          >
            <BarChart3 size={18} />
            <span>{isEnglish ? 'Performance' : 'Tóm tắt hiệu suất'}</span>
          </button>
        </nav>
      ) : (
        <nav key="nav-personal" className="sidebar-nav sidebar-nav-animate">
          <button
            className={`nav-item ${activeNav === 'calendar' ? 'active' : ''}`}
            onClick={() => onNavChange('calendar')}
            title={t('nav.calendar')}
          >
            <Calendar size={18} />
            <span>{t('nav.calendar')}</span>
          </button>

          <button
            className={`nav-item ${activeNav === 'tasks' ? 'active' : ''}`}
            onClick={() => onNavChange('tasks')}
            title={t('nav.tasks')}
          >
            <CheckSquare size={18} />
            <span>{t('nav.tasks')}</span>
          </button>

          <button
            className={`nav-item ${activeNav === 'productivity' ? 'active' : ''}`}
            onClick={() => onNavChange('productivity')}
            title={t('nav.insights')}
          >
            <BarChart3 size={18} />
            <span>{t('nav.insights')}</span>
          </button>

          <button
            className={`nav-item ${activeNav === 'notes' ? 'active' : ''}`}
            onClick={() => onNavChange('notes')}
            title={t('nav.notes')}
          >
            <StickyNote size={18} />
            <span>{t('nav.notes')}</span>
          </button>
        </nav>
      )}

      {/* ── Unified Team & Member Progress Card (Team Mode) ── */}
      {workspaceScope === 'TEAM' ? (
        !isCollapsed && activeTeamWorkspace ? (() => {
          const totalIssues = teamIssues.length || activeTeamWorkspace.totalIssues;
          const doneIssues = teamIssues.length > 0
            ? teamIssues.filter((i) => i.boardStatus === 'DONE' || i.boardStatus === 'ARCHIVED').length
            : activeTeamWorkspace.doneIssues;
          const teamPct = totalIssues > 0 ? Math.round((doneIssues / totalIssues) * 100) : 0;

          const memberRows = activeTeamWorkspace.members.map((m) => {
            const assigned = teamIssues.filter((i) => i.assigneeId === m.userId);
            const done = assigned.filter((i) => i.boardStatus === 'DONE' || i.boardStatus === 'ARCHIVED').length;
            const pct = assigned.length > 0 ? Math.round((done / assigned.length) * 100) : 0;
            return { member: m, total: assigned.length, done, pct };
          });

          return (
            <div className="sidebar-team-summary sidebar-nav-animate">
              <button
                type="button"
                className="sidebar-team-overall-btn"
                onClick={() => onNavChange('team-analytics')}
                title={tr("Xem tóm tắt hiệu suất nhóm", "View team performance summary")}
              >
                <div className="sidebar-team-progress-meta">
                  <span>{tr("Tiến độ nhóm", "Team progress")}</span>
                  <strong>
                    {doneIssues}/{totalIssues} · {teamPct}%
                  </strong>
                </div>
                <div className="sidebar-team-progress-bar">
                  <div
                    className="sidebar-team-progress-fill"
                    style={{ width: `${teamPct}%` }}
                  />
                </div>
              </button>

              <div className="sidebar-team-divider" />

              <div className="sidebar-team-members-head">
                <span>{tr("Tiến độ thành viên", "Member progress")}</span>
                <span className="sidebar-team-members-count">{activeTeamWorkspace.members.length}</span>
              </div>

              <div className="sidebar-team-member-list">
                {memberRows.map(({ member: m, total, done, pct }) => (
                  <button
                    key={m.userId}
                    type="button"
                    className="sidebar-team-member-item"
                    onClick={() => onNavChange('team-analytics')}
                    title={tr(`${m.fullName} · ${done}/${total} việc hoàn thành (${pct}%)`, `${m.fullName} · ${done}/${total} complete (${pct}%)`)}
                  >
                    <div className="sidebar-team-member-row-top">
                      <div className="sidebar-team-member-avatar">
                        {m.avatarUrl ? (
                          <img src={m.avatarUrl} alt={m.fullName} />
                        ) : (
                          <span>{(m.fullName || m.email).slice(0, 1).toUpperCase()}</span>
                        )}
                      </div>
                      <span className="sidebar-team-member-name">{m.fullName}</span>
                      <span className="sidebar-team-member-ratio">
                        {done}/{total}
                      </span>
                    </div>
                    <div className="sidebar-team-member-bar">
                      <span
                        style={{
                          width: `${pct}%`,
                          background: pct === 100 && total > 0 ? '#10B981' : 'var(--primary)',
                        }}
                      />
                    </div>
                  </button>
                ))}
              </div>
            </div>
          );
        })() : null
      ) : null}

      {/* ── Categories Section (NHÓM CỦA TÔI — Personal mode only) ── */}
      {workspaceScope === 'PERSONAL' && (isCollapsed ? (
        <div
          className="category-hover-container"
          style={{ position: 'relative', width: '100%', marginBottom: 16, display: 'flex', justifyContent: 'center' }}
          ref={categoryMenuRef}
          onMouseEnter={handleCatMouseEnter}
          onMouseLeave={handleCatMouseLeave}
        >
          <button
            type="button"
            className={`category-collapsed-btn ${showCategoryMenu ? 'active' : ''}`}
            onClick={() => setShowCategoryMenu(!showCategoryMenu)}
            onMouseEnter={handleCatMouseEnter}
            title={selectedCategory ? tr(`Nhóm của tôi (Đang lọc: ${selectedCategory})`, `My categories (filtered by ${selectedCategory})`) : tr('Nhóm của tôi', "My categories")}
          >
            <Layers size={20} />
            {selectedCategory && (
              <span
                className="category-active-dot"
                style={{
                  background: categories.find((c) => c.name === selectedCategory)?.colorCode || 'var(--primary)',
                }}
              />
            )}
          </button>

          {/* Floating Category Dropdown when collapsed */}
          <div className={`category-dropdown-flyout ${showCategoryMenu ? 'open' : ''}`}>
              <div className="flyout-header">
                <span>{tr("Nhóm của tôi", "My categories")}</span>
                <button
                  type="button"
                  className="flyout-add-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    onAddCategory();
                    setShowCategoryMenu(false);
                  }}
                  title={tr("Thêm nhóm mới", "Add category")}
                >
                  <Plus size={12} />
                  <span>{tr("Thêm", "Add")}</span>
                </button>
              </div>

              {selectedCategory && (
                <div
                  className="flyout-item clear-filter-item"
                  onClick={() => {
                    onSelectCategory(null);
                    setShowCategoryMenu(false);
                  }}
                >
                  <span style={{ fontSize: '0.78rem', color: 'var(--primary)', fontWeight: 600 }}>
                  {tr(`✕ Bỏ lọc nhóm: "${selectedCategory}"`, `✕ Clear category filter: "${selectedCategory}"`)}
                  </span>
                </div>
              )}

              <div className="flyout-list">
                {categories.map((cat) => {
                  const isSelected = selectedCategory === cat.name;
                  return (
                    <div
                      key={cat.id}
                      className={`flyout-item ${isSelected ? 'selected' : ''}`}
                      onClick={() => {
                        onSelectCategory(isSelected ? null : cat.name);
                        setShowCategoryMenu(false);
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 0 }}>
                        <span className="category-dot" style={{ background: cat.colorCode }} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {localizeBuiltInCategory(cat.name, isEnglish)}
                        </span>
                      </div>

                      <div className="category-actions" style={{ opacity: 1, display: 'flex', gap: 2 }}>
                        <button
                          type="button"
                          className="cat-action-btn"
                          title={tr(`Chỉnh sửa "${localizeBuiltInCategory(cat.name, isEnglish)}"`, `Edit "${localizeBuiltInCategory(cat.name, isEnglish)}"`)}
                          onClick={(e) => {
                            e.stopPropagation();
                            onEditCategory(cat);
                            setShowCategoryMenu(false);
                          }}
                        >
                          <Pencil size={12} />
                        </button>
                        <button
                          type="button"
                          className="cat-action-btn delete-btn"
                          title={tr(`Xóa "${localizeBuiltInCategory(cat.name, isEnglish)}"`, `Delete "${localizeBuiltInCategory(cat.name, isEnglish)}"`)}
                          onClick={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            setDeleteError(null);
                            setDeleteTarget({
                              type: 'category',
                              id: cat.id,
                              name: cat.name,
                            });
                            setShowCategoryMenu(false);
                          }}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
        </div>
      ) : (
        <div className="sidebar-section">
          <div className="sidebar-section-head" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6, paddingRight: 4 }}>
            <h3 className="section-label" style={{ margin: 0 }}>{tr("NHÓM CỦA TÔI", "MY CATEGORIES")}</h3>
            <button
              type="button"
              className="add-category-btn"
              onClick={onAddCategory}
              title={tr("Thêm nhóm công việc mới", "Add task category")}
            >
              <Plus size={14} />
            </button>
          </div>

          <div
            ref={categoryListRef}
            onScroll={syncCategoryListFade}
            className={`category-list${catFade.top ? ' has-top-fade' : ''}${catFade.bottom ? ' has-bottom-fade' : ''}`}
          >
            {categories.map((cat) => {
              const isSelected = selectedCategory === cat.name;
              return (
                <div
                  key={cat.id}
                  className={`category-item ${isSelected ? 'selected' : ''}`}
                  onClick={() => onSelectCategory(isSelected ? null : cat.name)}
                  style={{ position: 'relative' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 0 }}>
                    <span className="category-dot" style={{ background: cat.colorCode }} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {localizeBuiltInCategory(cat.name, isEnglish)}
                    </span>
                  </div>

                  {/* Edit Pencil & Trash Delete Buttons */}
                  <div className="category-actions">
                    <button
                      type="button"
                      className="cat-action-btn"
                      title={tr(`Chỉnh sửa nhóm "${localizeBuiltInCategory(cat.name, isEnglish)}"`, `Edit category "${localizeBuiltInCategory(cat.name, isEnglish)}"`)}
                      onClick={(e) => {
                        e.stopPropagation();
                        onEditCategory(cat);
                      }}
                    >
                      <Pencil size={12} />
                    </button>
                    <button
                      type="button"
                      className="cat-action-btn delete-btn"
                      title={tr(`Xóa nhóm "${localizeBuiltInCategory(cat.name, isEnglish)}"`, `Delete category "${localizeBuiltInCategory(cat.name, isEnglish)}"`)}
                      onClick={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        setDeleteError(null);
                        setDeleteTarget({
                          type: 'category',
                          id: cat.id,
                          name: cat.name,
                        });
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}

      {/* ── Admin Control Portal Link (Only visible for website admins) ── */}
      {isWebsiteAdmin && (
        <button
          type="button"
          className={`nav-item settings-link admin-portal-link ${activeNav === 'admin' ? 'active' : ''}`}
          onClick={() => onNavChange('admin')}
          title={t('sidebar.adminPortal')}
          style={{ cursor: 'pointer', marginTop: 'auto' }}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            className="admin-portal-icon"
            style={{ flexShrink: 0 }}
            aria-hidden="true"
          >
            <circle
              cx="12"
              cy="12"
              r="9.25"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeDasharray="3.2 2.4"
              strokeLinecap="round"
              className="settings-gear-icon"
              style={{ transformOrigin: '12px 12px' }}
            />
            <circle cx="12" cy="9.2" r="2.6" stroke="currentColor" strokeWidth="1.75" />
            <path
              d="M7.6 17.2c.65-2.15 2.4-3.3 4.4-3.3s3.75 1.15 4.4 3.3"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
            />
          </svg>
          <span>{t('sidebar.adminPortal')}</span>
        </button>
      )}

      {/* ── User Profile ── */}
      <div
        className="profile-hover-container"
        ref={profileMenuRef}
        style={{
          position: 'relative',
          width: '100%',
          flexShrink: 0,
          marginTop: isWebsiteAdmin ? undefined : 'auto',
        }}
        onMouseEnter={handleProfileMouseEnter}
        onMouseLeave={handleProfileMouseLeave}
      >
        <div
          className={`user-profile ${showProfileMenu ? 'active' : ''}`}
          onClick={() => setShowProfileMenu(!showProfileMenu)}
          onMouseEnter={handleProfileMouseEnter}
          style={{ cursor: 'pointer' }}
          title={isCollapsed ? `${userName} (${accountSubline})` : tr('Nhấp để xem tài khoản / Đăng xuất', "Click for account and sign-out options")}
        >
          <div className="user-avatar" style={{ overflow: 'hidden' }}>
            {currentUser?.avatarUrl ? (
              <img
                src={currentUser.avatarUrl}
                alt={userName}
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
            ) : (
              userName.split(' ').map((w) => w[0]).join('').slice(0, 2)
            )}
          </div>
          <div className="user-info">
            <span className="user-name">{userName}</span>
            <span className="user-role" title={accountSubline}>
              {accountSubline}
            </span>
          </div>
          <ChevronDown
            size={16}
            className="user-chevron-icon"
            style={{
              marginLeft: 'auto',
              color: '#94A3B8',
              transform: showProfileMenu ? 'rotate(180deg)' : 'rotate(0deg)',
            }}
          />
        </div>

        {/* Dropdown menu */}
        <div className={`profile-dropdown-menu ${showProfileMenu ? 'open' : ''}`}>
            {currentUser && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderBottom: '1px solid var(--border-light)' }}>
                <div style={{ width: 36, height: 36, borderRadius: '50%', overflow: 'hidden', flexShrink: 0, background: 'var(--primary-subtle)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 600, color: 'var(--primary)', fontSize: '0.82rem', border: '1px solid var(--border)' }}>
                  {currentUser.avatarUrl ? (
                    <img src={currentUser.avatarUrl} alt={currentUser.fullName} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    userName.split(' ').map((w) => w[0]).join('').slice(0, 2)
                  )}
                </div>
                <div style={{ minWidth: 0, overflow: 'hidden' }}>
                  <div style={{ fontWeight: 600, color: 'var(--text)', fontSize: '0.82rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{currentUser.fullName}</div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-3)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{currentUser.email}</div>
                </div>
              </div>
            )}
            <button
              onClick={() => {
                setShowProfileMenu(false);
                if (onOpenSettingsModal) {
                  onOpenSettingsModal();
                } else {
                  onNavChange('settings');
                }
              }}
              className="dropdown-item"
            >
              <Settings size={16} style={{ color: 'var(--primary)' }} />
              <span>{tr("Tài khoản & Thiết lập", "Account & Settings")}</span>
            </button>
            <button
              onClick={() => {
                setShowProfileMenu(false);
                onOpenAuthModal();
              }}
              className="dropdown-item"
            >
              <UserCircle size={16} style={{ color: 'var(--primary)' }} />
              <span>{currentUser ? tr('Chuyển tài khoản', "Switch account") : tr('Đăng nhập / Đăng ký', "Sign in / Sign up")}</span>
            </button>
            {currentUser && (
              <button
                onClick={() => {
                  setShowProfileMenu(false);
                  onLogout();
                }}
                className="dropdown-item danger-item"
              >
                <LogOut size={16} />
                <span>{tr("Đăng xuất", "Sign out")}</span>
              </button>
            )}
          </div>
      </div>
      </div>

      {/* ── In-App Confirm Delete Modal ── */}
      <ConfirmModal
        isOpen={deleteTarget !== null}
        title={deleteCopy?.title ?? tr('Xác nhận xóa', 'Confirm deletion')}
        message={deleteCopy?.message ?? ''}
        warningNote={deleteCopy?.warning}
        errorMessage={deleteError && deleteTarget ? formatApiErrorMessage(deleteError.cause, deleteFallback(deleteTarget.type, tr)) : null}
        confirmText={deleteCopy?.confirm}
        isLoading={isDeleting}
        onConfirm={handleExecuteDelete}
        onCancel={() => {
          if (!isDeleting) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
      />
    </aside>
  );
}
