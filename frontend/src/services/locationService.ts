import api from './api';
import { NearbySearchResponse } from '../types';
import { preferenceService } from './preferenceService';

export interface UserCoordinates {
  latitude: number;
  longitude: number;
  areaName?: string;
  updatedAt: number;
  isManual?: boolean;
}

export type GeoPermissionState = 'granted' | 'prompt' | 'denied' | 'unsupported';

const STORAGE_KEY = 'smarttask_user_coords_v1';
const COORD_CACHE_MS = 5 * 60 * 1000; // 5 phút cho GPS tự động để luôn bám sát vị trí hiện tại

let inMemoryCoords: UserCoordinates | null = null;

function loadStoredCoords(): UserCoordinates | null {
  if (inMemoryCoords) return inMemoryCoords;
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
}

export const locationService = {
  getCachedCoords(): UserCoordinates | null {
    return loadStoredCoords();
  },

  isCoordsFresh(coords: UserCoordinates | null): boolean {
    if (!coords) return false;
    if (coords.isManual) return true;
    return Date.now() - coords.updatedAt < COORD_CACHE_MS;
  },

  async checkPermissionState(): Promise<GeoPermissionState> {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      return 'unsupported';
    }
    try {
      if (navigator.permissions && navigator.permissions.query) {
        const status = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
        return status.state as GeoPermissionState;
      }
    } catch {
      // Safari / some browsers throw on permissions.query('geolocation')
    }
    return loadStoredCoords() ? 'granted' : 'prompt';
  },

  /**
   * Yêu cầu quyền vị trí GPS từ trình duyệt (HTML5 Geolocation API)
   * và đồng bộ tọa độ + tên khu vực vào bảng caidatnguoidung trên CSDL.
   */
  requestCurrentPosition(forceRefresh = false): Promise<UserCoordinates> {
    return new Promise((resolve, reject) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        reject(new Error('Trình duyệt của bạn không hỗ trợ định vị GPS.'));
        return;
      }

      const cached = loadStoredCoords();
      if (!forceRefresh && cached && Date.now() - cached.updatedAt < COORD_CACHE_MS) {
        resolve(cached);
        return;
      }

      navigator.geolocation.getCurrentPosition(
        async (position) => {
          const coords: UserCoordinates = {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            areaName: cached?.areaName,
            updatedAt: Date.now(),
          };
          saveStoredCoords(coords);

          // Reverse geocode + đồng bộ vào CSDL người dùng ở chế độ nền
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
              const rev = await locationService.reverseGeocode(coords.latitude, coords.longitude);
              if (rev?.areaName) {
                coords.areaName = rev.areaName;
                saveStoredCoords(coords);
              }
              await preferenceService.updatePreferences({
                allowLocation: true,
                currentLatitude: coords.latitude,
                currentLongitude: coords.longitude,
                currentAreaName: coords.areaName || '',
              });
            } catch {
              // Không chặn luồng chính nếu reverse/sync tạm lỗi
            }
          }

          resolve(coords);
        },
        (error) => {
          if (error.code === error.PERMISSION_DENIED) {
            reject(new Error('PERMISSION_DENIED'));
          } else if (error.code === error.POSITION_UNAVAILABLE) {
            reject(new Error('Không thể xác định tín hiệu vị trí hiện tại của thiết bị.'));
          } else if (error.code === error.TIMEOUT) {
            reject(new Error('Quá thời gian chờ lấy vị trí GPS. Vui lòng thử lại.'));
          } else {
            reject(new Error('Không thể lấy vị trí hiện tại.'));
          }
        },
        {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: forceRefresh ? 0 : 120000,
        }
      );
    });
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
    const coords: UserCoordinates = {
      latitude: res.data.latitude,
      longitude: res.data.longitude,
      areaName: res.data.areaName || query.trim(),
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
