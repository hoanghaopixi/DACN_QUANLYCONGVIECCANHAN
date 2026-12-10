package com.taskmanager.util;

import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Locale;

/**
 * Thuật toán phân loại Ma trận Eisenhower 2 trục độc lập:
 * - Trục Khẩn cấp (Urgency): mức độ ưu tiên, khoảng cách đến giờ thực hiện / hạn chót, từ khóa gấp / hành chính.
 * - Trục Quan trọng (Importance): mức độ ưu tiên, nhóm công việc, thói quen lặp lại, từ khóa giá trị cốt lõi vs giải trí.
 *
 * Kết quả:
 * - Khẩn cấp & Quan trọng -> DO_FIRST (Q1)
 * - Không gấp & Quan trọng -> SCHEDULE (Q2)
 * - Khẩn cấp & Không quan trọng -> DELEGATE (Q3)
 * - Không gấp & Không quan trọng -> DONT_DO (Q4)
 */
public final class EisenhowerClassifier {

    private static final List<String> STRONG_URGENT_KEYWORDS = List.of(
            "khan cap", "gap", "khan", "asap", "urgent", "deadline", "han chot",
            "nop", "bao ve", "thi", "kiem tra", "fix bug", "sua loi", "su co",
            "dong hoc phi", "thanh toan", "dong tien", "hop khan", "hom nay", "ngay bay gio"
    );

    private static final List<String> ERRAND_URGENT_KEYWORDS = List.of(
            "gui mail", "tra loi", "nhan hang", "giao hang", "ship", "photo",
            "in an", "dat ban", "dat ve", "mua do", "chuyen khoan", "lien he", "goi dien"
    );

    private static final List<String> IMPORTANT_KEYWORDS = List.of(
            "do an", "luan van", "bao cao", "on thi", "thi", "kiem tra",
            "hop nhom", "khach hang", "du an", "lap trinh", "code", "thiet ke",
            "thuyet trinh", "phong van", "kham benh", "tap gym", "chay bo",
            "hoc", "tieng anh", "ielts", "toeic", "ke hoach", "muc tieu",
            "tai chinh", "hop dong", "doc sach", "nghien cuu", "bai tap", "suc khoe"
    );

    private static final List<String> LOW_IMPORTANCE_KEYWORDS = List.of(
            "xem phim", "choi game", "game", "luot", "bida", "bi da",
            "tra sua", "ca phe", "cafe", "nhau", "di choi", "mua sam",
            "shopping", "tiktok", "youtube", "netflix", "ngu nuong",
            "giai tri", "dao pho", "an vat"
    );

    private EisenhowerClassifier() {
    }

    public static String classify(
            String title,
            String note,
            String categoryTypeOrName,
            String priority,
            OffsetDateTime scheduledOrDueAt,
            boolean isRecurring,
            OffsetDateTime now
    ) {
        String text = normalizeText((title == null ? "" : title) + " " + (note == null ? "" : note));
        String prio = priority == null ? "MEDIUM" : priority.trim().toUpperCase(Locale.ROOT);
        String cat = normalizeCategory(categoryTypeOrName);
        OffsetDateTime referenceNow = now != null ? now : OffsetDateTime.now();

        int urgencyScore = 0;
        if ("URGENT".equals(prio)) {
            urgencyScore += 6;
        } else if ("HIGH".equals(prio)) {
            urgencyScore += 2;
        }

        if (scheduledOrDueAt != null) {
            long minutesUntil = Duration.between(referenceNow, scheduledOrDueAt).toMinutes();
            if (minutesUntil <= 24 * 60L) {
                urgencyScore += 5;
            } else if (minutesUntil <= 48 * 60L) {
                urgencyScore += 2;
            }
        }

        if (containsAnyKeyword(text, STRONG_URGENT_KEYWORDS)) {
            urgencyScore += 4;
        } else if (containsAnyKeyword(text, ERRAND_URGENT_KEYWORDS)) {
            urgencyScore += 3;
        }

        int importanceScore = 0;
        switch (prio) {
            case "URGENT", "HIGH" -> importanceScore += 5;
            case "MEDIUM" -> importanceScore += 3;
            case "LOW" -> importanceScore += 0;
            default -> importanceScore += 3;
        }

        switch (cat) {
            case "WORK", "STUDY", "HEALTH" -> importanceScore += 2;
            case "ENTERTAINMENT" -> importanceScore -= 3;
            default -> importanceScore += 1;
        }

        if (isRecurring) {
            importanceScore += 2;
        }

        if (containsAnyKeyword(text, IMPORTANT_KEYWORDS)) {
            importanceScore += 3;
        }
        if (containsAnyKeyword(text, LOW_IMPORTANCE_KEYWORDS)) {
            importanceScore -= 4;
        }

        boolean isUrgent = urgencyScore >= 5;
        boolean isImportant = importanceScore >= 5;

        if (isUrgent && isImportant) return "DO_FIRST";
        if (isImportant) return "SCHEDULE";
        if (isUrgent) return "DELEGATE";
        return "DONT_DO";
    }

    private static String normalizeCategory(String raw) {
        if (raw == null || raw.isBlank()) return "WORK";
        String norm = normalizeText(raw);
        if (norm.contains("study") || norm.contains("hoc")) return "STUDY";
        if (norm.contains("health") || norm.contains("suc khoe")) return "HEALTH";
        if (norm.contains("entertainment") || norm.contains("giai tri")) return "ENTERTAINMENT";
        return "WORK";
    }

    private static String normalizeText(String raw) {
        String stripped = TaskStreakMatcher.stripDiacritics(raw);
        return " " + stripped.replaceAll("[^a-z0-9\\s]+", " ").replaceAll("\\s+", " ").trim() + " ";
    }

    private static boolean containsAnyKeyword(String paddedNormalizedText, List<String> keywords) {
        if (paddedNormalizedText.length() <= 2) return false;
        for (String kw : keywords) {
            if (paddedNormalizedText.contains(" " + kw + " ")) {
                return true;
            }
        }
        return false;
    }
}
