const ACTIVITY_EXACT_EN: Record<string, string> = {
  'Tạo mới công việc / khối thời gian': 'Created a task or time block',
  'Xóa công việc / khối thời gian': 'Deleted a task or time block',
  'Cập nhật công việc / trạng thái lịch': 'Updated a task or schedule status',
  'Tạo ghi chú cá nhân mới': 'Created a personal note',
  'Xóa ghi chú cá nhân': 'Deleted a personal note',
  'Cập nhật / ghim / khóa ghi chú': 'Updated, pinned, or locked a note',
  'Thao tác trên không gian làm việc nhóm': 'Performed a team workspace action',
  'Thao tác không gian làm việc cá nhân': 'Updated a personal workspace',
  'Quản lý danh mục công việc': 'Managed task categories',
  'Cập nhật tùy chọn cá nhân / khung giờ': 'Updated personal preferences or fixed time slots',
  'Tải lên hoặc xóa tệp phương tiện': 'Uploaded or deleted media files',
  'Chia sẻ / phản hồi lời mời lịch trình': 'Shared or responded to a schedule invitation',
  'Ghi nhận check-in chuỗi thói quen': 'Checked in a habit streak',
  'Cập nhật trạng thái thông báo': 'Updated notification status',
  'Cập nhật thông tin bảo mật hoặc phiên đăng nhập': 'Updated account security or session',
  'Đăng nhập thành công vào hệ thống': 'Signed in successfully',
  'Đăng nhập thất bại: email không tồn tại': 'Sign-in failed: email does not exist',
  'Đăng nhập thất bại: tài khoản đã bị khóa': 'Sign-in failed: account is locked',
  'Đăng nhập thất bại: sai mật khẩu': 'Sign-in failed: incorrect password',
  'Đăng ký tài khoản mới thành công': 'Registered a new account',
  'Đặt lại bộ đếm cooldown và làm mới trạng thái model AI': 'Reset AI model cooldowns and refreshed status',
};

const ACTIVITY_PATTERNS: Array<[RegExp, (...m: string[]) => string]> = [
  [/^Sử dụng trợ lý Gemini AI \((.+)\)$/, (action) => `Used Gemini AI assistant (${action})`],
  [/^Thao tác hệ thống \((.+)\)$/, (path) => `System action (${path})`],
  [/^Tạo mới tài khoản (.+) \((Quản trị viên|Người dùng)\)$/, (email, role) =>
    `Created account ${email} (${role === 'Quản trị viên' ? 'Administrator' : 'User'})`],
  [/^(Mở khóa|Khóa) tài khoản (.+)$/, (verb, email) =>
    `${verb === 'Mở khóa' ? 'Unlocked' : 'Locked'} account ${email}`],
  [/^(Cấp|Thu hồi) quyền Quản trị viên (?:cho|của) (.+)$/, (verb, email) =>
    `${verb === 'Cấp' ? 'Granted administrator access to' : 'Revoked administrator access from'} ${email}`],
  [/^Thu hồi (\d+) phiên đăng nhập của tài khoản (.+)$/, (count, email) =>
    `Revoked ${count} sign-in ${count === '1' ? 'session' : 'sessions'} for ${email}`],
  [/^Đã xóa vĩnh viễn tài khoản (.+) \(#(\d+)\)$/, (email, id) =>
    `Permanently deleted account ${email} (#${id})`],
  [/^Xóa bản ghi nhật ký hoạt động #(\d+)$/, (id) => `Deleted activity log entry #${id}`],
  [/^Dọn dẹp (\d+) nhật ký hoạt động cũ hơn (\d+) ngày$/, (count, days) =>
    `Cleaned up ${count} activity logs older than ${days} days`],
  [/^Dọn dẹp (\d+) tệp phương tiện dư thừa \((.+)\)$/, (count, size) =>
    `Cleaned up ${count} orphaned media files (${size})`],
  [/^Dọn (\d+) bản ghi rác \((\d+) ghi chú đã xóa, (\d+) thông báo đã xóa, (\d+) phiên đã thu hồi\)$/, (total, notes, notifs, sessions) =>
    `Purged ${total} stale records (${notes} deleted notes, ${notifs} deleted notifications, ${sessions} revoked sessions)`],
  [/^Xóa bản ghi phương tiện #(\d+) \((.+)\)$/, (id, name) => `Deleted media record #${id} (${name})`],
  [/^Cập nhật cấu hình hệ thống \(Bảo trì: (true|false), Đăng ký: (true|false)\)$/, (maint, reg) =>
    `Updated system settings (Maintenance: ${maint}, Registration: ${reg})`],
  [/^Gửi thông báo "(.+)" tới (\d+) tài khoản \((.+)\)$/s, (title, count, scope) =>
    `Sent notification “${title}” to ${count} ${count === '1' ? 'account' : 'accounts'} (${scope})`],
];

export function localizeAdminLogDescription(description: string | undefined, isEnglish: boolean): string {
  if (!description || !isEnglish) return description || '';
  const exact = ACTIVITY_EXACT_EN[description];
  if (exact) return exact;
  for (const [pattern, format] of ACTIVITY_PATTERNS) {
    const match = pattern.exec(description);
    if (match) return format(...match.slice(1));
  }
  return description;
}
