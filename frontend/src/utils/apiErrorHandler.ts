import { isEnglishActive } from '../i18n/locale';
import { readEnglishError } from '../i18n/errorText';

const DEFAULT_EN_ERROR = 'The action could not be completed. Please try again.';

/**
 * Chuẩn hóa và bóc tách thông báo lỗi từ Axios / API response cho toàn bộ Web Frontend.
 * Hiển thị lỗi theo ngôn ngữ đang dùng,
 * tuyệt đối không in ra các con số kỹ thuật (400, 401, 500...) hay raw exception strings.
 */
export function formatApiErrorMessage(err: any, fallbackMessage: string = 'Thao tác không thành công. Vui lòng thử lại.'): string {
  const english = isEnglishActive();
  const fallback = english ? readEnglishError(fallbackMessage) ?? DEFAULT_EN_ERROR : fallbackMessage;
  const localized = (vi: string, en: string) => english ? en : vi;
  const message = (text: string) => {
    if (english && isTechnical(text)) return undefined;
    const clean = sanitizeErrorMessage(text, '');
    return english ? readEnglishError(clean) : clean;
  };
  if (!err) return fallback;

  // 1. Nếu là chuỗi string trực tiếp
  if (typeof err === 'string') {
    return english ? message(err) || fallback : sanitizeErrorMessage(err, fallback);
  }

  // 2. Phản hồi JSON từ backend (message, error, detail)
  const data = err.response?.data;
  if (data) {
    if (typeof data === 'object') {
      const msg = data.message || data.error || data.detail;
      if (typeof msg === 'string' && msg.trim()) {
        const clean = message(msg);
        if (clean) return clean;
      }
    } else if (typeof data === 'string' && data.trim() && !data.startsWith('<')) {
      const clean = message(data);
      if (clean) return clean;
    }
  }

  // 3. Phân loại theo mã HTTP Status Code
  const status = err.response?.status;
  if (status === 400) {
    return localized('Dữ liệu yêu cầu không hợp lệ hoặc không đúng định dạng.', 'The request contains invalid data. Please check your input.');
  }
  if (status === 401) {
    return localized('Phiên làm việc đã hết hạn hoặc thông tin đăng nhập không chính xác.', 'Your session has expired or your sign-in credentials are incorrect.');
  }
  if (status === 403) {
    return localized('Bạn không có quyền thực hiện thao tác này.', 'You do not have permission to perform this action.');
  }
  if (status === 404) {
    return localized('Không tìm thấy dữ liệu yêu cầu hoặc nội dung đã bị xóa.', 'The requested item was not found or has been deleted.');
  }
  if (status === 409) {
    return localized('Dữ liệu này đã tồn tại hoặc đang có ràng buộc dữ liệu.', 'This item already exists or is linked to other data.');
  }
  if (status === 413) {
    return localized('Tệp tải lên vượt quá dung lượng cho phép (tối đa 50MB).', 'The file exceeds the 50 MB upload limit.');
  }
  if (status === 422) {
    return localized('Thông tin cung cấp chưa đầy đủ hoặc không đúng quy định xử lý.', 'Some required information is missing or invalid.');
  }
  if (status === 429) {
    return localized('Hệ thống đang nhận nhiều lượt truy cập cùng lúc. Vui lòng đợi trong giây lát.', 'Too many requests. Please wait a moment and try again.');
  }
  if (status && status >= 500) {
    return localized('Hệ thống đang tạm gián đoạn. Vui lòng thử lại sau ít phút.', 'The service is temporarily unavailable. Please try again in a few minutes.');
  }

  // 4. Ngoại lệ mạng / kết nối
  if (err.code === 'ERR_NETWORK' || (typeof err.message === 'string' && err.message.includes('Network Error'))) {
    return localized('Không thể kết nối mạng. Vui lòng kiểm tra kết nối Internet và thử lại.', 'Could not connect. Check your internet connection and try again.');
  }
  if (err.code === 'ECONNABORTED' || (typeof err.message === 'string' && err.message.includes('timeout'))) {
    return localized('Yêu cầu phản hồi quá lâu. Vui lòng thử lại sau ít phút.', 'The request timed out. Please try again in a few minutes.');
  }

  // 5. Chuỗi message từ Error object nếu không chứa status code / technical terms
  if (typeof err.message === 'string' && err.message.trim()) {
    const clean = message(err.message);
    if (clean) return clean;
  }

  return fallback;
}

function sanitizeErrorMessage(msg: string, fallback: string): string {
  if (isTechnical(msg)) {
    return fallback || 'Thao tác không thành công. Vui lòng thử lại.';
  }
  const clean = msg
    .replace(/\(?[Mm]ã\s*lỗi\s*[:=]?\s*\d+\)?/gi, '')
    .replace(/\(?[Ll]ỗi\s*\d+\)?/gi, '')
    .replace(/[Ss]tatus\s*[Cc]ode\s*[:=]?\s*\d+/gi, '')
    .replace(/\bHTTP\s*\d{3}\b/gi, '')
    .replace(/Request failed with status code \d+/gi, '')
    .trim();
  return clean || fallback;
}

function isTechnical(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower.includes('internal server error') ||
    lower.includes('content too large') ||
    lower.includes('payload too large') ||
    lower.includes('status code') ||
    lower.includes('bad request') ||
    lower.includes('failed to connect') ||
    lower.includes('nullpointer') ||
    lower.includes('sql') ||
    lower.includes('syntaxerror')
  );
}
