package com.taskmanager.security;

import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Lớp bảo vệ chống tấn công SQL Injection & chuẩn hóa dữ liệu đầu vào (2 tầng bảo vệ):
 * - Tầng 1 (Application / Request / Service Layer): Kiểm tra tham số truy vấn, chặn payload SQLi,
 *   giới hạn độ dài, loại bỏ null-byte/ký tự điều khiển và kiểm duyệt whitelist.
 * - Tầng 2 (Persistence / Query Layer): Chuẩn hóa escape ký tự đặc biệt LIKE (%, _, \)
 *   và xác thực nghiêm ngặt định danh bảng/cột SQL trước khi chạm tới PostgreSQL.
 */
public final class SqlInjectionSecurityGuard {

    /** Định danh bảng/cột hợp lệ của PostgreSQL: chỉ gồm chữ, số, dấu gạch dưới, tối đa 63 ký tự. */
    private static final Pattern SAFE_SQL_IDENTIFIER = Pattern.compile("^[a-zA-Z_][a-zA-Z0-9_]{0,62}$");

    /** Tập mẫu phát hiện tấn công SQL Injection có độ chính xác cao trên tham số tìm kiếm / bộ lọc. */
    private static final Pattern HIGH_CONFIDENCE_SQLI_PATTERN = Pattern.compile(
            "(?i)(?:\\bunion\\s+(?:all\\s+)?select\\b"
                    + "|\\bselect\\b[\\s\\S]{0,60}\\bfrom\\s+(?:information_schema|pg_catalog|pg_tables|pg_user|nguoidung)\\b"
                    + "|;\\s*(?:drop|truncate|alter|delete|insert|update|create|grant|revoke|exec|execute)\\b"
                    + "|(?:'|\"|\\))\\s*(?:or|and)\\s+(?:'?[a-z0-9_]+'?)\\s*=\\s*(?:'?[a-z0-9_]+'?)\\b"
                    + "|\\bor\\s+1\\s*=\\s*1\\b"
                    + "|\\band\\s+1\\s*=\\s*1\\b"
                    + "|\\b(?:pg_sleep|sleep|waitfor\\s+delay|benchmark)\\s*\\("
                    + "|/\\*[^*]*\\*/"
                    + "|\\binto\\s+(?:outfile|dumpfile)\\b"
                    + "|\\bxp_cmdshell\\b)"
    );

    /** Chặn ký tự comment SQL kết hợp dấu nháy đơn hoặc chấm phẩy ở tham số query string. */
    private static final Pattern SQL_COMMENT_INJECTION_PATTERN = Pattern.compile(
            "(?:'|\"|;)\\s*--"
    );

    /** Mẫu kiểm tra path traversal nguy hiểm. */
    private static final Pattern PATH_TRAVERSAL_PATTERN = Pattern.compile(
            "(?i)(?:\\.\\./|\\.\\.\\\\|%2e%2e|%252e%252e|\\u0000)"
    );

    private static final Set<String> SAFE_URL_PROTOCOLS = Set.of("http://", "https://", "/");

    private SqlInjectionSecurityGuard() {
    }

    /**
     * Kiểm tra chuỗi đầu vào có chứa dấu hiệu tấn công SQL Injection hay không.
     */
    public static boolean containsSqlInjectionPayload(String rawValue) {
        if (rawValue == null || rawValue.isBlank()) {
            return false;
        }
        if (rawValue.indexOf('\0') >= 0) {
            return true;
        }
        return HIGH_CONFIDENCE_SQLI_PATTERN.matcher(rawValue).find()
                || SQL_COMMENT_INJECTION_PATTERN.matcher(rawValue).find();
    }

    /**
     * Kiểm tra đường dẫn có chứa ký tự leo thang thư mục (Path Traversal) hay null-byte không.
     */
    public static boolean containsPathTraversal(String rawPath) {
        if (rawPath == null || rawPath.isEmpty()) {
            return false;
        }
        return PATH_TRAVERSAL_PATTERN.matcher(rawPath).find();
    }

    /**
     * Xác thực tham số tìm kiếm/bộ lọc ở tầng nghiệp vụ (Tầng 1) — ném lỗi nếu phát hiện payload SQLi.
     */
    public static String sanitizeSearchKeyword(String rawKeyword, int maxLength) {
        if (rawKeyword == null) {
            return "";
        }
        String cleaned = stripControlCharacters(rawKeyword).trim();
        if (cleaned.isEmpty()) {
            return "";
        }
        if (containsSqlInjectionPayload(cleaned)) {
            throw new IllegalArgumentException("Từ khóa tìm kiếm chứa cú pháp không hợp lệ.");
        }
        int safeMax = Math.max(1, maxLength);
        return cleaned.length() > safeMax ? cleaned.substring(0, safeMax) : cleaned;
    }

    /**
     * Kết hợp kiểm tra SQLi (Tầng 1) và escape ký tự wildcard LIKE (Tầng 2) cho JPQL/SQL `ESCAPE '\\'`.
     */
    public static String sanitizeAndEscapeLikePattern(String rawKeyword, int maxLength) {
        String safe = sanitizeSearchKeyword(rawKeyword, maxLength);
        if (safe.isEmpty()) {
            return "";
        }
        return escapeLikeWildcards(safe);
    }

    /**
     * Escape các ký tự wildcard của toán tử SQL LIKE (`\`, `%`, `_`) để người dùng không thể khai thác wildcard scan.
     */
    public static String escapeLikeWildcards(String input) {
        if (input == null || input.isEmpty()) {
            return "";
        }
        StringBuilder sb = new StringBuilder(input.length() + 8);
        for (int i = 0; i < input.length(); i++) {
            char ch = input.charAt(i);
            if (ch == '\\' || ch == '%' || ch == '_') {
                sb.append('\\');
            }
            sb.append(ch);
        }
        return sb.toString();
    }

    /**
     * Xác thực tên bảng / cột SQL theo chuẩn định danh PostgreSQL (chống SQLi tầng 2 cho metadata query).
     */
    public static String requireSafeSqlIdentifier(String identifier) {
        if (identifier == null || !SAFE_SQL_IDENTIFIER.matcher(identifier).matches()) {
            throw new IllegalArgumentException("Định danh bảng/cột cơ sở dữ liệu không hợp lệ.");
        }
        return identifier;
    }

    /**
     * Bọc định danh PostgreSQL bằng dấu ngoặc kép sau khi đã vượt qua kiểm tra định danh an toàn.
     */
    public static String quoteSafeSqlIdentifier(String identifier) {
        String safe = requireSafeSqlIdentifier(identifier);
        return "\"" + safe + "\"";
    }

    /**
     * Chuẩn hóa tham số bộ lọc enum/trạng thái theo danh sách whitelist cho phép.
     */
    public static String sanitizeFilterToken(String rawToken, Set<String> allowedValues, String defaultValue) {
        if (rawToken == null || rawToken.isBlank()) {
            return defaultValue;
        }
        String normalized = stripControlCharacters(rawToken).trim().toUpperCase(Locale.ROOT);
        if (containsSqlInjectionPayload(normalized)) {
            throw new IllegalArgumentException("Giá trị bộ lọc không hợp lệ.");
        }
        if (allowedValues != null && !allowedValues.isEmpty() && !allowedValues.contains(normalized)) {
            return defaultValue;
        }
        return normalized;
    }

    /**
     * Loại bỏ ký tự điều khiển nguy hiểm (trừ newline/tab khi cần) và null-byte.
     */
    public static String stripControlCharacters(String input) {
        if (input == null) {
            return "";
        }
        StringBuilder sb = new StringBuilder(input.length());
        for (int i = 0; i < input.length(); i++) {
            char ch = input.charAt(i);
            if (ch == '\0') {
                continue;
            }
            if (ch < 0x20 && ch != '\n' && ch != '\r' && ch != '\t') {
                continue;
            }
            if (ch == 0x7F) {
                continue;
            }
            sb.append(ch);
        }
        return sb.toString();
    }

    /**
     * Kiểm tra đường dẫn URL (ví dụ: mapUrl) chỉ chấp nhận giao thức an toàn http/https hoặc đường dẫn tương đối.
     */
    public static void assertSafeHttpUrl(String rawUrl, String fieldLabel) {
        if (rawUrl == null || rawUrl.isBlank()) {
            return;
        }
        String trimmed = stripControlCharacters(rawUrl).trim();
        String lower = trimmed.toLowerCase(Locale.ROOT);
        boolean allowed = false;
        for (String prefix : SAFE_URL_PROTOCOLS) {
            if (lower.startsWith(prefix)) {
                allowed = true;
                break;
            }
        }
        if (!allowed) {
            throw new IllegalArgumentException(fieldLabel + " phải bắt đầu bằng http://, https:// hoặc đường dẫn hợp lệ.");
        }
    }

    /**
     * Giới hạn số trang & kích thước trang an toàn nhằm chống tấn công DoS qua phân trang lớn.
     */
    public static int clampPageIndex(int page) {
        return Math.max(0, Math.min(page, 10_000));
    }

    public static int clampPageSize(int size, int minSize, int maxSize) {
        return Math.max(minSize, Math.min(size, maxSize));
    }
}
