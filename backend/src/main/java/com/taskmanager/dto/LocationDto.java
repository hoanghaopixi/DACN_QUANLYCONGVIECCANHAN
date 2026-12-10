package com.taskmanager.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

public class LocationDto {

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class NearbySearchRequest {
        private String title;
        private String note;
        private String locationName;
        private Double latitude;
        private Double longitude;
        private Integer limit;
        private Boolean forceSearch;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class NearbyPlaceItem {
        private String name;
        private String address;
        private String category;
        private Double latitude;
        private Double longitude;
        private Integer distanceMeters;
        private Double distanceKm;
        private String distanceLabel;
        private Integer estimatedMinutes;
        private Double rating;
        private Integer ratingCount;
        private String placeId;
        private String cid;
        private String phone;
        private String googleMapsUrl;
        private String directionsUrl;
        private String source;
        private Integer visitCount;
        private Boolean isFrequentPlace;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class RecordPlaceVisitRequest {
        private String taskTitle;
        private String taskNote;
        private String activityKey;
        private String placeName;
        private String address;
        private String placeId;
        private String cid;
        private Double latitude;
        private Double longitude;
        private Double rating;
        private Integer ratingCount;
        private String mapUrl;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class RecordPlaceVisitResponse {
        private Long id;
        private String activityKey;
        private String placeName;
        private Integer visitCount;
        private String message;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class NearbySearchResponse {
        private boolean eligible;
        private boolean hasSpecificLocation;
        private String detectedActivity;
        private String activityIcon;
        private String searchKeyword;
        private String userAreaName;
        private String dataProvider;
        private String googleMapsSearchUrl;
        private int totalFound;
        private List<NearbyPlaceItem> places;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ReverseGeocodeResponse {
        private Double latitude;
        private Double longitude;
        private String areaName;
        private String fullAddress;
    }
}
