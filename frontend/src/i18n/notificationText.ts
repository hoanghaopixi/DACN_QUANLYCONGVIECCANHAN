type NoticeText = { type: string; title: string; message: string };

const duration = (value: string) => value.replace(/^(\d+) (phút|giờ|ngày)$/, (_, count, unit) => {
  const label = unit === 'phút' ? 'minute' : unit === 'giờ' ? 'hour' : 'day';
  return `${count} ${label}${Number(count) === 1 ? '' : 's'}`;
});

const dateTime = (value: string) => value.replace(' ngày ', ' on ');

const scheduleTitle = (title: string) => title === 'Lịch trình riêng tư' ? 'Private schedule' : title;

type NoticeRule = {
  type: string;
  title: RegExp;
  message: RegExp;
  render: (title: RegExpMatchArray, message: RegExpMatchArray) => Pick<NoticeText, 'title' | 'message'>;
};

// Match both fields and the category. Captured personal text is interpolated verbatim.
const permission = (value: string) => value === 'Chỉnh sửa' ? 'edit access' : 'view-only access';
const teamRole = (value: string) => value === 'Phó nhóm' ? 'deputy lead' : 'member';

const rules: NoticeRule[] = [
  { type: 'schedule_invite', title: /^Lời mời tham gia lịch trình: (.+)$/s,
    message: /^(.+) mời bạn tham gia lịch trình "(.+)" với quyền (Chỉnh sửa|Chỉ xem)(?: — Lời nhắn: "(.*)")?$/s,
    render: (t, m) => ({ title: `Schedule invitation: ${t[1]}`, message: `${m[1]} invited you to join “${m[2]}” with ${permission(m[3])}.${m[4] === undefined ? '' : ` — Message: “${m[4]}”`}` }) },
  { type: 'schedule_share', title: /^Cập nhật quyền lịch trình: (.+)$/s,
    message: /^(.+) đã (?:cập nhật quyền của bạn thành|đổi quyền của bạn sang) (Chỉnh sửa|Chỉ xem)\.$/s,
    render: (t, m) => ({ title: `Schedule access updated: ${t[1]}`, message: `${m[1]} changed your permission to ${permission(m[2])}.` }) },
  { type: 'schedule_share', title: /^Thành viên rời lịch trình: (.+)$/s,
    message: /^(.+) đã rời khỏi lịch trình "(.+)"\.$/s,
    render: (t, m) => ({ title: `Member left the schedule: ${t[1]}`, message: `${m[1]} left the schedule “${m[2]}”.` }) },
  { type: 'schedule_share', title: /^Đã kết thúc chia sẻ: (.+)$/s,
    message: /^(.+) đã gỡ bạn khỏi lịch trình "(.+)"\.$/s,
    render: (t, m) => ({ title: `Schedule sharing ended: ${t[1]}`, message: `${m[1]} removed you from the schedule “${m[2]}”.` }) },
  { type: 'schedule_share', title: /^Người tham gia mới: (.+)$/s,
    message: /^(.+) đã tham gia lịch trình "(.+)" qua liên kết chia sẻ\.$/s,
    render: (t, m) => ({ title: `New participant: ${t[1]}`, message: `${m[1]} joined the schedule “${m[2]}” through a share link.` }) },
  { type: 'schedule_share', title: /^Đã (chấp nhận|từ chối) lịch trình: (.+)$/s,
    message: /^(.+) đã (chấp nhận tham gia lịch trình|từ chối lời mời lịch trình) "(.+)"\.$/s,
    render: (t, m) => ({ title: `Schedule invitation ${t[1] === 'chấp nhận' ? 'accepted' : 'declined'}: ${t[2]}`, message: `${m[1]} ${m[2].startsWith('chấp nhận') ? 'accepted' : 'declined'} the invitation to “${m[3]}”.` }) },
  { type: 'success', title: /^Lời mời vào không gian nhóm: (.+)$/s,
    message: /^(.+) đã thêm bạn vào dự án nhóm (.+) \(([^)]+)\) với vai trò (Phó nhóm|Thành viên)\.$/s,
    render: (t, m) => ({ title: `Team workspace invitation: ${t[1]}`, message: `${m[1]} added you to ${m[2]} (${m[3]}) as a ${teamRole(m[4])}.` }) },
  { type: 'reminder', title: /^Cập nhật vai trò trong nhóm (.+)$/s,
    message: /^Vai trò của bạn trong không gian nhóm "(.+)" đã được cập nhật thành (Phó nhóm|Thành viên)\.$/s,
    render: (t, m) => ({ title: `Team role updated: ${t[1]}`, message: `Your role in “${m[1]}” is now ${teamRole(m[2])}.` }) },
  { type: 'success', title: /^Bạn đã trở thành Trưởng nhóm (.+)$/s,
    message: /^(.+) đã rời khỏi nhóm "(.+)"\. Quyền Trưởng nhóm đã được tự động chuyển cho bạn và các công việc cũ của họ đã về Backlog\.$/s,
    render: (t, m) => ({ title: `You are now team lead: ${t[1]}`, message: `${m[1]} left “${m[2]}”. Team ownership was transferred to you, and their previous tasks were moved to the backlog.` }) },
  { type: 'success', title: /^Bạn đã trở thành Trưởng nhóm (.+)$/s,
    message: /^(.+) đã chuyển nhượng quyền Trưởng nhóm \(Owner\) của dự án (.+) cho bạn\.$/s,
    render: (t, m) => ({ title: `You are now team lead: ${t[1]}`, message: `${m[1]} transferred ownership of ${m[2]} to you.` }) },
  { type: 'alert', title: /^Thành viên rời khỏi nhóm (.+)$/s,
    message: /^(.+) đã rời khỏi không gian nhóm "(.+)"\. Các công việc đang giao cho họ đã được chuyển về Backlog\.$/s,
    render: (t, m) => ({ title: `Member left the team: ${t[1]}`, message: `${m[1]} left “${m[2]}”. Their assigned tasks were moved to the backlog.` }) },
  { type: 'alert', title: /^Bạn đã bị gỡ khỏi nhóm (.+)$/s,
    message: /^Bạn không còn là thành viên của không gian nhóm "(.+)"\.$/s,
    render: (t, m) => ({ title: `You were removed from the team: ${t[1]}`, message: `You are no longer a member of “${m[1]}”.` }) },
  { type: 'reminder', title: /^Được giao việc (.+)$/s,
    message: /^(.+) đã giao công việc "(.+)" trong nhóm (.+) cho bạn\.$/s,
    render: (t, m) => ({ title: `Assigned to you: ${t[1]}`, message: `${m[1]} assigned you “${m[2]}” in ${m[3]}.` }) },
  { type: 'reminder', title: /^Được giao việc (.+)$/s,
    message: /^(.+) đã phân công bạn phụ trách "(.+)" trong nhóm (.+)\.$/s,
    render: (t, m) => ({ title: `Assigned to you: ${t[1]}`, message: `${m[1]} assigned you “${m[2]}” in ${m[3]}.` }) },
  { type: 'success', title: /^Thành viên mới tham gia nhóm (.+)$/s,
    message: /^(.+) đã tham gia không gian nhóm (.+) qua mã mời\.$/s,
    render: (t, m) => ({ title: `New team member: ${t[1]}`, message: `${m[1]} joined ${m[2]} with an invite code.` }) },
  { type: 'alert', title: /^Quá hạn: (.+)$/s,
    message: /^Đã trễ (\d+ (?:phút|giờ|ngày)) \(hạn lúc (\d{2}:\d{2} ngày \d{2}\/\d{2})\)\. Hãy xử lý hoặc cập nhật lại lịch\.$/,
    render: (t, m) => ({ title: `Overdue: ${scheduleTitle(t[1])}`, message: `Overdue by ${duration(m[1])} (due at ${dateTime(m[2])}). Complete the task or update its schedule.` }) },
  { type: 'alert', title: /^Gấp: (.+)$/s,
    message: /^Chỉ còn (\d+ (?:phút|giờ|ngày)) là đến hạn \(lúc (\d{2}:\d{2} ngày \d{2}\/\d{2})\)\. Ưu tiên hoàn tất ngay!$/,
    render: (t, m) => ({ title: `Urgent: ${scheduleTitle(t[1])}`, message: `Due in ${duration(m[1])} at ${dateTime(m[2])}. Prioritize completing this task.` }) },
  { type: 'alert', title: /^Sắp đến hạn: (.+)$/s,
    message: /^Đến hạn lúc (\d{2}:\d{2} ngày \d{2}\/\d{2}) \(còn (\d+ (?:phút|giờ|ngày))\)\.$/,
    render: (t, m) => ({ title: `Due soon: ${scheduleTitle(t[1])}`, message: `Due at ${dateTime(m[1])} (${duration(m[2])} left).` }) },
  { type: 'alert', title: /^Chưa hoàn thành: (.+)$/s,
    message: /^Khung giờ ([\d:–]+) đã kết thúc nhưng công việc vẫn chưa được đánh dấu xong\.$/,
    render: (t, m) => ({ title: `Incomplete: ${scheduleTitle(t[1])}`, message: `The ${m[1]} time block ended, but the task has not been marked complete.` }) },
  { type: 'reminder', title: /^Sắp diễn ra: (.+)$/s,
    message: /^"(.+)" sẽ bắt đầu lúc (\d{2}:\d{2}) \(còn (\d+) phút\)\.$/s,
    render: (t, m) => ({ title: `Starting soon: ${scheduleTitle(t[1])}`, message: `“${scheduleTitle(m[1])}” starts at ${m[2]} (in ${duration(`${m[3]} phút`)}).` }) },
  { type: 'reminder', title: /^Sắp diễn ra: (.+)$/s,
    message: /^"(.+)" đang diễn ra \(từ (\d{2}:\d{2})\)\.$/s,
    render: (t, m) => ({ title: `In progress: ${scheduleTitle(t[1])}`, message: `“${scheduleTitle(m[1])}” is in progress (since ${m[2]}).` }) },
  { type: 'alert', title: /^Trùng lịch: (.+)$/s,
    message: /^Hai khung giờ bị trùng nhau lúc (\d{2}:\d{2}–\d{2}:\d{2} ngày \d{2}\/\d{2})\. Hãy điều chỉnh để tránh chồng chéo\.$/,
    render: (t, m) => ({ title: `Schedule conflict: ${t[1]}`, message: `Two time blocks overlap at ${dateTime(m[1])}. Adjust their times to avoid the overlap.` }) },
  { type: 'ai', title: /^Đề xuất xếp lịch thông minh$/,
    message: /^Bạn có (\d+) công việc ưu tiên cao chưa có khung giờ\. Hãy thử Tự động xếp lịch để sắp xếp tối ưu\.$/,
    render: (_, m) => ({ title: 'Smart scheduling suggestion', message: `You have ${m[1]} unscheduled high-priority ${m[1] === '1' ? 'task' : 'tasks'}. Try Auto-schedule to find time.` }) },
  { type: 'success', title: /^Tiến độ hôm nay: Đạt (\d+)%$/,
    message: /^Bạn đã hoàn thành (\d+)\/(\d+) công việc trong ngày hôm nay\. Tiếp tục phát huy nhé!$/,
    render: (t, m) => ({ title: `Today's progress: ${t[1]}% complete`, message: `You completed ${m[1]} of ${m[2]} ${m[2] === '1' ? 'task' : 'tasks'} today. Keep it up!` }) },
];

export function localizeNotificationText(item: NoticeText, isEnglish: boolean) {
  if (isEnglish) {
    for (const rule of rules) {
      if (item.type !== rule.type) continue;
      const title = item.title.match(rule.title);
      const message = title && item.message.match(rule.message);
      if (title && message) return rule.render(title, message);
    }
  }
  return { title: item.title, message: item.message };
}
