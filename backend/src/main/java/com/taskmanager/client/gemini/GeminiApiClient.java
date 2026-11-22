package com.taskmanager.client.gemini;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.web.reactive.function.client.WebClientResponseException;
import org.springframework.stereotype.Component;
import org.springframework.web.reactive.function.client.WebClient;

import java.time.Duration;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Base64;
import java.util.concurrent.ConcurrentHashMap;

import java.util.concurrent.atomic.AtomicInteger;

@Slf4j
@Component
public class GeminiApiClient {

    public record GeneratedContent(String text, String model) {}
    public record ImageAttachment(byte[] bytes, String mimeType) {}

    @Value("${gemini.api.model:gemini-3.5-flash-lite}")
    private String configuredModel;

    /**
     * Danh sách model xoay vòng quota theo yêu cầu:
     * Gemini 3.5 Flash Lite -> Gemini 3.1 Flash Lite -> Gemma 4 26B -> Gemma 4 31B
     */
    private static final List<String> ROTATION_MODELS = List.of(
            "gemini-3.5-flash-lite",
            "gemini-3.1-flash-lite",
            "gemma-4-26b-a4b-it",
            "gemma-4-31b-it"
    );

    private static final List<String> EMERGENCY_FALLBACK_MODELS = List.of(
            "gemini-3-flash-preview",
            "gemini-3.8-flash"
    );

    private final AtomicInteger rotationIndex = new AtomicInteger(0);

    /**
     * Xoay vòng quota: Mỗi request sẽ bắt đầu từ model tiếp theo trong chuỗi xoay vòng
     * và failover qua toàn bộ các model còn lại nếu gặp sự cố (429/503/timeout).
     */
    private List<String> getCandidateModels() {
        int start = (rotationIndex.getAndIncrement() & 0x7FFFFFFF) % ROTATION_MODELS.size();
        List<String> list = new ArrayList<>(ROTATION_MODELS.size() + EMERGENCY_FALLBACK_MODELS.size() + 1);

        // Bắt đầu từ model start và xoay vòng đủ các model
        for (int i = 0; i < ROTATION_MODELS.size(); i++) {
            list.add(ROTATION_MODELS.get((start + i) % ROTATION_MODELS.size()));
        }

        // Thêm model dự phòng khẩn cấp
        for (String fallback : EMERGENCY_FALLBACK_MODELS) {
            if (!list.contains(fallback)) {
                list.add(fallback);
            }
        }

        if (configuredModel != null && !configuredModel.isBlank() && !list.contains(configuredModel.trim())) {
            list.add(configuredModel.trim());
        }

        return list;
    }

    private static final int MAX_REQUESTS_PER_MODEL_PER_MINUTE = 15;
    private static final long RATE_LIMIT_WINDOW_NANOS = Duration.ofMinutes(1).toNanos();

    @Value("${gemini.api.key:}")
    private String apiKey;

    @Value("${gemini.api.url:https://generativelanguage.googleapis.com/v1beta/models}")
    private String apiUrl;

    private final WebClient webClient;
    private final JsonMapper objectMapper;
    private final Map<String, Deque<Long>> requestTimesByModel = new ConcurrentHashMap<>();

    public GeminiApiClient(WebClient.Builder webClientBuilder, JsonMapper objectMapper) {
        this.webClient = webClientBuilder.build();
        this.objectMapper = objectMapper;
    }

    /**
     * Kiểm tra xem API Key đã được cấu hình hợp lệ chưa
     */
    public boolean isConfigured() {
        return apiKey != null
                && !apiKey.isBlank()
                && !"YOUR_GEMINI_API_KEY_HERE".equalsIgnoreCase(apiKey.trim())
                && apiKey.length() > 10;
    }

    /**
     * Gửi yêu cầu sinh nội dung dạng JSON tới Gemini API
     *
     * @param systemInstruction Hướng dẫn hệ thống (System Prompt)
     * @param userPrompt        Nội dung câu lệnh của người dùng kèm ngữ cảnh
     * @return Chuỗi JSON trả về từ Gemini (nếu thành công)
     */
    public Optional<String> generateJsonResponse(String systemInstruction, String userPrompt) {
        if (!isConfigured()) {
            log.warn("Gemini API Key chưa được thiết lập hoặc còn ở giá trị mặc định. Bỏ qua gọi API.");
            return Optional.empty();
        }

        Map<String, Object> requestBody = new HashMap<>();

        // 1. System instruction
        if (systemInstruction != null && !systemInstruction.isBlank()) {
            requestBody.put("systemInstruction", Map.of(
                    "parts", List.of(Map.of("text", systemInstruction))));
        }

        // 2. User content
        requestBody.put("contents", List.of(
                Map.of(
                        "role", "user",
                        "parts", List.of(Map.of("text", userPrompt)))));

        // 3. Generation config with JSON mode
        Map<String, Object> generationConfig = new HashMap<>();
        generationConfig.put("responseMimeType", "application/json");
        generationConfig.put("temperature", 0.2);
        generationConfig.put("maxOutputTokens", 2048);
        requestBody.put("generationConfig", generationConfig);

        for (String candidateModel : getCandidateModels()) {
            if (!acquireRequestSlot(candidateModel)) {
                log.warn("Bỏ qua model {} vì đã đạt giới hạn nội bộ {} request/phút.",
                        candidateModel, MAX_REQUESTS_PER_MODEL_PER_MINUTE);
                continue;
            }
            try {
                String endpoint = String.format("%s/%s:generateContent", apiUrl, candidateModel);
                log.info("Đang gửi yêu cầu tới Google AI API (model: {})...", candidateModel);

                String responseBody = webClient.post()
                        .uri(endpoint)
                        .header("x-goog-api-key", apiKey.trim())
                        .contentType(MediaType.APPLICATION_JSON)
                        .bodyValue(requestBody)
                        .retrieve()
                        .bodyToMono(String.class)
                        .timeout(Duration.ofSeconds(15))
                        .block();

                if (responseBody == null || responseBody.isBlank()) {
                    log.warn("Gemini API (model: {}) trả về chuỗi rỗng.", candidateModel);
                    continue;
                }

                JsonNode rootNode = objectMapper.readTree(responseBody);
                JsonNode candidates = rootNode.path("candidates");
                if (candidates.isArray() && !candidates.isEmpty()) {
                    JsonNode parts = candidates.get(0).path("content").path("parts");
                    if (parts.isArray() && !parts.isEmpty()) {
                        for (JsonNode part : parts) {
                            // Bỏ qua thinking/thought text nếu có
                            if (part.path("thought").asBoolean(false)) {
                                continue;
                            }
                            String text = part.path("text").asString();
                            if (text != null && !text.isBlank()) {
                                String cleanJson = extractJsonString(text);
                                if (!cleanJson.isBlank() && (cleanJson.startsWith("{") || cleanJson.startsWith("["))) {
                                    try {
                                        objectMapper.readTree(cleanJson);
                                        log.info("Google AI (model: {}) phản hồi JSON thành công!", candidateModel);
                                        return Optional.of(cleanJson);
                                    } catch (Exception ignored) {
                                        // Continue searching other parts
                                    }
                                }
                            }
                        }
                        String generatedText = parts.get(0).path("text").asString();
                        if (generatedText != null && !generatedText.isBlank()) {
                            String cleanJson = extractJsonString(generatedText);
                            if (!cleanJson.isBlank()) {
                                log.info("Google AI (model: {}) phản hồi trích xuất thành công!", candidateModel);
                                return Optional.of(cleanJson);
                            }
                        }
                    }
                }
            } catch (WebClientResponseException e) {
                int status = e.getStatusCode().value();
                String errBody = e.getResponseBodyAsString();
                log.warn("Google AI model {} returned HTTP {}: {}", candidateModel, status, errBody);
                if (status == 401 || status == 403 || (status >= 400 && status < 500 && status != 404 && status != 429)) {
                    log.warn("Google AI từ chối request với model {} (HTTP {}). Dừng failover do lỗi cấu hình hoặc request.",
                            candidateModel, status);
                    return Optional.empty();
                }
                log.warn("Google AI request thất bại với model {} (HTTP {}). Thử model dự phòng.", candidateModel, status);
            } catch (Exception e) {
                log.warn("Google AI request thất bại với model {} ({}). Thử model dự phòng.",
                        candidateModel, e.getClass().getSimpleName());
            }
        }

        log.warn("Không có model Google AI nào trong chuỗi failover phản hồi thành công.");
        return Optional.empty();
    }

    /**
     * Trích xuất chuỗi JSON hợp lệ từ phản hồi có thể chứa markdown hoặc text phụ trợ
     */
    public static String extractJsonString(String raw) {
        if (raw == null || raw.isBlank()) return "";
        String trimmed = raw.trim();

        // 1. Kiểm tra block mã markdown ```json ... ``` hoặc ``` ... ```
        java.util.regex.Matcher fenceMatcher = java.util.regex.Pattern
                .compile("```(?:json)?\\s*([\\s\\S]*?)\\s*```", java.util.regex.Pattern.DOTALL)
                .matcher(trimmed);
        if (fenceMatcher.find()) {
            trimmed = fenceMatcher.group(1).trim();
        }

        // 2. Tìm điểm bắt đầu { hoặc [ và điểm kết thúc } hoặc ]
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

        int lastBrace = trimmed.lastIndexOf('}');
        int lastBracket = trimmed.lastIndexOf(']');
        int end = Math.max(lastBrace, lastBracket);

        if (start != -1 && end != -1 && end >= start) {
            return trimmed.substring(start, end + 1).trim();
        }

        return trimmed;
    }

    /** Schedule import is explicitly user-triggered with multimodal image/file support. */
    public Optional<GeneratedContent> generateScheduleImportJson(String prompt, byte[] imageBytes, String mimeType) {
        return generateScheduleImportJson(prompt, List.of(new ImageAttachment(imageBytes, mimeType)));
    }

    public Optional<GeneratedContent> generateScheduleImportJson(String prompt, List<ImageAttachment> images) {
        if (!isConfigured()) return Optional.empty();
        if (images == null || images.isEmpty()) return Optional.empty();
        List<Map<String, Object>> parts = new java.util.ArrayList<>();
        for (ImageAttachment image : images) {
            parts.add(Map.of("inline_data", Map.of(
                    "mime_type", image.mimeType(),
                    "data", Base64.getEncoder().encodeToString(image.bytes()))));
        }
        parts.add(Map.of("text", prompt));
        Map<String, Object> requestBody = new HashMap<>();
        requestBody.put("contents", List.of(Map.of("role", "user", "parts", parts)));
        requestBody.put("generationConfig", Map.of(
                "responseMimeType", "application/json",
                "temperature", 0.1,
                "maxOutputTokens", 8192));

        return generateAcrossModels(requestBody, getVisionCandidateModels(), true);
    }

    private List<String> getVisionCandidateModels() {
        return getCandidateModels().stream()
                .filter(m -> !m.toLowerCase().contains("gemma"))
                .toList();
    }

    public Optional<GeneratedContent> generateScheduleImportJson(String prompt) {
        if (!isConfigured()) return Optional.empty();
        Map<String, Object> requestBody = new HashMap<>();
        requestBody.put("contents", List.of(Map.of("role", "user", "parts", List.of(Map.of("text", prompt)))));
        requestBody.put("generationConfig", Map.of(
                "responseMimeType", "application/json",
                "temperature", 0.1,
                "maxOutputTokens", 8192));
        return generateAcrossModels(requestBody, getCandidateModels(), false);
    }

    private Optional<GeneratedContent> generateAcrossModels(Map<String, Object> requestBody, List<String> models,
                                                             boolean continueOnAnyClientError) {
        List<String> modelsToUse = (models != null && !models.isEmpty()) ? models : getCandidateModels();
        for (String candidateModel : modelsToUse) {
            if (!acquireRequestSlot(candidateModel)) continue;
            try {
                log.info("Gửi yêu cầu trích xuất thời khóa biểu tới model {}.", candidateModel);
                String endpoint = String.format("%s/%s:generateContent", apiUrl, candidateModel);
                String responseBody = webClient.post()
                        .uri(endpoint)
                        .header("x-goog-api-key", apiKey.trim())
                        .contentType(MediaType.APPLICATION_JSON)
                        .bodyValue(requestBody)
                        .retrieve()
                        .bodyToMono(String.class)
                        .timeout(Duration.ofSeconds(45))
                        .block();
                if (responseBody == null || responseBody.isBlank()) continue;
                JsonNode candidates = objectMapper.readTree(responseBody).path("candidates");
                if (candidates.isArray() && !candidates.isEmpty()) {
                    JsonNode parts = candidates.get(0).path("content").path("parts");
                    if (parts.isArray()) {
                        for (JsonNode part : parts) {
                            if (!part.path("thought").asBoolean(false)) {
                                String text = part.path("text").asString();
                                if (text != null && !text.isBlank()) {
                                    String cleanJson = extractJsonString(text);
                                    if (!cleanJson.isBlank()) {
                                        try {
                                            JsonNode parsed = objectMapper.readTree(cleanJson);
                                            if (parsed.path("events").isArray()) {
                                                log.info("Model {} trích xuất JSON lịch thành công với {} sự kiện.",
                                                        candidateModel, parsed.path("events").size());
                                                return Optional.of(new GeneratedContent(cleanJson, candidateModel));
                                            }
                                            log.warn("Model {} trả về JSON không chứa mảng 'events': {}", candidateModel, cleanJson);
                                        } catch (Exception parseEx) {
                                            log.warn("Model {} trả về JSON không thể phân tích cú pháp: {}", candidateModel, parseEx.getMessage());
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            } catch (WebClientResponseException e) {
                int status = e.getStatusCode().value();
                String errBody = e.getResponseBodyAsString();
                log.warn("Model {} trả về HTTP {}: {}", candidateModel, status, errBody);
                if (status == 401 || status == 403 || (!continueOnAnyClientError && status >= 400 && status < 500
                        && status != 404 && status != 429)) return Optional.empty();
            } catch (Exception e) {
                log.warn("Model {} gặp lỗi ({}): {}", candidateModel,
                        e.getClass().getSimpleName(), e.getMessage());
            }
        }
        return Optional.empty();
    }

    private boolean acquireRequestSlot(String modelName) {
        Deque<Long> requestTimes = requestTimesByModel.computeIfAbsent(modelName, ignored -> new ArrayDeque<>());
        long now = System.nanoTime();
        synchronized (requestTimes) {
            while (!requestTimes.isEmpty() && now - requestTimes.peekFirst() >= RATE_LIMIT_WINDOW_NANOS) {
                requestTimes.removeFirst();
            }
            if (requestTimes.size() >= MAX_REQUESTS_PER_MODEL_PER_MINUTE) {
                return false;
            }
            requestTimes.addLast(now);
            return true;
        }
    }
}
