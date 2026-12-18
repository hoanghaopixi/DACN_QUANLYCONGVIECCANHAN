const EN_ERRORS = new Map<string, string>([
  ['Thao tác không thành công. Vui lòng thử lại.', 'The action could not be completed. Please try again.'],
  ['Email hoặc mật khẩu không chính xác.', 'Incorrect email or password.'],
  ['Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.', 'Your session has expired. Please sign in again.'],
  ['Email này đã được đăng ký.', 'This email is already registered.'],
  ['Mật khẩu hiện tại không chính xác.', 'The current password is incorrect.'],
  ['Mật khẩu không chính xác.', 'The password is incorrect.'],
  ['Mật khẩu riêng tư không chính xác.', 'The privacy password is incorrect.'],
  ['Mã OTP không hợp lệ hoặc đã hết hạn.', 'The verification code is invalid or has expired.'],
  ['Mã OTP không chính xác.', 'The verification code is incorrect.'],
  ['Mã OTP đã hết hạn.', 'The verification code has expired.'],
  ['Tài khoản đã bị khóa.', 'Your account is locked.'],
  ['Bạn chỉ có quyền xem lịch trình được chia sẻ này.', 'You only have permission to view this shared schedule.'],
  ['Từ khóa tìm kiếm chứa ký tự hoặc cú pháp không hợp lệ.', 'The search query contains invalid characters or syntax.'],
  ['Mã chia sẻ hoặc mã mời chứa ký tự không hợp lệ.', 'The share or invitation code contains invalid characters.'],
  ['Hệ thống đang được bảo trì định kỳ. Vui lòng quay lại sau ít phút.', 'The system is undergoing scheduled maintenance. Please try again shortly.'],
  ['Hệ thống đang bảo trì. Tạm thời chưa thể đăng ký tài khoản mới.', 'The system is under maintenance. New registrations are temporarily unavailable.'],
  ['Mã OTP không hợp lệ hoặc đã hết hạn. Vui lòng yêu cầu gửi lại mã.', 'The verification code is invalid or expired. Please request a new one.'],
  ['Email tài khoản của bạn đã được xác minh.', 'Your account email is already verified.'],
]);

// This is for error messages only, not titles, addresses or user content.
export function readEnglishError(message: string): string | undefined {
  const text = message.trim();
  if (!text) return undefined;
  const known = EN_ERRORS.get(text);
  if (known) return known;
  if (/[àáâãèéêìíòóôõùúýăđơưạ-ỹ]/iu.test(text)) return undefined;
  if (/^<|\b(?:Exception|Error):|\b(?:DioException|AxiosError|StackTrace|NullPointerException)\b|\bHTTP\s*\d{3}\b/i.test(text)) {
    return undefined;
  }
  return text;
}
