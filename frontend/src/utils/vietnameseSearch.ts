/**
 * Bộ chuẩn hóa bỏ dấu tiếng Việt có bộ nhớ đệm Map (HashMap memoization)
 * giúp tăng tốc tìm kiếm theo thời gian thực trên lịch, công việc và ghi chú.
 */
const MAX_NORMALIZE_CACHE_ENTRIES = 1500;
const normalizedTextCache = new Map<string, string>();

export function removeVietnameseTones(str: string): string {
  if (!str) return '';
  const cached = normalizedTextCache.get(str);
  if (cached !== undefined) {
    return cached;
  }
  const normalized = str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, (m) => (m === 'đ' ? 'd' : 'D'))
    .toLowerCase()
    .trim();

  if (normalizedTextCache.size >= MAX_NORMALIZE_CACHE_ENTRIES) {
    normalizedTextCache.clear();
  }
  normalizedTextCache.set(str, normalized);
  return normalized;
}

export function matchesSearch(source: string | undefined | null, query: string): boolean {
  if (!query || !query.trim()) return true;
  if (!source) return false;
  const normalizedSource = removeVietnameseTones(source);
  const normalizedQuery = removeVietnameseTones(query);
  return normalizedSource.includes(normalizedQuery);
}
