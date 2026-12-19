package com.taskmanager.util;

import java.text.Normalizer;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Bộ quy tắc chuẩn hóa và so khớp tên công việc / lịch trình tiếng Việt gần giống nhau
 * để gom nhóm thành cùng một chuỗi ngày liên tiếp (habit streak):
 * - Bỏ dấu tiếng Việt, chữ hoa/thường, ký tự phân cách.
 * - Tự động nhận diện và loại bỏ thông tin địa điểm (dù nằm trong tiêu đề hay cột DiaDiem).
 * - Loại bỏ nhiễu thời gian, buổi trong ngày, số buổi/lần.
 * - Chuẩn hóa biến thể viết tách/liền và từ đồng nghĩa phổ biến (vd: "bi da" / "bida" / "bi-da").
 * - Cho phép sai lệch vài ký tự / lỗi chính tả (Levenshtein) và trùng từ khóa cốt lõi.
 * - Đếm chính xác số ngày liên tiếp thực tế trên lịch (Asia/Ho_Chi_Minh).
 */
public final class TaskStreakMatcher {

    private static final Pattern COMBINING_MARKS = Pattern.compile("\\p{InCombiningDiacriticalMarks}+");
    private static final Pattern BRACKETED_CONTENT = Pattern.compile("\\([^)]*\\)|\\[[^]]*\\]|\\{[^}]*\\}");
    private static final Pattern AT_LOCATION_TAIL = Pattern.compile("\\s*@.*$");
    private static final Pattern SEPARATOR_TAIL = Pattern.compile("\\s+(?:-|–|—|\\|)\\s+.*$");
    private static final Pattern LOCATION_PREPOSITION_TAIL = Pattern.compile(
            "\\s+(?:o\\s+tai|o\\s+gan|o\\s+ben|o|tai|gan|ben|doi\\s+dien|khu\\s+vuc|chi\\s+nhanh|co\\s+so|cs\\d+|clb|cau\\s+lac\\s+bo|quan\\s+\\d+|q\\s?\\d+|phuong\\s+\\d+|p\\s?\\d+|duong\\s+\\S+|hem\\s+\\S+|ngo\\s+\\S+|pho\\s+\\S+|toa\\s+nha|lau\\s+\\d+|tang\\s+\\d+|cong\\s+vien|thu\\s+vien|sieu\\s+thi|benh\\s+vien|trung\\s+tam|ktx|ky\\s+tuc\\s+xa|lang\\s+dai\\s+hoc|dai\\s+hoc\\s+\\S+|dh\\s+\\S+)\\b.*$"
    );
    private static final Pattern TIME_NOISE = Pattern.compile(
            "\\b\\d{1,2}\\s*(?::\\d{2}|(?:h|g|gio|p|phut|m|min|tieng)(?:\\s*\\d{1,2})?)\\b"
    );
    private static final Pattern FREQUENCY_NOISE = Pattern.compile(
            "\\b(?:moi\\s+ngay|hang\\s+ngay|ngay\\s+nao\\s+cung|moi\\s+tuan|hang\\s+tuan|moi\\s+thang|hang\\s+thang|trong\\s+tuan|cuoi\\s+tuan|every\\s+day|everyday|every\\s+weekday|every\\s+week|every\\s+month|weekdays?|daily|weekly|monthly)\\b"
    );
    private static final Pattern SESSION_NOISE = Pattern.compile(
            "\\b(?:buoi\\s+)?(?:sang|trua|chieu|toi|dem|khuya)\\b|\\b(?:hom\\s+nay|ngay\\s+mai|tuan\\s+nay|cuoi\\s+tuan)\\b|\\b(?:buoi|ngay|lan|tap|tiet|ca|phien|hiep|set|vong|bai|chuong)\\s*#?\\d+\\b|\\b\\d+\\s*(?:km|m|phut|p|trang|bo|cai|hiep)\\b"
    );
    private static final Pattern NON_ALNUM = Pattern.compile("[^a-z0-9\\s]+");
    private static final Pattern MULTI_SPACE = Pattern.compile("\\s+");
    private static final Pattern LEADING_FILLER = Pattern.compile(
            "^(?:di\\s+choi|tham\\s+gia|bat\\s+dau|tiep\\s+tuc|hoan\\s+thanh|thuc\\s+hien|luyen\\s+tap|tap\\s+luyen|di)\\s+"
    );

    private static final Set<String> GENERIC_ONLY_CORES = Set.of(
            "di", "lam", "hoc", "choi", "tap", "viec", "cong viec", "congviec",
            "task", "hop", "lich", "note", "ghi chu", "ghichu", "test", "todo", "xong", "an", "uong"
    );

    private static final Set<String> STOPWORDS = Set.of(
            "di", "choi", "lam", "va", "voi", "cho", "cua", "trong", "ngoai",
            "cac", "mot", "nhung", "nay", "do", "de", "bi", "duoc", "ngay",
            "luc", "cung", "tai", "o", "gan", "ben", "tren", "duoi", "ve", "len", "xuong",
            "moi", "hang", "daily", "everyday"
    );

    /**
     * Bản đồ quy chuẩn cụm từ tiếng Việt & tiếng Anh phổ biến (giữ thứ tự ưu tiên cụm dài trước).
     */
    private static final Map<Pattern, String> CANONICAL_PHRASES = new LinkedHashMap<>();
    private static final java.util.Set<String> CANONICAL_ACTIVITIES = new java.util.HashSet<>();

    static {
        registerPhrase("danh\\s+bi\\s*da|choi\\s+bi\\s*da|bi\\s+da|bida|billiards?", "bida");
        registerPhrase("uong\\s+ca\\s*phe|uong\\s+cafe|uong\\s+coffee|ca\\s+phe|caphe|cafe|coffee|\\bcf\\b", "caphe");
        registerPhrase("da\\s+banh|da\\s+bong|bong\\s+da|futsal|football|soccer", "bongda");
        registerPhrase("danh\\s+cau\\s+long|choi\\s+cau\\s+long|cau\\s+long|badminton", "caulong");
        registerPhrase("danh\\s+bong\\s+ban|bong\\s+ban|ping\\s*pong", "bongban");
        registerPhrase("choi\\s+bong\\s+ro|bong\\s+ro|basketball", "bongro");
        registerPhrase("choi\\s+bong\\s+chuyen|bong\\s+chuyen|volleyball", "bongchuyen");
        registerPhrase("danh\\s+pickle\\s*ball|choi\\s+pickle\\s*ball|pickle\\s*ball", "pickleball");
        registerPhrase("danh\\s+tennis|choi\\s+tennis|quan\\s+vot|tennis", "tennis");
        registerPhrase("(?:hoc|on|luyen|luyen\\s+tap|study(?:ing)?|learn(?:ing)?|practice)\\s+(?:tieng\\s+anh|anh\\s+van|english)|tieng\\s+anh|anh\\s+van|english", "tienganh");
        registerPhrase("(?:hoc|on|luyen|luyen\\s+tap|study(?:ing)?|practice)\\s+ielts|ielts", "ielts");
        registerPhrase("(?:hoc|on|luyen|luyen\\s+tap|study(?:ing)?|practice)\\s+toeic|toeic", "toeic");
        registerPhrase("(?:di|tap|luyen|go\\s+to)\\s+(?:phong\\s+)?(?:gym|the\\s+hinh)|phong\\s+gym|the\\s+hinh|\\bgym\\b", "gym");
        registerPhrase("chay\\s+bo|jogging|running|\\brun\\b", "chaybo");
        registerPhrase("di\\s+bo|tap\\s+di\\s+bo|walking|\\bwalk\\b", "dibo");
        registerPhrase("dap\\s+xe|cycling", "dapxe");
        registerPhrase("di\\s+boi|boi\\s+loi|swimming|swim|\\bboi\\b", "boiloi");
        registerPhrase("doc\\s+sach|read(?:ing)?\\s+(?:a\\s+)?books?|reading", "docsach");
        registerPhrase("uong\\s+tra\\s*sua|tra\\s+sua|trasua|milk\\s+tea", "trasua");
        registerPhrase("uong\\s+nuoc|drink\\s+water", "uongnuoc");
        registerPhrase("ngu\\s+som|sleep\\s+early", "ngusom");
        registerPhrase("hoc\\s+bai|tu\\s+hoc|on\\s+bai", "hocbai");
        registerPhrase("ngoi\\s+thien|thien\\s+dinh|meditat(?:e|ing|ion)", "thien");
        registerPhrase("tap\\s+yoga|yoga", "yoga");
        registerPhrase("tap\\s+the\\s+duc|the\\s+duc|workout", "theduc");
        registerPhrase("viet\\s+nhat\\s+ky|journal(?:ing)?", "nhatky");
        registerPhrase("luyen\\s+code|hoc\\s+code|hoc\\s+lap\\s+trinh|coding\\s+practice|lap\\s+trinh", "laptrinh");
    }

    private TaskStreakMatcher() {
    }

    private static void registerPhrase(String regex, String canonical) {
        CANONICAL_PHRASES.put(Pattern.compile("\\b(?:" + regex + ")\\b"), canonical);
        CANONICAL_ACTIVITIES.add(canonical);
    }

    /**
     * Chuẩn hóa tiêu đề công việc thành chuỗi hoạt động cốt lõi (không dấu, bỏ địa điểm & nhiễu).
     */
    public static String normalizeCoreTitle(String rawTitle, String locationName) {
        if (rawTitle == null || rawTitle.isBlank()) {
            return "";
        }

        String text = stripDiacritics(rawTitle).trim();
        if (text.isEmpty()) {
            return "";
        }

        // 1. Loại bỏ nội dung trong ngoặc (thường là địa điểm hoặc chú thích phụ) nếu bên ngoài còn chữ
        String withoutBrackets = BRACKETED_CONTENT.matcher(text).replaceAll(" ").trim();
        if (!withoutBrackets.isEmpty()) {
            text = withoutBrackets;
        }

        // 2. Loại bỏ phần sau @ hoặc sau dấu gạch ngăn cách địa điểm ("Đánh bida - Đông Hòa")
        String withoutAt = AT_LOCATION_TAIL.matcher(text).replaceAll("").trim();
        if (!withoutAt.isEmpty()) {
            text = withoutAt;
        }
        String withoutSep = SEPARATOR_TAIL.matcher(text).replaceAll("").trim();
        String sepPrefixNorm = collapseSpaces(NON_ALNUM.matcher(withoutSep).replaceAll(" "));
        if (withoutSep.length() >= 3 && !GENERIC_ONLY_CORES.contains(sepPrefixNorm)) {
            text = withoutSep;
        }

        // 3. Nếu công việc có gắn locationName riêng, loại bỏ tên địa điểm nếu nó xuất hiện trong tiêu đề
        if (locationName != null && !locationName.isBlank()) {
            String normLoc = collapseSpaces(NON_ALNUM.matcher(stripDiacritics(locationName)).replaceAll(" "));
            if (normLoc.length() >= 3) {
                String candidate = collapseSpaces(NON_ALNUM.matcher(text).replaceAll(" "));
                String removed = collapseSpaces(candidate.replace(normLoc, " "));
                if (removed.length() >= 3) {
                    text = removed;
                }
            }
        }

        // 4. Chuẩn hóa ký tự đặc biệt thành khoảng trắng
        text = collapseSpaces(NON_ALNUM.matcher(text).replaceAll(" "));

        // 5. Loại bỏ vế địa điểm bắt đầu bằng giới từ ("ở Đông Hòa", "tại CLB Opal", "quận 9"...)
        String withoutLocTail = LOCATION_PREPOSITION_TAIL.matcher(text).replaceAll("").trim();
        if (withoutLocTail.length() >= 3) {
            text = withoutLocTail;
        }

        // 6. Loại bỏ nhiễu thời gian, tần suất lặp lại & buổi / số buổi
        String withoutTime = collapseSpaces(TIME_NOISE.matcher(text).replaceAll(" "));
        if (withoutTime.length() >= 2) {
            text = withoutTime;
        }
        String withoutFreq = collapseSpaces(FREQUENCY_NOISE.matcher(text).replaceAll(" "));
        if (withoutFreq.length() >= 2) {
            text = withoutFreq;
        }
        String withoutSession = collapseSpaces(SESSION_NOISE.matcher(text).replaceAll(" "));
        if (withoutSession.length() >= 2) {
            text = withoutSession;
        }

        // 7. Quy chuẩn cụm từ đồng nghĩa / biến thể viết tách-liền
        for (Map.Entry<Pattern, String> entry : CANONICAL_PHRASES.entrySet()) {
            text = entry.getKey().matcher(text).replaceAll(entry.getValue());
        }
        text = collapseSpaces(text);

        // 8. Bỏ động từ dẫn nhập tùy chọn ("đi bida" -> "bida") nếu lõi vẫn có nghĩa
        String strippedLeading = LEADING_FILLER.matcher(text).replaceFirst("").trim();
        if (strippedLeading.length() >= 3 && !GENERIC_ONLY_CORES.contains(strippedLeading)) {
            text = strippedLeading;
        }

        return collapseSpaces(text);
    }

    /**
     * Kiểm tra hai công việc / lịch trình có thuộc cùng một thói quen để tính chuỗi ngày hay không.
     */
    public static boolean areSimilar(String titleA, String locationA, String titleB, String locationB) {
        String coreA = normalizeCoreTitle(titleA, locationA);
        String coreB = normalizeCoreTitle(titleB, locationB);
        return areNormalizedCoresSimilar(coreA, coreB);
    }

    public static boolean areNormalizedCoresSimilar(String coreA, String coreB) {
        if (isTooGenericOrShort(coreA) || isTooGenericOrShort(coreB)) {
            return false;
        }

        // 1. Khớp chính xác lõi sau chuẩn hóa
        if (coreA.equals(coreB)) {
            return true;
        }

        // 2. Khớp khi viết liền bỏ khoảng trắng (vd: "hoc toan" vs "hoctoan", "bi da" vs "bida")
        String compactA = coreA.replace(" ", "");
        String compactB = coreB.replace(" ", "");
        if (compactA.length() >= 3 && compactA.equals(compactB)) {
            return true;
        }

        // 3. Khác vài ký tự / lỗi gõ (Levenshtein trên cả dạng có cách và dạng viết liền)
        if (isCloseByEditDistance(coreA, coreB) || isCloseByEditDistance(compactA, compactB)) {
            return true;
        }

        // 4. So khớp tập từ khóa có nghĩa (hỗ trợ tên có thêm địa điểm không giới từ hoặc chi tiết phụ)
        List<String> tokensA = meaningfulTokens(coreA);
        List<String> tokensB = meaningfulTokens(coreB);
        if (tokensA.isEmpty() || tokensB.isEmpty()) {
            return false;
        }

        int matchedCount = countFuzzyTokenMatches(tokensA, tokensB);
        if (matchedCount == 0) {
            return false;
        }

        int unionCount = tokensA.size() + tokensB.size() - matchedCount;
        double jaccard = (double) matchedCount / Math.max(unionCount, 1);
        if (jaccard >= 0.60) {
            return true;
        }

        // Bao hàm lõi: bên ngắn (1..2 từ khóa có nghĩa, tổng >= 4 ký tự) nằm trọn trong bên dài (<= 5 từ)
        // Ví dụ: "bida" <-> "bida dong hoa", "gym" <-> "gym nguc vai", "chaybo" <-> "chaybo ho da"
        List<String> shorter = tokensA.size() <= tokensB.size() ? tokensA : tokensB;
        List<String> longer = tokensA.size() <= tokensB.size() ? tokensB : tokensA;
        if (shorter.size() <= 2 && longer.size() <= 5 && matchedCount == shorter.size()) {
            String shorterJoined = String.join("", shorter);
            if (shorterJoined.length() >= 4 && !GENERIC_ONLY_CORES.contains(String.join(" ", shorter))) {
                return true;
            }
        }

        // 5. Cùng hoạt động chuẩn hóa đứng đầu dù mỗi ngày ghi kèm địa điểm khác nhau (không cần giới từ ở/tại)
        // Ví dụ: "Đánh bida Đông Hòa" <-> "Đi đánh bida Thủ Đức", "Tập gym Q9" <-> "Tập gym Gò Vấp"
        String firstA = tokensA.get(0);
        String firstB = tokensB.get(0);
        if (tokensA.size() <= 5 && tokensB.size() <= 5
                && CANONICAL_ACTIVITIES.contains(firstA)
                && tokensMatch(firstA, firstB)) {
            return true;
        }

        return false;
    }

    /**
     * Tính độ dài chuỗi ngày liên tiếp (tính theo ngày dương lịch Asia/Ho_Chi_Minh).
     *
     * @param completedDates Tập hợp các ngày đã hoàn thành của tất cả công việc cùng nhóm tương đồng
     * @param taskDate       Ngày dự kiến / ngày thực hiện của công việc đang xem (có thể null -> dùng today)
     * @param taskCompleted  Công việc đang xem đã hoàn thành hay chưa
     * @param today          Ngày hiện tại theo múi giờ Việt Nam
     */
    public static int computeConsecutiveStreak(
            Set<LocalDate> completedDates,
            LocalDate taskDate,
            boolean taskCompleted,
            LocalDate today
    ) {
        return computeConsecutiveStreak(completedDates, taskDate, taskCompleted, today, false, "DAILY");
    }

    /**
     * Tính độ dài chuỗi thực hiện liên tiếp theo nhịp lặp (DAILY, WEEKDAYS, WEEKLY, MONTHLY)
     * và ngày dương lịch Asia/Ho_Chi_Minh.
     */
    public static int computeConsecutiveStreak(
            Set<LocalDate> completedDates,
            LocalDate taskDate,
            boolean taskCompleted,
            LocalDate today,
            boolean isRecurring,
            String recurrenceRule
    ) {
        if (completedDates == null || completedDates.isEmpty()) {
            return 0;
        }

        LocalDate anchor = taskDate != null ? taskDate : today;
        String effectiveRule = isRecurring && recurrenceRule != null
                ? recurrenceRule.trim().toUpperCase(Locale.ROOT)
                : "DAILY";

        if (taskCompleted || completedDates.contains(anchor)) {
            if (!completedDates.contains(anchor)) {
                return 0;
            }
            if ("DAILY".equals(effectiveRule)) {
                LocalDate start = anchor;
                while (completedDates.contains(start.minusDays(1))) {
                    start = start.minusDays(1);
                }
                LocalDate end = anchor;
                while (completedDates.contains(end.plusDays(1))) {
                    end = end.plusDays(1);
                }
                return (int) (end.toEpochDay() - start.toEpochDay() + 1);
            }

            // Nhịp lặp theo tuần / ngày làm việc / tháng: nối liền các kỳ trước và sau
            int backward = 0;
            LocalDate curBack = previousExpectedDate(anchor, effectiveRule);
            while (backward < 365 && completedDates.contains(curBack)) {
                backward++;
                curBack = previousExpectedDate(curBack, effectiveRule);
            }
            int forward = 0;
            LocalDate curFwd = nextExpectedDate(anchor, effectiveRule);
            while (forward < 365 && completedDates.contains(curFwd)) {
                forward++;
                curFwd = nextExpectedDate(curFwd, effectiveRule);
            }
            return 1 + backward + forward;
        }

        // Nếu công việc chưa hoàn thành: nếu kỳ liền trước đã hoàn thành thì giữ nguyên chuỗi đang duy trì
        LocalDate prevExpected = previousExpectedDate(anchor, effectiveRule);
        if (completedDates.contains(prevExpected)) {
            int streak = 0;
            LocalDate cursor = prevExpected;
            while (streak < 365 && completedDates.contains(cursor)) {
                streak++;
                cursor = previousExpectedDate(cursor, effectiveRule);
            }
            return streak;
        }

        return 0;
    }

    /**
     * Tự động nhận diện quy tắc lặp lại từ tiêu đề/ghi chú chứa dấu hiệu thói quen định kỳ rõ ràng.
     */
    public static String detectRecurrenceRule(String title, String note) {
        String combined = stripDiacritics((title == null ? "" : title) + " " + (note == null ? "" : note));
        String cleaned = collapseSpaces(NON_ALNUM.matcher(combined).replaceAll(" "));
        if (cleaned.isEmpty()) {
            return null;
        }
        String padded = " " + cleaned + " ";
        if (containsAnyToken(padded, "ngay lam viec", "trong tuan", "tu thu 2 den thu 6", "thu 2 den thu 6", "t2 t6", "weekdays", "every weekday")) {
            return "WEEKDAYS";
        }
        if (containsAnyToken(padded, "moi tuan", "hang tuan", "every week", "weekly")) {
            return "WEEKLY";
        }
        if (containsAnyToken(padded, "moi thang", "hang thang", "every month", "monthly")) {
            return "MONTHLY";
        }
        if (containsAnyToken(padded, "moi ngay", "hang ngay", "ngay nao cung", "every day", "everyday", "daily")) {
            return "DAILY";
        }
        return null;
    }

    private static final Set<String> DAILY_ROUTINE_CANONICALS = Set.of(
            "gym", "chaybo", "dibo", "dapxe", "boiloi", "docsach",
            "tienganh", "ielts", "toeic", "hocbai", "thien", "yoga",
            "theduc", "nhatky", "uongnuoc", "ngusom", "laptrinh",
            "caulong", "bongda", "bongban", "bongro", "bongchuyen", "pickleball", "tennis"
    );

    private static final List<String> ONE_OFF_PROJECT_PHRASES = List.of(
            "deadline", "han chot", "bao ve", "ky thi", "di thi", "bai thi",
            "kiem tra", "fix bug", "sua loi", "su co", "hop khan", "phong van",
            "interview", "hop dong", "dong hoc phi", "thanh toan", "nop bao cao",
            "nop bai", "nop do an", "luan van", "do an", "khach hang", "thuyet trinh"
    );

    /**
     * Kiểm tra tiêu đề có thuộc nhóm hoạt động thường ngày / thói quen lành mạnh chuẩn hóa hay không.
     */
    public static boolean isDailyRoutineActivity(String title, String locationName) {
        String core = normalizeCoreTitle(title, locationName);
        if (isTooGenericOrShort(core)) {
            return false;
        }
        List<String> tokens = meaningfulTokens(core);
        if (tokens.isEmpty() || tokens.size() > 4) {
            return false;
        }
        return DAILY_ROUTINE_CANONICALS.contains(tokens.get(0));
    }

    /**
     * Nhận diện công việc dự án / hạn chót một lần (không nên tự động nhồi vào lịch thường ngày).
     */
    public static boolean hasOneOffProjectKeywords(String title, String note) {
        String combined = stripDiacritics((title == null ? "" : title) + " " + (note == null ? "" : note));
        String cleaned = collapseSpaces(NON_ALNUM.matcher(combined).replaceAll(" "));
        if (cleaned.isEmpty()) {
            return false;
        }
        String padded = " " + cleaned + " ";
        for (String phrase : ONE_OFF_PROJECT_PHRASES) {
            if (padded.contains(" " + phrase + " ")) {
                return true;
            }
        }
        return false;
    }

    private static boolean containsAnyToken(String padded, String... phrases) {
        for (String phrase : phrases) {
            if (padded.contains(" " + phrase + " ")) {
                return true;
            }
        }
        return false;
    }

    private static LocalDate previousExpectedDate(LocalDate date, String rule) {
        return switch (rule) {
            case "WEEKDAYS" -> {
                LocalDate prev = date.minusDays(1);
                while (prev.getDayOfWeek() == java.time.DayOfWeek.SATURDAY
                        || prev.getDayOfWeek() == java.time.DayOfWeek.SUNDAY) {
                    prev = prev.minusDays(1);
                }
                yield prev;
            }
            case "WEEKLY" -> date.minusWeeks(1);
            case "MONTHLY" -> date.minusMonths(1);
            default -> date.minusDays(1);
        };
    }

    private static LocalDate nextExpectedDate(LocalDate date, String rule) {
        return switch (rule) {
            case "WEEKDAYS" -> {
                LocalDate next = date.plusDays(1);
                while (next.getDayOfWeek() == java.time.DayOfWeek.SATURDAY
                        || next.getDayOfWeek() == java.time.DayOfWeek.SUNDAY) {
                    next = next.plusDays(1);
                }
                yield next;
            }
            case "WEEKLY" -> date.plusWeeks(1);
            case "MONTHLY" -> date.plusMonths(1);
            default -> date.plusDays(1);
        };
    }

    private static boolean isTooGenericOrShort(String core) {
        if (core == null || core.isBlank()) {
            return true;
        }
        String compact = core.replace(" ", "");
        if (compact.length() < 3) {
            return true;
        }
        return GENERIC_ONLY_CORES.contains(core);
    }

    private static boolean isCloseByEditDistance(String a, String b) {
        int maxLen = Math.max(a.length(), b.length());
        int minLen = Math.min(a.length(), b.length());
        if (minLen < 3) {
            return false;
        }
        int dist = levenshteinDistance(a, b);
        if (maxLen >= 4 && dist <= 1) {
            return true;
        }
        if (maxLen >= 7 && dist <= 2) {
            return true;
        }
        double similarity = 1.0 - ((double) dist / maxLen);
        return maxLen >= 5 && similarity >= 0.78;
    }

    private static List<String> meaningfulTokens(String core) {
        List<String> result = new ArrayList<>();
        for (String token : Arrays.asList(core.split(" "))) {
            if (token.length() >= 2 && !STOPWORDS.contains(token)) {
                result.add(token);
            }
        }
        return result;
    }

    private static int countFuzzyTokenMatches(List<String> tokensA, List<String> tokensB) {
        boolean[] usedB = new boolean[tokensB.size()];
        int matches = 0;
        for (String a : tokensA) {
            for (int j = 0; j < tokensB.size(); j++) {
                if (usedB[j]) {
                    continue;
                }
                String b = tokensB.get(j);
                if (tokensMatch(a, b)) {
                    usedB[j] = true;
                    matches++;
                    break;
                }
            }
        }
        return matches;
    }

    private static boolean tokensMatch(String a, String b) {
        if (a.equals(b)) {
            return true;
        }
        int maxLen = Math.max(a.length(), b.length());
        if (maxLen >= 4 && levenshteinDistance(a, b) <= 1) {
            return true;
        }
        if (maxLen >= 7 && levenshteinDistance(a, b) <= 2) {
            return true;
        }
        return false;
    }

    public static int levenshteinDistance(String a, String b) {
        int m = a.length();
        int n = b.length();
        int[] prev = new int[n + 1];
        int[] curr = new int[n + 1];
        for (int j = 0; j <= n; j++) {
            prev[j] = j;
        }
        for (int i = 1; i <= m; i++) {
            curr[0] = i;
            char ca = a.charAt(i - 1);
            for (int j = 1; j <= n; j++) {
                int cost = (ca == b.charAt(j - 1)) ? 0 : 1;
                curr[j] = Math.min(Math.min(curr[j - 1] + 1, prev[j] + 1), prev[j - 1] + cost);
            }
            int[] tmp = prev;
            prev = curr;
            curr = tmp;
        }
        return prev[n];
    }

    public static String stripDiacritics(String input) {
        if (input == null) {
            return "";
        }
        String replaced = input.replace('đ', 'd').replace('Đ', 'D');
        String normalized = Normalizer.normalize(replaced, Normalizer.Form.NFD);
        return COMBINING_MARKS.matcher(normalized).replaceAll("").toLowerCase(Locale.ROOT);
    }

    private static String collapseSpaces(String input) {
        return MULTI_SPACE.matcher(input.trim()).replaceAll(" ");
    }
}
