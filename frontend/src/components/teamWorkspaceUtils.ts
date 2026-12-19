import { useCallback, useRef } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import {
  TeamBoardStatus,
  TeamIssueItem,
  TeamIssueType,
  TeamPriority,
} from '../services/teamWorkspaceService';

type TeamTranslate = (vi: string, en: string) => string;

export function useTeamTranslation() {
  const { isEnglish } = useLanguage();
  // Pending requests can finish after a language switch without restarting the request.
  const activeLanguage = useRef(isEnglish);
  activeLanguage.current = isEnglish;
  const tr = useCallback<TeamTranslate>((vi, en) => activeLanguage.current ? en : vi, []);
  return { isEnglish, tr };
}

export function getTeamLabels(tr: TeamTranslate) {
  const columns: { id: TeamBoardStatus; label: string; dotClass: string }[] = [
    { id: 'TODO', label: tr('Cần làm', 'To do'), dotClass: 'todo' },
    { id: 'IN_PROGRESS', label: tr('Đang làm', 'In progress'), dotClass: 'in-progress' },
    { id: 'IN_REVIEW', label: tr('Chờ duyệt', 'In review'), dotClass: 'in-review' },
    { id: 'DONE', label: tr('Hoàn thành', 'Done'), dotClass: 'done' },
  ];
  const types: Record<TeamIssueType, string> = {
    TASK: 'Task',
    STORY: 'Story',
    BUG: 'Bug',
    MEETING: tr('Họp nhóm', 'Team meeting'),
  };
  const priorities: Record<TeamPriority, string> = {
    LOW: tr('Thấp', 'Low'),
    MEDIUM: tr('Trung bình', 'Medium'),
    HIGH: tr('Cao', 'High'),
    URGENT: tr('Khẩn cấp', 'Urgent'),
  };
  const roles = {
    OWNER: tr('Trưởng nhóm', 'Owner'),
    ADMIN: tr('Phó nhóm', 'Admin'),
    MEMBER: tr('Thành viên', 'Member'),
  };
  const dayNames = tr('T2 T3 T4 T5 T6 T7 CN', 'Mon Tue Wed Thu Fri Sat Sun').split(' ');
  return { columns, types, priorities, roles, dayNames };
}

export const PRIORITY_RANK: Record<TeamPriority, number> = {
  URGENT: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

const englishShortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const englishFullDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export function getInitials(name?: string | null, email?: string | null): string {
  const src = (name && name.trim()) || (email ? email.split('@')[0] : '?');
  const parts = src.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  return src.slice(0, 2).toUpperCase();
}

export function getMonday(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d;
}

export function toLocalDateInput(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function toLocalOffsetIso(dateYmd: string, timeHHMM: string): string {
  const [y, m, d] = dateYmd.split('-').map(Number);
  const [hh, mm] = timeHHMM.split(':').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0);
  const offsetMin = -dt.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const absMin = Math.abs(offsetMin);
  const offH = String(Math.floor(absMin / 60)).padStart(2, '0');
  const offM = String(absMin % 60).padStart(2, '0');
  return `${dateYmd}T${timeHHMM}:00${sign}${offH}:${offM}`;
}

export function formatLocalShortDate(d: Date, isEnglish = false): string {
  if (isEnglish) return englishShortDate.format(d);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function formatTimeHHMM(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function formatShortDate(iso?: string | null, isEnglish = false): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return formatLocalShortDate(d, isEnglish);
}

export function formatTeamWeekRange(start: Date, end: Date, isEnglish: boolean): string {
  if (isEnglish) {
    const startLabel = start.getFullYear() === end.getFullYear()
      ? englishShortDate.format(start)
      : englishFullDate.format(start);
    return `${startLabel} – ${englishFullDate.format(end)}`;
  }
  return `${formatLocalShortDate(start)} – ${formatLocalShortDate(end)}/${end.getFullYear()}`;
}

export function formatDateTimeLabel(iso?: string | null, isEnglish = false): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return `${formatLocalShortDate(d, isEnglish)} · ${formatTimeHHMM(iso)}`;
}

export function getDueStatus(
  dueDateIso?: string | null,
  boardStatus?: TeamBoardStatus
): 'overdue' | 'today' | 'upcoming' | null {
  if (!dueDateIso) return null;
  const due = new Date(dueDateIso);
  if (isNaN(due.getTime())) return null;
  if (boardStatus === 'DONE') return 'upcoming';

  const todayYmd = toLocalDateInput(new Date());
  const dueYmd = toLocalDateInput(due);
  if (dueYmd < todayYmd) return 'overdue';
  if (dueYmd === todayYmd) return 'today';
  return 'upcoming';
}

export function detectScheduleOverlaps(issues: TeamIssueItem[]): Set<number> {
  const scheduled = issues.filter(
    (it) => it.boardStatus !== 'DONE' && it.startTime && it.endTime
  );
  const conflictedIds = new Set<number>();

  for (let i = 0; i < scheduled.length; i++) {
    const a = scheduled[i];
    const aStart = new Date(a.startTime!).getTime();
    const aEnd = new Date(a.endTime!).getTime();
    if (!Number.isFinite(aStart) || !Number.isFinite(aEnd) || aEnd <= aStart) continue;

    for (let j = i + 1; j < scheduled.length; j++) {
      const b = scheduled[j];
      const bStart = new Date(b.startTime!).getTime();
      const bEnd = new Date(b.endTime!).getTime();
      if (!Number.isFinite(bStart) || !Number.isFinite(bEnd) || bEnd <= bStart) continue;

      if (aStart < bEnd && bStart < aEnd) {
        conflictedIds.add(a.id);
        conflictedIds.add(b.id);
      }
    }
  }
  return conflictedIds;
}

export function findTimeConflicts(
  candidateStartIso: string,
  candidateEndIso: string,
  issues: TeamIssueItem[],
  excludeIssueId?: number | null
): TeamIssueItem[] {
  const cStart = new Date(candidateStartIso).getTime();
  const cEnd = new Date(candidateEndIso).getTime();
  if (!Number.isFinite(cStart) || !Number.isFinite(cEnd) || cEnd <= cStart) return [];

  return issues.filter((it) => {
    if (excludeIssueId && it.id === excludeIssueId) return false;
    if (it.boardStatus === 'DONE' || !it.startTime || !it.endTime) return false;
    const s = new Date(it.startTime).getTime();
    const e = new Date(it.endTime).getTime();
    return Number.isFinite(s) && Number.isFinite(e) && cStart < e && s < cEnd;
  });
}
