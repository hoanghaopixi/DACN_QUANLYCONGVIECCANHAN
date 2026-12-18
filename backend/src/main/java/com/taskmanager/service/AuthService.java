package com.taskmanager.service;

import com.taskmanager.dto.AuthDto;
import com.taskmanager.entity.LichSuMedia;
import com.taskmanager.entity.VaiTro;
import com.taskmanager.entity.NguoiDung;
import com.taskmanager.exception.ResourceNotFoundException;
import com.taskmanager.repository.MediaHistoryRepository;
import com.taskmanager.repository.RoleRepository;
import com.taskmanager.repository.UserRepository;
import com.taskmanager.security.JwtTokenService;
import com.taskmanager.security.GoogleIdentityVerifier;
import com.taskmanager.util.UploadedMediaValidator;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import java.util.Set;
import java.util.regex.Pattern;

@Slf4j
@Service
@RequiredArgsConstructor
public class AuthService {

    private static final Pattern EMAIL_PATTERN = Pattern.compile("^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}$");

    private final UserRepository userRepository;
    private final RoleRepository roleRepository;
    private final PasswordEncoder passwordEncoder;
    private final MediaHistoryRepository mediaHistoryRepository;
    private final JwtTokenService jwtTokenService;
    private final com.taskmanager.repository.XacThucOtpRepository xacthucOtpRepository;
    private final EmailService emailService;
    private final GoogleIdentityVerifier googleIdentityVerifier;
    private final UserSessionService userSessionService;
    private final SystemSettingService systemSettingService;
    private final ActivityLogService activityLogService;

    private boolean hasAdminRole(NguoiDung user) {
        return user != null && user.getRoles() != null
                && user.getRoles().stream().anyMatch(r -> "ROLE_ADMIN".equals(r.getName()));
    }

    private AuthDto.AuthResponse buildAuthResponse(NguoiDung user, String token, boolean hasPassword) {
        boolean isAdmin = hasAdminRole(user);
        java.util.List<String> roleNames = user.getRoles() == null
                ? java.util.List.of()
                : user.getRoles().stream().map(VaiTro::getName).sorted().toList();
        String primaryRole = isAdmin ? "Quản trị viên" : "Người dùng";
        return AuthDto.AuthResponse.builder()
                .token(token)
                .email(user.getEmail())
                .fullName(user.getFullName())
                .role(primaryRole)
                .roles(roleNames)
                .isAdmin(isAdmin)
                .avatarUrl(user.getAvatarUrl())
                .phone(user.getPhoneNumber())
                .authProvider(user.getAuthProvider())
                .hasPassword(hasPassword)
                .emailVerified(Boolean.TRUE.equals(user.getIsEmailVerified()))
                .build();
    }

    public AuthDto.AuthResponse login(AuthDto.LoginRequest request) {
        return login(request, null);
    }

    public AuthDto.AuthResponse login(AuthDto.LoginRequest request, jakarta.servlet.http.HttpServletRequest servletRequest) {
        if (request == null) {
            throw new IllegalArgumentException("Dữ liệu đăng nhập không được để trống");
        }

        String rawEmail = request.getEmail();
        if (rawEmail == null || rawEmail.trim().isEmpty()) {
            throw new IllegalArgumentException("Vui lòng nhập địa chỉ email");
        }

        String trimmedEmail = rawEmail.trim();
        if (!EMAIL_PATTERN.matcher(trimmedEmail).matches()) {
            throw new IllegalArgumentException("Định dạng email không hợp lệ (Ví dụ: name@example.com)");
        }

        String rawPassword = request.getPassword();
        if (rawPassword == null || rawPassword.isEmpty()) {
            throw new IllegalArgumentException("Vui lòng nhập mật khẩu");
        }
        if (rawPassword.length() > 50 || rawPassword.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 72) {
            throw new IllegalArgumentException("Mật khẩu không được vượt quá giới hạn hỗ trợ.");
        }

        // Tìm kiếm người dùng theo email (hỗ trợ phân biệt hoa thường và không phân biệt)
        NguoiDung user = userRepository.findByEmailIgnoreCase(trimmedEmail)
                .orElseGet(() -> userRepository.findByEmail(trimmedEmail)
                        .orElse(null));

        if (user == null || Boolean.FALSE.equals(user.getIsActive())) {
            activityLogService.logAuthEvent(
                    user != null ? user.getId() : null,
                    trimmedEmail,
                    "USER",
                    "LOGIN_FAILED",
                    user == null ? "Đăng nhập thất bại: email không tồn tại" : "Đăng nhập thất bại: tài khoản đã bị khóa",
                    "FAILED",
                    servletRequest
            );
            throw new BadCredentialsException("Email hoặc mật khẩu không chính xác.");
        }

        // Kiểm tra mật khẩu mã hóa BCrypt
        if (user.getPasswordHash() == null || user.getPasswordHash().isBlank()
                || !passwordEncoder.matches(rawPassword, user.getPasswordHash())) {
            activityLogService.logAuthEvent(
                    user.getId(),
                    user.getEmail(),
                    hasAdminRole(user) ? "ADMIN" : "USER",
                    "LOGIN_FAILED",
                    "Đăng nhập thất bại: sai mật khẩu",
                    "FAILED",
                    servletRequest
            );
            throw new BadCredentialsException("Email hoặc mật khẩu không chính xác.");
        }

        var sysSettings = systemSettingService.getSettings();
        boolean isAdmin = hasAdminRole(user);
        if (Boolean.TRUE.equals(sysSettings.getMaintenanceMode()) && !isAdmin) {
            String maintMsg = (sysSettings.getMaintenanceMessage() != null && !sysSettings.getMaintenanceMessage().isBlank())
                    ? sysSettings.getMaintenanceMessage()
                    : "Hệ thống đang được bảo trì định kỳ. Vui lòng quay lại sau ít phút.";
            throw new IllegalStateException(maintMsg);
        }

        String sessionId = userSessionService.createSession(user.getId(), servletRequest);
        activityLogService.logAuthEvent(
                user.getId(),
                user.getEmail(),
                isAdmin ? "ADMIN" : "USER",
                "LOGIN",
                "Đăng nhập thành công vào hệ thống",
                "SUCCESS",
                servletRequest
        );

        return buildAuthResponse(
                user,
                jwtTokenService.issueToken(user, sessionId),
                !"GOOGLE".equalsIgnoreCase(user.getAuthProvider())
        );
    }

    public AuthDto.AuthResponse register(AuthDto.RegisterRequest request) {
        return register(request, null);
    }

    public AuthDto.AuthResponse register(AuthDto.RegisterRequest request, jakarta.servlet.http.HttpServletRequest servletRequest) {
        if (request == null) {
            throw new IllegalArgumentException("Dữ liệu đăng ký không được để trống");
        }
        var sysSettings = systemSettingService.getSettings();
        if (Boolean.FALSE.equals(sysSettings.getAllowRegistration())) {
            throw new IllegalStateException("Hệ thống hiện đang tạm khóa chức năng đăng ký tài khoản mới.");
        }
        if (Boolean.TRUE.equals(sysSettings.getMaintenanceMode())) {
            throw new IllegalStateException(
                    sysSettings.getMaintenanceMessage() != null && !sysSettings.getMaintenanceMessage().isBlank()
                            ? sysSettings.getMaintenanceMessage()
                            : "Hệ thống đang bảo trì. Tạm thời chưa thể đăng ký tài khoản mới.");
        }

        String rawFullName = request.getFullName();
        if (rawFullName == null || rawFullName.trim().isEmpty()) {
            throw new IllegalArgumentException("Vui lòng nhập họ và tên của bạn");
        }
        if (rawFullName.trim().length() < 2 || rawFullName.trim().length() > 100) {
            throw new IllegalArgumentException("Họ và tên phải có từ 2 đến 100 ký tự");
        }

        String rawEmail = request.getEmail();
        if (rawEmail == null || rawEmail.trim().isEmpty()) {
            throw new IllegalArgumentException("Vui lòng nhập địa chỉ email");
        }
        String trimmedEmail = rawEmail.trim();
        if (!EMAIL_PATTERN.matcher(trimmedEmail).matches()) {
            throw new IllegalArgumentException("Định dạng email không hợp lệ (Ví dụ: name@example.com)");
        }

        String rawPassword = request.getPassword();
        if (rawPassword == null || rawPassword.isEmpty()) {
            throw new IllegalArgumentException("Vui lòng nhập mật khẩu");
        }
        if (rawPassword.length() < 8 || rawPassword.length() > 50
                || rawPassword.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 72) {
            throw new IllegalArgumentException("Mật khẩu phải có từ 8 đến 50 ký tự và không vượt quá giới hạn mã hóa.");
        }

        if (userRepository.existsByEmailIgnoreCase(trimmedEmail) || userRepository.existsByEmail(trimmedEmail)) {
            throw new IllegalArgumentException("Địa chỉ email này đã được sử dụng. Vui lòng đăng nhập hoặc dùng email khác.");
        }

        // Bắt buộc xác thực mã OTP khi đăng ký tài khoản
        String rawOtp = request.getOtp();
        if (rawOtp == null || rawOtp.trim().isEmpty()) {
            throw new IllegalArgumentException("Vui lòng nhập mã xác thực OTP gồm 6 chữ số đã được gửi qua email.");
        }
        String inputOtp = rawOtp.trim();
        if (!inputOtp.matches("\\d{6}")) {
            throw new IllegalArgumentException("Mã OTP phải có đúng 6 chữ số.");
        }

        com.taskmanager.entity.XacThucOtp otp = xacthucOtpRepository
                .findTopByEmailAndOtpTypeAndIsUsedFalseOrderByCreatedAtDesc(trimmedEmail.toLowerCase(), "REGISTER")
                .orElseThrow(() -> new IllegalArgumentException("Mã OTP không hợp lệ hoặc đã hết hạn. Vui lòng yêu cầu gửi lại mã."));

        if (otp.getExpiresAt().isBefore(java.time.OffsetDateTime.now())) {
            throw new IllegalArgumentException("Mã OTP đã hết hạn (chỉ có hiệu lực trong 5 phút). Vui lòng yêu cầu mã mới.");
        }

        if (otp.getAttempts() != null && otp.getAttempts() >= 5) {
            throw new IllegalArgumentException("Mã OTP đã bị khóa do nhập sai quá 5 lần. Vui lòng gửi yêu cầu lấy mã mới.");
        }

        if (!otp.getOtpCode().equals(inputOtp)) {
            otp.setAttempts((otp.getAttempts() == null ? 0 : otp.getAttempts()) + 1);
            xacthucOtpRepository.save(otp);
            int remain = Math.max(0, 5 - otp.getAttempts());
            throw new BadCredentialsException("Mã OTP không chính xác. Bạn còn " + remain + " lần thử.");
        }

        // Đánh dấu OTP đã sử dụng
        otp.setIsUsed(true);
        xacthucOtpRepository.save(otp);

        VaiTro userRole = roleRepository.findByName("ROLE_USER")
                .orElseGet(() -> roleRepository.save(VaiTro.builder().name("ROLE_USER").description("User").build()));

        NguoiDung newUser = NguoiDung.builder()
                .email(trimmedEmail)
                .fullName(rawFullName.trim())
                .passwordHash(passwordEncoder.encode(rawPassword))
                .roles(Set.of(userRole))
                .authProvider("LOCAL")
                .isActive(true)
                .isEmailVerified(true)
                .build();

        NguoiDung saved = userRepository.save(newUser);
        String sessionId = userSessionService.createSession(saved.getId(), servletRequest);
        activityLogService.logAuthEvent(
                saved.getId(),
                saved.getEmail(),
                "USER",
                "REGISTER",
                "Đăng ký tài khoản mới thành công",
                "SUCCESS",
                servletRequest
        );

        return buildAuthResponse(saved, jwtTokenService.issueToken(saved, sessionId), true);
    }

    public void changePassword(Long userId, AuthDto.ChangePasswordRequest request) {
        NguoiDung user = userRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy thông tin tài khoản người dùng"));

        if (user.getPasswordHash() == null || user.getPasswordHash().isBlank()
                || request.getCurrentPassword() == null
                || !passwordEncoder.matches(request.getCurrentPassword(), user.getPasswordHash())) {
            throw new BadCredentialsException("Mật khẩu hiện tại không chính xác");
        }

        String newPassword = request.getNewPassword();
        if (newPassword == null || newPassword.length() < 8 || newPassword.length() > 50
                || newPassword.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 72) {
            throw new IllegalArgumentException("Mật khẩu mới phải có từ 8 đến 50 ký tự và không vượt quá giới hạn mã hóa.");
        }

        if (passwordEncoder.matches(newPassword, user.getPasswordHash())) {
            throw new IllegalArgumentException("Mật khẩu mới phải khác mật khẩu hiện tại.");
        }
        user.setPasswordHash(passwordEncoder.encode(newPassword));
        if ("GOOGLE".equalsIgnoreCase(user.getAuthProvider())) {
            user.setAuthProvider("LOCAL_GOOGLE");
        }
        user.setUpdatedAt(java.time.OffsetDateTime.now());
        userRepository.save(user);
    }

    public AuthDto.AuthResponse setInitialPassword(Long userId, AuthDto.SetPasswordRequest request) {
        return setInitialPassword(userId, request, null);
    }

    public AuthDto.AuthResponse setInitialPassword(Long userId, AuthDto.SetPasswordRequest request, String currentSid) {
        NguoiDung user = userRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy thông tin tài khoản người dùng"));

        if (request == null) {
            throw new IllegalArgumentException("Dữ liệu thiết lập tài khoản không được để trống");
        }

        String username = request.getUsername();
        if (username != null && !username.trim().isEmpty()) {
            if (username.trim().length() < 2 || username.trim().length() > 100) {
                throw new IllegalArgumentException("Tên người dùng / họ tên phải từ 2 đến 100 ký tự");
            }
            user.setFullName(username.trim());
        }

        String newPassword = request.getNewPassword();
        if (newPassword == null || newPassword.length() < 8 || newPassword.length() > 50
                || newPassword.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 72) {
            throw new IllegalArgumentException("Mật khẩu mới phải có từ 8 đến 50 ký tự và không vượt quá giới hạn mã hóa.");
        }

        user.setPasswordHash(passwordEncoder.encode(newPassword));
        user.setAuthProvider("LOCAL_GOOGLE");
        user.setUpdatedAt(java.time.OffsetDateTime.now());
        NguoiDung saved = userRepository.save(user);

        return buildAuthResponse(saved, jwtTokenService.issueToken(saved, currentSid), true);
    }

    public void verifyPassword(Long userId, String password) {
        if (password == null || password.isEmpty()) {
            throw new IllegalArgumentException("Vui lòng nhập mật khẩu");
        }
        if (password.length() > 50 || password.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 72) {
            throw new BadCredentialsException("Mật khẩu không chính xác. Vui lòng kiểm tra lại!");
        }
        NguoiDung user = userRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy thông tin tài khoản người dùng"));
        if (user.getPasswordHash() == null || user.getPasswordHash().isBlank()
                || !passwordEncoder.matches(password, user.getPasswordHash())) {
            throw new BadCredentialsException("Mật khẩu không chính xác. Vui lòng kiểm tra lại!");
        }
    }

    public AuthDto.AuthResponse updateProfile(Long userId, AuthDto.UpdateProfileRequest request) {
        return updateProfile(userId, request, null);
    }

    public AuthDto.AuthResponse updateProfile(Long userId, AuthDto.UpdateProfileRequest request, String currentSid) {
        if (request == null) {
            throw new IllegalArgumentException("Dữ liệu cập nhật hồ sơ không hợp lệ.");
        }
        NguoiDung user = userRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy thông tin tài khoản người dùng"));

        if (request.getFullName() != null && !request.getFullName().trim().isEmpty()) {
            String trimmedName = request.getFullName().trim();
            if (trimmedName.length() < 2 || trimmedName.length() > 100) {
                throw new IllegalArgumentException("Họ và tên phải có từ 2 đến 100 ký tự.");
            }
            user.setFullName(trimmedName);
        }
        if (request.getPhone() != null) {
            String trimmedPhone = request.getPhone().trim();
            if (trimmedPhone.length() > 20 || !trimmedPhone.matches("^[0-9+() .-]*$")) {
                throw new IllegalArgumentException("Số điện thoại không hợp lệ (tối đa 20 ký tự số).");
            }
            user.setPhoneNumber(trimmedPhone);
        }
        if (request.getAvatarUrl() != null) {
            String trimmedAvatar = request.getAvatarUrl().trim();
            if (trimmedAvatar.length() > 2000) {
                throw new IllegalArgumentException("Đường dẫn ảnh đại diện quá dài.");
            }
            user.setAvatarUrl(trimmedAvatar.isEmpty() ? null : trimmedAvatar);
        }
        user.setUpdatedAt(java.time.OffsetDateTime.now());
        NguoiDung saved = userRepository.save(user);

        return buildAuthResponse(
                saved,
                jwtTokenService.issueToken(saved, currentSid),
                !"GOOGLE".equalsIgnoreCase(saved.getAuthProvider())
        );
    }

    public AuthDto.AuthResponse getProfile(Long userId) {
        return getProfile(userId, null);
    }

    public AuthDto.AuthResponse getProfile(Long userId, String currentSid) {
        NguoiDung user = userRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy thông tin tài khoản"));

        return buildAuthResponse(
                user,
                jwtTokenService.issueToken(user, currentSid),
                !"GOOGLE".equalsIgnoreCase(user.getAuthProvider())
        );
    }

    @org.springframework.beans.factory.annotation.Value("${app.upload.dir:uploads}")
    private String uploadDir = "uploads";

    public AuthDto.AvatarUploadResponse uploadAvatar(Long userId, org.springframework.web.multipart.MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new IllegalArgumentException("Tệp tải lên không được để trống");
        }

        UploadedMediaValidator.DetectedMedia detectedMedia;
        try {
            detectedMedia = UploadedMediaValidator.detectImage(file);
        } catch (java.io.IOException e) {
            throw new IllegalArgumentException("Không đọc được tệp ảnh tải lên.", e);
        }

        NguoiDung user = userRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy thông tin tài khoản người dùng"));

        try {
            java.nio.file.Path avatarDir = java.nio.file.Paths.get(uploadDir, "avatars").toAbsolutePath().normalize();
            if (!java.nio.file.Files.exists(avatarDir)) {
                java.nio.file.Files.createDirectories(avatarDir);
            }

            String originalFilename = file.getOriginalFilename();
            String extension = detectedMedia.extension();
            String fileName = java.util.UUID.randomUUID() + extension;
            java.nio.file.Path targetPath = avatarDir.resolve(fileName);

            // Save file to disk
            java.nio.file.Files.copy(file.getInputStream(), targetPath, java.nio.file.StandardCopyOption.REPLACE_EXISTING);

            String publicUrl = "/api/uploads/avatars/" + fileName;
            user.setAvatarUrl(publicUrl);
            user.setUpdatedAt(java.time.OffsetDateTime.now());
            userRepository.save(user);

            // Lưu lịch sử media vào CSDL để qua máy khác vẫn đồng bộ
            try {
                mediaHistoryRepository.save(LichSuMedia.builder()
                        .userId(userId)
                        .mediaType("AVATAR")
                        .url(publicUrl)
                        .fileName(originalFilename != null ? originalFilename.substring(0, Math.min(originalFilename.length(), 255)) : fileName)
                        .fileSize(file.getSize())
                        .createdAt(java.time.OffsetDateTime.now())
                        .build());
            } catch (Exception historyEx) {
                // Log and continue
            }

            return AuthDto.AvatarUploadResponse.builder()
                    .success(true)
                    .message("Tải ảnh đại diện thành công")
                    .avatarUrl(publicUrl)
                    .fileName(fileName)
                    .build();
        } catch (java.io.IOException e) {
            throw new RuntimeException("Không thể lưu ảnh đại diện lúc này. Vui lòng thử lại.", e);
        }
    }

    public java.util.Map<String, Object> sendRegisterOtp(AuthDto.SendRegisterOtpRequest request) {
        if (request == null) {
            throw new IllegalArgumentException("Dữ liệu yêu cầu OTP không được để trống");
        }
        if (Boolean.FALSE.equals(systemSettingService.getSettings().getAllowRegistration())) {
            throw new IllegalStateException("Hệ thống hiện đang tạm khóa chức năng đăng ký tài khoản mới.");
        }
        String rawFullName = request.getFullName();
        if (rawFullName == null || rawFullName.trim().isEmpty()) {
            throw new IllegalArgumentException("Vui lòng nhập họ và tên của bạn");
        }
        if (rawFullName.trim().length() < 2 || rawFullName.trim().length() > 100) {
            throw new IllegalArgumentException("Họ và tên phải có từ 2 đến 100 ký tự");
        }

        String rawEmail = request.getEmail();
        if (rawEmail == null || rawEmail.trim().isEmpty()) {
            throw new IllegalArgumentException("Vui lòng nhập địa chỉ email");
        }
        String trimmedEmail = rawEmail.trim().toLowerCase();
        if (!EMAIL_PATTERN.matcher(trimmedEmail).matches()) {
            throw new IllegalArgumentException("Định dạng email không hợp lệ (Ví dụ: name@example.com)");
        }

        if (userRepository.existsByEmailIgnoreCase(trimmedEmail) || userRepository.existsByEmail(trimmedEmail)) {
            throw new IllegalArgumentException("Địa chỉ email này đã được sử dụng. Vui lòng đăng nhập hoặc dùng email khác.");
        }

        // Chống spam: tối đa 5 yêu cầu trong 15 phút
        long recentRequests = xacthucOtpRepository.countByEmailAndOtpTypeAndCreatedAtAfter(
                trimmedEmail, "REGISTER", java.time.OffsetDateTime.now().minusMinutes(15));
        if (recentRequests >= 5) {
            throw new IllegalArgumentException("Bạn đã yêu cầu quá nhiều mã OTP. Vui lòng thử lại sau 15 phút.");
        }

        // Sinh mã OTP 6 chữ số ngẫu nhiên an toàn
        int code = new java.security.SecureRandom().nextInt(900000) + 100000;
        String otpCode = String.valueOf(code);

        com.taskmanager.entity.XacThucOtp otp = com.taskmanager.entity.XacThucOtp.builder()
                .email(trimmedEmail)
                .otpCode(otpCode)
                .otpType("REGISTER")
                .expiresAt(java.time.OffsetDateTime.now().plusMinutes(5))
                .isUsed(false)
                .attempts(0)
                .createdAt(java.time.OffsetDateTime.now())
                .build();
        xacthucOtpRepository.save(otp);

        // Gửi email qua EmailService
        emailService.sendRegisterOtpEmail(trimmedEmail, otpCode, rawFullName.trim());

        java.util.Map<String, Object> result = new java.util.HashMap<>();
        result.put("success", true);
        result.put("email", trimmedEmail);
        result.put("expiresInSeconds", 300);
        result.put("message", "Mã xác thực OTP đã được gửi đến email " + trimmedEmail + ". Vui lòng kiểm tra hộp thư đến (hoặc hòm thư rác).");
        return result;
    }

    public java.util.Map<String, Object> forgotPassword(AuthDto.ForgotPasswordRequest request) {
        if (request == null || request.getEmail() == null || request.getEmail().isBlank()) {
            throw new IllegalArgumentException("Vui lòng nhập địa chỉ email");
        }
        String trimmedEmail = request.getEmail().trim().toLowerCase();
        if (!EMAIL_PATTERN.matcher(trimmedEmail).matches()) {
            throw new IllegalArgumentException("Định dạng email không hợp lệ (Ví dụ: name@example.com)");
        }

        // Chống spam: tối đa 5 yêu cầu trong 15 phút
        long recentRequests = xacthucOtpRepository.countByEmailAndOtpTypeAndCreatedAtAfter(
                trimmedEmail, "FORGOT_PASSWORD", java.time.OffsetDateTime.now().minusMinutes(15));
        if (recentRequests >= 5) {
            throw new IllegalArgumentException("Bạn đã yêu cầu quá nhiều mã OTP. Vui lòng thử lại sau 15 phút.");
        }

        boolean userExists = userRepository.existsByEmailIgnoreCase(trimmedEmail) || userRepository.existsByEmail(trimmedEmail);

        // Sinh mã OTP 6 chữ số ngẫu nhiên an toàn
        int code = new java.security.SecureRandom().nextInt(900000) + 100000;
        String otpCode = String.valueOf(code);

        if (userExists) {
            com.taskmanager.entity.XacThucOtp otp = com.taskmanager.entity.XacThucOtp.builder()
                    .email(trimmedEmail)
                    .otpCode(otpCode)
                    .otpType("FORGOT_PASSWORD")
                    .expiresAt(java.time.OffsetDateTime.now().plusMinutes(5))
                    .isUsed(false)
                    .attempts(0)
                    .createdAt(java.time.OffsetDateTime.now())
                    .build();
            xacthucOtpRepository.save(otp);

            String recipientName = userRepository.findByEmailIgnoreCase(trimmedEmail)
                    .or(() -> userRepository.findByEmail(trimmedEmail))
                    .map(NguoiDung::getFullName)
                    .orElse(null);

            // Gửi email qua EmailService
            emailService.sendOtpEmail(trimmedEmail, otpCode, recipientName);
        }

        java.util.Map<String, Object> result = new java.util.HashMap<>();
        result.put("success", true);
        result.put("email", trimmedEmail);
        result.put("expiresInSeconds", 300);
        result.put("message", "Mã xác nhận OTP đã được gửi đến email của bạn. Vui lòng kiểm tra hộp thư đến (hoặc hòm thư rác).");
        return result;
    }

    public java.util.Map<String, Object> verifyOtp(AuthDto.VerifyOtpRequest request) {
        if (request == null || request.getEmail() == null || request.getOtp() == null) {
            throw new IllegalArgumentException("Thông tin xác thực OTP không đầy đủ");
        }
        String trimmedEmail = request.getEmail().trim().toLowerCase();
        String inputOtp = request.getOtp().trim();

        com.taskmanager.entity.XacThucOtp otp = xacthucOtpRepository
                .findTopByEmailAndOtpTypeAndIsUsedFalseOrderByCreatedAtDesc(trimmedEmail, "FORGOT_PASSWORD")
                .orElseThrow(() -> new IllegalArgumentException("Mã OTP không hợp lệ hoặc đã hết hạn. Vui lòng yêu cầu mã mới."));

        if (otp.getExpiresAt().isBefore(java.time.OffsetDateTime.now())) {
            throw new IllegalArgumentException("Mã OTP đã hết hạn (chỉ có hiệu lực trong 5 phút). Vui lòng yêu cầu mã mới.");
        }

        if (otp.getAttempts() != null && otp.getAttempts() >= 5) {
            throw new IllegalArgumentException("Mã OTP đã bị khóa do nhập sai quá 5 lần. Vui lòng gửi yêu cầu lấy mã mới.");
        }

        if (!otp.getOtpCode().equals(inputOtp)) {
            otp.setAttempts((otp.getAttempts() == null ? 0 : otp.getAttempts()) + 1);
            xacthucOtpRepository.save(otp);
            int remain = Math.max(0, 5 - otp.getAttempts());
            throw new BadCredentialsException("Mã OTP không chính xác. Bạn còn " + remain + " lần thử.");
        }

        return java.util.Map.of("success", true, "message", "Xác thực mã OTP thành công");
    }

    public java.util.Map<String, Object> resetPassword(AuthDto.ResetPasswordRequest request) {
        if (request == null) {
            throw new IllegalArgumentException("Dữ liệu đặt lại mật khẩu không được để trống");
        }
        String trimmedEmail = request.getEmail() != null ? request.getEmail().trim().toLowerCase() : "";
        String inputOtp = request.getOtp() != null ? request.getOtp().trim() : "";
        String newPassword = request.getNewPassword();

        if (newPassword == null || newPassword.length() < 8 || newPassword.length() > 50
                || newPassword.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 72) {
            throw new IllegalArgumentException("Mật khẩu mới phải có từ 8 đến 50 ký tự và không vượt quá giới hạn mã hóa.");
        }

        com.taskmanager.entity.XacThucOtp otp = xacthucOtpRepository
                .findTopByEmailAndOtpTypeAndIsUsedFalseOrderByCreatedAtDesc(trimmedEmail, "FORGOT_PASSWORD")
                .orElseThrow(() -> new IllegalArgumentException("Mã OTP không hợp lệ hoặc đã được sử dụng."));

        if (otp.getExpiresAt().isBefore(java.time.OffsetDateTime.now())) {
            throw new IllegalArgumentException("Mã OTP đã hết hạn. Vui lòng yêu cầu mã mới.");
        }

        if (otp.getAttempts() != null && otp.getAttempts() >= 5) {
            throw new IllegalArgumentException("Mã OTP đã bị khóa do nhập sai quá 5 lần. Vui lòng gửi yêu cầu lấy mã mới.");
        }

        if (!inputOtp.matches("\\d{6}") || !otp.getOtpCode().equals(inputOtp)) {
            otp.setAttempts((otp.getAttempts() == null ? 0 : otp.getAttempts()) + 1);
            xacthucOtpRepository.save(otp);
            int remain = Math.max(0, 5 - otp.getAttempts());
            throw new BadCredentialsException("Mã OTP không chính xác. Bạn còn " + remain + " lần thử.");
        }

        NguoiDung user = userRepository.findByEmailIgnoreCase(trimmedEmail)
                .orElseGet(() -> userRepository.findByEmail(trimmedEmail)
                        .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy thông tin tài khoản người dùng")));

        user.setPasswordHash(passwordEncoder.encode(newPassword));
        if ("GOOGLE".equalsIgnoreCase(user.getAuthProvider())) {
            user.setAuthProvider("LOCAL_GOOGLE");
        }
        user.setUpdatedAt(java.time.OffsetDateTime.now());
        userRepository.save(user);

        // Đánh dấu OTP đã sử dụng
        otp.setIsUsed(true);
        xacthucOtpRepository.save(otp);

        return java.util.Map.of("success", true, "message", "Đặt lại mật khẩu thành công. Vui lòng đăng nhập bằng mật khẩu mới của bạn!");
    }

    public AuthDto.AuthResponse loginWithGoogle(AuthDto.GoogleLoginRequest request) {
        return loginWithGoogle(request, null);
    }

    public AuthDto.AuthResponse loginWithGoogle(AuthDto.GoogleLoginRequest request, jakarta.servlet.http.HttpServletRequest servletRequest) {
        if (request == null || request.getAccessToken() == null || request.getAccessToken().isBlank()) {
            throw new BadCredentialsException("Tài khoản Google không hợp lệ.");
        }
        GoogleIdentityVerifier.VerifiedGoogleUser googleUser = googleIdentityVerifier.verifyAccessToken(request.getAccessToken());
        String trimmedEmail = googleUser.email();
        if (!EMAIL_PATTERN.matcher(trimmedEmail).matches()) {
            throw new BadCredentialsException("Tài khoản Google không hợp lệ.");
        }
        String fullName = googleUser.fullName().isBlank() ? "Google User" : googleUser.fullName();
        String avatarUrl = googleUser.avatarUrl();
        String googleId = googleUser.subject();

        // Tìm người dùng theo googleId hoặc theo email
        NguoiDung user = userRepository.findByGoogleId(googleId)
                .or(() -> userRepository.findByEmailIgnoreCase(trimmedEmail))
                .orElse(null);

        var sysSettings = systemSettingService.getSettings();
        boolean isExistingAdmin = user != null && hasAdminRole(user);
        if (Boolean.FALSE.equals(sysSettings.getAllowGoogleLogin()) && !isExistingAdmin) {
            throw new IllegalStateException("Tính năng đăng nhập qua Google hiện đang được Quản trị viên tạm tắt.");
        }
        if (Boolean.TRUE.equals(sysSettings.getMaintenanceMode()) && !isExistingAdmin) {
            String maintMsg = (sysSettings.getMaintenanceMessage() != null && !sysSettings.getMaintenanceMessage().isBlank())
                    ? sysSettings.getMaintenanceMessage()
                    : "Hệ thống đang được bảo trì định kỳ. Vui lòng quay lại sau ít phút.";
            throw new IllegalStateException(maintMsg);
        }

        if (user != null) {
            if (!Boolean.TRUE.equals(user.getIsActive())) {
                throw new BadCredentialsException("Tài khoản Google không hợp lệ.");
            }
            if (user.getGoogleId() != null && !user.getGoogleId().isBlank()
                    && !user.getGoogleId().equals(googleId)) {
                throw new BadCredentialsException("Tài khoản Google không hợp lệ.");
            }
            if ((user.getGoogleId() == null || user.getGoogleId().isBlank())
                    && !googleUser.authoritativeEmail()) {
                throw new BadCredentialsException("Hãy đăng nhập bằng mật khẩu để liên kết tài khoản Google.");
            }
            if (user.getGoogleId() == null || user.getGoogleId().isBlank()) {
                user.setGoogleId(googleId);
            }
            if (avatarUrl != null && !avatarUrl.isBlank() && (user.getAvatarUrl() == null || user.getAvatarUrl().isBlank())) {
                user.setAvatarUrl(avatarUrl);
            }
            if (user.getAuthProvider() == null || (!"LOCAL_GOOGLE".equalsIgnoreCase(user.getAuthProvider()) && !"LOCAL".equalsIgnoreCase(user.getAuthProvider()))) {
                user.setAuthProvider("GOOGLE");
            } else if ("LOCAL".equalsIgnoreCase(user.getAuthProvider())) {
                user.setAuthProvider("LOCAL_GOOGLE");
            }
            user.setIsEmailVerified(true);
            user.setUpdatedAt(java.time.OffsetDateTime.now());
            user = userRepository.save(user);
        } else {
            VaiTro userRole = roleRepository.findByName("ROLE_USER")
                    .orElseGet(() -> roleRepository.save(VaiTro.builder().name("ROLE_USER").description("User").build()));

            NguoiDung newUser = NguoiDung.builder()
                    .email(trimmedEmail)
                    .fullName(fullName)
                    .googleId(googleId)
                    .avatarUrl(avatarUrl)
                    .authProvider("GOOGLE")
                    .passwordHash(passwordEncoder.encode(java.util.UUID.randomUUID().toString()))
                    .roles(Set.of(userRole))
                    .isActive(true)
                    .isEmailVerified(true)
                    .createdAt(java.time.OffsetDateTime.now())
                    .updatedAt(java.time.OffsetDateTime.now())
                    .build();

            user = userRepository.save(newUser);
        }

        String sessionId = userSessionService.createSession(user.getId(), servletRequest);
        activityLogService.logAuthEvent(
                user.getId(),
                user.getEmail(),
                hasAdminRole(user) ? "ADMIN" : "USER",
                "GOOGLE_LOGIN",
                "Đăng nhập qua Google OAuth thành công",
                "SUCCESS",
                servletRequest
        );

        return buildAuthResponse(
                user,
                jwtTokenService.issueToken(user, sessionId),
                !"GOOGLE".equalsIgnoreCase(user.getAuthProvider())
        );
    }

    public java.util.Map<String, Object> sendEmailVerificationOtp(Long userId) {
        NguoiDung user = userRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy thông tin tài khoản người dùng"));

        if (Boolean.TRUE.equals(user.getIsEmailVerified())) {
            java.util.Map<String, Object> res = new java.util.HashMap<>();
            res.put("success", true);
            res.put("alreadyVerified", true);
            res.put("email", user.getEmail());
            res.put("message", "Email tài khoản của bạn đã được xác minh.");
            return res;
        }

        String trimmedEmail = user.getEmail().trim().toLowerCase();
        long recentRequests = xacthucOtpRepository.countByEmailAndOtpTypeAndCreatedAtAfter(
                trimmedEmail, "VERIFY_EMAIL", java.time.OffsetDateTime.now().minusMinutes(15));
        if (recentRequests >= 5) {
            throw new IllegalArgumentException("Bạn đã yêu cầu quá nhiều mã OTP xác minh email. Vui lòng thử lại sau 15 phút.");
        }

        int code = new java.security.SecureRandom().nextInt(900000) + 100000;
        String otpCode = String.valueOf(code);

        com.taskmanager.entity.XacThucOtp otp = com.taskmanager.entity.XacThucOtp.builder()
                .email(trimmedEmail)
                .otpCode(otpCode)
                .otpType("VERIFY_EMAIL")
                .expiresAt(java.time.OffsetDateTime.now().plusMinutes(5))
                .isUsed(false)
                .attempts(0)
                .createdAt(java.time.OffsetDateTime.now())
                .build();
        xacthucOtpRepository.save(otp);

        boolean mailSent = emailService.sendEmailVerificationOtp(trimmedEmail, otpCode, user.getFullName());

        java.util.Map<String, Object> result = new java.util.HashMap<>();
        result.put("success", true);
        result.put("alreadyVerified", false);
        result.put("mailSent", mailSent);
        result.put("email", trimmedEmail);
        result.put("expiresInSeconds", 300);
        result.put("message", mailSent
                ? "Mã xác minh 6 chữ số đã được gửi tới " + trimmedEmail + ". Vui lòng kiểm tra hộp thư đến."
                : "Tính năng gửi email xác minh hiện chưa sẵn sàng. Vui lòng thử lại sau.");
        return result;
    }

    public AuthDto.AuthResponse verifyAccountEmail(Long userId, String rawOtp) {
        return verifyAccountEmail(userId, rawOtp, null);
    }

    public AuthDto.AuthResponse verifyAccountEmail(Long userId, String rawOtp, String currentSid) {
        NguoiDung user = userRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy thông tin tài khoản người dùng"));

        if (rawOtp == null || rawOtp.trim().isEmpty()) {
            throw new IllegalArgumentException("Vui lòng nhập mã xác minh OTP gồm 6 chữ số.");
        }
        String inputOtp = rawOtp.trim();
        if (!inputOtp.matches("\\d{6}")) {
            throw new IllegalArgumentException("Mã OTP phải có đúng 6 chữ số.");
        }

        String trimmedEmail = user.getEmail().trim().toLowerCase();
        com.taskmanager.entity.XacThucOtp otp = xacthucOtpRepository
                .findTopByEmailAndOtpTypeAndIsUsedFalseOrderByCreatedAtDesc(trimmedEmail, "VERIFY_EMAIL")
                .orElseThrow(() -> new IllegalArgumentException("Mã OTP không hợp lệ hoặc đã hết hạn. Vui lòng yêu cầu gửi lại mã."));

        if (otp.getExpiresAt().isBefore(java.time.OffsetDateTime.now())) {
            throw new IllegalArgumentException("Mã OTP đã hết hạn (hiệu lực 5 phút). Vui lòng yêu cầu mã mới.");
        }

        if (otp.getAttempts() != null && otp.getAttempts() >= 5) {
            throw new IllegalArgumentException("Mã OTP đã bị khóa do nhập sai quá 5 lần. Vui lòng yêu cầu mã mới.");
        }

        if (!otp.getOtpCode().equals(inputOtp)) {
            otp.setAttempts((otp.getAttempts() == null ? 0 : otp.getAttempts()) + 1);
            xacthucOtpRepository.save(otp);
            int remain = Math.max(0, 5 - otp.getAttempts());
            throw new BadCredentialsException("Mã OTP không chính xác. Bạn còn " + remain + " lần thử.");
        }

        otp.setIsUsed(true);
        xacthucOtpRepository.save(otp);

        user.setIsEmailVerified(true);
        user.setUpdatedAt(java.time.OffsetDateTime.now());
        NguoiDung saved = userRepository.save(user);

        return buildAuthResponse(
                saved,
                jwtTokenService.issueToken(saved, currentSid),
                !"GOOGLE".equalsIgnoreCase(saved.getAuthProvider())
        );
    }

}
