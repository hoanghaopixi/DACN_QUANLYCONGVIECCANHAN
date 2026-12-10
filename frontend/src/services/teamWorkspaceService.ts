import api from './api';

export type TeamIssueType = 'TASK' | 'STORY' | 'BUG' | 'MEETING';
export type TeamBoardStatus = 'BACKLOG' | 'TODO' | 'IN_PROGRESS' | 'IN_REVIEW' | 'DONE' | 'ARCHIVED';
export type TeamPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
export type TeamMemberRole = 'OWNER' | 'ADMIN' | 'MEMBER';

export interface TeamMemberInfo {
  userId: number;
  fullName: string;
  email: string;
  avatarUrl?: string;
  role: TeamMemberRole;
  joinedAt?: string;
}

export interface TeamWorkspaceSummary {
  id: number;
  ownerId: number;
  name: string;
  projectKey: string;
  description?: string;
  myRole: TeamMemberRole;
  memberCount: number;
  totalIssues: number;
  doneIssues: number;
  members: TeamMemberInfo[];
  inviteCode?: string | null;
  inviteDefaultRole?: 'ADMIN' | 'MEMBER';
  aiAllowed?: boolean;
  createdAt?: string;
}

export interface TeamJoinPreview {
  workspaceId: number;
  name: string;
  projectKey: string;
  description?: string;
  memberCount: number;
  inviteDefaultRole: 'ADMIN' | 'MEMBER';
  alreadyMember: boolean;
  ownerName?: string;
}

export interface TeamIssueItem {
  id: number;
  workspaceId: number;
  issueKey: string;
  issueType: TeamIssueType;
  title: string;
  description?: string;
  boardStatus: TeamBoardStatus;
  priority: TeamPriority;
  storyPoints?: number | null;
  assigneeId?: number | null;
  assigneeName?: string | null;
  assigneeEmail?: string | null;
  assigneeAvatarUrl?: string | null;
  reporterId?: number | null;
  reporterName?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  dueDate?: string | null;
  subtasksCount?: number;
  completedSubtasksCount?: number;
  commentCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface TeamCommentItem {
  id: number;
  taskId: number;
  userId: number;
  authorName: string;
  authorEmail?: string | null;
  authorAvatarUrl?: string | null;
  content: string;
  createdAt?: string;
}

export interface UpsertTeamIssuePayload {
  title?: string;
  description?: string;
  issueType?: TeamIssueType;
  boardStatus?: TeamBoardStatus;
  priority?: TeamPriority;
  storyPoints?: number | null;
  clearStoryPoints?: boolean;
  assigneeId?: number | null;
  clearAssignee?: boolean;
  startTime?: string | null;
  endTime?: string | null;
  clearSchedule?: boolean;
  dueDate?: string | null;
  clearDueDate?: boolean;
}

export const teamWorkspaceService = {
  async getTeamWorkspaces(): Promise<TeamWorkspaceSummary[]> {
    const res = await api.get<TeamWorkspaceSummary[]>('/team-workspaces');
    return res.data;
  },

  async createTeamWorkspace(payload: {
    name: string;
    projectKey?: string;
    description?: string;
  }): Promise<TeamWorkspaceSummary> {
    const res = await api.post<TeamWorkspaceSummary>('/team-workspaces', payload);
    return res.data;
  },

  async updateTeamWorkspace(
    id: number,
    payload: { name?: string; projectKey?: string; description?: string }
  ): Promise<TeamWorkspaceSummary> {
    const res = await api.put<TeamWorkspaceSummary>(`/team-workspaces/${id}`, payload);
    return res.data;
  },

  async deleteTeamWorkspace(id: number): Promise<void> {
    await api.delete(`/team-workspaces/${id}`);
  },

  async getMembers(workspaceId: number): Promise<TeamMemberInfo[]> {
    const res = await api.get<TeamMemberInfo[]>(`/team-workspaces/${workspaceId}/members`);
    return res.data;
  },

  async inviteMember(
    workspaceId: number,
    payload: { email: string; role?: 'ADMIN' | 'MEMBER' }
  ): Promise<TeamMemberInfo> {
    const res = await api.post<TeamMemberInfo>(`/team-workspaces/${workspaceId}/members`, payload);
    return res.data;
  },

  async updateMemberRole(
    workspaceId: number,
    memberUserId: number,
    role: 'ADMIN' | 'MEMBER'
  ): Promise<TeamMemberInfo> {
    const res = await api.put<TeamMemberInfo>(
      `/team-workspaces/${workspaceId}/members/${memberUserId}`,
      { role }
    );
    return res.data;
  },

  async removeMember(workspaceId: number, memberUserId: number): Promise<void> {
    await api.delete(`/team-workspaces/${workspaceId}/members/${memberUserId}`);
  },

  async updateAiPermission(workspaceId: number, aiAllowed: boolean): Promise<TeamWorkspaceSummary> {
    const res = await api.put<TeamWorkspaceSummary>(
      `/team-workspaces/${workspaceId}/ai-permission`,
      { aiAllowed }
    );
    return res.data;
  },

  async getIssues(workspaceId: number): Promise<TeamIssueItem[]> {
    const res = await api.get<TeamIssueItem[]>(`/team-workspaces/${workspaceId}/issues`);
    return res.data;
  },

  async createIssue(
    workspaceId: number,
    payload: UpsertTeamIssuePayload
  ): Promise<TeamIssueItem> {
    const res = await api.post<TeamIssueItem>(`/team-workspaces/${workspaceId}/issues`, payload);
    return res.data;
  },

  async updateIssue(
    workspaceId: number,
    issueId: number,
    payload: UpsertTeamIssuePayload
  ): Promise<TeamIssueItem> {
    const res = await api.put<TeamIssueItem>(
      `/team-workspaces/${workspaceId}/issues/${issueId}`,
      payload
    );
    return res.data;
  },

  async deleteIssue(workspaceId: number, issueId: number): Promise<void> {
    await api.delete(`/team-workspaces/${workspaceId}/issues/${issueId}`);
  },

  async getComments(workspaceId: number, issueId: number): Promise<TeamCommentItem[]> {
    const res = await api.get<TeamCommentItem[]>(`/team-workspaces/${workspaceId}/issues/${issueId}/comments`);
    return res.data;
  },

  async addComment(workspaceId: number, issueId: number, content: string): Promise<TeamCommentItem> {
    const res = await api.post<TeamCommentItem>(
      `/team-workspaces/${workspaceId}/issues/${issueId}/comments`,
      { content }
    );
    return res.data;
  },

  async deleteComment(workspaceId: number, issueId: number, commentId: number): Promise<void> {
    await api.delete(`/team-workspaces/${workspaceId}/issues/${issueId}/comments/${commentId}`);
  },

  async configureInviteLink(
    workspaceId: number,
    payload: { enabled: boolean; defaultRole?: 'ADMIN' | 'MEMBER'; regenerate?: boolean }
  ): Promise<TeamWorkspaceSummary> {
    const res = await api.put<TeamWorkspaceSummary>(`/team-workspaces/${workspaceId}/invite-link`, payload);
    return res.data;
  },

  async previewJoinByCode(inviteCode: string): Promise<TeamJoinPreview> {
    const res = await api.get<TeamJoinPreview>(`/team-workspaces/join/${encodeURIComponent(inviteCode.trim())}`);
    return res.data;
  },

  async joinByInviteCode(inviteCode: string): Promise<TeamWorkspaceSummary> {
    const res = await api.post<TeamWorkspaceSummary>(`/team-workspaces/join/${encodeURIComponent(inviteCode.trim())}`);
    return res.data;
  },

  async transferOwnership(workspaceId: number, newOwnerUserId: number): Promise<TeamWorkspaceSummary> {
    const res = await api.post<TeamWorkspaceSummary>(`/team-workspaces/${workspaceId}/transfer-ownership`, {
      newOwnerUserId,
    });
    return res.data;
  },
};
