export function localizeProductivityFeedback(text: string | undefined, isEnglish: boolean): string {
  if (!text || !isEnglish) return text || '';
  let m = /^Bạn đang duy trì nhịp độ làm việc ổn định với điểm năng suất (\d+)\/100, kiểm soát tốt thời gian tập trung và tiến độ công việc\.$/.exec(text);
  if (m) return `You're keeping a steady pace with a ${m[1]}/100 productivity score, managing focus time and task progress well.`;
  m = /^Bạn đã hoàn thành (\d+) công việc với tổng cộng (\d+) phút tập trung\. Tiếp tục giữ nhịp làm việc đều đặn trong các khung giờ tiếp theo\.$/.exec(text);
  if (m) return `You completed ${m[1]} ${m[1] === '1' ? 'task' : 'tasks'} with ${m[2]} minutes of focus time. Keep up that steady pace in upcoming time blocks.`;
  m = /^Trong ngày có (\d+) công việc trong kế hoạch\. Hãy ưu tiên hoàn thành dứt điểm một đầu việc quan trọng nhất để tạo đà\.$/.exec(text);
  if (m) return `You have ${m[1]} ${m[1] === '1' ? 'task' : 'tasks'} planned for the day. Finish one high-priority item first to build momentum.`;
  if (text === 'Ngày này chưa ghi nhận công việc nào trong lịch. Bạn có thể dùng thời gian để nghỉ ngơi hoặc lên kế hoạch cho các ngày tới.') {
    return 'No tasks are recorded for this day. Take time to rest or plan ahead for upcoming days.';
  }
  return text;
}

export function localizeProductivityStrengths(text: string | undefined, isEnglish: boolean): string {
  if (!text || !isEnglish) return text || '';
  let m = /^Kỷ luật thời gian tốt, duy trì tỷ lệ đúng hạn ([0-9.]+)%\.$/.exec(text);
  if (m) return `Strong time discipline with a ${m[1]}% on-time rate.`;
  m = /^Duy trì thời lượng tập trung ổn định với (\d+) phút ghi nhận\.$/.exec(text);
  if (m) return `Consistent focus with ${m[1]} focused minutes recorded.`;
  if (text === 'Chủ động hoàn thành các mục tiêu đã lên lịch trong ngày.') {
    return 'Proactively completed scheduled goals for the day.';
  }
  if (text === 'Lịch trình còn nhiều khoảng trống linh hoạt cho kế hoạch mới.') {
    return 'Plenty of flexible open time in your schedule for new plans.';
  }
  return text;
}

export function localizeProductivityTips(text: string | undefined, isEnglish: boolean): string {
  if (!text || !isEnglish) return text || '';
  const m = /^Rà soát và dời lịch hoặc xử lý gọn (\d+) công việc quá hạn để tránh dồn việc\.$/.exec(text);
  if (m) return `Review and reschedule or wrap up ${m[1]} overdue ${m[1] === '1' ? 'task' : 'tasks'} to avoid backlog buildup.`;
  if (text === 'Chia công việc thành các khối tập trung 25–45 phút để dễ khởi động và theo dõi tiến độ.') {
    return 'Break work into 25–45 minute focus blocks so it is easier to start and track progress.';
  }
  if (text === 'Giữ khoảng đệm 10–15 phút giữa các phiên làm việc để duy trì sự tỉnh táo.') {
    return 'Keep a 10–15 minute buffer between sessions to stay sharp.';
  }
  return text;
}
