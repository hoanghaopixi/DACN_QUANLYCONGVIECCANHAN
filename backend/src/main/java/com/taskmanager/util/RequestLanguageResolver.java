package com.taskmanager.util;

import com.taskmanager.entity.CaiDatNguoiDung;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.util.Locale;

/**
 * Resolves the active client UI language for AI and reporting responses without altering database values.
 */
public final class RequestLanguageResolver {

    private RequestLanguageResolver() {}

    public static Boolean parseExplicitLanguage(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String norm = raw.trim().toLowerCase(Locale.ROOT);
        if (norm.equals("en")
                || norm.startsWith("en-")
                || norm.startsWith("en_")
                || norm.contains("english")
                || norm.contains("tiếng anh")
                || norm.contains("tieng anh")) {
            return Boolean.TRUE;
        }
        if (norm.equals("vi")
                || norm.startsWith("vi-")
                || norm.startsWith("vi_")
                || norm.contains("viet")
                || norm.contains("việt")) {
            return Boolean.FALSE;
        }
        return null;
    }

    public static boolean resolveIsEnglish(String payloadLanguage, CaiDatNguoiDung userPreference) {
        Boolean fromPayload = parseExplicitLanguage(payloadLanguage);
        if (fromPayload != null) return fromPayload;

        if (RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes attrs) {
            Boolean fromCustomHeader = parseExplicitLanguage(attrs.getRequest().getHeader("X-App-Language"));
            if (fromCustomHeader != null) return fromCustomHeader;
        }

        if (userPreference != null) {
            Boolean fromPref = parseExplicitLanguage(userPreference.getLanguage());
            if (fromPref != null) return fromPref;
        }

        if (RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes attrs) {
            Boolean fromAccept = parseExplicitLanguage(attrs.getRequest().getHeader("Accept-Language"));
            if (fromAccept != null) return fromAccept;
        }

        return false;
    }
}
