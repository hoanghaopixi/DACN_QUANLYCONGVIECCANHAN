package com.taskmanager.security;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.stereotype.Component;
import org.springframework.web.reactive.function.client.WebClient;
import org.springframework.web.reactive.function.client.WebClientResponseException;
import tools.jackson.databind.JsonNode;

import java.time.Duration;
import java.util.Arrays;

@Slf4j
@Component
public class GoogleIdentityVerifier {

    private static final String USER_INFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";

    private final WebClient webClient;
    private final String clientId;

    public GoogleIdentityVerifier(
            WebClient.Builder webClientBuilder,
            @Value("${app.google.client-id:}") String clientId) {
        this.webClient = webClientBuilder.build();
        this.clientId = clientId == null ? "" : clientId.trim();
    }

    public VerifiedGoogleUser verifyAccessToken(String accessToken) {
        if (accessToken == null || accessToken.isBlank() || accessToken.length() > 4096 || clientId.isBlank()) {
            throw new BadCredentialsException("Tài khoản Google không hợp lệ.");
        }

        try {
            JsonNode tokenInfo = webClient.get()
                    .uri(uriBuilder -> uriBuilder
                            .scheme("https")
                            .host("oauth2.googleapis.com")
                            .path("/tokeninfo")
                            .queryParam("access_token", "{accessToken}")
                            .build(accessToken.trim()))
                    .accept(MediaType.APPLICATION_JSON)
                    .retrieve()
                    .bodyToMono(JsonNode.class)
                    .timeout(Duration.ofSeconds(5))
                    .block();

            if (tokenInfo == null || !clientId.equals(tokenInfo.path("aud").asString(""))) {
                throw new BadCredentialsException("Tài khoản Google không hợp lệ.");
            }
            String authorizedParty = tokenInfo.path("azp").asString("");
            if (!authorizedParty.isBlank() && !clientId.equals(authorizedParty)) {
                throw new BadCredentialsException("Tài khoản Google không hợp lệ.");
            }
            String scope = tokenInfo.path("scope").asString("");
            boolean hasOpenIdScope = Arrays.stream(scope.split("\\s+")).anyMatch("openid"::equals);
            if (!hasOpenIdScope || tokenInfo.path("expires_in").asLong(0) <= 0) {
                throw new BadCredentialsException("Tài khoản Google không hợp lệ.");
            }

            JsonNode profile = webClient.get()
                    .uri(USER_INFO_URL)
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + accessToken.trim())
                    .accept(MediaType.APPLICATION_JSON)
                    .retrieve()
                    .bodyToMono(JsonNode.class)
                    .timeout(Duration.ofSeconds(5))
                    .block();

            if (profile == null) {
                throw new BadCredentialsException("Tài khoản Google không hợp lệ.");
            }
            String subject = profile.path("sub").asString("").trim();
            String email = profile.path("email").asString("").trim().toLowerCase();
            boolean emailVerified = profile.path("email_verified").asBoolean(false);
            String tokenUserId = tokenInfo.path("user_id").asString("");
            if (subject.isBlank() || subject.length() > 255 || email.isBlank() || !emailVerified
                    || (!tokenUserId.isBlank() && !tokenUserId.equals(subject))) {
                throw new BadCredentialsException("Tài khoản Google không hợp lệ.");
            }

            String hostedDomain = profile.path("hd").asString("").trim();
            boolean authoritativeEmail = email.endsWith("@gmail.com") || !hostedDomain.isBlank();
            return new VerifiedGoogleUser(
                    subject,
                    email,
                    limit(profile.path("name").asString(""), 100),
                    limit(profile.path("picture").asString(""), 2048),
                    authoritativeEmail);
        } catch (BadCredentialsException e) {
            throw e;
        } catch (WebClientResponseException e) {
            if (e.getStatusCode().is4xxClientError()) {
                throw new BadCredentialsException("Tài khoản Google không hợp lệ.");
            }
            log.warn("Google identity verification failed ({})", e.getClass().getSimpleName());
            throw new IllegalStateException("Không thể xác minh tài khoản Google lúc này.");
        } catch (Exception e) {
            log.warn("Google identity verification failed ({})", e.getClass().getSimpleName());
            throw new IllegalStateException("Không thể xác minh tài khoản Google lúc này.");
        }
    }

    private String limit(String value, int maxLength) {
        String cleaned = value == null ? "" : value.trim();
        return cleaned.length() <= maxLength ? cleaned : cleaned.substring(0, maxLength);
    }

    public record VerifiedGoogleUser(
            String subject,
            String email,
            String fullName,
            String avatarUrl,
            boolean authoritativeEmail) {
    }
}
