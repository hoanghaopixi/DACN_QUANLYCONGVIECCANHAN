import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, X, AlertTriangle, Check } from 'lucide-react';
import Sidebar from './components/Sidebar';
import TopBar from './components/TopBar';
import CalendarControls from './components/CalendarControls';
import WeeklyCalendar from './components/WeeklyCalendar';
import MonthCalendar from './components/MonthCalendar';
import StatsBar from './components/StatsBar';
import AIAssistantPanel from './components/AIAssistantPanel';
import TaskModal from './components/TaskModal';
import CategoryModal from './components/CategoryModal';
import AuthPage from './pages/AuthPage';
import TasksView from './components/TasksView';
import SettingsPage from './pages/settings/SettingsPage';
import ProductivityDashboard from './components/ProductivityDashboard';
import AutoScheduleModal from './components/AutoScheduleModal';

import { taskService } from './services/taskService';
import { categoryService } from './services/categoryService';
import { habitService } from './services/habitService';
import { authService, AuthResponse } from './services/authService';
import { preferenceService } from './services/preferenceService';
import { WorkspaceItem } from './services/workspaceService';
import { ViewMode, TimeBlock, Category, UserStats, TaskStatus } from './types';
import { matchesSearch } from './utils/vietnameseSearch';
import { formatDateDDMMYYYY } from './utils/dateTimeFormat';
import { runViewTransition } from './utils/viewTransition';
import { formatApiErrorMessage } from './utils/apiErrorHandler';
import { useSafeMediaBlob } from './utils/safeMedia';

export default function App() {
  // ── Theme State (Light / Dark) ──
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    return (localStorage.getItem('smarttask_theme') as 'light' | 'dark') || 'light';
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('smarttask_theme', theme);
  }, [theme]);

  const handleThemeChange = (newTheme: 'light' | 'dark') => {
    setTheme(newTheme);
    document.documentElement.setAttribute('data-theme', newTheme);
    localStorage.setItem('smarttask_theme', newTheme);
    if (currentUser) {
      preferenceService.updatePreferences({ theme: newTheme.toUpperCase() }).catch(() => {});
    }
  };

  const toggleTheme = () => {
    const nextTheme = theme === 'light' ? 'dark' : 'light';
    handleThemeChange(nextTheme);
  };

  // ── Current User State (Auth) ──
  const [currentUser, setCurrentUser] = useState<AuthResponse | null>(() => {
    return authService.getCurrentUser();
  });

  useEffect(() => {
    const handleExpiredSession = () => {
      authService.logout();
      setCurrentUser(null);
    };
    window.addEventListener('smarttask:session-expired', handleExpiredSession);
    return () => window.removeEventListener('smarttask:session-expired', handleExpiredSession);
  }, []);

  // ── Custom Personalized Background State ──
  const [backgroundSettings, setBackgroundSettings] = useState<{
    backgroundUrl?: string;
    backgroundType?: 'NONE' | 'IMAGE' | 'VIDEO';
    overlayDarkness?: number;
  }>({
    backgroundUrl: '',
    backgroundType: 'NONE',
    overlayDarkness: 50,
  });

  const safeVideoBgUrl = useSafeMediaBlob(
    backgroundSettings.backgroundType === 'VIDEO' ? backgroundSettings.backgroundUrl : null,
    true
  );

  // Load preferences (including custom background and theme) from PostgreSQL on startup
  useEffect(() => {
    if (currentUser) {
      preferenceService.getPreferences().then((pref) => {
        if (pref) {
          setBackgroundSettings({
            backgroundUrl: pref.backgroundUrl || '',
            backgroundType: (pref.backgroundType as any) || 'NONE',
            overlayDarkness: pref.overlayDarkness !== undefined ? pref.overlayDarkness : 50,
          });
          if (pref.theme) {
            const dbTheme = pref.theme.toLowerCase() === 'dark' ? 'dark' : 'light';
            setTheme(dbTheme);
            document.documentElement.setAttribute('data-theme', dbTheme);
            localStorage.setItem('smarttask_theme', dbTheme);
          }
        }
      }).catch(() => {});
    }
  }, [currentUser?.email]);

  // ── Active Workspace State ──
  const [activeWorkspace, setActiveWorkspace] = useState<WorkspaceItem | null>(null);

  // ── Toast Notification State ──
  const [toast, setToast] = useState<{ id: number; message: string; isClosing: boolean } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastExitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    // Tự động gạt bỏ các icon/emoji mở đầu (✓, ⚠️, 🎉, ⏳, 🔥, v.v.) để thông báo sạch sẽ, đồng nhất
    const cleanMsg = (msg || '').replace(/^[\s✓⚠️🎉⏳🔥❌ℹ️]+/, '').trim();
    if (!cleanMsg) return;

    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    if (toastExitTimerRef.current) clearTimeout(toastExitTimerRef.current);

    setToast({
      id: Date.now(),
      message: cleanMsg,
      isClosing: false,
    });

    toastTimerRef.current = setTimeout(() => {
      setToast((prev) => (prev ? { ...prev, isClosing: true } : null));
      toastExitTimerRef.current = setTimeout(() => {
        setToast(null);
        toastTimerRef.current = null;
        toastExitTimerRef.current = null;
      }, 250);
    }, 2800);
  }, []);

  const closeToast = useCallback(() => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    if (toastExitTimerRef.current) clearTimeout(toastExitTimerRef.current);
    setToast((prev) => (prev ? { ...prev, isClosing: true } : null));
    toastExitTimerRef.current = setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
      toastExitTimerRef.current = null;
    }, 250);
  }, []);

  // ── Calendar & Navigation State ──
  const [activeNav, setActiveNav] = useState('calendar'); // 'calendar' | 'tasks' | 'productivity' | 'settings'
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [viewMode, setViewMode] = useState<ViewMode>('week');

  const [isSettingsDirty, setIsSettingsDirty] = useState(false);
  const [showUnsavedExitModal, setShowUnsavedExitModal] = useState(false);
  const [pendingNav, setPendingNav] = useState<string | null>(null);
  const settingsSaveRef = useRef<(() => Promise<void>) | null>(null);
  const settingsCancelRef = useRef<(() => void) | null>(null);

  const navigateTo = (nav: string) => {
    if (activeNav === 'settings' && isSettingsDirty && nav !== 'settings') {
      setPendingNav(nav);
      setShowUnsavedExitModal(true);
      return;
    }
    runViewTransition(() => setActiveNav(nav));
  };
  const selectCategoryAndNavigate = (categoryName: string | null) => {
    if (activeNav === 'settings' && isSettingsDirty) {
      setPendingNav('calendar');
      setShowUnsavedExitModal(true);
      return;
    }
    runViewTransition(() => {
      setSelectedCategory(categoryName);
      setActiveNav('calendar');
    });
  };
  const selectWorkspaceAndNavigate = (workspace: WorkspaceItem) => {
    if (activeNav === 'settings' && isSettingsDirty) {
      setPendingNav('calendar');
      setShowUnsavedExitModal(true);
      return;
    }
    runViewTransition(() => {
      setSelectedCategory(null);
      setActiveWorkspace(workspace);
      setActiveNav('calendar');
    });
  };
  const [searchQuery, setSearchQuery] = useState('');
  const [focusedCalendarTaskId, setFocusedCalendarTaskId] = useState<number | null>(null);
  // Calendar navigation date state (defaults to real current time: new Date())
  const [currentDate, setCurrentDate] = useState<Date>(() => new Date());

  // ── Privacy Lock State (Khóa lịch trình bí mật) ──
  const [isPrivacyUnlocked, setIsPrivacyUnlocked] = useState(false);
  const [unlockedScheduleIds, setUnlockedScheduleIds] = useState<Set<number>>(() => new Set());

  const handleTogglePrivacyLock = () => {
    setIsPrivacyUnlocked(false);
    setUnlockedScheduleIds(new Set());
    showToast('Đã khóa lại tất cả lịch trình bí mật!');
  };

  const handleUnlockSuccess = () => {
    setIsPrivacyUnlocked(true);
    showToast('Đã xác thực mật khẩu! Toàn bộ lịch trình bí mật đã được hiển thị.');
  };

  const handleUnlockSingleSchedule = (scheduleId: number) => {
    setUnlockedScheduleIds((prev) => new Set(prev).add(scheduleId));
    showToast('Đã mở khóa lịch trình này!');
  };

  const handleLockSingleSchedule = (scheduleId: number) => {
    if (isPrivacyUnlocked) {
      // Khi đang mở khóa toàn cục, nếu khóa lại 1 lịch trình cụ thể:
      // Giữ lại các lịch trình bí mật khác đang hiển thị, chỉ khóa riêng lịch trình này
      const otherLockedIds = timeBlocks
        .filter((b) => b.isLocked && b.id !== scheduleId)
        .map((b) => b.id);
      setUnlockedScheduleIds(new Set(otherLockedIds));
      setIsPrivacyUnlocked(false);
    } else {
      setUnlockedScheduleIds((prev) => {
        const next = new Set(prev);
        next.delete(scheduleId);
        return next;
      });
    }
    showToast('Đã khóa lại lịch trình này vào chế độ riêng tư!');
  };


  // ── AI Panel Width & Resizing States (Max/Default: 300px, Min: 180px - giới hạn 300px để nhường chỗ cho calendar) ──
  const [aiPanelWidth, setAiPanelWidth] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('smarttask_ai_panel_width');
      if (saved) {
        const parsed = parseInt(saved, 10);
        if (!isNaN(parsed) && parsed >= 180 && parsed <= 300) {
          return parsed;
        }
      }
    } catch {}
    return 300;
  });
  const [isAiPanelCollapsed, setIsAiPanelCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('smarttask_ai_panel_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  const handleToggleAiPanelCollapse = () => {
    setIsAiPanelCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('smarttask_ai_panel_collapsed', String(next));
      } catch {}
      return next;
    });
  };

  const [isResizingAiPanel, setIsResizingAiPanel] = useState(false);
  const contentBodyRef = useRef<HTMLDivElement>(null);

  const handleMouseDownResize = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizingAiPanel(true);
  };

  useEffect(() => {
    if (!isResizingAiPanel) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (!contentBodyRef.current) return;
      const rect = contentBodyRef.current.getBoundingClientRect();
      // Panel giới hạn tối đa 300px (mặc định), tối thiểu 180px
      const maxW = 300;
      const minW = 180;
      const calculatedWidth = rect.right - e.clientX;
      const finalWidth = Math.max(minW, Math.min(calculatedWidth, maxW));

      setAiPanelWidth(finalWidth);
      try {
        localStorage.setItem('smarttask_ai_panel_width', String(finalWidth));
      } catch {}
    };

    const handleMouseUp = () => {
      setIsResizingAiPanel(false);
    };

    document.body.classList.add('is-resizing-ai');
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      document.body.classList.remove('is-resizing-ai');
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizingAiPanel]);

  // Category Modal states
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);

  // ── Real Data States from Database ──
  const [categories, setCategories] = useState<Category[]>([]);
  const [timeBlocks, setTimeBlocks] = useState<(TimeBlock & { isRecurring?: boolean; subtext?: string; colorOverride?: string; priority?: string })[]>([]);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingBlock, setEditingBlock] = useState<any>(null);
  const [isAutoScheduleModalOpen, setIsAutoScheduleModalOpen] = useState(false);

  const openTaskModal = (block: any) => {
    setEditingBlock(block);
    setIsModalOpen(true);
  };
  const closeTaskModal = () => setIsModalOpen(false);
  const openCategoryModal = (category: Category | null) => {
    setEditingCategory(category);
    setIsCategoryModalOpen(true);
  };
  const closeCategoryModal = () => setIsCategoryModalOpen(false);

  // ── Load Real Data from PostgreSQL via Spring Boot Backend for the Active Workspace ──
  const loadData = useCallback(async (wsId?: number) => {
    const targetWsId = wsId ?? activeWorkspace?.id;
    try {
      const [cats, tasks] = await Promise.all([
        categoryService.getCategories(targetWsId).catch(() => []),
        taskService.getTasks(targetWsId).catch(() => []),
      ]);

      // When switching workspaces, if empty, set to empty []
      setCategories(cats || []);
      setTimeBlocks(tasks || []);
    } catch (err) {
      console.error('Lỗi khi tải dữ liệu từ máy chủ:', err);
    }
  }, [activeWorkspace?.id]);

  useEffect(() => {
    loadData(activeWorkspace?.id);
  }, [loadData, currentUser, activeWorkspace?.id]);

  // Sync latest user profile from backend PostgreSQL on startup
  useEffect(() => {
    if (authService.getCurrentUser()) {
      authService.getProfile().then((freshUser) => {
        if (freshUser) {
          setCurrentUser(freshUser);
        }
      }).catch(() => {
        authService.logout();
        setCurrentUser(null);
      });
    }
  }, []);

  const handleLoginSuccess = (user: AuthResponse) => {
    setCurrentUser(user);
    showToast(`Chào mừng ${user.fullName} đã đăng nhập!`);
  };

  const handleLogout = () => {
    authService.logout();
    setCurrentUser(null);
    setActiveWorkspace(null);
    setCategories([]);
    setTimeBlocks([]);
    showToast('Đã đăng xuất thành công.');
  };

  const handleUpdateProfile = (updated: { fullName: string; phone?: string; avatarUrl?: string }) => {
    if (currentUser) {
      const newUser = {
        ...currentUser,
        fullName: updated.fullName,
        phone: updated.phone !== undefined ? updated.phone : currentUser.phone,
        avatarUrl: updated.avatarUrl !== undefined ? updated.avatarUrl : currentUser.avatarUrl,
      };
      setCurrentUser(newUser);
      localStorage.setItem('smarttask_current_user', JSON.stringify(newUser));
    }
  };

  // Filter by search query if any (supports Vietnamese diacritics / tones)
  const displayedBlocks = timeBlocks.filter((b) => {
    if (!searchQuery.trim()) return true;
    return matchesSearch(b.title, searchQuery) || matchesSearch(b.description, searchQuery);
  });

  // ── Date Navigation & Range Label ──
  const dayNames = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

  const getMonday = (d: Date) => {
    const date = new Date(d);
    const day = date.getDay();
    const diff = date.getDate() - day + (day === 0 ? -6 : 1);
    const mon = new Date(date.setDate(diff));
    mon.setHours(0, 0, 0, 0);
    return mon;
  };

  const currentWeekText = useMemo(() => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth() + 1;

    if (viewMode === 'day') {
      const dayName = dayNames[currentDate.getDay()];
      return `${dayName}, ${formatDateDDMMYYYY(currentDate)}`;
    }

    if (viewMode === 'month') {
      return `Tháng ${String(month).padStart(2, '0')}/${year}`;
    }

    // Week mode
    const monday = getMonday(currentDate);
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);

    return `${formatDateDDMMYYYY(monday)} – ${formatDateDDMMYYYY(sunday)}`;
  }, [currentDate, viewMode]);

  const activeDays = useMemo(() => {
    const now = new Date();
    const realTodayYMD = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    if (viewMode === 'day') {
      const ymd = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}-${String(currentDate.getDate()).padStart(2, '0')}`;
      return [
        {
          name: dayNames[currentDate.getDay()],
          dateNum: currentDate.getDate(),
          dateStr: ymd,
          isToday: ymd === realTodayYMD,
        },
      ];
    }

    // Week mode: 7 days Monday to Sunday
    const monday = getMonday(currentDate);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      return {
        name: dayNames[d.getDay()],
        dateNum: d.getDate(),
        dateStr: ymd,
        isToday: ymd === realTodayYMD,
      };
    });
  }, [currentDate, viewMode]);

  // ── Compute Accurate Real-time Week Stats for the Currently Viewed Week ──
  const computedWeekStats = useMemo<UserStats>(() => {
    // 1. Identify start & end of the active week (Monday 00:00:00 to Sunday 23:59:59.999)
    const monday = getMonday(currentDate);
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    sunday.setHours(23, 59, 59, 999);

    const monTime = monday.getTime();
    const sunTime = sunday.getTime();

    // 2. Filter tasks that belong to this week
    const weekBlocks = timeBlocks.filter((b) => {
      const start = new Date(b.startTime).getTime();
      const end = b.endTime ? new Date(b.endTime).getTime() : start;
      return (start <= sunTime && end >= monTime) || (start >= monTime && start <= sunTime);
    });

    const totalTasksThisWeek = weekBlocks.length;
    const completedTasks = weekBlocks.filter((b) => b.status === 'COMPLETED').length;

    // 3. Compute focus duration in hours (sum of scheduled task duration in this week)
    let totalMinutes = 0;
    const categoryMinutes: Record<string, number> = {};

    weekBlocks.forEach((b) => {
      const s = Math.max(new Date(b.startTime).getTime(), monTime);
      const e = Math.min(new Date(b.endTime).getTime(), sunTime);
      const diffMins = Math.max(0, Math.round((e - s) / 60000));
      totalMinutes += diffMins;

      const cat = b.categoryType || 'WORK';
      categoryMinutes[cat] = (categoryMinutes[cat] || 0) + diffMins;
    });

    const rawHours = totalMinutes / 60;
    const focusHours = Math.round(rawHours * 10) / 10;

    // Determine dynamic focus label
    let focusLabel = 'Học tập & Công việc';
    if (totalTasksThisWeek === 0) {
      focusLabel = 'Chưa có lịch tuần này';
    } else {
      const topCatEntries = Object.entries(categoryMinutes).sort((a, b) => b[1] - a[1]);
      if (topCatEntries.length > 0) {
        const catMap: Record<string, string> = {
          WORK: 'Công việc',
          STUDY: 'Học tập',
          PERSONAL: 'Cá nhân',
          HEALTH: 'Sức khỏe',
          ENTERTAINMENT: 'Giải trí',
          BREAK: 'Nghỉ ngơi',
        };
        const catNames = topCatEntries
          .slice(0, 2)
          .map(([k]) => catMap[k] || k);
        focusLabel = catNames.join(' & ');
      }
    }

    // 4. Calculate actual suitable free slots (khoảng trống phù hợp) across the 7 days of this week
    // Active daytime hours: 08:00 to 21:00 (13 hours/day)
    let freeSlotCount = 0;

    for (let dayIdx = 0; dayIdx < 7; dayIdx++) {
      const dayStart = new Date(monday);
      dayStart.setDate(monday.getDate() + dayIdx);
      dayStart.setHours(8, 0, 0, 0);

      const dayEnd = new Date(dayStart);
      dayEnd.setHours(21, 0, 0, 0);

      // Tasks on this day overlapping 08:00 - 21:00
      const dayTasks = weekBlocks
        .map((b) => ({
          start: Math.max(new Date(b.startTime).getTime(), dayStart.getTime()),
          end: Math.min(new Date(b.endTime).getTime(), dayEnd.getTime()),
        }))
        .filter((b) => b.end > dayStart.getTime() && b.start < dayEnd.getTime() && b.end > b.start)
        .sort((a, b) => a.start - b.start);

      // Merge overlapping/contiguous task intervals
      const merged: { start: number; end: number }[] = [];
      for (const t of dayTasks) {
        if (merged.length === 0) {
          merged.push({ ...t });
        } else {
          const last = merged[merged.length - 1];
          if (t.start <= last.end) {
            last.end = Math.max(last.end, t.end);
          } else {
            merged.push({ ...t });
          }
        }
      }

      // Calculate free gaps between tasks
      let currentPointer = dayStart.getTime();
      for (const m of merged) {
        const gapMins = (m.start - currentPointer) / 60000;
        if (gapMins >= 60) {
          const slots = Math.max(1, Math.floor(gapMins / 90));
          freeSlotCount += slots;
        }
        currentPointer = Math.max(currentPointer, m.end);
      }

      // Trailing gap until 21:00
      const finalGapMins = (dayEnd.getTime() - currentPointer) / 60000;
      if (finalGapMins >= 60) {
        const slots = Math.max(1, Math.floor(finalGapMins / 90));
        freeSlotCount += slots;
      }
    }

    return {
      totalTasksThisWeek,
      completedTasks,
      focusHours,
      focusLabel,
      freeSlots: freeSlotCount,
    };
  }, [currentDate, timeBlocks]);

  const handlePrevDate = () => {
    setCurrentDate((prev) => {
      const next = new Date(prev);
      if (viewMode === 'day') {
        next.setDate(next.getDate() - 1);
      } else if (viewMode === 'month') {
        next.setMonth(next.getMonth() - 1);
      } else {
        next.setDate(next.getDate() - 7);
      }
      return next;
    });
  };

  const handleNextDate = () => {
    setCurrentDate((prev) => {
      const next = new Date(prev);
      if (viewMode === 'day') {
        next.setDate(next.getDate() + 1);
      } else if (viewMode === 'month') {
        next.setMonth(next.getMonth() + 1);
      } else {
        next.setDate(next.getDate() + 7);
      }
      return next;
    });
  };

  const handleToday = () => {
    setCurrentDate(new Date());
    showToast('Đã chuyển đến ngày hôm nay');
  };

  // Handle adding task from slot click
  const handleAddAtSlot = (dayIndex: number, hour: number) => {
    const targetDay = activeDays[dayIndex] || activeDays[0];
    const today = new Date();
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const selectedDate = targetDay ? targetDay.dateStr : todayStr;
    const startHourStr = hour.toString().padStart(2, '0');
    const endHourStr = hour === 23 ? '23' : (hour + 1).toString().padStart(2, '0');
    const endMinStr = hour === 23 ? '59' : '00';

    openTaskModal({
      title: '',
      categoryType: 'WORK',
      startTime: `${selectedDate}T${startHourStr}:00:00+07:00`,
      endTime: `${selectedDate}T${endHourStr}:${endMinStr}:00+07:00`,
      priority: 'MEDIUM',
      status: 'TODO',
    });
  };

  const handleAddAtDate = (dateStr: string) => {
    openTaskModal({
      title: '',
      categoryType: 'WORK',
      startTime: `${dateStr}T09:00:00+07:00`,
      endTime: `${dateStr}T10:00:00+07:00`,
      priority: 'MEDIUM',
      status: 'TODO',
    });
  };

  // ── Category CRUD Handlers ──
  const handleOpenAddCategory = () => {
    openCategoryModal(null);
  };

  const handleOpenEditCategory = (cat: Category) => {
    openCategoryModal(cat);
  };

  const handleSaveCategory = async (data: { id?: number; name: string; colorCode: string }) => {
    try {
      if (data.id) {
        await categoryService.updateCategory(data.id, {
          name: data.name,
          colorCode: data.colorCode,
        });
        showToast(`Đã cập nhật nhóm "${data.name}"!`);
      } else {
        await categoryService.createCategory({
          name: data.name,
          colorCode: data.colorCode,
          workspaceId: activeWorkspace?.id,
        });
        showToast(`Đã thêm nhóm mới "${data.name}"!`);
      }
      await loadData(activeWorkspace?.id);
    } catch (err) {
      console.error('Lỗi khi lưu nhóm:', err);
      showToast('Lỗi khi lưu nhóm vào máy chủ!');
    }
  };

  const handleDeleteCategory = async (id: number) => {
    try {
      await categoryService.deleteCategory(id);
      showToast('Đã xóa nhóm công việc thành công!');
      if (selectedCategory) {
        const cat = categories.find((c) => c.id === id);
        if (cat && selectedCategory === cat.name) {
          setSelectedCategory(null);
        }
      }
      await loadData(activeWorkspace?.id);
    } catch (err: any) {
      console.error('Lỗi khi xóa nhóm:', err);
      const serverMsg = formatApiErrorMessage(err, 'Không thể xóa nhóm này vì đang có công việc đang sử dụng!');
      showToast(serverMsg);
      throw err;
    }
  };

  // Handle select block to view / edit
  const handleSelectBlock = (block: TimeBlock) => {
    openTaskModal(block);
  };

  const handleSelectSearchTask = (taskId: number) => {
    const task = timeBlocks.find((item) => item.id === taskId);
    if (!task) {
      showToast(`Không tìm thấy công việc #${taskId}`);
      return;
    }

    const taskDate = new Date(task.startTime);
    if (!Number.isFinite(taskDate.getTime())) {
      showToast('Công việc này chưa có ngày hợp lệ để mở trên lịch.');
      return;
    }

    setSelectedCategory(null);
    setStatusFilter('ALL');
    setViewMode('week');
    setCurrentDate(taskDate);
    setFocusedCalendarTaskId(task.id);
    navigateTo('calendar');
  };

  // Handle saving task to Backend Database
  const handleSaveTask = async (taskData: any) => {
    try {
      let savedTask: any = null;
      if (taskData.id) {
        savedTask = await taskService.updateTask(taskData.id, {
          ...taskData,
          workspaceId: taskData.workspaceId ?? activeWorkspace?.id,
        });
        showToast('Đã cập nhật công việc!');
      } else {
        savedTask = await taskService.createTask({
          ...taskData,
          workspaceId: activeWorkspace?.id,
        });
        showToast('Đã thêm công việc mới vào cơ sở dữ liệu!');
      }
      await loadData(activeWorkspace?.id);
      return savedTask;
    } catch (err) {
      console.error('Lỗi khi lưu công việc vào cơ sở dữ liệu:', err);
      showToast('Lỗi khi lưu công việc vào máy chủ');
      throw err;
    }
  };

  // Handle deleting task from Backend Database
  const handleDeleteTask = async (id: number) => {
    // 1. Optimistic removal for instant UI response
    setTimeBlocks((prev) => prev.filter((b) => b.id !== id && (b as any).taskId !== id));
    showToast('Đã xóa công việc khỏi lịch!');

    try {
      // 2. Persist in database
      await taskService.deleteTask(id);
      await loadData(activeWorkspace?.id);
    } catch (err) {
      console.error('Lỗi khi xóa công việc khỏi cơ sở dữ liệu:', err);
      showToast('Lỗi khi xóa công việc khỏi máy chủ');
      await loadData(activeWorkspace?.id);
    }
  };

  // Handle toggling task status (TODO <-> COMPLETED) with instant optimistic update
  const handleToggleTaskStatus = async (taskId: number, newStatus: TaskStatus) => {
    // 1. Optimistic update
    setTimeBlocks((prev) =>
      prev.map((t) => (t.id === taskId || (t as any).taskId === taskId ? { ...t, status: newStatus } : t))
    );

    try {
      // 2. Persist in database
      await taskService.updateTask(taskId, { status: newStatus });
      await loadData(activeWorkspace?.id);
    } catch (err) {
      console.error('Lỗi khi cập nhật trạng thái công việc:', err);
      showToast('Lỗi khi cập nhật trạng thái công việc');
      await loadData(activeWorkspace?.id);
    }
  };

  // Handle Kéo thả để dời giờ (Drag and Drop Reschedule)
  const handleRescheduleTask = async (blockId: number, newStartTime: string, newEndTime: string) => {
    // 1. Optimistic instant UI update
    setTimeBlocks((prev) =>
      prev.map((b) => (b.id === blockId ? { ...b, startTime: newStartTime, endTime: newEndTime } : b))
    );

    const s = new Date(newStartTime);
    const dayNames = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
    const timeLabel = `${dayNames[s.getDay()]} lúc ${s.getHours().toString().padStart(2, '0')}:${s.getMinutes().toString().padStart(2, '0')}`;
    showToast(`Đã dời công việc sang ${timeLabel} thành công!`);

    try {
      const currentTask = timeBlocks.find((b) => b.id === blockId);
      // 2. Persist in PostgreSQL via API
      await taskService.updateTask(blockId, {
        title: currentTask?.title,
        categoryType: currentTask?.categoryType,
        priority: currentTask?.priority,
        status: currentTask?.status,
        startTime: newStartTime,
        endTime: newEndTime,
        workspaceId: currentTask?.workspaceId ?? activeWorkspace?.id,
      });
      await loadData(activeWorkspace?.id);
    } catch (err) {
      console.error('Lỗi khi dời giờ công việc:', err);
      showToast('Lỗi khi cập nhật thời gian vào máy chủ!');
      await loadData(activeWorkspace?.id);
    }
  };

  // Handle toggling complete status from Tasks view
  const handleToggleStatus = async (task: TimeBlock) => {
    const nextStatus = task.status === 'COMPLETED' ? 'TODO' : 'COMPLETED';
    setTimeBlocks((prev) =>
      prev.map((b) => (b.id === task.id ? { ...b, status: nextStatus as any } : b))
    );
    showToast(nextStatus === 'COMPLETED' ? 'Đã đánh dấu hoàn thành công việc!' : 'Đã chuyển trạng thái sang Cần làm');
    try {
      await taskService.updateTask(task.id, { title: task.title, status: nextStatus });

      // Nếu là thói quen định kỳ (recurring habit), tự động ghi nhận check-in vào CSDL nhatkythoiquen
      if (task.isRecurring && nextStatus === 'COMPLETED') {
        try {
          await habitService.checkIn({
            taskId: task.id,
            status: 'COMPLETED',
            note: 'Hoàn thành từ danh sách thói quen hàng ngày',
          });
          showToast(`Đã ghi nhận check-in chuỗi thói quen "${task.title}"!`);
        } catch (habitErr) {
          console.warn('Lỗi ghi nhận check-in thói quen:', habitErr);
        }
      }

      await loadData(activeWorkspace?.id);
    } catch (err) {
      console.error('Lỗi khi cập nhật trạng thái:', err);
      await loadData(activeWorkspace?.id);
    }
  };

  // Handle scheduling from AI Assistant
  const handleScheduleFromAI = async (newTask: Partial<TimeBlock>) => {
    try {
      const now = new Date();
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const created = await taskService.createTask({
        title: newTask.title || 'Công việc mới',
        note: newTask.note || (newTask as any).description,
        description: newTask.note || (newTask as any).description,
        startTime: newTask.startTime || `${todayStr}T15:00:00+07:00`,
        endTime: newTask.endTime || `${todayStr}T16:00:00+07:00`,
        categoryType: newTask.categoryType || 'WORK',
        priority: (newTask as any).priority || 'MEDIUM',
        status: newTask.status || 'TODO',
        isAutoScheduled: true,
        workspaceId: activeWorkspace?.id,
      });
      showToast('Trợ lý AI đã thêm công việc vào lịch thành công!');
      await loadData(activeWorkspace?.id);
      return created;
    } catch (err) {
      console.error('Lỗi xếp lịch AI:', err);
      showToast('Lỗi khi lưu công việc từ Trợ lý AI');
    }
  };

  const displayName = currentUser ? currentUser.fullName : 'Khách';

  // ── Dedicated Full-Page Authentication View (Not a modal/popup) ──
  if (!currentUser) {
    return (
      <AuthPage
        onLoginSuccess={handleLoginSuccess}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  return (
    <div className={`app-layout ${backgroundSettings.backgroundType !== 'NONE' && backgroundSettings.backgroundUrl ? 'has-custom-bg' : ''}`}>
      {/* ── Personalized Custom Background Layer (Image or Looping Video with Dark Overlay) ── */}
      {backgroundSettings.backgroundType !== 'NONE' && backgroundSettings.backgroundUrl && (
        <div className="app-custom-bg-root">
          {backgroundSettings.backgroundType === 'VIDEO' ? (
            <video
              key={safeVideoBgUrl || backgroundSettings.backgroundUrl}
              src={safeVideoBgUrl || backgroundSettings.backgroundUrl}
              autoPlay
              loop
              muted
              playsInline
              className="app-custom-bg-media"
            />
          ) : (
            <div
              className="app-custom-bg-media"
              style={{ backgroundImage: `url(${backgroundSettings.backgroundUrl})` }}
            />
          )}
          {/* Overlay: Phủ sáng ở light mode, Phủ tối ở dark mode (Tự động thích ứng, tùy chỉnh % trong Cài đặt) */}
          <div
            className="app-custom-bg-overlay"
            style={{
              backgroundColor: theme === 'dark'
                ? `rgba(10, 15, 30, ${(backgroundSettings.overlayDarkness ?? 50) / 100})`
                : `rgba(248, 250, 252, ${(backgroundSettings.overlayDarkness ?? 50) / 100})`,
            }}
          />
        </div>
      )}

      {/* ── Left Sidebar ── */}
      <Sidebar
        categories={categories}
        userName={displayName}
        activeNav={activeNav}
        onNavChange={navigateTo}
        selectedCategory={selectedCategory}
        onSelectCategory={selectCategoryAndNavigate}
        onAddCategory={handleOpenAddCategory}
        onEditCategory={handleOpenEditCategory}
        onDeleteCategory={handleDeleteCategory}
        currentUser={currentUser}
        onOpenAuthModal={handleLogout}
        onOpenSettingsModal={() => navigateTo('settings')}
        onLogout={handleLogout}
        activeWorkspace={activeWorkspace}
        onWorkspaceChange={selectWorkspaceAndNavigate}
        onShowToast={showToast}
      />

      {/* ── Center Main Content ── */}
      <main className="app-main">
        {activeNav === 'settings' ? (
          <div key={activeNav} className="view-transition-container" style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
            <SettingsPage
              currentUser={currentUser}
              theme={theme}
              onThemeChange={handleThemeChange}
              onUpdateProfile={handleUpdateProfile}
              onUpdateBackground={(bg) => setBackgroundSettings(bg)}
              onLogout={handleLogout}
              onShowToast={showToast}
              onBackToCalendar={() => navigateTo('calendar')}
              onDirtyChange={(dirty) => setIsSettingsDirty(dirty)}
              onSaveRef={(saveFn) => { settingsSaveRef.current = saveFn; }}
              onCancelRef={(cancelFn) => { settingsCancelRef.current = cancelFn; }}
            />
          </div>
        ) : (
          <>
            {/* Top bar header with Theme Toggle & Auth */}
            <TopBar
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              tasks={timeBlocks}
              onSelectSearchTask={handleSelectSearchTask}
              theme={theme}
              onToggleTheme={toggleTheme}
              currentUser={currentUser}
              onOpenAuthModal={() => navigateTo('settings')}
              workspaceName={activeWorkspace?.name || 'Không gian cá nhân'}
              activeNavTitle={
                activeNav === 'tasks' || activeNav === 'eisenhower' ? 'Công việc' :
                activeNav === 'productivity' ? 'Báo cáo năng suất' :
                'Lịch của tôi'
              }
              onSelectTask={(taskId) => {
                const task = timeBlocks.find((t) => t.id === taskId);
                if (task) {
                  handleSelectBlock(task);
                } else {
                  showToast(`Đã chọn thông báo liên quan đến công việc #${taskId}`);
                }
              }}
            />

            {/* Content Body: Calendar section OR Tasks View OR Productivity */}
            <div className="content-body" ref={contentBodyRef}>
              {activeNav === 'tasks' || activeNav === 'eisenhower' ? (
                /* ── Full Task Management & Eisenhower Matrix View (Tab "Công việc") ── */
                <div key={activeNav} style={{ flex: 1, overflowY: 'auto' }} className="view-transition-container">
                  <TasksView
                    tasks={displayedBlocks}
                    categories={categories}
                    onAddTask={() => {
                      openTaskModal(null);
                    }}
                    onAddQuadrantTask={(quadrant) => {
                      openTaskModal({
                        title: '',
                        categoryType: 'WORK',
                        eisenhowerQuadrant: quadrant,
                        priority: quadrant === 'DO_FIRST' ? 'URGENT' : quadrant === 'SCHEDULE' ? 'HIGH' : 'LOW',
                      });
                    }}
                    onEditTask={handleSelectBlock}
                    onDeleteTask={handleDeleteTask}
                    onToggleStatus={handleToggleStatus}
                    onShowToast={showToast}
                    onReload={() => loadData(activeWorkspace?.id)}
                  />
                </div>
              ) : activeNav === 'productivity' ? (
                /* ── Productivity Dashboard & AI Coach View (Tab "Báo cáo năng suất") ── */
                <div key={activeNav} style={{ flex: 1, overflowY: 'auto' }} className="view-transition-container">
                  <ProductivityDashboard
                    onShowToast={showToast}
                    onNavigateToCalendar={() => navigateTo('calendar')}
                  />
                </div>
              ) : (
                /* ── Weekly / Monthly Calendar Section (Tab "Lịch của tôi") ── */
                <div key={activeNav} className="calendar-section view-transition-container">
                  {/* Hero Header with Add Task Button */}
                  <div className="page-content" style={{ padding: '16px 0 0' }}>
                    <CalendarControls
                      userName={displayName}
                      timeBlocks={timeBlocks}
                      onSelectTask={handleSelectBlock}
                      currentWeekText={currentWeekText}
                      viewMode={viewMode}
                      onViewModeChange={setViewMode}
                      onPrevWeek={handlePrevDate}
                      onNextWeek={handleNextDate}
                      onToday={handleToday}
                      categories={categories}
                      selectedCategory={selectedCategory}
                      onToggleCategory={(catName) => {
                        setSelectedCategory((prev) => (prev === catName ? null : catName));
                      }}
                      statusFilter={statusFilter}
                      onStatusFilterChange={setStatusFilter}
                      onAddTaskClick={() => {
                        openTaskModal(null);
                      }}
                      onAutoScheduleClick={() => runViewTransition(() => setIsAutoScheduleModalOpen(true))}
                      isPrivacyUnlocked={isPrivacyUnlocked || unlockedScheduleIds.size > 0}
                      isGlobalPrivacyUnlocked={isPrivacyUnlocked}
                      unlockedScheduleIds={unlockedScheduleIds}
                      onUnlockSingle={handleUnlockSingleSchedule}
                      onTogglePrivacyLock={handleTogglePrivacyLock}
                      onUnlockSuccess={handleUnlockSuccess}
                    />
                  </div>

                  {/* Dynamic View: Month Grid OR Weekly/Daily Hourly Timeline Grid */}
                  <div key={`${viewMode}-${currentDate.toISOString().slice(0, 10)}`} className="calendar-transition-wrapper">
                    {viewMode === 'month' ? (
                      <MonthCalendar
                        currentDate={currentDate}
                        timeBlocks={displayedBlocks}
                        categories={categories}
                        selectedCategory={selectedCategory}
                        statusFilter={statusFilter}
                        onSelectBlock={handleSelectBlock}
                        onAddAtDate={handleAddAtDate}
                        onDeleteTask={handleDeleteTask}
                        onToggleTaskStatus={handleToggleTaskStatus}
                        onDuplicateTask={async (task) => {
                          await taskService.createTask({ ...task, id: undefined, title: `${task.title} (bản sao)`, status: 'TODO', isLocked: false, workspaceId: activeWorkspace?.id });
                          showToast('Đã nhân bản công việc!');
                          await loadData(activeWorkspace?.id);
                        }}
                        onToggleTaskLock={async (id, locked) => {
                          await taskService.updateTask(id, { isLocked: locked });
                          await loadData(activeWorkspace?.id);
                        }}
                        isPrivacyUnlocked={isPrivacyUnlocked}
                        unlockedScheduleIds={unlockedScheduleIds}
                        onUnlockSingle={handleUnlockSingleSchedule}
                        onUnlockSuccess={handleUnlockSuccess}
                        onLockSingle={handleLockSingleSchedule}
                        onTogglePrivacyLock={handleTogglePrivacyLock}
                      />
                    ) : (
                      <WeeklyCalendar
                        focusedTaskId={focusedCalendarTaskId}
                        days={activeDays}
                        timeBlocks={displayedBlocks}
                        categories={categories}
                        selectedCategory={selectedCategory}
                        statusFilter={statusFilter}
                        onSelectBlock={handleSelectBlock}
                        onAddAtSlot={handleAddAtSlot}
                        onRescheduleTask={handleRescheduleTask}
                        onReload={() => loadData(activeWorkspace?.id)}
                        onShowToast={showToast}
                        onJumpToDate={(date) => setCurrentDate(date)}
                        onDeleteTask={handleDeleteTask}
                        onToggleTaskStatus={handleToggleTaskStatus}
                        isPrivacyUnlocked={isPrivacyUnlocked}
                        unlockedScheduleIds={unlockedScheduleIds}
                        onUnlockSingle={handleUnlockSingleSchedule}
                        onUnlockSuccess={handleUnlockSuccess}
                        onLockSingle={handleLockSingleSchedule}
                        onTogglePrivacyLock={handleTogglePrivacyLock}
                      />
                    )}
                  </div>

                  {/* Thanh thống kê tuần: dẹp xuống mỏng gọn, thanh mảnh ở chân lịch */}
                  <StatsBar stats={computedWeekStats} />
                </div>
              )}

              {/* ── Resizer Splitter Bar (Drag to resize AI Panel width up to 300px max) ── */}
              {!isAiPanelCollapsed && (
                <div
                  className={`ai-panel-resizer ${isResizingAiPanel ? 'resizing' : ''}`}
                  onMouseDown={handleMouseDownResize}
                  onDoubleClick={() => {
                    setAiPanelWidth(300);
                    try {
                      localStorage.setItem('smarttask_ai_panel_width', '300');
                    } catch {}
                    showToast('Đã đặt lại kích thước Trợ lý AI về 300px');
                  }}
                  title="Kéo sang phải để thu hẹp Trợ lý AI (Mặc định tối đa 300px, thu hẹp tối đa 180px, nhấp đúp để đặt lại 300px)"
                >
                  <div className="resizer-handle-pill" />
                </div>
              )}

              {/* ── Right Panel: AI Assistant SmartTask ── */}
              <AIAssistantPanel
                width={isAiPanelCollapsed ? 56 : aiPanelWidth}
                isCollapsed={isAiPanelCollapsed}
                onToggleCollapse={handleToggleAiPanelCollapse}
                onResetWidth={() => {
                  setAiPanelWidth(300);
                  try {
                    localStorage.setItem('smarttask_ai_panel_width', '300');
                  } catch {}
                  showToast('Đã đặt lại kích thước Trợ lý AI về 300px');
                }}
                currentDate={currentDate}
                activeWorkspace={activeWorkspace}
                onShowToast={showToast}
                onImportApplied={() => loadData(activeWorkspace?.id)}
                onScheduleTask={handleScheduleFromAI}
                onEditTaskDetails={(info) => {
                  openTaskModal({
                    id: info.id,
                    taskId: info.id,
                    title: info.title,
                    startTime: `${info.date}T${info.startTime}:00+07:00`,
                    endTime: `${info.date}T${info.endTime}:00+07:00`,
                    priority: info.priority || 'MEDIUM',
                    categoryType: info.categoryType || 'WORK',
                    status: 'TODO',
                  });
                }}
              />
            </div>
          </>
        )}
      </main>

      {/* ── Add / Edit / Delete Task Modal ── */}
      <TaskModal
        isOpen={isModalOpen}
        onClose={closeTaskModal}
        onSave={handleSaveTask}
        onDelete={handleDeleteTask}
        categories={categories}
        initialData={editingBlock}
      />

      {/* ── Category Management Modal (Add / Edit / Delete) ── */}
      <CategoryModal
        isOpen={isCategoryModalOpen}
        onClose={closeCategoryModal}
        onSave={handleSaveCategory}
        onDelete={handleDeleteCategory}
        category={editingCategory}
      />

      {/* ── Auto Schedule Modal ── */}
      <AutoScheduleModal
        isOpen={isAutoScheduleModalOpen}
        onClose={() => runViewTransition(() => setIsAutoScheduleModalOpen(false))}
        workspaceId={activeWorkspace?.id}
        onApplied={() => loadData(activeWorkspace?.id)}
        onShowToast={showToast}
      />

      {/* ── Floating Toast Notification ── */}
      {toast && (
        <div
          className={`smarttask-toast ${toast.isClosing ? 'toast-exit' : 'toast-enter'}`}
          style={{
            position: 'fixed',
            bottom: 24,
            right: 24,
            zIndex: 99999,
            background: theme === 'dark' ? 'rgba(23, 37, 84, 0.96)' : 'rgba(15, 23, 42, 0.94)',
            color: '#FFFFFF',
            padding: '12px 18px',
            borderRadius: 14,
            boxShadow: '0 12px 32px rgba(0,0,0,0.28), 0 2px 8px rgba(0,0,0,0.12)',
            fontSize: '0.88rem',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            border: '1px solid rgba(255, 255, 255, 0.16)',
            backdropFilter: 'blur(16px)',
            WebkitBackdropFilter: 'blur(16px)',
            maxWidth: '90vw',
          }}
        >
          <div style={{ color: '#10B981', display: 'flex', alignItems: 'center' }}>
            <CheckCircle2 size={18} />
          </div>
          <span style={{ flex: 1 }}>{toast.message}</span>
          <button
            type="button"
            onClick={closeToast}
            style={{
              background: 'none',
              border: 'none',
              color: 'rgba(255, 255, 255, 0.7)',
              cursor: 'pointer',
              padding: 4,
              borderRadius: 6,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginLeft: 4,
              transition: 'color 0.15s ease',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.color = '#fff')}
            onMouseLeave={(e) => (e.currentTarget.style.color = 'rgba(255, 255, 255, 0.7)')}
            title="Đóng thông báo"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* ── Modal Cảnh báo thay đổi chưa lưu khi chuyển trang (Navigation Exit) ── */}
      {showUnsavedExitModal && typeof document !== 'undefined' && createPortal(
        <div className="settings-custom-modal-backdrop" onClick={() => setShowUnsavedExitModal(false)}>
          <div className="settings-custom-modal" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
            <div className="settings-modal-header">
              <div className="settings-modal-title-group">
                <AlertTriangle size={20} style={{ color: '#F59E0B' }} />
                <h3 className="settings-modal-title">Bạn có thay đổi chưa lưu</h3>
              </div>
              <button
                type="button"
                className="close-btn"
                onClick={() => setShowUnsavedExitModal(false)}
                title="Đóng"
              >
                <X size={18} />
              </button>
            </div>

            <div className="settings-modal-body">
              <p className="settings-modal-desc">
                Bạn vừa thay đổi cài đặt hoặc cấu hình khung giờ mà chưa lưu lại. Bạn có muốn lưu các thiết lập này trước khi rời đi không?
              </p>
            </div>

            <div className="settings-modal-footer">
              <button
                type="button"
                className="btn-modal-cancel"
                onClick={() => {
                  setShowUnsavedExitModal(false);
                  setPendingNav(null);
                }}
              >
                Ở lại
              </button>
              <button
                type="button"
                className="btn-modal-discard"
                onClick={() => {
                  settingsCancelRef.current?.();
                  setIsSettingsDirty(false);
                  setShowUnsavedExitModal(false);
                  if (pendingNav) {
                    runViewTransition(() => setActiveNav(pendingNav));
                    setPendingNav(null);
                  }
                }}
              >
                Không lưu (Bỏ qua)
              </button>
              <button
                type="button"
                className="btn-modal-confirm"
                onClick={async () => {
                  if (settingsSaveRef.current) {
                    await settingsSaveRef.current();
                  }
                  setIsSettingsDirty(false);
                  setShowUnsavedExitModal(false);
                  if (pendingNav) {
                    runViewTransition(() => setActiveNav(pendingNav));
                    setPendingNav(null);
                  }
                }}
              >
                <Check size={15} />
                <span>Lưu thiết lập</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
