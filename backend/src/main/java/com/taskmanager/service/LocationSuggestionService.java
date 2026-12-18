package com.taskmanager.service;

import com.taskmanager.dto.LocationDto.NearbyPlaceItem;
import com.taskmanager.dto.LocationDto.NearbySearchRequest;
import com.taskmanager.dto.LocationDto.NearbySearchResponse;
import com.taskmanager.dto.LocationDto.RecordPlaceVisitRequest;
import com.taskmanager.dto.LocationDto.RecordPlaceVisitResponse;
import com.taskmanager.dto.LocationDto.ReverseGeocodeResponse;
import com.taskmanager.entity.LichSuDiaDiem;
import com.taskmanager.repository.PlaceHistoryRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.reactive.function.client.WebClient;
import org.springframework.web.reactive.function.client.WebClientResponseException;
import org.springframework.web.util.UriComponentsBuilder;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

/**
 * Dịch vụ phân tích ngữ cảnh lịch trình và gợi ý 10 địa điểm thực tế gần nhất
 * sử dụng các REST API bản đồ mở miễn phí (ArcGIS World GeocodeService + Photon/OpenStreetMap)
 * và tạo liên kết điều hướng trực tiếp tới Google Maps (0đ chi phí, không dùng headless browser).
 */
@Slf4j
@Service
public class LocationSuggestionService {

    private static final String ARCGIS_FIND_URL =
            "https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates";
    private static final String ARCGIS_REVERSE_URL =
            "https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/reverseGeocode";
    private static final String PHOTON_API_URL = "https://photon.komoot.io/api/";
    private static final String NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search";
    private static final String NOMINATIM_REVERSE_URL = "https://nominatim.openstreetmap.org/reverse";
    private static final String BIGDATACLOUD_REVERSE_URL =
            "https://api.bigdatacloud.net/data/reverse-geocode-client";

    private static final double EARTH_RADIUS_METERS = 6_371_000.0;
    private static final double URBAN_ROAD_FACTOR = 1.25; // Hệ số quy đổi đường chim bay sang lộ trình đô thị VN
    private static final double MAX_RADIUS_METERS = 20_000.0; // Giới hạn 20 km quanh người dùng
    private static final long CACHE_TTL_MS = Duration.ofMinutes(10).toMillis();
    private static final long SERPER_CACHE_TTL_MS = Duration.ofMinutes(60).toMillis(); // Cache 60 phút để tiết kiệm tối đa credit Serper
    private static final int MAX_CACHE_SIZE = 200;

    @Value("${serper.api.key:}")
    private String serperApiKey;

    @Value("${serper.maps.url:https://google.serper.dev/maps}")
    private String serperMapsUrl;

    private static final Pattern COMBINING_MARKS = Pattern.compile("\\p{InCombiningDiacriticalMarks}+");
    private static final Pattern SPECIFIC_ADDRESS_PATTERN = Pattern.compile(
            "(?i)(?:\\b(?:tai|o tai|so|duong|phuong|quan|hem|ngo|tang|lau|toa nha|chung cu|ktx|ky tuc xa)\\s+\\S+"
                    + "|\\b\\d{1,4}[a-z]?/[\\da-z]+\\b"
                    + "|\\b(?:vincom|aeon|gigamall|landmark\\s*81|crescent\\s*mall|takashimaya|van hanh mall|emart|coopmart|lotte\\s*mart|big\\s*c|go!|phuc long|highlands|starbucks|the coffee house|katinat|cgv|bhd|galaxy\\s*cinema|beta\\s*cinema|long chau|pharmacity|an khang|30shine|fpt\\s*shop|the gioi di dong|bach hoa xanh|winmart|circle\\s*k|ministop|gs25)\\b)"
    );

    private record ActivityRule(
            String activityLabel,
            String iconKey,
            String searchKeyword,
            String arcgisCategory,
            List<String> singleLineQueries,
            String vietnameseTypeFallback,
            List<String> triggers
    ) {}

    private record CacheEntry<T>(T value, long expiresAtMs) {}

    private static final List<ActivityRule> ACTIVITY_RULES = List.of(
            new ActivityRule(
                    "Đánh bida", "billiards", "bida", "Billiards",
                    List.of("billiards", "bida"), "CLB Bida",
                    List.of("bida", "bi da", "bi-a", "billiard", "billiards", "pool", "carom", "danh bida", "choi bida")
            ),
            new ActivityRule(
                    "Uống trà sữa", "coffee", "trà sữa", "Coffee Shop",
                    List.of("trà sữa", "tea"), "Quán trà sữa",
                    List.of("tra sua", "milk tea", "matcha", "uong tra")
            ),
            new ActivityRule(
                    "Uống cà phê", "coffee", "quán cà phê", "Coffee Shop",
                    List.of("cafe", "cà phê"), "Quán cà phê",
                    List.of("ca phe", "cafe", "coffee", "cf", "caphe", "uong nuoc", "di nuoc")
            ),
            new ActivityRule(
                    "Ăn phở", "utensils", "quán phở", "Vietnamese Food",
                    List.of("phở", "quán phở"), "Quán phở",
                    List.of("an pho", "di an pho", "quan pho", "pho bo", "pho ga")
            ),
            new ActivityRule(
                    "Ăn bún / hủ tiếu", "utensils", "quán bún", "Vietnamese Food",
                    List.of("bún bò", "bún", "hủ tiếu"), "Quán ăn",
                    List.of("bun bo", "bun dau", "bun cha", "bun rieu", "bun thit nuong", "hu tieu", "mi quang", "an bun")
            ),
            new ActivityRule(
                    "Ăn lẩu / nướng", "utensils", "quán lẩu nướng", "Restaurant,Vietnamese Food",
                    List.of("lẩu", "nướng", "bbq"), "Quán lẩu nướng",
                    List.of("an lau", "di an lau", "an nuong", "bbq", "buffet", "lau nuong", "do nuong")
            ),
            new ActivityRule(
                    "Ăn hải sản / ốc", "utensils", "quán ốc hải sản", "Seafood,Vietnamese Food",
                    List.of("ốc", "hải sản"), "Quán hải sản",
                    List.of("an oc", "di an oc", "hai san", "quan oc")
            ),
            new ActivityRule(
                    "Ăn sushi / món Nhật - Hàn", "utensils", "nhà hàng nhật hàn", "Japanese Food,Korean Food,Restaurant",
                    List.of("sushi", "mì cay", "đồ hàn"), "Nhà hàng",
                    List.of("sushi", "ramen", "mi cay", "tokbokki", "mon nhat", "mon han", "do han", "do nhat")
            ),
            new ActivityRule(
                    "Ăn pizza / gà rán", "utensils", "pizza gà rán", "Fast Food,Pizza",
                    List.of("pizza", "gà rán"), "Đồ ăn nhanh",
                    List.of("pizza", "ga ran", "burger", "hamburger", "fast food", "do an nhanh")
            ),
            new ActivityRule(
                    "Ăn chay", "utensils", "quán chay", "Vegetarian Food,Vietnamese Food",
                    List.of("quán chay", "cơm chay"), "Quán chay",
                    List.of("an chay", "com chay", "quan chay", "do chay")
            ),
            new ActivityRule(
                    "Ăn uống", "utensils", "quán ăn", "Vietnamese Food,Restaurant",
                    List.of("quán ăn", "cơm", "nhà hàng"), "Quán ăn / Nhà hàng",
                    List.of("di an", "an sang", "an trua", "an toi", "an dem", "an vat", "an com", "com tam", "banh mi",
                            "banh xeo", "nha hang", "quan an", "lien hoan", "tat nien", "tiec", "an uong")
            ),
            new ActivityRule(
                    "Đi nhậu / Bar / Pub", "beer", "quán nhậu", "Bar or Pub,Nightlife",
                    List.of("quán nhậu", "bia", "pub"), "Quán nhậu / Pub",
                    List.of("di nhau", "uong bia", "quan nhau", "nhau", "pub", "cocktail", "di bar")
            ),
            new ActivityRule(
                    "Xem phim", "film", "rạp chiếu phim", "Cinema",
                    List.of("cinema", "rạp chiếu phim"), "Rạp chiếu phim",
                    List.of("xem phim", "rap phim", "chieu phim", "coi phim", "cinema", "movie")
            ),
            new ActivityRule(
                    "Hát karaoke", "music", "karaoke", "Karaoke",
                    List.of("karaoke"), "Karaoke",
                    List.of("karaoke", "di hat", "hat ho")
            ),
            new ActivityRule(
                    "Tập gym / Thể hình", "dumbbell", "phòng tập gym", "Fitness Center",
                    List.of("gym", "thể hình", "yoga"), "Phòng Gym / Yoga",
                    List.of("tap gym", "di gym", "phong gym", "tap ta", "the hinh", "yoga", "pilates", "fitness")
            ),
            new ActivityRule(
                    "Đá bóng / Cầu lông / Thể thao", "dumbbell", "sân thể thao", "Sports Center,Sports Field",
                    List.of("sân bóng", "cầu lông", "pickleball", "tennis"), "Sân thể thao",
                    List.of("da bong", "da banh", "san bong", "cau long", "danh cau", "tennis", "pickleball", "bong ro", "bong chuyen")
            ),
            new ActivityRule(
                    "Đi bơi", "waves", "hồ bơi", "Swimming Pool,Sports Center",
                    List.of("hồ bơi", "bể bơi"), "Hồ bơi",
                    List.of("di boi", "ho boi", "be boi", "boi loi")
            ),
            new ActivityRule(
                    "Mua thuốc", "pill", "nhà thuốc", "Pharmacy",
                    List.of("nhà thuốc", "thuốc tây"), "Nhà thuốc",
                    List.of("mua thuoc", "nha thuoc", "thuoc tay", "tiem thuoc")
            ),
            new ActivityRule(
                    "Khám răng / Nha khoa", "stethoscope", "nha khoa", "Dentist",
                    List.of("nha khoa"), "Nha khoa",
                    List.of("nha khoa", "kham rang", "nho rang", "lay cao rang", "nieng rang")
            ),
            new ActivityRule(
                    "Khám bệnh / Y tế", "stethoscope", "bệnh viện phòng khám", "Hospital,Medical Clinic",
                    List.of("phòng khám", "bệnh viện"), "Cơ sở y tế",
                    List.of("kham benh", "di kham", "benh vien", "phong kham", "bac si", "tiem ngua", "xet nghiem", "kham suc khoe")
            ),
            new ActivityRule(
                    "Cắt tóc / Làm đẹp", "scissors", "tiệm cắt tóc salon", "Beauty Salon,Hair Salon",
                    List.of("salon tóc", "cắt tóc", "barber", "spa"), "Tiệm tóc / Spa",
                    List.of("cat toc", "hot toc", "goi dau", "lam toc", "uon toc", "nhuom toc", "tiem toc", "barber", "spa", "massage", "lam nail", "lam mong")
            ),
            new ActivityRule(
                    "Đi siêu thị / Mua sắm", "shopping", "siêu thị", "Supermarket,Grocery,Shopping Center,Convenience Store",
                    List.of("siêu thị", "bách hóa", "trung tâm thương mại"), "Siêu thị / Mua sắm",
                    List.of("sieu thi", "di cho", "mua do", "mua sam", "shopping", "tap hoa", "bach hoa", "mua thuc an", "mua rau", "mua quan ao", "trung tam thuong mai", "mall")
            ),
            new ActivityRule(
                    "Đổ xăng", "fuel", "trạm xăng", "Gas Station",
                    List.of("cây xăng", "petrolimex", "trạm xăng"), "Trạm xăng",
                    List.of("do xang", "cay xang", "tram xang")
            ),
            new ActivityRule(
                    "Sửa xe / Rửa xe", "wrench", "sửa xe rửa xe", "Auto Repair,Car Wash",
                    List.of("sửa xe", "rửa xe"), "Sửa / Rửa xe",
                    List.of("sua xe", "rua xe", "thay nhot", "bao duong xe", "va xe")
            ),
            new ActivityRule(
                    "Công viên / Chạy bộ", "trees", "công viên", "Park",
                    List.of("công viên"), "Công viên",
                    List.of("cong vien", "chay bo", "di dao", "hong gio", "picnic")
            ),
            new ActivityRule(
                    "Ngân hàng / ATM", "landmark", "ngân hàng ATM", "Bank,ATM",
                    List.of("ngân hàng", "atm"), "Ngân hàng / ATM",
                    List.of("ngan hang", "rut tien", "nop tien", "ra cay atm", "atm", "lam the")
            ),
            new ActivityRule(
                    "Bưu điện / Gửi hàng", "package", "bưu cục gửi hàng", "Post Office",
                    List.of("bưu điện", "bưu cục", "viettel post"), "Bưu điện / Gửi hàng",
                    List.of("buu dien", "buu cuc", "gui hang", "gui buu pham", "ship hang")
            ),
            new ActivityRule(
                    "Nhà sách / Thư viện / In ấn", "book", "nhà sách", "Bookstore,Library",
                    List.of("nhà sách", "thư viện", "photocopy"), "Nhà sách / Thư viện",
                    List.of("nha sach", "mua sach", "van phong pham", "thu vien", "in tai lieu", "photocopy", "di photo", "in an")
            ),
            new ActivityRule(
                    "Giặt ủi", "shirt", "tiệm giặt ủi", "Laundry",
                    List.of("giặt ủi", "giặt sấy"), "Giặt ủi",
                    List.of("giat do", "giat ui", "tiem giat", "giat say")
            )
    );

    private final WebClient webClient;
    private final JsonMapper jsonMapper;
    private final PlaceHistoryRepository placeHistoryRepository;
    private final Map<String, CacheEntry<NearbySearchResponse>> searchCache = new ConcurrentHashMap<>();
    private final Map<String, CacheEntry<ReverseGeocodeResponse>> reverseCache = new ConcurrentHashMap<>();

    public LocationSuggestionService(
            WebClient.Builder webClientBuilder,
            JsonMapper jsonMapper,
            PlaceHistoryRepository placeHistoryRepository) {
        this.webClient = webClientBuilder.build();
        this.jsonMapper = jsonMapper;
        this.placeHistoryRepository = placeHistoryRepository;
    }

    public NearbySearchResponse searchNearbyPlaces(Long userId, NearbySearchRequest request) {
        String title = request != null && request.getTitle() != null ? request.getTitle().trim() : "";
        String note = request != null && request.getNote() != null ? request.getNote().trim() : "";
        String locationName = request != null && request.getLocationName() != null ? request.getLocationName().trim() : "";
        boolean forceSearch = request != null && Boolean.TRUE.equals(request.getForceSearch());
        int limit = request != null && request.getLimit() != null
                ? Math.max(1, Math.min(10, request.getLimit()))
                : 10;

        boolean hasSpecific = !locationName.isBlank() || hasSpecificAddressInText(title + " " + note);
        Optional<ActivityRule> matchedRuleOpt = detectActivityRule(title, note);

        if (matchedRuleOpt.isEmpty() && !forceSearch) {
            return NearbySearchResponse.builder()
                    .eligible(false)
                    .hasSpecificLocation(hasSpecific)
                    .totalFound(0)
                    .places(List.of())
                    .build();
        }

        ActivityRule rule = matchedRuleOpt.orElseGet(() -> buildGenericRule(title));
        boolean eligible = forceSearch || !hasSpecific;

        Double lat = request != null ? request.getLatitude() : null;
        Double lng = request != null ? request.getLongitude() : null;

        String googleSearchUrl = buildGoogleMapsSearchUrl(rule.searchKeyword() + " gần đây", lat, lng);

        if (lat == null || lng == null || !isValidCoordinate(lat, lng)) {
            return NearbySearchResponse.builder()
                    .eligible(eligible)
                    .hasSpecificLocation(hasSpecific)
                    .detectedActivity(rule.activityLabel())
                    .activityIcon(rule.iconKey())
                    .searchKeyword(rule.searchKeyword())
                    .googleMapsSearchUrl(googleSearchUrl)
                    .totalFound(0)
                    .places(List.of())
                    .build();
        }

        // Check in-memory TTL cache (quantized to ~110m grid)
        String cacheKey = String.format(Locale.ROOT, "%s|%s|%.3f|%.3f|%d",
                rule.searchKeyword(), rule.arcgisCategory(), lat, lng, limit);
        CacheEntry<NearbySearchResponse> cached = searchCache.get(cacheKey);
        if (cached != null && cached.expiresAtMs() > System.currentTimeMillis()) {
            NearbySearchResponse base = cached.value();
            List<NearbyPlaceItem> personalized = applyFrequencyPersonalization(
                    userId, rule.searchKeyword(), rule.vietnameseTypeFallback(), base.getPlaces(), lat, lng, limit);
            return NearbySearchResponse.builder()
                    .eligible(eligible)
                    .hasSpecificLocation(hasSpecific)
                    .detectedActivity(base.getDetectedActivity())
                    .activityIcon(base.getActivityIcon())
                    .searchKeyword(base.getSearchKeyword())
                    .userAreaName(base.getUserAreaName())
                    .dataProvider(base.getDataProvider())
                    .googleMapsSearchUrl(base.getGoogleMapsSearchUrl())
                    .totalFound(personalized.size())
                    .places(personalized)
                    .build();
        }

        ReverseGeocodeResponse areaInfo = reverseGeocode(lat, lng);
        String userAreaName = areaInfo != null ? areaInfo.getAreaName() : null;

        List<NearbyPlaceItem> rawCandidates = new ArrayList<>();
        String dataProvider = "ArcGIS / OpenStreetMap";
        boolean usedSerper = false;

        // TẦNG 1 (Ưu tiên): Dữ liệu Google Maps thật 100% qua Serper.dev (có đánh giá sao ★, số review, placeId)
        if (isSerperConfigured()) {
            List<NearbyPlaceItem> serperItems = fetchFromSerperGoogleMaps(rule.searchKeyword(), lat, lng, rule.vietnameseTypeFallback());
            if (!serperItems.isEmpty()) {
                rawCandidates.addAll(serperItems);
                dataProvider = "Google Maps";
                usedSerper = true;
            }
        }

        // TẦNG 2 (Fallback 0đ không cần key): ArcGIS World GeocodeService + Photon / OpenStreetMap
        if (rawCandidates.isEmpty()) {
            if (rule.arcgisCategory() != null && !rule.arcgisCategory().isBlank()) {
                rawCandidates.addAll(fetchFromArcGis(null, rule.arcgisCategory(), lat, lng, rule.vietnameseTypeFallback()));
            }
            if (rawCandidates.size() < 12 && rule.singleLineQueries() != null) {
                for (String q : rule.singleLineQueries()) {
                    if (rawCandidates.size() >= 18) break;
                    rawCandidates.addAll(fetchFromArcGis(q, "POI", lat, lng, rule.vietnameseTypeFallback()));
                }
            }
            if (rawCandidates.size() < 10) {
                rawCandidates.addAll(fetchFromPhoton(rule.searchKeyword(), lat, lng, rule.vietnameseTypeFallback()));
            }
            if (rawCandidates.size() < 6) {
                rawCandidates.addAll(fetchFromNominatim(rule.searchKeyword(), lat, lng, rule.vietnameseTypeFallback()));
            }
        }

        // Lọc bán kính <= 20km, khử trùng lặp, sắp xếp tăng dần theo khoảng cách từ vị trí hiện tại
        List<NearbyPlaceItem> sortedBasePlaces = deduplicateAndSort(rawCandidates, lat, lng, Math.max(limit, 15));

        NearbySearchResponse cacheableResponse = NearbySearchResponse.builder()
                .eligible(eligible)
                .hasSpecificLocation(hasSpecific)
                .detectedActivity(rule.activityLabel())
                .activityIcon(rule.iconKey())
                .searchKeyword(rule.searchKeyword())
                .userAreaName(userAreaName)
                .dataProvider(dataProvider)
                .googleMapsSearchUrl(googleSearchUrl)
                .totalFound(sortedBasePlaces.size())
                .places(sortedBasePlaces)
                .build();

        if (!sortedBasePlaces.isEmpty()) {
            if (searchCache.size() >= MAX_CACHE_SIZE) {
                searchCache.clear();
            }
            long ttl = usedSerper ? SERPER_CACHE_TTL_MS : CACHE_TTL_MS;
            searchCache.put(cacheKey, new CacheEntry<>(cacheableResponse, System.currentTimeMillis() + ttl));
        }

        // Cá nhân hóa theo tần suất ghé thăm của người dùng trong bảng lichsudiadiem
        List<NearbyPlaceItem> personalized = applyFrequencyPersonalization(
                userId, rule.searchKeyword(), rule.vietnameseTypeFallback(), sortedBasePlaces, lat, lng, limit);

        return NearbySearchResponse.builder()
                .eligible(eligible)
                .hasSpecificLocation(hasSpecific)
                .detectedActivity(rule.activityLabel())
                .activityIcon(rule.iconKey())
                .searchKeyword(rule.searchKeyword())
                .userAreaName(userAreaName)
                .dataProvider(dataProvider)
                .googleMapsSearchUrl(googleSearchUrl)
                .totalFound(personalized.size())
                .places(personalized)
                .build();
    }

    /**
     * Ghi nhận hoặc tăng tần suất (SoLanChon) mỗi khi người dùng thêm địa điểm vào Ghi chú lịch trình.
     */
    @Transactional
    public RecordPlaceVisitResponse recordPlaceVisit(Long userId, RecordPlaceVisitRequest request) {
        if (request == null || request.getPlaceName() == null || request.getPlaceName().isBlank()) {
            throw new IllegalArgumentException("Tên địa điểm không được để trống.");
        }

        String activityKey = (request.getActivityKey() != null && !request.getActivityKey().isBlank())
                ? request.getActivityKey().trim().toLowerCase(Locale.ROOT)
                : detectActivityRule(
                        request.getTaskTitle() != null ? request.getTaskTitle() : "",
                        request.getTaskNote() != null ? request.getTaskNote() : ""
                  ).map(ActivityRule::searchKeyword).orElse("khac").toLowerCase(Locale.ROOT);

        List<LichSuDiaDiem> existingList =
                placeHistoryRepository.findByUserIdAndActivityKeyOrderByVisitCountDescLastSelectedAtDesc(userId, activityKey);

        String normTargetName = normalizeVietnamese(request.getPlaceName());
        LichSuDiaDiem matched = null;
        for (LichSuDiaDiem h : existingList) {
            boolean samePlaceId = request.getPlaceId() != null && !request.getPlaceId().isBlank()
                    && request.getPlaceId().equals(h.getPlaceId());
            boolean sameCid = request.getCid() != null && !request.getCid().isBlank()
                    && request.getCid().equals(h.getCid());
            boolean sameName = normTargetName.equals(normalizeVietnamese(h.getPlaceName()));
            if (samePlaceId || sameCid || sameName) {
                matched = h;
                break;
            }
        }

        OffsetDateTime now = OffsetDateTime.now();
        LichSuDiaDiem saved;
        if (matched != null) {
            matched.setVisitCount((matched.getVisitCount() != null ? matched.getVisitCount() : 0) + 1);
            matched.setLastSelectedAt(now);
            matched.setUpdatedAt(now);
            if (request.getAddress() != null && !request.getAddress().isBlank()) matched.setAddress(request.getAddress().trim());
            if (request.getLatitude() != null) matched.setLatitude(request.getLatitude());
            if (request.getLongitude() != null) matched.setLongitude(request.getLongitude());
            if (request.getRating() != null) matched.setRating(request.getRating());
            if (request.getRatingCount() != null) matched.setRatingCount(request.getRatingCount());
            if (request.getMapUrl() != null && !request.getMapUrl().isBlank()) matched.setMapUrl(request.getMapUrl().trim());
            if (request.getPlaceId() != null && !request.getPlaceId().isBlank()) matched.setPlaceId(request.getPlaceId().trim());
            if (request.getCid() != null && !request.getCid().isBlank()) matched.setCid(request.getCid().trim());
            saved = placeHistoryRepository.save(matched);
        } else {
            LichSuDiaDiem created = LichSuDiaDiem.builder()
                    .userId(userId)
                    .activityKey(activityKey)
                    .placeName(request.getPlaceName().trim())
                    .address(request.getAddress() != null ? request.getAddress().trim() : null)
                    .placeId(request.getPlaceId() != null && !request.getPlaceId().isBlank() ? request.getPlaceId().trim() : null)
                    .cid(request.getCid() != null && !request.getCid().isBlank() ? request.getCid().trim() : null)
                    .latitude(request.getLatitude())
                    .longitude(request.getLongitude())
                    .rating(request.getRating())
                    .ratingCount(request.getRatingCount())
                    .mapUrl(request.getMapUrl() != null && !request.getMapUrl().isBlank() ? request.getMapUrl().trim() : null)
                    .visitCount(1)
                    .lastSelectedAt(now)
                    .createdAt(now)
                    .updatedAt(now)
                    .build();
            saved = placeHistoryRepository.save(created);
        }

        return RecordPlaceVisitResponse.builder()
                .id(saved.getId())
                .activityKey(saved.getActivityKey())
                .placeName(saved.getPlaceName())
                .visitCount(saved.getVisitCount())
                .message("Đã ghi nhận địa điểm quen thuộc (" + saved.getVisitCount() + " lần).")
                .build();
    }

    /**
     * Kết hợp lịch sử tần suất ghé thăm (lichsudiadiem) để đẩy các địa điểm quen thuộc lên đầu danh sách gợi ý,
     * các địa điểm còn lại sắp xếp tăng dần theo khoảng cách từ vị trí hiện tại.
     */
    private List<NearbyPlaceItem> applyFrequencyPersonalization(
            Long userId,
            String activityKeyword,
            String fallbackType,
            List<NearbyPlaceItem> basePlaces,
            double userLat,
            double userLng,
            int limit) {
        if (userId == null || basePlaces == null) {
            return basePlaces != null ? basePlaces.subList(0, Math.min(limit, basePlaces.size())) : List.of();
        }

        String normalizedKey = activityKeyword != null ? activityKeyword.trim().toLowerCase(Locale.ROOT) : "";
        List<LichSuDiaDiem> history = normalizedKey.isBlank()
                ? List.of()
                : placeHistoryRepository.findByUserIdAndActivityKeyOrderByVisitCountDescLastSelectedAtDesc(userId, normalizedKey);

        List<NearbyPlaceItem> merged = new ArrayList<>();
        Set<Long> matchedHistoryIds = new HashSet<>();

        for (NearbyPlaceItem item : basePlaces) {
            LichSuDiaDiem match = findMatchingHistory(history, item);
            int visits = match != null && match.getVisitCount() != null ? match.getVisitCount() : 0;
            if (match != null && match.getId() != null) {
                matchedHistoryIds.add(match.getId());
            }
            merged.add(NearbyPlaceItem.builder()
                    .name(item.getName())
                    .address(item.getAddress())
                    .category(item.getCategory())
                    .latitude(item.getLatitude())
                    .longitude(item.getLongitude())
                    .distanceMeters(item.getDistanceMeters())
                    .distanceKm(item.getDistanceKm())
                    .distanceLabel(item.getDistanceLabel())
                    .estimatedMinutes(item.getEstimatedMinutes())
                    .rating(item.getRating())
                    .ratingCount(item.getRatingCount())
                    .placeId(item.getPlaceId())
                    .cid(item.getCid())
                    .phone(item.getPhone())
                    .googleMapsUrl(item.getGoogleMapsUrl())
                    .directionsUrl(item.getDirectionsUrl())
                    .source(item.getSource())
                    .visitCount(visits)
                    .isFrequentPlace(visits > 0)
                    .build());
        }

        // Bổ sung các địa điểm người dùng từng ghé trong bán kính <= 20km dù không nằm trong top trang 1
        for (LichSuDiaDiem h : history) {
            if (h.getId() != null && matchedHistoryIds.contains(h.getId())) continue;
            if (h.getLatitude() == null || h.getLongitude() == null) continue;
            double dist = haversineMeters(userLat, userLng, h.getLatitude(), h.getLongitude()) * URBAN_ROAD_FACTOR;
            if (dist > MAX_RADIUS_METERS) continue;

            NearbyPlaceItem fromHist = buildPlaceItem(
                    h.getPlaceName(),
                    h.getAddress() != null ? h.getAddress() : "",
                    fallbackType,
                    h.getLatitude(),
                    h.getLongitude(),
                    userLat,
                    userLng,
                    null,
                    h.getRating(),
                    h.getRatingCount(),
                    h.getPlaceId(),
                    h.getCid(),
                    "Quen thuộc"
            );
            int visits = h.getVisitCount() != null ? h.getVisitCount() : 1;
            fromHist.setVisitCount(visits);
            fromHist.setIsFrequentPlace(true);
            merged.add(fromHist);
        }

        // Sắp xếp thông minh: Địa điểm hay đến (visitCount > 0) lên trước theo tần suất giảm dần,
        // sau đó sắp xếp theo khoảng cách gần nhất tăng dần
        merged.sort((a, b) -> {
            int va = a.getVisitCount() != null ? a.getVisitCount() : 0;
            int vb = b.getVisitCount() != null ? b.getVisitCount() : 0;
            if (va != vb) return Integer.compare(vb, va);
            int da = a.getDistanceMeters() != null ? a.getDistanceMeters() : Integer.MAX_VALUE;
            int db = b.getDistanceMeters() != null ? b.getDistanceMeters() : Integer.MAX_VALUE;
            return Integer.compare(da, db);
        });

        return merged.size() > limit ? merged.subList(0, limit) : merged;
    }

    private LichSuDiaDiem findMatchingHistory(List<LichSuDiaDiem> history, NearbyPlaceItem item) {
        if (history == null || history.isEmpty() || item == null) return null;
        String normItem = normalizeVietnamese(item.getName());
        for (LichSuDiaDiem h : history) {
            if (item.getPlaceId() != null && !item.getPlaceId().isBlank() && item.getPlaceId().equals(h.getPlaceId())) {
                return h;
            }
            if (item.getCid() != null && !item.getCid().isBlank() && item.getCid().equals(h.getCid())) {
                return h;
            }
            if (normItem.equals(normalizeVietnamese(h.getPlaceName()))) {
                return h;
            }
            if (item.getLatitude() != null && item.getLongitude() != null
                    && h.getLatitude() != null && h.getLongitude() != null
                    && haversineMeters(item.getLatitude(), item.getLongitude(), h.getLatitude(), h.getLongitude()) < 60.0) {
                return h;
            }
        }
        return null;
    }

    public boolean isSerperConfigured() {
        return serperApiKey != null && serperApiKey.trim().length() >= 16;
    }

    /**
     * Tầng 1: Gọi Serper.dev Google Maps API (POST https://google.serper.dev/maps)
     * Trả về danh sách địa điểm Google Maps thực tế kèm điểm đánh giá sao, số lượt review và placeId.
     */
    private List<NearbyPlaceItem> fetchFromSerperGoogleMaps(
            String keyword, double userLat, double userLng, String fallbackType) {
        List<NearbyPlaceItem> items = new ArrayList<>();
        try {
            Map<String, Object> bodyMap = new LinkedHashMap<>();
            bodyMap.put("q", keyword);
            bodyMap.put("ll", String.format(Locale.ROOT, "@%.6f,%.6f,15z", userLat, userLng));
            bodyMap.put("hl", "vi");
            bodyMap.put("gl", "vn");
            bodyMap.put("page", 1);

            String responseBody = webClient.post()
                    .uri(serperMapsUrl)
                    .header("X-API-KEY", serperApiKey.trim())
                    .contentType(MediaType.APPLICATION_JSON)
                    .bodyValue(bodyMap)
                    .retrieve()
                    .bodyToMono(String.class)
                    .timeout(Duration.ofSeconds(8))
                    .block();

            if (responseBody == null || responseBody.isBlank()) return items;

            JsonNode root = jsonMapper.readTree(responseBody);
            JsonNode places = root.path("places");
            if (!places.isArray()) return items;

            for (JsonNode p : places) {
                String name = textOrEmpty(p.path("title"));
                if (name.isBlank()) continue;

                double pLat = p.path("latitude").asDouble(Double.NaN);
                double pLng = p.path("longitude").asDouble(Double.NaN);
                if (Double.isNaN(pLat) || Double.isNaN(pLng) || !isValidCoordinate(pLat, pLng)) continue;

                String address = cleanVietnameseAddress(textOrEmpty(p.path("address")));
                String rawType = textOrEmpty(p.path("type"));
                String phone = textOrEmpty(p.path("phoneNumber"));
                String placeId = textOrEmpty(p.path("placeId"));
                String cid = textOrEmpty(p.path("cid"));

                Double rating = (!p.path("rating").isMissingNode() && !p.path("rating").isNull() && p.path("rating").isNumber())
                        ? Math.round(p.path("rating").asDouble() * 10.0) / 10.0
                        : null;
                Integer ratingCount = (!p.path("ratingCount").isMissingNode() && !p.path("ratingCount").isNull() && p.path("ratingCount").isNumber())
                        ? p.path("ratingCount").asInt()
                        : null;

                items.add(buildPlaceItem(
                        name,
                        address,
                        !rawType.isBlank() ? rawType : fallbackType,
                        pLat,
                        pLng,
                        userLat,
                        userLng,
                        phone,
                        rating,
                        ratingCount,
                        placeId,
                        cid,
                        "Google Maps"
                ));
            }
            log.info("Serper Google Maps tra ve {} dia diem cho '{}' quanh ({}, {}).",
                    items.size(), keyword, String.format(Locale.ROOT, "%.4f", userLat), String.format(Locale.ROOT, "%.4f", userLng));
        } catch (WebClientResponseException e) {
            log.warn("Serper Google Maps tra ve HTTP {} ({}). Tu dong chuyen sang tang du phong ArcGIS/OSM.",
                    e.getStatusCode().value(), e.getResponseBodyAsString());
        } catch (Exception e) {
            log.warn("Khong the goi Serper Google Maps ({}). Tu dong chuyen sang tang du phong ArcGIS/OSM.", e.getMessage());
        }
        return items;
    }

    /**
     * Quy đổi tên khu vực/địa chỉ nhập tay sang tọa độ GPS (dự phòng khi Windows/trình duyệt khóa GPS).
     */
    public ReverseGeocodeResponse geocodeArea(String query) {
        if (query == null || query.isBlank()) {
            throw new IllegalArgumentException("Vui lòng nhập tên khu vực hoặc địa chỉ cần định vị.");
        }
        try {
            URI uri = UriComponentsBuilder.fromUriString(ARCGIS_FIND_URL)
                    .queryParam("SingleLine", query.trim())
                    .queryParam("sourceCountry", "VNM")
                    .queryParam("maxLocations", 1)
                    .queryParam("outFields", "Match_addr,PlaceName,Place_addr")
                    .queryParam("langCode", "vi")
                    .queryParam("f", "json")
                    .encode()
                    .build()
                    .toUri();

            String body = webClient.get()
                    .uri(uri)
                    .header("User-Agent", "SmartTaskAI/1.0")
                    .retrieve()
                    .bodyToMono(String.class)
                    .timeout(Duration.ofSeconds(6))
                    .block();

            if (body != null && !body.isBlank()) {
                JsonNode candidates = jsonMapper.readTree(body).path("candidates");
                if (candidates.isArray() && !candidates.isEmpty()) {
                    JsonNode first = candidates.get(0);
                    double lng = first.path("location").path("x").asDouble(Double.NaN);
                    double lat = first.path("location").path("y").asDouble(Double.NaN);
                    if (!Double.isNaN(lat) && !Double.isNaN(lng) && isValidCoordinate(lat, lng)) {
                        String placeName = cleanVietnameseAddress(textOrEmpty(first.path("attributes").path("PlaceName")));
                        String matchAddr = cleanVietnameseAddress(textOrEmpty(first.path("address")));
                        ReverseGeocodeResponse rev = reverseGeocode(lat, lng);
                        String revArea = (rev != null && rev.getAreaName() != null) ? rev.getAreaName().trim() : "";
                        String displayArea;
                        if (!placeName.isBlank() && !revArea.isBlank() && !revArea.toLowerCase(Locale.ROOT).contains(placeName.toLowerCase(Locale.ROOT))) {
                            displayArea = placeName + ", " + revArea;
                        } else if (!matchAddr.isBlank()) {
                            displayArea = shortenVietnameseDisplayArea(matchAddr);
                        } else if (!revArea.isBlank()) {
                            displayArea = revArea;
                        } else {
                            displayArea = query.trim();
                        }
                        return ReverseGeocodeResponse.builder()
                                .latitude(lat)
                                .longitude(lng)
                                .areaName(displayArea)
                                .fullAddress(!matchAddr.isBlank() ? matchAddr : (rev != null ? rev.getFullAddress() : displayArea))
                                .build();
                    }
                }
            }
        } catch (Exception e) {
            log.warn("Loi geocode ArcGIS khu vuc '{}': {}", query, e.getMessage());
        }

        // Tầng dự phòng: Nominatim OpenStreetMap Search (hỗ trợ tốt tên viết tắt / không dấu ở Việt Nam như "KTX Khu B DHQG")
        try {
            URI nomUri = UriComponentsBuilder.fromUriString(NOMINATIM_SEARCH_URL)
                    .queryParam("format", "jsonv2")
                    .queryParam("countrycodes", "vn")
                    .queryParam("limit", 1)
                    .queryParam("accept-language", "vi")
                    .queryParam("q", query.trim())
                    .encode()
                    .build()
                    .toUri();

            String nomBody = webClient.get()
                    .uri(nomUri)
                    .header("User-Agent", "SmartTaskAI/1.0")
                    .retrieve()
                    .bodyToMono(String.class)
                    .timeout(Duration.ofSeconds(5))
                    .block();

            if (nomBody != null && !nomBody.isBlank()) {
                JsonNode arr = jsonMapper.readTree(nomBody);
                if (arr.isArray() && !arr.isEmpty()) {
                    JsonNode first = arr.get(0);
                    double lat = Double.parseDouble(textOrEmpty(first.path("lat")));
                    double lng = Double.parseDouble(textOrEmpty(first.path("lon")));
                    if (isValidCoordinate(lat, lng)) {
                        String fullDisplay = cleanVietnameseAddress(textOrEmpty(first.path("display_name")));
                        String name = cleanVietnameseAddress(textOrEmpty(first.path("name")));
                        ReverseGeocodeResponse rev = reverseGeocode(lat, lng);
                        String revArea = (rev != null && rev.getAreaName() != null) ? rev.getAreaName().trim() : "";
                        String displayArea;
                        if (!name.isBlank() && !revArea.isBlank() && !revArea.toLowerCase(Locale.ROOT).contains(name.toLowerCase(Locale.ROOT))) {
                            displayArea = name + ", " + revArea;
                        } else if (!revArea.isBlank()) {
                            displayArea = revArea;
                        } else {
                            displayArea = shortenVietnameseDisplayArea(fullDisplay);
                        }
                        return ReverseGeocodeResponse.builder()
                                .latitude(lat)
                                .longitude(lng)
                                .areaName(!displayArea.isBlank() ? displayArea : query.trim())
                                .fullAddress(!fullDisplay.isBlank() ? fullDisplay : displayArea)
                                .build();
                    }
                }
            }
        } catch (Exception e) {
            log.warn("Loi geocode Nominatim khu vuc '{}': {}", query, e.getMessage());
        }

        throw new IllegalArgumentException("Không tìm thấy tọa độ cho khu vực \"" + query.trim() + "\". Hãy thử nhập rõ tên phường/quận/thành phố.");
    }

    public ReverseGeocodeResponse reverseGeocode(Double lat, Double lng) {
        if (lat == null || lng == null || !isValidCoordinate(lat, lng)) {
            return ReverseGeocodeResponse.builder()
                    .latitude(lat)
                    .longitude(lng)
                    .areaName("")
                    .fullAddress("")
                    .build();
        }

        String key = String.format(Locale.ROOT, "%.4f|%.4f", lat, lng);
        CacheEntry<ReverseGeocodeResponse> cached = reverseCache.get(key);
        if (cached != null && cached.expiresAtMs() > System.currentTimeMillis()) {
            return cached.value();
        }

        // Tầng 1: Nominatim OpenStreetMap tiếng Việt (chi tiết phường/xã, đường, quận/thành phố thực tế)
        ReverseGeocodeResponse resolved = tryReverseNominatim(lat, lng);

        // Tầng 2: ArcGIS World GeocodeService (đã sửa encode chuẩn cho dấu phẩy tọa độ)
        if (resolved == null || resolved.getAreaName() == null || resolved.getAreaName().isBlank()) {
            resolved = tryReverseArcGis(lat, lng);
        }

        // Tầng 3: BigDataCloud Reverse Geocode tiếng Việt
        if (resolved == null || resolved.getAreaName() == null || resolved.getAreaName().isBlank()) {
            resolved = tryReverseBigDataCloud(lat, lng);
        }

        if (resolved != null && resolved.getAreaName() != null && !resolved.getAreaName().isBlank()) {
            if (reverseCache.size() >= MAX_CACHE_SIZE) {
                reverseCache.clear();
            }
            reverseCache.put(key, new CacheEntry<>(resolved, System.currentTimeMillis() + CACHE_TTL_MS * 3));
            return resolved;
        }

        // Ngoại tuyến hoàn toàn: trả tọa độ thực, tuyệt đối không trả tên giả.
        String coordLabel = String.format(Locale.ROOT, "%.4f, %.4f", lat, lng);
        return ReverseGeocodeResponse.builder()
                .latitude(lat)
                .longitude(lng)
                .areaName(coordLabel)
                .fullAddress(coordLabel)
                .build();
    }

    public ReverseGeocodeResponse networkLocate() {
        try {
            URI uri = UriComponentsBuilder.fromUriString(BIGDATACLOUD_REVERSE_URL)
                    .queryParam("localityLanguage", "vi")
                    .encode()
                    .build()
                    .toUri();

            String body = webClient.get()
                    .uri(uri)
                    .header("User-Agent", "SmartTaskAI/1.0")
                    .retrieve()
                    .bodyToMono(String.class)
                    .timeout(Duration.ofSeconds(5))
                    .block();

            if (body != null && !body.isBlank()) {
                JsonNode root = jsonMapper.readTree(body);
                double lat = root.path("latitude").asDouble(Double.NaN);
                double lng = root.path("longitude").asDouble(Double.NaN);
                if (!Double.isNaN(lat) && !Double.isNaN(lng) && isValidCoordinate(lat, lng)) {
                    String bdcArea = extractBigDataCloudArea(root);
                    ReverseGeocodeResponse precise = reverseGeocode(lat, lng);
                    String areaName = !bdcArea.isBlank()
                            ? bdcArea
                            : (precise.getAreaName() != null ? precise.getAreaName() : "");
                    String fullAddr = (precise.getFullAddress() != null && !precise.getFullAddress().isBlank())
                            ? precise.getFullAddress()
                            : areaName;
                    return ReverseGeocodeResponse.builder()
                            .latitude(lat)
                            .longitude(lng)
                            .areaName(areaName)
                            .fullAddress(fullAddr)
                            .build();
                }
            }
        } catch (Exception e) {
            log.debug("Network geolocation khong kha dung tam thoi: {}", e.getMessage());
        }
        throw new IllegalArgumentException("Không thể xác định vị trí mạng hiện tại. Vui lòng nhập khu vực thủ công.");
    }

    private ReverseGeocodeResponse tryReverseNominatim(double lat, double lng) {
        try {
            URI uri = UriComponentsBuilder.fromUriString(NOMINATIM_REVERSE_URL)
                    .queryParam("format", "jsonv2")
                    .queryParam("lat", String.format(Locale.ROOT, "%.6f", lat))
                    .queryParam("lon", String.format(Locale.ROOT, "%.6f", lng))
                    .queryParam("accept-language", "vi")
                    .encode()
                    .build()
                    .toUri();

            String body = webClient.get()
                    .uri(uri)
                    .header("User-Agent", "SmartTaskAI/1.0")
                    .retrieve()
                    .bodyToMono(String.class)
                    .timeout(Duration.ofSeconds(4))
                    .block();

            if (body == null || body.isBlank()) return null;
            JsonNode root = jsonMapper.readTree(body);
            JsonNode addr = root.path("address");
            if (addr.isMissingNode() || addr.isNull()) return null;

            String wardOrQuarter = firstNonBlank(
                    textOrEmpty(addr.path("suburb")),
                    textOrEmpty(addr.path("quarter")),
                    textOrEmpty(addr.path("ward")),
                    textOrEmpty(addr.path("village")),
                    textOrEmpty(addr.path("town")),
                    textOrEmpty(addr.path("neighbourhood")),
                    textOrEmpty(addr.path("hamlet"))
            );
            String roadOrPoi = firstNonBlank(
                    textOrEmpty(addr.path("amenity")),
                    textOrEmpty(addr.path("road")),
                    textOrEmpty(addr.path("office")),
                    textOrEmpty(addr.path("building"))
            );
            String districtOrCity = firstNonBlank(
                    textOrEmpty(addr.path("city_district")),
                    textOrEmpty(addr.path("district")),
                    textOrEmpty(addr.path("county")),
                    textOrEmpty(addr.path("municipality")),
                    textOrEmpty(addr.path("city")),
                    textOrEmpty(addr.path("state"))
            );
            String cityOrState = firstNonBlank(
                    textOrEmpty(addr.path("city")),
                    textOrEmpty(addr.path("state"))
            );

            List<String> parts = new ArrayList<>();
            if (!wardOrQuarter.isBlank()) {
                parts.add(wardOrQuarter);
            } else if (!roadOrPoi.isBlank()) {
                parts.add(roadOrPoi);
            }
            if (!districtOrCity.isBlank() && !containsIgnoreCaseNormalized(parts, districtOrCity)) {
                parts.add(districtOrCity);
            } else if (!cityOrState.isBlank() && !containsIgnoreCaseNormalized(parts, cityOrState)) {
                parts.add(cityOrState);
            }

            String fullDisplay = cleanVietnameseAddress(textOrEmpty(root.path("display_name")));
            String areaName = !parts.isEmpty()
                    ? String.join(", ", parts.subList(0, Math.min(2, parts.size())))
                    : shortenVietnameseDisplayArea(fullDisplay);
            if (areaName.isBlank()) return null;

            return ReverseGeocodeResponse.builder()
                    .latitude(lat)
                    .longitude(lng)
                    .areaName(areaName)
                    .fullAddress(!fullDisplay.isBlank() ? fullDisplay : areaName)
                    .build();
        } catch (Exception e) {
            log.debug("Nominatim reverse geocode loi: {}", e.getMessage());
            return null;
        }
    }

    private ReverseGeocodeResponse tryReverseArcGis(double lat, double lng) {
        try {
            URI uri = UriComponentsBuilder.fromUriString(ARCGIS_REVERSE_URL)
                    .queryParam("location", String.format(Locale.ROOT, "%.6f,%.6f", lng, lat))
                    .queryParam("langCode", "vi")
                    .queryParam("f", "json")
                    .encode()
                    .build()
                    .toUri();

            String body = webClient.get()
                    .uri(uri)
                    .header("User-Agent", "SmartTaskAI/1.0")
                    .retrieve()
                    .bodyToMono(String.class)
                    .timeout(Duration.ofSeconds(4))
                    .block();

            if (body == null || body.isBlank()) return null;
            JsonNode root = jsonMapper.readTree(body);
            JsonNode addr = root.path("address");
            if (addr.isMissingNode() || addr.isNull()) return null;

            String neighborhood = textOrEmpty(addr.path("Neighborhood"));
            String district = firstNonBlank(textOrEmpty(addr.path("District")), textOrEmpty(addr.path("Subregion")));
            String shortLabel = cleanVietnameseAddress(firstNonBlank(textOrEmpty(addr.path("PlaceName")), textOrEmpty(addr.path("ShortLabel"))));
            String city = firstNonBlank(textOrEmpty(addr.path("City")), textOrEmpty(addr.path("Region")));
            String longLabel = cleanVietnameseAddress(firstNonBlank(textOrEmpty(addr.path("LongLabel")), textOrEmpty(addr.path("Match_addr"))));

            List<String> parts = new ArrayList<>();
            if (!neighborhood.isBlank()) parts.add(neighborhood);
            if (!district.isBlank() && !containsIgnoreCaseNormalized(parts, district)) parts.add(district);
            if (parts.isEmpty() && !shortLabel.isBlank()) parts.add(shortLabel);
            if (!city.isBlank() && !containsIgnoreCaseNormalized(parts, city)) parts.add(city);

            String areaName = !parts.isEmpty()
                    ? String.join(", ", parts.subList(0, Math.min(2, parts.size())))
                    : shortenVietnameseDisplayArea(longLabel);
            if (areaName.isBlank()) return null;

            return ReverseGeocodeResponse.builder()
                    .latitude(lat)
                    .longitude(lng)
                    .areaName(areaName)
                    .fullAddress(!longLabel.isBlank() ? longLabel : areaName)
                    .build();
        } catch (Exception e) {
            log.debug("ArcGIS reverse geocode loi: {}", e.getMessage());
            return null;
        }
    }

    private ReverseGeocodeResponse tryReverseBigDataCloud(double lat, double lng) {
        try {
            URI uri = UriComponentsBuilder.fromUriString(BIGDATACLOUD_REVERSE_URL)
                    .queryParam("latitude", String.format(Locale.ROOT, "%.6f", lat))
                    .queryParam("longitude", String.format(Locale.ROOT, "%.6f", lng))
                    .queryParam("localityLanguage", "vi")
                    .encode()
                    .build()
                    .toUri();

            String body = webClient.get()
                    .uri(uri)
                    .header("User-Agent", "SmartTaskAI/1.0")
                    .retrieve()
                    .bodyToMono(String.class)
                    .timeout(Duration.ofSeconds(4))
                    .block();

            if (body == null || body.isBlank()) return null;
            JsonNode root = jsonMapper.readTree(body);
            String areaName = extractBigDataCloudArea(root);
            if (areaName.isBlank()) return null;

            return ReverseGeocodeResponse.builder()
                    .latitude(lat)
                    .longitude(lng)
                    .areaName(areaName)
                    .fullAddress(areaName)
                    .build();
        } catch (Exception e) {
            log.debug("BigDataCloud reverse geocode loi: {}", e.getMessage());
            return null;
        }
    }

    private static String extractBigDataCloudArea(JsonNode root) {
        String locality = textOrEmpty(root.path("locality"));
        String city = firstNonBlank(textOrEmpty(root.path("city")), textOrEmpty(root.path("principalSubdivision")));
        List<String> parts = new ArrayList<>();
        if (!locality.isBlank()) parts.add(locality);
        if (!city.isBlank() && !containsIgnoreCaseNormalized(parts, city)) parts.add(city);
        return String.join(", ", parts);
    }

    private static String firstNonBlank(String... values) {
        for (String v : values) {
            if (v != null && !v.isBlank()) return v.trim();
        }
        return "";
    }

    private static boolean containsIgnoreCaseNormalized(List<String> existing, String candidate) {
        String normCandidate = normalizeVietnamese(candidate);
        if (normCandidate.isBlank()) return true;
        for (String item : existing) {
            String normItem = normalizeVietnamese(item);
            if (normItem.equals(normCandidate) || normItem.contains(normCandidate) || normCandidate.contains(normItem)) {
                return true;
            }
        }
        return false;
    }

    private static String shortenVietnameseDisplayArea(String cleanedFull) {
        if (cleanedFull == null || cleanedFull.isBlank()) return "";
        String[] segments = cleanedFull.split(",");
        List<String> picked = new ArrayList<>();
        for (String seg : segments) {
            String trimmed = seg.trim();
            if (!trimmed.isBlank() && !trimmed.matches("\\d{4,6}")) {
                picked.add(trimmed);
                if (picked.size() == 2) break;
            }
        }
        return String.join(", ", picked);
    }

    private List<NearbyPlaceItem> fetchFromArcGis(
            String singleLine, String category, double userLat, double userLng, String fallbackType) {
        List<NearbyPlaceItem> items = new ArrayList<>();
        try {
            // Giới hạn searchExtent ~12km quanh người dùng để kết quả tập trung siêu gần
            double latDelta = 0.11;
            double lngDelta = 0.11 / Math.max(0.2, Math.cos(Math.toRadians(userLat)));
            String searchExtent = String.format(Locale.ROOT, "%.5f,%.5f,%.5f,%.5f",
                    userLng - lngDelta, userLat - latDelta, userLng + lngDelta, userLat + latDelta);

            UriComponentsBuilder builder = UriComponentsBuilder.fromUriString(ARCGIS_FIND_URL)
                    .queryParam("location", String.format(Locale.ROOT, "%.6f,%.6f", userLng, userLat))
                    .queryParam("searchExtent", searchExtent)
                    .queryParam("maxLocations", 20)
                    .queryParam("outFields", "PlaceName,Place_addr,Type,Phone,Distance")
                    .queryParam("langCode", "vi")
                    .queryParam("f", "json");

            if (singleLine != null && !singleLine.isBlank()) {
                builder.queryParam("SingleLine", singleLine);
            }
            if (category != null && !category.isBlank()) {
                builder.queryParam("category", category);
            }

            URI uri = builder.encode().build().toUri();

            String body = webClient.get()
                    .uri(uri)
                    .header("User-Agent", "SmartTaskAI/1.0")
                    .retrieve()
                    .bodyToMono(String.class)
                    .timeout(Duration.ofSeconds(6))
                    .block();

            if (body == null || body.isBlank()) return items;

            JsonNode candidates = jsonMapper.readTree(body).path("candidates");
            if (!candidates.isArray()) return items;

            for (JsonNode c : candidates) {
                JsonNode loc = c.path("location");
                JsonNode attrs = c.path("attributes");
                if (loc.isMissingNode()) continue;

                double pLng = loc.path("x").asDouble(Double.NaN);
                double pLat = loc.path("y").asDouble(Double.NaN);
                if (Double.isNaN(pLat) || Double.isNaN(pLng) || !isValidCoordinate(pLat, pLng)) continue;

                String name = textOrEmpty(attrs.path("PlaceName"));
                if (name.isBlank()) {
                    name = textOrEmpty(c.path("address"));
                }
                if (name.isBlank()) continue;

                String addr = cleanVietnameseAddress(textOrEmpty(attrs.path("Place_addr")));
                String rawType = textOrEmpty(attrs.path("Type"));
                String phone = textOrEmpty(attrs.path("Phone"));

                items.add(buildPlaceItem(
                        name,
                        addr,
                        translatePlaceType(rawType, fallbackType),
                        pLat,
                        pLng,
                        userLat,
                        userLng,
                        phone,
                        "ArcGIS"
                ));
            }
        } catch (Exception e) {
            log.warn("Loi truy van ArcGIS POI (category={}, query={}): {}", category, singleLine, e.getMessage());
        }
        return items;
    }

    private List<NearbyPlaceItem> fetchFromPhoton(String keyword, double userLat, double userLng, String fallbackType) {
        List<NearbyPlaceItem> items = new ArrayList<>();
        try {
            URI uri = UriComponentsBuilder.fromUriString(PHOTON_API_URL)
                    .queryParam("q", keyword)
                    .queryParam("lat", String.format(Locale.ROOT, "%.6f", userLat))
                    .queryParam("lon", String.format(Locale.ROOT, "%.6f", userLng))
                    .queryParam("limit", 12)
                    .encode()
                    .build()
                    .toUri();

            String body = webClient.get()
                    .uri(uri)
                    .header("User-Agent", "SmartTaskAI/1.0")
                    .retrieve()
                    .bodyToMono(String.class)
                    .timeout(Duration.ofSeconds(5))
                    .block();

            if (body == null || body.isBlank()) return items;

            JsonNode features = jsonMapper.readTree(body).path("features");
            if (!features.isArray()) return items;

            for (JsonNode f : features) {
                JsonNode coords = f.path("geometry").path("coordinates");
                JsonNode props = f.path("properties");
                if (!coords.isArray() || coords.size() < 2) continue;

                double pLng = coords.get(0).asDouble(Double.NaN);
                double pLat = coords.get(1).asDouble(Double.NaN);
                if (Double.isNaN(pLat) || Double.isNaN(pLng)) continue;

                String name = textOrEmpty(props.path("name"));
                if (name.isBlank()) continue;

                List<String> addrParts = new ArrayList<>();
                String house = textOrEmpty(props.path("housenumber"));
                String street = textOrEmpty(props.path("street"));
                if (!street.isBlank()) {
                    addrParts.add((!house.isBlank() ? house + " " : "") + street);
                }
                String district = textOrEmpty(props.path("district"));
                if (!district.isBlank()) addrParts.add(district);
                String city = textOrEmpty(props.path("city"));
                if (!city.isBlank()) addrParts.add(city);

                String addr = String.join(", ", addrParts);
                String osmVal = textOrEmpty(props.path("osm_value"));

                items.add(buildPlaceItem(
                        name,
                        addr,
                        translatePlaceType(osmVal, fallbackType),
                        pLat,
                        pLng,
                        userLat,
                        userLng,
                        "",
                        "OpenStreetMap"
                ));
            }
        } catch (Exception e) {
            log.debug("Fallback Photon khong kha dung: {}", e.getMessage());
        }
        return items;
    }

    private List<NearbyPlaceItem> fetchFromNominatim(String keyword, double userLat, double userLng, String fallbackType) {
        List<NearbyPlaceItem> items = new ArrayList<>();
        try {
            double latDelta = 0.09;
            double lngDelta = 0.09 / Math.max(0.2, Math.cos(Math.toRadians(userLat)));
            String viewbox = String.format(Locale.ROOT, "%.5f,%.5f,%.5f,%.5f",
                    userLng - lngDelta, userLat + latDelta, userLng + lngDelta, userLat - latDelta);

            URI uri = UriComponentsBuilder.fromUriString(NOMINATIM_SEARCH_URL)
                    .queryParam("q", keyword)
                    .queryParam("format", "json")
                    .queryParam("viewbox", viewbox)
                    .queryParam("bounded", 1)
                    .queryParam("limit", 10)
                    .queryParam("addressdetails", 1)
                    .encode()
                    .build()
                    .toUri();

            String body = webClient.get()
                    .uri(uri)
                    .header("User-Agent", "SmartTaskAI/1.0 (student-project)")
                    .header("Accept-Language", "vi")
                    .retrieve()
                    .bodyToMono(String.class)
                    .timeout(Duration.ofSeconds(5))
                    .block();

            if (body == null || body.isBlank()) return items;

            JsonNode arr = jsonMapper.readTree(body);
            if (!arr.isArray()) return items;

            for (JsonNode n : arr) {
                double pLat = Double.parseDouble(textOrEmpty(n.path("lat")));
                double pLng = Double.parseDouble(textOrEmpty(n.path("lon")));
                String name = textOrEmpty(n.path("name"));
                String display = textOrEmpty(n.path("display_name"));
                if (name.isBlank()) continue;

                String shortAddr = display;
                if (display.startsWith(name + ", ")) {
                    shortAddr = display.substring(name.length() + 2);
                }
                shortAddr = cleanVietnameseAddress(shortAddr);

                items.add(buildPlaceItem(
                        name,
                        shortAddr,
                        fallbackType,
                        pLat,
                        pLng,
                        userLat,
                        userLng,
                        "",
                        "OpenStreetMap"
                ));
            }
        } catch (Exception e) {
            log.debug("Fallback Nominatim khong kha dung: {}", e.getMessage());
        }
        return items;
    }

    private NearbyPlaceItem buildPlaceItem(
            String name,
            String address,
            String category,
            double placeLat,
            double placeLng,
            double userLat,
            double userLng,
            String phone,
            String source
    ) {
        return buildPlaceItem(name, address, category, placeLat, placeLng, userLat, userLng,
                phone, null, null, null, null, source);
    }

    private NearbyPlaceItem buildPlaceItem(
            String name,
            String address,
            String category,
            double placeLat,
            double placeLng,
            double userLat,
            double userLng,
            String phone,
            Double rating,
            Integer ratingCount,
            String placeId,
            String cid,
            String source
    ) {
        double straightMeters = haversineMeters(userLat, userLng, placeLat, placeLng);
        double effectiveMeters = straightMeters > 120.0 ? straightMeters * URBAN_ROAD_FACTOR : straightMeters;
        int roundedMeters = (int) Math.round(effectiveMeters);
        double distanceKm = Math.round((effectiveMeters / 1000.0) * 10.0) / 10.0;
        String distanceLabel = roundedMeters < 1000
                ? (Math.max(50, (roundedMeters / 10) * 10) + " m")
                : String.format(Locale.ROOT, "%.1f km", distanceKm);
        int estimatedMinutes = Math.max(1, (int) Math.round(effectiveMeters / 400.0)); // ~24 km/h nội đô

        String mapQuery = address != null && !address.isBlank()
                ? name + ", " + address
                : name;
        String googleMapsUrl = buildGoogleMapsPlaceUrl(mapQuery, placeId, cid);
        String directionsUrl = buildGoogleMapsDirectionsUrl(userLat, userLng, mapQuery, placeId);

        return NearbyPlaceItem.builder()
                .name(name.trim())
                .address(address != null ? address.trim() : "")
                .category(category)
                .latitude(placeLat)
                .longitude(placeLng)
                .distanceMeters(roundedMeters)
                .distanceKm(distanceKm)
                .distanceLabel(distanceLabel)
                .estimatedMinutes(estimatedMinutes)
                .rating(rating)
                .ratingCount(ratingCount)
                .placeId(placeId != null && !placeId.isBlank() ? placeId.trim() : null)
                .cid(cid != null && !cid.isBlank() ? cid.trim() : null)
                .phone(phone != null && !phone.isBlank() ? phone.trim() : null)
                .googleMapsUrl(googleMapsUrl)
                .directionsUrl(directionsUrl)
                .source(source)
                .build();
    }

    private List<NearbyPlaceItem> deduplicateAndSort(
            List<NearbyPlaceItem> candidates, double userLat, double userLng, int limit) {
        List<NearbyPlaceItem> valid = new ArrayList<>();
        for (NearbyPlaceItem item : candidates) {
            if (item.getDistanceMeters() == null || item.getDistanceMeters() > MAX_RADIUS_METERS) {
                continue;
            }
            if (item.getName() == null || item.getName().isBlank()) {
                continue;
            }
            valid.add(item);
        }

        // Sắp xếp tăng dần theo khoảng cách từ vị trí hiện tại của người dùng
        valid.sort(Comparator.comparingInt(NearbyPlaceItem::getDistanceMeters));

        List<NearbyPlaceItem> unique = new ArrayList<>();
        for (NearbyPlaceItem item : valid) {
            String normName = normalizeVietnamese(item.getName());
            boolean duplicate = false;
            for (NearbyPlaceItem existing : unique) {
                String existingNorm = normalizeVietnamese(existing.getName());
                double gap = haversineMeters(item.getLatitude(), item.getLongitude(),
                        existing.getLatitude(), existing.getLongitude());
                if ((normName.equals(existingNorm) && gap < 350.0) || gap < 35.0) {
                    duplicate = true;
                    break;
                }
            }
            if (!duplicate) {
                unique.add(item);
                if (unique.size() >= limit) break;
            }
        }
        return unique;
    }

    private Optional<ActivityRule> detectActivityRule(String title, String note) {
        String normalizedTitle = normalizeVietnamese(title);
        String normalizedBoth = normalizeVietnamese(title + " " + note);

        // Ưu tiên khớp trên tiêu đề trước để chính xác nhất
        for (ActivityRule rule : ACTIVITY_RULES) {
            for (String trigger : rule.triggers()) {
                if (containsWordOrPhrase(normalizedTitle, trigger)) {
                    return Optional.of(rule);
                }
            }
        }
        // Sau đó kiểm tra cả ghi chú
        for (ActivityRule rule : ACTIVITY_RULES) {
            for (String trigger : rule.triggers()) {
                if (containsWordOrPhrase(normalizedBoth, trigger)) {
                    return Optional.of(rule);
                }
            }
        }
        return Optional.empty();
    }

    private ActivityRule buildGenericRule(String title) {
        String cleaned = title != null ? title.replaceAll("(?i)^(đi|di|ghé|ghe|tới|toi|qua)\\s+", "").trim() : "";
        String kw = cleaned.isBlank() ? "địa điểm" : cleaned;
        return new ActivityRule(
                kw, "mappin", kw, "POI", List.of(kw), "Địa điểm", List.of()
        );
    }

    private boolean hasSpecificAddressInText(String text) {
        if (text == null || text.isBlank()) return false;
        String normalized = normalizeVietnamese(text);
        return SPECIFIC_ADDRESS_PATTERN.matcher(normalized).find();
    }

    private boolean containsWordOrPhrase(String haystack, String needle) {
        if (haystack == null || haystack.isBlank() || needle == null || needle.isBlank()) return false;
        String padded = " " + haystack + " ";
        return padded.contains(" " + needle + " ") || haystack.contains(needle);
    }

    private static String normalizeVietnamese(String input) {
        if (input == null) return "";
        String lower = input.toLowerCase(Locale.ROOT)
                .replace('đ', 'd')
                .replace('Đ', 'd');
        String decomposed = Normalizer.normalize(lower, Normalizer.Form.NFD);
        String stripped = COMBINING_MARKS.matcher(decomposed).replaceAll("");
        return stripped.replaceAll("[^a-z0-9\\s/-]", " ").replaceAll("\\s+", " ").trim();
    }

    private static double haversineMeters(double lat1, double lon1, double lat2, double lon2) {
        double dLat = Math.toRadians(lat2 - lat1);
        double dLon = Math.toRadians(lon2 - lon1);
        double a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
                + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2))
                * Math.sin(dLon / 2) * Math.sin(dLon / 2);
        double c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return EARTH_RADIUS_METERS * c;
    }

    private static boolean isValidCoordinate(double lat, double lng) {
        return lat >= -90.0 && lat <= 90.0 && lng >= -180.0 && lng <= 180.0 && !(lat == 0.0 && lng == 0.0);
    }

    private static String buildGoogleMapsPlaceUrl(String query, String placeId, String cid) {
        String encoded = URLEncoder.encode(query, StandardCharsets.UTF_8);
        if (placeId != null && !placeId.isBlank()) {
            return "https://www.google.com/maps/search/?api=1&query=" + encoded
                    + "&query_place_id=" + URLEncoder.encode(placeId.trim(), StandardCharsets.UTF_8);
        }
        if (cid != null && !cid.isBlank()) {
            return "https://www.google.com/maps?cid=" + URLEncoder.encode(cid.trim(), StandardCharsets.UTF_8);
        }
        return "https://www.google.com/maps/search/?api=1&query=" + encoded;
    }

    private static String buildGoogleMapsDirectionsUrl(
            double originLat, double originLng, String destQuery, String placeId) {
        String encodedDest = URLEncoder.encode(destQuery, StandardCharsets.UTF_8);
        StringBuilder sb = new StringBuilder();
        sb.append(String.format(Locale.ROOT,
                "https://www.google.com/maps/dir/?api=1&origin=%.6f,%.6f&destination=%s&travelmode=driving",
                originLat, originLng, encodedDest));
        if (placeId != null && !placeId.isBlank()) {
            sb.append("&destination_place_id=").append(URLEncoder.encode(placeId.trim(), StandardCharsets.UTF_8));
        }
        return sb.toString();
    }

    private static String buildGoogleMapsSearchUrl(String query, Double lat, Double lng) {
        String encoded = URLEncoder.encode(query, StandardCharsets.UTF_8);
        if (lat != null && lng != null && isValidCoordinate(lat, lng)) {
            return String.format(Locale.ROOT,
                    "https://www.google.com/maps/search/%s/@%.6f,%.6f,15z",
                    encoded, lat, lng);
        }
        return "https://www.google.com/maps/search/?api=1&query=" + encoded;
    }

    private static String cleanVietnameseAddress(String raw) {
        if (raw == null || raw.isBlank()) return "";
        String cleaned = raw
                .replaceAll(",?\\s*\\b\\d{5,6}\\b", "")
                .replaceAll(",?\\s*Việt Nam$", "")
                .replaceAll(",?\\s*Vietnam$", "")
                .replaceAll(",?\\s*VNM$", "")
                .replaceAll("\\s*,\\s*,\\s*", ", ")
                .trim();
        if (cleaned.endsWith(",")) {
            cleaned = cleaned.substring(0, cleaned.length() - 1).trim();
        }
        return cleaned;
    }

    private static String translatePlaceType(String rawType, String fallback) {
        if (rawType == null || rawType.isBlank()) return fallback;
        String lower = rawType.toLowerCase(Locale.ROOT);
        if (lower.contains("billiard")) return "CLB Bida";
        if (lower.contains("coffee") || lower.contains("cafe")) return "Quán cà phê";
        if (lower.contains("vietnamese")) return "Quán ăn Việt";
        if (lower.contains("restaurant") || lower.contains("food")) return "Nhà hàng / Quán ăn";
        if (lower.contains("fast")) return "Đồ ăn nhanh";
        if (lower.contains("pharmacy")) return "Nhà thuốc";
        if (lower.contains("cinema") || lower.contains("theater")) return "Rạp chiếu phim";
        if (lower.contains("fitness") || lower.contains("gym")) return "Phòng Gym";
        if (lower.contains("sport")) return "Thể thao";
        if (lower.contains("swim")) return "Hồ bơi";
        if (lower.contains("supermarket") || lower.contains("grocery")) return "Siêu thị";
        if (lower.contains("convenience")) return "Cửa hàng tiện lợi";
        if (lower.contains("shopping")) return "Trung tâm mua sắm";
        if (lower.contains("gas") || lower.contains("fuel")) return "Trạm xăng";
        if (lower.contains("hospital") || lower.contains("clinic")) return "Cơ sở y tế";
        if (lower.contains("dentist")) return "Nha khoa";
        if (lower.contains("salon") || lower.contains("hair") || lower.contains("beauty")) return "Salon / Làm đẹp";
        if (lower.contains("park")) return "Công viên";
        if (lower.contains("bank") || lower.contains("atm")) return "Ngân hàng / ATM";
        if (lower.contains("post")) return "Bưu điện";
        if (lower.contains("book")) return "Nhà sách";
        if (lower.contains("library")) return "Thư viện";
        if (lower.contains("bar") || lower.contains("pub")) return "Quán nhậu / Pub";
        if (lower.contains("karaoke")) return "Karaoke";
        if (lower.contains("auto") || lower.contains("repair")) return "Sửa / Rửa xe";
        if (lower.contains("laundry")) return "Giặt ủi";
        return fallback;
    }

    private static String textOrEmpty(JsonNode node) {
        if (node == null || node.isMissingNode() || node.isNull()) return "";
        String s = node.asString();
        return s != null ? s.trim() : "";
    }
}
