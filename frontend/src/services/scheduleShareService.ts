import api from './api';

export type ScheduleSharePermission = 'VIEWER' | 'EDITOR';
export type ScheduleShareStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED';

export interface ScheduleParticipant {
  shareId: number;
  userId: number;
  fullName: string;
  email?: string | null;
  avatarUrl?: string | null;
  permission: ScheduleSharePermission;
  status: ScheduleShareStatus;
  message?: string | null;
  isOwner: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface TaskShareDetails {
  taskId: number;
  taskTitle: string;
  ownerId: number;
  ownerName: string;
  ownerEmail?: string | null;
  ownerAvatarUrl?: string | null;
  shareCode?: string | null;
  shareLinkPermission: ScheduleSharePermission;
  canManage: boolean;
  myPermission: 'OWNER' | ScheduleSharePermission | 'NONE';
  participants: ScheduleParticipant[];
}

export interface ScheduleShareLinkPreview {
  shareCode: string;
  taskId: number;
  taskTitle: string;
  description?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  deadline?: string | null;
  priority?: string | null;
  status?: string | null;
  locationName?: string | null;
  ownerName: string;
  ownerEmail?: string | null;
  ownerAvatarUrl?: string | null;
  shareLinkPermission: ScheduleSharePermission;
  participantCount: number;
  alreadyJoined: boolean;
  isOwner: boolean;
  myStatus?: ScheduleShareStatus | null;
  myPermission?: 'OWNER' | ScheduleSharePermission | null;
}

export interface ScheduleInvitationItem {
  shareId: number;
  taskId: number;
  taskTitle: string;
  description?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  deadline?: string | null;
  priority?: string | null;
  status: ScheduleShareStatus;
  permission: ScheduleSharePermission;
  message?: string | null;
  locationName?: string | null;
  inviterId: number;
  inviterName: string;
  inviterEmail?: string | null;
  inviterAvatarUrl?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export const scheduleShareService = {
  async getTaskShareDetails(taskId: number): Promise<TaskShareDetails> {
    const res = await api.get<TaskShareDetails>(`/schedule-shares/tasks/${taskId}`);
    return res.data;
  },

  async inviteByEmail(
    taskId: number,
    payload: { email: string; permission: ScheduleSharePermission; message?: string }
  ): Promise<ScheduleParticipant> {
    const res = await api.post<ScheduleParticipant>(`/schedule-shares/tasks/${taskId}/invite`, payload);
    return res.data;
  },

  async updatePermission(
    taskId: number,
    shareId: number,
    permission: ScheduleSharePermission
  ): Promise<ScheduleParticipant> {
    const res = await api.put<ScheduleParticipant>(
      `/schedule-shares/tasks/${taskId}/participants/${shareId}`,
      { permission }
    );
    return res.data;
  },

  async removeParticipant(taskId: number, shareId: number): Promise<void> {
    await api.delete(`/schedule-shares/tasks/${taskId}/participants/${shareId}`);
  },

  async leaveSharedTask(taskId: number): Promise<void> {
    await api.post(`/schedule-shares/tasks/${taskId}/leave`);
  },

  async configureShareLink(
    taskId: number,
    payload: { enabled: boolean; permission?: ScheduleSharePermission; regenerate?: boolean }
  ): Promise<TaskShareDetails> {
    const res = await api.put<TaskShareDetails>(`/schedule-shares/tasks/${taskId}/link`, payload);
    return res.data;
  },

  async previewShareLink(shareCode: string): Promise<ScheduleShareLinkPreview> {
    const res = await api.get<ScheduleShareLinkPreview>(
      `/schedule-shares/link/${encodeURIComponent(shareCode.trim())}`
    );
    return res.data;
  },

  async joinByShareLink(shareCode: string): Promise<ScheduleInvitationItem> {
    const res = await api.post<ScheduleInvitationItem>(
      `/schedule-shares/link/${encodeURIComponent(shareCode.trim())}/join`
    );
    return res.data;
  },

  async getIncomingInvitations(status?: ScheduleShareStatus | 'ALL'): Promise<ScheduleInvitationItem[]> {
    const params = status && status !== 'ALL' ? { status } : {};
    const res = await api.get<ScheduleInvitationItem[]>('/schedule-shares/invitations', { params });
    return res.data;
  },

  async getPendingInvitationCount(): Promise<number> {
    const res = await api.get<{ pendingCount: number }>('/schedule-shares/invitations/pending-count');
    return res.data?.pendingCount ?? 0;
  },

  async acceptInvitation(shareId: number): Promise<ScheduleInvitationItem> {
    const res = await api.post<ScheduleInvitationItem>(`/schedule-shares/invitations/${shareId}/accept`);
    return res.data;
  },

  async declineInvitation(shareId: number): Promise<ScheduleInvitationItem> {
    const res = await api.post<ScheduleInvitationItem>(`/schedule-shares/invitations/${shareId}/decline`);
    return res.data;
  },
};
