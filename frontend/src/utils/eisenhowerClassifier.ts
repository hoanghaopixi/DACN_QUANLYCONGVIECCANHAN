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
}

export interface EisenhowerResult {
  quadrant: EisenhowerQuadrant;
  isUrgent: boolean;
  isImportant: boolean;
  reason: string;
}

const STRONG_URGENT_KEYWORDS = [
  'khan cap', 'gap', 'khan', 'asap', 'urgent', 'deadline', 'han chot',
  'nop', 'bao ve', 'thi', 'kiem tra', 'fix bug', 'sua loi', 'su co',
  'dong hoc phi', 'thanh toan', 'dong tien', 'hop khan', 'hom nay', 'ngay bay gio',
];

const ERRAND_URGENT_KEYWORDS = [
  'gui mail', 'tra loi', 'nhan hang', 'giao hang', 'ship', 'photo',
  'in an', 'dat ban', 'dat ve', 'mua do', 'chuyen khoan', 'lien he', 'goi dien',
];

const IMPORTANT_KEYWORDS = [
  'do an', 'luan van', 'bao cao', 'on thi', 'thi', 'kiem tra',
  'hop nhom', 'khach hang', 'du an', 'lap trinh', 'code', 'thiet ke',
  'thuyet trinh', 'phong van', 'kham benh', 'tap gym', 'chay bo',
  'hoc', 'tieng anh', 'ielts', 'toeic', 'ke hoach', 'muc tieu',
  'tai chinh', 'hop dong', 'doc sach', 'nghien cuu', 'bai tap', 'suc khoe',
];

const LOW_IMPORTANCE_KEYWORDS = [
  'xem phim', 'choi game', 'game', 'luot', 'bida', 'bi da',
  'tra sua', 'ca phe', 'cafe', 'nhau', 'di choi', 'mua sam',
  'shopping', 'tiktok', 'youtube', 'netflix', 'ngu nuong',
  'giai tri', 'dao pho', 'an vat',
];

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
  const text = normalizeVietnamese(`${input.title || ''} ${input.note || ''}`);
  const prio = (input.priority || 'MEDIUM').toUpperCase();
  const cat = normalizeCategory(input.categoryType);

  let urgencyScore = 0;
  if (prio === 'URGENT') urgencyScore += 6;
  else if (prio === 'HIGH') urgencyScore += 2;

  if (input.date) {
    const [y, m, d] = input.date.split('-').map(Number);
    const [hh, mm] = (input.startTime || '09:00').split(':').map(Number);
    if (!isNaN(y) && !isNaN(m) && !isNaN(d)) {
      const targetMs = new Date(y, m - 1, d, isNaN(hh) ? 9 : hh, isNaN(mm) ? 0 : mm).getTime();
      const minutesUntil = (targetMs - Date.now()) / 60000;
      if (minutesUntil <= 24 * 60) urgencyScore += 5;
      else if (minutesUntil <= 48 * 60) urgencyScore += 2;
    }
  }

  if (hasKeyword(text, STRONG_URGENT_KEYWORDS)) urgencyScore += 4;
  else if (hasKeyword(text, ERRAND_URGENT_KEYWORDS)) urgencyScore += 3;

  let importanceScore = 0;
  if (prio === 'URGENT' || prio === 'HIGH') importanceScore += 5;
  else if (prio === 'MEDIUM') importanceScore += 3;

  if (cat === 'WORK' || cat === 'STUDY' || cat === 'HEALTH') importanceScore += 2;
  else if (cat === 'ENTERTAINMENT') importanceScore -= 3;
  else importanceScore += 1;

  if (input.isRecurring) importanceScore += 2;
  if (hasKeyword(text, IMPORTANT_KEYWORDS)) importanceScore += 3;
  if (hasKeyword(text, LOW_IMPORTANCE_KEYWORDS)) importanceScore -= 4;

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
