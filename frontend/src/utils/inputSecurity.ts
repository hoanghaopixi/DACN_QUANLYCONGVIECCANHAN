/**
 * Tầng bảo vệ dữ liệu đầu vào phía Frontend (Client-side Input Security Guard):
 * - Chuẩn hóa ký tự điều khiển & null-byte trên tham số truy vấn (query params).
 * - Nhận diện sớm mẫu SQL Injection phổ biến ở bộ lọc/tìm kiếm trước khi gửi lên API.
 * - Kiểm duyệt giao thức URL an toàn (chặn javascript:, vbscript:, data:text/html).
 */

const CONTROL_CHAR_REGEX = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

const HIGH_CONFIDENCE_SQLI_REGEX =
  /\bunion\s+(?:all\s+)?select\b|\bselect\b[\s\S]{0,60}\bfrom\s+(?:information_schema|pg_catalog|pg_tables|nguoidung)\b|;\s*(?:drop|truncate|alter|delete|insert|update|exec|execute)\b|(?:'|"|\))\s*(?:or|and)\s+(?:'?[a-z0-9_]+'?)?\s*=\s*(?:'?[a-z0-9_]+'?)|\bor\s+1\s*=\s*1\b|\b(?:pg_sleep|sleep|waitfor\s+delay|benchmark)\s*\(|\/\*[\s\S]*?\*\/|(?:'|"|;)\s*--/i;

export function stripControlChars(value: string): string {
  return value ? value.replace(CONTROL_CHAR_REGEX, '') : '';
}

export function containsSuspiciousSqlPayload(value: string): boolean {
  if (!value || !value.trim()) return false;
  return HIGH_CONFIDENCE_SQLI_REGEX.test(value);
}

/**
 * Làm sạch chuỗi tìm kiếm/bộ lọc query parameter (cắt độ dài, bỏ ký tự điều khiển).
 */
export function sanitizeQueryParamString(value: string, maxLength = 200): string {
  const cleaned = stripControlChars(value).trim();
  return cleaned.length > maxLength ? cleaned.slice(0, maxLength) : cleaned;
}

/**
 * Chuẩn hóa đối tượng query params trước khi Axios gửi request lên máy chủ.
 */
export function sanitizeRequestParams(params: unknown): unknown {
  if (!params || typeof params !== 'object' || params instanceof URLSearchParams) {
    return params;
  }
  const source = params as Record<string, unknown>;
  const sanitized: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(source)) {
    if (typeof val === 'string') {
      sanitized[key] = sanitizeQueryParamString(val, 240);
    } else {
      sanitized[key] = val;
    }
  }
  return sanitized;
}

/**
 * Chỉ cho phép URL thuộc giao thức an toàn (http/https/relative path/blob).
 */
export function isSafeHttpOrRelativeUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl || !rawUrl.trim()) return true;
  const trimmed = stripControlChars(rawUrl).trim().toLowerCase();
  return (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('blob:')
  );
}
