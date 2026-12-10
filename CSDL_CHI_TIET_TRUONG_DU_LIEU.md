# TÀI LIỆU GIẢI THÍCH CHI TIẾT CƠ SỞ DỮ LIỆU (DATABASE SPECIFICATION)
## HỆ THỐNG QUẢN LÝ VÀ TỰ ĐỘNG LẬP LỊCH CÔNG VIỆC CÁ NHÂN (SMARTTASK AI)
**Hệ quản trị CSDL:** PostgreSQL 17  
**Database Name:** `quanlycongviec_db`  
**File kịch bản khởi tạo:** [`database/init_db_quanlycongviec.sql`](file:///d:/DACN_QUANLYCONGVIECCANHAN/database/init_db_quanlycongviec.sql)  
**Quy chuẩn đặt tên thống nhất:**
- **Tên bảng:** 100% chữ thường (lowercase), tuyệt đối không dùng dấu gạch dưới `_`.
- **Tên thuộc tính (cột):** Viết hoa các âm (PascalCase), tuyệt đối không dùng dấu gạch dưới `_` (ví dụ: `HoVaTen`, `NgayTao`, `HanChot`, `TieuDe`...).

---

## 1. TỔNG QUAN KIẾN TRÚC CƠ SỞ DỮ LIỆU

Hệ thống cơ sở dữ liệu được thiết kế chuẩn hóa (3NF), tối ưu hóa cho bài toán lập lịch tự động (Auto-scheduling), ma trận Eisenhower, hỗ trợ tích hợp Trí tuệ Nhân tạo Gemini AI và thông báo quyết định thông minh.

```mermaid
erDiagram
    nguoidung ||--o{ vaitronguoidung : "co"
    vaitro ||--o{ vaitronguoidung : "gan cho"
    nguoidung ||--|| caidatnguoidung : "cau hinh"
    nguoidung ||--o{ khonggianlamviec : "so huu"
    khonggianlamviec ||--o{ danhmuc : "chua"
    nguoidung ||--o{ danhmuc : "quan ly"
    nguoidung ||--o{ the : "tao"
    nguoidung ||--o{ congviec : "thuc hien"
    khonggianlamviec ||--o{ congviec : "thuoc"
    danhmuc ||--o{ congviec : "phan loai"
    congviec ||--o{ congvieccon : "chia nho"
    congviec ||--o{ congviecthe : "gan the"
    the ||--o{ congviecthe : "ap dung cho"
    congviec ||--o{ khoithoigian : "xep lich"
    nguoidung ||--o{ khoithoigian : "so huu lich"
    congviec ||--o{ phientaptrung : "theo doi tap trung"
    congviec ||--o{ nhacnho : "nhac hen"
    nguoidung ||--o{ thongbao : "nhan"
    nguoidung ||--o{ nhatkyai : "tuong tac"
    nguoidung ||--o{ nhatkynangsuat : "tong ket"
```

---

## 2. GIẢI THÍCH CHI TIẾT CÁC BẢNG VÀ TỪNG TRƯỜNG DỮ LIỆU

### 2.1. Bảng `nguoidung` (Quản lý Người dùng & Tài khoản)
Lưu trữ thông tin định danh người dùng trên toàn hệ thống.

| Tên trường (Column) | Kiểu dữ liệu | Ràng buộc | Giá trị mặc định | Giải thích ý nghĩa & Nghiệp vụ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGSERIAL` | PRIMARY KEY | Tự tăng | Khóa chính định danh duy nhất người dùng. |
| `Email` | `VARCHAR(120)` | NOT NULL, UNIQUE | | Địa chỉ email đăng nhập, dùng để xác thực và nhận thông báo. |
| `MatKhau` | `VARCHAR(255)` | NULL | NULL | Mật khẩu đã được băm an toàn bằng thuật toán BCrypt (NULL khi đăng ký qua Google OAuth). |
| `GoogleId` | `VARCHAR(100)` | NULL, UNIQUE | NULL | Mã định danh người dùng Google OAuth khi đăng nhập qua Google. |
| `HoVaTen` | `VARCHAR(100)` | NOT NULL | | Họ tên hiển thị của người dùng (ví dụ: *"Minh Anh"* trên giao diện). |
| `SoDienThoai` | `VARCHAR(20)` | NULL | NULL | Số điện thoại liên hệ (phục vụ SMS nhắc nhở khẩn cấp nếu có). |
| `AnhDaiDien` | `VARCHAR(500)` | NULL | NULL | Đường dẫn ảnh đại diện. Nếu rỗng, giao diện hiển thị avatar chữ cái viết tắt (như *"MA"*). |
| `NguonXacThuc` | `VARCHAR(20)` | NOT NULL | `'LOCAL'` | Phương thức xác thực: `'LOCAL'` (Email/Password) hoặc `'GOOGLE'` (OAuth2). |
| `KichHoat` | `BOOLEAN` | NOT NULL | `TRUE` | Trạng thái kích hoạt tài khoản. `FALSE` khi tài khoản bị khóa. |
| `XacThucEmail` | `BOOLEAN` | NOT NULL | `FALSE` | Trạng thái xác thực email sau khi đăng ký hoặc qua OTP. |
| `NgayTao` | `TIMESTAMPTZ` | NOT NULL | `CURRENT_TIMESTAMP` | Thời điểm đăng ký tài khoản. |
| `NgayCapNhat` | `TIMESTAMPTZ` | NOT NULL | `CURRENT_TIMESTAMP` | Thời điểm cập nhật thông tin cá nhân lần gần nhất. |

---

### 2.2. Bảng `vaitro` & `vaitronguoidung` (Phân quyền bảo mật RBAC)
Phục vụ cơ chế Spring Security phân quyền người dùng và quản trị viên.

#### Bảng `vaitro`:
| Tên trường | Kiểu dữ liệu | Ràng buộc | Ý nghĩa |
| :--- | :--- | :--- | :--- |
| `id` | `SERIAL` | PRIMARY KEY | Khóa chính vai trò. |
| `TenVaiTro` | `VARCHAR(50)` | NOT NULL, UNIQUE | Mã vai trò: `'ROLE_USER'` (Người dùng cá nhân), `'ROLE_ADMIN'` (Quản trị viên hệ thống). |
| `MoTa` | `VARCHAR(255)` | NULL | Mô tả chi tiết quyền hạn của vai trò. |

#### Bảng `vaitronguoidung`:
| Tên trường | Kiểu dữ liệu | Ràng buộc | Ý nghĩa |
| :--- | :--- | :--- | :--- |
| `NguoiDungId` | `BIGINT` | NOT NULL, FK(`nguoidung.id`) | Khóa ngoại tham chiếu đến người dùng. Tự xóa khi user bị xóa (`ON DELETE CASCADE`). |
| `VaiTroId` | `INT` | NOT NULL, FK(`vaitro.id`) | Khóa ngoại tham chiếu đến vai trò. |
*(Khóa chính kết hợp: `PRIMARY KEY ("NguoiDungId", "VaiTroId")`)*

---

### 2.3. Bảng `caidatnguoidung` (Cấu hình Thói quen cá nhân & Thuật toán AI)
Lưu trữ các tham số quan trọng để Động cơ Lập lịch Tự động (Auto-Scheduling Engine) biết khung giờ làm việc, giờ rảnh và thời gian đệm.

| Tên trường | Kiểu dữ liệu | Ràng buộc | Giá trị mặc định | Giải thích ý nghĩa & Nghiệp vụ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGSERIAL` | PRIMARY KEY | Tự tăng | Khóa chính cấu hình. |
| `NguoiDungId` | `BIGINT` | NOT NULL, UNIQUE, FK | | Khóa ngoại 1-1 với `nguoidung.id`. Mỗi người dùng có 1 cấu hình. |
| `GioBatDauLamViec` | `TIME` | NOT NULL | `'08:00:00'` | Giờ bắt đầu một ngày làm việc (mặc định 08:00 sáng). |
| `GioKetThucLamViec` | `TIME` | NOT NULL | `'18:00:00'` | Giờ kết thúc ngày làm việc (mặc định 18:00 chiều). |
| `NgayLamViec` | `VARCHAR(50)` | NOT NULL | `'MON,TUE,WED,THU,FRI'` | Danh sách các ngày làm việc trong tuần. |
| `ThoiGianDemPhut` | `INT` | NOT NULL | `15` | Thời gian đệm (Buffer time) giữa 2 việc liên tiếp (15 phút). |
| `ThoiGianHieuSuatCao` | `VARCHAR(20)`| NOT NULL | `'MORNING'` | Khung giờ tập trung cao nhất: `'MORNING'`, `'AFTERNOON'`, `'EVENING'`. |
| `ThoiGianPomodoroMacDinh` | `INT` | NOT NULL | `25` | Thời lượng mặc định một phiên Pomodoro (25 phút). |
| `NghiNganMacDinh` | `INT` | NOT NULL | `5` | Thời gian nghỉ ngắn (5 phút). |
| `NghiDaiMacDinh` | `INT` | NOT NULL | `15` | Thời gian nghỉ dài sau 4 chu kỳ (15 phút). |
| `TuDongDoiLich` | `BOOLEAN` | NOT NULL | `TRUE` | Cho phép AI tự động dời lịch khi trễ việc. |
| `MuiGio` | `VARCHAR(50)` | NOT NULL | `'Asia/Ho_Chi_Minh'` | Múi giờ người dùng (GMT+7). |
| `GiaoDien` | `VARCHAR(20)` | NOT NULL | `'LIGHT'` | Giao diện: `'LIGHT'`, `'DARK'`, `'SYSTEM'`. |
| `ChoPhepViTri` | `BOOLEAN` | NOT NULL | `FALSE` | Cờ xác nhận người dùng đã cấp quyền định vị GPS trên website. |
| `ViDoHienTai` | `DOUBLE PRECISION` | NULL | NULL | Vĩ độ vị trí hiện tại gần nhất đã đồng bộ để tính khoảng cách địa điểm. |
| `KinhDoHienTai` | `DOUBLE PRECISION` | NULL | NULL | Kinh độ vị trí hiện tại gần nhất đã đồng bộ. |
| `TenKhuVuc` | `VARCHAR(255)` | NULL | NULL | Tên khu vực/phường/quận hiện tại của người dùng. |
| `NgayTao` / `NgayCapNhat` | `TIMESTAMPTZ` | NOT NULL | `CURRENT_TIMESTAMP` | Thời điểm tạo và cập nhật. |

---

### 2.4. Bảng `khonggianlamviec` (Không gian làm việc độc lập)
Quản lý các Workspace độc lập (Không gian cá nhân, Đồ án tốt nghiệp, Dự án công ty...), giúp tách biệt hoàn toàn công việc và danh mục.

| Tên trường | Kiểu dữ liệu | Ràng buộc | Giá trị mặc định | Giải thích ý nghĩa & Nghiệp vụ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGSERIAL` | PRIMARY KEY | Tự tăng | Khóa chính không gian làm việc. |
| `NguoiDungId` | `BIGINT` | NOT NULL, FK | | Khóa ngoại người sở hữu không gian. |
| `TenKhongGian` | `VARCHAR(100)`| NOT NULL | | Tên không gian làm việc. |
| `TenBieuTuong` | `VARCHAR(50)` | NULL | `'Briefcase'` | Tên biểu tượng hiển thị (User, Briefcase, GraduationCap...). |
| `MacDinh` | `BOOLEAN` | NOT NULL | `FALSE` | Đánh dấu không gian mặc định ban đầu. |
| `NgayTao` / `NgayCapNhat` | `TIMESTAMPTZ` | NOT NULL | `CURRENT_TIMESTAMP` | Thời điểm tạo và cập nhật. |

---

### 2.5. Bảng `danhmuc` (Danh mục công việc)
Tương ứng với mục **"Nhóm của tôi"** trên Sidebar: *Học tập, Công việc, Sức khỏe, Giải trí*.

| Tên trường | Kiểu dữ liệu | Ràng buộc | Giá trị mặc định | Giải thích ý nghĩa & Nghiệp vụ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGSERIAL` | PRIMARY KEY | Tự tăng | Khóa chính danh mục. |
| `NguoiDungId` | `BIGINT` | NOT NULL, FK | | Khóa ngoại người sở hữu. |
| `KhongGianId` | `BIGINT` | NULL, FK | NULL | Không gian làm việc trực thuộc. |
| `TenDanhMuc` | `VARCHAR(100)`| NOT NULL | | Tên nhóm: *Học tập, Công việc, Sức khỏe, Giải trí*. |
| `MaMau` | `VARCHAR(20)` | NOT NULL | `'#4F46E5'` | Mã màu HEX đại diện (`#3B82F6`, `#8B5CF6`, `#10B981`...). |
| `TenBieuTuong` | `VARCHAR(50)` | NULL | `'Folder'` | Tên biểu tượng Lucide (`Folder`, `BookOpen`, `Heart`...). |
| `MacDinh` | `BOOLEAN` | NOT NULL | `FALSE` | Cờ đánh dấu danh mục mặc định. |
| `NgayTao` / `NgayCapNhat` | `TIMESTAMPTZ` | NOT NULL | `CURRENT_TIMESTAMP` | Thời điểm tạo và cập nhật. |

---

### 2.6. Bảng `the` & `congviecthe` (Thẻ phân loại nhãn)
Cho phép gắn nhiều nhãn linh hoạt vào công việc (ví dụ: `#DoAn`, `#Meeting`, `#DeepWork`).

#### Bảng `the`:
| Tên trường | Kiểu dữ liệu | Ràng buộc | Ý nghĩa |
| :--- | :--- | :--- | :--- |
| `id` | `BIGSERIAL` | PRIMARY KEY | Khóa chính thẻ tag. |
| `NguoiDungId` | `BIGINT` | NOT NULL, FK | Người tạo thẻ. |
| `TenThe` | `VARCHAR(50)` | NOT NULL | Tên thẻ ngắn gọn. |
| `MaMau` | `VARCHAR(20)` | NOT NULL | Mã màu thẻ hiển thị. |
| `NgayTao` | `TIMESTAMPTZ` | NOT NULL | Thời điểm tạo. |

#### Bảng `congviecthe`:
| Tên trường | Kiểu dữ liệu | Ràng buộc | Ý nghĩa |
| :--- | :--- | :--- | :--- |
| `CongViecId` | `BIGINT` | NOT NULL, FK(`congviec.id`) | Khóa ngoại công việc. |
| `TheId` | `BIGINT` | NOT NULL, FK(`the.id`) | Khóa ngoại thẻ tag. |

---

### 2.7. Bảng `congviec` (Công việc / Nhiệm vụ cốt lõi)
Bảng trung tâm quản lý mọi đầu việc, liên kết ma trận Eisenhower, mức độ ưu tiên, hạn chót và trạng thái.

| Tên trường | Kiểu dữ liệu | Ràng buộc | Giá trị mặc định | Giải thích ý nghĩa & Nghiệp vụ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGSERIAL` | PRIMARY KEY | Tự tăng | Khóa chính công việc. |
| `NguoiDungId` | `BIGINT` | NOT NULL, FK | | Khóa ngoại người sở hữu công việc. |
| `KhongGianId` | `BIGINT` | NOT NULL, FK | | Thuộc không gian làm việc nào. |
| `DanhMucId` | `BIGINT` | NULL, FK | NULL | Nhóm công việc trực thuộc. |
| `TieuDe` | `VARCHAR(255)`| NOT NULL | | Tên công việc (*"Làm báo cáo đồ án"*, *"Thiết kế giao diện"*). |
| `MoTa` | `TEXT` | NULL | NULL | Nội dung chi tiết, ghi chú đính kèm. |
| `MucDoUuTien` | `VARCHAR(20)` | NOT NULL | `'MEDIUM'` | Mức độ ưu tiên: `'LOW'`, `'MEDIUM'`, `'HIGH'`, `'URGENT'`. |
| `GocPhanTu` | `VARCHAR(20)` | NOT NULL | `'SCHEDULE'` | Ma trận Eisenhower: `'DO_FIRST'`, `'SCHEDULE'`, `'DELEGATE'`, `'DONT_DO'`. |
| `TrangThai` | `VARCHAR(20)` | NOT NULL | `'TODO'` | Trạng thái: `'TODO'`, `'IN_PROGRESS'`, `'COMPLETED'`, `'CANCELLED'`, `'OVERDUE'`. |
| `HanChot` | `TIMESTAMPTZ` | NULL | NULL | Deadline hoàn thành công việc. |
| `ThoiLuongUocTinh` | `INT` | NOT NULL | `30` | Thời lượng dự kiến cần hoàn thành (phút). |
| `ThoiLuongThucTe` | `INT` | NOT NULL | `0` | Thời gian thực tế đã làm (cộng dồn từ Pomodoro). |
| `LichCoDinh` | `BOOLEAN` | NOT NULL | `FALSE` | Cố định giờ: `TRUE` nếu là giờ học/họp cố định, AI không tự dời. |
| `BatDauCoDinh` | `TIMESTAMPTZ` | NULL | NULL | Thời gian bắt đầu nếu là việc cố định. |
| `KetThucCoDinh` | `TIMESTAMPTZ` | NULL | NULL | Thời gian kết thúc nếu là việc cố định. |
| `LapLai` | `BOOLEAN` | NOT NULL | `FALSE` | Đánh dấu công việc lặp lại định kỳ (hiển thị biểu tượng `↻`). |
| `QuyTacLapLai` | `VARCHAR(100)`| NULL | NULL | Chu kỳ lặp lại: `'DAILY'`, `'WEEKLY'`, `'MONTHLY'`. |
| `CongViecChaId` | `BIGINT` | NULL, FK | NULL | Cho công việc quan hệ phân cấp cha - con. |
| `DiaDiem` | `VARCHAR(255)` | NULL | NULL | Tên hoặc địa chỉ địa điểm cụ thể của công việc/lịch hẹn. |
| `ViDo` | `DOUBLE PRECISION` | NULL | NULL | Vĩ độ (latitude) của địa điểm đã chọn. |
| `KinhDo` | `DOUBLE PRECISION` | NULL | NULL | Kinh độ (longitude) của địa điểm đã chọn. |
| `LinkBanDo` | `VARCHAR(500)` | NULL | NULL | Đường dẫn Google Maps dẫn trực tiếp tới thông tin địa điểm. |
| `GoiYDiaDiem` | `BOOLEAN` | NOT NULL | `FALSE` | Cờ đánh dấu lịch trình hỗ trợ gợi ý địa điểm gần đây. |
| `HoanThanhLuc` | `TIMESTAMPTZ` | NULL | NULL | Thời điểm hoàn thành công việc. |
| `NgayTao` / `NgayCapNhat` | `TIMESTAMPTZ` | NOT NULL | `CURRENT_TIMESTAMP` | Thời điểm tạo và chỉnh sửa. |

---

### 2.8. Bảng `congvieccon` (Checklist / Công việc con)
Lưu danh sách các bước con cần thực hiện.

| Tên trường | Kiểu dữ liệu | Ràng buộc | Giá trị mặc định | Giải thích ý nghĩa & Nghiệp vụ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGSERIAL` | PRIMARY KEY | Tự tăng | Khóa chính việc con. |
| `CongViecId` | `BIGINT` | NOT NULL, FK | | Khóa ngoại tham chiếu công việc cha (`ON DELETE CASCADE`). |
| `TieuDe` | `VARCHAR(255)`| NOT NULL | | Tên bước công việc con cần làm. |
| `HoanThanh` | `BOOLEAN` | NOT NULL | `FALSE` | Trạng thái hoàn thành bước con. |
| `ThoiLuongPhut` | `INT` | NOT NULL | `15` | Thời lượng dự kiến cho bước con. |
| `ThuTu` | `INT` | NOT NULL | `0` | Thứ tự hiển thị. |
| `NgayTao` | `TIMESTAMPTZ` | NOT NULL | `CURRENT_TIMESTAMP` | Thời điểm tạo. |

---

### 2.9. Bảng `khoithoigian` (Khối thời gian trên Lịch biểu - Time-blocking)
**Bảng trực tiếp ánh xạ ra Lưới lịch tuần (Weekly Calendar Grid 0:00 - 23:59 trên giao diện)!**  
Mỗi ô màu sự kiện trên lịch tương ứng với một bản ghi trong bảng này.

| Tên trường | Kiểu dữ liệu | Ràng buộc | Giá trị mặc định | Giải thích ý nghĩa & Nghiệp vụ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGSERIAL` | PRIMARY KEY | Tự tăng | Khóa chính khối thời gian. |
| `NguoiDungId` | `BIGINT` | NOT NULL, FK | | Người sở hữu lịch biểu. |
| `CongViecId` | `BIGINT` | NULL, FK | NULL | Tham chiếu đến công việc được gán. |
| `TieuDe` | `VARCHAR(255)`| NOT NULL | | Tiêu đề khối thời gian hiển thị trên lịch. |
| `ThoiGianBatDau` | `TIMESTAMPTZ` | NOT NULL | | Thời gian bắt đầu khối lịch. |
| `ThoiGianKetThuc` | `TIMESTAMPTZ` | NOT NULL | | Thời gian kết thúc khối lịch. |
| `TuDongXepLich` | `BOOLEAN` | NOT NULL | `FALSE` | Cờ đánh dấu do **AI tự động xếp** vào khoảng trống hay tự đặt tay. |
| `TrangThai` | `VARCHAR(20)` | NOT NULL | `'SCHEDULED'` | Trạng thái: `'SCHEDULED'`, `'IN_PROGRESS'`, `'COMPLETED'`, `'CANCELLED'`. |
| `MaMau` | `VARCHAR(20)` | NULL | NULL | Mã màu ô sự kiện trên lịch. |
| `GhiChu` | `TEXT` | NULL | NULL | Ghi chú thêm cho phiên làm việc này. |
| `DiaDiem` | `VARCHAR(255)` | NULL | NULL | Tên hoặc địa chỉ địa điểm gắn với khối lịch. |
| `ViDo` | `DOUBLE PRECISION` | NULL | NULL | Vĩ độ của địa điểm gắn với khối lịch. |
| `KinhDo` | `DOUBLE PRECISION` | NULL | NULL | Kinh độ của địa điểm gắn với khối lịch. |
| `LinkBanDo` | `VARCHAR(500)` | NULL | NULL | Đường dẫn Google Maps trực tiếp của địa điểm. |
| `GoiYDiaDiem` | `BOOLEAN` | NOT NULL | `FALSE` | Cờ đánh dấu khối lịch có gợi ý địa điểm gần đây. |
| `NgayTao` / `NgayCapNhat` | `TIMESTAMPTZ` | NOT NULL | `CURRENT_TIMESTAMP` | Thời điểm tạo và cập nhật khối lịch. |

---

### 2.10. Bảng `phientaptrung` (Phiên tập trung Pomodoro)
Ghi nhận lịch sử bật chế độ tập trung làm việc, đo lường tổng số giờ tập trung hiển thị trên thanh thống kê.

| Tên trường | Kiểu dữ liệu | Ràng buộc | Giá trị mặc định | Giải thích ý nghĩa & Nghiệp vụ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGSERIAL` | PRIMARY KEY | Tự tăng | Khóa chính phiên tập trung. |
| `NguoiDungId` | `BIGINT` | NOT NULL, FK | | Người dùng thực hiện. |
| `CongViecId` | `BIGINT` | NULL, FK | NULL | Công việc thực hiện trong phiên này. |
| `ThoiGianBatDau` | `TIMESTAMPTZ` | NOT NULL | | Thời điểm bắt đầu. |
| `ThoiGianKetThuc` | `TIMESTAMPTZ` | NULL | NULL | Thời điểm kết thúc. |
| `ThoiLuongPhut` | `INT` | NOT NULL | `25` | Thời lượng phiên (phút). |
| `LoaiPhien` | `VARCHAR(20)` | NOT NULL | `'WORK'` | Loại phiên: `'WORK'`, `'SHORT_BREAK'`, `'LONG_BREAK'`. |
| `HoanThanh` | `BOOLEAN` | NOT NULL | `TRUE` | `TRUE` nếu hoàn thành trọn vẹn không hủy ngang. |
| `GhiChu` | `TEXT` | NULL | NULL | Ghi chú sau phiên. |
| `NgayTao` | `TIMESTAMPTZ` | NOT NULL | `CURRENT_TIMESTAMP` | Thời điểm tạo. |

---

### 2.11. Bảng `nhacnho` (Nhắc nhở)
Quản lý các thời điểm nhắc hẹn trước giờ bắt đầu công việc.

| Tên trường | Kiểu dữ liệu | Ràng buộc | Giá trị mặc định | Giải thích ý nghĩa & Nghiệp vụ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGSERIAL` | PRIMARY KEY | Tự tăng | Khóa chính lời nhắc. |
| `NguoiDungId` | `BIGINT` | NOT NULL, FK | | Người nhận nhắc nhở. |
| `CongViecId` | `BIGINT` | NOT NULL, FK | | Công việc cần nhắc nhở. |
| `ThoiGianNhac` | `TIMESTAMPTZ` | NOT NULL | | Thời điểm hệ thống sẽ bắn thông báo. |
| `KenhNhac` | `VARCHAR(20)` | NOT NULL | `'PUSH'` | Kênh gửi: `'PUSH'`, `'EMAIL'`, `'IN_APP'`. |
| `DaGui` | `BOOLEAN` | NOT NULL | `FALSE` | Trạng thái đã gửi hay chưa. |
| `GuiLuc` | `TIMESTAMPTZ` | NULL | NULL | Thời điểm gửi thực tế. |
| `NgayTao` | `TIMESTAMPTZ` | NOT NULL | `CURRENT_TIMESTAMP` | Thời điểm tạo. |

---

### 2.12. Bảng `thongbao` (Thông báo Hệ thống & Thuật toán Quyết định)
Lưu trữ thông báo được sinh ra từ **Thuật toán Quyết định Thông minh (Notification Decision Engine)** và lưu trạng thái đã đọc (`DaDoc = TRUE/FALSE`) bền vững trong PostgreSQL.

| Tên trường | Kiểu dữ liệu | Ràng buộc | Giá trị mặc định | Giải thích ý nghĩa & Nghiệp vụ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGSERIAL` | PRIMARY KEY | Tự tăng | Khóa chính thông báo. |
| `NguoiDungId` | `BIGINT` | NOT NULL, FK | | Người nhận thông báo. |
| `CongViecId` | `BIGINT` | NULL, FK | NULL | Công việc liên quan (nếu có). |
| `LoaiThongBao` | `VARCHAR(50)` | NOT NULL | `'reminder'` | Loại thông báo: `'reminder'`, `'ai'`, `'alert'`, `'success'`. |
| `TieuDe` | `VARCHAR(255)`| NOT NULL | | Tiêu đề thông báo (ví dụ: *"⚠️ Quá hạn lịch trình: Lên kế hoạch tuần"*). |
| `NoiDung` | `TEXT` | NOT NULL | | Nội dung chi tiết thông báo. |
| `DaDoc` | `BOOLEAN` | NOT NULL | `FALSE` | Trạng thái đã đọc (`TRUE` khi người dùng nhấp đọc hoặc bấm "Đọc hết"). |
| `NgayTao` / `NgayCapNhat` | `TIMESTAMPTZ` | NOT NULL | `CURRENT_TIMESTAMP` | Dấu vết thời gian tạo và cập nhật. |

---

### 2.13. Bảng `nhatkyai` (Nhật ký Phân tích & Lập lịch AI - Gemini API & Voice)
Lưu vết toàn bộ quá trình giao tiếp giữa Người dùng và Trợ lý AI, bao gồm câu lệnh, phản hồi thô JSON và lượng token sử dụng.

| Tên trường | Kiểu dữ liệu | Ràng buộc | Giá trị mặc định | Giải thích ý nghĩa & Nghiệp vụ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGSERIAL` | PRIMARY KEY | Tự tăng | Khóa chính nhật ký AI. |
| `NguoiDungId` | `BIGINT` | NOT NULL, FK | | Người dùng tương tác với AI. |
| `LoaiHanhDong` | `VARCHAR(50)` | NOT NULL | | Hành động: `'AUTO_SCHEDULE'`, `'TASK_BREAKDOWN'`, `'NATURAL_PARSING'`, `'RESCHEDULE_OVERDUE'`. |
| `CauLenhDauVao` | `TEXT` | NOT NULL | | Lời nói hoặc văn bản người dùng nhập. |
| `PhanHoiAI` | `JSONB` | NULL | NULL | Chuỗi phản hồi JSON nguyên bản trả về từ Google Gemini API. |
| `TrangThai` | `VARCHAR(20)` | NOT NULL | `'SUCCESS'` | Trạng thái: `'SUCCESS'`, `'FAILED'`, `'PARTIALLY_APPLIED'`. |
| `SoToken` | `INT` | NOT NULL | `0` | Số lượng Token tiêu thụ trong lượt gọi API. |
| `ThoiGianXuLyMs` | `BIGINT` | NOT NULL | `0` | Thời gian xử lý phản hồi của AI (mili-giây). |
| `NgayTao` | `TIMESTAMPTZ` | NOT NULL | `CURRENT_TIMESTAMP` | Thời điểm ghi nhận tương tác. |

---

### 2.14. Bảng `nhatkynangsuat` (Báo cáo & Thống kê Năng suất Tổng hợp)
Cung cấp số liệu cho thanh thống kê dưới đáy màn hình (**StatsBar**) và biểu đồ báo cáo hiệu suất cá nhân.

| Tên trường | Kiểu dữ liệu | Ràng buộc | Giá trị mặc định | Giải thích ý nghĩa & Nghiệp vụ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGSERIAL` | PRIMARY KEY | Tự tăng | Khóa chính bản ghi năng suất. |
| `NguoiDungId` | `BIGINT` | NOT NULL, FK | | Người dùng được tính toán năng suất. |
| `NgayBaoCao` | `DATE` | NOT NULL | | Ngày ghi nhận số liệu. |
| `TongCongViecHoanThanh` | `INT` | NOT NULL | `0` | Số lượng công việc hoàn thành trong ngày/tuần. |
| `TongPhutTapTrung` | `INT` | NOT NULL | `0` | Tổng số phút tập trung tích lũy. |
| `TyLeDungHan` | `NUMERIC(5,2)`| NOT NULL | `0.00` | Tỷ lệ hoàn thành đúng hạn (%). |
| `SoCongViecQuaHan` | `INT` | NOT NULL | `0` | Số lượng công việc trễ hạn trong kỳ. |
| `NhanXetAI` | `TEXT` | NULL | NULL | Nhận xét và khuyến nghị ngắn của AI gửi cho người dùng mỗi cuối ngày. |
| `NgayTao` | `TIMESTAMPTZ` | NOT NULL | `CURRENT_TIMESTAMP` | Thời điểm tổng hợp dữ liệu. |
*(Ràng buộc duy nhất: `CONSTRAINT uq_nhatkynangsuat_ngaybaocao UNIQUE ("NguoiDungId", "NgayBaoCao")`)*

---

### 2.15. Bảng `xacthucotp` (Xác thực mã OTP Quên mật khẩu qua Gmail)
Quản lý vòng đời mã xác thực một lần (OTP 6 số), thời gian hiệu lực và phòng chống brute-force khi người dùng đặt lại mật khẩu.

| Tên trường | Kiểu dữ liệu | Ràng buộc | Giá trị mặc định | Giải thích ý nghĩa & Nghiệp vụ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGSERIAL` | PRIMARY KEY | Tự tăng | Khóa chính bản ghi OTP. |
| `Email` | `VARCHAR(120)` | NOT NULL | | Địa chỉ Gmail tiếp nhận mã xác thực. |
| `MaOtp` | `VARCHAR(10)` | NOT NULL | | Mã OTP 6 chữ số ngẫu nhiên an toàn. |
| `LoaiOtp` | `VARCHAR(30)` | NOT NULL | `'FORGOT_PASSWORD'` | Loại nghiệp vụ: `'FORGOT_PASSWORD'`, `'VERIFY_EMAIL'`. |
| `HetHanLuc` | `TIMESTAMPTZ` | NOT NULL | | Hạn sử dụng mã (mặc định 5 phút kể từ lúc gửi). |
| `DaSuDung` | `BOOLEAN` | NOT NULL | `FALSE` | Đánh dấu đã sử dụng để chống dùng lại mã cũ. |
| `SoLanThu` | `INT` | NOT NULL | `0` | Đếm số lần nhập sai. Tự động khóa mã sau 5 lần thử. |
| `NgayTao` | `TIMESTAMPTZ` | NOT NULL | `CURRENT_TIMESTAMP` | Thời điểm phát sinh mã OTP. |

---

### 2.16. Bảng `khunggio` (Cấu hình khung giờ cố định cá nhân kèm ghi chú để AI nhận diện lịch)
Lưu trữ khung giờ cố định (KhungGio) theo từng tiết học, ca học hoặc khung giờ sinh hoạt của người dùng. Cột `GhiChu` (ví dụ: *"7h30 | 8h20 | Đi học - tiết 2"*) giúp AI đọc và tự động xác định giờ nào tương ứng với khung giờ cho lịch/môn học gì khi trích xuất thời khóa biểu mà không bị mất cấu hình khi đăng nhập trên các thiết bị khác nhau.

| Tên trường | Kiểu dữ liệu | Ràng buộc | Giá trị mặc định | Giải thích ý nghĩa & Nghiệp vụ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGSERIAL` | PRIMARY KEY | Tự tăng | Khóa chính định danh duy nhất khung giờ. |
| `NguoiDungId` | `BIGINT` | NOT NULL, FK | | Khóa ngoại liên kết tới bảng `nguoidung("id")` (xóa theo tầng CASCADE). |
| `TenKhungGio` | `VARCHAR(100)` | NOT NULL | | Tên khung giờ hiển thị (ví dụ: *"Tiết 1"*, *"Tiết 2"*, *"Học sáng"*, *"Tập gym"*). |
| `SoThuTu` | `INT` | NOT NULL | | Số thứ tự khung giờ (1, 2, 3...) phục vụ sắp xếp thời gian biểu. |
| `GioBatDau` | `TIME` | NOT NULL | | Giờ bắt đầu khung giờ (ví dụ: `07:30:00`, `12:30:00`). |
| `GioKetThuc` | `TIME` | NOT NULL | | Giờ kết thúc khung giờ (ví dụ: `08:20:00`, `16:35:00`). |
| `GhiChu` | `VARCHAR(255)` | NULL | NULL | Ghi chú để AI xác định giờ nào sẽ là khung giờ cho lịch gì (ví dụ: *"Đi học - tiết 2"*, *"Học chính khóa"*). |
| `LoaiKhungGio` | `VARCHAR(50)` | NULL | `'HOC_TAP'` | Phân loại khung giờ: `'HOC_TAP'`, `'CONG_VIEC'`, `'SINH_HOAT'`. |
| `KichHoat` | `BOOLEAN` | NOT NULL | `TRUE` | Trạng thái kích hoạt khung giờ này trong bảng tra cứu AI. |
| `NgayTao` | `TIMESTAMPTZ` | NOT NULL | `CURRENT_TIMESTAMP` | Thời điểm tạo cấu hình khung giờ. |
| `NgayCapNhat` | `TIMESTAMPTZ` | NOT NULL | `CURRENT_TIMESTAMP` | Thời điểm cập nhật khung giờ lần gần nhất. |
| **Ràng buộc duy nhất** | `UNIQUE ("NguoiDungId", "SoThuTu")` | | | Đảm bảo mỗi người dùng không bị trùng số thứ tự khung giờ. |

---

### 2.17. Bảng `lichsudiadiem` (Lịch sử & Tần suất Địa điểm người dùng hay đến)
Lưu vết các địa điểm người dùng đã chọn và thêm vào ghi chú của lịch trình theo từng nhóm hoạt động (`LoaiHoatDong`). Dựa vào cột `SoLanChon` và `LanCuoiChon`, hệ thống sẽ ưu tiên gợi ý lại những địa điểm quen thuộc cho các lịch trình tương tự về sau.

| Tên trường (Column) | Kiểu dữ liệu | Ràng buộc | Giá trị mặc định | Giải thích ý nghĩa & Nghiệp vụ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGSERIAL` | PRIMARY KEY | Tự tăng | Khóa chính bản ghi lịch sử địa điểm. |
| `NguoiDungId` | `BIGINT` | NOT NULL, FK | | Khóa ngoại tới `nguoidung("id")` (`ON DELETE CASCADE`). |
| `LoaiHoatDong` | `VARCHAR(80)` | NOT NULL | | Nhóm hoạt động chuẩn hóa (VD: `bida`, `quán cà phê`, `quán ăn`, `nhà thuốc`). |
| `TenDiaDiem` | `VARCHAR(255)` | NOT NULL | | Tên địa điểm trên Google Maps. |
| `DiaChi` | `VARCHAR(500)` | NULL | NULL | Địa chỉ cụ thể của địa điểm. |
| `PlaceId` | `VARCHAR(150)` | NULL | NULL | Mã định danh Google Maps Place ID để khớp chính xác địa điểm. |
| `Cid` | `VARCHAR(80)` | NULL | NULL | Mã Google Maps CID dự phòng. |
| `ViDo` / `KinhDo` | `DOUBLE PRECISION` | NULL | NULL | Tọa độ GPS thực tế của địa điểm. |
| `DanhGiaSao` | `DOUBLE PRECISION` | NULL | NULL | Điểm đánh giá sao trung bình từ Google Maps. |
| `SoLuotDanhGia` | `INT` | NULL | NULL | Tổng số lượt đánh giá của địa điểm. |
| `LinkBanDo` | `VARCHAR(500)` | NULL | NULL | Đường dẫn mở trực tiếp thông tin địa điểm trên Google Maps. |
| `SoLanChon` | `INT` | NOT NULL | `1` | Tần suất số lần người dùng đã chọn / thêm vào ghi chú. |
| `LanCuoiChon` | `TIMESTAMPTZ` | NOT NULL | `CURRENT_TIMESTAMP` | Thời điểm gần nhất người dùng chọn địa điểm này. |
| `NgayTao` / `NgayCapNhat` | `TIMESTAMPTZ` | NOT NULL | `CURRENT_TIMESTAMP` | Dấu vết thời gian tạo và cập nhật. |

---

## 3. BẢNG QUY ĐỔI ÁNH XẠ GIỮA GIAO DIỆN VÀ TRƯỜNG DỮ LIỆU CSDL

| Thành phần trên Giao diện Web / App | Hiển thị cụ thể | Nguồn bảng dữ liệu | Trường dữ liệu tương ứng |
| :--- | :--- | :--- | :--- |
| **User Profile (Sidebar góc dưới trái)** | *"Minh Anh"*, *"Tài khoản cá nhân"* | `nguoidung` | `HoVaTen`, `AnhDaiDien`, `Email` |
| **Không gian làm việc (Dropdown Header)** | *"Không gian cá nhân"*, *"Đồ án tốt nghiệp"* | `khonggianlamviec` | `TenKhongGian`, `TenBieuTuong`, `MacDinh` |
| **Nhóm của tôi (Sidebar)** | *Học tập (xanh)*, *Công việc (tím)*, *Sức khỏe (xanh lá)*, *Giải trí (vàng)* | `danhmuc` | `TenDanhMuc`, `MaMau`, `TenBieuTuong` |
| **Header Lịch tuần** | *"Thứ Ba, 13"*, múi giờ *"GMT+7"* | `caidatnguoidung` | `MuiGio`, `GioBatDauLamViec`, `GioKetThucLamViec` |
| **Các ô sự kiện trên Lịch biểu (0:00 - 23:59)** | *"Làm báo cáo đồ án 09:00–10:00 (Đã hoàn thành)"* | `khoithoigian` & `congviec` | `khoithoigian.TieuDe`, `ThoiGianBatDau`, `ThoiGianKetThuc`, `congviec.TrangThai`, `congviec.MucDoUuTien` |
| **Biểu tượng lặp lại ↻ trên ô lịch** | *"Lên kế hoạch tuần"*, *"Học tiếng Anh"*,... | `congviec` | `LapLai`, `QuyTacLapLai` |
| **Chuông Thông báo & Nút "Quét AI"** | *"⚠️ Quá hạn lịch trình: Lên kế hoạch tuần"* | `thongbao` | `TieuDe`, `NoiDung`, `DaDoc`, `LoaiThongBao`, `NgayTao` |
| **Thẻ Thống kê 1 (StatsBar)** | **14** (3 đã hoàn thành) | `nhatkynangsuat` | `TongCongViecHoanThanh` |
| **Thẻ Thống kê 2 (StatsBar)** | **13 giờ** (Học tập & Công việc) | `phientaptrung` & `nhatkynangsuat` | `TongPhutTapTrung` quy đổi ra giờ |
| **Hộp thoại Trợ lý AI (Panel phải)** | *"Nhắc tôi làm báo cáo đồ án vào chiều mai lúc 3h"* | `nhatkyai` | `CauLenhDauVao`, `PhanHoiAI` |

---

## 4. CHIẾN LƯỢC TỐI ƯU HÓA CHỈ MỤC (INDEXING STRATEGY)

Để đảm bảo hiệu năng truy vấn tức thì dưới 50ms khi tải lịch tuần và tìm kiếm slot thời gian trống:

1. **`idx_khoithoigian_nguoidung_thoigian ("NguoiDungId", "ThoiGianBatDau", "ThoiGianKetThuc")`**:
   Tối ưu hóa phép quét khoảng thời gian hàng tuần `WHERE "NguoiDungId" = ? AND "ThoiGianBatDau" >= ? AND "ThoiGianKetThuc" <= ?`. Giúp hiển thị 7 ngày lịch biểu ngay lập tức.
2. **`idx_congviec_nguoidung_trangthai ("NguoiDungId", "TrangThai")`**:
   Tối ưu hóa việc lọc danh sách các công việc còn tồn đọng (`TODO`, `IN_PROGRESS`) để đưa vào hàng đợi lập lịch.
3. **`idx_congviec_nguoidung_hanchot ("NguoiDungId", "HanChot")`**:
   Tối ưu hóa sắp xếp công việc theo hạn chót (Deadline) khi thuật toán giải bài toán lập lịch ưu tiên.
4. **`idx_thongbao_nguoidung_dadoc ("NguoiDungId", "DaDoc")`**:
   Tối ưu hóa đếm số lượng thông báo chưa đọc hiển thị chấm đỏ trên chuông thông báo.

---
*Tài liệu được biên soạn phục vụ đồ án chuyên ngành và đối soát chuẩn xác với kịch bản [`database/init_db_quanlycongviec.sql`](file:///d:/DACN_QUANLYCONGVIECCANHAN/database/init_db_quanlycongviec.sql).*


---

## BỔ SUNG KHÔNG GIAN NHÓM & LỊCH TRÌNH NHÓM (KIỂU JIRA)

### Cập nhật bảng `khonggianlamviec`
| Tên cột | Kiểu dữ liệu | Ghi chú |
| :--- | :--- | :--- |
| `LoaiKhongGian` | `VARCHAR(20) NOT NULL DEFAULT 'PERSONAL'` | Phân loại không gian: `PERSONAL` (Cá nhân) hoặc `TEAM` (Nhóm) |
| `MaDuAn` | `VARCHAR(16)` | Mã dự án nhóm kiểu Jira (VD: `SMT`, `WEB`) dùng sinh mã công việc |
| `MoTa` | `TEXT` | Mô tả ngắn mục tiêu dự án nhóm |

### Bảng mới `thanhviennhom`
| Tên cột | Kiểu dữ liệu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `BIGSERIAL` | Khóa chính |
| `KhongGianId` | `BIGINT NOT NULL` | FK → `khonggianlamviec(id)` ON DELETE CASCADE |
| `NguoiDungId` | `BIGINT NOT NULL` | FK → `nguoidung(id)` ON DELETE CASCADE |
| `VaiTro` | `VARCHAR(20) NOT NULL DEFAULT 'MEMBER'` | Vai trò trong nhóm: `OWNER`, `ADMIN`, `MEMBER` |
| `NgayThamGia` | `TIMESTAMPTZ` | Thời điểm tham gia nhóm |
| **Unique** | `("KhongGianId", "NguoiDungId")` | Mỗi tài khoản chỉ xuất hiện 1 lần trong mỗi nhóm |

### Cập nhật bảng `congviec`
| Tên cột | Kiểu dữ liệu | Ghi chú |
| :--- | :--- | :--- |
| `NguoiDuocGiaoId` | `BIGINT` | FK → `nguoidung(id)` ON DELETE SET NULL (Người phụ trách / Assignee) |
| `MaCongViec` | `VARCHAR(24)` | Mã issue tự tăng theo dự án nhóm (VD: `SMT-1`, `SMT-2`) |
| `LoaiCongViec` | `VARCHAR(20) DEFAULT 'TASK'` | Loại đầu việc: `TASK`, `STORY`, `BUG`, `MEETING` |
| `TrangThaiNhom` | `VARCHAR(24)` | Cột trên bảng Kanban: `BACKLOG`, `TODO`, `IN_PROGRESS`, `IN_REVIEW`, `DONE` |
| `DiemUocLuong` | `INT` | Story Points ước lượng khối lượng công việc |

---

## BỔ SUNG CÀI ĐẶT EMAIL TỔNG HỢP & XÁC MINH EMAIL

### Cập nhật bảng `caidatnguoidung`
| Tên cột | Kiểu dữ liệu | Giá trị mặc định | Ghi chú |
| :--- | :--- | :--- | :--- |
| `GioGuiEmailTomTat` | `TIME` | `'07:30:00'` | Giờ trong ngày người dùng chọn để nhận email tổng hợp lịch trình tự động theo `MuiGio` cá nhân |
| `NgayGuiEmailTomTatGanNhat` | `DATE` | `NULL` | Ngày gần nhất hệ thống đã gửi email tổng hợp (chống gửi trùng lặp trong ngày) |

### Bảng mới `phiendangnhap` (Quản lý Thiết bị & Phiên đăng nhập)
| Tên cột | Kiểu dữ liệu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `BIGSERIAL` | Khóa chính |
| `NguoiDungId` | `BIGINT NOT NULL` | FK → `nguoidung(id)` ON DELETE CASCADE |
| `MaPhien` | `VARCHAR(64) NOT NULL UNIQUE` | Mã định danh phiên (UUID) gắn trong JWT claim `sid` |
| `TenThietBi` | `VARCHAR(120)` | Tên hiển thị thiết bị (VD: `Microsoft Edge · Windows`) |
| `LoaiThietBi` | `VARCHAR(20) NOT NULL DEFAULT 'DESKTOP'` | Loại thiết bị: `DESKTOP`, `MOBILE`, `TABLET` |
| `TrinhDuyet` | `VARCHAR(60)` | Trình duyệt / ứng dụng khách |
| `HeDieuHanh` | `VARCHAR(60)` | Hệ điều hành (`Windows`, `macOS`, `Android`, `iOS`, `Linux`) |
| `DiaChiIp` | `VARCHAR(64)` | Địa chỉ IP đăng nhập |
| `KhuVuc` | `VARCHAR(120)` | Khu vực / múi giờ hoạt động |
| `ThuHoi` | `BOOLEAN NOT NULL DEFAULT FALSE` | Đánh dấu phiên đã bị thu hồi (bị chặn ngay bởi `JwtAuthenticationFilter`) |
| `LanHoatDongCuoi` | `TIMESTAMPTZ` | Thời điểm tương tác gần nhất |
| `NgayTao` | `TIMESTAMPTZ` | Thời điểm đăng nhập ban đầu |

---

## BỔ SUNG CHỨC NĂNG GHI CHÚ (RICH-TEXT NOTES)

### Bảng mới `ghichu` (Quản lý Ghi chú cá nhân đa định dạng)
Lưu trữ các ghi chú văn bản có định dạng (font chữ, cỡ chữ, in đậm, in nghiêng, gạch chân, danh sách đánh số / gạch đầu dòng, màu nhãn, ghim và khóa riêng tư) đồng bộ đa nền tảng Web và Android.

| Tên trường | Kiểu dữ liệu | Ràng buộc / Mặc định | Ghi chú |
| :--- | :--- | :--- | :--- |
| `id` | `BIGSERIAL` | PRIMARY KEY | Khóa chính ghi chú |
| `NguoiDungId` | `BIGINT` | NOT NULL, FK → `nguoidung("id")` ON DELETE CASCADE | Chủ sở hữu ghi chú |
| `KhongGianId` | `BIGINT` | NULL, FK → `khonggianlamviec("id")` ON DELETE SET NULL | Không gian làm việc cá nhân liên kết |
| `TieuDe` | `VARCHAR(200)` | NOT NULL DEFAULT `'Ghi chú mới'` | Tiêu đề ghi chú |
| `NoiDungHtml` | `TEXT` | NOT NULL DEFAULT `''` | Nội dung HTML rich-text đã được lọc an toàn |
| `NoiDungThuan` | `TEXT` | NOT NULL DEFAULT `''` | Văn bản thuần trích xuất phục vụ tìm kiếm & xem trước |
| `FontChu` | `VARCHAR(80)` | NOT NULL DEFAULT `'Inter'` | Tên font chữ mặc định của ghi chú |
| `CoChu` | `INT` | NOT NULL DEFAULT `15` | Cỡ chữ mặc định (`10`–`48` px) |
| `MauNhan` | `VARCHAR(20)` | NULL | Mã màu nhãn HEX (`#RRGGBB`) nếu có |
| `Ghim` | `BOOLEAN` | NOT NULL DEFAULT `FALSE` | Ghim ghi chú lên đầu danh sách |
| `KhoaRiengTu` | `BOOLEAN` | NOT NULL DEFAULT `FALSE` | Bật bảo vệ bằng mật khẩu riêng tư |
| `ThuTu` | `INT` | NOT NULL DEFAULT `0` | Thứ tự sắp xếp tùy chỉnh |
| `DaXoa` | `BOOLEAN` | NOT NULL DEFAULT `FALSE` | Đánh dấu xóa mềm |
| `NgayTao` | `TIMESTAMPTZ` | NOT NULL DEFAULT `CURRENT_TIMESTAMP` | Thời điểm tạo ghi chú |
| `NgayCapNhat` | `TIMESTAMPTZ` | NOT NULL DEFAULT `CURRENT_TIMESTAMP` | Thời điểm chỉnh sửa gần nhất |
