import api from './api';
import { NearbySearchResponse } from '../types';
import { preferenceService } from './preferenceService';
import { isEnglishActive } from '../i18n/locale';

export interface UserCoordinates {
  latitude: number;
  longitude: number;
  areaName?: string;
  updatedAt: number;
  isManual?: boolean;
}

export type GeoPermissionState = 'granted' | 'prompt' | 'denied' | 'unsupported';
export type LocationFailureReason =
  | 'SITE_DENIED'
  | 'OS_OR_SYSTEM_DENIED'
  | 'POSITION_UNAVAILABLE'
  | 'TIMEOUT'
  | 'UNSUPPORTED'
  | 'INSECURE_CONTEXT';

export class LocationRequestError extends Error {
  readonly reason: LocationFailureReason;
  readonly permissionState: GeoPermissionState;
  readonly nativeMessage?: string;
  private readonly localizedMessage: string | readonly [vi: string, en: string];

  constructor(
    message: string | readonly [vi: string, en: string],
    reason: LocationFailureReason,
    permissionState: GeoPermissionState,
    nativeMessage?: string
  ) {
    super(typeof message === 'string' ? message : message[isEnglishActive() ? 1 : 0]);
    this.localizedMessage = message;
    this.name = 'LocationRequestError';
    this.reason = reason;
    this.permissionState = permissionState;
    this.nativeMessage = nativeMessage;
  }

  messageFor(isEnglish: boolean): string {
    return typeof this.localizedMessage === 'string'
      ? this.localizedMessage
      : this.localizedMessage[isEnglish ? 1 : 0];
  }
}

function isGeolocationInsecureContext(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.isSecureContext === 'boolean' &&
    !window.isSecureContext
  );
}

const STORAGE_KEY = 'smarttask_user_coords_v1';
const COORD_CACHE_MS = 5 * 60 * 1000; // 5 phút cho GPS tự động để luôn bám sát vị trí hiện tại

const FAKE_AREA_LABELS = new Set([
  'vị trí của bạn',
  'vị trí hiện tại',
  'đã định vị gps',
  'đã bật gps',
  'gps active',
  'current location',
  'your location',
]);

export function sanitizeRealAreaName(raw?: string | null): string {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) return '';
  return FAKE_AREA_LABELS.has(trimmed.toLowerCase()) ? '' : trimmed;
}

export function formatCoordinatesLabel(lat: number, lng: number): string {
  return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
}

let inMemoryCoords: UserCoordinates | null = null;

function readActiveAuthToken(): string | null {
  const activeSessionRaw =
    localStorage.getItem('smarttask_current_user') ||
    sessionStorage.getItem('smarttask_current_user');
  if (!activeSessionRaw) return null;
  try {
    return JSON.parse(activeSessionRaw)?.token || null;
  } catch {
    return null;
  }
}

async function resolvePublicReverseAreaName(lat: number, lng: number): Promise<string> {
  if (typeof fetch !== 'function') return '';
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 3500) : null;
  try {
    const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(
      lat.toFixed(6)
    )}&longitude=${encodeURIComponent(lng.toFixed(6))}&localityLanguage=vi`;
    const res = await fetch(url, controller ? { signal: controller.signal } : undefined);
    if (!res.ok) return '';
    const data: any = await res.json();
    const locality = typeof data?.locality === 'string' ? data.locality.trim() : '';
    const city =
      typeof data?.city === 'string' && data.city.trim()
        ? data.city.trim()
        : typeof data?.principalSubdivision === 'string'
          ? data.principalSubdivision.trim()
          : '';
    const parts: string[] = [];
    if (locality) parts.push(locality);
    if (city && city.toLowerCase() !== locality.toLowerCase()) parts.push(city);
    return sanitizeRealAreaName(parts.join(', '));
  } catch {
    return '';
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function loadStoredCoords(): UserCoordinates | null {
  if (inMemoryCoords) {
    const clean = sanitizeRealAreaName(inMemoryCoords.areaName);
    if (inMemoryCoords.areaName && !clean) {
      inMemoryCoords = { ...inMemoryCoords, areaName: undefined };
    }
    return inMemoryCoords;
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UserCoordinates;
    if (
      typeof parsed?.latitude === 'number' &&
      typeof parsed?.longitude === 'number' &&
      Number.isFinite(parsed.latitude) &&
      Number.isFinite(parsed.longitude)
    ) {
      const cleanArea = sanitizeRealAreaName(parsed.areaName);
      parsed.areaName = cleanArea || undefined;
      inMemoryCoords = parsed;
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function saveStoredCoords(coords: UserCoordinates) {
  inMemoryCoords = coords;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(coords));
  } catch {
    // ignore quota errors
  }
  try {
    if (
      typeof window !== 'undefined' &&
      typeof window.dispatchEvent === 'function' &&
      typeof CustomEvent === 'function'
    ) {
      window.dispatchEvent(new CustomEvent('smarttask:location-updated', { detail: coords }));
    }
  } catch {
    // ignore synthetic test environments without CustomEvent
  }
}

export const locationService = {
  getCachedCoords(): UserCoordinates | null {
    return loadStoredCoords();
  },

  clearCachedCoords(): void {
    inMemoryCoords = null;
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
    try {
      if (
        typeof window !== 'undefined' &&
        typeof window.dispatchEvent === 'function' &&
        typeof CustomEvent === 'function'
      ) {
        window.dispatchEvent(new CustomEvent('smarttask:location-updated', { detail: null }));
      }
    } catch {
      // ignore synthetic environments
    }
  },

  hydrateFromPreferences(pref: {
    currentLatitude?: number | null;
    currentLongitude?: number | null;
    currentAreaName?: string | null;
  }): void {
    const lat = pref?.currentLatitude;
    const lng = pref?.currentLongitude;
    const realName = sanitizeRealAreaName(pref?.currentAreaName);
    if (
      typeof lat !== 'number' ||
      typeof lng !== 'number' ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      !realName
    ) {
      return;
    }
    const existing = loadStoredCoords();
    if (
      existing &&
      sanitizeRealAreaName(existing.areaName) === realName &&
      Math.abs(existing.latitude - lat) < 0.0005 &&
      Math.abs(existing.longitude - lng) < 0.0005
    ) {
      return;
    }
    saveStoredCoords({
      latitude: lat,
      longitude: lng,
      areaName: realName,
      updatedAt: Date.now(),
      isManual: true,
    });
  },

  isCoordsFresh(coords: UserCoordinates | null): boolean {
    if (!coords) return false;
    // Nếu cache cũ chưa có tên địa điểm thật (hoặc từng lưu tên placeholder giả), buộc phân giải lại
    if (!sanitizeRealAreaName(coords.areaName)) return false;
    if (coords.isManual) return true;
    return Date.now() - coords.updatedAt < COORD_CACHE_MS;
  },

  async checkPermissionState(): Promise<GeoPermissionState> {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      return 'unsupported';
    }
    if (isGeolocationInsecureContext()) {
      return 'unsupported';
    }
    try {
      if (navigator.permissions && navigator.permissions.query) {
        const status = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
        if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
          return status.state;
        }
      }
    } catch {
      // Safari / some browsers throw on permissions.query('geolocation')
    }
    return 'prompt';
  },

  subscribePermissionChange(onChange: (state: GeoPermissionState) => void): () => void {
    let disposed = false;
    let permissionStatus: PermissionStatus | null = null;

    const handleChange = () => {
      if (disposed || !permissionStatus) return;
      const next = permissionStatus.state;
      if (next === 'granted' || next === 'denied' || next === 'prompt') {
        onChange(next);
      }
    };

    if (
      typeof navigator !== 'undefined' &&
      navigator.geolocation &&
      !isGeolocationInsecureContext() &&
      navigator.permissions &&
      navigator.permissions.query
    ) {
      navigator.permissions
        .query({ name: 'geolocation' as PermissionName })
        .then((status) => {
          if (disposed) return;
          permissionStatus = status;
          if (typeof status.addEventListener === 'function') {
            status.addEventListener('change', handleChange);
          } else {
            status.onchange = handleChange;
          }
          handleChange();
        })
        .catch(() => {
          // Bỏ qua nếu trình duyệt không hỗ trợ Permissions API
        });
    }

    return () => {
      disposed = true;
      if (!permissionStatus) return;
      if (typeof permissionStatus.removeEventListener === 'function') {
        permissionStatus.removeEventListener('change', handleChange);
      } else if (permissionStatus.onchange === handleChange) {
        permissionStatus.onchange = null;
      }
      permissionStatus = null;
    };
  },

  /**
   * Yêu cầu quyền vị trí GPS từ trình duyệt (HTML5 Geolocation API)
   * và đồng bộ tọa độ + tên khu vực vào bảng caidatnguoidung trên CSDL.
   */
  async requestCurrentPosition(forceRefresh = false): Promise<UserCoordinates> {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      throw new LocationRequestError(
        ['Trình duyệt của bạn không hỗ trợ định vị GPS.', 'Your browser does not support GPS geolocation.'],
        'UNSUPPORTED',
        'unsupported'
      );
    }
    if (isGeolocationInsecureContext()) {
      throw new LocationRequestError(
        ['Định vị GPS chỉ hoạt động trên HTTPS hoặc localhost.', 'GPS geolocation only works on HTTPS or localhost.'],
        'INSECURE_CONTEXT',
        'unsupported'
      );
    }

    const cached = loadStoredCoords();
    if (
      !forceRefresh &&
      cached &&
      sanitizeRealAreaName(cached.areaName) &&
      Date.now() - cached.updatedAt < COORD_CACHE_MS
    ) {
      return cached;
    }

    const getPositionOnce = (options: PositionOptions) =>
      new Promise<GeolocationPosition>((resolve, reject) => {
        let settled = false;
        const watchdogMs = (options.timeout ?? 4500) + 1200;
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          reject({
            code: 3,
            PERMISSION_DENIED: 1,
            POSITION_UNAVAILABLE: 2,
            TIMEOUT: 3,
            message: 'Browser geolocation callback timed out',
          });
        }, watchdogMs);

        try {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              resolve(pos);
            },
            (err) => {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              reject(err);
            },
            options
          );
        } catch (syncErr) {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            reject(syncErr);
          }
        }
      });

    const classifyDeniedError = async (rawError?: any): Promise<LocationRequestError> => {
      const nativeMsg = typeof rawError?.message === 'string' ? rawError.message : undefined;
      if (isGeolocationInsecureContext()) {
        return new LocationRequestError(
          ['Định vị GPS chỉ hoạt động trên HTTPS hoặc localhost.', 'GPS geolocation only works on HTTPS or localhost.'],
          'INSECURE_CONTEXT',
          'unsupported',
          nativeMsg
        );
      }
      const permState = await locationService.checkPermissionState();
      if (permState === 'granted') {
        return new LocationRequestError(
          ['Trình duyệt đã cấp quyền, nhưng dịch vụ Vị trí trên hệ điều hành/thiết bị không phản hồi hoặc đang bị chặn.', 'The browser granted location access, but the device location service is not responding or is blocked.'],
          'OS_OR_SYSTEM_DENIED',
          'granted',
          nativeMsg
        );
      }
      return new LocationRequestError(
        'PERMISSION_DENIED',
        'SITE_DENIED',
        permState === 'denied' ? 'denied' : 'prompt',
        nativeMsg
      );
    };

    const classifyFailureError = async (error: any): Promise<LocationRequestError> => {
      const code = error?.code;
      const deniedCode = error?.PERMISSION_DENIED ?? 1;
      const unavailableCode = error?.POSITION_UNAVAILABLE ?? 2;
      const timeoutCode = error?.TIMEOUT ?? 3;
      const nativeMsg = typeof error?.message === 'string' ? error.message : undefined;

      if (code === deniedCode) {
        return classifyDeniedError(error);
      }
      const permState = await locationService.checkPermissionState();
      if (code === timeoutCode) {
        return new LocationRequestError(
          ['Quá thời gian chờ lấy vị trí GPS. Máy bàn không có chip GPS có thể nhập khu vực thủ công.', 'The GPS request timed out. If your computer has no GPS, enter your area manually.'],
          'TIMEOUT',
          permState,
          nativeMsg
        );
      }
      if (code === unavailableCode) {
        return new LocationRequestError(
          ['Thiết bị không có tín hiệu định vị GPS/Wi-Fi. Bạn có thể nhập khu vực thủ công.', 'This device has no GPS or Wi-Fi location signal. You can enter your area manually.'],
          'POSITION_UNAVAILABLE',
          permState,
          nativeMsg
        );
      }
      return new LocationRequestError(
        ['Không thể lấy vị trí hiện tại.', 'Could not get your current location.'],
        'POSITION_UNAVAILABLE',
        permState,
        nativeMsg
      );
    };

    const tryNetworkLocationWhenGranted = async (): Promise<UserCoordinates | null> => {
      const permState = await locationService.checkPermissionState();
      if (permState !== 'granted') return null;
      const token = readActiveAuthToken();
      if (!token) return null;
      try {
        const res = await api.get<{
          latitude?: number;
          longitude?: number;
          areaName?: string;
          fullAddress?: string;
        }>('/locations/network-locate');
        const lat = res?.data?.latitude;
        const lng = res?.data?.longitude;
        if (
          typeof lat === 'number' &&
          typeof lng === 'number' &&
          Number.isFinite(lat) &&
          Number.isFinite(lng)
        ) {
          const realName =
            sanitizeRealAreaName(res.data.areaName) ||
            sanitizeRealAreaName(res.data.fullAddress) ||
            formatCoordinatesLabel(lat, lng);
          const netCoords: UserCoordinates = {
            latitude: lat,
            longitude: lng,
            areaName: realName,
            updatedAt: Date.now(),
          };
          saveStoredCoords(netCoords);
          try {
            await preferenceService.updatePreferences({
              allowLocation: true,
              currentLatitude: netCoords.latitude,
              currentLongitude: netCoords.longitude,
              currentAreaName: realName,
            });
          } catch {
            // Không chặn luồng chính nếu đồng bộ preference tạm lỗi
          }
          return netCoords;
        }
      } catch {
        // Bỏ qua nếu backend chưa phản hồi hoặc offline
      }
      return null;
    };

    let position: GeolocationPosition;
    try {
      position = await getPositionOnce({
        enableHighAccuracy: true,
        timeout: 4500,
        maximumAge: forceRefresh ? 0 : 120000,
      });
    } catch (firstError: any) {
      const code = firstError?.code;
      const deniedCode = firstError?.PERMISSION_DENIED ?? 1;
      const unavailableCode = firstError?.POSITION_UNAVAILABLE ?? 2;
      const timeoutCode = firstError?.TIMEOUT ?? 3;

      // Tuyệt đối không thử lại GPS khi bị từ chối; nhưng nếu trình duyệt đã granted mà PC không có cảm biến Windows,
      // cho phép định vị mạng thực tế qua Backend.
      if (code === deniedCode) {
        const deniedErr = await classifyDeniedError(firstError);
        if (deniedErr.reason === 'OS_OR_SYSTEM_DENIED') {
          const fallbackNet = await tryNetworkLocationWhenGranted();
          if (fallbackNet) return fallbackNet;
        }
        throw deniedErr;
      }

      // Thử lại đúng 1 lần ở chế độ độ chính xác tiêu chuẩn khi timeout hoặc mất tín hiệu GPS.
      if (code === unavailableCode || code === timeoutCode) {
        try {
          position = await getPositionOnce({
            enableHighAccuracy: false,
            timeout: 3500,
            maximumAge: forceRefresh ? 60000 : 180000,
          });
        } catch (retryError: any) {
          const fallbackNet = await tryNetworkLocationWhenGranted();
          if (fallbackNet) return fallbackNet;
          throw await classifyFailureError(retryError);
        }
      } else {
        throw await classifyFailureError(firstError);
      }
    }

    const lat = position.coords.latitude;
    const lng = position.coords.longitude;
    const token = readActiveAuthToken();
    let realAreaName = '';

    if (token) {
      try {
        const rev = await locationService.reverseGeocode(lat, lng);
        realAreaName = sanitizeRealAreaName(rev?.areaName) || sanitizeRealAreaName(rev?.fullAddress);
      } catch {
        // Fallback sang public reverse geocoder bên dưới nếu backend tạm lỗi
      }
    }

    if (!realAreaName) {
      realAreaName = await resolvePublicReverseAreaName(lat, lng);
    }

    if (!realAreaName) {
      realAreaName = formatCoordinatesLabel(lat, lng);
    }

    const coords: UserCoordinates = {
      latitude: lat,
      longitude: lng,
      areaName: realAreaName,
      updatedAt: Date.now(),
    };
    saveStoredCoords(coords);

    if (token) {
      try {
        await preferenceService.updatePreferences({
          allowLocation: true,
          currentLatitude: coords.latitude,
          currentLongitude: coords.longitude,
          currentAreaName: coords.areaName || '',
        });
      } catch {
        // Không chặn luồng chính nếu sync tạm lỗi
      }
    }

    return coords;
  },

  async reverseGeocode(lat: number, lng: number): Promise<{ areaName: string; fullAddress: string }> {
    const res = await api.get<{ areaName: string; fullAddress: string }>('/locations/reverse', {
      params: { lat, lng },
    });
    return res.data;
  },

  async setManualArea(query: string): Promise<UserCoordinates> {
    const res = await api.get<{ latitude: number; longitude: number; areaName: string; fullAddress: string }>(
      '/locations/geocode',
      { params: { q: query.trim() } }
    );
    const realArea =
      sanitizeRealAreaName(res.data.areaName) ||
      sanitizeRealAreaName(res.data.fullAddress) ||
      query.trim();
    const coords: UserCoordinates = {
      latitude: res.data.latitude,
      longitude: res.data.longitude,
      areaName: realArea,
      updatedAt: Date.now(),
      isManual: true,
    };
    saveStoredCoords(coords);

    const activeSessionRaw =
      localStorage.getItem('smarttask_current_user') ||
      sessionStorage.getItem('smarttask_current_user');
    let token: string | null = null;
    if (activeSessionRaw) {
      try {
        token = JSON.parse(activeSessionRaw)?.token || null;
      } catch {}
    }
    if (token) {
      try {
        await preferenceService.updatePreferences({
          allowLocation: true,
          currentLatitude: coords.latitude,
          currentLongitude: coords.longitude,
          currentAreaName: coords.areaName || '',
        });
      } catch {
        // ignore preference sync errors
      }
    }
    return coords;
  },

  async searchNearbyPlaces(payload: {
    title: string;
    note?: string;
    locationName?: string;
    latitude?: number;
    longitude?: number;
    limit?: number;
    forceSearch?: boolean;
  }): Promise<NearbySearchResponse> {
    const res = await api.post<NearbySearchResponse>('/locations/nearby', {
      ...payload,
      limit: payload.limit ?? 10,
    });
    if (res.data?.userAreaName && inMemoryCoords) {
      saveStoredCoords({
        ...inMemoryCoords,
        areaName: res.data.userAreaName,
      });
    }
    return res.data;
  },

  async recordPlaceVisit(payload: {
    taskTitle?: string;
    taskNote?: string;
    activityKey?: string;
    placeName: string;
    address?: string;
    placeId?: string | null;
    cid?: string | null;
    latitude?: number;
    longitude?: number;
    rating?: number | null;
    ratingCount?: number | null;
    mapUrl?: string;
  }): Promise<{ id: number; activityKey: string; placeName: string; visitCount: number; message: string }> {
    const res = await api.post('/locations/record-visit', payload);
    return res.data;
  },
};
