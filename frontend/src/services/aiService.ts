import api from './api';

export interface AiParseTaskRequest {
  prompt: string;
  currentDateTime?: string;
  workspaceId?: number;
}

export interface AiParseTaskResponse {
  title: string;
  description?: string;
  categoryType: 'WORK' | 'STUDY' | 'HEALTH' | 'ENTERTAINMENT';
  startTime: string;
  endTime: string;
  estimatedDurationMinutes: number;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  isFixedTime: boolean;
  formattedDateLabel: string;
  note?: string;
  hasConflict?: boolean;
  conflictMessage?: string;
  conflictingTaskTitle?: string;
  suggestedAlternativeStartTime?: string;
  suggestedAlternativeEndTime?: string;
  isValidTask?: boolean;
  validationMessage?: string;
  validationType?: 'GREETING' | 'INAPPROPRIATE' | 'NONSENSE' | 'VALID' | 'CHAT';
  tasks?: AiParseTaskResponse[];
}

export interface ScheduleImportConflict {
  id: number;
  title: string;
  startTime: string;
  endTime: string;
}

export interface ScheduleImportEntry {
  key: string;
  title: string;
  startTime: string;
  endTime: string;
  note: string;
  confidence: number;
  conflicts: ScheduleImportConflict[];
}

export interface ScheduleImportPreview {
  entries: ScheduleImportEntry[];
  sourceName: string;
  message: string;
  modelUsed: string;
}

export const aiService = {
  /**
   * Bóc tách câu lệnh giọng nói / văn bản thành công việc có cấu trúc
   */
  async parseTask(prompt: string, workspaceId?: number, currentDateTime?: string): Promise<AiParseTaskResponse> {
    const payload: AiParseTaskRequest = {
      prompt,
      currentDateTime: currentDateTime || new Date().toISOString(),
      workspaceId,
    };
    const response = await api.post<AiParseTaskResponse>('/ai/parse-task', payload);
    return response.data;
  },

  async previewScheduleImport(files: File[], prompt?: string): Promise<ScheduleImportPreview> {
    const form = new FormData();
    files.forEach((file) => form.append('files', file));
    if (prompt && prompt.trim()) {
      form.append('prompt', prompt.trim());
    }
    // Let the browser/Axios attach multipart Content-Type with its generated boundary.
    const response = await api.post<ScheduleImportPreview>('/ai/import-schedule/preview', form, {
      headers: { 'Content-Type': undefined },
    });
    return response.data;
  },

  async applyScheduleImport(workspaceId: number, decisions: Array<{
    key: string; action: 'IMPORT' | 'SKIP' | 'REPLACE' | 'MOVE_EXISTING';
    title: string; startTime: string; endTime: string; note?: string;
  }>): Promise<{ imported: number; skipped: number; movedExisting: number }> {
    const response = await api.post('/ai/import-schedule/apply', { workspaceId, decisions });
    return response.data;
  },

  // API quản lý khung giờ (KhungGio)
  async getTimeSlots(): Promise<KhungGioItemDto[]> {
    const response = await api.get('/schedule/time-slots');
    return response.data;
  },

  async updateTimeSlots(slots: KhungGioItemDto[]): Promise<KhungGioItemDto[]> {
    const response = await api.put('/schedule/time-slots', { slots });
    return response.data;
  },

  async resetTimeSlots(): Promise<KhungGioItemDto[]> {
    const response = await api.post('/schedule/time-slots/reset-default');
    return response.data;
  },

  // Tương thích ngược
  async getPeriodConfigs(): Promise<KhungGioItemDto[]> {
    return this.getTimeSlots();
  },

  async updatePeriodConfigs(slots: KhungGioItemDto[]): Promise<KhungGioItemDto[]> {
    return this.updateTimeSlots(slots);
  },

  async resetPeriodConfigs(): Promise<KhungGioItemDto[]> {
    return this.resetTimeSlots();
  },
};

export interface KhungGioItemDto {
  id?: number;
  slotName: string;   // vd: "Tiết 1", "Tiết 2", "Học sáng"
  orderIndex: number;
  startTime: string;  // "07:30"
  endTime: string;    // "08:20"
  note?: string;      // vd: "Đi học - tiết 2"
  slotType?: string;  // "HOC_TAP", "CONG_VIEC", "SINH_HOAT"
  isActive?: boolean;
}

// Alias tương thích
export type PeriodItemDto = KhungGioItemDto;

