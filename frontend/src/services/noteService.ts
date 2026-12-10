import api from './api';

export interface NoteItem {
  id: number;
  workspaceId: number | null;
  title: string;
  contentHtml: string;
  plainText: string;
  fontFamily: string;
  fontSize: number;
  colorTag: string | null;
  isPinned: boolean;
  isLocked: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface NoteUpsertPayload {
  workspaceId?: number | null;
  clearWorkspace?: boolean;
  title?: string;
  contentHtml?: string;
  fontFamily?: string;
  fontSize?: number;
  colorTag?: string | null;
  clearColorTag?: boolean;
  isPinned?: boolean;
  isLocked?: boolean;
  sortOrder?: number;
}

export const noteService = {
  async listNotes(params?: { workspaceId?: number | null; search?: string }): Promise<NoteItem[]> {
    const query: Record<string, string | number> = {};
    if (params?.workspaceId != null) {
      query.workspaceId = params.workspaceId;
    }
    if (params?.search && params.search.trim()) {
      query.search = params.search.trim();
    }
    const { data } = await api.get<NoteItem[]>('/notes', { params: query });
    return Array.isArray(data) ? data : [];
  },

  async getNote(id: number): Promise<NoteItem> {
    const { data } = await api.get<NoteItem>(`/notes/${id}`);
    return data;
  },

  async createNote(payload: NoteUpsertPayload): Promise<NoteItem> {
    const { data } = await api.post<NoteItem>('/notes', payload);
    return data;
  },

  async updateNote(id: number, payload: NoteUpsertPayload): Promise<NoteItem> {
    const { data } = await api.put<NoteItem>(`/notes/${id}`, payload);
    return data;
  },

  async deleteNote(id: number): Promise<void> {
    await api.delete(`/notes/${id}`);
  },

  async togglePinNote(id: number, isPinned: boolean): Promise<NoteItem> {
    const { data } = await api.patch<NoteItem>(`/notes/${id}/pin`, { isPinned });
    return data;
  },

  async toggleLockNote(id: number, isLocked: boolean): Promise<NoteItem> {
    const { data } = await api.patch<NoteItem>(`/notes/${id}/lock`, { isLocked });
    return data;
  },
};
