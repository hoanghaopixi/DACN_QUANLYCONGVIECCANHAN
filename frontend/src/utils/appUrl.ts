/**
 * Base URL cấu hình cho liên kết chia sẻ lịch trình & lời mời không gian nhóm.
 * Khi deploy lên production/staging, chỉ cần đặt biến môi trường:
 *   VITE_APP_BASE_URL=https://smarttask.yourdomain.com
 * Nếu chưa cấu hình biến môi trường, tự động dùng window.location.origin hiện tại.
 */
const rawConfiguredUrl = (import.meta.env.VITE_APP_BASE_URL as string | undefined)?.trim();

export const APP_BASE_URL: string = (
  rawConfiguredUrl ||
  (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : 'http://localhost:5173')
).replace(/\/+$/, '');

export function buildScheduleShareUrl(shareCode: string): string {
  return `${APP_BASE_URL}/?shareSchedule=${encodeURIComponent(shareCode.trim())}`;
}

export function buildTeamInviteUrl(inviteCode: string): string {
  return `${APP_BASE_URL}/?joinTeam=${encodeURIComponent(inviteCode.trim())}`;
}
