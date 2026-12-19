package com.taskmanager.service;

import com.taskmanager.client.gemini.GeminiApiClient;
import com.taskmanager.dto.AdminDto;
import com.taskmanager.dto.AuthDto;
import com.taskmanager.entity.CaiDatHeThong;
import com.taskmanager.entity.LichSuMedia;
import com.taskmanager.entity.NguoiDung;
import com.taskmanager.entity.NhatKyAi;
import com.taskmanager.entity.NhatKyHoatDong;
import com.taskmanager.entity.PhienDangNhap;
import com.taskmanager.entity.ThongBao;
import com.taskmanager.entity.VaiTro;
import com.taskmanager.exception.ResourceNotFoundException;
import com.taskmanager.realtime.RealtimeEventService;
import com.taskmanager.repository.*;
import com.taskmanager.security.SqlInjectionSecurityGuard;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.lang.management.ManagementFactory;
import java.net.InetAddress;
import java.nio.file.FileStore;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.stream.Stream;

@Slf4j
@Service
@RequiredArgsConstructor
public class AdminService {

    private static final ZoneId VIETNAM_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final DateTimeFormatter SHORT_DAY_FMT = DateTimeFormatter.ofPattern("dd/MM");
    private static final OffsetDateTime MIN_DATE = OffsetDateTime.of(1970, 1, 1, 0, 0, 0, 0, java.time.ZoneOffset.UTC);
    private static final OffsetDateTime MAX_DATE = OffsetDateTime.of(2999, 12, 31, 23, 59, 59, 0, java.time.ZoneOffset.UTC);

    /** Bảng ánh xạ tĩnh câu truy vấn thống kê theo ngày (100% SQL tĩnh có tham số ?, tuyệt đối không ghép chuỗi). */
    private static final Map<String, String> DAILY_TREND_SQL_BY_TABLE = Map.of(
            "nguoidung",
            "SELECT DATE(\"NgayTao\" AT TIME ZONE 'Asia/Ho_Chi_Minh') AS d, COUNT(*) AS cnt "
                    + "FROM nguoidung WHERE DATE(\"NgayTao\" AT TIME ZONE 'Asia/Ho_Chi_Minh') >= ? GROUP BY d ORDER BY d",
            "congviec",
            "SELECT DATE(\"NgayTao\" AT TIME ZONE 'Asia/Ho_Chi_Minh') AS d, COUNT(*) AS cnt "
                    + "FROM congviec WHERE DATE(\"NgayTao\" AT TIME ZONE 'Asia/Ho_Chi_Minh') >= ? GROUP BY d ORDER BY d",
            "nhatkyai",
            "SELECT DATE(\"NgayTao\" AT TIME ZONE 'Asia/Ho_Chi_Minh') AS d, COUNT(*) AS cnt "
                    + "FROM nhatkyai WHERE DATE(\"NgayTao\" AT TIME ZONE 'Asia/Ho_Chi_Minh') >= ? GROUP BY d ORDER BY d",
            "nhatkyhoatdong",
            "SELECT DATE(\"NgayTao\" AT TIME ZONE 'Asia/Ho_Chi_Minh') AS d, COUNT(*) AS cnt "
                    + "FROM nhatkyhoatdong WHERE DATE(\"NgayTao\" AT TIME ZONE 'Asia/Ho_Chi_Minh') >= ? GROUP BY d ORDER BY d"
    );

    private static final Map<String, String> TABLE_LABELS = Map.ofEntries(
            Map.entry("nguoidung", "Tài khoản người dùng"),
            Map.entry("vaitro", "Danh mục vai trò"),
            Map.entry("vaitronguoidung", "Phân quyền người dùng"),
            Map.entry("caidatnguoidung", "Cài đặt cá nhân hóa"),
            Map.entry("caidathethong", "Cấu hình hệ thống"),
            Map.entry("khonggianlamviec", "Không gian làm việc"),
            Map.entry("thanhviennhom", "Thành viên nhóm"),
            Map.entry("danhmuc", "Danh mục công việc"),
            Map.entry("congviec", "Công việc & Nhiệm vụ"),
            Map.entry("congvieccon", "Công việc con (Checklist)"),
            Map.entry("khoithoigian", "Khối thời gian trên lịch"),
            Map.entry("ghichu", "Ghi chú cá nhân"),
            Map.entry("khunggio", "Khung giờ cố định"),
            Map.entry("nhatkyai", "Nhật ký xử lý Gemini AI"),
            Map.entry("nhatkyhoatdong", "Nhật ký hoạt động hệ thống"),
            Map.entry("thongbao", "Thông báo hệ thống"),
            Map.entry("phiendangnhap", "Phiên đăng nhập thiết bị"),
            Map.entry("lich_su_media", "Lịch sử ảnh & video nền"),
            Map.entry("lichsudiadiem", "Lịch sử gợi ý địa điểm"),
            Map.entry("nhatkynangsuat", "Tổng hợp năng suất"),
            Map.entry("nhatkythoiquen", "Chuỗi thói quen hàng ngày"),
            Map.entry("chiaselich", "Chia sẻ lịch trình"),
            Map.entry("xacthucotp", "Mã xác thực OTP")
    );

    private final JdbcTemplate jdbcTemplate;
    private final UserRepository userRepository;
    private final RoleRepository roleRepository;
    private final UserSessionRepository userSessionRepository;
    private final ActivityLogRepository activityLogRepository;
    private final AiSchedulingLogRepository aiSchedulingLogRepository;
    private final MediaHistoryRepository mediaHistoryRepository;
    private final NotificationRepository notificationRepository;
    private final SystemSettingService systemSettingService;
    private final ActivityLogService activityLogService;
    private final RealtimeEventService realtimeEventService;
    private final GeminiApiClient geminiApiClient;
    private final PasswordEncoder passwordEncoder;
    private final Environment environment;
    private final JsonMapper objectMapper;

    @Value("${app.upload.dir:uploads}")
    private String uploadDir = "uploads";

    @Value("${spring.datasource.url:}")
    private String datasourceUrl = "";

    @Value("${gemini.api.key:}")
    private String geminiApiKey;

    @Value("${groq.api.key:}")
    private String groqApiKey;

    @Value("${spring.mail.username:}")
    private String mailUsername;

    @Value("${spring.mail.password:}")
    private String mailPassword;

    @Value("${app.google.client-id:}")
    private String googleClientId;

    // ══════════════════════════════════════════════════════════════════════════
    // 1. OVERVIEW & SYSTEM MONITORING
    // ══════════════════════════════════════════════════════════════════════════

    @Transactional(readOnly = true)
    public AdminDto.OverviewResponse getOverview() {
        long totalUsers = queryLong("SELECT COUNT(*) FROM nguoidung");
        long activeUsers = queryLong("SELECT COUNT(*) FROM nguoidung WHERE COALESCE(\"KichHoat\", true) = true");
        long lockedUsers = Math.max(0, totalUsers - activeUsers);
        long verifiedUsers = queryLong("SELECT COUNT(*) FROM nguoidung WHERE \"XacThucEmail\" = true");
        long adminCount = queryLong("""
                SELECT COUNT(DISTINCT ur."NguoiDungId")
                FROM vaitronguoidung ur
                JOIN vaitro r ON r."id" = ur."VaiTroId"
                WHERE r."TenVaiTro" = 'ROLE_ADMIN'
                """);
        long newUsersToday = queryLong("""
                SELECT COUNT(*) FROM nguoidung
                WHERE DATE("NgayTao" AT TIME ZONE 'Asia/Ho_Chi_Minh') = DATE(NOW() AT TIME ZONE 'Asia/Ho_Chi_Minh')
                """);
        long newUsersLast7Days = queryLong("""
                SELECT COUNT(*) FROM nguoidung
                WHERE "NgayTao" >= NOW() - INTERVAL '7 days'
                """);
        long googleUsers = queryLong("""
                SELECT COUNT(*) FROM nguoidung WHERE UPPER(COALESCE("NguonXacThuc", 'LOCAL')) LIKE '%GOOGLE%'
                """);
        long localUsers = Math.max(0, totalUsers - googleUsers);

        long activeSessions = queryLong("SELECT COUNT(*) FROM phiendangnhap WHERE COALESCE(\"ThuHoi\", false) = false");
        long onlineLast15Minutes = queryLong("""
                SELECT COUNT(*) FROM phiendangnhap
                WHERE COALESCE("ThuHoi", false) = false AND "LanHoatDongCuoi" >= NOW() - INTERVAL '15 minutes'
                """);
        long desktopSessions = queryLong("""
                SELECT COUNT(*) FROM phiendangnhap WHERE COALESCE("ThuHoi", false) = false AND UPPER("LoaiThietBi") = 'DESKTOP'
                """);
        long mobileSessions = queryLong("""
                SELECT COUNT(*) FROM phiendangnhap WHERE COALESCE("ThuHoi", false) = false AND UPPER("LoaiThietBi") = 'MOBILE'
                """);
        long tabletSessions = queryLong("""
                SELECT COUNT(*) FROM phiendangnhap WHERE COALESCE("ThuHoi", false) = false AND UPPER("LoaiThietBi") = 'TABLET'
                """);

        long totalTasks = queryLong("SELECT COUNT(*) FROM congviec");
        long tasksCreatedLast7Days = queryLong("""
                SELECT COUNT(*) FROM congviec WHERE "NgayTao" >= NOW() - INTERVAL '7 days'
                """);
        long totalTimeBlocks = queryLong("SELECT COUNT(*) FROM khoithoigian");
        long totalWorkspaces = queryLong("SELECT COUNT(*) FROM khonggianlamviec");
        long teamWorkspaces = queryLong("""
                SELECT COUNT(*) FROM khonggianlamviec WHERE UPPER(COALESCE("LoaiKhongGian", 'PERSONAL')) = 'TEAM'
                """);
        long personalWorkspaces = Math.max(0, totalWorkspaces - teamWorkspaces);
        long totalNotes = queryLong("SELECT COUNT(*) FROM ghichu WHERE COALESCE(\"DaXoa\", false) = false");
        long totalNotifications = queryLong("SELECT COUNT(*) FROM thongbao WHERE COALESCE(\"DaXoa\", false) = false");
        long unreadNotifications = queryLong("""
                SELECT COUNT(*) FROM thongbao WHERE COALESCE("DaXoa", false) = false AND COALESCE("DaDoc", false) = false
                """);

        long totalAiRequests = queryLong("SELECT COUNT(*) FROM nhatkyai");
        long aiRequestsLast24h = queryLong("SELECT COUNT(*) FROM nhatkyai WHERE \"NgayTao\" >= NOW() - INTERVAL '24 hours'");
        long aiSuccess = queryLong("SELECT COUNT(*) FROM nhatkyai WHERE UPPER(\"TrangThai\") IN ('SUCCESS', 'PARTIALLY_APPLIED')");
        double aiSuccessRate = totalAiRequests > 0 ? Math.round((aiSuccess * 1000.0) / totalAiRequests) / 10.0 : 100.0;
        long totalAiTokens = queryLong("SELECT COALESCE(SUM(\"SoToken\"), 0) FROM nhatkyai");

        long totalActivityLogs = queryLong("SELECT COUNT(*) FROM nhatkyhoatdong");
        long activityLogsLast24h = queryLong("SELECT COUNT(*) FROM nhatkyhoatdong WHERE \"NgayTao\" >= NOW() - INTERVAL '24 hours'");
        long failedActivitiesLast24h = queryLong("""
                SELECT COUNT(*) FROM nhatkyhoatdong
                WHERE "NgayTao" >= NOW() - INTERVAL '24 hours' AND UPPER("TrangThai") = 'FAILED'
                """);

        AdminDto.SystemHealthInfo health = buildSystemHealthInfo();
        List<AdminDto.DailyTrendPoint> dailyTrends = buildDailyTrends(14);
        List<AdminDto.ActivityLogItem> recentActivities = activityLogRepository.findTop15ByOrderByCreatedAtDesc()
                .stream()
                .map(this::toActivityLogItem)
                .toList();

        return AdminDto.OverviewResponse.builder()
                .totalUsers(totalUsers)
                .activeUsers(activeUsers)
                .lockedUsers(lockedUsers)
                .verifiedUsers(verifiedUsers)
                .adminCount(adminCount)
                .newUsersToday(newUsersToday)
                .newUsersLast7Days(newUsersLast7Days)
                .localUsers(localUsers)
                .googleUsers(googleUsers)
                .activeSessions(activeSessions)
                .onlineLast15Minutes(onlineLast15Minutes)
                .desktopSessions(desktopSessions)
                .mobileSessions(mobileSessions)
                .tabletSessions(tabletSessions)
                .totalTasks(totalTasks)
                .tasksCreatedLast7Days(tasksCreatedLast7Days)
                .totalTimeBlocks(totalTimeBlocks)
                .totalWorkspaces(totalWorkspaces)
                .personalWorkspaces(personalWorkspaces)
                .teamWorkspaces(teamWorkspaces)
                .totalNotes(totalNotes)
                .totalNotifications(totalNotifications)
                .unreadNotifications(unreadNotifications)
                .totalAiRequests(totalAiRequests)
                .aiRequestsLast24h(aiRequestsLast24h)
                .aiSuccessRate(aiSuccessRate)
                .totalAiTokens(totalAiTokens)
                .totalActivityLogs(totalActivityLogs)
                .activityLogsLast24h(activityLogsLast24h)
                .failedActivitiesLast24h(failedActivitiesLast24h)
                .systemHealth(health)
                .dailyTrends(dailyTrends)
                .recentActivities(recentActivities)
                .build();
    }

    private AdminDto.SystemHealthInfo buildSystemHealthInfo() {
        Runtime rt = Runtime.getRuntime();
        long maxMb = Math.max(1, rt.maxMemory() / (1024 * 1024));
        long usedMb = Math.max(0, (rt.totalMemory() - rt.freeMemory()) / (1024 * 1024));
        double memPct = Math.round((usedMb * 1000.0) / maxMb) / 10.0;
        long uptimeSeconds = ManagementFactory.getRuntimeMXBean().getUptime() / 1000;

        long sysTotalMemMb = 0L;
        long sysFreeMemMb = 0L;
        double sysCpuLoadPct = -1.0;
        try {
            var osBean = ManagementFactory.getOperatingSystemMXBean();
            if (osBean instanceof com.sun.management.OperatingSystemMXBean sunOs) {
                sysTotalMemMb = sunOs.getTotalMemorySize() / (1024 * 1024);
                sysFreeMemMb = sunOs.getFreeMemorySize() / (1024 * 1024);
                double load = sunOs.getCpuLoad();
                if (load >= 0) {
                    sysCpuLoadPct = Math.round(load * 1000.0) / 10.0;
                }
            }
        } catch (Exception ignored) {
        }

        String hostName = "localhost";
        try {
            hostName = InetAddress.getLocalHost().getHostName();
        } catch (Exception ignored) {
        }

        String activeProfile = "default";
        try {
            if (environment != null) {
                String[] active = environment.getActiveProfiles();
                String[] defaults = environment.getDefaultProfiles();
                String[] picked = active.length > 0 ? active : defaults;
                if (picked.length > 0) activeProfile = String.join(", ", picked);
            }
        } catch (Exception ignored) {
        }

        String dbVersion = "PostgreSQL";
        try {
            String v = jdbcTemplate.queryForObject("SELECT version()", String.class);
            if (v != null && !v.isBlank()) {
                int comma = v.indexOf(',');
                dbVersion = comma > 0 ? v.substring(0, comma) : v;
            }
        } catch (Exception ignored) {
        }

        long dbSizeBytes = queryLong("SELECT pg_database_size(current_database())");
        long activeDbConns = queryLong("SELECT COUNT(*) FROM pg_stat_activity WHERE datname = current_database()");
        DiskUsageSummary disk = scanUploadDisk();

        long diskUsableBytes = 0L;
        long diskTotalBytes = 0L;
        try {
            Path uploadRoot = Paths.get(uploadDir).toAbsolutePath().normalize();
            Path probePath = Files.exists(uploadRoot) ? uploadRoot : uploadRoot.getParent();
            if (probePath != null && Files.exists(probePath)) {
                FileStore store = Files.getFileStore(probePath);
                diskUsableBytes = store.getUsableSpace();
                diskTotalBytes = store.getTotalSpace();
            }
        } catch (Exception ignored) {
        }

        CaiDatHeThong sys = systemSettingService.getSettings();
        String osFull = System.getProperty("os.name", "Unknown OS")
                + " " + System.getProperty("os.version", "")
                + " (" + System.getProperty("os.arch", "") + ")";

        return AdminDto.SystemHealthInfo.builder()
                .jvmUsedMemoryMb(usedMb)
                .jvmMaxMemoryMb(maxMb)
                .jvmMemoryPercent(memPct)
                .systemTotalMemoryMb(sysTotalMemMb)
                .systemFreeMemoryMb(sysFreeMemMb)
                .systemCpuLoadPercent(sysCpuLoadPct)
                .availableProcessors(rt.availableProcessors())
                .uptimeSeconds(uptimeSeconds)
                .javaVersion(System.getProperty("java.version"))
                .javaVmName(System.getProperty("java.vm.name", "JVM"))
                .osName(osFull.trim())
                .hostName(hostName)
                .activeProfile(activeProfile)
                .serverTimezone(resolveRuntimeTimezoneLabel())
                .databaseHost(extractDatabaseHost(datasourceUrl))
                .databaseVersion(dbVersion)
                .databaseSizeBytes(dbSizeBytes)
                .databaseSizeFormatted(formatBytes(dbSizeBytes))
                .activeDbConnections(activeDbConns)
                .uploadDiskBytes(disk.totalBytes())
                .uploadDiskFormatted(formatBytes(disk.totalBytes()))
                .diskUsableBytes(diskUsableBytes)
                .diskTotalBytes(diskTotalBytes)
                .diskUsableFormatted(formatBytes(diskUsableBytes))
                .diskTotalFormatted(formatBytes(diskTotalBytes))
                .maintenanceMode(Boolean.TRUE.equals(sys.getMaintenanceMode()))
                .aiEnabled(!Boolean.FALSE.equals(sys.getAiEnabled()))
                .serverTime(OffsetDateTime.now())
                .build();
    }

    private List<AdminDto.DailyTrendPoint> buildDailyTrends(int days) {
        LocalDate today = LocalDate.now(VIETNAM_ZONE);
        LocalDate startDate = today.minusDays(days - 1L);

        Map<LocalDate, Long> userByDay = queryDailyCounts("nguoidung", startDate);
        Map<LocalDate, Long> taskByDay = queryDailyCounts("congviec", startDate);
        Map<LocalDate, Long> aiByDay = queryDailyCounts("nhatkyai", startDate);
        Map<LocalDate, Long> actByDay = queryDailyCounts("nhatkyhoatdong", startDate);

        List<AdminDto.DailyTrendPoint> points = new ArrayList<>();
        for (int i = 0; i < days; i++) {
            LocalDate d = startDate.plusDays(i);
            points.add(AdminDto.DailyTrendPoint.builder()
                    .date(d.toString())
                    .label(d.format(SHORT_DAY_FMT))
                    .newUsers(userByDay.getOrDefault(d, 0L))
                    .newTasks(taskByDay.getOrDefault(d, 0L))
                    .aiRequests(aiByDay.getOrDefault(d, 0L))
                    .activities(actByDay.getOrDefault(d, 0L))
                    .build());
        }
        return points;
    }

    private Map<LocalDate, Long> queryDailyCounts(String tableKey, LocalDate startDate) {
        Map<LocalDate, Long> map = new HashMap<>();
        String staticSql = DAILY_TREND_SQL_BY_TABLE.get(tableKey);
        if (staticSql == null) {
            return map;
        }
        try {
            jdbcTemplate.query(staticSql, rs -> {
                java.sql.Date sqlDate = rs.getDate("d");
                if (sqlDate != null) {
                    map.put(sqlDate.toLocalDate(), rs.getLong("cnt"));
                }
            }, java.sql.Date.valueOf(startDate));
        } catch (Exception ex) {
            log.debug("Khong the truy van thong ke ngay cho bang {}: {}", tableKey, ex.getMessage());
        }
        return map;
    }

    // ══════════════════════════════════════════════════════════════════════════
    // 2. USER ACCOUNT MANAGEMENT
    // ══════════════════════════════════════════════════════════════════════════

    @Transactional(readOnly = true)
    public AdminDto.UserListResponse listUsers(String search, String status, String role, String provider, int page, int size) {
        int safePage = SqlInjectionSecurityGuard.clampPageIndex(page);
        int safeSize = SqlInjectionSecurityGuard.clampPageSize(size, 5, 100);
        String normSearch = SqlInjectionSecurityGuard.sanitizeSearchKeyword(search, 160).toLowerCase(Locale.ROOT);
        String normStatus = SqlInjectionSecurityGuard.sanitizeFilterToken(status, Set.of("ALL", "ACTIVE", "LOCKED"), "ALL");
        String normRole = SqlInjectionSecurityGuard.sanitizeFilterToken(role, Set.of("ALL", "ADMIN", "USER"), "ALL");
        String normProvider = SqlInjectionSecurityGuard.sanitizeFilterToken(provider, Set.of("ALL", "LOCAL", "GOOGLE"), "ALL");

        List<NguoiDung> allUsers = userRepository.findAll();

        // Preload aggregated stats in 4 fast single-shot queries (zero N+1)
        Map<Long, Long> taskCounts = queryGroupedCounts("SELECT \"NguoiDungId\", COUNT(*) FROM congviec GROUP BY \"NguoiDungId\"");
        Map<Long, Long> wsCounts = queryGroupedCounts("SELECT \"NguoiDungId\", COUNT(*) FROM khonggianlamviec GROUP BY \"NguoiDungId\"");
        Map<Long, Long> sessionCounts = queryGroupedCounts("SELECT \"NguoiDungId\", COUNT(*) FROM phiendangnhap WHERE COALESCE(\"ThuHoi\", false) = false GROUP BY \"NguoiDungId\"");
        Map<Long, Long> aiCounts = queryGroupedCounts("SELECT \"NguoiDungId\", COUNT(*) FROM nhatkyai GROUP BY \"NguoiDungId\"");
        Map<Long, OffsetDateTime> lastActiveMap = queryLastActiveMap();

        long totalAll = allUsers.size();
        long activeCount = allUsers.stream().filter(u -> Boolean.TRUE.equals(u.getIsActive())).count();
        long lockedCount = totalAll - activeCount;
        long adminCount = allUsers.stream().filter(this::hasAdminRole).count();

        List<NguoiDung> filtered = allUsers.stream()
                .filter(u -> {
                    if (!normSearch.isEmpty()) {
                        String em = u.getEmail() != null ? u.getEmail().toLowerCase(Locale.ROOT) : "";
                        String fn = u.getFullName() != null ? u.getFullName().toLowerCase(Locale.ROOT) : "";
                        String ph = u.getPhoneNumber() != null ? u.getPhoneNumber().toLowerCase(Locale.ROOT) : "";
                        if (!em.contains(normSearch) && !fn.contains(normSearch) && !ph.contains(normSearch)) {
                            return false;
                        }
                    }
                    if ("ACTIVE".equals(normStatus) && !Boolean.TRUE.equals(u.getIsActive())) return false;
                    if ("LOCKED".equals(normStatus) && Boolean.TRUE.equals(u.getIsActive())) return false;
                    if ("ADMIN".equals(normRole) || "ROLE_ADMIN".equals(normRole)) {
                        if (!hasAdminRole(u)) return false;
                    } else if ("USER".equals(normRole) || "ROLE_USER".equals(normRole)) {
                        if (hasAdminRole(u)) return false;
                    }
                    if ("LOCAL".equals(normProvider) && !"LOCAL".equalsIgnoreCase(u.getAuthProvider())) return false;
                    if ("GOOGLE".equals(normProvider) && (u.getAuthProvider() == null || !u.getAuthProvider().toUpperCase(Locale.ROOT).contains("GOOGLE"))) return false;
                    return true;
                })
                .sorted(Comparator
                        .comparing(this::hasAdminRole).reversed()
                        .thenComparing(NguoiDung::getCreatedAt, Comparator.nullsLast(Comparator.reverseOrder()))
                        .thenComparing(NguoiDung::getId, Comparator.reverseOrder()))
                .toList();

        long totalElements = filtered.size();
        int totalPages = Math.max(1, (int) Math.ceil((double) totalElements / safeSize));
        int fromIdx = Math.min(safePage * safeSize, filtered.size());
        int toIdx = Math.min(fromIdx + safeSize, filtered.size());

        List<AdminDto.UserSummaryItem> items = filtered.subList(fromIdx, toIdx).stream()
                .map(u -> toUserSummary(u, taskCounts, wsCounts, sessionCounts, aiCounts, lastActiveMap))
                .toList();

        return AdminDto.UserListResponse.builder()
                .items(items)
                .totalElements(totalElements)
                .totalPages(totalPages)
                .page(safePage)
                .size(safeSize)
                .totalAll(totalAll)
                .activeCount(activeCount)
                .lockedCount(lockedCount)
                .adminCount(adminCount)
                .build();
    }

    @Transactional(readOnly = true)
    public AdminDto.UserDetailResponse getUserDetail(Long targetUserId) {
        NguoiDung user = userRepository.findById(targetUserId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy tài khoản #" + targetUserId));

        long taskCount = queryLong("SELECT COUNT(*) FROM congviec WHERE \"NguoiDungId\" = ?", targetUserId);
        long wsCount = queryLong("SELECT COUNT(*) FROM khonggianlamviec WHERE \"NguoiDungId\" = ?", targetUserId);
        long noteCount = queryLong("SELECT COUNT(*) FROM ghichu WHERE \"NguoiDungId\" = ? AND COALESCE(\"DaXoa\", false) = false", targetUserId);
        long aiCount = aiSchedulingLogRepository.countByUserId(targetUserId);
        List<PhienDangNhap> sessions = userSessionRepository.findByUserIdAndIsRevokedFalseOrderByLastActiveAtDesc(targetUserId);
        List<LichSuMedia> media = mediaHistoryRepository.findByUserIdOrderByCreatedAtDesc(targetUserId);
        long mediaBytes = media.stream().mapToLong(m -> m.getFileSize() != null ? m.getFileSize() : 0L).sum();

        OffsetDateTime lastActive = sessions.stream()
                .map(PhienDangNhap::getLastActiveAt)
                .filter(Objects::nonNull)
                .max(OffsetDateTime::compareTo)
                .orElse(user.getUpdatedAt());

        AdminDto.UserSummaryItem summary = AdminDto.UserSummaryItem.builder()
                .id(user.getId())
                .email(user.getEmail())
                .fullName(user.getFullName())
                .phone(user.getPhoneNumber())
                .avatarUrl(user.getAvatarUrl())
                .authProvider(user.getAuthProvider())
                .active(Boolean.TRUE.equals(user.getIsActive()))
                .emailVerified(Boolean.TRUE.equals(user.getIsEmailVerified()))
                .admin(hasAdminRole(user))
                .roles(user.getRoles().stream().map(VaiTro::getName).sorted().toList())
                .taskCount(taskCount)
                .workspaceCount(wsCount)
                .activeSessionCount(sessions.size())
                .aiRequestCount(aiCount)
                .lastActiveAt(lastActive)
                .createdAt(user.getCreatedAt())
                .updatedAt(user.getUpdatedAt())
                .build();

        List<AuthDto.UserSessionResponse> sessionResponses = sessions.stream()
                .map(s -> AuthDto.UserSessionResponse.builder()
                        .id(s.getId())
                        .deviceName(s.getDeviceName())
                        .deviceType(s.getDeviceType())
                        .browser(s.getBrowser())
                        .operatingSystem(s.getOperatingSystem())
                        .ipAddress(s.getIpAddress())
                        .location(s.getLocation())
                        .createdAt(s.getCreatedAt() != null ? s.getCreatedAt().toString() : null)
                        .lastActiveAt(s.getLastActiveAt() != null ? s.getLastActiveAt().toString() : null)
                        .current(false)
                        .build())
                .toList();

        List<AdminDto.ActivityLogItem> recentLogs = activityLogRepository.findTop20ByUserIdOrderByCreatedAtDesc(targetUserId)
                .stream()
                .map(this::toActivityLogItem)
                .toList();

        return AdminDto.UserDetailResponse.builder()
                .summary(summary)
                .noteCount(noteCount)
                .mediaCount(media.size())
                .mediaBytes(mediaBytes)
                .mediaSizeFormatted(formatBytes(mediaBytes))
                .activeSessions(sessionResponses)
                .recentActivities(recentLogs)
                .build();
    }

    @Transactional
    public AdminDto.UserSummaryItem createUser(Long adminId, AdminDto.CreateUserRequest req, HttpServletRequest servletRequest) {
        String trimmedEmail = req.getEmail().trim().toLowerCase(Locale.ROOT);
        if (userRepository.existsByEmailIgnoreCase(trimmedEmail) || userRepository.existsByEmail(trimmedEmail)) {
            throw new IllegalArgumentException("Email này đã tồn tại trong hệ thống.");
        }
        String rawPw = req.getPassword();
        if (rawPw == null || rawPw.length() < 8 || rawPw.length() > 50
                || rawPw.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 72) {
            throw new IllegalArgumentException("Mật khẩu phải từ 8 đến 50 ký tự.");
        }

        VaiTro userRole = roleRepository.findByName("ROLE_USER")
                .orElseGet(() -> roleRepository.save(VaiTro.builder().name("ROLE_USER").description("Người dùng thông thường").build()));
        Set<VaiTro> roles = new HashSet<>();
        roles.add(userRole);
        if (req.isAdmin()) {
            VaiTro adminRole = roleRepository.findByName("ROLE_ADMIN")
                    .orElseGet(() -> roleRepository.save(VaiTro.builder().name("ROLE_ADMIN").description("Quản trị viên hệ thống").build()));
            roles.add(adminRole);
        }

        NguoiDung saved = userRepository.save(NguoiDung.builder()
                .email(trimmedEmail)
                .fullName(req.getFullName().trim())
                .passwordHash(passwordEncoder.encode(rawPw))
                .authProvider("LOCAL")
                .isActive(req.getActive() == null || req.getActive())
                .isEmailVerified(true)
                .roles(roles)
                .createdAt(OffsetDateTime.now(VIETNAM_ZONE))
                .updatedAt(OffsetDateTime.now(VIETNAM_ZONE))
                .build());

        activityLogService.logAdminAction(
                adminId,
                resolveEmail(adminId),
                "ADMIN_USER_CREATE",
                "Tạo mới tài khoản " + saved.getEmail() + (req.isAdmin() ? " (Quản trị viên)" : " (Người dùng)"),
                "SUCCESS",
                servletRequest,
                Map.of("targetUserId", saved.getId(), "targetEmail", saved.getEmail(), "admin", req.isAdmin())
        );

        return toUserSummary(saved, Map.of(), Map.of(), Map.of(), Map.of(), Map.of());
    }

    @Transactional
    public AdminDto.UserSummaryItem updateUserStatus(Long adminId, Long targetUserId, boolean active, HttpServletRequest servletRequest) {
        if (adminId.equals(targetUserId) && !active) {
            throw new IllegalArgumentException("Bạn không thể tự khóa tài khoản quản trị của chính mình.");
        }
        NguoiDung target = userRepository.findById(targetUserId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy tài khoản #" + targetUserId));

        if (!active && hasAdminRole(target) && countActiveAdminsExcept(targetUserId) == 0) {
            throw new IllegalArgumentException("Không thể khóa tài khoản Quản trị viên hoạt động cuối cùng của hệ thống.");
        }

        target.setIsActive(active);
        target.setUpdatedAt(OffsetDateTime.now(VIETNAM_ZONE));
        NguoiDung saved = userRepository.save(target);

        if (!active) {
            userSessionRepository.revokeOtherSessions(targetUserId, null);
        }

        activityLogService.logAdminAction(
                adminId,
                resolveEmail(adminId),
                active ? "ADMIN_USER_UNLOCK" : "ADMIN_USER_LOCK",
                (active ? "Mở khóa tài khoản " : "Khóa tài khoản ") + saved.getEmail(),
                "SUCCESS",
                servletRequest,
                Map.of("targetUserId", saved.getId(), "targetEmail", saved.getEmail(), "active", active)
        );

        return toUserSummary(saved, Map.of(), Map.of(), Map.of(), Map.of(), Map.of());
    }

    @Transactional
    public AdminDto.UserSummaryItem updateUserRole(Long adminId, Long targetUserId, boolean makeAdmin, HttpServletRequest servletRequest) {
        if (adminId.equals(targetUserId) && !makeAdmin) {
            throw new IllegalArgumentException("Bạn không thể tự tước quyền Quản trị viên của chính mình.");
        }
        NguoiDung target = userRepository.findById(targetUserId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy tài khoản #" + targetUserId));

        if (!makeAdmin && hasAdminRole(target) && countActiveAdminsExcept(targetUserId) == 0) {
            throw new IllegalArgumentException("Phải giữ lại ít nhất 1 Quản trị viên đang hoạt động trong hệ thống.");
        }

        VaiTro userRole = roleRepository.findByName("ROLE_USER")
                .orElseGet(() -> roleRepository.save(VaiTro.builder().name("ROLE_USER").description("Người dùng thông thường").build()));
        Set<VaiTro> nextRoles = new HashSet<>();
        nextRoles.add(userRole);
        if (makeAdmin) {
            VaiTro adminRole = roleRepository.findByName("ROLE_ADMIN")
                    .orElseGet(() -> roleRepository.save(VaiTro.builder().name("ROLE_ADMIN").description("Quản trị viên hệ thống").build()));
            nextRoles.add(adminRole);
        }
        target.setRoles(nextRoles);
        target.setUpdatedAt(OffsetDateTime.now(VIETNAM_ZONE));
        NguoiDung saved = userRepository.save(target);

        activityLogService.logAdminAction(
                adminId,
                resolveEmail(adminId),
                "ADMIN_ROLE_CHANGE",
                (makeAdmin ? "Cấp quyền Quản trị viên cho " : "Thu hồi quyền Quản trị viên của ") + saved.getEmail(),
                "SUCCESS",
                servletRequest,
                Map.of("targetUserId", saved.getId(), "targetEmail", saved.getEmail(), "isAdmin", makeAdmin)
        );

        return toUserSummary(saved, Map.of(), Map.of(), Map.of(), Map.of(), Map.of());
    }

    @Transactional
    public int revokeUserSessions(Long adminId, Long targetUserId, HttpServletRequest servletRequest) {
        NguoiDung target = userRepository.findById(targetUserId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy tài khoản #" + targetUserId));
        String keepSid = adminId.equals(targetUserId)
                ? (String) servletRequest.getAttribute("smarttask.sessionId")
                : null;
        int revoked = userSessionRepository.revokeOtherSessions(targetUserId, keepSid);

        activityLogService.logAdminAction(
                adminId,
                resolveEmail(adminId),
                "ADMIN_SESSION_REVOKE",
                "Thu hồi " + revoked + " phiên đăng nhập của tài khoản " + target.getEmail(),
                "SUCCESS",
                servletRequest,
                Map.of("targetUserId", targetUserId, "revokedCount", revoked)
        );
        return revoked;
    }

    @Transactional
    public void deleteUser(Long adminId, Long targetUserId, HttpServletRequest servletRequest) {
        if (adminId.equals(targetUserId)) {
            throw new IllegalArgumentException("Bạn không thể tự xóa tài khoản quản trị của chính mình.");
        }
        NguoiDung target = userRepository.findById(targetUserId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy tài khoản #" + targetUserId));

        if (hasAdminRole(target) && countActiveAdminsExcept(targetUserId) == 0) {
            throw new IllegalArgumentException("Không thể xóa tài khoản Quản trị viên hoạt động cuối cùng.");
        }

        String targetEmail = target.getEmail();

        // Giải phóng khóa ngoại congviec -> danhmuc (ON DELETE RESTRICT) trước khi xóa user
        jdbcTemplate.update("""
                DELETE FROM congviec
                WHERE "NguoiDungId" = ?
                   OR "KhongGianId" IN (SELECT "id" FROM khonggianlamviec WHERE "NguoiDungId" = ?)
                """, targetUserId, targetUserId);
        jdbcTemplate.update("DELETE FROM khoithoigian WHERE \"NguoiDungId\" = ?", targetUserId);
        jdbcTemplate.update("DELETE FROM danhmuc WHERE \"NguoiDungId\" = ?", targetUserId);
        jdbcTemplate.update("DELETE FROM khonggianlamviec WHERE \"NguoiDungId\" = ?", targetUserId);
        userRepository.delete(target);

        activityLogService.logAdminAction(
                adminId,
                resolveEmail(adminId),
                "ADMIN_USER_DELETE",
                "Đã xóa vĩnh viễn tài khoản " + targetEmail + " (#" + targetUserId + ")",
                "SUCCESS",
                servletRequest,
                Map.of("deletedUserId", targetUserId, "deletedEmail", targetEmail)
        );
    }

    // ══════════════════════════════════════════════════════════════════════════
    // 3. ACTIVITY LOGS MANAGEMENT
    // ══════════════════════════════════════════════════════════════════════════

    @Transactional(readOnly = true)
    public AdminDto.ActivityLogListResponse getActivityLogs(
            String module,
            String status,
            Long userId,
            String search,
            String fromDateStr,
            String toDateStr,
            int page,
            int size) {
        int safePage = SqlInjectionSecurityGuard.clampPageIndex(page);
        int safeSize = SqlInjectionSecurityGuard.clampPageSize(size, 10, 100);
        Pageable pageable = PageRequest.of(safePage, safeSize);

        OffsetDateTime fromDate = MIN_DATE;
        OffsetDateTime toDate = MAX_DATE;
        if (fromDateStr != null && !fromDateStr.isBlank()) {
            try {
                fromDate = LocalDate.parse(fromDateStr.trim()).atStartOfDay(VIETNAM_ZONE).toOffsetDateTime();
            } catch (Exception ignored) {
            }
        }
        if (toDateStr != null && !toDateStr.isBlank()) {
            try {
                toDate = LocalDate.parse(toDateStr.trim()).plusDays(1).atStartOfDay(VIETNAM_ZONE).toOffsetDateTime().minusSeconds(1);
            } catch (Exception ignored) {
            }
        }

        String safeModule = SqlInjectionSecurityGuard.sanitizeSearchKeyword(module, 40);
        String safeStatus = SqlInjectionSecurityGuard.sanitizeSearchKeyword(status, 40);
        String safeLikeSearch = SqlInjectionSecurityGuard.sanitizeAndEscapeLikePattern(search, 160);

        Page<NhatKyHoatDong> result = activityLogRepository.searchLogs(
                safeModule,
                safeStatus,
                userId != null ? userId : -1L,
                safeLikeSearch,
                fromDate,
                toDate,
                pageable
        );

        OffsetDateTime since24h = OffsetDateTime.now(VIETNAM_ZONE).minusHours(24);
        long last24hCount = activityLogRepository.countByCreatedAtAfter(since24h);
        long failedLast24hCount = activityLogRepository.countByStatusAndCreatedAtAfter("FAILED", since24h);

        return AdminDto.ActivityLogListResponse.builder()
                .items(result.getContent().stream().map(this::toActivityLogItem).toList())
                .totalElements(result.getTotalElements())
                .totalPages(Math.max(1, result.getTotalPages()))
                .page(safePage)
                .size(safeSize)
                .last24hCount(last24hCount)
                .failedLast24hCount(failedLast24hCount)
                .build();
    }

    @Transactional
    public void deleteActivityLog(Long adminId, Long logId, HttpServletRequest request) {
        if (!activityLogRepository.existsById(logId)) {
            throw new ResourceNotFoundException("Không tìm thấy bản ghi nhật ký #" + logId);
        }
        activityLogRepository.deleteById(logId);
        activityLogService.logAdminAction(
                adminId,
                resolveEmail(adminId),
                "ADMIN_LOG_DELETE",
                "Xóa bản ghi nhật ký hoạt động #" + logId,
                "SUCCESS",
                request,
                Map.of("deletedLogId", logId)
        );
    }

    @Transactional
    public int purgeOldActivityLogs(Long adminId, int olderThanDays, HttpServletRequest request) {
        int safeDays = Math.max(1, olderThanDays);
        OffsetDateTime cutoff = OffsetDateTime.now(VIETNAM_ZONE).minusDays(safeDays);
        int deleted = activityLogRepository.deleteOlderThan(cutoff);
        activityLogService.logAdminAction(
                adminId,
                resolveEmail(adminId),
                "ADMIN_LOG_PURGE",
                "Dọn dẹp " + deleted + " nhật ký hoạt động cũ hơn " + safeDays + " ngày",
                "SUCCESS",
                request,
                Map.of("olderThanDays", safeDays, "deletedCount", deleted)
        );
        return deleted;
    }

    // ══════════════════════════════════════════════════════════════════════════
    // 4. AI USAGE & MODEL MONITORING
    // ══════════════════════════════════════════════════════════════════════════

    @Transactional(readOnly = true)
    public AdminDto.AiStatsResponse getAiStats() {
        long totalRequests = queryLong("SELECT COUNT(*) FROM nhatkyai");
        long successCount = queryLong("SELECT COUNT(*) FROM nhatkyai WHERE UPPER(\"TrangThai\") = 'SUCCESS'");
        long partialCount = queryLong("SELECT COUNT(*) FROM nhatkyai WHERE UPPER(\"TrangThai\") = 'PARTIALLY_APPLIED'");
        long failedCount = queryLong("SELECT COUNT(*) FROM nhatkyai WHERE UPPER(\"TrangThai\") = 'FAILED'");
        double successRate = totalRequests > 0
                ? Math.round(((successCount + partialCount) * 1000.0) / totalRequests) / 10.0
                : 100.0;

        long last24h = queryLong("SELECT COUNT(*) FROM nhatkyai WHERE \"NgayTao\" >= NOW() - INTERVAL '24 hours'");
        long last7d = queryLong("SELECT COUNT(*) FROM nhatkyai WHERE \"NgayTao\" >= NOW() - INTERVAL '7 days'");
        long totalTokens = queryLong("SELECT COALESCE(SUM(\"SoToken\"), 0) FROM nhatkyai");
        long avgTokens = totalRequests > 0 ? Math.round((double) totalTokens / totalRequests) : 0L;
        long avgExecMs = queryLong("SELECT COALESCE(ROUND(AVG(\"ThoiGianXuLyMs\")), 0) FROM nhatkyai");

        List<AdminDto.AiActionBreakdown> byAction = jdbcTemplate.query("""
                SELECT COALESCE("LoaiHanhDong", 'UNKNOWN') AS action_type,
                       COUNT(*) AS cnt,
                       SUM(CASE WHEN UPPER("TrangThai") IN ('SUCCESS', 'PARTIALLY_APPLIED') THEN 1 ELSE 0 END) AS ok_cnt,
                       SUM(CASE WHEN UPPER("TrangThai") = 'FAILED' THEN 1 ELSE 0 END) AS fail_cnt,
                       COALESCE(SUM("SoToken"), 0) AS tokens,
                       COALESCE(ROUND(AVG("ThoiGianXuLyMs")), 0) AS avg_ms
                FROM nhatkyai
                GROUP BY "LoaiHanhDong"
                ORDER BY cnt DESC
                """, (rs, rowNum) -> AdminDto.AiActionBreakdown.builder()
                .actionType(rs.getString("action_type"))
                .count(rs.getLong("cnt"))
                .successCount(rs.getLong("ok_cnt"))
                .failedCount(rs.getLong("fail_cnt"))
                .totalTokens(rs.getLong("tokens"))
                .avgExecutionMs(rs.getLong("avg_ms"))
                .build());

        List<AdminDto.AiTopUserItem> topUsers = jdbcTemplate.query("""
                SELECT u."id" AS uid, u."Email" AS email, u."HoVaTen" AS full_name,
                       COUNT(a."id") AS cnt,
                       COALESCE(SUM(a."SoToken"), 0) AS tokens,
                       MAX(a."NgayTao") AS last_used
                FROM nhatkyai a
                JOIN nguoidung u ON u."id" = a."NguoiDungId"
                GROUP BY u."id", u."Email", u."HoVaTen"
                ORDER BY cnt DESC, tokens DESC
                LIMIT 10
                """, (rs, rowNum) -> {
            Timestamp ts = rs.getTimestamp("last_used");
            OffsetDateTime lastUsed = ts != null ? ts.toInstant().atZone(VIETNAM_ZONE).toOffsetDateTime() : null;
            return AdminDto.AiTopUserItem.builder()
                    .userId(rs.getLong("uid"))
                    .email(rs.getString("email"))
                    .fullName(rs.getString("full_name"))
                    .requestCount(rs.getLong("cnt"))
                    .totalTokens(rs.getLong("tokens"))
                    .lastUsedAt(lastUsed)
                    .build();
        });

        LocalDate today = LocalDate.now(VIETNAM_ZONE);
        LocalDate startDate = today.minusDays(13);
        Map<LocalDate, long[]> dailyAiMap = new HashMap<>();
        try {
            jdbcTemplate.query("""
                    SELECT DATE("NgayTao" AT TIME ZONE 'Asia/Ho_Chi_Minh') AS d,
                           COUNT(*) AS cnt,
                           COALESCE(SUM("SoToken"), 0) AS tokens,
                           SUM(CASE WHEN UPPER("TrangThai") = 'FAILED' THEN 1 ELSE 0 END) AS fail_cnt
                    FROM nhatkyai
                    WHERE DATE("NgayTao" AT TIME ZONE 'Asia/Ho_Chi_Minh') >= ?
                    GROUP BY d ORDER BY d
                    """, rs -> {
                java.sql.Date sqlDate = rs.getDate("d");
                if (sqlDate != null) {
                    dailyAiMap.put(sqlDate.toLocalDate(), new long[]{
                            rs.getLong("cnt"), rs.getLong("tokens"), rs.getLong("fail_cnt")
                    });
                }
            }, java.sql.Date.valueOf(startDate));
        } catch (Exception ignored) {
        }

        List<AdminDto.AiDailyPoint> dailyPoints = new ArrayList<>();
        for (int i = 0; i < 14; i++) {
            LocalDate d = startDate.plusDays(i);
            long[] vals = dailyAiMap.getOrDefault(d, new long[]{0L, 0L, 0L});
            dailyPoints.add(AdminDto.AiDailyPoint.builder()
                    .date(d.toString())
                    .label(d.format(SHORT_DAY_FMT))
                    .requests(vals[0])
                    .tokens(vals[1])
                    .failed(vals[2])
                    .build());
        }

        CaiDatHeThong sys = systemSettingService.getSettings();

        return AdminDto.AiStatsResponse.builder()
                .totalRequests(totalRequests)
                .successCount(successCount)
                .failedCount(failedCount)
                .partialCount(partialCount)
                .successRate(successRate)
                .requestsLast24h(last24h)
                .requestsLast7Days(last7d)
                .totalTokens(totalTokens)
                .avgTokensPerRequest(avgTokens)
                .avgExecutionMs(avgExecMs)
                .aiEnabled(!Boolean.FALSE.equals(sys.getAiEnabled()))
                .aiDailyLimitPerUser(sys.getAiDailyLimitPerUser() != null ? sys.getAiDailyLimitPerUser() : 0)
                .groqFallbackEnabled(!Boolean.FALSE.equals(sys.getGroqFallbackEnabled()))
                .byActionType(byAction)
                .topUsers(topUsers)
                .dailyUsage(dailyPoints)
                .modelRotationStatus(geminiApiClient.getRotationStatus())
                .build();
    }

    @Transactional(readOnly = true)
    public AdminDto.AiLogListResponse getAiLogs(String actionType, String status, Long userId, String search, int page, int size) {
        int safePage = SqlInjectionSecurityGuard.clampPageIndex(page);
        int safeSize = SqlInjectionSecurityGuard.clampPageSize(size, 10, 100);
        String safeActionType = SqlInjectionSecurityGuard.sanitizeSearchKeyword(actionType, 60);
        String safeStatus = SqlInjectionSecurityGuard.sanitizeSearchKeyword(status, 40);
        String safeLikeSearch = SqlInjectionSecurityGuard.sanitizeAndEscapeLikePattern(search, 160);

        Page<NhatKyAi> result = aiSchedulingLogRepository.searchAiLogs(
                safeActionType,
                safeStatus,
                userId != null ? userId : -1L,
                safeLikeSearch,
                PageRequest.of(safePage, safeSize)
        );

        Map<Long, NguoiDung> userMap = new HashMap<>();
        List<Long> uids = result.getContent().stream().map(NhatKyAi::getUserId).filter(Objects::nonNull).distinct().toList();
        if (!uids.isEmpty()) {
            userRepository.findAllById(uids).forEach(u -> userMap.put(u.getId(), u));
        }

        List<AdminDto.AiLogItem> items = result.getContent().stream().map(n -> {
            NguoiDung u = userMap.get(n.getUserId());
            return AdminDto.AiLogItem.builder()
                    .id(n.getId())
                    .userId(n.getUserId())
                    .userEmail(u != null ? u.getEmail() : ("User #" + n.getUserId()))
                    .userFullName(u != null ? u.getFullName() : "N/A")
                    .actionType(n.getActionType())
                    .promptInput(n.getPromptInput())
                    .aiResponse(n.getAiResponse())
                    .status(n.getStatus())
                    .tokenCount(n.getTokenCount())
                    .executionTimeMs(n.getExecutionTimeMs())
                    .createdAt(n.getCreatedAt())
                    .build();
        }).toList();

        return AdminDto.AiLogListResponse.builder()
                .items(items)
                .totalElements(result.getTotalElements())
                .totalPages(Math.max(1, result.getTotalPages()))
                .page(safePage)
                .size(safeSize)
                .build();
    }

    public Map<String, Object> resetAiModelHealth(Long adminId, HttpServletRequest request) {
        geminiApiClient.resetHealthAndRediscover();
        activityLogService.logAdminAction(
                adminId,
                resolveEmail(adminId),
                "ADMIN_AI_RESET",
                "Đặt lại bộ đếm cooldown và làm mới trạng thái model AI",
                "SUCCESS",
                request,
                null
        );
        return geminiApiClient.getRotationStatus();
    }

    // ══════════════════════════════════════════════════════════════════════════
    // 5. SYSTEM DATA STORAGE MANAGEMENT
    // ══════════════════════════════════════════════════════════════════════════

    @Transactional(readOnly = true)
    public AdminDto.StorageOverviewResponse getStorageOverview() {
        String dbName = "quanlycongviec_db";
        try {
            String n = jdbcTemplate.queryForObject("SELECT current_database()", String.class);
            if (n != null) dbName = n;
        } catch (Exception ignored) {
        }
        String dbVersion = "PostgreSQL";
        try {
            String v = jdbcTemplate.queryForObject("SELECT version()", String.class);
            if (v != null) {
                int comma = v.indexOf(',');
                dbVersion = comma > 0 ? v.substring(0, comma) : v;
            }
        } catch (Exception ignored) {
        }

        long dbSizeBytes = queryLong("SELECT pg_database_size(current_database())");

        List<String> tableNames = jdbcTemplate.queryForList("""
                SELECT table_name FROM information_schema.tables
                WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
                ORDER BY table_name
                """, String.class);

        // Truy vấn dung lượng toàn bộ bảng PostgreSQL trong 1 lần duy nhất + lập chỉ mục HashMap (loại bỏ 23 query N+1)
        Map<String, long[]> sizeMetricsByTable = new HashMap<>(tableNames.size() * 2);
        try {
            jdbcTemplate.query("""
                    SELECT c.relname AS tbl,
                           pg_total_relation_size(c.oid) AS total_b,
                           pg_relation_size(c.oid) AS data_b,
                           pg_indexes_size(c.oid) AS idx_b
                    FROM pg_catalog.pg_class c
                    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
                    WHERE n.nspname = 'public' AND c.relkind = 'r'
                    """, rs -> {
                String tbl = rs.getString("tbl");
                if (tbl != null) {
                    sizeMetricsByTable.put(tbl, new long[]{
                            rs.getLong("total_b"),
                            rs.getLong("data_b"),
                            rs.getLong("idx_b")
                    });
                }
            });
        } catch (Exception ex) {
            log.debug("Khong the nap hang loat dung luong bang PostgreSQL: {}", ex.getMessage());
        }

        List<AdminDto.TableStorageItem> tables = new ArrayList<>(tableNames.size());
        long totalRows = 0L;
        long totalTablesBytes = 0L;

        for (String table : tableNames) {
            long rowCount = 0L;
            long[] bytesTriple = sizeMetricsByTable.getOrDefault(table, new long[]{0L, 0L, 0L});
            long totalBytes = bytesTriple[0];
            long dataBytes = bytesTriple[1];
            long indexBytes = bytesTriple[2];
            try {
                // Xác thực định danh bảng bằng SqlInjectionSecurityGuard trước khi đếm dòng (chống SQLi tầng 2)
                String safeQuoted = SqlInjectionSecurityGuard.quoteSafeSqlIdentifier(table);
                Long rc = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM " + safeQuoted, Long.class);
                rowCount = rc != null ? rc : 0L;
            } catch (Exception ex) {
                log.debug("Khong the dem so dong bang {}: {}", table, ex.getMessage());
            }
            totalRows += rowCount;
            totalTablesBytes += totalBytes;
            tables.add(AdminDto.TableStorageItem.builder()
                    .tableName(table)
                    .displayName(TABLE_LABELS.getOrDefault(table, table))
                    .rowCount(rowCount)
                    .totalBytes(totalBytes)
                    .dataBytes(dataBytes)
                    .indexBytes(indexBytes)
                    .totalSizeFormatted(formatBytes(totalBytes))
                    .sharePercent(0)
                    .build());
        }

        final long denom = Math.max(1L, totalTablesBytes);
        tables.forEach(t -> t.setSharePercent(Math.round((t.getTotalBytes() * 1000.0) / denom) / 10.0));
        tables.sort(Comparator.comparingLong(AdminDto.TableStorageItem::getTotalBytes).reversed());

        DiskUsageSummary disk = scanUploadDisk();

        long softDeletedNotes = queryLong("SELECT COUNT(*) FROM ghichu WHERE \"DaXoa\" = true");
        long softDeletedNotifications = queryLong("SELECT COUNT(*) FROM thongbao WHERE \"DaXoa\" = true");
        long revokedSessions = queryLong("SELECT COUNT(*) FROM phiendangnhap WHERE \"ThuHoi\" = true");

        List<AdminDto.UserStorageItem> topMediaUsers = jdbcTemplate.query("""
                SELECT u."id" AS uid, u."Email" AS email, u."HoVaTen" AS full_name,
                       COUNT(m."id") AS cnt, COALESCE(SUM(m."KichThuoc"), 0) AS bytes
                FROM lich_su_media m
                JOIN nguoidung u ON u."id" = m."NguoiDungId"
                GROUP BY u."id", u."Email", u."HoVaTen"
                ORDER BY bytes DESC, cnt DESC
                LIMIT 10
                """, (rs, rowNum) -> {
            long bytes = rs.getLong("bytes");
            return AdminDto.UserStorageItem.builder()
                    .userId(rs.getLong("uid"))
                    .email(rs.getString("email"))
                    .fullName(rs.getString("full_name"))
                    .fileCount(rs.getLong("cnt"))
                    .totalBytes(bytes)
                    .totalSizeFormatted(formatBytes(bytes))
                    .build();
        });

        Path uploadRoot = Paths.get(uploadDir).toAbsolutePath().normalize();
        List<LichSuMedia> recentMedia = mediaHistoryRepository.findTop30ByOrderByCreatedAtDesc();
        Map<Long, String> emailById = new HashMap<>();
        List<Long> mediaUids = recentMedia.stream().map(LichSuMedia::getUserId).distinct().toList();
        if (!mediaUids.isEmpty()) {
            userRepository.findAllById(mediaUids).forEach(u -> emailById.put(u.getId(), u.getEmail()));
        }

        List<AdminDto.MediaRecordItem> recentMediaItems = recentMedia.stream().map(m -> {
            long sz = m.getFileSize() != null ? m.getFileSize() : 0L;
            boolean exists = checkUploadUrlExists(uploadRoot, m.getUrl());
            return AdminDto.MediaRecordItem.builder()
                    .id(m.getId())
                    .userId(m.getUserId())
                    .userEmail(emailById.getOrDefault(m.getUserId(), "User #" + m.getUserId()))
                    .mediaType(m.getMediaType())
                    .url(m.getUrl())
                    .fileName(m.getFileName())
                    .fileSize(sz)
                    .fileSizeFormatted(formatBytes(sz))
                    .fileExistsOnDisk(exists)
                    .createdAt(m.getCreatedAt())
                    .build();
        }).toList();

        return AdminDto.StorageOverviewResponse.builder()
                .databaseName(dbName)
                .databaseVersion(dbVersion)
                .databaseSizeBytes(dbSizeBytes)
                .databaseSizeFormatted(formatBytes(dbSizeBytes))
                .totalTables(tables.size())
                .totalRows(totalRows)
                .tables(tables)
                .uploadTotalBytes(disk.totalBytes())
                .uploadTotalFormatted(formatBytes(disk.totalBytes()))
                .uploadFileCount(disk.totalFiles())
                .avatarBytes(disk.avatarBytes())
                .avatarFileCount(disk.avatarFiles())
                .backgroundBytes(disk.backgroundBytes())
                .backgroundFileCount(disk.backgroundFiles())
                .orphanFileCount(disk.orphanFiles().size())
                .orphanBytes(disk.orphanBytes())
                .orphanSizeFormatted(formatBytes(disk.orphanBytes()))
                .orphanFileNames(disk.orphanFiles().stream().limit(25).toList())
                .softDeletedNotesCount(softDeletedNotes)
                .softDeletedNotificationsCount(softDeletedNotifications)
                .revokedSessionsCount(revokedSessions)
                .topMediaUsers(topMediaUsers)
                .recentMediaFiles(recentMediaItems)
                .build();
    }

    @Transactional
    public Map<String, Object> cleanupOrphanFiles(Long adminId, HttpServletRequest request) {
        DiskUsageSummary disk = scanUploadDisk();
        Path uploadRoot = Paths.get(uploadDir).toAbsolutePath().normalize();
        int deletedFiles = 0;
        long reclaimedBytes = 0L;

        for (String rel : disk.orphanFiles()) {
            try {
                Path target = uploadRoot.resolve(rel).normalize();
                if (target.startsWith(uploadRoot) && Files.isRegularFile(target)) {
                    long sz = Files.size(target);
                    if (Files.deleteIfExists(target)) {
                        deletedFiles++;
                        reclaimedBytes += sz;
                    }
                }
            } catch (Exception ex) {
                log.warn("Khong the xoa tep rac {}: {}", rel, ex.getMessage());
            }
        }

        activityLogService.logAdminAction(
                adminId,
                resolveEmail(adminId),
                "ADMIN_STORAGE_CLEANUP_ORPHANS",
                "Dọn dẹp " + deletedFiles + " tệp phương tiện dư thừa (" + formatBytes(reclaimedBytes) + ")",
                "SUCCESS",
                request,
                Map.of("deletedFiles", deletedFiles, "reclaimedBytes", reclaimedBytes)
        );

        return Map.of(
                "success", true,
                "deletedFiles", deletedFiles,
                "reclaimedBytes", reclaimedBytes,
                "reclaimedFormatted", formatBytes(reclaimedBytes)
        );
    }

    @Transactional
    public Map<String, Object> cleanupSoftDeletedRecords(Long adminId, HttpServletRequest request) {
        int deletedNotes = jdbcTemplate.update("DELETE FROM ghichu WHERE \"DaXoa\" = true");
        int deletedNotifs = jdbcTemplate.update("DELETE FROM thongbao WHERE \"DaXoa\" = true");
        int deletedSessions = jdbcTemplate.update("DELETE FROM phiendangnhap WHERE \"ThuHoi\" = true");
        int totalDeleted = deletedNotes + deletedNotifs + deletedSessions;

        activityLogService.logAdminAction(
                adminId,
                resolveEmail(adminId),
                "ADMIN_STORAGE_CLEANUP_RECORDS",
                String.format("Dọn %d bản ghi rác (%d ghi chú đã xóa, %d thông báo đã xóa, %d phiên đã thu hồi)",
                        totalDeleted, deletedNotes, deletedNotifs, deletedSessions),
                "SUCCESS",
                request,
                Map.of("deletedNotes", deletedNotes, "deletedNotifications", deletedNotifs, "deletedSessions", deletedSessions)
        );

        return Map.of(
                "success", true,
                "deletedNotes", deletedNotes,
                "deletedNotifications", deletedNotifs,
                "deletedSessions", deletedSessions,
                "totalDeleted", totalDeleted
        );
    }

    @Transactional
    public void deleteMediaRecord(Long adminId, Long mediaId, HttpServletRequest request) {
        LichSuMedia media = mediaHistoryRepository.findById(mediaId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy tệp phương tiện #" + mediaId));

        String url = media.getUrl();
        mediaHistoryRepository.delete(media);

        if (url != null && url.startsWith("/api/uploads/")) {
            long refCount = queryLong("""
                    SELECT (
                        (SELECT COUNT(*) FROM lich_su_media WHERE "Url" = ?) +
                        (SELECT COUNT(*) FROM nguoidung WHERE "AnhDaiDien" = ?) +
                        (SELECT COUNT(*) FROM caidatnguoidung WHERE "HinhNenUrl" = ?)
                    )
                    """, url, url, url);
            if (refCount == 0) {
                try {
                    Path uploadRoot = Paths.get(uploadDir).toAbsolutePath().normalize();
                    String rel = url.substring("/api/uploads/".length());
                    Path target = uploadRoot.resolve(rel).normalize();
                    if (target.startsWith(uploadRoot) && Files.isRegularFile(target)) {
                        Files.deleteIfExists(target);
                    }
                } catch (Exception ignored) {
                }
            }
        }

        activityLogService.logAdminAction(
                adminId,
                resolveEmail(adminId),
                "ADMIN_MEDIA_DELETE",
                "Xóa bản ghi phương tiện #" + mediaId + " (" + media.getFileName() + ")",
                "SUCCESS",
                request,
                Map.of("mediaId", mediaId, "fileName", String.valueOf(media.getFileName()))
        );
    }

    // ══════════════════════════════════════════════════════════════════════════
    // 6. SYSTEM SETTINGS
    // ══════════════════════════════════════════════════════════════════════════

    @Transactional(readOnly = true)
    public AdminDto.SystemSettingsResponse getSystemSettings() {
        CaiDatHeThong s = systemSettingService.refreshAndGet();
        return toSystemSettingsResponse(s);
    }

    @Transactional
    public AdminDto.SystemSettingsResponse updateSystemSettings(
            Long adminId,
            AdminDto.SystemSettingsUpdateRequest req,
            HttpServletRequest request) {
        CaiDatHeThong s = systemSettingService.refreshAndGet();
        s.setSystemName(req.getSystemName().trim());
        if (req.getMaintenanceMode() != null) s.setMaintenanceMode(req.getMaintenanceMode());
        if (req.getMaintenanceMessage() != null) s.setMaintenanceMessage(req.getMaintenanceMessage().trim());
        if (req.getGlobalAnnouncement() != null) s.setGlobalAnnouncement(req.getGlobalAnnouncement().trim());
        if (req.getAllowRegistration() != null) s.setAllowRegistration(req.getAllowRegistration());
        if (req.getAllowGoogleLogin() != null) s.setAllowGoogleLogin(req.getAllowGoogleLogin());
        if (req.getRequireEmailVerification() != null) s.setRequireEmailVerification(req.getRequireEmailVerification());
        if (req.getMaxUploadSizeMb() != null) s.setMaxUploadSizeMb(req.getMaxUploadSizeMb());
        if (req.getActivityLogRetentionDays() != null) s.setActivityLogRetentionDays(req.getActivityLogRetentionDays());
        if (req.getAiEnabled() != null) s.setAiEnabled(req.getAiEnabled());
        if (req.getAiDailyLimitPerUser() != null) s.setAiDailyLimitPerUser(req.getAiDailyLimitPerUser());
        if (req.getGroqFallbackEnabled() != null) s.setGroqFallbackEnabled(req.getGroqFallbackEnabled());
        if (req.getAiMaxRpmPerModel() != null) s.setAiMaxRpmPerModel(req.getAiMaxRpmPerModel());
        if (req.getSystemEmailEnabled() != null) s.setSystemEmailEnabled(req.getSystemEmailEnabled());
        if (req.getAutoNotificationEnabled() != null) s.setAutoNotificationEnabled(req.getAutoNotificationEnabled());
        if (req.getMaxActiveSessionsPerUser() != null) s.setMaxActiveSessionsPerUser(req.getMaxActiveSessionsPerUser());
        s.setUpdatedByUserId(adminId);

        CaiDatHeThong saved = systemSettingService.saveSettings(s);

        activityLogService.logAdminAction(
                adminId,
                resolveEmail(adminId),
                "ADMIN_SYSTEM_SETTINGS",
                "Cập nhật cấu hình hệ thống (Bảo trì: " + saved.getMaintenanceMode()
                        + ", Đăng ký: " + saved.getAllowRegistration()
                        + ", AI: " + saved.getAiEnabled() + ")",
                "SUCCESS",
                request,
                Map.of(
                        "maintenanceMode", saved.getMaintenanceMode(),
                        "allowRegistration", saved.getAllowRegistration(),
                        "aiEnabled", saved.getAiEnabled(),
                        "aiDailyLimitPerUser", saved.getAiDailyLimitPerUser()
                )
        );

        return toSystemSettingsResponse(saved);
    }

    private AdminDto.SystemSettingsResponse toSystemSettingsResponse(CaiDatHeThong s) {
        Map<String, Object> env = new LinkedHashMap<>();
        env.put("geminiApiConfigured", geminiApiClient.isGeminiConfigured());
        env.put("geminiKeyMask", maskSecret(geminiApiKey));
        env.put("groqApiConfigured", geminiApiClient.isGroqConfigured());
        env.put("groqKeyMask", maskSecret(groqApiKey));
        env.put("smtpConfigured", mailUsername != null && !mailUsername.isBlank() && mailPassword != null && !mailPassword.isBlank());
        env.put("smtpUser", maskEmailOrEmpty(mailUsername));
        env.put("googleOAuthConfigured", googleClientId != null && !googleClientId.isBlank());
        env.put("javaVersion", System.getProperty("java.version") + " (" + System.getProperty("java.vm.name", "JVM") + ")");
        env.put("osName", System.getProperty("os.name", "") + " " + System.getProperty("os.version", "") + " (" + System.getProperty("os.arch", "") + ")");
        env.put("timezone", resolveRuntimeTimezoneLabel());
        env.put("databaseHost", extractDatabaseHost(datasourceUrl));

        return AdminDto.SystemSettingsResponse.builder()
                .systemName(s.getSystemName())
                .maintenanceMode(Boolean.TRUE.equals(s.getMaintenanceMode()))
                .maintenanceMessage(s.getMaintenanceMessage() != null ? s.getMaintenanceMessage() : "")
                .globalAnnouncement(s.getGlobalAnnouncement() != null ? s.getGlobalAnnouncement() : "")
                .allowRegistration(!Boolean.FALSE.equals(s.getAllowRegistration()))
                .allowGoogleLogin(!Boolean.FALSE.equals(s.getAllowGoogleLogin()))
                .requireEmailVerification(!Boolean.FALSE.equals(s.getRequireEmailVerification()))
                .maxUploadSizeMb(s.getMaxUploadSizeMb() != null ? s.getMaxUploadSizeMb() : 50)
                .activityLogRetentionDays(s.getActivityLogRetentionDays() != null ? s.getActivityLogRetentionDays() : 90)
                .aiEnabled(!Boolean.FALSE.equals(s.getAiEnabled()))
                .aiDailyLimitPerUser(s.getAiDailyLimitPerUser() != null ? s.getAiDailyLimitPerUser() : 100)
                .groqFallbackEnabled(!Boolean.FALSE.equals(s.getGroqFallbackEnabled()))
                .aiMaxRpmPerModel(s.getAiMaxRpmPerModel() != null ? s.getAiMaxRpmPerModel() : 15)
                .systemEmailEnabled(!Boolean.FALSE.equals(s.getSystemEmailEnabled()))
                .autoNotificationEnabled(!Boolean.FALSE.equals(s.getAutoNotificationEnabled()))
                .maxActiveSessionsPerUser(s.getMaxActiveSessionsPerUser() != null ? s.getMaxActiveSessionsPerUser() : 10)
                .updatedAt(s.getUpdatedAt())
                .environmentStatus(env)
                .build();
    }

    // ══════════════════════════════════════════════════════════════════════════
    // 7. BROADCAST NOTIFICATIONS
    // ══════════════════════════════════════════════════════════════════════════

    @Transactional
    public AdminDto.BroadcastNotificationResponse broadcastNotification(
            Long adminId,
            AdminDto.BroadcastNotificationRequest req,
            HttpServletRequest servletRequest) {
        String title = req.getTitle().trim();
        String content = req.getMessage().trim();
        String rawType = req.getType() != null ? req.getType().trim().toLowerCase(Locale.ROOT) : "system";
        String type = Set.of("system", "alert", "ai", "reminder", "success").contains(rawType) ? rawType : "system";
        String scope = req.getTargetScope() != null ? req.getTargetScope().trim().toUpperCase(Locale.ROOT) : "ALL_ACTIVE";

        List<NguoiDung> recipients;
        switch (scope) {
            case "ALL_USERS" -> recipients = userRepository.findAll();
            case "ADMINS_ONLY" -> recipients = userRepository.findAll().stream()
                    .filter(u -> Boolean.TRUE.equals(u.getIsActive()) && hasAdminRole(u))
                    .toList();
            case "SPECIFIC_USER" -> {
                if (req.getTargetUserId() == null) {
                    throw new IllegalArgumentException("Vui lòng chọn tài khoản cụ thể để gửi thông báo.");
                }
                NguoiDung single = userRepository.findById(req.getTargetUserId())
                        .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy tài khoản #" + req.getTargetUserId()));
                recipients = List.of(single);
            }
            default -> {
                scope = "ALL_ACTIVE";
                recipients = userRepository.findAll().stream()
                        .filter(u -> Boolean.TRUE.equals(u.getIsActive()))
                        .toList();
            }
        }

        if (recipients.isEmpty()) {
            throw new IllegalArgumentException("Không có tài khoản nào phù hợp để gửi thông báo.");
        }

        OffsetDateTime now = OffsetDateTime.now();
        List<ThongBao> notifications = new ArrayList<>(recipients.size());
        List<Long> recipientIds = new ArrayList<>(recipients.size());
        for (NguoiDung u : recipients) {
            recipientIds.add(u.getId());
            notifications.add(ThongBao.builder()
                    .userId(u.getId())
                    .type(type)
                    .title(title)
                    .message(content)
                    .isRead(false)
                    .isDeleted(false)
                    .createdAt(now)
                    .updatedAt(now)
                    .build());
        }
        notificationRepository.saveAll(notifications);

        try {
            realtimeEventService.publishToUsers(recipientIds, "NOTIFICATIONS", "CREATED", null, null);
        } catch (Exception ex) {
            log.debug("Khong the phat SSE broadcast thong bao: {}", ex.getMessage());
        }

        activityLogService.logAdminAction(
                adminId,
                resolveEmail(adminId),
                "ADMIN_BROADCAST_NOTIFICATION",
                "Gửi thông báo \"" + title + "\" tới " + recipients.size() + " tài khoản (" + scope + ")",
                "SUCCESS",
                servletRequest,
                Map.of(
                        "title", title,
                        "content", content,
                        "type", type,
                        "targetScope", scope,
                        "recipientCount", recipients.size()
                )
        );

        return AdminDto.BroadcastNotificationResponse.builder()
                .success(true)
                .recipientCount(recipients.size())
                .title(title)
                .type(type)
                .targetScope(scope)
                .sentAt(now)
                .messageText("Đã gửi thông báo \"" + title + "\" tới " + recipients.size() + " tài khoản.")
                .build();
    }

    @Transactional(readOnly = true)
    public List<AdminDto.BroadcastHistoryItem> getBroadcastHistory() {
        Page<NhatKyHoatDong> page = activityLogRepository.searchLogs(
                "ADMIN",
                "SUCCESS",
                -1L,
                "ADMIN_BROADCAST_NOTIFICATION",
                MIN_DATE,
                MAX_DATE,
                PageRequest.of(0, 30)
        );
        List<AdminDto.BroadcastHistoryItem> list = new ArrayList<>();
        for (NhatKyHoatDong logItem : page.getContent()) {
            if (!"ADMIN_BROADCAST_NOTIFICATION".equals(logItem.getActionType())) continue;
            String title = logItem.getDescription();
            String content = "";
            String type = "system";
            String scope = "ALL_ACTIVE";
            int recipientCount = 0;
            if (logItem.getDetailsJson() != null && !logItem.getDetailsJson().isBlank()) {
                try {
                    JsonNode node = objectMapper.readTree(logItem.getDetailsJson());
                    if (node.hasNonNull("title")) title = node.get("title").asString();
                    if (node.hasNonNull("content")) content = node.get("content").asString();
                    if (node.hasNonNull("type")) type = node.get("type").asString();
                    if (node.hasNonNull("targetScope")) scope = node.get("targetScope").asString();
                    if (node.hasNonNull("recipientCount")) recipientCount = node.get("recipientCount").asInt(0);
                } catch (Exception ignored) {
                }
            }
            list.add(AdminDto.BroadcastHistoryItem.builder()
                    .id(logItem.getId())
                    .senderEmail(logItem.getUserEmail())
                    .title(title)
                    .content(content)
                    .type(type)
                    .targetScope(scope)
                    .recipientCount(recipientCount)
                    .sentAt(logItem.getCreatedAt())
                    .build());
        }
        return list;
    }

    // ══════════════════════════════════════════════════════════════════════════
    // HELPERS
    // ══════════════════════════════════════════════════════════════════════════

    private static String resolveRuntimeTimezoneLabel() {
        ZoneId zone = ZoneId.systemDefault();
        String offset = OffsetDateTime.now(zone).getOffset().getId();
        return zone.getId() + " (UTC" + ("Z".equals(offset) ? "+00:00" : offset) + ")";
    }

    private static String extractDatabaseHost(String jdbcUrl) {
        if (jdbcUrl == null || jdbcUrl.isBlank()) return "PostgreSQL (configured)";
        String cleaned = jdbcUrl.trim();
        if (cleaned.startsWith("jdbc:postgresql://")) {
            cleaned = cleaned.substring("jdbc:postgresql://".length());
        } else if (cleaned.startsWith("jdbc:")) {
            cleaned = cleaned.substring(5);
        }
        int q = cleaned.indexOf('?');
        if (q >= 0) cleaned = cleaned.substring(0, q);
        return cleaned;
    }

    private boolean hasAdminRole(NguoiDung u) {
        return u != null && u.getRoles() != null
                && u.getRoles().stream().anyMatch(r -> "ROLE_ADMIN".equals(r.getName()));
    }

    private long countActiveAdminsExcept(Long excludedUserId) {
        return userRepository.findAll().stream()
                .filter(u -> !Objects.equals(u.getId(), excludedUserId))
                .filter(u -> Boolean.TRUE.equals(u.getIsActive()))
                .filter(this::hasAdminRole)
                .count();
    }

    private String resolveEmail(Long userId) {
        if (userId == null) return "admin";
        return userRepository.findById(userId).map(NguoiDung::getEmail).orElse("admin#" + userId);
    }

    private long queryLong(String sql, Object... args) {
        try {
            Long v = args.length == 0
                    ? jdbcTemplate.queryForObject(sql, Long.class)
                    : jdbcTemplate.queryForObject(sql, Long.class, args);
            return v != null ? v : 0L;
        } catch (Exception ex) {
            return 0L;
        }
    }

    private Map<Long, Long> queryGroupedCounts(String sql) {
        Map<Long, Long> map = new HashMap<>();
        try {
            jdbcTemplate.query(sql, rs -> {
                long uid = rs.getLong(1);
                if (!rs.wasNull()) {
                    map.put(uid, rs.getLong(2));
                }
            });
        } catch (Exception ignored) {
        }
        return map;
    }

    private Map<Long, OffsetDateTime> queryLastActiveMap() {
        Map<Long, OffsetDateTime> map = new HashMap<>();
        try {
            jdbcTemplate.query("""
                    SELECT "NguoiDungId", MAX("LanHoatDongCuoi") AS last_act
                    FROM phiendangnhap
                    GROUP BY "NguoiDungId"
                    """, rs -> {
                long uid = rs.getLong("NguoiDungId");
                Timestamp ts = rs.getTimestamp("last_act");
                if (!rs.wasNull() && ts != null) {
                    map.put(uid, ts.toInstant().atZone(VIETNAM_ZONE).toOffsetDateTime());
                }
            });
        } catch (Exception ignored) {
        }
        return map;
    }

    private AdminDto.UserSummaryItem toUserSummary(
            NguoiDung u,
            Map<Long, Long> taskCounts,
            Map<Long, Long> wsCounts,
            Map<Long, Long> sessionCounts,
            Map<Long, Long> aiCounts,
            Map<Long, OffsetDateTime> lastActiveMap) {
        return AdminDto.UserSummaryItem.builder()
                .id(u.getId())
                .email(u.getEmail())
                .fullName(u.getFullName())
                .phone(u.getPhoneNumber())
                .avatarUrl(u.getAvatarUrl())
                .authProvider(u.getAuthProvider())
                .active(Boolean.TRUE.equals(u.getIsActive()))
                .emailVerified(Boolean.TRUE.equals(u.getIsEmailVerified()))
                .admin(hasAdminRole(u))
                .roles(u.getRoles().stream().map(VaiTro::getName).sorted().toList())
                .taskCount(taskCounts.getOrDefault(u.getId(), 0L))
                .workspaceCount(wsCounts.getOrDefault(u.getId(), 0L))
                .activeSessionCount(sessionCounts.getOrDefault(u.getId(), 0L))
                .aiRequestCount(aiCounts.getOrDefault(u.getId(), 0L))
                .lastActiveAt(lastActiveMap.getOrDefault(u.getId(), u.getUpdatedAt()))
                .createdAt(u.getCreatedAt())
                .updatedAt(u.getUpdatedAt())
                .build();
    }

    private AdminDto.ActivityLogItem toActivityLogItem(NhatKyHoatDong a) {
        return AdminDto.ActivityLogItem.builder()
                .id(a.getId())
                .userId(a.getUserId())
                .userEmail(a.getUserEmail())
                .actorRole(a.getActorRole())
                .actionType(a.getActionType())
                .module(a.getModule())
                .httpMethod(a.getHttpMethod())
                .endpoint(a.getEndpoint())
                .description(a.getDescription())
                .status(a.getStatus())
                .ipAddress(a.getIpAddress())
                .deviceInfo(a.getDeviceInfo())
                .detailsJson(a.getDetailsJson())
                .createdAt(a.getCreatedAt())
                .build();
    }

    private record DiskUsageSummary(
            long totalBytes,
            int totalFiles,
            long avatarBytes,
            int avatarFiles,
            long backgroundBytes,
            int backgroundFiles,
            long orphanBytes,
            List<String> orphanFiles
    ) {}

    private DiskUsageSummary scanUploadDisk() {
        Path uploadRoot = Paths.get(uploadDir).toAbsolutePath().normalize();
        if (!Files.exists(uploadRoot)) {
            return new DiskUsageSummary(0, 0, 0, 0, 0, 0, 0, List.of());
        }

        Set<String> referencedUrls = new HashSet<>();
        try {
            jdbcTemplate.query("SELECT \"AnhDaiDien\" FROM nguoidung WHERE \"AnhDaiDien\" IS NOT NULL", rs -> {
                String v = rs.getString(1);
                if (v != null && !v.isBlank()) referencedUrls.add(v.trim());
            });
            jdbcTemplate.query("SELECT \"HinhNenUrl\" FROM caidatnguoidung WHERE \"HinhNenUrl\" IS NOT NULL", rs -> {
                String v = rs.getString(1);
                if (v != null && !v.isBlank()) referencedUrls.add(v.trim());
            });
            jdbcTemplate.query("SELECT \"Url\" FROM lich_su_media WHERE \"Url\" IS NOT NULL", rs -> {
                String v = rs.getString(1);
                if (v != null && !v.isBlank()) referencedUrls.add(v.trim());
            });
        } catch (Exception ignored) {
        }

        long totalBytes = 0;
        int totalFiles = 0;
        long avatarBytes = 0;
        int avatarFiles = 0;
        long bgBytes = 0;
        int bgFiles = 0;
        long orphanBytes = 0;
        List<String> orphanFiles = new ArrayList<>();

        try (Stream<Path> walk = Files.walk(uploadRoot)) {
            for (Path p : walk.filter(Files::isRegularFile).toList()) {
                long sz = 0;
                try {
                    sz = Files.size(p);
                } catch (IOException ignored) {
                }
                String rel = uploadRoot.relativize(p).toString().replace('\\', '/');
                totalBytes += sz;
                totalFiles++;

                if (rel.startsWith("avatars/")) {
                    avatarBytes += sz;
                    avatarFiles++;
                } else {
                    bgBytes += sz;
                    bgFiles++;
                }

                String publicUrl = "/api/uploads/" + rel;
                if (!referencedUrls.contains(publicUrl)) {
                    orphanBytes += sz;
                    orphanFiles.add(rel);
                }
            }
        } catch (IOException ex) {
            log.debug("Loi quet thu muc upload {}: {}", uploadRoot, ex.getMessage());
        }

        return new DiskUsageSummary(totalBytes, totalFiles, avatarBytes, avatarFiles, bgBytes, bgFiles, orphanBytes, orphanFiles);
    }

    private boolean checkUploadUrlExists(Path uploadRoot, String url) {
        if (url == null || !url.startsWith("/api/uploads/")) return false;
        try {
            String rel = url.substring("/api/uploads/".length());
            Path p = uploadRoot.resolve(rel).normalize();
            return p.startsWith(uploadRoot) && Files.isRegularFile(p);
        } catch (Exception ex) {
            return false;
        }
    }

    public static String formatBytes(long bytes) {
        if (bytes < 1024) return bytes + " B";
        double kb = bytes / 1024.0;
        if (kb < 1024) return String.format(Locale.US, "%.1f KB", kb);
        double mb = kb / 1024.0;
        if (mb < 1024) return String.format(Locale.US, "%.2f MB", mb);
        double gb = mb / 1024.0;
        return String.format(Locale.US, "%.2f GB", gb);
    }

    private static String maskSecret(String secret) {
        if (secret == null || secret.isBlank()) return "Chưa cấu hình";
        String trimmed = secret.trim();
        if (trimmed.length() <= 6) return "Đã cấu hình (••••)";
        return "Đã cấu hình (••••" + trimmed.substring(trimmed.length() - 4) + ")";
    }

    private static String maskEmailOrEmpty(String email) {
        if (email == null || email.isBlank()) return "Chưa cấu hình";
        int at = email.indexOf('@');
        if (at <= 2) return email;
        return email.substring(0, 2) + "***" + email.substring(at);
    }
}
