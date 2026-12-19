# SmartTask AI — Hệ thống Quản lý & Tự động Lập lịch Công việc Cá nhân và Đội nhóm

SmartTask AI là nền tảng đa nền tảng (**Web React/TypeScript + Android Flutter + Backend Spring Boot + PostgreSQL**) tích hợp **Google Gemini AI** hỗ trợ lập lịch tự động, phân rã công việc, bóc tách ngôn ngữ tự nhiên, quản lý ghi chú, theo dõi thói quen, cộng tác nhóm theo thời gian thực và gợi ý địa điểm gần đây.

---

## 1. Kiến trúc & Công nghệ

| Thành phần | Công nghệ | Cổng / Thư mục |
| :--- | :--- | :--- |
| **Backend API** | Spring Boot 4.1.2, Java 21 LTS, Spring Security (JWT HMAC-SHA256), JPA/Hibernate, WebClient, SSE Realtime | `http://localhost:8085/api` · `backend/` |
| **Web Frontend** | React 18, TypeScript, Vite, 100% Vanilla CSS (Light/Dark theme), Axios | `http://localhost:5173` · `frontend/` |
| **Android App** | Flutter (Dart SDK `^3.14`), Provider, Dio, Geolocator, Home Widgets | `smarttask_android/` (thư mục tách riêng) |
| **Database** | PostgreSQL 17.11, múi giờ chuẩn `Asia/Ho_Chi_Minh` (GMT+7) | `localhost:5432/quanlycongviec_db` · `database/` |

---

## 2. Tính năng nổi bật (Bản RTM 1.0)

- **Lịch biểu 24h (Ngày/Tuần/Tháng) & Công việc:** Kéo thả, đổi thời lượng, nhân bản nhanh, lọc không gian làm việc, chia sẻ lịch trình bằng lời mời/mã chia sẻ, khóa riêng tư bằng mật khẩu (`Privacy Lock`).
- **Trợ lý Gemini AI:** Lập lịch tự động có xem trước, phân rã công việc thành bước con, bóc tách câu lệnh tự nhiên, tóm tắt ghi chú (tôn trọng quyền AI & khóa riêng tư), quét thời khóa biểu từ ảnh/file kèm khung giờ cá nhân (`khunggio`).
- **Ma trận Eisenhower, Thói quen & Năng suất:** Kéo thả 4 góc phần tư, check-in chuỗi thói quen (streak), báo cáo năng suất theo ngày/tuần/tháng.
- **Ghi chú cá nhân & Không gian đội nhóm (Team Workspace):** Soạn thảo ghi chú có ghim/khóa riêng tư, quản lý không gian nhóm (Board/List/Calendar), phân quyền thành viên, bình luận và đồng bộ SSE realtime hai chiều giữa Web và Android.
- **Định vị & Gợi ý địa điểm thực tế:** Phân giải địa danh tiếng Việt 3 tầng (OpenStreetMap Nominatim → ArcGIS → BigDataCloud), hỗ trợ định vị mạng cho máy bàn không có GPS (`/api/locations/network-locate`), nhập khu vực thủ công và đồng bộ vị trí giữa Web ↔ Android.
- **Bảng điều khiển Quản trị (Admin Control Panel):** Giám sát thời gian thực tài khoản, phiên đăng nhập, nhật ký hoạt động, lưu trữ media, trạng thái AI và phát thông báo hệ thống.
- **Bảo mật & Tối ưu:** JWT + quản lý/thu hồi phiên theo thiết bị, lọc SQL Injection 2 tầng (client & server), bảo vệ race condition đa tab / đổi phiên, chuẩn hóa HashMap O(1) cho tra cứu danh mục/không gian/thói quen.

---

## 3. Cấu hình môi trường & Khởi chạy

### Bước 1: Cơ sở dữ liệu PostgreSQL
1. Tạo database `quanlycongviec_db` trên PostgreSQL cổng `5432`.
2. Chạy kịch bản khởi tạo schema chuẩn tại `database/init_db_quanlycongviec.sql`.

### Bước 2: Biến môi trường bí mật (không commit lên Git)
Tạo file `backend/.env.properties` (đã được `.gitignore` loại trừ) để cấu hình khóa bí mật cục bộ:
```properties
GEMINI_API_KEY=your_gemini_api_key
GROQ_API_KEY=
SERPER_API_KEY=
MAIL_PASSWORD=
GOOGLE_CLIENT_SECRET=
```
Spring Boot tự động nạp file này thông qua `spring.config.import=optional:file:.env.properties,optional:file:backend/.env.properties`.

### Bước 3: Chạy Backend API
```powershell
cd backend
..\tools\apache-maven-3.9.6\bin\mvn.cmd spring-boot:run
```
Hoặc chạy bản đóng gói JAR phát hành:
```powershell
cd backend
..\tools\apache-maven-3.9.6\bin\mvn.cmd clean package
java -jar target\taskmanager-backend-1.0.0-SNAPSHOT.jar
```

### Bước 4: Chạy Web Frontend
```powershell
$env:PATH = "$pwd\tools\node-v20.12.2-win-x64;" + $env:PATH
cd frontend
npm install
npm run dev
```
Build bản phát hành sản xuất (`frontend/dist/`):
```powershell
npm run build
```

---

## 4. Kiểm thử hồi quy (RTM Verification)

- **Web (chạy từ `frontend/`):**
  ```powershell
  node tests/session-races.cjs
  node tests/location-service.cjs
  npm run build
  ```
- **Android (chạy từ `smarttask_android/`):**
  ```powershell
  flutter analyze --no-pub --no-fatal-infos
  flutter test --no-pub test/independent_regressions_test.dart
  flutter build apk --release --no-pub
  ```

---

## 5. Tài liệu hệ thống đi kèm

- `AGENTS.md` — Quy chuẩn kiến trúc, cơ sở dữ liệu, bảo mật và danh mục API.
- `CSDL_CHI_TIET_TRUONG_DU_LIEU.md` & `BAO_CAO_CSDL_THUC_THE_THUOC_TINH.md` — Đặc tả chi tiết thực thể, thuộc tính và ràng buộc CSDL 3NF.
- `THIET_KE_CSDL_QUANLY_DOI_NHOM.md` — Thiết kế mở rộng cho phân hệ Không gian Đội nhóm & Chia sẻ lịch.
