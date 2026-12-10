package com.taskmanager.util;

import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Bộ lọc HTML whitelist thuần Java cho nội dung rich-text trong Ghi chú.
 * Giữ lại định dạng văn bản hợp lệ (B/I/U/S, danh sách ol/ul, font, cỡ chữ, màu, căn lề)
 * và loại bỏ hoàn toàn thẻ nguy hiểm, thuộc tính on* hay URI javascript:.
 */
public final class NoteHtmlSanitizer {

    public static final int MAX_HTML_LENGTH = 200_000;

    private static final Set<String> ALLOWED_TAGS = Set.of(
            "p", "br", "div", "span",
            "b", "strong", "i", "em", "u", "s", "strike", "del",
            "ol", "ul", "li",
            "h1", "h2", "h3", "h4", "blockquote", "hr", "font", "sub", "sup"
    );

    private static final Set<String> VOID_TAGS = Set.of("br", "hr");

    private static final Set<String> ALLOWED_CSS_PROPS = Set.of(
            "font-family", "font-size", "font-weight", "font-style",
            "text-decoration", "text-decoration-line", "text-align",
            "color", "background-color"
    );

    private static final Pattern DANGEROUS_BLOCK_PATTERN = Pattern.compile(
            "<(script|style|iframe|object|embed|svg|form|noscript|template)[^>]*>[\\s\\S]*?</\\1>",
            Pattern.CASE_INSENSITIVE
    );

    private static final Pattern HTML_COMMENT_PATTERN = Pattern.compile("<!--[\\s\\S]*?-->");
    private static final Pattern TAG_PATTERN = Pattern.compile("<(/?)([a-zA-Z0-9]+)([^>]*)>");
    private static final Pattern ATTR_PATTERN = Pattern.compile(
            "([a-zA-Z0-9:-]+)\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s\"'>]+))"
    );
    private static final Pattern CSS_VALUE_UNSAFE = Pattern.compile(
            "(expression\\s*\\(|url\\s*\\(|@import|javascript:|vbscript:)",
            Pattern.CASE_INSENSITIVE
    );

    private NoteHtmlSanitizer() {
    }

    public static String sanitize(String rawHtml) {
        if (rawHtml == null || rawHtml.isBlank()) {
            return "";
        }
        String working = rawHtml.length() > MAX_HTML_LENGTH
                ? rawHtml.substring(0, MAX_HTML_LENGTH)
                : rawHtml;

        working = HTML_COMMENT_PATTERN.matcher(working).replaceAll("");
        // Run twice in case nested comments/blocks re-form a dangerous tag
        working = DANGEROUS_BLOCK_PATTERN.matcher(working).replaceAll("");
        working = DANGEROUS_BLOCK_PATTERN.matcher(working).replaceAll("");

        Matcher matcher = TAG_PATTERN.matcher(working);
        StringBuilder out = new StringBuilder(working.length());
        while (matcher.find()) {
            boolean isClosing = "/".equals(matcher.group(1));
            String tagName = matcher.group(2).toLowerCase(Locale.ROOT);
            String rawAttrs = matcher.group(3) == null ? "" : matcher.group(3);

            if (!ALLOWED_TAGS.contains(tagName)) {
                matcher.appendReplacement(out, "");
                continue;
            }
            if (isClosing) {
                if (VOID_TAGS.contains(tagName)) {
                    matcher.appendReplacement(out, "");
                } else {
                    matcher.appendReplacement(out, Matcher.quoteReplacement("</" + tagName + ">"));
                }
                continue;
            }

            String sanitizedAttrs = sanitizeAttributes(tagName, rawAttrs);
            String rebuilt = VOID_TAGS.contains(tagName)
                    ? "<" + tagName + sanitizedAttrs + ">"
                    : "<" + tagName + sanitizedAttrs + ">";
            matcher.appendReplacement(out, Matcher.quoteReplacement(rebuilt));
        }
        matcher.appendTail(out);
        return out.toString().trim();
    }

    private static String sanitizeAttributes(String tagName, String rawAttrs) {
        if (rawAttrs == null || rawAttrs.isBlank()) {
            return "";
        }
        StringBuilder sb = new StringBuilder();
        Matcher attrMatcher = ATTR_PATTERN.matcher(rawAttrs);
        while (attrMatcher.find()) {
            String attrName = attrMatcher.group(1).toLowerCase(Locale.ROOT);
            if (attrName.startsWith("on")) {
                continue;
            }
            String attrVal = attrMatcher.group(2);
            if (attrVal == null) attrVal = attrMatcher.group(3);
            if (attrVal == null) attrVal = attrMatcher.group(4);
            if (attrVal == null) continue;

            if ("style".equals(attrName)) {
                String cleanStyle = sanitizeStyle(attrVal);
                if (!cleanStyle.isEmpty()) {
                    sb.append(" style=\"").append(escapeAttr(cleanStyle)).append("\"");
                }
            } else if ("align".equals(attrName)) {
                String align = attrVal.trim().toLowerCase(Locale.ROOT);
                if (align.equals("left") || align.equals("center") || align.equals("right") || align.equals("justify")) {
                    sb.append(" style=\"text-align: ").append(align).append("\"");
                }
            } else if ("font".equals(tagName)) {
                if ("face".equals(attrName)) {
                    String safeFace = sanitizeFontFamilyValue(attrVal);
                    if (!safeFace.isEmpty()) {
                        sb.append(" face=\"").append(escapeAttr(safeFace)).append("\"");
                    }
                } else if ("color".equals(attrName)) {
                    String safeColor = sanitizeColorValue(attrVal);
                    if (!safeColor.isEmpty()) {
                        sb.append(" color=\"").append(escapeAttr(safeColor)).append("\"");
                    }
                } else if ("size".equals(attrName)) {
                    String digits = attrVal.replaceAll("[^0-9]", "");
                    if (!digits.isEmpty()) {
                        sb.append(" size=\"").append(digits.substring(0, Math.min(2, digits.length()))).append("\"");
                    }
                }
            }
        }
        return sb.toString();
    }

    private static String sanitizeStyle(String styleVal) {
        if (styleVal == null || styleVal.isBlank()) {
            return "";
        }
        String[] declarations = styleVal.split(";");
        StringBuilder clean = new StringBuilder();
        for (String decl : declarations) {
            int colon = decl.indexOf(':');
            if (colon <= 0) continue;
            String prop = decl.substring(0, colon).trim().toLowerCase(Locale.ROOT);
            String val = decl.substring(colon + 1).trim();
            if (!ALLOWED_CSS_PROPS.contains(prop) || val.isEmpty() || CSS_VALUE_UNSAFE.matcher(val).find()) {
                continue;
            }
            // Prevent HTML attribute breakout via embedded quotes inside style
            String cleanedVal = val.replace("\"", "'").replace("<", "").replace(">", "");
            if (cleanedVal.length() > 120) continue;
            if (clean.length() > 0) clean.append("; ");
            clean.append(prop).append(": ").append(cleanedVal);
        }
        return clean.toString();
    }

    public static String sanitizeFontFamilyValue(String raw) {
        if (raw == null || raw.isBlank()) return "Inter";
        String cleaned = raw.replaceAll("[^a-zA-Z0-9,\\s\\-']", "").trim();
        if (cleaned.isEmpty()) return "Inter";
        return cleaned.length() > 80 ? cleaned.substring(0, 80) : cleaned;
    }

    private static String sanitizeColorValue(String raw) {
        if (raw == null) return "";
        String t = raw.trim();
        if (t.matches("^#[0-9a-fA-F]{3,8}$")) return t;
        if (t.matches("^rgba?\\(\\s*\\d{1,3}\\s*,\\s*\\d{1,3}\\s*,\\s*\\d{1,3}(\\s*,\\s*(0|1|0?\\.\\d+))?\\s*\\)$")) {
            return t;
        }
        return "";
    }

    private static String escapeAttr(String s) {
        return s.replace("\"", "&quot;").replace("<", "&lt;").replace(">", "&gt;");
    }

    public static String extractPlainText(String sanitizedHtml) {
        if (sanitizedHtml == null || sanitizedHtml.isBlank()) {
            return "";
        }
        String text = sanitizedHtml
                .replaceAll("(?i)<br\\s*/?>", "\n")
                .replaceAll("(?i)</(p|div|li|h1|h2|h3|h4|blockquote)>", "\n")
                .replaceAll("<[^>]+>", "");
        text = text
                .replace("&nbsp;", " ")
                .replace("&amp;", "&")
                .replace("&lt;", "<")
                .replace("&gt;", ">")
                .replace("&quot;", "\"")
                .replace("&#39;", "'");
        return text.replaceAll("\\n{3,}", "\n\n").trim();
    }
}
