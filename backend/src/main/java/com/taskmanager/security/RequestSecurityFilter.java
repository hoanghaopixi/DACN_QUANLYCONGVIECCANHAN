package com.taskmanager.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Bộ lọc bảo mật HTTP tầng 1 (Application Edge Security Filter):
 * 1. Chặn tấn công SQL Injection & Path Traversal trên query parameters và URI ngay trước khi vào Controller.
 * 2. Giới hạn tần suất truy cập (Rate Limiting) dựa trên ConcurrentHashMap cửa sổ cố định cho các tuyến nhạy cảm
 *    (Đăng nhập, Đăng ký, Quên mật khẩu/OTP, AI) nhằm chống brute-force và spam tài nguyên.
 * 3. Bổ sung đầy đủ Security Headers & tắt cache trình duyệt cho tuyến nhạy cảm (/auth/**, /admin/**).
 */
@Slf4j
@Component
public class RequestSecurityFilter extends OncePerRequestFilter {

    private static final long RATE_WINDOW_MS = 60_000L;
    private static final int AUTH_SENSITIVE_LIMIT_PER_MIN = 35;
    private static final int AI_LIMIT_PER_MIN = 80;
    private static final int MAX_BUCKET_ENTRIES = 10_000;

    /** Bộ đếm giới hạn tốc độ theo khóa "nhóm|IP", truy xuất O(1) an toàn đa luồng. */
    private final ConcurrentHashMap<String, RateWindowCounter> rateLimitBuckets = new ConcurrentHashMap<>();
    private final AtomicInteger requestCounter = new AtomicInteger(0);

    private static final class RateWindowCounter {
        long windowStartMs;
        int count;

        RateWindowCounter(long windowStartMs) {
            this.windowStartMs = windowStartMs;
            this.count = 0;
        }
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain) throws ServletException, IOException {

        // 1. Gắn các HTTP Security Headers tăng cường bảo mật trình duyệt
        applySecurityHeaders(request, response);

        String method = request.getMethod();
        if ("OPTIONS".equalsIgnoreCase(method)) {
            filterChain.doFilter(request, response);
            return;
        }

        String uri = request.getRequestURI();
        String clientIp = extractClientIp(request);

        // 2. Chặn Path Traversal & null-byte trên URI
        if (SqlInjectionSecurityGuard.containsPathTraversal(uri)
                || SqlInjectionSecurityGuard.containsPathTraversal(decodeSafely(uri))) {
            log.warn("Chan Path Traversal tu IP={} tren URI={}", clientIp, uri);
            writeJsonError(response, HttpServletResponse.SC_BAD_REQUEST, "Bad Request",
                    "Đường dẫn truy cập chứa ký tự không hợp lệ.");
            return;
        }

        // 3. Kiểm tra tầng 1 chống SQL Injection trên toàn bộ Query Parameters
        if (hasMaliciousQueryParameter(request)) {
            log.warn("Chan nghi van SQL Injection (Tang 1) tu IP={} tren {} {}", clientIp, method, uri);
            writeJsonError(response, HttpServletResponse.SC_BAD_REQUEST, "Security Violation",
                    "Tham số truy vấn chứa ký tự hoặc cú pháp không an toàn.");
            return;
        }

        // 4. Rate Limiting bằng ConcurrentHashMap cho các endpoint nhạy cảm
        if (isAuthSensitiveEndpoint(uri, method)) {
            if (!allowRequest("AUTH|" + clientIp, AUTH_SENSITIVE_LIMIT_PER_MIN)) {
                log.warn("Vuot gioi han tan suat xac thuc tu IP={} tren {}", clientIp, uri);
                response.setHeader("Retry-After", "60");
                writeJsonError(response, 429, "Too Many Requests",
                        "Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút.");
                return;
            }
        } else if (isAiEndpoint(uri, method)) {
            if (!allowRequest("AI|" + clientIp, AI_LIMIT_PER_MIN)) {
                log.warn("Vuot gioi han tan suat AI tu IP={} tren {}", clientIp, uri);
                response.setHeader("Retry-After", "60");
                writeJsonError(response, 429, "Too Many Requests",
                        "Hệ thống đang nhận quá nhiều yêu cầu AI. Vui lòng chờ giây lát.");
                return;
            }
        }

        filterChain.doFilter(request, response);
    }

    private void applySecurityHeaders(HttpServletRequest request, HttpServletResponse response) {
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.setHeader("X-Frame-Options", "DENY");
        response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
        response.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(self)");

        String uri = request.getRequestURI();
        if (uri != null && (uri.contains("/auth/") || uri.contains("/admin/"))) {
            response.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
            response.setHeader("Pragma", "no-cache");
        }
    }

    private boolean hasMaliciousQueryParameter(HttpServletRequest request) {
        Map<String, String[]> params = request.getParameterMap();
        if (params != null && !params.isEmpty()) {
            for (Map.Entry<String, String[]> entry : params.entrySet()) {
                String key = entry.getKey();
                if (SqlInjectionSecurityGuard.containsSqlInjectionPayload(key)) {
                    return true;
                }
                String[] values = entry.getValue();
                if (values != null) {
                    for (String val : values) {
                        if (SqlInjectionSecurityGuard.containsSqlInjectionPayload(val)) {
                            return true;
                        }
                    }
                }
            }
        }
        String rawQuery = request.getQueryString();
        if (rawQuery != null && !rawQuery.isBlank()) {
            String decodedQuery = decodeSafely(rawQuery);
            if (SqlInjectionSecurityGuard.containsSqlInjectionPayload(decodedQuery)) {
                return true;
            }
        }
        return false;
    }

    private boolean allowRequest(String bucketKey, int maxRequestsPerWindow) {
        long now = System.currentTimeMillis();
        if ((requestCounter.incrementAndGet() & 255) == 0 && rateLimitBuckets.size() > MAX_BUCKET_ENTRIES / 2) {
            evictExpiredBuckets(now);
        }
        RateWindowCounter counter = rateLimitBuckets.computeIfAbsent(bucketKey, ignored -> new RateWindowCounter(now));
        synchronized (counter) {
            if (now - counter.windowStartMs >= RATE_WINDOW_MS) {
                counter.windowStartMs = now;
                counter.count = 0;
            }
            counter.count++;
            return counter.count <= maxRequestsPerWindow;
        }
    }

    private void evictExpiredBuckets(long now) {
        rateLimitBuckets.entrySet().removeIf(entry -> {
            RateWindowCounter c = entry.getValue();
            synchronized (c) {
                return now - c.windowStartMs >= RATE_WINDOW_MS * 2;
            }
        });
    }

    private boolean isAuthSensitiveEndpoint(String uri, String method) {
        if (uri == null || !"POST".equalsIgnoreCase(method)) {
            return false;
        }
        return uri.endsWith("/auth/login")
                || uri.endsWith("/auth/register")
                || uri.endsWith("/auth/google")
                || uri.endsWith("/auth/forgot-password")
                || uri.endsWith("/auth/verify-otp")
                || uri.endsWith("/auth/reset-password")
                || uri.endsWith("/auth/verify-password");
    }

    private boolean isAiEndpoint(String uri, String method) {
        if (uri == null || !"POST".equalsIgnoreCase(method)) {
            return false;
        }
        return uri.contains("/ai/");
    }

    private String extractClientIp(HttpServletRequest request) {
        String forwarded = request.getHeader("X-Forwarded-For");
        if (forwarded != null && !forwarded.isBlank()) {
            String firstIp = forwarded.split(",")[0].trim();
            if (!firstIp.isEmpty() && firstIp.length() <= 64) {
                return firstIp;
            }
        }
        String realIp = request.getHeader("X-Real-IP");
        if (realIp != null && !realIp.isBlank() && realIp.length() <= 64) {
            return realIp.trim();
        }
        return request.getRemoteAddr() != null ? request.getRemoteAddr() : "unknown";
    }

    private String decodeSafely(String raw) {
        if (raw == null) {
            return "";
        }
        try {
            return URLDecoder.decode(raw, StandardCharsets.UTF_8);
        } catch (IllegalArgumentException ex) {
            return raw;
        }
    }

    private void writeJsonError(HttpServletResponse response, int status, String error, String message) throws IOException {
        response.setStatus(status);
        response.setContentType("application/json");
        response.setCharacterEncoding("UTF-8");
        String safeMsg = message.replace("\"", "\\\"");
        response.getWriter().write(
                "{\"success\":false,\"status\":" + status + ",\"error\":\"" + error + "\",\"message\":\"" + safeMsg + "\"}"
        );
    }
}
