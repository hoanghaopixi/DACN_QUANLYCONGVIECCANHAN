import { WorkspaceItem, workspaceService } from './workspaceService';

const STORAGE_KEY = 'smarttask_ai_allowed_workspaces';
const EVENT_NAME = 'smarttask_ai_privacy_changed';

export interface AiPrivacyState {
  allowedWorkspaceIds: number[];
}

function readStoredAllowedIds(): number[] | null {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored !== null) {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed)) {
        return parsed.map(Number).filter((n) => Number.isFinite(n));
      }
    }
  } catch (e) {
    console.warn('Lỗi đọc cấu hình quyền AI:', e);
  }
  return null;
}

export const aiPrivacyService = {
  /**
   * Đồng bộ quyền AI từ dữ liệu thật trong PostgreSQL (khonggianlamviec.ChoPhepAi)
   * và cập nhật cache cục bộ để kiểm tra nhanh không giật UI.
   */
  syncFromWorkspaces(allWorkspaces: WorkspaceItem[]): number[] {
    if (!allWorkspaces || allWorkspaces.length === 0) return [];
    const hasServerField = allWorkspaces.some((w) => typeof w.aiAllowed === 'boolean');
    if (hasServerField) {
      const ids = allWorkspaces
        .filter((w) => w.aiAllowed !== false)
        .map((w) => Number(w.id));
      this.setAllowedWorkspaceIds(ids);
      return ids;
    }
    return this.getAllowedWorkspaceIds(allWorkspaces);
  },

  getAllowedWorkspaceIds(allWorkspaces?: WorkspaceItem[]): number[] {
    const stored = readStoredAllowedIds();
    if (stored !== null) {
      return stored;
    }
    if (allWorkspaces && allWorkspaces.length > 0 && allWorkspaces.some((w) => typeof w.aiAllowed === 'boolean')) {
      return allWorkspaces.filter((w) => w.aiAllowed !== false).map((w) => Number(w.id));
    }
    if (allWorkspaces && allWorkspaces.length > 0) {
      return allWorkspaces.map((w) => Number(w.id));
    }
    return [];
  },

  setAllowedWorkspaceIds(ids: number[]): void {
    try {
      const uniqueIds = Array.from(new Set(ids.map(Number).filter((n) => Number.isFinite(n))));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(uniqueIds));
      window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: { allowedIds: uniqueIds } }));
    } catch (e) {
      console.error('Lỗi lưu cấu hình quyền AI:', e);
    }
  },

  isWorkspaceAllowed(workspaceId: number | undefined | null, allWorkspaces?: WorkspaceItem[]): boolean {
    if (workspaceId == null) return true;
    const stored = readStoredAllowedIds();
    if (stored === null) {
      if (allWorkspaces && allWorkspaces.length > 0 && allWorkspaces.some((w) => typeof w.aiAllowed === 'boolean')) {
        const ws = allWorkspaces.find((w) => Number(w.id) === Number(workspaceId));
        return ws ? ws.aiAllowed !== false : true;
      }
      return true;
    }
    return stored.includes(Number(workspaceId));
  },

  async setWorkspaceAllowed(
    workspaceId: number,
    allowed: boolean,
    allWorkspaces?: WorkspaceItem[]
  ): Promise<boolean> {
    const prevIds = this.getAllowedWorkspaceIds(allWorkspaces);
    const idNum = Number(workspaceId);
    const nextIds = allowed
      ? Array.from(new Set([...prevIds, idNum]))
      : prevIds.filter((id) => id !== idNum);

    this.setAllowedWorkspaceIds(nextIds);
    try {
      await workspaceService.updateAiPermission(idNum, allowed);
      return allowed;
    } catch (err) {
      this.setAllowedWorkspaceIds(prevIds);
      throw err;
    }
  },

  async toggleWorkspace(workspaceId: number, allWorkspaces?: WorkspaceItem[]): Promise<boolean> {
    const current = this.getAllowedWorkspaceIds(allWorkspaces);
    const idNum = Number(workspaceId);
    const nextAllowed = !current.includes(idNum);
    return this.setWorkspaceAllowed(idNum, nextAllowed, allWorkspaces);
  },

  async allowAll(allWorkspaces: WorkspaceItem[]): Promise<number[]> {
    const prevIds = this.getAllowedWorkspaceIds(allWorkspaces);
    const ids = allWorkspaces.map((w) => Number(w.id));
    this.setAllowedWorkspaceIds(ids);
    try {
      await workspaceService.updateAiPermissionsBatch(ids);
      return ids;
    } catch (err) {
      this.setAllowedWorkspaceIds(prevIds);
      throw err;
    }
  },

  async lockAllExcept(exceptWorkspaceId?: number, allWorkspaces?: WorkspaceItem[]): Promise<number[]> {
    const prevIds = this.getAllowedWorkspaceIds(allWorkspaces);
    const ids = exceptWorkspaceId != null ? [Number(exceptWorkspaceId)] : [];
    this.setAllowedWorkspaceIds(ids);
    try {
      await workspaceService.updateAiPermissionsBatch(ids);
      return ids;
    } catch (err) {
      this.setAllowedWorkspaceIds(prevIds);
      throw err;
    }
  },

  subscribe(callback: (allowedIds: number[]) => void): () => void {
    const handler = (e: any) => {
      callback(e.detail?.allowedIds || []);
    };
    window.addEventListener(EVENT_NAME, handler);
    return () => window.removeEventListener(EVENT_NAME, handler);
  },
};
