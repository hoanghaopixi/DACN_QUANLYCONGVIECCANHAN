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
import { useModalAnimation } from '../hooks/useModalAnimation';
import './NearbyPlacesPopover.css';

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
  const { shouldRender, isClosing } = useModalAnimation(isOpen, 170);
  const [cachedRect, setCachedRect] = useState<DOMRect | null>(anchorRect);
  useEffect(() => {
    if (anchorRect) setCachedRect(anchorRect);
  }, [anchorRect]);
  const effectiveRect = anchorRect || cachedRect;
  const [loading, setLoading] = useState(false);
  const [permissionState, setPermissionState] = useState<GeoPermissionState>('prompt');
  const [needsLocationPrompt, setNeedsLocationPrompt] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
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
      setErrorMessage(null);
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
        setErrorMessage(
          err?.response?.data?.message || 'Không thể tải danh sách địa điểm gần đây. Vui lòng thử lại.'
        );
      } finally {
        setLoading(false);
      }
    },
    [title, note, locationName, forceSearch]
  );

  const requestLocationAndLoad = useCallback(
    async (forceRefresh = false) => {
      setLoading(true);
      setErrorMessage(null);
      setNeedsLocationPrompt(false);

      try {
        const coords = await locationService.requestCurrentPosition(forceRefresh);
        setPermissionState('granted');
        await fetchPlacesWithCoords(coords.latitude, coords.longitude, coords.areaName);
      } catch (err: any) {
        setLoading(false);
        if (err instanceof LocationRequestError && err.reason === 'OS_OR_SYSTEM_DENIED') {
          setPermissionState('granted');
          setErrorMessage(
            'Trình duyệt đã cấp quyền, nhưng dịch vụ Vị trí trên Windows/thiết bị đang tắt. Hãy bật Vị trí trong Cài đặt hệ thống hoặc bấm icon bút bên trên để nhập khu vực.'
          );
        } else if (err instanceof LocationRequestError && (err.reason === 'INSECURE_CONTEXT' || err.reason === 'UNSUPPORTED')) {
          setPermissionState('unsupported');
          setErrorMessage(err.message);
        } else if (err?.message === 'PERMISSION_DENIED') {
          setPermissionState('denied');
          setNeedsLocationPrompt(true);
        } else {
          setErrorMessage(err?.message || 'Không thể xác định vị trí hiện tại.');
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
  }, [isOpen, loading, result, needsLocationPrompt, showManualAreaInput, measuredHeight]);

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
    setErrorMessage(null);
    try {
      const coords = await locationService.setManualArea(manualAreaQuery.trim());
      setShowManualAreaInput(false);
      setManualAreaQuery('');
      setNeedsLocationPrompt(false);
      await fetchPlacesWithCoords(coords.latitude, coords.longitude, coords.areaName);
    } catch (err: any) {
      setErrorMessage(
        err?.response?.data?.message || 'Không tìm thấy khu vực này. Hãy thử nhập tên phường/quận rõ hơn.'
      );
    } finally {
      setIsGeocodingArea(false);
    }
  };

  const fallbackGoogleSearchUrl =
    result?.googleMapsSearchUrl ||
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent((title || 'địa điểm') + ' gần đây')}`;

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
        aria-label="Địa điểm liên quan gần đây"
      >
        {/* Compact Single-Row Header */}
        <div className="nearby-popover-header">
          <div className="nearby-header-title">Địa điểm liên quan gần đây</div>
          <div className="nearby-header-actions">
            <button
              type="button"
              className={`nearby-icon-btn ${loading ? 'is-spinning' : ''}`}
              onClick={() => requestLocationAndLoad(true)}
              disabled={loading}
              title="Cập nhật lại vị trí GPS & tải lại danh sách"
              aria-label="Làm mới vị trí"
            >
              <RefreshCw size={13} />
            </button>
            <button
              type="button"
              className="nearby-icon-btn"
              onClick={onClose}
              title="Đóng"
              aria-label="Đóng"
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
              <span className="nearby-gps-text" title={areaName || 'Đang định vị GPS của bạn...'}>
                {areaName ? `Gần: ${areaName}` : 'Đang xác định vị trí...'}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              <button
                type="button"
                onClick={() => setShowManualAreaInput((v) => !v)}
                title="Đổi khu vực tìm kiếm thủ công"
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
                <span>Đổi vị trí</span>
              </button>
              <span className="nearby-sort-badge">Gần nhất ↑</span>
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
              placeholder="VD: KTX Khu B ĐHQG, Đông Hòa..."
              value={manualAreaQuery}
              onChange={(e) => setManualAreaQuery(e.target.value)}
              autoFocus
            />
            <button
              type="submit"
              className="nearby-manual-area-btn"
              disabled={isGeocodingArea || !manualAreaQuery.trim()}
            >
              {isGeocodingArea ? '...' : 'Tìm kiếm và áp dụng'}
            </button>
          </form>
        )}

        {/* Body */}
        <div
          className="nearby-popover-body"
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
                  ? 'Trình duyệt đang chặn quyền vị trí'
                  : 'Cấp quyền vị trí để tìm gần bạn nhất'}
              </div>
              <div className="nearby-state-desc">
                {permissionState === 'denied'
                  ? 'Bật Vị trí (Location) ở biểu tượng ổ khóa thanh địa chỉ rồi bấm Thử lại, hoặc nhập khu vực bên dưới.'
                  : 'Cần vị trí hiện tại để đo khoảng cách thực tế và sắp xếp 10 địa điểm gần nhất.'}
              </div>
              <button
                type="button"
                className="nearby-primary-btn"
                onClick={() => requestLocationAndLoad(true)}
              >
                <LocateFixed size={13} />
                <span>{permissionState === 'denied' ? 'Thử lấy lại vị trí' : 'Cho phép truy cập vị trí'}</span>
              </button>
              <form className="nearby-manual-area-form" onSubmit={handleSubmitManualArea}>
                <input
                  type="text"
                  className="nearby-manual-area-input"
                  placeholder="Hoặc nhập khu vực (VD: KTX Khu B ĐHQG)"
                  value={manualAreaQuery}
                  onChange={(e) => setManualAreaQuery(e.target.value)}
                />
                <button
                  type="submit"
                  className="nearby-manual-area-btn"
                  disabled={isGeocodingArea || !manualAreaQuery.trim()}
                >
                  {isGeocodingArea ? 'Đang tìm...' : 'Tìm kiếm và áp dụng'}
                </button>
              </form>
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
              <div className="nearby-state-title">Chưa tải được địa điểm</div>
              <div className="nearby-state-desc">{errorMessage}</div>
              <button
                type="button"
                className="nearby-primary-btn"
                onClick={() => requestLocationAndLoad(true)}
              >
                <RefreshCw size={13} />
                <span>Thử lại</span>
              </button>
            </div>
          ) : places.length === 0 ? (
            <div className="nearby-state-box">
              <div className="nearby-state-icon">
                <MapPin size={20} />
              </div>
              <div className="nearby-state-title">Chưa tìm thấy địa điểm trong bán kính gần</div>
              <div className="nearby-state-desc">
                Mở trực tiếp Google Maps để xem thêm gợi ý xung quanh bạn.
              </div>
              <button
                type="button"
                className="nearby-primary-btn"
                onClick={() => handleOpenPlace(fallbackGoogleSearchUrl)}
              >
                <ExternalLink size={13} />
                <span>Tìm trên Google Maps</span>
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
                  title={`Nhấn để xem "${place.name}" trên Google Maps`}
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
                          title={`Đánh giá ${place.rating.toFixed(1)} sao trên Google Maps`}
                        >
                          <span>{place.rating.toFixed(1).replace('.', ',')}</span>
                          <Star size={9} fill="#F59E0B" color="#F59E0B" />
                          {typeof place.ratingCount === 'number' && place.ratingCount > 0 && (
                            <span className="nearby-rating-count">({place.ratingCount})</span>
                          )}
                        </span>
                      ) : (
                        <span className="nearby-category-pill">{place.category}</span>
                      )}

                      {visitCount > 0 && (
                        <span
                          className="nearby-frequent-pill"
                          title={`Bạn đã chọn địa điểm này ${visitCount} lần trước đây`}
                        >
                          <Heart size={9} fill="currentColor" />
                          <span>Hay đến ({visitCount})</span>
                        </span>
                      )}

                      <span className="nearby-eta-text" title="Thời gian di chuyển ước tính">
                        <Clock size={9} />
                        ~{place.estimatedMinutes}p
                      </span>
                    </div>

                    <button
                      type="button"
                      className="nearby-distance-pill"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOpenPlace(place.directionsUrl);
                      }}
                      title={`Chỉ đường từ vị trí của bạn tới ${place.name} trên Google Maps`}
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
              ? `Top ${places.length} · ${result?.dataProvider || 'Google Maps'}`
              : 'Google Maps'}
          </span>
          <a
            href={fallbackGoogleSearchUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="nearby-open-gmaps-link"
            onClick={(e) => e.stopPropagation()}
          >
            <span>Mở Google Maps</span>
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
              <span>Đã chọn {hoveredItem.place.visitCount} lần cho hoạt động này</span>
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
              <span>{savingPlaceKey === hoveredItem.key ? 'Đang thêm...' : 'Thêm vào ghi chú'}</span>
            </button>
          )}

          <div className="nearby-subfloat-links">
            <button
              type="button"
              className="nearby-subfloat-link-btn"
              onClick={() => handleOpenPlace(hoveredItem.place.googleMapsUrl)}
              title="Mở thông tin địa điểm trên Google Maps"
            >
              <ExternalLink size={10} />
              <span>Xem Maps</span>
            </button>
            <button
              type="button"
              className="nearby-subfloat-link-btn"
              onClick={() => handleOpenPlace(hoveredItem.place.directionsUrl)}
              title="Chỉ đường từ vị trí hiện tại"
            >
              <Navigation size={10} />
              <span>Chỉ đường</span>
            </button>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
}
