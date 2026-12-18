import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';

export type AppLang = 'vi' | 'en';

const STORAGE_KEY = 'smarttask_language';

export function languageLabelToCode(label?: string | null): AppLang {
  if (!label) return 'vi';
  const norm = label.trim().toLowerCase();
  if (norm === 'en' || norm === 'english' || norm.startsWith('en-')) return 'en';
  return 'vi';
}

export function codeToLanguageLabel(lang: AppLang): string {
  return lang === 'en' ? 'English' : 'Tiếng Việt';
}

const VI_DICT: Record<string, string> = {
  // Navigation & App Shell
  'nav.calendar': 'Lịch của tôi',
  'nav.tasks': 'Công việc',
  'nav.insights': 'Báo cáo năng suất',
  'nav.notes': 'Ghi chú',
  'nav.settings': 'Cài đặt',
  'nav.teamBoard': 'Bảng Kanban',
  'nav.teamBacklog': 'Danh sách việc nhóm',
  'nav.teamCalendar': 'Lịch nhóm',
  'nav.teamSettings': 'Thành viên & Cài đặt',
  'sidebar.personal': 'Cá nhân',
  'sidebar.team': 'Nhóm',
  'sidebar.myCategories': 'Danh mục của tôi',
  'sidebar.addCategory': 'Thêm danh mục',
  'sidebar.workspaces': 'Không gian làm việc',
  'sidebar.accountSettings': 'Tài khoản & Thiết lập',
  'sidebar.adminPortal': 'Truy cập trang quản trị',
  'sidebar.signOut': 'Đăng xuất',
  'sidebar.signIn': 'Đăng nhập',
  'sidebar.collapse': 'Thu gọn thanh bên',
  'sidebar.expand': 'Mở rộng thanh bên',

  // TopBar
  'topbar.searchPlaceholder': 'Tìm công việc, lịch hẹn...',
  'topbar.clearSearch': 'Xóa tìm kiếm',
  'topbar.matchingTasks': 'Công việc phù hợp',
  'topbar.noMatchingTasks': 'Không tìm thấy công việc phù hợp.',
  'topbar.searchHint': '↑ ↓ di chuyển · Enter để mở · Esc để đóng',
  'topbar.locating': 'Đang lấy vị trí...',
  'topbar.locationBlocked': 'Vị trí bị chặn!',
  'topbar.locationOsBlocked': 'Chặn bởi thiết bị',
  'topbar.locationTimeout': 'Hết giờ GPS',
  'topbar.locationUnavailable': 'Mất tín hiệu GPS',
  'topbar.locationUnsupported': 'Không hỗ trợ GPS',
  'topbar.locationInsecure': 'Cần HTTPS',
  'topbar.location': 'Vị trí',
  'topbar.notifications': 'Thông báo',
  'topbar.signIn': 'Đăng nhập',

  // Calendar Controls
  'cal.hello': 'Xin chào',
  'cal.goodDay': 'Chúc bạn một ngày tốt lành!',
  'cal.today': 'Hôm nay',
  'cal.day': 'Ngày',
  'cal.week': 'Tuần',
  'cal.month': 'Tháng',
  'cal.invitations': 'Chia sẻ',
  'cal.invitationsTooltip': 'Chia sẻ, xem lời mời lịch trình & tham gia bằng mã chia sẻ',
  'cal.autoSchedule': 'Tự động xếp lịch AI',
  'cal.addTask': 'Thêm công việc',
  'cal.category': 'Phân loại',
  'cal.allCategories': 'Tất cả phân loại',
  'cal.allStatuses': 'Tất cả trạng thái',
  'cal.statusTodo': 'Cần làm',
  'cal.statusInProgress': 'Đang làm',
  'cal.statusOverdue': 'Đã qua',
  'cal.statusCompleted': 'Đã hoàn thành',
  'cal.upcomingTitle': 'CÔNG VIỆC SẮP TỚI',
  'cal.noUpcoming': 'Không còn việc sắp tới hôm nay',
  'cal.inProgressNow': 'Đang diễn ra',
  'cal.prevRange': 'Khoảng trước',
  'cal.nextRange': 'Khoảng sau',

  // StatsBar
  'stats.regionLabel': 'Tổng quan lịch trình tuần',
  'stats.weeklyProgress': 'Tiến độ tuần này',
  'stats.scheduledTime': 'Thời lượng đã xếp',
  'stats.freeTime': 'Thời gian còn trống',
  'stats.tasksUnit': 'việc',
  'stats.hoursUnit': 'giờ',
  'stats.slotsUnit': 'khung giờ',
  'stats.completedAll': '100% hoàn thành',
  'stats.remainingPrefix': 'Còn',

  // Notification Dropdown
  'notif.title': 'Thông báo',
  'notif.newSuffix': 'mới',
  'notif.markAllRead': 'Đọc hết',
  'notif.all': 'Tất cả',
  'notif.unread': 'Chưa đọc',
  'notif.emptyAll': 'Chưa có thông báo nào.',
  'notif.emptyUnread': 'Bạn đã đọc hết thông báo.',
  'notif.justNow': 'Vừa xong',
  'notif.yesterday': 'Hôm qua',
  'notif.recent': 'Gần đây',
  'notif.kindReminder': 'Nhắc nhở',
  'notif.kindAi': 'Gợi ý AI',
  'notif.kindAlert': 'Cảnh báo',
  'notif.kindSuccess': 'Tiến độ',
  'notif.kindSystem': 'Hệ thống',

  // Settings Page Header & Tabs
  'settings.pageTitle': 'Tài khoản & Thiết lập cá nhân',
  'settings.pageSubtitle': 'Thiết lập kế hoạch làm việc của bạn cùng SmartTask. AI sẽ tôn trọng những giới hạn này khi đề xuất lịch.',
  'settings.syncing': 'Đang đồng bộ...',
  'settings.unsaved': 'Có thay đổi chưa lưu',
  'settings.synced': 'Đã đồng bộ',
  'settings.tab.account': 'Hồ sơ & Tài khoản',
  'settings.tab.schedule': 'Giờ làm việc & Lịch',
  'settings.tab.ai': 'Trợ lý AI & Quyền',
  'settings.tab.appearance': 'Hình nền & Giao diện',
  'settings.tab.notifications': 'Thông báo & Nhắc hẹn',

  // Settings Account Card
  'settings.account.title': 'Thông tin tài khoản',
  'settings.account.subtitle': 'Thông tin dùng trong không gian cá nhân của bạn.',
  'settings.account.uploadAvatar': 'Tải ảnh lên',
  'settings.account.avatarHistory': 'Lịch sử ảnh',
  'settings.account.removeAvatar': 'Xóa ảnh',
  'settings.account.emailVerified': 'Email đã xác minh',
  'settings.account.emailUnverified': 'Chưa xác minh email',
  'settings.account.verifyEmailBtn': 'Xác minh ngay',
  'settings.account.fullName': 'Họ và tên',
  'settings.account.fullNamePlaceholder': 'Nhập họ và tên',
  'settings.account.phone': 'Số điện thoại',
  'settings.account.emailLabel': 'Email (Định danh tài khoản)',
  'settings.account.language': 'Ngôn ngữ',
  'settings.account.timezone': 'Múi giờ',

  // Email Verification Modal
  'settings.verifyEmail.title': 'Xác minh địa chỉ email',
  'settings.verifyEmail.desc': 'Nhập mã xác thực 6 chữ số đã được gửi tới email tài khoản của bạn để kích hoạt đầy đủ tính năng gửi email tổng hợp và khôi phục bảo mật.',
  'settings.verifyEmail.otpLabel': 'Mã OTP xác minh (6 chữ số)',
  'settings.verifyEmail.resendIn': 'Gửi lại sau',
  'settings.verifyEmail.resend': 'Gửi lại mã',
  'settings.verifyEmail.sending': 'Đang gửi...',
  'settings.verifyEmail.confirm': 'Xác nhận email',
  'settings.verifyEmail.verifying': 'Đang xác minh...',
  'settings.verifyEmail.success': 'Xác minh địa chỉ email thành công!',

  // Settings Security Card
  'settings.security.title': 'Đổi mật khẩu',
  'settings.security.subtitle': 'Bảo mật tài khoản và cập nhật mật khẩu đăng nhập của bạn.',
  'settings.security.password': 'Mật khẩu',
  'settings.security.noPasswordGoogle': 'Chưa tạo mật khẩu (Đăng nhập Google)',
  'settings.security.createCreds': 'Tạo tài khoản & Mật khẩu',
  'settings.security.changePassword': 'Đổi mật khẩu',
  'settings.security.currentSession': 'Phiên làm việc hiện tại',
  'settings.security.logout': 'Đăng xuất',
  'settings.sessions.title': 'Thiết bị & Phiên đăng nhập',
  'settings.sessions.activeCount': 'đang hoạt động',
  'settings.sessions.thisDevice': 'Thiết bị này',
  'settings.sessions.activeNow': 'Đang hoạt động',
  'settings.sessions.revoke': 'Thu hồi',
  'settings.sessions.revoking': 'Đang thu hồi...',
  'settings.sessions.revokeOthers': 'Đăng xuất thiết bị khác',
  'settings.sessions.loading': 'Đang tải danh sách thiết bị...',
  'settings.sessions.refresh': 'Làm mới danh sách phiên',
  'settings.sessions.signedInAt': 'Đăng nhập lúc',

  // Settings Schedule & Time Slots
  'settings.schedule.title': 'Giờ làm việc & Lịch trình',
  'settings.schedule.subtitle': 'Thiết lập thời gian ưu tiên và khoảng nghỉ cố định trong ngày.',
  'settings.schedule.workDays': 'Ngày làm việc trong tuần',
  'settings.schedule.mainWorkHours': 'Khung giờ làm việc chính',
  'settings.schedule.allSelectedDays': 'Toàn bộ các ngày đã chọn',
  'settings.schedule.hoursPerDay': 'giờ/ngày',
  'settings.schedule.lunchBreak': 'Khung giờ nghỉ trưa',
  'settings.schedule.buffer': 'Nghỉ đệm giữa 2 việc',
  'settings.schedule.minutes': 'phút',
  'settings.schedule.peakTime': 'Khung giờ hiệu suất cao (Peak Productivity)',
  'settings.schedule.peakMorning': 'Buổi sáng (08:00 – 11:30) · Tập trung sâu',
  'settings.schedule.peakAfternoon': 'Buổi chiều (13:30 – 17:00) · Năng động',
  'settings.schedule.peakEvening': 'Buổi tối (19:00 – 22:00) · Yên tĩnh',
  'settings.schedule.peakAllDay': 'Linh hoạt cả ngày',
  'settings.schedule.allowWeekendTitle': 'Cho phép Sức khỏe & Giải trí cuối tuần',
  'settings.schedule.allowWeekendSub': 'Đề xuất lịch đọc sách, thể thao vào T7 – CN (08:00–18:00)',
  'settings.schedule.autoRescheduleTitle': 'Tự động dời lịch khi công việc quá hạn',
  'settings.schedule.autoRescheduleSub': 'AI tự động tìm khoảng trống mới thích hợp khi bạn bận',
  'settings.slots.title': 'Quản lý khung giờ cố định',
  'settings.slots.subtitle': 'Cấu hình thời khóa biểu, ca học hoặc ca làm việc cố định để AI tự quy đổi chính xác.',
  'settings.slots.searchPlaceholder': 'Tìm kiếm khung giờ',
  'settings.slots.allCategories': 'Tất cả phân loại',
  'settings.slots.addSlot': 'Thêm khung giờ',
  'settings.slots.loading': 'Đang tải cấu hình khung giờ...',
  'settings.slots.emptyFiltered': 'Không tìm thấy khung giờ nào phù hợp.',
  'settings.slots.empty': 'Chưa có khung giờ cố định nào.',
  'settings.slots.clearFilter': 'Xóa bộ lọc tìm kiếm',
  'settings.slots.addFirst': '+ Thêm khung giờ đầu tiên',
  'settings.slots.slotName': 'Tên khung giờ',
  'settings.slots.startEnd': 'Bắt đầu – Kết thúc',
  'settings.slots.myGroup': 'Nhóm của tôi',
  'settings.slots.noteLabel': 'Ghi chú:',
  'settings.slots.notePlaceholder': 'Ghi chú (VD: Đi học - tiết 1)',

  // Settings AI Control Card
  'settings.ai.title': 'Quyền kiểm soát trợ lý AI',
  'settings.ai.subtitle': 'AI đề xuất lịch phù hợp, bạn luôn là người quyết định.',
  'settings.ai.autoFindTitle': 'Tự động tìm khung giờ cho việc chưa có lịch',
  'settings.ai.autoFindSub': 'Ưu tiên việc quan trọng và tránh giờ nghỉ của bạn.',
  'settings.ai.alwaysAskTitle': 'Luôn hỏi trước khi thêm hoặc đổi lịch',
  'settings.ai.alwaysAskSub': 'Xem trước toàn bộ thay đổi và xác nhận để áp dụng.',
  'settings.ai.splitLongTitle': 'Cho phép chia nhỏ công việc dài',
  'settings.ai.splitLongSub': 'Mỗi phiên tối thiểu 60 phút. Không chia các lịch hẹn cố định.',
  'settings.ai.moveFixedTitle': 'Tự di chuyển công việc đã có giờ cố định',
  'settings.ai.moveFixedOn': 'Đang bật. Các công việc cố định bị trùng có thể được điều chỉnh linh hoạt.',
  'settings.ai.moveFixedOff': 'Đang tắt. Các cuộc họp và lịch cá nhân được giữ nguyên.',
  'settings.ai.workspaceAccessTitle': 'Quản lý quyền AI truy cập Không gian làm việc',
  'settings.ai.workspaceAccessSub': 'Kiểm soát không gian nào AI được phép đọc dữ liệu để bảo vệ bí mật công việc cá nhân.',
  'settings.ai.workspaceAccessBtn': 'Cấu hình quyền AI',

  // Settings Appearance Card
  'settings.appearance.title': 'Hình nền cá nhân hóa & Video',
  'settings.appearance.subtitle': 'Cài đặt ảnh hoặc video động làm hình nền. Kèm bộ lọc phủ tối để giữ độ tương phản.',
  'settings.appearance.themeLabel': 'Giao diện',
  'settings.appearance.light': 'Sáng',
  'settings.appearance.dark': 'Tối',
  'settings.appearance.emptyTitle': 'Chưa có hình nền cá nhân hóa',
  'settings.appearance.emptySub': 'Ứng dụng đang dùng giao diện màu nền mặc định.',
  'settings.appearance.uploadBtn': 'Tải ảnh / Video từ máy',
  'settings.appearance.removeBtn': 'Xóa hình nền',
  'settings.appearance.overlayDark': 'Phủ tối',
  'settings.appearance.overlayLight': 'Phủ sáng',
  'settings.appearance.overlayLabel': 'Độ phủ hình nền',
  'settings.appearance.historyTitle': 'Lịch sử hình nền & video đã tải lên',
  'settings.appearance.historyEmpty': 'Chưa có hình nền nào trong lịch sử.',

  // Settings Notifications Card
  'settings.notif.title': 'Thông báo',
  'settings.notif.subtitle': 'Đủ để nhớ, không làm gián đoạn.',
  'settings.notif.remindBefore': 'Nhắc trước khi bắt đầu',
  'settings.notif.dnd': 'Không làm phiền',
  'settings.notif.dndNote': 'SmartTask sẽ không gửi nhắc việc trong khung giờ này.',
  'settings.notif.browserTitle': 'Thông báo trên trình duyệt (OS Notification Center)',
  'settings.notif.browserSub': 'Đẩy nhắc công việc và cảnh báo trùng lịch trực tiếp ra Trung tâm thông báo của hệ điều hành.',
  'settings.notif.permGranted': 'Đã cấp quyền hệ thống',
  'settings.notif.permDenied': 'Trình duyệt đang chặn thông báo — hãy bật lại tại biểu tượng ổ khóa trên thanh địa chỉ',
  'settings.notif.permDefault': 'Chưa cấp quyền — bật công tắc để cấp quyền nhận thông báo',
  'settings.notif.permUnsupported': 'Trình duyệt này không hỗ trợ Notification API',
  'settings.notif.testPushBtn': 'Gửi thông báo thử',
  'settings.notif.digestTitle': 'Tổng hợp gửi mail mỗi ngày',
  'settings.notif.digestSubPrefix': 'Tự động gửi email tổng hợp lịch trình lúc',
  'settings.notif.digestSubSuffix': 'mỗi ngày.',
  'settings.notif.digestTimeLabel': 'Giờ gửi email mỗi ngày',
  'settings.notif.digestSendNow': 'Gửi thử ngay',
  'settings.notif.digestSending': 'Đang gửi...',
  'settings.notif.digestNeedVerify': 'Cần xác minh địa chỉ email ở tab Hồ sơ & Tài khoản trước khi bật gửi email tự động.',

  // Settings Bottom Bar & Modals
  'settings.bottom.syncing': 'Đang lưu và đồng bộ các thiết lập...',
  'settings.bottom.dirty': 'Bạn có thay đổi chưa lưu. Lịch hiện tại không bị ảnh hưởng.',
  'settings.bottom.saved': 'Tất cả thay đổi đã được lưu và đồng bộ thành công!',
  'settings.bottom.clean': 'Các thay đổi đã được đồng bộ với hệ thống.',
  'settings.bottom.cancel': 'Hủy thay đổi',
  'settings.bottom.save': 'Lưu thiết lập',
  'common.close': 'Đóng',
  'common.cancel': 'Hủy bỏ',
  'common.stay': 'Ở lại',
  'common.discard': 'Không lưu (Bỏ qua)',
  'settings.unsavedModal.title': 'Bạn có thay đổi chưa lưu',
  'settings.unsavedModal.desc': 'Bạn vừa thay đổi cài đặt hoặc cấu hình khung giờ mà chưa lưu lại. Bạn có muốn lưu các thiết lập này trước khi rời đi không?',
};

const EN_DICT: Record<string, string> = {
  // Navigation & App Shell
  'nav.calendar': 'My Calendar',
  'nav.tasks': 'Tasks',
  'nav.insights': 'Productivity',
  'nav.notes': 'Notes',
  'nav.settings': 'Settings',
  'nav.teamBoard': 'Kanban Board',
  'nav.teamBacklog': 'Team Backlog',
  'nav.teamCalendar': 'Team Calendar',
  'nav.teamSettings': 'Members & Settings',
  'sidebar.personal': 'Personal',
  'sidebar.team': 'Team',
  'sidebar.myCategories': 'My Categories',
  'sidebar.addCategory': 'Add category',
  'sidebar.workspaces': 'Workspaces',
  'sidebar.accountSettings': 'Account & Settings',
  'sidebar.adminPortal': 'Admin Control Panel',
  'sidebar.signOut': 'Sign out',
  'sidebar.signIn': 'Sign in',
  'sidebar.collapse': 'Collapse sidebar',
  'sidebar.expand': 'Expand sidebar',

  // TopBar
  'topbar.searchPlaceholder': 'Search tasks, events...',
  'topbar.clearSearch': 'Clear search',
  'topbar.matchingTasks': 'Matching tasks',
  'topbar.noMatchingTasks': 'No matching tasks found.',
  'topbar.searchHint': '↑ ↓ navigate · Enter to open · Esc to close',
  'topbar.locating': 'Getting location...',
  'topbar.locationBlocked': 'Location blocked',
  'topbar.locationOsBlocked': 'OS location off',
  'topbar.locationTimeout': 'GPS timed out',
  'topbar.locationUnavailable': 'Location unavailable',
  'topbar.locationUnsupported': 'No GPS support',
  'topbar.locationInsecure': 'HTTPS required',
  'topbar.location': 'Location',
  'topbar.notifications': 'Notifications',
  'topbar.signIn': 'Sign in',

  // Calendar Controls
  'cal.hello': 'Hello',
  'cal.goodDay': 'Have a productive day!',
  'cal.today': 'Today',
  'cal.day': 'Day',
  'cal.week': 'Week',
  'cal.month': 'Month',
  'cal.invitations': 'Share',
  'cal.invitationsTooltip': 'Share schedules, view invitations & join with a share code',
  'cal.autoSchedule': 'AI Auto-Schedule',
  'cal.addTask': 'Add task',
  'cal.category': 'Category',
  'cal.allCategories': 'All categories',
  'cal.allStatuses': 'All statuses',
  'cal.statusTodo': 'To do',
  'cal.statusInProgress': 'In progress',
  'cal.statusOverdue': 'Overdue',
  'cal.statusCompleted': 'Completed',
  'cal.upcomingTitle': 'UPCOMING TODAY',
  'cal.noUpcoming': 'No more upcoming tasks today',
  'cal.inProgressNow': 'In progress',
  'cal.prevRange': 'Previous range',
  'cal.nextRange': 'Next range',

  // StatsBar
  'stats.regionLabel': 'Weekly schedule overview',
  'stats.weeklyProgress': 'Weekly progress',
  'stats.scheduledTime': 'Scheduled time',
  'stats.freeTime': 'Available time',
  'stats.tasksUnit': 'tasks',
  'stats.hoursUnit': 'hrs',
  'stats.slotsUnit': 'slots',
  'stats.completedAll': '100% done',
  'stats.remainingPrefix': 'Left:',

  // Notification Dropdown
  'notif.title': 'Notifications',
  'notif.newSuffix': 'new',
  'notif.markAllRead': 'Mark all read',
  'notif.all': 'All',
  'notif.unread': 'Unread',
  'notif.emptyAll': 'No notifications yet.',
  'notif.emptyUnread': 'You are all caught up.',
  'notif.justNow': 'Just now',
  'notif.yesterday': 'Yesterday',
  'notif.recent': 'Recently',
  'notif.kindReminder': 'Reminder',
  'notif.kindAi': 'AI Tip',
  'notif.kindAlert': 'Alert',
  'notif.kindSuccess': 'Progress',
  'notif.kindSystem': 'System',

  // Settings Page Header & Tabs
  'settings.pageTitle': 'Account & Preferences',
  'settings.pageSubtitle': 'Configure your schedule boundaries and preferences. SmartTask AI respects these limits when planning your day.',
  'settings.syncing': 'Syncing...',
  'settings.unsaved': 'Unsaved changes',
  'settings.synced': 'Synced',
  'settings.tab.account': 'Profile & Account',
  'settings.tab.schedule': 'Work Hours & Schedule',
  'settings.tab.ai': 'AI Assistant & Controls',
  'settings.tab.appearance': 'Background & Theme',
  'settings.tab.notifications': 'Notifications & Reminders',

  // Settings Account Card
  'settings.account.title': 'Account Information',
  'settings.account.subtitle': 'Personal details used across your workspace.',
  'settings.account.uploadAvatar': 'Upload photo',
  'settings.account.avatarHistory': 'Photo history',
  'settings.account.removeAvatar': 'Remove photo',
  'settings.account.emailVerified': 'Email verified',
  'settings.account.emailUnverified': 'Email unverified',
  'settings.account.verifyEmailBtn': 'Verify now',
  'settings.account.fullName': 'Full name',
  'settings.account.fullNamePlaceholder': 'Enter your full name',
  'settings.account.phone': 'Phone number',
  'settings.account.emailLabel': 'Email (Account identifier)',
  'settings.account.language': 'Language',
  'settings.account.timezone': 'Time zone',

  // Email Verification Modal
  'settings.verifyEmail.title': 'Verify your email address',
  'settings.verifyEmail.desc': 'Enter the 6-digit verification code sent to your email address to unlock daily email digests and security recovery.',
  'settings.verifyEmail.otpLabel': 'Verification OTP (6 digits)',
  'settings.verifyEmail.resendIn': 'Resend in',
  'settings.verifyEmail.resend': 'Resend code',
  'settings.verifyEmail.sending': 'Sending...',
  'settings.verifyEmail.confirm': 'Verify email',
  'settings.verifyEmail.verifying': 'Verifying...',
  'settings.verifyEmail.success': 'Email address verified successfully!',

  // Settings Security Card
  'settings.security.title': 'Password & Security',
  'settings.security.subtitle': 'Protect your account and update your sign-in password.',
  'settings.security.password': 'Password',
  'settings.security.noPasswordGoogle': 'No password set (Google Sign-In)',
  'settings.security.createCreds': 'Create Password',
  'settings.security.changePassword': 'Change password',
  'settings.security.currentSession': 'Current session',
  'settings.security.logout': 'Sign out',
  'settings.sessions.title': 'Active Sessions & Devices',
  'settings.sessions.activeCount': 'active',
  'settings.sessions.thisDevice': 'This device',
  'settings.sessions.activeNow': 'Active now',
  'settings.sessions.revoke': 'Revoke',
  'settings.sessions.revoking': 'Revoking...',
  'settings.sessions.revokeOthers': 'Sign out other devices',
  'settings.sessions.loading': 'Loading active devices...',
  'settings.sessions.refresh': 'Refresh session list',
  'settings.sessions.signedInAt': 'Signed in',

  // Settings Schedule & Time Slots
  'settings.schedule.title': 'Work Hours & Schedule',
  'settings.schedule.subtitle': 'Set your preferred working hours and daily break intervals.',
  'settings.schedule.workDays': 'Working days',
  'settings.schedule.mainWorkHours': 'Primary working hours',
  'settings.schedule.allSelectedDays': 'Applies to all selected days',
  'settings.schedule.hoursPerDay': 'hrs/day',
  'settings.schedule.lunchBreak': 'Lunch break',
  'settings.schedule.buffer': 'Buffer between tasks',
  'settings.schedule.minutes': 'min',
  'settings.schedule.peakTime': 'Peak Productivity Window',
  'settings.schedule.peakMorning': 'Morning (08:00 – 11:30) · Deep focus',
  'settings.schedule.peakAfternoon': 'Afternoon (13:30 – 17:00) · Active work',
  'settings.schedule.peakEvening': 'Evening (19:00 – 22:00) · Quiet time',
  'settings.schedule.peakAllDay': 'Flexible all day',
  'settings.schedule.allowWeekendTitle': 'Allow Health & Leisure on weekends',
  'settings.schedule.allowWeekendSub': 'Suggest reading and workouts on Sat – Sun (08:00–18:00)',
  'settings.schedule.autoRescheduleTitle': 'Auto-reschedule overdue tasks',
  'settings.schedule.autoRescheduleSub': 'Automatically find new open slots when plans slip',
  'settings.slots.title': 'Fixed Time Slots',
  'settings.slots.subtitle': 'Define class periods or fixed shifts so SmartTask AI maps timetables accurately.',
  'settings.slots.searchPlaceholder': 'Search time slots',
  'settings.slots.allCategories': 'All categories',
  'settings.slots.addSlot': 'Add slot',
  'settings.slots.loading': 'Loading time slots...',
  'settings.slots.emptyFiltered': 'No matching time slots found.',
  'settings.slots.empty': 'No fixed time slots configured yet.',
  'settings.slots.clearFilter': 'Clear search filters',
  'settings.slots.addFirst': '+ Add your first time slot',
  'settings.slots.slotName': 'Slot name',
  'settings.slots.startEnd': 'Start – End',
  'settings.slots.myGroup': 'Category',
  'settings.slots.noteLabel': 'Note:',
  'settings.slots.notePlaceholder': 'Note (e.g., Lecture - Period 1)',

  // Settings AI Control Card
  'settings.ai.title': 'AI Assistant Controls',
  'settings.ai.subtitle': 'AI recommends optimal schedules while you stay in control.',
  'settings.ai.autoFindTitle': 'Automatically find slots for unscheduled tasks',
  'settings.ai.autoFindSub': 'Prioritize important work and respect your break times.',
  'settings.ai.alwaysAskTitle': 'Always ask before adding or changing events',
  'settings.ai.alwaysAskSub': 'Preview proposed schedule changes and confirm before applying.',
  'settings.ai.splitLongTitle': 'Allow splitting long tasks',
  'settings.ai.splitLongSub': 'Minimum 60 minutes per session. Fixed appointments are never split.',
  'settings.ai.moveFixedTitle': 'Relocate conflicting fixed-time events',
  'settings.ai.moveFixedOn': 'Enabled. Conflicting fixed events may be flexibly moved to free slots.',
  'settings.ai.moveFixedOff': 'Disabled. Fixed meetings and appointments stay locked in place.',
  'settings.ai.workspaceAccessTitle': 'Workspace AI Access Permissions',
  'settings.ai.workspaceAccessSub': 'Control which workspaces AI is allowed to read to keep private data protected.',
  'settings.ai.workspaceAccessBtn': 'Configure AI Access',

  // Settings Appearance Card
  'settings.appearance.title': 'Custom Background & Video',
  'settings.appearance.subtitle': 'Upload an image or looping video wallpaper with adjustable contrast overlay.',
  'settings.appearance.themeLabel': 'Theme',
  'settings.appearance.light': 'Light',
  'settings.appearance.dark': 'Dark',
  'settings.appearance.emptyTitle': 'No custom wallpaper set',
  'settings.appearance.emptySub': 'Using the default SmartTask background surface.',
  'settings.appearance.uploadBtn': 'Upload Image / Video',
  'settings.appearance.removeBtn': 'Remove wallpaper',
  'settings.appearance.overlayDark': 'Dark scrim',
  'settings.appearance.overlayLight': 'Light veil',
  'settings.appearance.overlayLabel': 'Background overlay',
  'settings.appearance.historyTitle': 'Uploaded wallpaper history',
  'settings.appearance.historyEmpty': 'No uploaded wallpapers yet.',

  // Settings Notifications Card
  'settings.notif.title': 'Notifications',
  'settings.notif.subtitle': 'Timely reminders without unnecessary interruptions.',
  'settings.notif.remindBefore': 'Remind before start',
  'settings.notif.dnd': 'Do Not Disturb',
  'settings.notif.dndNote': 'SmartTask will pause push reminders during these hours.',
  'settings.notif.browserTitle': 'Browser & OS Notifications',
  'settings.notif.browserSub': 'Deliver task reminders and conflict alerts directly to your operating system Notification Center.',
  'settings.notif.permGranted': 'OS permission granted',
  'settings.notif.permDenied': 'Notifications are blocked by your browser — re-enable them in the address bar site settings',
  'settings.notif.permDefault': 'Permission not granted yet — turn on to authorize desktop alerts',
  'settings.notif.permUnsupported': 'This browser does not support the Web Notification API',
  'settings.notif.testPushBtn': 'Send test notification',
  'settings.notif.digestTitle': 'Daily Email Summary',
  'settings.notif.digestSubPrefix': 'Automatically email your daily schedule summary at',
  'settings.notif.digestSubSuffix': 'every day.',
  'settings.notif.digestTimeLabel': 'Daily delivery time',
  'settings.notif.digestSendNow': 'Send test email now',
  'settings.notif.digestSending': 'Sending...',
  'settings.notif.digestNeedVerify': 'Please verify your email address under Profile & Account before enabling daily email digests.',

  // Settings Bottom Bar & Modals
  'settings.bottom.syncing': 'Saving and syncing your settings...',
  'settings.bottom.dirty': 'You have unsaved changes. Your current schedule is unaffected.',
  'settings.bottom.saved': 'All changes saved and synced successfully!',
  'settings.bottom.clean': 'All settings are synced.',
  'settings.bottom.cancel': 'Discard changes',
  'settings.bottom.save': 'Save settings',
  'common.close': 'Close',
  'common.cancel': 'Cancel',
  'common.stay': 'Stay',
  'common.discard': 'Discard changes',
  'settings.unsavedModal.title': 'You have unsaved changes',
  'settings.unsavedModal.desc': 'You modified settings or time slots without saving. Would you like to save before leaving?',
};

interface LanguageContextValue {
  lang: AppLang;
  languageLabel: string;
  isEnglish: boolean;
  setLanguage: (langOrLabel: string) => void;
  t: (key: string, fallback?: string) => string;
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: 'vi',
  languageLabel: 'Tiếng Việt',
  isEnglish: false,
  setLanguage: () => { },
  t: (key, fallback) => VI_DICT[key] || fallback || key,
});

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<AppLang>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) return languageLabelToCode(stored);
      const settingsRaw = localStorage.getItem('smarttask_settings_full');
      if (settingsRaw) {
        const parsed = JSON.parse(settingsRaw);
        if (parsed?.language) return languageLabelToCode(parsed.language);
      }
    } catch {
      // ignore
    }
    return 'vi';
  });

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
    }
  }, [lang]);

  const setLanguage = useCallback((langOrLabel: string) => {
    const code = languageLabelToCode(langOrLabel);
    setLangState(code);
    try {
      localStorage.setItem(STORAGE_KEY, codeToLanguageLabel(code));
    } catch {
      // ignore
    }
  }, []);

  const t = useCallback(
    (key: string, fallback?: string) => {
      const dict = lang === 'en' ? EN_DICT : VI_DICT;
      return dict[key] ?? VI_DICT[key] ?? fallback ?? key;
    },
    [lang]
  );

  const value = useMemo<LanguageContextValue>(
    () => ({
      lang,
      languageLabel: codeToLanguageLabel(lang),
      isEnglish: lang === 'en',
      setLanguage,
      t,
    }),
    [lang, setLanguage, t]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}
