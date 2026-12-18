import { useEffect, useLayoutEffect, useState, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  MapPin,
  Navigation,
  ExternalLink,
  LocateFixed,
  RefreshCw,
  X,
  Clock,
  AlertCircle,
  Star,
  Edit3,
  FilePlus2,
  Heart,
} from 'lucide-react';
import { NearbyPlaceItem, NearbySearchResponse } from '../types';
import { locationService, GeoPermissionState, LocationRequestError } from '../services/locationService';
import { useLanguage } from '../i18n/LanguageContext';
import { formatApiErrorMessage } from '../utils/apiErrorHandler';
import { useModalAnimation } from '../hooks/useModalAnimation';
import './NearbyPlacesPopover.css';

// These are the generated category labels, not provider place names or addresses.
const ENGLISH_PLACE_CATEGORIES = new Map([
  ['CLB Bida', 'Billiards club'],
  ['Quán trà sữa', 'Bubble tea shop'],
  ['Quán cà phê', 'Coffee shop'],
  ['Quán phở', 'Phở restaurant'],
  ['Quán ăn Việt', 'Vietnamese restaurant'],
  ['Quán bún', 'Noodle shop'],
  ['Bún / Hủ tiếu', 'Noodle shop'],
  ['Quán ăn', 'Eatery'],
  ['Quán lẩu nướng', 'Hot pot and grill'],
  ['Quán hải sản', 'Seafood restaurant'],
  ['Món Nhật / Hàn', 'Japanese / Korean restaurant'],
  ['Nhà hàng', 'Restaurant'],
  ['Đồ ăn nhanh', 'Fast food'],
  ['Quán chay', 'Vegetarian restaurant'],
  ['Quán ăn / Nhà hàng', 'Restaurant'],
  ['Quán nhậu / Pub', 'Pub'],
  ['Rạp chiếu phim', 'Cinema'],
  ['Phòng Gym / Yoga', 'Gym / Yoga studio'],
  ['Sân thể thao', 'Sports field'],
  ['Thể thao', 'Sports'],
  ['Hồ bơi', 'Swimming pool'],
  ['Nhà thuốc', 'Pharmacy'],
  ['Nha khoa', 'Dental clinic'],
  ['Cơ sở y tế', 'Medical facility'],
  ['Tiệm tóc / Spa', 'Hair salon / Spa'],
  ['Salon / Làm đẹp', 'Salon / Beauty'],
  ['Siêu thị / Mua sắm', 'Supermarket / Shopping'],
  ['Siêu thị', 'Supermarket'],
  ['Cửa hàng tiện lợi', 'Convenience store'],
  ['Trung tâm mua sắm', 'Shopping mall'],
  ['Trạm xăng', 'Gas station'],
  ['Sửa / Rửa xe', 'Vehicle repair / Car wash'],
  ['Công viên', 'Park'],
  ['Ngân hàng / ATM', 'Bank / ATM'],
  ['Bưu điện / Gửi hàng', 'Post office / Shipping'],
  ['Bưu điện', 'Post office'],
  ['Nhà sách / Thư viện', 'Bookshop / Library'],
  ['Thư viện', 'Library'],
  ['Giặt ủi', 'Laundry'],
  ['Địa điểm', 'Place'],
]);

const englishPlaceCount = new Intl.NumberFormat('en-GB');

type NearbyError = { kind: 'places' | 'area' | 'position'; cause: unknown };

interface NearbyPlacesPopoverProps {
  isOpen: boolean;
  anchorRect: DOMRect | null;
  title: string;
  note?: string;
  locationName?: string;
  activityLabel?: string;
  activityIcon?: string;
  forceSearch?: boolean;
  onClose: () => void;
  onAddToNote?: (place: NearbyPlaceItem, activityKey?: string) => Promise<void> | void;
}

export default function NearbyPlacesPopover({
  isOpen,
  anchorRect,
  title,
  note,
  locationName,
  forceSearch = true,
  onClose,
  onAddToNote,
}: NearbyPlacesPopoverProps) {
  const { isEnglish } = useLanguage();
  const tr = (vi: string, en: string) => isEnglish ? en : vi;
  const { shouldRender, isClosing } = useModalAnimation(isOpen, 170);
  const [cachedRect, setCachedRect] = useState<DOMRect | null>(anchorRect);
  useEffect(() => {
    if (anchorRect) setCachedRect(anchorRect);
  }, [anchorRect]);
  const effectiveRect = anchorRect || cachedRect;
  const [loading, setLoading] = useState(false);
  const [permissionState, setPermissionState] = useState<GeoPermissionState>('prompt');
  const [needsLocationPrompt, setNeedsLocationPrompt] = useState(false);
  const [error, setError] = useState<NearbyError | null>(null);
  const [result, setResult] = useState<NearbySearchResponse | null>(null);
  const [areaName, setAreaName] = useState<string>('');
  const [savingPlaceKey, setSavingPlaceKey] = useState<string | null>(null);
  const [showManualAreaInput, setShowManualAreaInput] = useState(false);
  const [manualAreaQuery, setManualAreaQuery] = useState('');
  const [isGeocodingArea, setIsGeocodingArea] = useState(false);

  // Secondary hover sub-float state ("Thêm vào ghi chú")
  const [hoveredItem, setHoveredItem] = useState<{
    place: NearbyPlaceItem;
    key: string;
    rect: DOMRect;
  } | null>(null);
  const hoverCloseTimerRef = useRef<number | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [measuredHeight, setMeasuredHeight] = useState<number>(420);

  const clearHoverCloseTimer = () => {
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
  };

  const scheduleHoverClose = () => {
    clearHoverCloseTimer();
    hoverCloseTimerRef.current = window.setTimeout(() => {
      setHoveredItem(null);
      hoverCloseTimerRef.current = null;
    }, 180);
  };

  useEffect(() => {
    return () => clearHoverCloseTimer();
  }, []);

  const fetchPlacesWithCoords = useCallback(
    async (lat: number, lng: number, cachedArea?: string) => {
      setLoading(true);
      setError(null);
      setNeedsLocationPrompt(false);
      if (cachedArea) setAreaName(cachedArea);

      try {
        const data = await locationService.searchNearbyPlaces({
          title,
          note,
          locationName,
          latitude: lat,
          longitude: lng,
          limit: 10,
          forceSearch,
        });
        setResult(data);
        if (data.userAreaName) {
          setAreaName(data.userAreaName);
        }
      } catch (err: any) {
        setError({ kind: 'places', cause: err });
      } finally {
        setLoading(false);
      }
    },
    [title, note, locationName, forceSearch]
  );

  const requestLocationAndLoad = useCallback(
    async (forceRefresh = false) => {
      setLoading(true);
      setError(null);
      setNeedsLocationPrompt(false);

      try {
        const coords = await locationService.requestCurrentPosition(forceRefresh);
        setPermissionState('granted');
        await fetchPlacesWithCoords(coords.latitude, coords.longitude, coords.areaName);
      } catch (err: any) {
        setLoading(false);
        if (err instanceof LocationRequestError && err.reason === 'OS_OR_SYSTEM_DENIED') {
          setPermissionState('granted');
          setError({ kind: 'position', cause: err });
        } else if (err instanceof LocationRequestError && (err.reason === 'INSECURE_CONTEXT' || err.reason === 'UNSUPPORTED')) {
          setPermissionState('unsupported');
          setError({ kind: 'position', cause: err });
        } else if (err?.message === 'PERMISSION_DENIED') {
          setPermissionState('denied');
          setNeedsLocationPrompt(true);
        } else {
          setError({ kind: 'position', cause: err });
        }
      }
    },
    [fetchPlacesWithCoords]
  );

  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;
    const init = async () => {
      const cached = locationService.getCachedCoords();
      const state = await locationService.checkPermissionState();
      if (cancelled) return;
      setPermissionState(state);

      if (cached && locationService.isCoordsFresh(cached)) {
        fetchPlacesWithCoords(cached.latitude, cached.longitude, cached.areaName);
      } else if (state === 'granted') {
        requestLocationAndLoad(true);
      } else if (cached) {
        fetchPlacesWithCoords(cached.latitude, cached.longitude, cached.areaName);
      } else if (state === 'denied' || state === 'unsupported') {
        setNeedsLocationPrompt(true);
      } else {
        requestLocationAndLoad(true);
      }
    };

    init();
    return () => {
      cancelled = true;
    };
  }, [isOpen, fetchPlacesWithCoords, requestLocationAndLoad]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useLayoutEffect(() => {
    if (!isOpen || !panelRef.current) return;
    const h = panelRef.current.getBoundingClientRect().height;
    if (h > 0 && Math.abs(h - measuredHeight) > 2) {
      setMeasuredHeight(Math.round(h));
    }
  }, [isOpen, loading, result, needsLocationPrompt, showManualAreaInput, error, measuredHeight]);

  if (!shouldRender || !effectiveRect || typeof document === 'undefined') return null;

  // Định vị linh động bám sát thẻ lịch trình cha (căn giữa theo tâm dọc của thẻ cha,
  // tự đảo Trái/Phải và tự kẹp an toàn để không tràn mép trên hoặc che thanh thống kê phía dưới)
  const POPOVER_W = 306;
  const MAX_POPOVER_H = Math.min(432, window.innerHeight - 96);
  const effectiveH = Math.min(MAX_POPOVER_H, measuredHeight || MAX_POPOVER_H);
  const GAP = 10;
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  let opensOnRight = true;
  let left = effectiveRect.right + GAP;
  if (left + POPOVER_W > vw - 16) {
    const leftSide = effectiveRect.left - POPOVER_W - GAP;
    if (leftSide >= 16) {
      left = leftSide;
      opensOnRight = false;
    } else {
      left = Math.max(16, vw - POPOVER_W - 16);
      opensOnRight = false;
    }
  }

  // Tâm dọc của thẻ lịch trình cha -> căn giữa popover theo đúng thẻ cha
  const anchorCenterY = effectiveRect.top + effectiveRect.height / 2;
  const idealTop = Math.round(anchorCenterY - effectiveH / 2);
  const minTop = 54;
  // Giữ khoảng hở phía dưới để không chìm xuống đáy che thanh StatsBar/footer, đồng thời luôn nằm sát cạnh thẻ cha
  const maxTop = Math.max(minTop, vh - effectiveH - 58);
  const top = Math.max(minTop, Math.min(maxTop, idealTop));

  const places = result?.places || [];
  const errorMessage = (() => {
    if (!error) return null;
    if (error.kind === 'places') {
      return formatApiErrorMessage(error.cause, tr(
        'Không thể tải danh sách địa điểm gần đây. Vui lòng thử lại.',
        'Could not load nearby places. Please try again.'
      ));
    }
    if (error.kind === 'area') {
      return formatApiErrorMessage(error.cause, tr(
        'Không tìm thấy khu vực này. Hãy thử nhập tên phường/quận rõ hơn.',
        'Could not find this area. Try a more specific ward or district name.'
      ));
    }
    if (error.cause instanceof LocationRequestError) {
      if (error.cause.reason === 'OS_OR_SYSTEM_DENIED') {
        return tr(
          'Trình duyệt đã cấp quyền, nhưng dịch vụ Vị trí trên Windows/thiết bị đang tắt. Hãy bật Vị trí trong Cài đặt hệ thống hoặc bấm icon bút bên trên để nhập khu vực.',
          'The browser granted permission, but device location services are unavailable. Enable Location in system settings or use the edit button above to enter your area.'
        );
      }
      return error.cause.messageFor(isEnglish);
    }
    return formatApiErrorMessage(error.cause, tr('Không thể xác định vị trí hiện tại.', 'Could not determine your current location.'));
  })();
  const formatCount = (value: number) => isEnglish ? englishPlaceCount.format(value) : String(value);
  const applyAreaLabel = tr('Tìm kiếm và áp dụng', 'Search & apply');

  const handleOpenPlace = (url: string) => {
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleAddPlaceToNote = async (e: React.MouseEvent, place: NearbyPlaceItem) => {
    e.stopPropagation();
    e.preventDefault();
    if (!onAddToNote) return;
    const key = `${place.name}_${place.latitude}_${place.longitude}`;
    setSavingPlaceKey(key);
    try {
      await onAddToNote(place, result?.searchKeyword);
      setHoveredItem(null);
      onClose();
    } finally {
      setSavingPlaceKey(null);
    }
  };

  const handleSubmitManualArea = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!manualAreaQuery.trim() || isGeocodingArea) return;
    setIsGeocodingArea(true);
    setError(null);
    try {
      const coords = await locationService.setManualArea(manualAreaQuery.trim());
      setShowManualAreaInput(false);
      setManualAreaQuery('');
      setNeedsLocationPrompt(false);
      await fetchPlacesWithCoords(coords.latitude, coords.longitude, coords.areaName);
    } catch (err: any) {
      setError({ kind: 'area', cause: err });
    } finally {
      setIsGeocodingArea(false);
    }
  };

  const fallbackGoogleSearchUrl =
    result?.googleMapsSearchUrl ||
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(isEnglish ? `${title || 'places'} nearby` : `${title || 'địa điểm'} gần đây`)}`;

  // Tính vị trí cho Secondary Hover Float ("Thêm vào ghi chú") cạnh item đang hover
  let subFloatStyle: React.CSSProperties | null = null;
  if (hoveredItem) {
    const SUB_W = 218;
    const SUB_H = 148;
    const panelRight = left + POPOVER_W;
    let subLeft = opensOnRight ? panelRight + 8 : left - SUB_W - 8;
    if (subLeft + SUB_W > vw - 12) {
      subLeft = left - SUB_W - 8;
    }
    if (subLeft < 12) {
      subLeft = Math.min(vw - SUB_W - 12, panelRight + 8);
    }
    const subTop = Math.max(
      16,
      Math.min(vh - SUB_H - 16, Math.round(hoveredItem.rect.top + hoveredItem.rect.height / 2 - SUB_H / 2))
    );
    subFloatStyle = { top: `${subTop}px`, left: `${subLeft}px` };
  }

  return createPortal(
    <div
      className={`nearby-popover-backdrop${isClosing ? ' is-closing' : ''}`}
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div
        ref={panelRef}
        className={`nearby-popover-panel${isClosing ? ' is-closing' : ''}`}
        style={{ top: `${top}px`, left: `${left}px` }}
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-label={tr('Địa điểm liên quan gần đây', 'Related places nearby')}
      >
        {/* Compact Single-Row Header */}
        <div className="nearby-popover-header">
          <div className="nearby-header-title">{tr('Địa điểm liên quan gần đây', 'Related places nearby')}</div>
          <div className="nearby-header-actions">
            <button
              type="button"
              className={`nearby-icon-btn ${loading ? 'is-spinning' : ''}`}
              onClick={() => requestLocationAndLoad(true)}
              disabled={loading}
              title={tr('Cập nhật lại vị trí GPS & tải lại danh sách', 'Refresh GPS location and reload places')}
              aria-label={loading ? tr('Đang tải địa điểm...', 'Loading nearby places…') : tr('Làm mới vị trí', 'Refresh location')}
            >
              <RefreshCw size={13} />
            </button>
            <button
              type="button"
              className="nearby-icon-btn"
              onClick={onClose}
              title={tr('Đóng', 'Close')}
              aria-label={tr('Đóng', 'Close')}
            >
              <X size={14} />
            </button>
          </div>
        </div>

        {/* Compact Live GPS Bar */}
        {!needsLocationPrompt && (
          <div className="nearby-gps-bar">
            <div className="nearby-gps-info">
              <span className="nearby-gps-dot" />
              <span className="nearby-gps-text" title={areaName || tr('Đang định vị GPS của bạn...', 'Getting your GPS location…')}>
                {areaName ? tr(`Gần: ${areaName}`, `Near: ${areaName}`) : tr('Đang xác định vị trí...', 'Getting your location…')}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              <button
                type="button"
                onClick={() => setShowManualAreaInput((v) => !v)}
                title={tr('Đổi khu vực tìm kiếm thủ công', 'Change the search area manually')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 2,
                  fontSize: '0.62rem',
                  fontWeight: 700,
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                }}
              >
                <Edit3 size={10} />
                <span>{tr('Đổi vị trí', 'Change location')}</span>
              </button>
              <span className="nearby-sort-badge">{tr('Gần nhất ↑', 'Nearest ↑')}</span>
            </div>
          </div>
        )}

        {showManualAreaInput && !needsLocationPrompt && (
          <form
            className="nearby-manual-area-form"
            onSubmit={handleSubmitManualArea}
            style={{ borderTop: 'none', borderBottom: '1px solid var(--border-light)' }}
          >
            <input
              type="text"
              className="nearby-manual-area-input"
              placeholder={tr('VD: KTX Khu B ĐHQG, Đông Hòa...', 'e.g. KTX Khu B ĐHQG, Đông Hòa…')}
              aria-label={tr('Khu vực tìm kiếm', 'Search area')}
              value={manualAreaQuery}
              onChange={(e) => setManualAreaQuery(e.target.value)}
              autoFocus
            />
            <button
              type="submit"
              className="nearby-manual-area-btn"
              disabled={isGeocodingArea || !manualAreaQuery.trim()}
            >
              {isGeocodingArea ? tr('...', 'Searching…') : applyAreaLabel}
            </button>
          </form>
        )}

        {/* Body */}
        <div
          className="nearby-popover-body"
          aria-busy={loading}
          onScroll={() => {
            if (hoveredItem) setHoveredItem(null);
          }}
        >
          {needsLocationPrompt ? (
            <div className="nearby-state-box">
              <div className={`nearby-state-icon ${permissionState === 'denied' ? 'is-error' : ''}`}>
                {permissionState === 'denied' ? <AlertCircle size={20} /> : <LocateFixed size={20} />}
              </div>
              <div className="nearby-state-title">
                {permissionState === 'denied'
                  ? tr('Trình duyệt đang chặn quyền vị trí', 'Location access is blocked')
                  : permissionState === 'unsupported'
                    ? tr('Định vị tự động không khả dụng', 'Automatic location is unavailable')
                    : tr('Cấp quyền vị trí để tìm gần bạn nhất', 'Allow location access to find the closest places')}
              </div>
              <div className="nearby-state-desc">
                {permissionState === 'denied'
                  ? tr('Bật Vị trí (Location) ở biểu tượng ổ khóa thanh địa chỉ rồi bấm Thử lại, hoặc nhập khu vực bên dưới.', 'Enable Location in the address bar site settings and try again, or enter your area below.')
                  : permissionState === 'unsupported'
                    ? tr('Định vị GPS cần trình duyệt hỗ trợ và HTTPS hoặc localhost. Bạn có thể nhập khu vực bên dưới.', 'GPS requires a supported browser and HTTPS or localhost. You can enter your area below.')
                    : tr('Cần vị trí hiện tại để đo khoảng cách thực tế và sắp xếp 10 địa điểm gần nhất.', 'Your location is used to measure distance and sort the 10 closest places.')}
              </div>
              <button
                type="button"
                className="nearby-primary-btn"
                onClick={() => requestLocationAndLoad(true)}
              >
                <LocateFixed size={13} />
                <span>{permissionState === 'prompt'
                  ? tr('Cho phép truy cập vị trí', 'Allow location access')
                  : tr('Thử lấy lại vị trí', 'Retry location')}</span>
              </button>
              <form className="nearby-manual-area-form" onSubmit={handleSubmitManualArea}>
                <input
                  type="text"
                  className="nearby-manual-area-input"
                  placeholder={tr('Hoặc nhập khu vực (VD: KTX Khu B ĐHQG)', 'Or enter an area (e.g. KTX Khu B ĐHQG)')}
                  aria-label={tr('Khu vực tìm kiếm', 'Search area')}
                  value={manualAreaQuery}
                  onChange={(e) => setManualAreaQuery(e.target.value)}
                />
                <button
                  type="submit"
                  className="nearby-manual-area-btn"
                  disabled={isGeocodingArea || !manualAreaQuery.trim()}
                >
                  {isGeocodingArea ? tr('Đang tìm...', 'Searching…') : applyAreaLabel}
                </button>
              </form>
              {error?.kind === 'area' && <div className="nearby-state-desc" role="alert">{errorMessage}</div>}
            </div>
          ) : loading ? (
            <>
              {[0, 1, 2, 3, 4].map((idx) => (
                <div key={idx} className="nearby-skeleton-card">
                  <div className="nearby-skeleton-line" style={{ width: `${76 - idx * 5}%` }} />
                  <div className="nearby-skeleton-line" style={{ width: '90%', height: 8 }} />
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 1 }}>
                    <div className="nearby-skeleton-line" style={{ width: '34%', height: 12 }} />
                    <div className="nearby-skeleton-line" style={{ width: '22%', height: 15, borderRadius: 999 }} />
                  </div>
                </div>
              ))}
            </>
          ) : errorMessage ? (
            <div className="nearby-state-box">
              <div className="nearby-state-icon is-error">
                <AlertCircle size={20} />
              </div>
              <div className="nearby-state-title">{tr('Chưa tải được địa điểm', 'Could not load places')}</div>
              <div className="nearby-state-desc" role="alert">{errorMessage}</div>
              <button
                type="button"
                className="nearby-primary-btn"
                onClick={() => requestLocationAndLoad(true)}
              >
                <RefreshCw size={13} />
                <span>{tr('Thử lại', 'Try again')}</span>
              </button>
            </div>
          ) : places.length === 0 ? (
            <div className="nearby-state-box">
              <div className="nearby-state-icon">
                <MapPin size={20} />
              </div>
              <div className="nearby-state-title">{tr('Chưa tìm thấy địa điểm trong bán kính gần', 'No places found nearby')}</div>
              <div className="nearby-state-desc">
                {tr('Mở trực tiếp Google Maps để xem thêm gợi ý xung quanh bạn.', 'Open Google Maps for more suggestions near you.')}
              </div>
              <button
                type="button"
                className="nearby-primary-btn"
                onClick={() => handleOpenPlace(fallbackGoogleSearchUrl)}
              >
                <ExternalLink size={13} />
                <span>{tr('Tìm trên Google Maps', 'Search on Google Maps')}</span>
              </button>
            </div>
          ) : (
            places.map((place, index) => {
              const placeKey = `${place.name}_${place.latitude}_${place.longitude}`;
              const isCardActive = hoveredItem?.key === placeKey;
              const visitCount = place.visitCount || 0;
              return (
                <div
                  key={placeKey}
                  className={`nearby-place-card ${isCardActive ? 'is-active-hover' : ''} ${visitCount > 0 ? 'is-frequent' : ''}`}
                  onClick={() => handleOpenPlace(place.googleMapsUrl)}
                  onMouseEnter={(e) => {
                    clearHoverCloseTimer();
                    setHoveredItem({
                      place,
                      key: placeKey,
                      rect: e.currentTarget.getBoundingClientRect(),
                    });
                  }}
                  onMouseLeave={() => scheduleHoverClose()}
                  title={tr(`Nhấn để xem "${place.name}" trên Google Maps`, `View "${place.name}" on Google Maps`)}
                >
                  <div className="nearby-place-top">
                    <span className={`nearby-rank-badge ${index < 3 ? 'is-top3' : ''}`}>
                      {index + 1}
                    </span>
                    <div className="nearby-place-name">{place.name}</div>
                  </div>

                  {place.address && (
                    <div className="nearby-place-address" title={place.address}>
                      <MapPin size={10} style={{ flexShrink: 0, opacity: 0.72 }} />
                      <span>{place.address}</span>
                    </div>
                  )}

                  <div className="nearby-place-bottom">
                    <div className="nearby-meta-left">
                      {typeof place.rating === 'number' && place.rating > 0 ? (
                        <span
                          className="nearby-rating-pill"
                          title={tr(`Đánh giá ${place.rating.toFixed(1)} sao trên Google Maps`, `Rated ${place.rating.toFixed(1)} stars on Google Maps`)}
                        >
                          <span>{isEnglish ? place.rating.toFixed(1) : place.rating.toFixed(1).replace('.', ',')}</span>
                          <Star size={9} fill="#F59E0B" color="#F59E0B" />
                          {typeof place.ratingCount === 'number' && place.ratingCount > 0 && (
                            <span className="nearby-rating-count">({formatCount(place.ratingCount)})</span>
                          )}
                        </span>
                      ) : (
                        <span className="nearby-category-pill">{isEnglish ? ENGLISH_PLACE_CATEGORIES.get(place.category) ?? place.category : place.category}</span>
                      )}

                      {visitCount > 0 && (
                        <span
                          className="nearby-frequent-pill"
                          title={tr(`Bạn đã chọn địa điểm này ${visitCount} lần trước đây`, `You previously selected this place ${formatCount(visitCount)} ${visitCount === 1 ? 'time' : 'times'}`)}
                        >
                          <Heart size={9} fill="currentColor" />
                          <span>{tr(`Hay đến (${visitCount})`, `Frequent (${formatCount(visitCount)})`)}</span>
                        </span>
                      )}

                      <span className="nearby-eta-text" title={tr('Thời gian di chuyển ước tính', 'Estimated travel time')}>
                        <Clock size={9} />
                        {tr(`~${place.estimatedMinutes}p`, `~${formatCount(place.estimatedMinutes)} min`)}
                      </span>
                    </div>

                    <button
                      type="button"
                      className="nearby-distance-pill"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOpenPlace(place.directionsUrl);
                      }}
                      title={tr(`Chỉ đường từ vị trí của bạn tới ${place.name} trên Google Maps`, `Directions to ${place.name} from your location on Google Maps`)}
                    >
                      <Navigation size={10} />
                      <span>{place.distanceLabel}</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Compact Footer */}
        <div className="nearby-popover-footer">
          <span className="nearby-footer-count">
            {places.length > 0
              ? `Top ${formatCount(places.length)} · ${result?.dataProvider || 'Google Maps'}`
              : 'Google Maps'}
          </span>
          <a
            href={fallbackGoogleSearchUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="nearby-open-gmaps-link"
            onClick={(e) => e.stopPropagation()}
          >
            <span>{tr('Mở Google Maps', 'Open Google Maps')}</span>
            <ExternalLink size={11} />
          </a>
        </div>
      </div>

      {/* Secondary Hover Sub-Float: Thêm địa điểm vào Ghi chú + Mở Maps / Chỉ đường */}
      {hoveredItem && subFloatStyle && (
        <div
          className="nearby-hover-subfloat"
          style={subFloatStyle}
          onMouseEnter={() => clearHoverCloseTimer()}
          onMouseLeave={() => scheduleHoverClose()}
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className="nearby-subfloat-name">{hoveredItem.place.name}</div>
          {hoveredItem.place.address && (
            <div className="nearby-subfloat-addr">{hoveredItem.place.address}</div>
          )}
          {(hoveredItem.place.visitCount ?? 0) > 0 && (
            <div className="nearby-subfloat-visit-hint">
              <Heart size={10} fill="currentColor" />
              <span>{tr(
                `Đã chọn ${hoveredItem.place.visitCount} lần cho hoạt động này`,
                `Selected ${formatCount(hoveredItem.place.visitCount ?? 0)} ${hoveredItem.place.visitCount === 1 ? 'time' : 'times'} for this activity`
              )}</span>
            </div>
          )}

          {onAddToNote && (
            <button
              type="button"
              className="nearby-add-note-btn"
              disabled={savingPlaceKey === hoveredItem.key}
              onClick={(e) => handleAddPlaceToNote(e, hoveredItem.place)}
            >
              <FilePlus2 size={13} />
              <span>{savingPlaceKey === hoveredItem.key ? tr('Đang thêm...', 'Adding…') : tr('Thêm vào ghi chú', 'Add to note')}</span>
            </button>
          )}

          <div className="nearby-subfloat-links">
            <button
              type="button"
              className="nearby-subfloat-link-btn"
              onClick={() => handleOpenPlace(hoveredItem.place.googleMapsUrl)}
              title={tr('Mở thông tin địa điểm trên Google Maps', 'View this place on Google Maps')}
            >
              <ExternalLink size={10} />
              <span>{tr('Xem Maps', 'View map')}</span>
            </button>
            <button
              type="button"
              className="nearby-subfloat-link-btn"
              onClick={() => handleOpenPlace(hoveredItem.place.directionsUrl)}
              title={tr('Chỉ đường từ vị trí hiện tại', 'Directions from your current location')}
            >
              <Navigation size={10} />
              <span>{tr('Chỉ đường', 'Directions')}</span>
            </button>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
}
