package com.taskmanager.controller;

import com.taskmanager.dto.LocationDto.NearbySearchRequest;
import com.taskmanager.dto.LocationDto.NearbySearchResponse;
import com.taskmanager.dto.LocationDto.RecordPlaceVisitRequest;
import com.taskmanager.dto.LocationDto.RecordPlaceVisitResponse;
import com.taskmanager.dto.LocationDto.ReverseGeocodeResponse;
import com.taskmanager.service.LocationSuggestionService;
import com.taskmanager.util.UserResolver;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/locations")
@RequiredArgsConstructor
public class LocationController {

    private final LocationSuggestionService locationSuggestionService;
    private final UserResolver userResolver;

    /**
     * Tìm kiếm tối đa 10 địa điểm thực tế gần nhất liên quan tới lịch trình,
     * ưu tiên các địa điểm người dùng hay ghé thăm theo tần suất rồi sắp xếp tăng dần theo khoảng cách.
     */
    @PostMapping("/nearby")
    public ResponseEntity<NearbySearchResponse> searchNearby(
            HttpServletRequest request,
            @RequestBody NearbySearchRequest body) {
        Long userId = userResolver.resolveUserId(request);
        NearbySearchResponse response = locationSuggestionService.searchNearbyPlaces(userId, body);
        return ResponseEntity.ok(response);
    }

    /**
     * Ghi nhận tần suất người dùng chọn / thêm địa điểm vào ghi chú để gợi ý thông minh cho lịch trình tương tự sau này.
     */
    @PostMapping("/record-visit")
    public ResponseEntity<RecordPlaceVisitResponse> recordPlaceVisit(
            HttpServletRequest request,
            @RequestBody RecordPlaceVisitRequest body) {
        Long userId = userResolver.resolveUserId(request);
        return ResponseEntity.ok(locationSuggestionService.recordPlaceVisit(userId, body));
    }

    /**
     * Quy đổi tọa độ GPS (vĩ độ, kinh độ) sang tên khu vực hiện tại.
     */
    @GetMapping("/reverse")
    public ResponseEntity<ReverseGeocodeResponse> reverseGeocode(
            HttpServletRequest request,
            @RequestParam Double lat,
            @RequestParam Double lng) {
        userResolver.resolveUserId(request);
        return ResponseEntity.ok(locationSuggestionService.reverseGeocode(lat, lng));
    }

    /**
     * Quy đổi tên khu vực / địa chỉ (VD: "KTX Khu B ĐHQG", "Đông Hòa, Dĩ An") sang tọa độ GPS
     * làm phương án dự phòng khi trình duyệt hoặc Windows chặn định vị tự động.
     */
    @GetMapping("/geocode")
    public ResponseEntity<ReverseGeocodeResponse> geocodeArea(
            HttpServletRequest request,
            @RequestParam String q) {
        userResolver.resolveUserId(request);
        return ResponseEntity.ok(locationSuggestionService.geocodeArea(q));
    }

    /**
     * Định vị thực tế qua mạng (Network Geolocation) cho máy bàn không có chip GPS
     * khi người dùng đã cấp quyền vị trí trên trình duyệt.
     */
    @GetMapping("/network-locate")
    public ResponseEntity<ReverseGeocodeResponse> networkLocate(HttpServletRequest request) {
        userResolver.resolveUserId(request);
        return ResponseEntity.ok(locationSuggestionService.networkLocate());
    }
}
