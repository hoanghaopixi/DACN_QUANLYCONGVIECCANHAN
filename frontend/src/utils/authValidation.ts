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
      message: 'Vui lòng nhập địa chỉ email.',
      field: 'email',
    };
  }
  if (!EMAIL_REGEX.test(trimmed)) {
    return {
      isValid: false,
      message: 'Định dạng email không hợp lệ (Ví dụ: name@example.com).',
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
      message: 'Vui lòng nhập mật khẩu.',
      field: 'password',
    };
  }
  if (pass.length > 50) {
    return {
      isValid: false,
      message: 'Mật khẩu không được vượt quá 50 ký tự.',
      field: 'password',
    };
  }
  if (typeof TextEncoder !== 'undefined' && new TextEncoder().encode(pass).length > 72) {
    return {
      isValid: false,
      message: 'Mật khẩu vượt quá giới hạn bảo mật 72 bytes UTF-8. Vui lòng dùng mật khẩu ngắn hơn.',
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
      message: 'Số điện thoại không được vượt quá 20 ký tự.',
    };
  }
  if (!PHONE_REGEX.test(trimmed)) {
    return {
      isValid: false,
      message: 'Số điện thoại chỉ được chứa chữ số, dấu + và khoảng trắng.',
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
      message: 'Vui lòng nhập họ và tên của bạn.',
      field: 'fullName',
    };
  }
  if (trimmed.length < 2) {
    return {
      isValid: false,
      message: 'Họ và tên phải có tối thiểu 2 ký tự.',
      field: 'fullName',
    };
  }
  if (trimmed.length > 100) {
    return {
      isValid: false,
      message: 'Họ và tên không được vượt quá 100 ký tự.',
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
      message: 'Mật khẩu đăng ký phải có tối thiểu 8 ký tự.',
      field: 'password',
    };
  }

  if (!confirmPassword) {
    return {
      isValid: false,
      message: 'Vui lòng nhập lại mật khẩu để xác nhận.',
      field: 'confirmPassword',
    };
  }
  if (password !== confirmPassword) {
    return {
      isValid: false,
      message: 'Mật khẩu xác nhận không trùng khớp.',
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
  if (!err) {
    return 'Đã xảy ra lỗi không xác định. Vui lòng thử lại.';
  }

  // 1. Phản hồi thông báo trực tiếp từ backend (nếu có message hoặc error)
  const backendMsg = err.response?.data?.message || err.response?.data?.error;
  if (backendMsg && typeof backendMsg === 'string' && backendMsg !== 'Internal Server Error') {
    return backendMsg;
  }

  if (
    typeof err.response?.data === 'string' &&
    err.response.data.trim().length > 0 &&
    !err.response.data.startsWith('<!DOCTYPE') &&
    !err.response.data.startsWith('<html')
  ) {
    return err.response.data;
  }

  // 2. Phân loại theo mã HTTP Status Code
  const status = err.response?.status;
  const reqUrl = String(err.config?.url || '');
  if (status === 401) {
    if (reqUrl.includes('/auth/google')) {
      return 'Xác thực tài khoản Google không thành công. Vui lòng thử lại!';
    }
    return 'Email hoặc mật khẩu không chính xác. Vui lòng kiểm tra lại!';
  }
  if (status === 404) {
    return 'Tài khoản email này chưa được đăng ký trong hệ thống.';
  }
  if (status === 403) {
    return 'Tài khoản của bạn đã bị khóa hoặc chưa kích hoạt. Vui lòng liên hệ quản trị viên.';
  }
  if (status === 400) {
    return 'Thông tin đăng nhập không hợp lệ. Vui lòng kiểm tra lại email và mật khẩu.';
  }
  if (status === 409) {
    return 'Địa chỉ email này đã được sử dụng. Vui lòng đăng nhập hoặc dùng email khác.';
  }
  if (status >= 500) {
    return 'Hệ thống đang tạm gián đoạn. Vui lòng thử lại sau ít phút.';
  }

  // 3. Phân loại theo lỗi mạng hoặc kết nối server
  if (err.code === 'ERR_NETWORK' || err.message?.includes('Network Error')) {
    return 'Không thể kết nối. Vui lòng kiểm tra kết nối mạng của bạn rồi thử lại.';
  }
  if (err.code === 'ECONNABORTED' || err.message?.includes('timeout')) {
    return 'Yêu cầu phản hồi quá lâu. Vui lòng thử lại.';
  }

  // 4. Trả về thông báo lỗi trực tiếp nếu có từ đối tượng Error
  if (err.message && typeof err.message === 'string' && !err.message.includes('status code')) {
    return err.message;
  }

  return 'Đăng nhập không thành công. Vui lòng kiểm tra lại thông tin tài khoản!';
}

