import type { Category, CategoryType } from '../types';

/**
 * Cấu trúc chỉ mục HashMap (JS Map) giúp tra cứu danh mục O(1) theo id, tên chuẩn hóa hoặc loại,
 * thay thế các lời gọi `categories.find(...)` lặp lại O(N) bên trong vòng lặp render lịch/công việc.
 */
export interface CategoryLookupMaps {
  byId: Map<number, Category>;
  byNameLower: Map<string, Category>;
  byType: Map<CategoryType, Category>;
}

export function buildCategoryLookupMaps(categories: readonly Category[]): CategoryLookupMaps {
  const byId = new Map<number, Category>();
  const byNameLower = new Map<string, Category>();
  const byType = new Map<CategoryType, Category>();

  for (const cat of categories) {
    const numericId = Number(cat.id);
    if (!Number.isNaN(numericId)) {
      byId.set(numericId, cat);
    }
    if (cat.name) {
      const key = cat.name.trim().toLowerCase();
      if (key && !byNameLower.has(key)) {
        byNameLower.set(key, cat);
      }
    }
    if (cat.type && !byType.has(cat.type)) {
      byType.set(cat.type, cat);
    }
  }

  return { byId, byNameLower, byType };
}

/**
 * Tra cứu danh mục khớp nhất theo thứ tự ưu tiên: categoryId -> subtext/name -> categoryType (O(1)).
 */
export function resolveCategoryFromMaps(
  maps: CategoryLookupMaps,
  options: {
    categoryId?: number | null;
    subtextOrName?: string | null;
    categoryType?: CategoryType | null;
  }
): Category | undefined {
  if (options.categoryId !== undefined && options.categoryId !== null) {
    const byId = maps.byId.get(Number(options.categoryId));
    if (byId) return byId;
  }
  if (options.subtextOrName) {
    const key = options.subtextOrName.trim().toLowerCase();
    if (key) {
      const byName = maps.byNameLower.get(key);
      if (byName) return byName;
    }
  }
  if (options.categoryType) {
    return maps.byType.get(options.categoryType);
  }
  return undefined;
}

/**
 * Lập chỉ mục HashMap theo khóa `id` cho bất kỳ danh sách thực thể nào (O(N) build, O(1) lookup).
 */
export function buildByIdMap<T extends { id: number | string }>(items: readonly T[]): Map<T['id'], T> {
  const map = new Map<T['id'], T>();
  for (const item of items) {
    map.set(item.id, item);
  }
  return map;
}
