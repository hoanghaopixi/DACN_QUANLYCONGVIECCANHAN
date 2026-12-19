import { isEnglishActive } from '../i18n/locale';
import { EisenhowerQuadrant, Priority } from '../types';

export interface EisenhowerInput {
  title: string;
  note?: string;
  categoryType?: string;
  priority?: Priority | string;
  date?: string;       // YYYY-MM-DD
  startTime?: string;  // HH:mm
  isRecurring?: boolean;
  nowMs?: number;      // Optional clock override for deterministic tests
}

export interface EisenhowerResult {
  quadrant: EisenhowerQuadrant;
  isUrgent: boolean;
  isImportant: boolean;
  reason: string;
}

const STRONG_URGENT_RAW = ['gấp', 'nộp', 'thi'];
const STRONG_URGENT_ASCII = [
  'khan cap', 'can gap', 'lam gap', 'rat gap', 'asap', 'urgent', 'deadline', 'han chot',
  'bao ve', 'di thi', 'ky thi', 'bai thi', 'on thi', 'kiem tra', 'fix bug', 'sua loi',
  'su co', 'dong hoc phi', 'hop khan', 'ngay bay gio', 'immediately', 'overdue', 'due today',
];

const ERRAND_URGENT_ASCII = [
  'gui mail', 'send email', 'reply', 'tra loi', 'nhan hang', 'giao hang', 'ship', 'shipper',
  'photo', 'in an', 'dat ban', 'dat ve', 'mua do', 'chuyen khoan', 'lien he', 'goi dien',
  'thanh toan', 'dong tien', 'lam giay to', 'cong chung', 'di cho', 'sieu thi',
];

const IMPORTANT_RAW = ['học', 'nộp', 'thi'];
const IMPORTANT_ASCII = [
  'do an', 'luan van', 'bao cao', 'on thi', 'ky thi', 'bai thi', 'di thi', 'kiem tra',
  'hop nhom', 'khach hang', 'du an', 'lap trinh', 'code', 'thiet ke', 'thuyet trinh',
  'phong van', 'interview', 'kham benh', 'tap gym', 'chay bo', 'hoc tap', 'hoc bai',
  'tu hoc', 'tieng anh', 'ielts', 'toeic', 'ke hoach', 'muc tieu', 'tai chinh',
  'hop dong', 'doc sach', 'nghien cuu', 'bai tap', 'suc khoe', 'dong hoc phi',
  'bao ve', 'fix bug', 'su co', 'project', 'report', 'thesis', 'study', 'health',
  'workout', 'meeting',
];

const LOW_IMPORTANCE_RAW = ['lướt'];
const LOW_IMPORTANCE_ASCII = [
  'xem phim', 'choi game', 'game', 'luot web', 'luot tiktok', 'luot facebook',
  'bida', 'bi da', 'tra sua', 'ca phe', 'cafe', 'nhau', 'di choi', 'mua sam',
  'shopping', 'tiktok', 'youtube', 'netflix', 'ngu nuong', 'giai tri',
  'dao pho', 'an vat', 'movie', 'chill', 'hangout',
];

function normalizeRawText(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return ` ${cleaned} `;
}

function normalizeVietnamese(raw: string): string {
  const noDiacritics = raw
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return ` ${noDiacritics.replace(/[^a-z0-9\s]+/g, ' ').replace(/\s+/g, ' ').trim()} `;
}

function hasKeyword(paddedText: string, list: string[]): boolean {
  if (paddedText.length <= 2) return false;
  return list.some((kw) => paddedText.includes(` ${kw} `));
}

function normalizeCategory(raw?: string): string {
  if (!raw) return 'WORK';
  const norm = normalizeVietnamese(raw);
  if (norm.includes('study') || norm.includes('hoc')) return 'STUDY';
  if (norm.includes('health') || norm.includes('suc khoe')) return 'HEALTH';
  if (norm.includes('entertainment') || norm.includes('giai tri')) return 'ENTERTAINMENT';
  return 'WORK';
}

export function classifyEisenhower(input: EisenhowerInput): EisenhowerResult {
  const combined = `${input.title || ''} ${input.note || ''}`;
  const rawText = normalizeRawText(combined);
  const asciiText = normalizeVietnamese(combined);
  const prio = (input.priority || 'MEDIUM').toUpperCase();
  const cat = normalizeCategory(input.categoryType);
  const nowMs = input.nowMs ?? Date.now();

  const hasStrongUrgent = hasKeyword(rawText, STRONG_URGENT_RAW) || hasKeyword(asciiText, STRONG_URGENT_ASCII);
  const hasErrandUrgent = hasKeyword(asciiText, ERRAND_URGENT_ASCII);
  const hasImportant = hasKeyword(rawText, IMPORTANT_RAW) || hasKeyword(asciiText, IMPORTANT_ASCII);
  const hasLowImportance = hasKeyword(rawText, LOW_IMPORTANCE_RAW) || hasKeyword(asciiText, LOW_IMPORTANCE_ASCII);

  const isLeisure =
    (cat === 'ENTERTAINMENT' || hasLowImportance) &&
    !hasStrongUrgent &&
    !hasImportant &&
    prio !== 'URGENT' &&
    prio !== 'HIGH';

  let urgencyScore = 0;
  if (prio === 'URGENT') urgencyScore += 6;
  else if (prio === 'HIGH') urgencyScore += 2;
  else if (prio === 'LOW') urgencyScore -= 1;

  if (input.date && !isLeisure) {
    const [y, m, d] = input.date.split('-').map(Number);
    const [hh, mm] = (input.startTime || '09:00').split(':').map(Number);
    if (!isNaN(y) && !isNaN(m) && !isNaN(d)) {
      const targetMs = new Date(y, m - 1, d, isNaN(hh) ? 9 : hh, isNaN(mm) ? 0 : mm).getTime();
      const minutesUntil = (targetMs - nowMs) / 60000;
      if (minutesUntil >= -7 * 24 * 60 && minutesUntil <= 6 * 60) urgencyScore += 3;
      else if (minutesUntil > 6 * 60 && minutesUntil <= 24 * 60) urgencyScore += 2;
      else if (minutesUntil > 24 * 60 && minutesUntil <= 48 * 60) urgencyScore += 1;
    }
  }

  if (hasStrongUrgent) urgencyScore += 5;
  else if (hasErrandUrgent) urgencyScore += 3;

  let importanceScore = 0;
  if (prio === 'URGENT' || prio === 'HIGH') importanceScore += 5;
  else if (prio === 'MEDIUM') importanceScore += 3;

  if (cat === 'WORK' || cat === 'STUDY' || cat === 'HEALTH') importanceScore += 2;
  else if (cat === 'ENTERTAINMENT') importanceScore -= 3;
  else importanceScore += 1;

  if (input.isRecurring) importanceScore += 2;
  if (hasImportant) importanceScore += 3;
  if (hasLowImportance) importanceScore -= 4;
  if (hasErrandUrgent && !hasImportant && prio !== 'URGENT' && prio !== 'HIGH') {
    importanceScore -= 3;
  }

  const isUrgent = urgencyScore >= 5;
  const isImportant = importanceScore >= 5;

  const isEnglish = isEnglishActive();
  if (isUrgent && isImportant) {
    return { quadrant: 'DO_FIRST', isUrgent, isImportant, reason: isEnglish ? 'Q1 · Important & urgent' : 'Q1 · Quan trọng & gấp' };
  }
  if (isImportant) {
    return { quadrant: 'SCHEDULE', isUrgent, isImportant, reason: isEnglish ? 'Q2 · Important; schedule it' : 'Q2 · Quan trọng, nên lên lịch' };
  }
  if (isUrgent) {
    return { quadrant: 'DELEGATE', isUrgent, isImportant, reason: isEnglish ? 'Q3 · Urgent, less important' : 'Q3 · Gấp, ít quan trọng' };
  }
  return { quadrant: 'DONT_DO', isUrgent, isImportant, reason: isEnglish ? 'Q4 · Not urgent, less important' : 'Q4 · Không gấp, ít quan trọng' };
}

export type DetectedRecurrenceRule = 'DAILY' | 'WEEKDAYS' | 'WEEKLY' | 'MONTHLY';

export function detectHabitRecurrence(title: string, note?: string): DetectedRecurrenceRule | null {
  const padded = normalizeVietnamese(`${title || ''} ${note || ''}`);
  if (padded.length <= 2) return null;
  if (['ngay lam viec', 'trong tuan', 'tu thu 2 den thu 6', 'thu 2 den thu 6', 't2 t6', 'weekdays', 'every weekday'].some((p) => padded.includes(` ${p} `))) {
    return 'WEEKDAYS';
  }
  if (['moi tuan', 'hang tuan', 'every week', 'weekly'].some((p) => padded.includes(` ${p} `))) {
    return 'WEEKLY';
  }
  if (['moi thang', 'hang thang', 'every month', 'monthly'].some((p) => padded.includes(` ${p} `))) {
    return 'MONTHLY';
  }
  if (['moi ngay', 'hang ngay', 'ngay nao cung', 'every day', 'everyday', 'daily'].some((p) => padded.includes(` ${p} `))) {
    return 'DAILY';
  }
  return null;
}
