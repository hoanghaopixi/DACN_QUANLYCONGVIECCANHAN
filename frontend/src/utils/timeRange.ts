/**
 * Tiện ích chuẩn hóa và ràng buộc khoảng thời gian HH:mm (24h).
 * Đảm bảo mọi lựa chọn giờ kết thúc trên web luôn lớn hơn giờ bắt đầu (endTime > startTime).
 */

export const MAX_START_MINUTES = 23 * 60 + 50; // 23:50 (để luôn có ít nhất 23:55 làm giờ kết thúc)
export const MAX_END_MINUTES = 23 * 60 + 55;   // 23:55

export function timeToMinutes(hhmm?: string | null): number {
  if (!hhmm || !/^\d{1,2}:\d{2}$/.test(hhmm.trim())) return -1;
  const [h, m] = hhmm.trim().split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) return -1;
  return h * 60 + m;
}

export function minutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function isValidTimeRange(startTime?: string | null, endTime?: string | null): boolean {
  const s = timeToMinutes(startTime);
  const e = timeToMinutes(endTime);
  return s >= 0 && e >= 0 && e > s;
}

export function addMinutesClamped(hhmm: string, deltaMinutes: number, maxMinutes = MAX_END_MINUTES): string {
  const base = timeToMinutes(hhmm);
  if (base < 0) return '09:00';
  return minutesToTime(Math.min(maxMinutes, base + deltaMinutes));
}

export function clampStartTime(startTime: string): string {
  const s = timeToMinutes(startTime);
  if (s < 0) return '08:00';
  if (s >= 23 * 60 + 55) return '23:50';
  return minutesToTime(s);
}

/**
 * Nếu endTime <= startTime thì tự động đẩy endTime lên sau startTime (mặc định +defaultDurationMin phút, tối đa 23:55).
 */
export function ensureValidEndTime(startTime: string, endTime: string, defaultDurationMin = 50): string {
  const s = timeToMinutes(startTime);
  const e = timeToMinutes(endTime);
  if (s < 0) return endTime || '09:00';
  if (e > s) return minutesToTime(e);

  // Tìm mốc gần nhất chia hết cho 5 phút sau startTime + defaultDurationMin (hoặc tối thiểu +5 phút)
  const desired = Math.min(MAX_END_MINUTES, s + defaultDurationMin);
  if (desired > s) return minutesToTime(desired);
  return minutesToTime(Math.min(23 * 60 + 59, s + 5));
}

export function filterStartTimeOptions(options: string[]): string[] {
  return options.filter((t) => {
    const mins = timeToMinutes(t);
    return mins >= 0 && mins <= MAX_START_MINUTES;
  });
}

export function filterEndTimeOptions(options: string[], startTime?: string | null, currentEnd?: string | null): string[] {
  const s = timeToMinutes(startTime);
  const filtered = s >= 0
    ? options.filter((t) => timeToMinutes(t) > s)
    : options;

  if (currentEnd && timeToMinutes(currentEnd) > s && !filtered.includes(currentEnd)) {
    return [...filtered, currentEnd].sort();
  }
  return filtered;
}
