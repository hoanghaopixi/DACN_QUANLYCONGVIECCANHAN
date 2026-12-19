import api from './api';
import { AutoScheduleResponse } from '../types';

export interface AutoSchedulePlannedSlot {
  taskId: number;
  startTime: string;
  endTime: string;
  slotRationale?: string;
}

export const autoScheduleService = {
  async autoSchedule(options?: {
    targetDate?: string;
    workspaceId?: number;
    taskIds?: number[];
    plannedSlots?: AutoSchedulePlannedSlot[];
    applyImmediately?: boolean;
    breakStartTime?: string;
    breakEndTime?: string;
  }): Promise<AutoScheduleResponse> {
    const response = await api.post<AutoScheduleResponse>(
      '/ai/auto-schedule',
      options || {}
    );
    return response.data;
  },
};
