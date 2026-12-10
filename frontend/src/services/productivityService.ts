import api from './api';
import { ProductivityReport } from '../types';

export const productivityService = {
  async getDailyReport(
    date?: string,
    signal?: AbortSignal,
    refresh = false
  ): Promise<ProductivityReport> {
    const params: Record<string, string | boolean> = {};
    if (date) params.date = date;
    if (refresh) params.refresh = true;
    const response = await api.get<ProductivityReport>('/productivity/daily', {
      params,
      signal,
      timeout: 24000,
    });
    return response.data;
  },
};
