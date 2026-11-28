# THIẾT KẾ CƠ SỞ DỮ LIỆU: MÔ-ĐUN QUẢN LÝ CÔNG VIỆC ĐỘI NHÓM (TEAM COLLABORATION)
## HỆ THỐNG SMARTTASK AI - MỞ RỘNG TÍNH NĂNG ĐỘI NHÓM & CÁ NHÂN
**Tài liệu tham chiếu:** [`CSDL_CHI_TIET_TRUONG_DU_LIEU.md`](file:///d:/DACN_QUANLYCONGVIECCANHAN/CSDL_CHI_TIET_TRUONG_DU_LIEU.md)  
**Hệ quản trị CSDL:** PostgreSQL 17  
**Quy chuẩn bắt buộc:**
- **Tên bảng:** 100% chữ thường (lowercase), tuyệt đối không dùng dấu gạch dưới `_` (VD: `thanhvienkhonggian`, `binhluancongviec`, `lichsunhom`, `tailieucongviec`).
- **Tên thuộc tính (cột):** Viết hoa các âm (PascalCase), tuyệt đối không dùng dấu gạch dưới `_` (VD: `KhongGianId`, `NguoiDungId`, `VaiTroNhom`, `NguoiThucHienId`).
- **Tương thích JPA:** Sử dụng `PhysicalNamingStrategyStandardImpl` để Hibernate giữ nguyên PascalCase.

---

## 1. SƠ ĐỒ QUAN HỆ THỰC THỂ MỞ RỘNG (EXPANDED ERD)

Sơ đồ thể hiện sự gắn kết giữa các thực thể hiện hữu (`nguoidung`, `khonggianlamviec`, `congviec`, `khoithoigian`) với các thực thể đội nhóm mới được bổ sung:

```mermaid
erDiagram
    nguoidung ||--o{ khonggianlamviec : "so huu (Owner)"
    khonggianlamviec ||--o{ thanhvienkhonggian : "chua thanh vien"
    nguoidung ||--o{ thanhvienkhonggian : "tham gia vao"
    
    khonggianlamviec ||--o{ congviec : "chua cac cong viec"
    nguoidung ||--o{ congviec : "tao ra (NguoiDungId)"
    nguoidung ||--o{ congviec : "duoc giao (NguoiThucHienId)"
    
    congviec ||--o{ binhluancongviec : "co trao doi"
    nguoidung ||--o{ binhluancongviec : "viet binh luan"
    
    congviec ||--o{ tailieucongviec : "dinh kem file"
    nguoidung ||--o{ tailieucongviec : "tai len"
    
    khonggianlamviec ||--o{ lichsunhom : "luu vet hoat dong"
    nguoidung ||--o{ lichsunhom : "thuc hien hanh dong"
    
    congviec ||--o{ khoithoigian : "xep vao lich ca nhan"
    nguoidung ||--o{ khoithoigian : "so huu khung gio 24h"
```

---

## 2. CHI TIẾT CÁC BẢNG CẬP NHẬT (MODIFIED EXISTING TABLES)

Các bảng hiện tại được nâng cấp thêm các trường phục vụ đội nhóm mà **hoàn toàn không làm ảnh hưởng đến dữ liệu cá nhân cũ**:

### 2.1. Cập nhật bảng `khonggianlamviec` (Phân loại Không gian Cá nhân / Nhóm)
Mỗi không gian làm việc giờ đây sẽ định rõ là không gian cá nhân của riêng 1 người hay là không gian chung của một nhóm/dự án.

| Tên trường (Column) | Kiểu dữ liệu | Ràng buộc | Giá trị mặc định | Giải thích ý nghĩa & Nghiệp vụ |
| :--- | :--- | :--- | :--- | :--- |
| *id (có sẵn)* | `BIGSERIAL` | PRIMARY KEY | | Khóa chính không gian. |
| *NguoiDungId (có sẵn)* | `BIGINT` | NOT NULL, FK | | Người tạo / Trưởng nhóm sở hữu không gian. |
| *TenKhongGian (có sẵn)*| `VARCHAR(100)`| NOT NULL | | Tên không gian (VD: *"Không gian cá nhân"*, *"Đồ án tốt nghiệp CNPM"*). |
| *TenBieuTuong (có sẵn)*| `VARCHAR(50)` | NULL | `'Briefcase'` | Icon hiển thị (User, Users, GraduationCap, Laptop...). |
| *MacDinh (có sẵn)* | `BOOLEAN` | NOT NULL | `FALSE` | Đánh dấu không gian mặc định ban đầu. |
| **`LoaiKhongGian` (MỚI)** | `VARCHAR(20)` | NOT NULL | `'PERSONAL'` | Phân loại không gian: `'PERSONAL'` (Cá nhân) hoặc `'TEAM'` (Đội nhóm). |
| **`MaThamGia` (MỚI)** | `VARCHAR(20)` | NULL, UNIQUE | NULL | Mã mời tham gia nhóm (VD: `ST-TEAM-8921`) để mời nhanh qua mã/link. |
| **`MoTa` (MỚI)** | `TEXT` | NULL | NULL | Mô tả mục tiêu, yêu cầu của đồ án hoặc đội nhóm. |
| **`MauChuDao` (MỚI)** | `VARCHAR(20)` | NOT NULL | `'#10B981'` | Mã màu HEX thương hiệu đại diện cho nhóm trên giao diện. |
| *NgayTao / NgayCapNhat*| `TIMESTAMPTZ` | NOT NULL | `CURRENT_TIMESTAMP` | Thời điểm tạo và cập nhật. |

---

### 2.2. Cập nhật bảng `congviec` (Hỗ trợ Giao việc & Duyệt tiến độ nhóm)
Bổ sung người nhận việc và quy trình kiểm duyệt công việc nhóm.

| Tên trường (Column) | Kiểu dữ liệu | Ràng buộc | Giá trị mặc định | Giải thích ý nghĩa & Nghiệp vụ |
| :--- | :--- | :--- | :--- | :--- |
| *id (có sẵn)* | `BIGSERIAL` | PRIMARY KEY | | Khóa chính công việc. |
| *NguoiDungId (có sẵn)* | `BIGINT` | NOT NULL, FK | | Người tạo task (Creator). |
| *KhongGianId (có sẵn)* | `BIGINT` | NOT NULL, FK | | Không gian chứa task (Cá nhân hoặc Nhóm). |
| *TieuDe, MoTa, TrangThai, HanChot, MucDoUuTien, GocPhanTu... (có sẵn)* | | | | Giữ nguyên 100% cấu trúc logic đã xây dựng. |
| **`NguoiThucHienId` (MỚI)** | `BIGINT` | NULL, FK(`nguoidung.id`) | NULL | **Người được phân công làm task này (Assignee)**. Nếu rỗng (NULL) tức là task chung chưa ai nhận. |
| **`TrangThaiDuyet` (MỚI)** | `VARCHAR(20)` | NOT NULL | `'NONE'` | Quy trình duyệt: `'NONE'` (Không duyệt), `'PENDING_REVIEW'` (Chờ nhóm trưởng duyệt), `'APPROVED'` (Đã duyệt), `'REJECTED'` (Yêu cầu làm lại). |
| **`DiemUocTinh` (MỚI)** | `INT` | NOT NULL | `1` | Điểm độ khó / Story points (1 - 10) phục vụ thống kê phân bổ khối lượng công việc công bằng giữa các thành viên. |

---

## 3. CHI TIẾT CÁC BẢNG MỚI BỔ SUNG (NEW TABLES)

### 3.1. Bảng `thanhvienkhonggian` (Thành viên nhóm & Phân quyền RBAC)
Lưu trữ danh sách các thành viên tham gia vào một Không gian nhóm và vai trò của họ.

| Tên trường (Column) | Kiểu dữ liệu | Ràng buộc | Giá trị mặc định | Giải thích ý nghĩa & Nghiệp vụ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGSERIAL` | PRIMARY KEY | Tự tăng | Khóa chính định danh dòng thành viên. |
| `KhongGianId` | `BIGINT` | NOT NULL, FK | | Tham chiếu đến `khonggianlamviec.id` (`ON DELETE CASCADE`). |
| `NguoiDungId` | `BIGINT` | NOT NULL, FK | | Tham chiếu đến `nguoidung.id` (`ON DELETE CASCADE`). |
| `VaiTroNhom` | `VARCHAR(20)` | NOT NULL | `'MEMBER'` | Quyền hạn trong nhóm:  <br>• `'LEADER'`: Trưởng nhóm (Toàn quyền quản trị). <br>• `'SUB_LEADER'`: Phó nhóm (Quản lý task, duyệt bài). <br>• `'MEMBER'`: Thành viên (Làm task, thảo luận). <br>• `'VIEWER'`: Khách/Giảng viên (Chỉ xem báo cáo tiến độ). |
| `ChuyenMon` | `VARCHAR(100)`| NULL | NULL | Vị trí chuyên môn (VD: *"Frontend"*, *"Backend"*, *"Tester"*, *"Báo cáo"*). Giúp Gemini AI tự động gợi ý phân việc đúng người! |
| `TrangThaiThamGia`| `VARCHAR(20)` | NOT NULL | `'ACTIVE'` | Trạng thái: `'ACTIVE'` (Đang hoạt động), `'PENDING'` (Chờ chấp thuận lời mời), `'BLOCKED'` (Đã chặn). |
| `NgayGiaNhap` | `TIMESTAMPTZ` | NOT NULL | `CURRENT_TIMESTAMP` | Thời điểm thành viên chính thức gia nhập nhóm. |
| `NgayCapNhat` | `TIMESTAMPTZ` | NOT NULL | `CURRENT_TIMESTAMP` | Thời điểm cập nhật vai trò hoặc chuyên môn gần nhất. |

*Ràng buộc duy nhất (Unique Constraint):* `UNIQUE ("KhongGianId", "NguoiDungId")` — Một người chỉ tham gia 1 nhóm với 1 vai trò duy nhất.

---

### 3.2. Bảng `binhluancongviec` (Thảo luận & Trao đổi trong từng Task)
Cho phép các thành viên trong nhóm bình luận, gửi ý kiến, phản hồi trực tiếp ngay bên dưới mỗi công việc.

| Tên trường (Column) | Kiểu dữ liệu | Ràng buộc | Giá trị mặc định | Giải thích ý nghĩa & Nghiệp vụ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGSERIAL` | PRIMARY KEY | Tự tăng | Khóa chính bình luận. |
| `CongViecId` | `BIGINT` | NOT NULL, FK | | Tham chiếu đến `congviec.id` (`ON DELETE CASCADE`). |
| `NguoiDungId` | `BIGINT` | NOT NULL, FK | | Người gửi bình luận (`ON DELETE CASCADE`). |
| `NoiDung` | `TEXT` | NOT NULL | | Nội dung trao đổi, hỗ trợ markdown đơn giản hoặc tag tên `@NguyenVanA`. |
| `LoaiBinhLuan` | `VARCHAR(20)` | NOT NULL | `'COMMENT'` | Loại: `'COMMENT'` (Bình luận thường), `'SYSTEM_LOG'` (Thông báo hệ thống tự sinh), `'REVIEW_NOTE'` (Nhận xét của Trưởng nhóm/GV khi duyệt task). |
| `NgayTao` | `TIMESTAMPTZ` | NOT NULL | `CURRENT_TIMESTAMP` | Thời điểm đăng bình luận. |
| `NgayCapNhat` | `TIMESTAMPTZ` | NOT NULL | `CURRENT_TIMESTAMP` | Thời điểm chỉnh sửa bình luận (nếu có). |

---

### 3.3. Bảng `tailieucongviec` (Đính kèm Tài liệu & Sản phẩm công việc)
Quản lý các tài liệu đính kèm, đường dẫn Git, tài liệu Google Docs/Figma liên quan đến việc nhóm.

| Tên trường (Column) | Kiểu dữ liệu | Ràng buộc | Giá trị mặc định | Giải thích ý nghĩa & Nghiệp vụ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGSERIAL` | PRIMARY KEY | Tự tăng | Khóa chính tài liệu đính kèm. |
| `CongViecId` | `BIGINT` | NOT NULL, FK | | Thuộc về công việc nào (`ON DELETE CASCADE`). |
| `NguoiDangId` | `BIGINT` | NOT NULL, FK | | Thành viên tải lên hoặc gắn link (`nguoidung.id`). |
| `TenTaiLieu` | `VARCHAR(255)`| NOT NULL | | Tên hiển thị (VD: *"Báo cáo đề cương đồ án.docx"*, *"Figma Prototype"*). |
| `DuongDanUrl` | `VARCHAR(500)`| NOT NULL | | Link URL tải file trên server (`/uploads/...`) hoặc link ngoài (Google Drive, GitHub, Figma). |
| `LoaiTaiLieu` | `VARCHAR(30)` | NOT NULL | `'FILE_UPLOAD'`| Phân loại: `'FILE_UPLOAD'`, `'GOOGLE_DRIVE'`, `'GITHUB'`, `'FIGMA'`, `'OTHER'`. |
| `DungLuongByte` | `BIGINT` | NULL | NULL | Dung lượng file tính theo byte (đối với file tải lên). |
| `NgayTao` | `TIMESTAMPTZ` | NOT NULL | `CURRENT_TIMESTAMP` | Thời điểm đính kèm. |

---

### 3.4. Bảng `lichsunhom` (Nhật ký hoạt động & Lưu vết dự án - Audit Log)
Ghi nhận toàn bộ diễn biến của nhóm: Ai giao việc cho ai? Ai đổi hạn chót? Ai duyệt hoàn thành? Đảm bảo sự minh bạch tuyệt đối khi giảng viên đánh giá quá trình làm việc nhóm.

| Tên trường (Column) | Kiểu dữ liệu | Ràng buộc | Giá trị mặc định | Giải thích ý nghĩa & Nghiệp vụ |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGSERIAL` | PRIMARY KEY | Tự tăng | Khóa chính nhật ký hoạt động. |
| `KhongGianId` | `BIGINT` | NOT NULL, FK | | Nhóm xảy ra hoạt động (`ON DELETE CASCADE`). |
| `CongViecId` | `BIGINT` | NULL, FK | NULL | Công việc liên quan (NULL nếu là hoạt động quản trị nhóm như thêm/xóa thành viên). |
| `NguoiThucHienId`| `BIGINT` | NOT NULL, FK | | Thành viên thực hiện hành động này. |
| `HanhDong` | `VARCHAR(50)` | NOT NULL | | Mã hành động: <br>• `'CREATE_TASK'` <br>• `'ASSIGN_TASK'` <br>• `'CHANGE_STATUS'` <br>• `'CHANGE_DEADLINE'` <br>• `'REQUEST_REVIEW'` <br>• `'APPROVE_TASK'` <br>• `'ADD_MEMBER'` <br>• `'REMOVE_MEMBER'` |
| `GiaTriCu` | `TEXT` | NULL | NULL | Giá trị trước khi sửa (VD: `'TODO'`, deadline cũ...). |
| `GiaTriMoi` | `TEXT` | NULL | NULL | Giá trị sau khi sửa (VD: `'COMPLETED'`, deadline mới...). |
| `MoTa` | `VARCHAR(255)`| NOT NULL | | Câu thông báo hiển thị cho người dùng đọc (VD: *"Nguyễn Hoàng Hào đã giao việc cho Trần Văn Tuấn"*). |
| `NgayGhiNhan` | `TIMESTAMPTZ` | NOT NULL | `CURRENT_TIMESTAMP` | Thời điểm hành động diễn ra. |

---

## 4. CƠ CHẾ ĐỒNG BỘ: NHIỆM VỤ NHÓM & LỊCH TRÌNH 24H CÁ NHÂN (FUSION ARCHITECTURE)

Đây là bài toán trọng tâm để kết nối giữa **Quản lý Đội nhóm** và **Tự động Lập lịch Cá nhân**:

```
[Công việc Nhóm được giao] 
       │ (Có Hạn chót & Thời lượng ước tính)
       ▼
[Gemini AI Auto-Schedule cá nhân] 
       │ Quét khoảng trống rảnh rỗi trong tuần của riêng bạn
       ▼
[Sinh bản ghi trong bảng `khoithoigian` cá nhân]
       │ NguoiDungId = ID của bạn
       │ CongViecId = ID task nhóm
       ▼
[Hiển thị ô sự kiện trên Lịch 24h của riêng bạn!]
```

* **Bảo mật lịch riêng tư:** Thành viên trong nhóm **CHỈ** nhìn thấy bạn *"Đang có lịch bận làm task nhóm vào lúc 14:00 - 16:00"* chứ **TUYỆT ĐỐI KHÔNG** nhìn thấy các lịch học cá nhân, thời gian ăn uống, nghỉ trưa hay các task riêng tư khác của bạn.

---

## 5. KỊCH BẢN DDL SQL SẴN SÀNG KHI LẬP TRÌNH (POSTGRESQL 17 SCRIPT)

Khi bắt đầu code, kịch bản dưới đây có thể chạy trực tiếp vào CSDL `quanlycongviec_db` mà không làm mất mát dữ liệu hiện có:

```sql
-- ========================================================
-- 1. NÂNG CẤP BẢNG KHÔNG GIAN LÀM VIỆC (khonggianlamviec)
-- ========================================================
ALTER TABLE khonggianlamviec 
ADD COLUMN IF NOT EXISTS "LoaiKhongGian" VARCHAR(20) NOT NULL DEFAULT 'PERSONAL',
ADD COLUMN IF NOT EXISTS "MaThamGia" VARCHAR(20) UNIQUE,
ADD COLUMN IF NOT EXISTS "MoTa" TEXT,
ADD COLUMN IF NOT EXISTS "MauChuDao" VARCHAR(20) NOT NULL DEFAULT '#10B981';

-- ========================================================
-- 2. NÂNG CẤP BẢNG CÔNG VIỆC (congviec)
-- ========================================================
ALTER TABLE congviec
ADD COLUMN IF NOT EXISTS "NguoiThucHienId" BIGINT REFERENCES nguoidung(id) ON DELETE SET NULL,
ADD COLUMN IF NOT EXISTS "TrangThaiDuyet" VARCHAR(20) NOT NULL DEFAULT 'NONE',
ADD COLUMN IF NOT EXISTS "DiemUocTinh" INT NOT NULL DEFAULT 1;

-- ========================================================
-- 3. TẠO BẢNG THÀNH VIÊN KHÔNG GIAN NHÓM (thanhvienkhonggian)
-- ========================================================
CREATE TABLE IF NOT EXISTS thanhvienkhonggian (
    id BIGSERIAL PRIMARY KEY,
    "KhongGianId" BIGINT NOT NULL REFERENCES khonggianlamviec(id) ON DELETE CASCADE,
    "NguoiDungId" BIGINT NOT NULL REFERENCES nguoidung(id) ON DELETE CASCADE,
    "VaiTroNhom" VARCHAR(20) NOT NULL DEFAULT 'MEMBER',
    "ChuyenMon" VARCHAR(100),
    "TrangThaiThamGia" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    "NgayGiaNhap" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "NgayCapNhat" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_khonggian_nguoidung UNIQUE ("KhongGianId", "NguoiDungId")
);

-- ========================================================
-- 4. TẠO BẢNG BÌNH LUẬN CÔNG VIỆC (binhluancongviec)
-- ========================================================
CREATE TABLE IF NOT EXISTS binhluancongviec (
    id BIGSERIAL PRIMARY KEY,
    "CongViecId" BIGINT NOT NULL REFERENCES congviec(id) ON DELETE CASCADE,
    "NguoiDungId" BIGINT NOT NULL REFERENCES nguoidung(id) ON DELETE CASCADE,
    "NoiDung" TEXT NOT NULL,
    "LoaiBinhLuan" VARCHAR(20) NOT NULL DEFAULT 'COMMENT',
    "NgayTao" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "NgayCapNhat" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ========================================================
-- 5. TẠO BẢNG TÀI LIỆU CÔNG VIỆC ĐÍNH KÈM (tailieucongviec)
-- ========================================================
CREATE TABLE IF NOT EXISTS tailieucongviec (
    id BIGSERIAL PRIMARY KEY,
    "CongViecId" BIGINT NOT NULL REFERENCES congviec(id) ON DELETE CASCADE,
    "NguoiDangId" BIGINT NOT NULL REFERENCES nguoidung(id) ON DELETE CASCADE,
    "TenTaiLieu" VARCHAR(255) NOT NULL,
    "DuongDanUrl" VARCHAR(500) NOT NULL,
    "LoaiTaiLieu" VARCHAR(30) NOT NULL DEFAULT 'FILE_UPLOAD',
    "DungLuongByte" BIGINT,
    "NgayTao" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ========================================================
-- 6. TẠO BẢNG LƯU VẾT HOẠT ĐỘNG NHÓM (lichsunhom)
-- ========================================================
CREATE TABLE IF NOT EXISTS lichsunhom (
    id BIGSERIAL PRIMARY KEY,
    "KhongGianId" BIGINT NOT NULL REFERENCES khonggianlamviec(id) ON DELETE CASCADE,
    "CongViecId" BIGINT REFERENCES congviec(id) ON DELETE SET NULL,
    "NguoiThucHienId" BIGINT NOT NULL REFERENCES nguoidung(id) ON DELETE CASCADE,
    "HanhDong" VARCHAR(50) NOT NULL,
    "GiaTriCu" TEXT,
    "GiaTriMoi" TEXT,
    "MoTa" VARCHAR(255) NOT NULL,
    "NgayGhiNhan" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ========================================================
-- 7. CHỈ MỤC TỐI ƯU HIỆU NĂNG TRUY VẤN (INDEXES)
-- ========================================================
CREATE INDEX IF NOT EXISTS idx_thanhvien_khonggian ON thanhvienkhonggian("KhongGianId");
CREATE INDEX IF NOT EXISTS idx_thanhvien_nguoidung ON thanhvienkhonggian("NguoiDungId");
CREATE INDEX IF NOT EXISTS idx_congviec_nguoithuchien ON congviec("NguoiThucHienId");
CREATE INDEX IF NOT EXISTS idx_binhluan_congviec ON binhluancongviec("CongViecId");
CREATE INDEX IF NOT EXISTS idx_tailieu_congviec ON tailieucongviec("CongViecId");
CREATE INDEX IF NOT EXISTS idx_lichsunhom_khonggian ON lichsunhom("KhongGianId");
```

---

## 6. DANH MỤC API DỰ KIẾN KHI LẬP TRÌNH (API ROADMAP)

| Nhóm API | Method & Path | Mô tả nghiệp vụ |
| :--- | :--- | :--- |
| **Team Workspace** | `POST /api/workspaces/team` | Tạo một Không gian Đội nhóm mới |
| | `POST /api/workspaces/team/join` | Tham gia vào nhóm bằng Mã mời (`MaThamGia`) |
| | `GET /api/workspaces/{id}/members` | Lấy danh sách thành viên trong nhóm |
| | `POST /api/workspaces/{id}/members` | Mời thêm thành viên qua email |
| | `PUT /api/workspaces/{id}/members/{userId}/role` | Cập nhật vai trò / chuyên môn thành viên |
| | `DELETE /api/workspaces/{id}/members/{userId}` | Xóa thành viên khỏi nhóm |
| **Task Assignment** | `PUT /api/tasks/{id}/assign` | Giao việc cho một thành viên trong nhóm |
| | `PUT /api/tasks/{id}/review-status` | Thành viên nộp duyệt (`PENDING_REVIEW`) hoặc Leader duyệt (`APPROVED`) |
| **Comments** | `GET /api/tasks/{id}/comments` | Lấy danh sách bình luận của task |
| | `POST /api/tasks/{id}/comments` | Đăng bình luận / trao đổi mới |
| **Attachments** | `GET /api/tasks/{id}/attachments` | Lấy danh sách tài liệu / file đính kèm của task |
| | `POST /api/tasks/{id}/attachments` | Đính kèm file hoặc link ngoài |
| **Team Analytics** | `GET /api/team/{workspaceId}/workload` | Báo cáo phân bổ tải công việc của từng người |
| | `GET /api/team/{workspaceId}/activities` | Nhật ký hoạt động gần đây của cả nhóm |
| **Team AI** | `POST /api/ai/team/breakdown-assign` | Gemini AI phân rã dự án nhóm và đề xuất gán việc |
| | `POST /api/ai/team/standup-summary` | Gemini AI tóm tắt tiến độ họp nhóm tuần |

---

## 7. CHECKLIST GIÁM SÁT KHI BẮT ĐẦU LẬP TRÌNH

- [ ] **Bước 1 (Database)**: Chạy script DDL ở Mục 5 để thêm các cột và bảng mới vào PostgreSQL.
- [ ] **Bước 2 (Backend Entity)**: Tạo các Entity Java tương ứng trong `com.taskmanager.entity`:
  - `ThanhVienKhongGian.java`
  - `BinhLuanCongViec.java`
  - `TaiLieuCongViec.java`
  - `LichSuNhom.java`
  - Cập nhật thêm trường vào `KhongGianLamViec.java` và `CongViec.java`.
- [ ] **Bước 3 (Security & RBAC)**: Viết Service kiểm tra quyền: Chỉ Trưởng nhóm mới có quyền xóa nhóm / giao việc hoặc mời người khác.
- [ ] **Bước 4 (Frontend UI)**:
  - Cập nhật Sidebar: Menu chuyển đổi Không gian (có tag rõ `Cá nhân` vs `Nhóm`).
  - Thêm thẻ quản lý thành viên nhóm.
  - Trên Modal Task: Thêm dropdown chọn người thực hiện (Avatar + Tên).
  - Thêm tab "Bình luận & Tài liệu" trong popup chi tiết task.
- [ ] **Bước 5 (Test hồi quy)**: Chạy `mvn test` và kiểm tra Lịch 24h cá nhân để đảm bảo mọi chức năng cá nhân cũ hoạt động trơn tru 100%.
