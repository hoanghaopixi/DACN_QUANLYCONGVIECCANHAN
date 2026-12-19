import api from './api';
import type { UserSessionItem } from './authService';

export interface AdminSystemHealth {
  jvmUsedMemoryMb: number;
  jvmMaxMemoryMb: number;
  jvmMemoryPercent: number;
  systemTotalMemoryMb: number;
  systemFreeMemoryMb: number;
  systemCpuLoadPercent: number;
  availableProcessors: number;
  uptimeSeconds: number;
  javaVersion: string;
  javaVmName: string;
  osName: string;
  hostName: string;
  activeProfile: string;
  serverTimezone: string;
  databaseHost: string;
  databaseVersion: string;
  databaseSizeBytes: number;
  databaseSizeFormatted: string;
  activeDbConnections: number;
  uploadDiskBytes: number;
  uploadDiskFormatted: string;
  diskUsableBytes: number;
  diskTotalBytes: number;
  diskUsableFormatted: string;
  diskTotalFormatted: string;
  maintenanceMode: boolean;
  aiEnabled: boolean;
  serverTime: string;
}

export interface AdminDailyTrendPoint {
  date: string;
  label: string;
  newUsers: number;
  newTasks: number;
  aiRequests: number;
  activities: number;
}

export interface AdminActivityLogItem {
  id: number;
  userId?: number | null;
  userEmail?: string | null;
  actorRole?: string | null;
  actionType: string;
  module: string;
  httpMethod?: string | null;
  endpoint?: string | null;
  description: string;
  status: string;
  ipAddress?: string | null;
  deviceInfo?: string | null;
  detailsJson?: string | null;
  createdAt: string;
}

export interface AdminOverviewResponse {
  totalUsers: number;
  activeUsers: number;
  lockedUsers: number;
  verifiedUsers: number;
  adminCount: number;
  newUsersToday: number;
  newUsersLast7Days: number;
  localUsers: number;
  googleUsers: number;

  activeSessions: number;
  onlineLast15Minutes: number;
  desktopSessions: number;
  mobileSessions: number;
  tabletSessions: number;

  totalTasks: number;
  tasksCreatedLast7Days: number;
  totalTimeBlocks: number;
  totalWorkspaces: number;
  personalWorkspaces: number;
  teamWorkspaces: number;
  totalNotes: number;
  totalNotifications: number;
  unreadNotifications: number;

  totalAiRequests: number;
  aiRequestsLast24h: number;
  aiSuccessRate: number;
  totalAiTokens: number;

  totalActivityLogs: number;
  activityLogsLast24h: number;
  failedActivitiesLast24h: number;

  systemHealth: AdminSystemHealth;
  dailyTrends: AdminDailyTrendPoint[];
  recentActivities: AdminActivityLogItem[];
}

export interface AdminUserSummary {
  id: number;
  email: string;
  fullName: string;
  phone?: string | null;
  avatarUrl?: string | null;
  authProvider: string;
  active: boolean;
  emailVerified: boolean;
  admin: boolean;
  roles: string[];
  taskCount: number;
  workspaceCount: number;
  activeSessionCount: number;
  aiRequestCount: number;
  lastActiveAt?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface AdminUserListResponse {
  items: AdminUserSummary[];
  totalElements: number;
  totalPages: number;
  page: number;
  size: number;
  totalAll: number;
  activeCount: number;
  lockedCount: number;
  adminCount: number;
}

export interface AdminUserDetailResponse {
  summary: AdminUserSummary;
  noteCount: number;
  mediaCount: number;
  mediaBytes: number;
  mediaSizeFormatted: string;
  activeSessions: UserSessionItem[];
  recentActivities: AdminActivityLogItem[];
}

export interface AdminActivityLogListResponse {
  items: AdminActivityLogItem[];
  totalElements: number;
  totalPages: number;
  page: number;
  size: number;
  last24hCount: number;
  failedLast24hCount: number;
}

export interface AdminAiModelSnapshot {
  model: string;
  available: boolean;
  coolingDown: boolean;
  cooldownRemainingSeconds: number;
  consecutiveFailures: number;
  successCount: number;
  failureCount: number;
  avgLatencyMs?: number | null;
  lastHttpStatus?: number | null;
  lastError?: string | null;
}

export interface AdminAiStatsResponse {
  totalRequests: number;
  successCount: number;
  failedCount: number;
  partialCount: number;
  successRate: number;
  requestsLast24h: number;
  requestsLast7Days: number;
  totalTokens: number;
  avgTokensPerRequest: number;
  avgExecutionMs: number;
  aiEnabled: boolean;
  aiDailyLimitPerUser: number;
  groqFallbackEnabled: boolean;
  byActionType: {
    actionType: string;
    count: number;
    successCount: number;
    failedCount: number;
    totalTokens: number;
    avgExecutionMs: number;
  }[];
  topUsers: {
    userId: number;
    email: string;
    fullName: string;
    requestCount: number;
    totalTokens: number;
    lastUsedAt?: string | null;
  }[];
  dailyUsage: {
    date: string;
    label: string;
    requests: number;
    tokens: number;
    failed: number;
  }[];
  modelRotationStatus: {
    configured: boolean;
    geminiConfigured: boolean;
    groqConfigured: boolean;
    groqFallbackEnabled?: boolean;
    discoverySucceeded: boolean;
    discoveredModelCount: number;
    rotationPoolSize: number;
    maxRequestsPerModelPerMinute: number;
    models: AdminAiModelSnapshot[];
    groqModels: AdminAiModelSnapshot[];
    currentPlans: Record<string, string[]>;
  };
}

export interface AdminAiLogItem {
  id: number;
  userId: number;
  userEmail: string;
  userFullName: string;
  actionType: string;
  promptInput: string;
  aiResponse?: string | null;
  status: string;
  tokenCount: number;
  executionTimeMs: number;
  createdAt: string;
}

export interface AdminAiLogListResponse {
  items: AdminAiLogItem[];
  totalElements: number;
  totalPages: number;
  page: number;
  size: number;
}

export interface AdminStorageOverviewResponse {
  databaseName: string;
  databaseVersion: string;
  databaseSizeBytes: number;
  databaseSizeFormatted: string;
  totalTables: number;
  totalRows: number;
  tables: {
    tableName: string;
    displayName: string;
    rowCount: number;
    totalBytes: number;
    dataBytes: number;
    indexBytes: number;
    totalSizeFormatted: string;
    sharePercent: number;
  }[];
  uploadTotalBytes: number;
  uploadTotalFormatted: string;
  uploadFileCount: number;
  avatarBytes: number;
  avatarFileCount: number;
  backgroundBytes: number;
  backgroundFileCount: number;
  orphanFileCount: number;
  orphanBytes: number;
  orphanSizeFormatted: string;
  orphanFileNames: string[];
  softDeletedNotesCount: number;
  softDeletedNotificationsCount: number;
  revokedSessionsCount: number;
  topMediaUsers: {
    userId: number;
    email: string;
    fullName: string;
    fileCount: number;
    totalBytes: number;
    totalSizeFormatted: string;
  }[];
  recentMediaFiles: {
    id: number;
    userId: number;
    userEmail: string;
    mediaType: string;
    url: string;
    fileName: string;
    fileSize: number;
    fileSizeFormatted: string;
    fileExistsOnDisk: boolean;
    createdAt: string;
  }[];
}

export interface AdminSystemSettingsResponse {
  systemName: string;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  globalAnnouncement: string;
  allowRegistration: boolean;
  allowGoogleLogin: boolean;
  requireEmailVerification: boolean;
  maxUploadSizeMb: number;
  activityLogRetentionDays: number;
  aiEnabled: boolean;
  aiDailyLimitPerUser: number;
  groqFallbackEnabled: boolean;
  aiMaxRpmPerModel: number;
  systemEmailEnabled: boolean;
  autoNotificationEnabled: boolean;
  maxActiveSessionsPerUser: number;
  updatedAt?: string | null;
  environmentStatus: {
    geminiApiConfigured: boolean;
    geminiKeyMask: string;
    groqApiConfigured: boolean;
    groqKeyMask: string;
    smtpConfigured: boolean;
    smtpUser: string;
    googleOAuthConfigured: boolean;
    javaVersion: string;
    osName?: string;
    timezone: string;
    databaseHost?: string;
  };
}

export interface BroadcastNotificationPayload {
  title: string;
  message: string;
  type: 'system' | 'alert' | 'ai' | 'reminder' | 'success';
  targetScope: 'ALL_ACTIVE' | 'ALL_USERS' | 'ADMINS_ONLY' | 'SPECIFIC_USER';
  targetUserId?: number;
}

export interface BroadcastNotificationResponse {
  success: boolean;
  recipientCount: number;
  title: string;
  type: string;
  targetScope: string;
  sentAt: string;
  messageText: string;
}

export interface BroadcastHistoryItem {
  id: number;
  senderEmail?: string | null;
  title: string;
  content: string;
  type: string;
  targetScope: string;
  recipientCount: number;
  sentAt: string;
}

export interface PublicSystemStatus {
  systemName: string;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  globalAnnouncement: string;
  allowRegistration: boolean;
  allowGoogleLogin: boolean;
  aiEnabled: boolean;
}

export const adminService = {
  async getPublicStatus(): Promise<PublicSystemStatus> {
    const res = await api.get<PublicSystemStatus>('/system/public-status');
    return res.data;
  },

  async getOverview(): Promise<AdminOverviewResponse> {
    const res = await api.get<AdminOverviewResponse>('/admin/overview');
    return res.data;
  },

  async listUsers(params: {
    search?: string;
    status?: string;
    role?: string;
    provider?: string;
    page?: number;
    size?: number;
  }): Promise<AdminUserListResponse> {
    const res = await api.get<AdminUserListResponse>('/admin/users', { params });
    return res.data;
  },

  async getUserDetail(id: number): Promise<AdminUserDetailResponse> {
    const res = await api.get<AdminUserDetailResponse>(`/admin/users/${id}`);
    return res.data;
  },

  async createUser(payload: {
    fullName: string;
    email: string;
    password: string;
    admin: boolean;
    active?: boolean;
  }): Promise<AdminUserSummary> {
    const res = await api.post<AdminUserSummary>('/admin/users', payload);
    return res.data;
  },

  async updateUserStatus(id: number, active: boolean): Promise<AdminUserSummary> {
    const res = await api.patch<AdminUserSummary>(`/admin/users/${id}/status`, { active });
    return res.data;
  },

  async updateUserRole(id: number, admin: boolean): Promise<AdminUserSummary> {
    const res = await api.patch<AdminUserSummary>(`/admin/users/${id}/role`, { admin });
    return res.data;
  },

  async revokeUserSessions(id: number): Promise<{ success: boolean; revokedCount: number; message: string }> {
    const res = await api.post<{ success: boolean; revokedCount: number; message: string }>(
      `/admin/users/${id}/revoke-sessions`
    );
    return res.data;
  },

  async deleteUser(id: number): Promise<void> {
    await api.delete(`/admin/users/${id}`);
  },

  async getActivityLogs(params: {
    module?: string;
    status?: string;
    userId?: number;
    search?: string;
    fromDate?: string;
    toDate?: string;
    page?: number;
    size?: number;
  }): Promise<AdminActivityLogListResponse> {
    const res = await api.get<AdminActivityLogListResponse>('/admin/activity-logs', { params });
    return res.data;
  },

  async deleteActivityLog(id: number): Promise<void> {
    await api.delete(`/admin/activity-logs/${id}`);
  },

  async purgeActivityLogs(olderThanDays: number): Promise<{ success: boolean; deletedCount: number; message: string }> {
    const res = await api.delete<{ success: boolean; deletedCount: number; message: string }>(
      '/admin/activity-logs/purge',
      { params: { olderThanDays } }
    );
    return res.data;
  },

  async getAiStats(): Promise<AdminAiStatsResponse> {
    const res = await api.get<AdminAiStatsResponse>('/admin/ai/stats');
    return res.data;
  },

  async getAiLogs(params: {
    actionType?: string;
    status?: string;
    userId?: number;
    search?: string;
    page?: number;
    size?: number;
  }): Promise<AdminAiLogListResponse> {
    const res = await api.get<AdminAiLogListResponse>('/admin/ai/logs', { params });
    return res.data;
  },

  async resetAiHealth(): Promise<AdminAiStatsResponse['modelRotationStatus']> {
    const res = await api.post<AdminAiStatsResponse['modelRotationStatus']>('/admin/ai/reset-health');
    return res.data;
  },

  async getStorageOverview(): Promise<AdminStorageOverviewResponse> {
    const res = await api.get<AdminStorageOverviewResponse>('/admin/storage');
    return res.data;
  },

  async cleanupOrphanFiles(): Promise<{ success: boolean; deletedFiles: number; reclaimedBytes: number; reclaimedFormatted: string }> {
    const res = await api.post<{ success: boolean; deletedFiles: number; reclaimedBytes: number; reclaimedFormatted: string }>(
      '/admin/storage/cleanup-orphans'
    );
    return res.data;
  },

  async cleanupSoftDeletedRecords(): Promise<{
    success: boolean;
    deletedNotes: number;
    deletedNotifications: number;
    deletedSessions: number;
    totalDeleted: number;
  }> {
    const res = await api.post<{
      success: boolean;
      deletedNotes: number;
      deletedNotifications: number;
      deletedSessions: number;
      totalDeleted: number;
    }>('/admin/storage/cleanup-records');
    return res.data;
  },

  async deleteMediaRecord(id: number): Promise<void> {
    await api.delete(`/admin/storage/media/${id}`);
  },

  async getSystemSettings(): Promise<AdminSystemSettingsResponse> {
    const res = await api.get<AdminSystemSettingsResponse>('/admin/settings');
    return res.data;
  },

  async updateSystemSettings(payload: Partial<AdminSystemSettingsResponse>): Promise<AdminSystemSettingsResponse> {
    const res = await api.put<AdminSystemSettingsResponse>('/admin/settings', payload);
    return res.data;
  },

  async broadcastNotification(payload: BroadcastNotificationPayload): Promise<BroadcastNotificationResponse> {
    const res = await api.post<BroadcastNotificationResponse>('/admin/notifications/broadcast', payload);
    return res.data;
  },

  async getBroadcastHistory(): Promise<BroadcastHistoryItem[]> {
    const res = await api.get<BroadcastHistoryItem[]>('/admin/notifications/broadcasts');
    return Array.isArray(res.data) ? res.data : [];
  },
};
