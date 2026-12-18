import { readEnglishError } from '../i18n/errorText';
import { isEnglishActive } from '../i18n/locale';

export function authText(vi: string, en: string): string {
  return isEnglishActive() ? en : vi;
}

export type AuthFeedback = () => string;

// Keep both translations so an open form can update without resetting its state.
export function authFeedback(vi: string, en: string, serverMessage?: string): AuthFeedback {
  return () => authText(serverMessage || vi, en);
}

export class LocalizedAuthError extends Error {
  constructor(readonly feedback: AuthFeedback, readonly code?: string) {
    super(feedback());
  }
}

export function authErrorFeedback(
  error: any,
  format: (error: any, fallback?: string) => string = formatAuthErrorMessage,
  fallback?: AuthFeedback,
): AuthFeedback {
  if (error instanceof LocalizedAuthError) return error.feedback;
  // Do not retain Axios request bodies, headers, or credentials in UI state.
  const data = error?.response?.data;
  const text = (value: unknown) => typeof value === 'string' ? value : undefined;
  const details = typeof data === 'string' ? data : {
    message: text(data?.message),
    error: text(data?.error),
    detail: text(data?.detail),
  };
  const snapshot = typeof error === 'string' ? error : error && {
    response: { data: details, status: error.response?.status },
    config: { url: text(error.config?.url)?.split('?')[0] },
    code: text(error.code),
    message: text(error.message),
  };
  return () => format(snapshot, fallback?.());
}

export const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
export const PASSWORD_REGEX = /^.{1,50}$/;
export const PHONE_REGEX = /^[0-9+() .-]*$/;

export interface ValidationResult {
  isValid: boolean;
  message?: string;
  field?: 'email' | 'password' | 'fullName' | 'confirmPassword';
}

/**
 * Kiểm tra định dạng Email theo chuẩn Regex
 */
export function validateEmail(email: string): ValidationResult {
  const trimmed = (email || '').trim();
  if (!trimmed) {
    return {
      isValid: false,
      get message() { return authText('Vui lòng nhập địa chỉ email.', 'Please enter your email address.'); },
      field: 'email',
    };
  }
  if (!EMAIL_REGEX.test(trimmed)) {
    return {
      isValid: false,
      get message() { return authText('Định dạng email không hợp lệ (Ví dụ: name@example.com).', 'Enter a valid email address (e.g., name@example.com).'); },
      field: 'email',
    };
  }
  return { isValid: true };
}

/**
 * Kiểm tra định dạng và độ dài Mật khẩu
 */
export function validatePassword(password: string): ValidationResult {
  const pass = password || '';
  if (!pass) {
    return {
      isValid: false,
      get message() { return authText('Vui lòng nhập mật khẩu.', 'Please enter your password.'); },
      field: 'password',
    };
  }
  if (pass.length > 50) {
    return {
      isValid: false,
      get message() { return authText('Mật khẩu không được vượt quá 50 ký tự.', 'Passwords cannot exceed 50 characters.'); },
      field: 'password',
    };
  }
  if (typeof TextEncoder !== 'undefined' && new TextEncoder().encode(pass).length > 72) {
    return {
      isValid: false,
      get message() { return authText('Mật khẩu vượt quá giới hạn bảo mật 72 bytes UTF-8. Vui lòng dùng mật khẩu ngắn hơn.', 'This password exceeds the 72-byte UTF-8 limit. Please use a shorter password.'); },
      field: 'password',
    };
  }
  return { isValid: true };
}

/**
 * Kiểm tra định dạng số điện thoại (tùy chọn, tối đa 20 ký tự)
 */
export function validatePhoneNumber(phone?: string | null): { isValid: boolean; message?: string } {
  const trimmed = (phone || '').trim();
  if (!trimmed) {
    return { isValid: true };
  }
  if (trimmed.length > 20) {
    return {
      isValid: false,
      get message() { return authText('Số điện thoại không được vượt quá 20 ký tự.', 'Phone numbers cannot exceed 20 characters.'); },
    };
  }
  if (!PHONE_REGEX.test(trimmed)) {
    return {
      isValid: false,
      get message() { return authText('Số điện thoại chỉ được chứa chữ số, dấu + và khoảng trắng.', 'Enter a valid phone number.'); },
    };
  }
  return { isValid: true };
}

/**
 * Kiểm tra Họ và Tên khi đăng ký
 */
export function validateFullName(name: string): ValidationResult {
  const trimmed = (name || '').trim();
  if (!trimmed) {
    return {
      isValid: false,
      get message() { return authText('Vui lòng nhập họ và tên của bạn.', 'Please enter your full name.'); },
      field: 'fullName',
    };
  }
  if (trimmed.length < 2) {
    return {
      isValid: false,
      get message() { return authText('Họ và tên phải có tối thiểu 2 ký tự.', 'Your full name must be at least 2 characters long.'); },
      field: 'fullName',
    };
  }
  if (trimmed.length > 100) {
    return {
      isValid: false,
      get message() { return authText('Họ và tên không được vượt quá 100 ký tự.', 'Your full name cannot exceed 100 characters.'); },
      field: 'fullName',
    };
  }
  return { isValid: true };
}

/**
 * Kiểm tra toàn bộ Form Đăng Nhập
 */
export function validateLoginForm(email: string, password: string): ValidationResult {
  const emailRes = validateEmail(email);
  if (!emailRes.isValid) return emailRes;

  const passRes = validatePassword(password);
  if (!passRes.isValid) return passRes;

  return { isValid: true };
}

/**
 * Kiểm tra toàn bộ Form Đăng Ký
 */
export function validateRegisterForm(
  fullName: string,
  email: string,
  password: string,
  confirmPassword: string
): ValidationResult {
  const nameRes = validateFullName(fullName);
  if (!nameRes.isValid) return nameRes;

  const emailRes = validateEmail(email);
  if (!emailRes.isValid) return emailRes;

  const passRes = validatePassword(password);
  if (!passRes.isValid) return passRes;
  if (password.length < 8) {
    return {
      isValid: false,
      get message() { return authText('Mật khẩu đăng ký phải có tối thiểu 8 ký tự.', 'Your password must be at least 8 characters long.'); },
      field: 'password',
    };
  }

  if (!confirmPassword) {
    return {
      isValid: false,
      get message() { return authText('Vui lòng nhập lại mật khẩu để xác nhận.', 'Please re-enter your password to confirm it.'); },
      field: 'confirmPassword',
    };
  }
  if (password !== confirmPassword) {
    return {
      isValid: false,
      get message() { return authText('Mật khẩu xác nhận không trùng khớp.', 'The passwords do not match.'); },
      field: 'confirmPassword',
    };
  }

  return { isValid: true };
}

/**
 * Xử lý lỗi trả về từ API Backend, loại bỏ hoàn toàn các chuỗi thô kiểu "Request failed with status code ..."
 * và trả về câu thông báo tiếng Việt chi tiết, thân thiện.
 */
export function formatAuthErrorMessage(err: any): string {
  if (err instanceof LocalizedAuthError) return err.feedback();
  const english = isEnglishActive();
  const tr = (vi: string, en: string) => english ? en : vi;
  if (!err) {
    return tr('Đã xảy ra lỗi không xác định. Vui lòng thử lại.', 'Something went wrong. Please try again.');
  }

  // 1. Phản hồi thông báo trực tiếp từ backend (nếu có message hoặc error)
  const backendMsg = err.response?.data?.message || err.response?.data?.error;
  if (backendMsg && typeof backendMsg === 'string' && backendMsg !== 'Internal Server Error') {
    const message = english ? readEnglishError(backendMsg) : backendMsg;
    if (message) return message;
  }

  if (
    typeof err.response?.data === 'string' &&
    err.response.data.trim().length > 0 &&
    !err.response.data.startsWith('<!DOCTYPE') &&
    !err.response.data.startsWith('<html')
  ) {
    const message = english ? readEnglishError(err.response.data) : err.response.data;
    if (message) return message;
  }

  // 2. Phân loại theo mã HTTP Status Code
  const status = err.response?.status;
  const reqUrl = String(err.config?.url || '');
  if (status === 401) {
    if (reqUrl.includes('/auth/google')) {
      return tr('Xác thực tài khoản Google không thành công. Vui lòng thử lại!', 'Google authentication failed. Please try again!');
    }
    return tr('Email hoặc mật khẩu không chính xác. Vui lòng kiểm tra lại!', 'The email address or password is incorrect. Please try again!');
  }
  if (status === 404) {
    return tr('Tài khoản email này chưa được đăng ký trong hệ thống.', 'No account is registered with this email address.');
  }
  if (status === 403) {
    return tr('Tài khoản của bạn đã bị khóa hoặc chưa kích hoạt. Vui lòng liên hệ quản trị viên.', 'Your account is locked or inactive. Please contact an administrator.');
  }
  if (english && status === 429) {
    return 'Too many attempts. Please wait and try again.';
  }
  if (status === 400) {
    return tr('Thông tin đăng nhập không hợp lệ. Vui lòng kiểm tra lại email và mật khẩu.', 'Invalid sign-in information. Check your email address and password.');
  }
  if (status === 409) {
    return tr('Địa chỉ email này đã được sử dụng. Vui lòng đăng nhập hoặc dùng email khác.', 'This email address is already in use. Sign in or use a different email address.');
  }
  if (status >= 500) {
    return tr('Hệ thống đang tạm gián đoạn. Vui lòng thử lại sau ít phút.', 'The service is temporarily unavailable. Please try again shortly.');
  }

  // 3. Phân loại theo lỗi mạng hoặc kết nối server
  if (err.code === 'ERR_NETWORK' || err.message?.includes('Network Error')) {
    return tr('Không thể kết nối. Vui lòng kiểm tra kết nối mạng của bạn rồi thử lại.', 'Could not connect. Check your internet connection and try again.');
  }
  if (err.code === 'ECONNABORTED' || err.message?.includes('timeout')) {
    return tr('Yêu cầu phản hồi quá lâu. Vui lòng thử lại.', 'The request timed out. Please try again.');
  }

  // 4. Trả về thông báo lỗi trực tiếp nếu có từ đối tượng Error
  if (err.message && typeof err.message === 'string' && !err.message.includes('status code')) {
    const message = english ? readEnglishError(err.message) : err.message;
    if (message) return message;
  }

  return tr('Đăng nhập không thành công. Vui lòng kiểm tra lại thông tin tài khoản!', 'Sign-in failed. Please check your account information and try again!');
}

