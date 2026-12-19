package com.taskmanager.client.gemini;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.reactive.function.client.WebClient;
import org.springframework.web.reactive.function.client.WebClientResponseException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.time.Duration;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.Comparator;
import java.util.Deque;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Predicate;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Client gọi Google Gemini / Gemma API với cơ chế xoay vòng model thông minh:
 * <ul>
 *     <li>Hồ sơ theo từng loại tác vụ (bóc tách, phân rã, báo cáo năng suất, nhập thời khóa biểu).</li>
 *     <li>Theo dõi sức khỏe từng model: tạm "làm nguội" (cooldown) model khi gặp 503/429/timeout/404
 *     để không lãng phí thời gian gọi lại model đang quá tải.</li>
 *     <li>Xoay vòng có trọng số giữa các model khỏe để chia đều quota, ưu tiên model phản hồi nhanh.</li>
 *     <li>Giới hạn tổng thời gian chờ (deadline) cho mỗi yêu cầu để giao diện không bị treo.</li>
 *     <li>Tự nhận diện danh sách model khả dụng của API key (ListModels) và bỏ qua model không tồn tại.</li>
 *     <li>Tương thích Gemma: gộp system instruction vào prompt, bỏ JSON mode không được hỗ trợ.</li>
 * </ul>
 */
@Slf4j
@Component
public class GeminiApiClient {

    public record GeneratedContent(String text, String model) {}
    public record ImageAttachment(byte[] bytes, String mimeType) {}

    /**
     * Hồ sơ tác vụ AI: quyết định thứ tự model ưu tiên, giới hạn token, thời gian chờ mỗi lượt và tổng deadline.
     */
    public enum AiTask {
        /** Bóc tách câu lệnh tự nhiên: cần nhanh, ưu tiên Flash Lite. */
        PARSE(0.2, 2048, Duration.ofSeconds(12), Duration.ofSeconds(28), true),
        /** Phân rã công việc: cần nội dung dài hơn một chút. */
        BREAKDOWN(0.3, 3072, Duration.ofSeconds(18), Duration.ofSeconds(35), true),
        /** Nhận xét báo cáo năng suất: ngắn gọn, phản hồi nhanh, đủ thời gian cho model phản hồi ổn định. */
        REPORT(0.45, 512, Duration.ofSeconds(8), Duration.ofSeconds(15), true),
        /** Nhập thời khóa biểu từ văn bản/ảnh: cần model mạnh, nhiều token. */
        SCHEDULE_IMPORT(0.1, 8192, Duration.ofSeconds(45), Duration.ofSeconds(95), false),
        /** Mặc định cho các lời gọi cũ. */
        GENERAL(0.2, 2048, Duration.ofSeconds(15), Duration.ofSeconds(30), true);

        final double temperature;
        final int maxOutputTokens;
        final Duration attemptTimeout;
        final Duration totalDeadline;
        final boolean allowGemma;

        AiTask(double temperature, int maxOutputTokens, Duration attemptTimeout, Duration totalDeadline, boolean allowGemma) {
            this.temperature = temperature;
            this.maxOutputTokens = maxOutputTokens;
            this.attemptTimeout = attemptTimeout;
            this.totalDeadline = totalDeadline;
            this.allowGemma = allowGemma;
        }
    }

    /** Trạng thái sức khỏe của một model (thread-safe qua synchronized). */
    static final class ModelHealth {
        final String model;
        long cooldownUntilMs;
        int consecutiveFailures;
        long successCount;
        long failureCount;
        double avgLatencyMs = -1;
        int lastHttpStatus;
        String lastError;
        long lastSuccessAtMs;
        boolean unavailable; // 404 / model không hỗ trợ -> loại lâu dài

        ModelHealth(String model) {
            this.model = model;
        }

        synchronized boolean isCoolingDown(long now) {
            return now < cooldownUntilMs;
        }

        synchronized void recordSuccess(long latencyMs, long now) {
            successCount++;
            consecutiveFailures = 0;
            cooldownUntilMs = 0;
            unavailable = false;
            lastHttpStatus = 200;
            lastError = null;
            lastSuccessAtMs = now;
            avgLatencyMs = avgLatencyMs < 0 ? latencyMs : (avgLatencyMs * 0.7 + latencyMs * 0.3);
        }

        synchronized void recordFailure(int httpStatus, String error, long cooldownMs, long now, boolean markUnavailable) {
            failureCount++;
            consecutiveFailures++;
            lastHttpStatus = httpStatus;
            lastError = error;
            cooldownUntilMs = Math.max(cooldownUntilMs, now + cooldownMs);
            if (markUnavailable) {
                unavailable = true;
            }
        }

        synchronized double score(long now) {
            // Điểm càng thấp càng ưu tiên: độ trễ trung bình + phạt lỗi liên tiếp
            double latency = avgLatencyMs < 0 ? 2500 : avgLatencyMs;
            return latency + consecutiveFailures * 4000.0;
        }

        synchronized Map<String, Object> snapshot(long now) {
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("model", model);
            map.put("available", !unavailable);
            map.put("coolingDown", now < cooldownUntilMs);
            map.put("cooldownRemainingSeconds", Math.max(0, (cooldownUntilMs - now) / 1000));
            map.put("consecutiveFailures", consecutiveFailures);
            map.put("successCount", successCount);
            map.put("failureCount", failureCount);
            map.put("avgLatencyMs", avgLatencyMs < 0 ? null : Math.round(avgLatencyMs));
            map.put("lastHttpStatus", lastHttpStatus == 0 ? null : lastHttpStatus);
            map.put("lastError", sanitizePublicError(lastHttpStatus, lastError));
            return map;
        }

        private static String sanitizePublicError(int status, String raw) {
            if (raw == null || raw.isBlank()) return null;
            if (status == 408) return "Qua thoi gian cho (Timeout)";
            if (status == 429) return "Vuot gioi han tan suat (HTTP 429)";
            if (status == 401 || status == 403) return "Loi xac thuc nha cung cap (HTTP " + status + ")";
            if (status == 404) return "Model khong kha dung (HTTP 404)";
            if (status >= 500) return "Dich vu AI tam thoi qua tai (HTTP " + status + ")";
            if (status == 200) return "Phan hoi khong dung dinh dang";
            return status > 0 ? "Loi HTTP " + status : "Loi ket noi tam thoi";
        }
    }

    private static final List<String> DEFAULT_TEXT_MODELS = List.of(
            "gemini-3.5-flash-lite",
            "gemini-3.1-flash-lite",
            "gemini-3.5-flash",
            "gemini-3-flash-preview",
            "gemini-3.8-flash",
            "gemma-4-26b-a4b-it",
            "gemma-4-31b-it"
    );

    private static final List<String> DEFAULT_GROQ_MODELS = List.of(
            "openai/gpt-oss-120b",
            "qwen/qwen3.8-27b",
            "openai/gpt-oss-20b"
    );

    private static final Pattern RETRY_DELAY_PATTERN = Pattern.compile("\"retryDelay\"\\s*:\\s*\"(\\d+(?:\\.\\d+)?)s\"");
    private static final Pattern THINK_BLOCK_PATTERN = Pattern.compile("<think>[\\s\\S]*?</think>", Pattern.CASE_INSENSITIVE);
    private static final long BASE_OVERLOAD_COOLDOWN_MS = 20_000;
    private static final long MAX_OVERLOAD_COOLDOWN_MS = 5 * 60_000;
    private static final long RATE_LIMIT_COOLDOWN_MS = 60_000;
    private static final long UNAVAILABLE_COOLDOWN_MS = 6 * 60 * 60_000L;
    private static final long DISCOVERY_TTL_MS = 6 * 60 * 60_000L;
    private static final long DISCOVERY_RETRY_MS = 5 * 60_000L;
    private static final long RATE_LIMIT_WINDOW_NANOS = Duration.ofMinutes(1).toNanos();

    @Value("${gemini.api.model:gemini-3.5-flash-lite}")
    private String configuredModel;

    /** Danh sách model xoay vòng (phân tách dấu phẩy), có thể ghi đè qua biến môi trường GEMINI_API_MODELS. */
    @Value("${gemini.api.models:}")
    private String configuredModelList;

    @Value("${gemini.api.key:}")
    private String apiKey;

    @Value("${gemini.api.url:https://generativelanguage.googleapis.com/v1beta/models}")
    private String apiUrl;

    @Value("${groq.api.key:}")
    private String groqApiKey;

    @Value("${groq.api.url:https://api.groq.com/openai/v1/chat/completions}")
    private String groqApiUrl = "https://api.groq.com/openai/v1/chat/completions";

    @Value("${groq.api.models:}")
    private String configuredGroqModelList;

    @Value("${gemini.api.max-requests-per-model-per-minute:15}")
    private int maxRequestsPerModelPerMinute = 15;

    /** Số model khỏe nhất được xoay vòng luân phiên để chia đều quota. */
    @Value("${gemini.api.rotation-pool-size:3}")
    private int rotationPoolSize = 3;

    private final WebClient webClient;
    private final JsonMapper objectMapper;
    private final Map<String, Deque<Long>> requestTimesByModel = new ConcurrentHashMap<>();
    private final Map<String, ModelHealth> healthByModel = new ConcurrentHashMap<>();
    private final AtomicInteger rotationCursor = new AtomicInteger(0);
    private final AtomicInteger groqRotationCursor = new AtomicInteger(0);

    private volatile Set<String> discoveredModels = Set.of();
    private volatile long discoveryCheckedAtMs = 0;
    private volatile boolean discoverySucceeded = false;
    private volatile boolean groqFallbackEnabled = true;

    public void setRuntimeConfig(boolean groqFallbackEnabled, int maxRpmPerModel) {
        this.groqFallbackEnabled = groqFallbackEnabled;
        if (maxRpmPerModel >= 1 && maxRpmPerModel <= 500) {
            this.maxRequestsPerModelPerMinute = maxRpmPerModel;
        }
    }

    public void resetHealthAndRediscover() {
        healthByModel.clear();
        requestTimesByModel.clear();
        discoveryCheckedAtMs = 0;
        discoverySucceeded = false;
        log.info("Quan tri vien da dat lai trang thai suc khoe va bo dem cooldown cua cac model AI.");
    }

    public GeminiApiClient(WebClient.Builder webClientBuilder, JsonMapper objectMapper) {
        this.webClient = webClientBuilder.build();
        this.objectMapper = objectMapper;
    }

    /**
     * Kiểm tra xem ít nhất một nhà cung cấp AI (Gemini hoặc Groq) đã được cấu hình hợp lệ chưa.
     */
    public boolean isConfigured() {
        return isGeminiConfigured() || isGroqConfigured();
    }

    public boolean isGeminiConfigured() {
        return apiKey != null
                && !apiKey.isBlank()
                && !"YOUR_GEMINI_API_KEY_HERE".equalsIgnoreCase(apiKey.trim())
                && apiKey.length() > 10;
    }

    public boolean isGroqConfigured() {
        return groqApiKey != null
                && !groqApiKey.isBlank()
                && groqApiKey.trim().length() > 10;
    }

    // ───────────────────────────── Public API ─────────────────────────────

    /** Tương thích ngược: dùng hồ sơ GENERAL. */
    public Optional<String> generateJsonResponse(String systemInstruction, String userPrompt) {
        return generateJsonResponse(AiTask.GENERAL, systemInstruction, userPrompt);
    }

    public Optional<String> generateJsonResponse(AiTask task, String systemInstruction, String userPrompt) {
        return generateJson(task, systemInstruction, userPrompt).map(GeneratedContent::text);
    }

    /**
     * Sinh JSON theo hồ sơ tác vụ, trả kèm tên model đã phản hồi thành công.
     */
    public Optional<GeneratedContent> generateJson(AiTask task, String systemInstruction, String userPrompt) {
        if (!isConfigured()) {
            log.warn("Gemini API Key chua duoc thiet lap hoac con o gia tri mac dinh. Bo qua goi API.");
            return Optional.empty();
        }
        AiTask profile = task != null ? task : AiTask.GENERAL;
        List<Map<String, Object>> parts = List.of(Map.of("text", userPrompt == null ? "" : userPrompt));
        return executeWithRotation(profile, systemInstruction, parts, false, json -> true);
    }

    /** Schedule import is explicitly user-triggered with multimodal image/file support. */
    public Optional<GeneratedContent> generateScheduleImportJson(String prompt, byte[] imageBytes, String mimeType) {
        return generateScheduleImportJson(prompt, List.of(new ImageAttachment(imageBytes, mimeType)));
    }

    public Optional<GeneratedContent> generateScheduleImportJson(String prompt, List<ImageAttachment> images) {
        if (!isConfigured()) return Optional.empty();
        if (images == null || images.isEmpty()) return Optional.empty();
        List<Map<String, Object>> parts = new ArrayList<>();
        for (ImageAttachment image : images) {
            parts.add(Map.of("inline_data", Map.of(
                    "mime_type", image.mimeType(),
                    "data", Base64.getEncoder().encodeToString(image.bytes()))));
        }
        parts.add(Map.of("text", prompt));
        return executeWithRotation(AiTask.SCHEDULE_IMPORT, null, parts, true, this::hasEventsArray);
    }

    public Optional<GeneratedContent> generateScheduleImportJson(String prompt) {
        if (!isConfigured()) return Optional.empty();
        List<Map<String, Object>> parts = List.of(Map.of("text", prompt));
        return executeWithRotation(AiTask.SCHEDULE_IMPORT, null, parts, false, this::hasEventsArray);
    }

    /** Trạng thái xoay vòng model hiện tại (phục vụ chẩn đoán / giao diện quản trị). */
    public Map<String, Object> getRotationStatus() {
        long now = System.currentTimeMillis();
        List<Map<String, Object>> models = new ArrayList<>();
        for (String model : baseModelList()) {
            models.add(health(model).snapshot(now));
        }
        List<Map<String, Object>> groqModels = new ArrayList<>();
        for (String model : baseGroqModelList()) {
            groqModels.add(health("groq:" + model).snapshot(now));
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("configured", isConfigured());
        result.put("geminiConfigured", isGeminiConfigured());
        result.put("groqConfigured", isGroqConfigured());
        result.put("groqFallbackEnabled", groqFallbackEnabled);
        result.put("discoverySucceeded", discoverySucceeded);
        result.put("discoveredModelCount", discoveredModels.size());
        result.put("rotationPoolSize", Math.max(1, rotationPoolSize));
        result.put("maxRequestsPerModelPerMinute", maxRequestsPerModelPerMinute);
        result.put("models", models);
        result.put("groqModels", groqModels);
        Map<String, List<String>> plans = new LinkedHashMap<>();
        for (AiTask task : AiTask.values()) {
            plans.put(task.name(), planCandidates(task, task == AiTask.SCHEDULE_IMPORT, false));
        }
        result.put("currentPlans", plans);
        result.put("groqPlan", planGroqCandidates(AiTask.GENERAL, false));
        return result;
    }

    // ───────────────────────────── Rotation core ─────────────────────────────

    private Optional<GeneratedContent> executeWithRotation(
            AiTask task,
            String systemInstruction,
            List<Map<String, Object>> userParts,
            boolean requiresVision,
            Predicate<JsonNode> validator
    ) {
        long startedAt = System.currentTimeMillis();
        long geminiBudgetMs = task == AiTask.SCHEDULE_IMPORT
                ? Math.min(task.totalDeadline.toMillis(), 78_000L)
                : task.totalDeadline.toMillis();
        long deadlineAt = startedAt + geminiBudgetMs;
        long overallDeadlineAt = task == AiTask.SCHEDULE_IMPORT
                ? startedAt + 105_000L
                : Long.MAX_VALUE;
        int attempts = 0;

        if (isGeminiConfigured()) {
            refreshModelDiscoveryIfNeeded();
            List<String> candidates = planCandidates(task, requiresVision, true);
            if (candidates.isEmpty()) {
                log.warn("[AI:{}] Khong con model Gemini kha dung de goi.", task);
            }
            for (String model : candidates) {
                long remaining = deadlineAt - System.currentTimeMillis();
                if (remaining < 1500) {
                    log.warn("[AI:{}] Het thoi gian cho Gemini ({} ms) sau {} luot thu.",
                            task, task.totalDeadline.toMillis(), attempts);
                    break;
                }
                if (!acquireRequestSlot(model)) {
                    log.debug("[AI:{}] Bo qua {} vi dat gioi han noi bo {} request/phut.", task, model, maxRequestsPerModelPerMinute);
                    continue;
                }
                attempts++;
                Duration timeout = Duration.ofMillis(Math.min(attemptTimeoutFor(task, model).toMillis(), remaining));
                Map<String, Object> body = buildRequestBody(task, model, systemInstruction, userParts);
                String endpoint = String.format("%s/%s:generateContent", apiUrl, model);
                ModelHealth health = health(model);
                long attemptStart = System.currentTimeMillis();
                try {
                    log.info("[AI:{}] Gui yeu cau toi model {} (timeout {} ms).", task, model, timeout.toMillis());
                    String responseBody = webClient.post()
                            .uri(endpoint)
                            .header("x-goog-api-key", apiKey.trim())
                            .contentType(MediaType.APPLICATION_JSON)
                            .bodyValue(body)
                            .retrieve()
                            .bodyToMono(String.class)
                            .timeout(timeout)
                            .block();
                    long latency = System.currentTimeMillis() - attemptStart;

                    Optional<String> json = extractValidJson(responseBody, validator);
                    if (json.isPresent()) {
                        health.recordSuccess(latency, System.currentTimeMillis());
                        log.info("[AI:{}] Model {} phan hoi thanh cong sau {} ms (luot {}).", task, model, latency, attempts);
                        return Optional.of(new GeneratedContent(json.get(), model));
                    }
                    // Phản hồi rỗng / sai định dạng: phạt nhẹ để lượt sau ưu tiên model khác
                    health.recordFailure(200, "Phản hồi rỗng hoặc JSON không hợp lệ", 10_000, System.currentTimeMillis(), false);
                    log.warn("[AI:{}] Model {} tra ve noi dung khong hop le, chuyen model khac.", task, model);
                } catch (WebClientResponseException e) {
                    int status = e.getStatusCode().value();
                    String errBody = e.getResponseBodyAsString();
                    FailureDecision decision = classifyHttpFailure(status, errBody, health);
                    health.recordFailure(status, shorten(errBody), decision.cooldownMs, System.currentTimeMillis(), decision.markUnavailable);
                    log.warn("[AI:{}] Model {} tra HTTP {} -> lam nguoi {} giay. {}", task, model, status,
                            decision.cooldownMs / 1000, shorten(errBody));
                    if (decision.abortAll) {
                        log.warn("[AI:{}] Loi xac thuc/cau hinh API key Gemini (HTTP {}). Chuyen sang nha cung cap du phong.",
                                task, status);
                        break;
                    }
                } catch (Exception e) {
                    boolean timedOut = isTimeout(e);
                    long cooldown = overloadCooldown(health);
                    health.recordFailure(timedOut ? 408 : 0, e.getClass().getSimpleName(), cooldown, System.currentTimeMillis(), false);
                    log.warn("[AI:{}] Model {} {} -> lam nguoi {} giay.", task, model,
                            timedOut ? "qua thoi gian cho" : "loi " + e.getClass().getSimpleName(), cooldown / 1000);
                }
            }
        }

        // Tầng dự phòng Groq (OpenAI-compatible) cho mọi tác vụ văn bản khi Gemini hết quota / quá tải
        if (!requiresVision && groqFallbackEnabled && isGroqConfigured()) {
            Optional<GeneratedContent> groqResult = executeGroqFallback(
                    task, systemInstruction, userParts, validator, overallDeadlineAt);
            if (groqResult.isPresent()) {
                return groqResult;
            }
        }

        log.warn("[AI:{}] Khong co model nao phan hoi thanh cong ({} luot Gemini, {} ms).", task, attempts,
                System.currentTimeMillis() - startedAt);
        return Optional.empty();
    }

    private Optional<GeneratedContent> executeGroqFallback(
            AiTask task,
            String systemInstruction,
            List<Map<String, Object>> userParts,
            Predicate<JsonNode> validator,
            long overallDeadlineAt
    ) {
        String userText = extractUserText(userParts);
        if (userText.isBlank()) {
            return Optional.empty();
        }
        List<String> groqCandidates = planGroqCandidates(task, true);
        if (groqCandidates.isEmpty()) {
            return Optional.empty();
        }
        long groqBudgetMs = task == AiTask.REPORT
                ? 5_000L
                : Math.max(task.attemptTimeout.toMillis(), 14_000L);
        long groqDeadlineAt = Math.min(System.currentTimeMillis() + groqBudgetMs, overallDeadlineAt);

        for (String model : groqCandidates) {
            long remaining = groqDeadlineAt - System.currentTimeMillis();
            if (remaining < 1500) break;

            String healthKey = "groq:" + model;
            if (!acquireRequestSlot(healthKey)) continue;

            ModelHealth health = health(healthKey);
            Duration timeout = Duration.ofMillis(Math.min(task.attemptTimeout.toMillis(), remaining));
            Map<String, Object> body = buildGroqRequestBody(task, model, systemInstruction, userText);
            long attemptStart = System.currentTimeMillis();
            try {
                log.info("[AI:{}] Chuyen du phong sang Groq model {} (timeout {} ms).", task, model, timeout.toMillis());
                String responseBody = webClient.post()
                        .uri(groqApiUrl)
                        .header("Authorization", "Bearer " + groqApiKey.trim())
                        .contentType(MediaType.APPLICATION_JSON)
                        .bodyValue(body)
                        .retrieve()
                        .bodyToMono(String.class)
                        .timeout(timeout)
                        .block();
                long latency = System.currentTimeMillis() - attemptStart;

                Optional<String> json = extractValidOpenAiJson(responseBody, validator);
                if (json.isPresent()) {
                    health.recordSuccess(latency, System.currentTimeMillis());
                    log.info("[AI:{}] Groq model {} phan hoi thanh cong sau {} ms.", task, model, latency);
                    return Optional.of(new GeneratedContent(json.get(), "groq/" + model));
                }
                health.recordFailure(200, "Phản hồi rỗng hoặc JSON không hợp lệ", 10_000, System.currentTimeMillis(), false);
            } catch (WebClientResponseException e) {
                int status = e.getStatusCode().value();
                String errBody = e.getResponseBodyAsString();
                FailureDecision decision = classifyHttpFailure(status, errBody, health);
                health.recordFailure(status, shorten(errBody), decision.cooldownMs, System.currentTimeMillis(), decision.markUnavailable);
                log.warn("[AI:{}] Groq model {} tra HTTP {} -> lam nguoi {} giay. {}",
                        task, model, status, decision.cooldownMs / 1000, shorten(errBody));
                if (decision.abortAll) {
                    return Optional.empty();
                }
            } catch (Exception e) {
                boolean timedOut = isTimeout(e);
                long cooldown = overloadCooldown(health);
                health.recordFailure(timedOut ? 408 : 0, e.getClass().getSimpleName(), cooldown, System.currentTimeMillis(), false);
                log.warn("[AI:{}] Groq model {} {} -> lam nguoi {} giay.",
                        task, model, timedOut ? "qua thoi gian cho" : e.getClass().getSimpleName(), cooldown / 1000);
            }
        }
        return Optional.empty();
    }

    List<String> planGroqCandidates(AiTask task, boolean advanceRotation) {
        long now = System.currentTimeMillis();
        List<String> base = baseGroqModelList();
        List<String> healthy = new ArrayList<>();
        List<String> cooling = new ArrayList<>();
        for (String model : base) {
            ModelHealth h = health("groq:" + model);
            if (h.isCoolingDown(now)) {
                cooling.add(model);
            } else {
                healthy.add(model);
            }
        }
        // Tác vụ nhanh (PARSE / REPORT) ưu tiên model nhẹ hơn nếu độ trễ ngang nhau
        healthy.sort(Comparator.comparingDouble(m -> {
            double bonus = (task == AiTask.PARSE || task == AiTask.REPORT) && m.contains("20b") ? -300.0 : 0.0;
            return health("groq:" + m).score(now) + bonus;
        }));

        List<String> ordered = new ArrayList<>(base.size());
        if (!healthy.isEmpty()) {
            int offset = advanceRotation
                    ? Math.floorMod(groqRotationCursor.getAndIncrement(), healthy.size())
                    : Math.floorMod(groqRotationCursor.get(), healthy.size());
            for (int i = 0; i < healthy.size(); i++) {
                ordered.add(healthy.get((offset + i) % healthy.size()));
            }
        }
        cooling.stream()
                .filter(m -> !health("groq:" + m).unavailable)
                .sorted(Comparator.comparingLong(m -> health("groq:" + m).cooldownUntilMs))
                .limit(healthy.isEmpty() ? 1 : 0)
                .forEach(ordered::add);
        return ordered;
    }

    private List<String> baseGroqModelList() {
        if (configuredGroqModelList != null && !configuredGroqModelList.isBlank()) {
            List<String> parsed = Arrays.stream(configuredGroqModelList.split(","))
                    .map(String::trim)
                    .filter(s -> !s.isEmpty())
                    .toList();
            if (!parsed.isEmpty()) return parsed;
        }
        return DEFAULT_GROQ_MODELS;
    }

    private Map<String, Object> buildGroqRequestBody(AiTask task, String model, String systemInstruction, String userText) {
        List<Map<String, String>> messages = new ArrayList<>();
        if (systemInstruction != null && !systemInstruction.isBlank()) {
            messages.add(Map.of("role", "system", "content", systemInstruction));
        }
        messages.add(Map.of("role", "user", "content", userText));

        Map<String, Object> body = new HashMap<>();
        body.put("model", model);
        body.put("messages", messages);
        body.put("temperature", task.temperature);
        body.put("max_tokens", task.maxOutputTokens);
        body.put("response_format", Map.of("type", "json_object"));
        return body;
    }

    private String extractUserText(List<Map<String, Object>> userParts) {
        if (userParts == null) return "";
        StringBuilder sb = new StringBuilder();
        for (Map<String, Object> part : userParts) {
            Object text = part.get("text");
            if (text instanceof String s && !s.isBlank()) {
                if (!sb.isEmpty()) sb.append("\n");
                sb.append(s);
            }
        }
        return sb.toString();
    }

    private Optional<String> extractValidOpenAiJson(String responseBody, Predicate<JsonNode> validator) {
        if (responseBody == null || responseBody.isBlank()) return Optional.empty();
        try {
            JsonNode choices = objectMapper.readTree(responseBody).path("choices");
            if (!choices.isArray() || choices.isEmpty()) return Optional.empty();
            String content = choices.get(0).path("message").path("content").asString("");
            if (content == null || content.isBlank()) return Optional.empty();
            String cleanJson = extractJsonString(content);
            if (cleanJson.isBlank() || !(cleanJson.startsWith("{") || cleanJson.startsWith("["))) return Optional.empty();
            JsonNode parsed = objectMapper.readTree(cleanJson);
            if (validator.test(parsed)) {
                return Optional.of(cleanJson);
            }
        } catch (Exception e) {
            log.debug("Khong the phan tich phan hoi Groq: {}", e.getMessage());
        }
        return Optional.empty();
    }

    /**
     * Lập kế hoạch thứ tự model cho một tác vụ:
     * 1. Lọc model không hỗ trợ (vision -> bỏ Gemma; hồ sơ không cho Gemma; model không có trong ListModels).
     * 2. Model khỏe (không cooldown) sắp theo điểm (độ trễ + lỗi liên tiếp), xoay vòng trong nhóm đầu để chia quota.
     * 3. Cuối danh sách: model đang cooldown, sắp theo thời điểm hết cooldown sớm nhất (cơ hội cuối).
     */
    List<String> planCandidates(AiTask task, boolean requiresVision, boolean advanceRotation) {
        long now = System.currentTimeMillis();
        List<String> eligible = new ArrayList<>();
        for (String model : baseModelList()) {
            boolean gemma = isGemma(model);
            if (gemma && (requiresVision || !task.allowGemma)) continue;
            if (discoverySucceeded && !discoveredModels.isEmpty() && !discoveredModels.contains(model)) continue;
            eligible.add(model);
        }
        if (eligible.isEmpty() && discoverySucceeded && !discoveredModels.isEmpty()) {
            for (String model : discoveredModels) {
                boolean gemma = isGemma(model);
                if (gemma && (requiresVision || !task.allowGemma)) continue;
                String lower = model.toLowerCase(Locale.ROOT);
                if (lower.contains("2.5") || !lower.contains("flash")) continue;
                eligible.add(model);
            }
        }
        if (eligible.isEmpty()) {
            for (String model : baseModelList()) {
                boolean gemma = isGemma(model);
                if (gemma && (requiresVision || !task.allowGemma)) continue;
                eligible.add(model);
            }
        }

        // Báo cáo năng suất: ưu tiên dòng Lite / Gemma nhỏ để tiết kiệm quota model mạnh
        Map<String, Integer> preference = new HashMap<>();
        for (int i = 0; i < eligible.size(); i++) {
            String model = eligible.get(i);
            int rank = i;
            if (task == AiTask.SCHEDULE_IMPORT && isGemma(model)) rank += 100;
            if (task == AiTask.SCHEDULE_IMPORT && model.contains("lite")) rank += 2;
            if (task == AiTask.REPORT && !model.contains("lite") && !isGemma(model)) rank += 3;
            preference.put(model, rank);
        }

        List<String> healthy = new ArrayList<>();
        List<String> cooling = new ArrayList<>();
        for (String model : eligible) {
            ModelHealth h = health(model);
            if (h.isCoolingDown(now)) {
                cooling.add(model);
            } else {
                healthy.add(model);
            }
        }

        healthy.sort(Comparator
                .comparingDouble((String m) -> health(m).score(now) + preference.getOrDefault(m, 0) * 600.0));

        int poolSize = Math.min(Math.max(1, rotationPoolSize), healthy.size());
        List<String> ordered = new ArrayList<>(eligible.size());
        if (poolSize > 0) {
            int offset = advanceRotation
                    ? Math.floorMod(rotationCursor.getAndIncrement(), poolSize)
                    : Math.floorMod(rotationCursor.get(), poolSize);
            for (int i = 0; i < poolSize; i++) {
                ordered.add(healthy.get((offset + i) % poolSize));
            }
            ordered.addAll(healthy.subList(poolSize, healthy.size()));
        }

        cooling.stream()
                .filter(m -> !health(m).unavailable)
                .sorted(Comparator.comparingLong(m -> health(m).cooldownUntilMs))
                .limit(healthy.isEmpty() ? 2 : 1)
                .forEach(ordered::add);
        return ordered;
    }

    private List<String> baseModelList() {
        LinkedHashSet<String> models = new LinkedHashSet<>();
        if (configuredModel != null && !configuredModel.isBlank()) {
            models.add(configuredModel.trim());
        }
        if (configuredModelList != null && !configuredModelList.isBlank()) {
            Arrays.stream(configuredModelList.split(","))
                    .map(String::trim)
                    .filter(s -> !s.isEmpty())
                    .forEach(models::add);
        } else {
            models.addAll(DEFAULT_TEXT_MODELS);
        }
        return new ArrayList<>(models);
    }

    private Map<String, Object> buildRequestBody(AiTask task, String model, String systemInstruction,
                                                 List<Map<String, Object>> userParts) {
        boolean gemma = isGemma(model);
        Map<String, Object> body = new HashMap<>();
        List<Map<String, Object>> parts = new ArrayList<>(userParts);

        if (systemInstruction != null && !systemInstruction.isBlank()) {
            if (gemma) {
                // Gemma không hỗ trợ systemInstruction -> gộp vào đầu prompt người dùng
                parts.add(0, Map.of("text", "HƯỚNG DẪN HỆ THỐNG:\n" + systemInstruction + "\n\n---\n"));
            } else {
                body.put("systemInstruction", Map.of("parts", List.of(Map.of("text", systemInstruction))));
            }
        }
        if (gemma) {
            parts.add(Map.of("text", "\n\nChỉ trả về duy nhất một JSON hợp lệ, không kèm giải thích hay markdown."));
        }
        body.put("contents", List.of(Map.of("role", "user", "parts", parts)));

        Map<String, Object> generationConfig = new HashMap<>();
        generationConfig.put("temperature", task.temperature);
        generationConfig.put("maxOutputTokens", task.maxOutputTokens);
        if (!gemma) {
            generationConfig.put("responseMimeType", "application/json");
        }
        body.put("generationConfig", generationConfig);
        return body;
    }

    private Duration attemptTimeoutFor(AiTask task, String model) {
        // Gemma lớn thường chậm hơn: nới thêm 30% nhưng không vượt quá deadline tổng
        if (isGemma(model)) {
            return Duration.ofMillis((long) (task.attemptTimeout.toMillis() * 1.3));
        }
        return task.attemptTimeout;
    }

    // ───────────────────────────── Failure handling ─────────────────────────────

    record FailureDecision(long cooldownMs, boolean markUnavailable, boolean abortAll) {}

    FailureDecision classifyHttpFailure(int status, String errorBody, ModelHealth health) {
        String body = errorBody == null ? "" : errorBody.toLowerCase(Locale.ROOT);
        if (status == 401 || (status == 403 && (body.contains("api key") || body.contains("permission_denied")
                && body.contains("key")))) {
            return new FailureDecision(RATE_LIMIT_COOLDOWN_MS, false, true);
        }
        if (status == 400 && (body.contains("api key not valid") || body.contains("api_key_invalid"))) {
            return new FailureDecision(RATE_LIMIT_COOLDOWN_MS, false, true);
        }
        if (status == 429) {
            long retryMs = parseRetryDelayMs(errorBody);
            boolean dailyQuota = body.contains("perday") || body.contains("per_day") || body.contains("daily");
            long cooldown = dailyQuota ? 30 * 60_000L : Math.max(retryMs, RATE_LIMIT_COOLDOWN_MS / 2);
            return new FailureDecision(Math.min(cooldown, 60 * 60_000L), false, false);
        }
        if (status == 404) {
            return new FailureDecision(UNAVAILABLE_COOLDOWN_MS, true, false);
        }
        if (status == 400 || status == 403) {
            // Lỗi riêng của model (không hỗ trợ JSON mode / system instruction / ảnh...) -> loại tạm, thử model khác
            boolean unsupported = body.contains("not supported") || body.contains("not enabled")
                    || body.contains("not found") || body.contains("unsupported");
            return new FailureDecision(unsupported ? UNAVAILABLE_COOLDOWN_MS : 60_000, unsupported, false);
        }
        // 500 / 502 / 503 / 504: quá tải tạm thời -> backoff lũy thừa
        return new FailureDecision(overloadCooldown(health), false, false);
    }

    private long overloadCooldown(ModelHealth health) {
        int failures;
        synchronized (health) {
            failures = health.consecutiveFailures;
        }
        long cooldown = BASE_OVERLOAD_COOLDOWN_MS * (1L << Math.min(failures, 4));
        return Math.min(cooldown, MAX_OVERLOAD_COOLDOWN_MS);
    }

    static long parseRetryDelayMs(String errorBody) {
        if (errorBody == null) return 0;
        Matcher matcher = RETRY_DELAY_PATTERN.matcher(errorBody);
        if (matcher.find()) {
            try {
                return (long) (Double.parseDouble(matcher.group(1)) * 1000) + 1000;
            } catch (NumberFormatException ignored) {
                return 0;
            }
        }
        return 0;
    }

    private boolean isTimeout(Throwable e) {
        Throwable cursor = e;
        while (cursor != null) {
            if (cursor instanceof TimeoutException) return true;
            String name = cursor.getClass().getSimpleName();
            if (name.contains("Timeout")) return true;
            cursor = cursor.getCause();
        }
        return false;
    }

    // ───────────────────────────── Model discovery ─────────────────────────────

    private void refreshModelDiscoveryIfNeeded() {
        long now = System.currentTimeMillis();
        long ttl = discoverySucceeded ? DISCOVERY_TTL_MS : DISCOVERY_RETRY_MS;
        if (now - discoveryCheckedAtMs < ttl) return;
        synchronized (this) {
            if (System.currentTimeMillis() - discoveryCheckedAtMs < ttl) return;
            discoveryCheckedAtMs = System.currentTimeMillis();
            try {
                String body = webClient.get()
                        .uri(apiUrl + "?pageSize=1000")
                        .header("x-goog-api-key", apiKey.trim())
                        .retrieve()
                        .bodyToMono(String.class)
                        .timeout(Duration.ofMillis(2500))
                        .block();
                Set<String> found = new LinkedHashSet<>();
                if (body != null && !body.isBlank()) {
                    for (JsonNode model : objectMapper.readTree(body).path("models")) {
                        String name = model.path("name").asString("");
                        boolean canGenerate = false;
                        for (JsonNode method : model.path("supportedGenerationMethods")) {
                            if ("generateContent".equals(method.asString(""))) {
                                canGenerate = true;
                                break;
                            }
                        }
                        if (canGenerate && name.startsWith("models/")) {
                            found.add(name.substring("models/".length()));
                        }
                    }
                }
                if (!found.isEmpty()) {
                    discoveredModels = Set.copyOf(found);
                    discoverySucceeded = true;
                    List<String> missing = baseModelList().stream().filter(m -> !found.contains(m)).toList();
                    log.info("Da nhan dien {} model kha dung tu Google AI. Model cau hinh khong kha dung: {}",
                            found.size(), missing.isEmpty() ? "khong co" : missing);
                }
            } catch (Exception e) {
                // Không chặn luồng chính: dùng danh sách cấu hình nguyên bản
                discoverySucceeded = false;
                log.debug("Khong the lay danh sach model ({}). Dung danh sach cau hinh.", e.getClass().getSimpleName());
            }
        }
    }

    // ───────────────────────────── Helpers ─────────────────────────────

    ModelHealth health(String model) {
        return healthByModel.computeIfAbsent(model, ModelHealth::new);
    }

    private static boolean isGemma(String model) {
        return model != null && model.toLowerCase(Locale.ROOT).contains("gemma");
    }

    private boolean hasEventsArray(JsonNode node) {
        return node != null && node.path("events").isArray();
    }

    private Optional<String> extractValidJson(String responseBody, Predicate<JsonNode> validator) {
        if (responseBody == null || responseBody.isBlank()) return Optional.empty();
        try {
            JsonNode candidates = objectMapper.readTree(responseBody).path("candidates");
            if (!candidates.isArray() || candidates.isEmpty()) return Optional.empty();
            JsonNode parts = candidates.get(0).path("content").path("parts");
            if (!parts.isArray()) return Optional.empty();
            for (JsonNode part : parts) {
                if (part.path("thought").asBoolean(false)) continue;
                String text = part.path("text").asString("");
                if (text == null || text.isBlank()) continue;
                String cleanJson = extractJsonString(text);
                if (cleanJson.isBlank() || !(cleanJson.startsWith("{") || cleanJson.startsWith("["))) continue;
                try {
                    JsonNode parsed = objectMapper.readTree(cleanJson);
                    if (validator.test(parsed)) {
                        return Optional.of(cleanJson);
                    }
                } catch (Exception ignored) {
                    // thử part tiếp theo
                }
            }
        } catch (Exception e) {
            log.debug("Khong the phan tich phan hoi Gemini: {}", e.getMessage());
        }
        return Optional.empty();
    }

    private static String shorten(String text) {
        if (text == null) return "";
        String compact = text.replaceAll("\\s+", " ").trim();
        return compact.length() > 220 ? compact.substring(0, 220) + "…" : compact;
    }

    /**
     * Trích xuất chuỗi JSON hợp lệ từ phản hồi có thể chứa markdown hoặc text phụ trợ
     */
    public static String extractJsonString(String raw) {
        if (raw == null || raw.isBlank()) return "";
        String trimmed = THINK_BLOCK_PATTERN.matcher(raw).replaceAll("").trim();

        Matcher fenceMatcher = Pattern
                .compile("```(?:json)?\\s*([\\s\\S]*?)\\s*```", Pattern.DOTALL)
                .matcher(trimmed);
        if (fenceMatcher.find()) {
            trimmed = fenceMatcher.group(1).trim();
        }

        int firstBrace = trimmed.indexOf('{');
        int firstBracket = trimmed.indexOf('[');
        int start = -1;
        if (firstBrace != -1 && firstBracket != -1) {
            start = Math.min(firstBrace, firstBracket);
        } else if (firstBrace != -1) {
            start = firstBrace;
        } else if (firstBracket != -1) {
            start = firstBracket;
        }

        if (start != -1) {
            char openChar = trimmed.charAt(start);
            char closeChar = openChar == '{' ? '}' : ']';
            int depth = 0;
            boolean inString = false;
            boolean escaped = false;
            for (int i = start; i < trimmed.length(); i++) {
                char c = trimmed.charAt(i);
                if (escaped) {
                    escaped = false;
                    continue;
                }
                if (c == '\\' && inString) {
                    escaped = true;
                    continue;
                }
                if (c == '"') {
                    inString = !inString;
                    continue;
                }
                if (inString) continue;
                if (c == openChar) {
                    depth++;
                } else if (c == closeChar) {
                    depth--;
                    if (depth == 0) {
                        return trimmed.substring(start, i + 1).trim();
                    }
                }
            }
            int matchingEnd = openChar == '{' ? trimmed.lastIndexOf('}') : trimmed.lastIndexOf(']');
            if (matchingEnd >= start) {
                return trimmed.substring(start, matchingEnd + 1).trim();
            }
        }

        return trimmed;
    }

    private boolean acquireRequestSlot(String modelName) {
        int limit = Math.max(1, maxRequestsPerModelPerMinute);
        Deque<Long> requestTimes = requestTimesByModel.computeIfAbsent(modelName, ignored -> new ArrayDeque<>());
        long now = System.nanoTime();
        synchronized (requestTimes) {
            while (!requestTimes.isEmpty() && now - requestTimes.peekFirst() >= RATE_LIMIT_WINDOW_NANOS) {
                requestTimes.removeFirst();
            }
            if (requestTimes.size() >= limit) {
                return false;
            }
            requestTimes.addLast(now);
            return true;
        }
    }
}
