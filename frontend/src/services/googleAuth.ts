import { authFeedback, formatAuthErrorMessage, LocalizedAuthError } from '../utils/authValidation';
import { authService, AuthResponse } from './authService';

export const GOOGLE_CLIENT_ID = '465213819257-jqupte1qp12afa0bpngr44dsv49utdll.apps.googleusercontent.com';

const popupClosed = () => new LocalizedAuthError(authFeedback(
  'Cửa sổ đăng nhập Google đã được đóng.',
  'The Google sign-in window was closed.',
), 'popup_closed');

const popupBlocked = (providerMessage?: string) => new LocalizedAuthError(authFeedback(
  'Trình duyệt đã chặn cửa sổ Popup. Vui lòng cho phép popup trên trang web này để đăng nhập Google.',
  'Your browser blocked the popup. Allow popups on this site to sign in with Google.',
  providerMessage,
));

export function isGooglePopupClosed(err: unknown): boolean {
  if (err instanceof LocalizedAuthError) return err.code === 'popup_closed';
  // Preserve handling of cancellation messages from older Google clients.
  const message = err instanceof Error ? err.message : formatAuthErrorMessage(err);
  return /đã được đóng|closed/i.test(message);
}

const googleProviderError = (message: string) => {
  const error = new Error(message);
  return isGooglePopupClosed(error) ? popupClosed() : new LocalizedAuthError(authFeedback(
    message,
    'Google sign-in failed. Please try again.',
  ));
};

/**
 * Mở cửa sổ trình duyệt (browser popup) của Google để người dùng chọn tài khoản và đăng nhập.
 * Tuyệt đối không dùng prompt hay hộp thoại hệ thống.
 */
export function openGoogleLoginPopup(rememberLogin = true, loginHint?: string): Promise<AuthResponse> {
  return new Promise((resolve, reject) => {
    const google = (window as any).google;

    // 1. Ưu tiên: Sử dụng Google Identity Services (GIS) Token Client
    if (google?.accounts?.oauth2?.initTokenClient) {
      try {
        let isSettled = false;
        let hasLostFocus = false;

        const cleanup = () => {
          window.removeEventListener('blur', handleBlur);
          window.removeEventListener('focus', handleFocus);
        };

        const handleBlur = () => {
          hasLostFocus = true;
        };

        const handleFocus = () => {
          if (hasLostFocus && !isSettled) {
            // Khi người dùng đóng popup và quay lại tab chính
            setTimeout(() => {
              if (!isSettled) {
                isSettled = true;
                cleanup();
                reject(popupClosed());
              }
            }, 600);
          }
        };

        window.addEventListener('blur', handleBlur);
        window.addEventListener('focus', handleFocus);

        const tokenClient = google.accounts.oauth2.initTokenClient({
          client_id: GOOGLE_CLIENT_ID,
          scope: 'email profile openid',
          prompt: 'select_account',
          callback: async (tokenResponse: any) => {
            if (isSettled) return;
            cleanup();
            if (tokenResponse?.error) {
              isSettled = true;
              reject(googleProviderError(tokenResponse.error_description || tokenResponse.error));
              return;
            }
            if (tokenResponse?.access_token) {
              try {
                const authResult = await authService.loginWithGoogle({ accessToken: tokenResponse.access_token }, rememberLogin);
                isSettled = true;
                resolve(authResult);
              } catch (err) {
                isSettled = true;
                reject(err);
              }
            } else {
              isSettled = true;
              reject(new LocalizedAuthError(authFeedback('Không nhận được token xác thực từ Google.', 'No authentication token was received from Google.')));
            }
          },
          error_callback: (error: any) => {
            if (isSettled) return;
            isSettled = true;
            cleanup();
            if (error?.type === 'popup_closed') {
              reject(popupClosed());
            } else if (error?.type === 'popup_failed_to_open') {
              reject(popupBlocked(error?.message));
            } else {
              reject(error?.message ? googleProviderError(error.message) : popupClosed());
            }
          },
        });

        tokenClient.requestAccessToken({
          prompt: 'select_account',
          ...(loginHint ? { hint: loginHint } : {}),
        });
        return;
      } catch (err) {
        // Nếu GIS gặp lỗi, chuyển sang mở cửa sổ popup trực tiếp
      }
    }

    // 2. Dự phòng: Mở trực tiếp cửa sổ trình duyệt chuẩn OAuth 2.0 của Google (window.open)
    const width = 500;
    const height = 620;
    const left = window.screenX + Math.max(0, (window.outerWidth - width) / 2);
    const top = window.screenY + Math.max(0, (window.outerHeight - height) / 2);
    const redirectUri = window.location.origin;

    const oauthUrl = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${GOOGLE_CLIENT_ID}&redirect_uri=${encodeURIComponent(
      redirectUri
    )}&response_type=token&scope=${encodeURIComponent('email profile openid')}&prompt=select_account${
      loginHint ? `&login_hint=${encodeURIComponent(loginHint)}` : ''
    }`;

    const popup = window.open(
      oauthUrl,
      'google_oauth_window',
      `width=${width},height=${height},left=${left},top=${top},status=no,toolbar=no,menubar=no`
    );

    if (!popup) {
      reject(popupBlocked());
      return;
    }

    // Kiểm tra định kỳ cửa sổ popup khi chuyển hướng về origin
    const interval = setInterval(async () => {
      try {
        if (popup.closed) {
          clearInterval(interval);
          reject(popupClosed());
          return;
        }

        if (popup.location && popup.location.origin === window.location.origin) {
          const hash = popup.location.hash;
          if (hash && hash.includes('access_token')) {
            clearInterval(interval);
            const params = new URLSearchParams(hash.substring(1));
            const accessToken = params.get('access_token');
            popup.close();

            if (accessToken) {
              const authResult = await authService.loginWithGoogle({ accessToken }, rememberLogin);
              resolve(authResult);
            } else {
              reject(new LocalizedAuthError(authFeedback('Không tìm thấy token trong phản hồi từ Google.', 'No token was found in the Google response.')));
            }
          }
        }
      } catch (e) {
        // Chờ Google chuyển hướng hoàn tất (cross-origin ở giai đoạn này là bình thường)
      }
    }, 500);
  });
}
