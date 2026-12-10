package com.taskmanager.util;

import java.time.OffsetDateTime;
import java.util.List;

/**
 * Bộ tối ưu chọn khung giờ cho thuật toán Tự động xếp lịch.
 * Thay vì "first-fit" (nhét vào khoảng trống đầu tiên), mỗi ứng viên được chấm điểm theo:
 * <ul>
 *     <li><b>Hạn chót trong ngày</b>: bắt buộc kết thúc trước deadline nếu có thể (phạt rất nặng nếu trễ).</li>
 *     <li><b>Độ khẩn</b>: việc gấp / quá hạn được kéo về sớm; việc ưu tiên thấp ít bị ràng buộc giờ sớm.</li>
 *     <li><b>Khung ưa thích</b>: khung hiệu suất cao hoặc giờ quen thuộc học từ lịch sử AI.</li>
 *     <li><b>Chống phân mảnh</b>: tránh để lại khe trống vụn (&lt; 25 phút) không dùng được; thưởng khi lấp vừa khít.</li>
 * </ul>
 * Mọi giờ bắt đầu được làm tròn lên mốc 5 phút để lịch gọn gàng (vd 13:07 → 13:10).
 */
public final class ScheduleSlotOptimizer {

    public record Slot(OffsetDateTime start, OffsetDateTime end) {}

    public record Choice(int slotIndex, OffsetDateTime start, boolean meetsDeadline, boolean inPreferredWindow) {}

    /**
     * @param urgencyWeight hệ số kéo việc về sớm (0.2 = thoải mái, 1 = bình thường, 3 = rất gấp)
     */
    public record TaskRequirement(
            int durationMinutes,
            OffsetDateTime deadline,
            Slot preferredWindow,
            double urgencyWeight
    ) {}

    public static final int SNAP_MINUTES = 5;
    private static final int USELESS_GAP_MINUTES = 25;
    private static final double LATE_PENALTY = 1_000_000;

    private ScheduleSlotOptimizer() {
    }

    public static Choice findBestSlot(List<Slot> freeSlots, TaskRequirement req, OffsetDateTime dayStart, int bufferMinutes) {
        if (freeSlots == null || freeSlots.isEmpty() || req == null || req.durationMinutes() <= 0) {
            return null;
        }
        Choice best = null;
        double bestScore = Double.MAX_VALUE;

        for (int i = 0; i < freeSlots.size(); i++) {
            Slot slot = freeSlots.get(i);
            OffsetDateTime[] starts = candidateStarts(slot, req);
            for (OffsetDateTime start : starts) {
                if (start == null) continue;
                OffsetDateTime end = start.plusMinutes(req.durationMinutes());
                if (start.isBefore(slot.start()) || end.isAfter(slot.end())) continue;

                double score = scoreCandidate(slot, start, end, req, dayStart, bufferMinutes);
                if (score < bestScore) {
                    bestScore = score;
                    boolean meetsDeadline = req.deadline() == null || !end.isAfter(req.deadline());
                    boolean inWindow = req.preferredWindow() != null
                            && !start.isBefore(req.preferredWindow().start())
                            && !end.isAfter(req.preferredWindow().end());
                    best = new Choice(i, start, meetsDeadline, inWindow);
                }
            }
        }
        return best;
    }

    private static OffsetDateTime[] candidateStarts(Slot slot, TaskRequirement req) {
        OffsetDateTime atSlotStart = snapUp(slot.start());
        OffsetDateTime atWindowStart = null;
        OffsetDateTime alignedToDeadline = null;
        if (req.preferredWindow() != null && req.preferredWindow().start().isAfter(slot.start())
                && req.preferredWindow().start().isBefore(slot.end())) {
            atWindowStart = snapUp(req.preferredWindow().start());
        }
        // Ứng viên "sát cuối khoảng trống": giúp giữ phần đầu khoảng trống cho việc dài hơn
        OffsetDateTime atSlotEnd = snapDown(slot.end().minusMinutes(req.durationMinutes()));
        if (req.deadline() != null && req.deadline().isAfter(slot.start()) && req.deadline().isBefore(slot.end())) {
            alignedToDeadline = snapDown(req.deadline().minusMinutes(req.durationMinutes()));
        }
        return new OffsetDateTime[]{atSlotStart, atWindowStart, atSlotEnd, alignedToDeadline};
    }

    static double scoreCandidate(Slot slot, OffsetDateTime start, OffsetDateTime end, TaskRequirement req,
                                 OffsetDateTime dayStart, int bufferMinutes) {
        double score = 0;

        // 1. Hạn chót
        if (req.deadline() != null && end.isAfter(req.deadline())) {
            score += LATE_PENALTY + minutesBetween(req.deadline(), end) * 100;
        }

        // 2. Độ sớm theo độ khẩn (nếu nằm trọn trong khung ưa thích thì tính từ đầu khung đó)
        OffsetDateTime earlinessAnchor = dayStart;
        if (req.preferredWindow() != null
                && !start.isBefore(req.preferredWindow().start())
                && !end.isAfter(req.preferredWindow().end())
                && req.preferredWindow().start().isAfter(dayStart)) {
            earlinessAnchor = req.preferredWindow().start();
        }
        long minutesFromDayStart = Math.max(0, minutesBetween(earlinessAnchor, start));
        score += minutesFromDayStart * Math.max(0.05, req.urgencyWeight());

        // 3. Khung ưa thích
        if (req.preferredWindow() != null) {
            Slot w = req.preferredWindow();
            boolean fully = !start.isBefore(w.start()) && !end.isAfter(w.end());
            if (fully) {
                score -= 240;
            } else {
                long overlap = overlapMinutes(start, end, w.start(), w.end());
                score -= overlap * 2.0;
            }
        }

        // 4. Phân mảnh khoảng trống
        long gapBefore = minutesBetween(slot.start(), start);
        long gapAfter = minutesBetween(end.plusMinutes(Math.max(0, bufferMinutes)), slot.end());
        if (gapBefore > SNAP_MINUTES && gapBefore < USELESS_GAP_MINUTES) score += 45;
        if (gapAfter > 0 && gapAfter < USELESS_GAP_MINUTES) score += 45;
        if (gapBefore <= SNAP_MINUTES && gapAfter <= SNAP_MINUTES) score -= 30;

        return score;
    }

    public static OffsetDateTime snapUp(OffsetDateTime time) {
        OffsetDateTime truncated = time.withSecond(0).withNano(0);
        if (truncated.isBefore(time)) {
            truncated = truncated.plusMinutes(1);
        }
        int remainder = truncated.getMinute() % SNAP_MINUTES;
        return remainder == 0 ? truncated : truncated.plusMinutes(SNAP_MINUTES - remainder);
    }

    public static OffsetDateTime snapDown(OffsetDateTime time) {
        OffsetDateTime truncated = time.withSecond(0).withNano(0);
        int remainder = truncated.getMinute() % SNAP_MINUTES;
        return truncated.minusMinutes(remainder);
    }

    private static long minutesBetween(OffsetDateTime a, OffsetDateTime b) {
        return java.time.Duration.between(a, b).toMinutes();
    }

    private static long overlapMinutes(OffsetDateTime aStart, OffsetDateTime aEnd, OffsetDateTime bStart, OffsetDateTime bEnd) {
        OffsetDateTime s = aStart.isAfter(bStart) ? aStart : bStart;
        OffsetDateTime e = aEnd.isBefore(bEnd) ? aEnd : bEnd;
        return e.isAfter(s) ? minutesBetween(s, e) : 0;
    }
}
