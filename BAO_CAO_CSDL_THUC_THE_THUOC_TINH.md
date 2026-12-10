# BÁO CÁO CƠ SỞ DỮ LIỆU SMARTTASK AI — THỰC THỂ, THUỘC TÍNH & QUAN HỆ

> **Nguồn trích xuất trực tiếp từ PostgreSQL 17.11** bằng công cụ `psql` trên CSDL `quanlycongviec_db` (schema `public`).  
> **Tổng quy mô hiện tại**: **18 thực thể (bảng)** · **208 thuộc tính (cột)** · **56 ràng buộc** (Primary Key, Foreign Key, Unique).

---

## 1. TỔNG QUAN DANH SÁCH 18 THỰC THỂ

| # | Tên bảng | Nhóm nghiệp vụ | Số cột | Vai trò chính |
| :---: | :--- | :--- | :---: | :--- |
| 1 | `nguoidung` | Tài khoản & Bảo mật | 12 | Lưu thông tin tài khoản người dùng (Local & Google) |
| 2 | `vaitro` | Tài khoản & Bảo mật | 3 | Danh mục vai trò phân quyền hệ thống (`ROLE_USER`, `ROLE_ADMIN`) |
| 3 | `vaitronguoidung` | Tài khoản & Bảo mật | 2 | Bảng trung gian gán nhiều vai trò cho người dùng (N–N) |
| 4 | `xacthucotp` | Tài khoản & Bảo mật | 8 | Lưu mã OTP 6 số xác thực đăng ký và quên mật khẩu |
| 5 | `caidatnguoidung` | Cá nhân hóa | 32 | Lưu toàn bộ thiết lập làm việc, AI, thông báo, giao diện, vị trí |
| 6 | `khonggianlamviec` | Không gian & Nhóm | 10 | Phân tách không gian làm việc Cá nhân (`PERSONAL`) và Nhóm (`TEAM`) |
| 7 | `thanhviennhom` | Không gian & Nhóm | 5 | Danh sách thành viên & vai trò (`OWNER`/`ADMIN`/`MEMBER`) trong nhóm |
| 8 | `danhmuc` | Công việc & Lịch | 9 | Nhóm phân loại công việc kèm màu sắc, biểu tượng |
| 9 | `congviec` | Công việc & Lịch | 33 | Thực thể trung tâm: công việc cá nhân, ma trận Eisenhower & issue nhóm kiểu Jira |
| 10 | `congvieccon` | Công việc & Lịch | 7 | Các bước nhỏ (subtask/checklist) trực thuộc một công việc |
| 11 | `khoithoigian` | Công việc & Lịch | 18 | Khối lịch trình theo khung giờ cụ thể trên lịch 24h |
| 12 | `khunggio` | Công việc & Lịch | 11 | Các khung giờ cố định (tiết học, ca làm) phục vụ AI quy đổi lịch |
| 13 | `nhatkythoiquen` | Theo dõi & Báo cáo | 7 | Check-in hoàn thành hằng ngày cho công việc lặp lại (tính streak) |
| 14 | `nhatkynangsuat` | Theo dõi & Báo cáo | 9 | Thống kê tổng hợp năng suất theo từng ngày |
| 15 | `thongbao` | Theo dõi & Báo cáo | 10 | Thông báo nhắc hạn, quá hạn, cảnh báo & đề xuất AI |
| 16 | `nhatkyai` | AI, Media & Địa điểm | 9 | Nhật ký gọi Gemini AI (lập lịch, bóc tách, phân rã, nhập TKB) |
| 17 | `lich_su_media` | AI, Media & Địa điểm | 7 | Lịch sử ảnh đại diện và ảnh/video hình nền người dùng tải lên |
| 18 | `lichsudiadiem` | AI, Media & Địa điểm | 16 | Lịch sử địa điểm Google Maps đã chọn để gợi ý theo tần suất ghé thăm |

---

## 2. SƠ ĐỒ QUAN HỆ THỰC THỂ TỔNG THỂ (ERD)

```mermaid
erDiagram
    nguoidung ||--o| caidatnguoidung : "1-1 cau hinh"
    nguoidung ||--o{ vaitronguoidung : "co"
    vaitro ||--o{ vaitronguoidung : "gan cho"
    nguoidung ||--o{ khonggianlamviec : "so huu"
    khonggianlamviec ||--o{ thanhviennhom : "gom thanh vien"
    nguoidung ||--o{ thanhviennhom : "tham gia"
    khonggianlamviec ||--o{ danhmuc : "chua"
    nguoidung ||--o{ danhmuc : "tao"
    khonggianlamviec ||--o{ congviec : "chua"
    danhmuc ||--o{ congviec : "phan loai"
    nguoidung ||--o{ congviec : "tao (NguoiDungId)"
    nguoidung ||--o{ congviec : "phu trach (NguoiDuocGiaoId)"
    congviec ||--o{ congviec : "cha - con (CongViecChaId)"
    congviec ||--o{ congvieccon : "gom buoc nho"
    congviec ||--o{ khoithoigian : "xep lich"
    nguoidung ||--o{ khoithoigian : "so huu"
    nguoidung ||--o{ khunggio : "cau hinh"
    congviec ||--o{ nhatkythoiquen : "check-in"
    nguoidung ||--o{ nhatkythoiquen : "ghi nhan"
    nguoidung ||--o{ nhatkynangsuat : "thong ke ngay"
    nguoidung ||--o{ thongbao : "nhan"
    congviec ||--o{ thongbao : "lien quan"
    nguoidung ||--o{ nhatkyai : "su dung AI"
    nguoidung ||--o{ lich_su_media : "tai len"
    nguoidung ||--o{ lichsudiadiem : "chon dia diem"
```

---

## 3. CHI TIẾT TỪNG THỰC THỂ & THUỘC TÍNH

### 3.1. `nguoidung` — Tài khoản người dùng
Lưu thông tin định danh, xác thực và hồ sơ cơ bản của từng người dùng.

| Thuộc tính | Kiểu dữ liệu | Ràng buộc | Giải thích ngắn gọn | Quan hệ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `bigint` | PK | Mã định danh duy nhất của người dùng | Thực thể gốc được 14 bảng khác tham chiếu |
| `Email` | `varchar(120)` | NOT NULL, UNIQUE | Email đăng nhập duy nhất | Tham chiếu logic với `xacthucotp.Email` |
| `MatKhau` | `varchar(255)` | NULL | Mật khẩu đã băm BCrypt (có thể trống nếu đăng nhập Google) | — |
| `HoVaTen` | `varchar(100)` | NOT NULL | Tên hiển thị của người dùng | — |
| `SoDienThoai` | `varchar(20)` | NULL | Số điện thoại cá nhân | — |
| `AnhDaiDien` | `text` | NULL | Đường dẫn URL ảnh đại diện | — |
| `NguonXacThuc` | `varchar(20)` | Default `'LOCAL'` | Nguồn tài khoản: `LOCAL` hoặc `GOOGLE` | — |
| `GoogleId` | `varchar(100)` | UNIQUE, NULL | Mã định danh từ Google OAuth | — |
| `KichHoat` | `boolean` | Default `true` | Trạng thái tài khoản đang hoạt động hay bị khóa | — |
| `XacThucEmail` | `boolean` | Default `false` | Đánh dấu email đã được xác minh OTP | — |
| `NgayTao` | `timestamptz` | Default `now()` | Thời điểm tạo tài khoản | — |
| `NgayCapNhat` | `timestamptz` | Default `now()` | Thời điểm cập nhật hồ sơ gần nhất | — |

---

### 3.2. `vaitro` — Vai trò hệ thống
Danh mục các quyền hạn ở mức toàn hệ thống.

| Thuộc tính | Kiểu dữ liệu | Ràng buộc | Giải thích ngắn gọn | Quan hệ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `integer` | PK | Mã vai trò | Được `vaitronguoidung.VaiTroId` tham chiếu |
| `TenVaiTro` | `varchar(50)` | NOT NULL, UNIQUE | Tên vai trò chuẩn (`ROLE_USER`, `ROLE_ADMIN`) | — |
| `MoTa` | `varchar(255)` | NULL | Mô tả quyền hạn của vai trò | — |

---

### 3.3. `vaitronguoidung` — Phân quyền người dùng (Bảng trung gian N–N)
Liên kết nhiều-nhiều giữa người dùng và vai trò hệ thống.

| Thuộc tính | Kiểu dữ liệu | Ràng buộc | Giải thích ngắn gọn | Quan hệ |
| :--- | :--- | :--- | :--- | :--- |
| `NguoiDungId` | `bigint` | PK, FK | Mã người dùng | → `nguoidung(id)` (`ON DELETE CASCADE`) |
| `VaiTroId` | `integer` | PK, FK | Mã vai trò được gán | → `vaitro(id)` (`ON DELETE CASCADE`) |

---

### 3.4. `xacthucotp` — Mã xác thực OTP qua Email
Quản lý mã OTP 6 số dùng cho đăng ký tài khoản và khôi phục/đổi mật khẩu.

| Thuộc tính | Kiểu dữ liệu | Ràng buộc | Giải thích ngắn gọn | Quan hệ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `bigint` | PK | Mã bản ghi OTP | — |
| `Email` | `varchar(120)` | NOT NULL | Email nhận mã OTP | Khớp logic với `nguoidung.Email` |
| `MaOtp` | `varchar(10)` | NOT NULL | Chuỗi mã OTP 6 chữ số | — |
| `LoaiOtp` | `varchar(30)` | Default `'FORGOT_PASSWORD'` | Mục đích OTP (`FORGOT_PASSWORD`, `REGISTER`) | — |
| `HetHanLuc` | `timestamptz` | NOT NULL | Thời điểm mã OTP hết hiệu lực (thường 5 phút) | — |
| `DaSuDung` | `boolean` | Default `false` | Đánh dấu mã đã được dùng hay chưa | — |
| `SoLanThu` | `integer` | Default `0` | Số lần nhập sai (chống dò mã, giới hạn tối đa 5 lần) | — |
| `NgayTao` | `timestamptz` | Default `now()` | Thời điểm phát sinh mã | — |

---

### 3.5. `caidatnguoidung` — Thiết lập cá nhân (Quan hệ 1–1 với `nguoidung`)
Lưu toàn bộ tùy chọn giờ làm việc, trợ lý AI, giao diện, hình nền, thông báo và tọa độ vị trí.

| Thuộc tính | Kiểu dữ liệu | Ràng buộc | Giải thích ngắn gọn | Quan hệ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `bigint` | PK | Mã bản ghi cài đặt | — |
| `NguoiDungId` | `bigint` | NOT NULL, UNIQUE, FK | Người dùng sở hữu cấu hình (quan hệ 1–1) | → `nguoidung(id)` (`ON DELETE CASCADE`) |
| `GioBatDauLamViec` | `time` | Default `'08:00:00'` | Giờ bắt đầu làm việc trong ngày | — |
| `GioKetThucLamViec` | `time` | Default `'18:00:00'` | Giờ kết thúc làm việc trong ngày | — |
| `NgayLamViec` | `varchar(50)` | Default `'MON..FRI'` | Các ngày làm việc trong tuần (`MON,TUE,...`) | — |
| `GioNghiTruaBatDau` | `time` | Default `'12:00:00'` | Giờ bắt đầu nghỉ trưa (AI tránh xếp việc) | — |
| `GioNghiTruaKetThuc` | `time` | Default `'13:00:00'` | Giờ kết thúc nghỉ trưa | — |
| `ThoiGianDemPhut` | `integer` | Default `15` | Thời gian nghỉ đệm giữa 2 công việc (phút) | — |
| `ThoiGianHieuSuatCao` | `varchar(20)` | Default `'MORNING'` | Khung giờ tập trung tốt nhất (`MORNING`/`AFTERNOON`/`EVENING`/`ALL_DAY`) | — |
| `ChoPhepCuoiTuan` | `boolean` | Default `true` | Cho phép AI đề xuất việc giải trí/sức khỏe vào T7–CN | — |
| `TuDongDoiLich` | `boolean` | Default `true` | Tự động dời lịch khi công việc bị quá hạn | — |
| `TuDongTimKhoangTrong` | `boolean` | Default `true` | Cho phép AI tự tìm khung giờ trống cho việc chưa xếp lịch | — |
| `LuonHoiTruocKhiDoi` | `boolean` | Default `true` | Luôn hiển thị bản xem trước để người dùng xác nhận | — |
| `ChoPhepChiaNhoViec` | `boolean` | Default `true` | Cho phép AI chia nhỏ công việc dài thành nhiều phiên | — |
| `TuDongDoiLichCoDinh` | `boolean` | Default `false` | Có cho phép AI dời lịch cố định hay không | — |
| `NhacNhoTruocPhut` | `integer` | Default `15` | Nhắc trước khi công việc bắt đầu bao nhiêu phút | — |
| `GioKhongLamPhienBatDau` | `time` | Default `'22:00:00'` | Giờ bắt đầu chế độ Không làm phiền (DND) | — |
| `GioKhongLamPhienKetThuc` | `time` | Default `'07:00:00'` | Giờ kết thúc chế độ Không làm phiền (hỗ trợ qua đêm) | — |
| `ThongBaoThietBi` | `boolean` | Default `true` | Bật/tắt thông báo trên trình duyệt/thiết bị | — |
| `EmailTomTatBuoiSang` | `boolean` | Default `false` | Gửi email tóm tắt lịch trình mỗi sáng | — |
| `NgonNgu` | `varchar(50)` | Default `'Tiếng Việt'` | Ngôn ngữ hiển thị | — |
| `MuiGio` | `varchar(50)` | Default `'Asia/Ho_Chi_Minh'` | Múi giờ chuẩn của người dùng | — |
| `GiaoDien` | `varchar(20)` | Default `'LIGHT'` | Giao diện Sáng (`LIGHT`) hoặc Tối (`DARK`) | — |
| `HinhNenUrl` | `text` | NULL | Đường dẫn ảnh hoặc video nền cá nhân hóa | — |
| `LoaiHinhNen` | `varchar(20)` | Default `'NONE'` | Loại hình nền (`NONE`, `IMAGE`, `VIDEO`) | — |
| `DoPhuToi` | `integer` | Default `50` | Độ phủ mờ/tối lên hình nền (0–100%) để dễ đọc chữ | — |
| `ChoPhepViTri` | `boolean` | Default `false` | Người dùng đã cấp quyền vị trí cho gợi ý địa điểm gần đây chưa | — |
| `ViDoHienTai` | `double precision` | NULL | Vĩ độ GPS hiện tại đã lưu | — |
| `KinhDoHienTai` | `double precision` | NULL | Kinh độ GPS hiện tại đã lưu | — |
| `TenKhuVuc` | `varchar(255)` | NULL | Tên khu vực hiển thị gần nhất (VD: *Đông Hòa, Dĩ An*) | — |
| `NgayTao` | `timestamptz` | Default `now()` | Thời điểm khởi tạo cài đặt | — |
| `NgayCapNhat` | `timestamptz` | Default `now()` | Thời điểm lưu cài đặt gần nhất | — |

---

### 3.6. `khonggianlamviec` — Không gian làm việc (Cá nhân & Nhóm)
Tách biệt hoàn toàn dữ liệu giữa từng không gian cá nhân và các dự án làm việc nhóm kiểu Jira.

| Thuộc tính | Kiểu dữ liệu | Ràng buộc | Giải thích ngắn gọn | Quan hệ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `bigint` | PK | Mã không gian làm việc | Được `congviec`, `danhmuc`, `thanhviennhom` tham chiếu |
| `NguoiDungId` | `bigint` | NOT NULL, FK | Người tạo / chủ sở hữu không gian (Owner) | → `nguoidung(id)` (`ON DELETE CASCADE`) |
| `TenKhongGian` | `varchar(100)` | NOT NULL | Tên không gian (VD: *Không gian cá nhân*, *Đồ án Web*) | — |
| `TenBieuTuong` | `varchar(50)` | Default `'Briefcase'` | Tên icon hiển thị của không gian | — |
| `MacDinh` | `boolean` | Default `false` | Đánh dấu không gian mặc định của tài khoản | — |
| `LoaiKhongGian` | `varchar(20)` | NOT NULL, Default `'PERSONAL'` | Loại không gian: `PERSONAL` (Cá nhân) hoặc `TEAM` (Nhóm) | — |
| `MaDuAn` | `varchar(16)` | NULL | Mã viết tắt dự án nhóm kiểu Jira (VD: `SMT`, `WEB`) | — |
| `MoTa` | `text` | NULL | Mô tả ngắn mục tiêu dự án nhóm | — |
| `NgayTao` | `timestamptz` | Default `now()` | Thời điểm tạo không gian | — |
| `NgayCapNhat` | `timestamptz` | Default `now()` | Thời điểm chỉnh sửa gần nhất | — |

---

### 3.7. `thanhviennhom` — Thành viên trong Không gian Nhóm
Quản lý danh sách thành viên và vai trò cộng tác trong từng không gian `TEAM`.  
*Ràng buộc duy nhất*: `UNIQUE ("KhongGianId", "NguoiDungId")`.

| Thuộc tính | Kiểu dữ liệu | Ràng buộc | Giải thích ngắn gọn | Quan hệ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `bigint` | PK | Mã bản ghi thành viên | — |
| `KhongGianId` | `bigint` | NOT NULL, FK, UQ | Không gian nhóm mà thành viên tham gia | → `khonggianlamviec(id)` (`ON DELETE CASCADE`) |
| `NguoiDungId` | `bigint` | NOT NULL, FK, UQ | Tài khoản thành viên | → `nguoidung(id)` (`ON DELETE CASCADE`) |
| `VaiTro` | `varchar(20)` | NOT NULL, Default `'MEMBER'` | Quyền trong nhóm: `OWNER`, `ADMIN`, `MEMBER` | — |
| `NgayThamGia` | `timestamptz` | Default `now()` | Thời điểm được thêm vào nhóm | — |

---

### 3.8. `danhmuc` — Danh mục / Nhóm phân loại công việc
Phân nhóm công việc theo chủ đề (Học tập, Công việc, Sức khỏe, Giải trí...) kèm mã màu hiển thị trên lịch.

| Thuộc tính | Kiểu dữ liệu | Ràng buộc | Giải thích ngắn gọn | Quan hệ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `bigint` | PK | Mã danh mục | Được `congviec.DanhMucId` tham chiếu |
| `NguoiDungId` | `bigint` | NOT NULL, FK | Người tạo danh mục | → `nguoidung(id)` (`ON DELETE CASCADE`) |
| `KhongGianId` | `bigint` | NULL, FK | Không gian chứa danh mục này | → `khonggianlamviec(id)` (`ON DELETE CASCADE`) |
| `TenDanhMuc` | `varchar(100)` | NOT NULL | Tên danh mục | — |
| `MaMau` | `varchar(20)` | Default `'#4F46E5'` | Mã màu HEX hiển thị thẻ lịch & biểu đồ | — |
| `TenBieuTuong` | `varchar(50)` | Default `'Folder'` | Tên icon minh họa | — |
| `MacDinh` | `boolean` | Default `false` | Danh mục khởi tạo mặc định | — |
| `NgayTao` | `timestamptz` | Default `now()` | Thời điểm tạo | — |
| `NgayCapNhat` | `timestamptz` | Default `now()` | Thời điểm cập nhật gần nhất | — |

---

### 3.9. `congviec` — Công việc / Issue (Thực thể trung tâm)
Lưu toàn bộ đầu việc cá nhân, thói quen lặp lại, khóa riêng tư, địa điểm gợi ý và đầu việc nhóm kiểu Jira.

| Thuộc tính | Kiểu dữ liệu | Ràng buộc | Giải thích ngắn gọn | Quan hệ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `bigint` | PK | Mã công việc | Được `congvieccon`, `khoithoigian`, `nhatkythoiquen`, `thongbao` và chính `congviec` tham chiếu |
| `NguoiDungId` | `bigint` | NOT NULL, FK | Người tạo công việc (Creator / Reporter) | → `nguoidung(id)` (`ON DELETE CASCADE`) |
| `KhongGianId` | `bigint` | NOT NULL, FK | Không gian cá nhân hoặc nhóm chứa công việc | → `khonggianlamviec(id)` (`ON DELETE CASCADE`) |
| `DanhMucId` | `bigint` | NULL, FK | Danh mục phân loại màu sắc | → `danhmuc(id)` (`ON DELETE RESTRICT`) |
| `CongViecChaId` | `bigint` | NULL, FK | Liên kết công việc cha (nếu tách phân cấp task) | → `congviec(id)` (`ON DELETE CASCADE`) |
| `NguoiDuocGiaoId` | `bigint` | NULL, FK | Thành viên được giao phụ trách (Assignee trong nhóm) | → `nguoidung(id)` (`ON DELETE SET NULL`) |
| `TieuDe` | `varchar(255)` | NOT NULL | Tên / tiêu đề công việc | — |
| `MoTa` | `text` | NULL | Mô tả chi tiết công việc | — |
| `GhiChu` | `text` | NULL | Ghi chú nhanh (bao gồm thông tin địa điểm đã chèn) | — |
| `MucDoUuTien` | `varchar(20)` | Default `'MEDIUM'` | Mức ưu tiên: `LOW`, `MEDIUM`, `HIGH`, `URGENT` | — |
| `GocPhanTu` | `varchar(20)` | Default `'SCHEDULE'` | Ma trận Eisenhower: `DO_FIRST`, `SCHEDULE`, `DELEGATE`, `DONT_DO` | — |
| `TrangThai` | `varchar(20)` | Default `'TODO'` | Trạng thái chung: `TODO`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`, `OVERDUE` | — |
| `HanChot` | `timestamptz` | NULL | Hạn chót hoàn thành (deadline) | — |
| `ThoiLuongUocTinh` | `integer` | Default `30` | Thời lượng dự kiến thực hiện (phút) | — |
| `ThoiLuongThucTe` | `integer` | Default `0` | Thời lượng thực tế đã hoàn thành (phút) | — |
| `LichCoDinh` | `boolean` | Default `false` | Đánh dấu sự kiện có giờ cố định (không tự dời) | — |
| `BatDauCoDinh` | `timestamptz` | NULL | Thời điểm bắt đầu cố định | — |
| `KetThucCoDinh` | `timestamptz` | NULL | Thời điểm kết thúc cố định | — |
| `LapLai` | `boolean` | Default `false` | Đánh dấu công việc/thói quen lặp lại định kỳ | — |
| `QuyTacLapLai` | `varchar(100)` | NULL | Chu kỳ lặp (`DAILY`, `WEEKDAYS`, `WEEKLY`, `MONTHLY`) | — |
| `KhoaRiengTu` | `boolean` | NULL | Che mờ nội dung, yêu cầu mật khẩu để xem (Privacy Lock) | — |
| `DiaDiem` | `varchar(255)` | NULL | Tên địa điểm thực hiện đã chọn | — |
| `ViDo` | `double precision` | NULL | Vĩ độ của địa điểm | — |
| `KinhDo` | `double precision` | NULL | Kinh độ của địa điểm | — |
| `LinkBanDo` | `varchar(500)` | NULL | Link mở trực tiếp địa điểm trên Google Maps | — |
| `GoiYDiaDiem` | `boolean` | Default `false` | Bật gợi ý địa điểm gần đây cho lịch trình này | — |
| `MaCongViec` | `varchar(24)` | NULL | Mã issue kiểu Jira cho không gian nhóm (VD: `SMT-1`) | — |
| `LoaiCongViec` | `varchar(20)` | Default `'TASK'` | Loại đầu việc nhóm: `TASK`, `STORY`, `BUG`, `MEETING` | — |
| `TrangThaiNhom` | `varchar(24)` | NULL | Cột Kanban nhóm: `BACKLOG`, `TODO`, `IN_PROGRESS`, `IN_REVIEW`, `DONE` | — |
| `DiemUocLuong` | `integer` | NULL | Story Points ước lượng khối lượng công việc nhóm | — |
| `HoanThanhLuc` | `timestamptz` | NULL | Thời điểm đánh dấu hoàn thành | — |
| `NgayTao` | `timestamptz` | Default `now()` | Thời điểm tạo công việc | — |
| `NgayCapNhat` | `timestamptz` | Default `now()` | Thời điểm cập nhật gần nhất | — |

---

### 3.10. `congvieccon` — Danh sách bước con (Subtask)
Chia nhỏ một công việc lớn thành các mục checklist (có thể do người dùng nhập hoặc Gemini AI tự phân rã).

| Thuộc tính | Kiểu dữ liệu | Ràng buộc | Giải thích ngắn gọn | Quan hệ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `bigint` | PK | Mã bước con | — |
| `CongViecId` | `bigint` | NOT NULL, FK | Công việc cha sở hữu bước con này | → `congviec(id)` (`ON DELETE CASCADE`) |
| `TieuDe` | `varchar(255)` | NOT NULL | Nội dung bước cần làm | — |
| `HoanThanh` | `boolean` | Default `false` | Đã tick hoàn thành bước con hay chưa | — |
| `ThoiLuongPhut` | `integer` | Default `15` | Thời lượng ước tính cho bước con (phút) | — |
| `ThuTu` | `integer` | Default `0` | Thứ tự sắp xếp hiển thị | — |
| `NgayTao` | `timestamptz` | Default `now()` | Thời điểm tạo bước con | — |

---

### 3.11. `khoithoigian` — Khối thời gian trên Lịch 24h (TimeBlock)
Biểu diễn từng khung giờ đã xếp lên lưới Lịch Tuần / Lịch Tháng / Lịch trình Nhóm.

| Thuộc tính | Kiểu dữ liệu | Ràng buộc | Giải thích ngắn gọn | Quan hệ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `bigint` | PK | Mã khối thời gian | — |
| `NguoiDungId` | `bigint` | NOT NULL, FK | Người sở hữu khối lịch | → `nguoidung(id)` (`ON DELETE CASCADE`) |
| `CongViecId` | `bigint` | NULL, FK | Công việc tương ứng (null nếu là sự kiện độc lập) | → `congviec(id)` (`ON DELETE SET NULL`) |
| `TieuDe` | `varchar(255)` | NOT NULL | Tiêu đề hiển thị trên thẻ lịch | — |
| `ThoiGianBatDau` | `timestamptz` | NOT NULL | Thời điểm bắt đầu khối lịch | — |
| `ThoiGianKetThuc` | `timestamptz` | NOT NULL | Thời điểm kết thúc khối lịch (luôn `> bắt đầu`) | — |
| `TuDongXepLich` | `boolean` | Default `false` | Đánh dấu khối lịch do AI tự động phân bổ | — |
| `TrangThai` | `varchar(20)` | Default `'SCHEDULED'` | Trạng thái: `SCHEDULED`, `COMPLETED`, `CANCELLED` | — |
| `MaMau` | `varchar(20)` | NULL | Mã màu hiển thị riêng của thẻ lịch | — |
| `GhiChu` | `text` | NULL | Ghi chú nhanh hiện khi di chuột vào thẻ | — |
| `KhoaRiengTu` | `boolean` | NULL | Bảo vệ riêng tư trên thẻ lịch | — |
| `DiaDiem` | `varchar(255)` | NULL | Tên địa điểm thực hiện | — |
| `ViDo` | `double precision` | NULL | Vĩ độ địa điểm | — |
| `KinhDo` | `double precision` | NULL | Kinh độ địa điểm | — |
| `LinkBanDo` | `varchar(500)` | NULL | Link mở Google Maps của địa điểm | — |
| `GoiYDiaDiem` | `boolean` | Default `false` | Có hiển thị nút gợi ý địa điểm gần đây trên thẻ không | — |
| `NgayTao` | `timestamptz` | Default `now()` | Thời điểm tạo khối lịch | — |
| `NgayCapNhat` | `timestamptz` | Default `now()` | Thời điểm kéo thả/cập nhật gần nhất | — |

---

### 3.12. `khunggio` — Khung giờ cố định cá nhân (Tiết học / Ca làm)
Cấu hình các khung giờ chuẩn (Tiết 1, Tiết 2, Ca sáng...) để AI tự động quy đổi chính xác thời khóa biểu khi nhập từ ảnh/file.  
*Ràng buộc duy nhất*: `UNIQUE ("NguoiDungId", "SoThuTu")`.

| Thuộc tính | Kiểu dữ liệu | Ràng buộc | Giải thích ngắn gọn | Quan hệ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `bigint` | PK | Mã khung giờ | — |
| `NguoiDungId` | `bigint` | NOT NULL, FK, UQ | Người dùng sở hữu cấu hình khung giờ | → `nguoidung(id)` (`ON DELETE CASCADE`) |
| `TenKhungGio` | `varchar(100)` | NOT NULL | Tên hiển thị (VD: *Tiết 1*, *Ca sáng*) | — |
| `SoThuTu` | `integer` | NOT NULL, UQ | Thứ tự khung giờ (1, 2, 3...) | — |
| `GioBatDau` | `time` | NOT NULL | Giờ bắt đầu của khung giờ | — |
| `GioKetThuc` | `time` | NOT NULL | Giờ kết thúc (luôn `> GioBatDau`) | — |
| `GhiChu` | `varchar(255)` | NULL | Mô tả ngữ cảnh cho AI (VD: *Đi học - tiết 2*) | — |
| `LoaiKhungGio` | `varchar(50)` | Default `'HOC_TAP'` | Phân loại theo nhóm công việc (*Học tập*, *Công việc*...) | — |
| `KichHoat` | `boolean` | Default `true` | Bật/tắt áp dụng khung giờ này khi AI xếp lịch | — |
| `NgayTao` | `timestamptz` | Default `now()` | Thời điểm tạo | — |
| `NgayCapNhat` | `timestamptz` | Default `now()` | Thời điểm cập nhật gần nhất | — |

---

### 3.13. `nhatkythoiquen` — Nhật ký check-in thói quen
Ghi nhận hoàn thành theo từng ngày cho công việc lặp lại để tính chuỗi ngày liên tiếp (streak).  
*Ràng buộc duy nhất*: `UNIQUE ("CongViecId", "NgayGhiNhan")`.

| Thuộc tính | Kiểu dữ liệu | Ràng buộc | Giải thích ngắn gọn | Quan hệ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `bigint` | PK | Mã bản ghi check-in | — |
| `NguoiDungId` | `bigint` | NOT NULL, FK | Người thực hiện check-in | → `nguoidung(id)` (`ON DELETE CASCADE`) |
| `CongViecId` | `bigint` | NOT NULL, FK, UQ | Công việc thói quen được check-in | → `congviec(id)` (`ON DELETE CASCADE`) |
| `NgayGhiNhan` | `date` | NOT NULL, UQ | Ngày check-in (mỗi thói quen 1 bản ghi/ngày) | — |
| `TrangThai` | `varchar(20)` | NULL | Kết quả ngày đó: `COMPLETED` hoặc `SKIPPED` | — |
| `GhiChu` | `text` | NULL | Ghi chú ngắn của người dùng | — |
| `NgayTao` | `timestamptz` | NULL | Thời điểm ghi nhận | — |

---

### 3.14. `nhatkynangsuat` — Báo cáo năng suất theo ngày
Tổng hợp số liệu hoàn thành, thời gian tập trung và nhận xét AI theo từng ngày cho trang Thống kê.  
*Ràng buộc duy nhất*: `UNIQUE ("NguoiDungId", "NgayBaoCao")`.

| Thuộc tính | Kiểu dữ liệu | Ràng buộc | Giải thích ngắn gọn | Quan hệ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `bigint` | PK | Mã báo cáo ngày | — |
| `NguoiDungId` | `bigint` | NOT NULL, FK, UQ | Người dùng được thống kê | → `nguoidung(id)` (`ON DELETE CASCADE`) |
| `NgayBaoCao` | `date` | NOT NULL, UQ | Ngày thống kê (duy nhất mỗi ngày/user) | — |
| `TongCongViecHoanThanh` | `integer` | Default `0` | Tổng số việc đã hoàn thành trong ngày | — |
| `TongPhutTapTrung` | `integer` | Default `0` | Tổng số phút tập trung làm việc | — |
| `TyLeDungHan` | `numeric` | Default `0.00` | Tỷ lệ hoàn thành đúng hạn (%) | — |
| `SoCongViecQuaHan` | `integer` | Default `0` | Số việc bị trễ hạn trong ngày | — |
| `NhanXetAI` | `text` | NULL | Nhận xét / lời khuyên cải thiện từ AI | — |
| `NgayTao` | `timestamptz` | Default `now()` | Thời điểm tổng hợp | — |

---

### 3.15. `thongbao` — Thông báo hệ thống & Nhắc hẹn
Lưu các thông báo do Động cơ quyết định thông báo nền tạo ra (nhắc 24h/1h, cảnh báo quá hạn, gợi ý AI).

| Thuộc tính | Kiểu dữ liệu | Ràng buộc | Giải thích ngắn gọn | Quan hệ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `bigint` | PK | Mã thông báo | — |
| `NguoiDungId` | `bigint` | NOT NULL, FK | Người nhận thông báo | → `nguoidung(id)` (`ON DELETE CASCADE`) |
| `CongViecId` | `bigint` | NULL, FK | Công việc liên quan (bấm vào mở nhanh công việc) | → `congviec(id)` (`ON DELETE SET NULL`) |
| `LoaiThongBao` | `varchar(50)` | Default `'reminder'` | Loại: `reminder`, `alert`, `ai`, `success` | — |
| `TieuDe` | `varchar(255)` | NOT NULL | Tiêu đề ngắn gọn của thông báo | — |
| `NoiDung` | `text` | NOT NULL | Nội dung chi tiết lời nhắc/cảnh báo | — |
| `DaDoc` | `boolean` | Default `false` | Người dùng đã đọc thông báo chưa | — |
| `DaXoa` | `boolean` | NULL | Xóa mềm để chống gửi trùng lặp cùng 1 cảnh báo | — |
| `NgayTao` | `timestamptz` | Default `now()` | Thời điểm tạo thông báo | — |
| `NgayCapNhat` | `timestamptz` | Default `now()` | Thời điểm cập nhật trạng thái đọc/xóa | — |

---

### 3.16. `nhatkyai` — Nhật ký tương tác Gemini AI
Ghi vết mọi yêu cầu gọi trợ lý AI để theo dõi chất lượng, thời gian phản hồi và mức tiêu thụ token.

| Thuộc tính | Kiểu dữ liệu | Ràng buộc | Giải thích ngắn gọn | Quan hệ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `bigint` | PK | Mã nhật ký AI | — |
| `NguoiDungId` | `bigint` | NOT NULL, FK | Người gửi yêu cầu tới AI | → `nguoidung(id)` (`ON DELETE CASCADE`) |
| `LoaiHanhDong` | `varchar(50)` | NOT NULL | Hành động (`AUTO_SCHEDULE`, `TASK_BREAKDOWN`, `NATURAL_PARSING`, `IMPORT_SCHEDULE`) | — |
| `CauLenhDauVao` | `text` | NOT NULL | Câu lệnh / prompt đầu vào gửi cho AI | — |
| `PhanHoiAI` | `jsonb` | NULL | Dữ liệu JSON kết quả AI trả về | — |
| `TrangThai` | `varchar(20)` | Default `'SUCCESS'` | Trạng thái xử lý (`SUCCESS` / `FAILED`) | — |
| `SoToken` | `integer` | Default `0` | Tổng số token đã tiêu thụ | — |
| `ThoiGianXuLyMs` | `bigint` | Default `0` | Thời gian phản hồi của AI (mili-giây) | — |
| `NgayTao` | `timestamptz` | Default `now()` | Thời điểm thực thi | — |

---

### 3.17. `lich_su_media` — Lịch sử tải lên Ảnh đại diện & Hình nền
Lưu danh sách ảnh/video người dùng đã tải lên để chọn lại nhanh và đồng bộ giữa các thiết bị.

| Thuộc tính | Kiểu dữ liệu | Ràng buộc | Giải thích ngắn gọn | Quan hệ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `bigint` | PK | Mã tệp media | — |
| `NguoiDungId` | `bigint` | NOT NULL, FK | Người tải tệp lên | → `nguoidung(id)` (`ON DELETE CASCADE`) |
| `LoaiMedia` | `varchar(30)` | NOT NULL | Loại tệp (`AVATAR`, `BACKGROUND_IMAGE`, `BACKGROUND_VIDEO`) | — |
| `Url` | `text` | NOT NULL | Đường dẫn truy cập tệp tĩnh (`/api/uploads/...`) | — |
| `TenFile` | `varchar(255)` | NULL | Tên tệp gốc lúc người dùng tải lên | — |
| `KichThuoc` | `bigint` | NULL | Dung lượng tệp (bytes) | — |
| `NgayTao` | `timestamptz` | Default `now()` | Thời điểm tải lên | — |

---

### 3.18. `lichsudiadiem` — Lịch sử tần suất địa điểm đã chọn
Lưu các địa điểm người dùng đã thêm vào lịch trình từ gợi ý Google Maps để tự động ưu tiên gợi ý lại những quán/địa điểm hay lui tới ở các lịch trình tương tự sau này.

| Thuộc tính | Kiểu dữ liệu | Ràng buộc | Giải thích ngắn gọn | Quan hệ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `bigint` | PK | Mã bản ghi địa điểm | — |
| `NguoiDungId` | `bigint` | NOT NULL, FK | Người dùng đã chọn địa điểm | → `nguoidung(id)` (`ON DELETE CASCADE`) |
| `LoaiHoatDong` | `varchar(80)` | NOT NULL | Nhóm hoạt động liên quan (VD: *bida*, *cà phê*, *ăn uống*, *gym*) | — |
| `TenDiaDiem` | `varchar(255)` | NOT NULL | Tên địa điểm trên Google Maps | — |
| `DiaChi` | `varchar(500)` | NULL | Địa chỉ đầy đủ | — |
| `PlaceId` | `varchar(150)` | NULL | Mã định danh Google Place ID (nếu có) | — |
| `Cid` | `varchar(80)` | NULL | Mã Google Maps CID để khử trùng địa điểm | — |
| `ViDo` | `double precision` | NULL | Vĩ độ địa điểm (tính khoảng cách thực tế) | — |
| `KinhDo` | `double precision` | NULL | Kinh độ địa điểm | — |
| `DanhGiaSao` | `double precision` | NULL | Điểm đánh giá sao trên Google Maps | — |
| `SoLuotDanhGia` | `integer` | NULL | Tổng số lượt đánh giá | — |
| `LinkBanDo` | `varchar(500)` | NULL | Đường dẫn mở trực tiếp trên Google Maps | — |
| `SoLanChon` | `integer` | NOT NULL, Default `1` | Số lần người dùng chọn địa điểm này (tần suất ưu tiên gợi ý) | — |
| `LanCuoiChon` | `timestamptz` | Default `now()` | Lần gần nhất chọn địa điểm này | — |
| `NgayTao` | `timestamptz` | Default `now()` | Thời điểm lưu lần đầu | — |
| `NgayCapNhat` | `timestamptz` | Default `now()` | Thời điểm cập nhật gần nhất | — |

---

## 4. TỔNG HỢP TOÀN BỘ QUAN HỆ KHÓA NGOẠI (25 FOREIGN KEYS)

| Bảng nguồn (Con) | Cột khóa ngoại | Bảng đích (Cha) | Loại quan hệ | Quy tắc khi xóa (`ON DELETE`) |
| :--- | :--- | :--- | :---: | :--- |
| `caidatnguoidung` | `NguoiDungId` (UNIQUE) | `nguoidung(id)` | 1 – 1 | `CASCADE` |
| `vaitronguoidung` | `NguoiDungId` | `nguoidung(id)` | N – N | `CASCADE` |
| `vaitronguoidung` | `VaiTroId` | `vaitro(id)` | N – N | `CASCADE` |
| `khonggianlamviec` | `NguoiDungId` | `nguoidung(id)` | N – 1 | `CASCADE` |
| `thanhviennhom` | `KhongGianId` | `khonggianlamviec(id)` | N – N | `CASCADE` |
| `thanhviennhom` | `NguoiDungId` | `nguoidung(id)` | N – N | `CASCADE` |
| `danhmuc` | `NguoiDungId` | `nguoidung(id)` | N – 1 | `CASCADE` |
| `danhmuc` | `KhongGianId` | `khonggianlamviec(id)` | N – 1 | `CASCADE` |
| `congviec` | `NguoiDungId` | `nguoidung(id)` | N – 1 | `CASCADE` |
| `congviec` | `NguoiDuocGiaoId` | `nguoidung(id)` | N – 1 | `SET NULL` |
| `congviec` | `KhongGianId` | `khonggianlamviec(id)` | N – 1 | `CASCADE` |
| `congviec` | `DanhMucId` | `danhmuc(id)` | N – 1 | `RESTRICT` |
| `congviec` | `CongViecChaId` | `congviec(id)` | Đệ quy 1 – N | `CASCADE` |
| `congvieccon` | `CongViecId` | `congviec(id)` | N – 1 | `CASCADE` |
| `khoithoigian` | `NguoiDungId` | `nguoidung(id)` | N – 1 | `CASCADE` |
| `khoithoigian` | `CongViecId` | `congviec(id)` | N – 1 | `SET NULL` |
| `khunggio` | `NguoiDungId` | `nguoidung(id)` | N – 1 | `CASCADE` |
| `nhatkythoiquen` | `NguoiDungId` | `nguoidung(id)` | N – 1 | `CASCADE` |
| `nhatkythoiquen` | `CongViecId` | `congviec(id)` | N – 1 | `CASCADE` |
| `nhatkynangsuat` | `NguoiDungId` | `nguoidung(id)` | N – 1 | `CASCADE` |
| `thongbao` | `NguoiDungId` | `nguoidung(id)` | N – 1 | `CASCADE` |
| `thongbao` | `CongViecId` | `congviec(id)` | N – 1 | `SET NULL` |
| `nhatkyai` | `NguoiDungId` | `nguoidung(id)` | N – 1 | `CASCADE` |
| `lich_su_media` | `NguoiDungId` | `nguoidung(id)` | N – 1 | `CASCADE` |
| `lichsudiadiem` | `NguoiDungId` | `nguoidung(id)` | N – 1 | `CASCADE` |

> **Lưu ý nhỏ về quy ước đặt tên hiện tại trong CSDL thật**: Có 1 bảng là `lich_su_media` đang chứa dấu gạch dưới `_` (các bảng còn lại đều tuân thủ 100% chữ thường không gạch dưới). Bảng `xacthucotp` liên kết theo logic qua cột `Email` (không khóa ngoại cứng để hỗ trợ gửi OTP đăng ký trước khi người dùng tồn tại trong `nguoidung`).
