package com.taskmanager.util;

import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Locale;

/**
 * Thuật toán phân loại Ma trận Eisenhower 2 trục độc lập:
 * - Trục Khẩn cấp (Urgency): mức độ ưu tiên, khoảng cách đến giờ thực hiện / hạn chót, từ khóa gấp / hành chính.
 * - Trục Quan trọng (Importance): mức độ ưu tiên, nhóm công việc, thói quen lặp lại, từ khóa giá trị cốt lõi vs giải trí / việc vặt.
 *
 * Kết quả:
 * - Khẩn cấp & Quan trọng -> DO_FIRST (Q1)
 * - Không gấp & Quan trọng -> SCHEDULE (Q2)
 * - Khẩn cấp & Không quan trọng -> DELEGATE (Q3)
 * - Không gấp & Không quan trọng -> DONT_DO (Q4)
 */
public final class EisenhowerClassifier {

    private static final List<String> STRONG_URGENT_RAW = List.of(
            "gấp", "nộp", "thi"
    );

    private static final List<String> STRONG_URGENT_ASCII = List.of(
            "khan cap", "can gap", "lam gap", "rat gap", "asap", "urgent", "deadline", "han chot",
            "bao ve", "di thi", "ky thi", "bai thi", "on thi", "kiem tra", "fix bug", "sua loi",
            "su co", "dong hoc phi", "hop khan", "ngay bay gio", "immediately", "overdue", "due today"
    );

    private static final List<String> ERRAND_URGENT_ASCII = List.of(
            "gui mail", "send email", "reply", "tra loi", "nhan hang", "giao hang", "ship", "shipper",
            "photo", "in an", "dat ban", "dat ve", "mua do", "chuyen khoan", "lien he", "goi dien",
            "thanh toan", "dong tien", "lam giay to", "cong chung", "di cho", "sieu thi"
    );

    private static final List<String> IMPORTANT_RAW = List.of(
            "học", "nộp", "thi"
    );

    private static final List<String> IMPORTANT_ASCII = List.of(
            "do an", "luan van", "bao cao", "on thi", "ky thi", "bai thi", "di thi", "kiem tra",
            "hop nhom", "khach hang", "du an", "lap trinh", "code", "thiet ke", "thuyet trinh",
            "phong van", "interview", "kham benh", "tap gym", "chay bo", "hoc tap", "hoc bai",
            "tu hoc", "tieng anh", "ielts", "toeic", "ke hoach", "muc tieu", "tai chinh",
            "hop dong", "doc sach", "nghien cuu", "bai tap", "suc khoe", "dong hoc phi",
            "bao ve", "fix bug", "su co", "project", "report", "thesis", "study", "health",
            "workout", "meeting"
    );

    private static final List<String> LOW_IMPORTANCE_RAW = List.of(
            "lướt"
    );

    private static final List<String> LOW_IMPORTANCE_ASCII = List.of(
            "xem phim", "choi game", "game", "luot web", "luot tiktok", "luot facebook",
            "bida", "bi da", "tra sua", "ca phe", "cafe", "nhau", "di choi", "mua sam",
            "shopping", "tiktok", "youtube", "netflix", "ngu nuong", "giai tri",
            "dao pho", "an vat", "movie", "chill", "hangout"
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
        String combined = (title == null ? "" : title) + " " + (note == null ? "" : note);
        String rawText = normalizeRawText(combined);
        String asciiText = normalizeAsciiText(combined);
        String prio = priority == null ? "MEDIUM" : priority.trim().toUpperCase(Locale.ROOT);
        String cat = normalizeCategory(categoryTypeOrName);
        OffsetDateTime referenceNow = now != null ? now : OffsetDateTime.now();

        boolean hasStrongUrgent = containsPhrase(rawText, STRONG_URGENT_RAW)
                || containsPhrase(asciiText, STRONG_URGENT_ASCII);
        boolean hasErrandUrgent = containsPhrase(asciiText, ERRAND_URGENT_ASCII);
        boolean hasImportant = containsPhrase(rawText, IMPORTANT_RAW)
                || containsPhrase(asciiText, IMPORTANT_ASCII);
        boolean hasLowImportance = containsPhrase(rawText, LOW_IMPORTANCE_RAW)
                || containsPhrase(asciiText, LOW_IMPORTANCE_ASCII);

        boolean isLeisure = ("ENTERTAINMENT".equals(cat) || hasLowImportance)
                && !hasStrongUrgent
                && !hasImportant
                && !"URGENT".equals(prio)
                && !"HIGH".equals(prio);

        int urgencyScore = 0;
        if ("URGENT".equals(prio)) {
            urgencyScore += 6;
        } else if ("HIGH".equals(prio)) {
            urgencyScore += 2;
        } else if ("LOW".equals(prio)) {
            urgencyScore -= 1;
        }

        if (scheduledOrDueAt != null && !isLeisure) {
            long minutesUntil = Duration.between(referenceNow, scheduledOrDueAt).toMinutes();
            if (minutesUntil >= -7L * 24 * 60 && minutesUntil <= 6L * 60) {
                urgencyScore += 3;
            } else if (minutesUntil > 6L * 60 && minutesUntil <= 24L * 60) {
                urgencyScore += 2;
            } else if (minutesUntil > 24L * 60 && minutesUntil <= 48L * 60) {
                urgencyScore += 1;
            }
        }

        if (hasStrongUrgent) {
            urgencyScore += 5;
        } else if (hasErrandUrgent) {
            urgencyScore += 3;
        }

        int importanceScore = switch (prio) {
            case "URGENT", "HIGH" -> 5;
            case "MEDIUM" -> 3;
            case "LOW" -> 0;
            default -> 3;
        };

        importanceScore += switch (cat) {
            case "WORK", "STUDY", "HEALTH" -> 2;
            case "ENTERTAINMENT" -> -3;
            default -> 1;
        };

        if (isRecurring) {
            importanceScore += 2;
        }

        if (hasImportant) {
            importanceScore += 3;
        }
        if (hasLowImportance) {
            importanceScore -= 4;
        }
        if (hasErrandUrgent && !hasImportant && !"URGENT".equals(prio) && !"HIGH".equals(prio)) {
            importanceScore -= 3;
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
        String norm = normalizeAsciiText(raw);
        if (norm.contains("study") || norm.contains("hoc")) return "STUDY";
        if (norm.contains("health") || norm.contains("suc khoe")) return "HEALTH";
        if (norm.contains("entertainment") || norm.contains("giai tri")) return "ENTERTAINMENT";
        return "WORK";
    }

    private static String normalizeRawText(String raw) {
        String lower = raw == null ? "" : raw.toLowerCase(Locale.ROOT);
        String cleaned = lower.replaceAll("[^\\p{L}\\p{Nd}\\s]+", " ").replaceAll("\\s+", " ").trim();
        return " " + cleaned + " ";
    }

    private static String normalizeAsciiText(String raw) {
        String stripped = TaskStreakMatcher.stripDiacritics(raw);
        return " " + stripped.replaceAll("[^a-z0-9\\s]+", " ").replaceAll("\\s+", " ").trim() + " ";
    }

    private static boolean containsPhrase(String paddedNormalizedText, List<String> keywords) {
        if (paddedNormalizedText.length() <= 2) return false;
        for (String kw : keywords) {
            if (paddedNormalizedText.contains(" " + kw + " ")) {
                return true;
            }
        }
        return false;
    }
}
