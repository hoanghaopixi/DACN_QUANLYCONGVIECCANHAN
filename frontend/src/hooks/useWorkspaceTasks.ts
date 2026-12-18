import { useCallback, useLayoutEffect, useMemo, useState } from 'react';
import { getSessionVersion } from '../services/api';
import { categoryService } from '../services/categoryService';
import { taskService } from '../services/taskService';
import type { Category, TimeBlock, TaskStatus } from '../types';

// Mỗi lần đổi tài khoản/không gian tạo một phạm vi mới, kể cả khi quay lại ID cũ.
export function useWorkspaceTasks(email: string | null, session: number, workspaceId?: number) {
  const [categories, setCategories] = useState<Category[]>([]);
  const [timeBlocks, setTimeBlocks] = useState<TimeBlock[]>([]);
  const scope = useMemo(() => ({
    active: false, session, request: 0,
    pending: new Set<number>(),
  }), [email, session, workspaceId]);

  useLayoutEffect(() => {
    scope.active = true;
    setCategories([]);
    setTimeBlocks([]);
    return () => {
      scope.active = false;
      scope.request++;
    };
  }, [scope]);

  const isCurrent = useCallback(() =>
    scope.active && !!email && scope.session === getSessionVersion(), [scope, email]);

  const loadData = useCallback(async (targetId = workspaceId) => {
    if (!isCurrent() || targetId !== workspaceId) return;
    const request = ++scope.request;
    const [cats, tasks] = await Promise.allSettled([
      categoryService.getCategories(targetId), taskService.getTasks(targetId),
    ]);
    if (!isCurrent() || request !== scope.request) return;
    // Lỗi mạng không đồng nghĩa với danh sách trống.
    if (cats.status === 'fulfilled') setCategories(cats.value);
    if (tasks.status === 'fulfilled') {
      const pending = new Set(scope.pending);
      setTimeBlocks(prev => {
        if (!pending.size) return tasks.value;
        const optimistic = new Map(prev.filter(t => pending.has(t.id)).map(t => [t.id, t.status]));
        return tasks.value.map(t => ({ ...t, status: optimistic.get(t.id) ?? t.status }));
      });
    }
  }, [workspaceId, scope, isCurrent]);

  const updateStatus = async (taskId: number, status: TaskStatus, title?: string) => {
    if (!isCurrent() || scope.pending.has(taskId)) return false;
    const previous = timeBlocks.find(t => t.id === taskId || t.taskId === taskId);
    scope.pending.add(taskId);
    scope.request++;
    setTimeBlocks(prev => prev.map(t => t.id === taskId || t.taskId === taskId ? { ...t, status } : t));
    try {
      await taskService.updateTask(taskId, { status, title });
      // Việc đã lưu vẫn cần check-in thói quen nếu chỉ chuyển không gian.
      return scope.session === getSessionVersion();
    } catch (error) {
      if (!isCurrent()) return false;
      if (previous) {
        setTimeBlocks(prev => prev.map(t => t.id === previous.id && t.status === status
          ? { ...t, status: previous.status } : t));
      }
      throw error;
    } finally {
      scope.pending.delete(taskId);
      scope.request++;
    }
  };

  return { categories, timeBlocks, setTimeBlocks, loadData, updateStatus, isCurrent };
}
