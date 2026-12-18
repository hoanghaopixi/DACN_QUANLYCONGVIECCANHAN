-- ==============================================================================
-- DATABASE INITIALIZATION SCRIPT FOR POSTGRESQL 17
-- Dự án: Hệ thống Quản lý và Tự động Lập lịch Công việc Cá nhân (SmartTask AI)
-- Database: quanlycongviec_db
-- Quy chuẩn đặt tên:
--   - Tên bảng: Chữ thường (lowercase), không dùng dấu gạch dưới _
--   - Tên thuộc tính: Viết hoa các âm (PascalCase), không dùng dấu gạch dưới _
-- ==============================================================================

DROP TABLE IF EXISTS khunggiotiet CASCADE;
DROP TABLE IF EXISTS nhatkythoiquen CASCADE;
DROP TABLE IF EXISTS xacthucotp CASCADE;
DROP TABLE IF EXISTS thongbao CASCADE;
DROP TABLE IF EXISTS nhatkynangsuat CASCADE;
DROP TABLE IF EXISTS nhatkyai CASCADE;
DROP TABLE IF EXISTS nhacnho CASCADE;
DROP TABLE IF EXISTS phientaptrung CASCADE;
DROP TABLE IF EXISTS khoithoigian CASCADE;
DROP TABLE IF EXISTS congvieccon CASCADE;
DROP TABLE IF EXISTS congviecthe CASCADE;
DROP TABLE IF EXISTS congviec CASCADE;
DROP TABLE IF EXISTS the CASCADE;
DROP TABLE IF EXISTS danhmuc CASCADE;
DROP TABLE IF EXISTS khonggianlamviec CASCADE;
DROP TABLE IF EXISTS caidatnguoidung CASCADE;
DROP TABLE IF EXISTS vaitronguoidung CASCADE;
DROP TABLE IF EXISTS vaitro CASCADE;
DROP TABLE IF EXISTS nguoidung CASCADE;

-- 1. Bảng NGUOIDUNG (Người dùng & Tài khoản)
CREATE TABLE nguoidung (
    "id" BIGSERIAL PRIMARY KEY,
    "Email" VARCHAR(120) NOT NULL UNIQUE,
    "MatKhau" VARCHAR(255),
    "HoVaTen" VARCHAR(100) NOT NULL,
    "SoDienThoai" VARCHAR(20),
    "AnhDaiDien" VARCHAR(500),
    "GoogleId" VARCHAR(100) UNIQUE,
    "NguonXacThuc" VARCHAR(20) DEFAULT 'LOCAL', -- LOCAL, GOOGLE
    "KichHoat" BOOLEAN DEFAULT TRUE,
    "XacThucEmail" BOOLEAN DEFAULT FALSE,
    "NgayTao" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    "NgayCapNhat" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- 2. Bảng VAITRO & VAITRONGUOIDUNG (Phân quyền bảo mật RBAC)
CREATE TABLE vaitro (
    "id" SERIAL PRIMARY KEY,
    "TenVaiTro" VARCHAR(50) NOT NULL UNIQUE, -- ROLE_USER, ROLE_ADMIN
    "MoTa" VARCHAR(255)
);

CREATE TABLE vaitronguoidung (
    "NguoiDungId" BIGINT NOT NULL REFERENCES nguoidung("id") ON DELETE CASCADE,
    "VaiTroId" INT NOT NULL REFERENCES vaitro("id") ON DELETE CASCADE,
    PRIMARY KEY ("NguoiDungId", "VaiTroId")
);

-- 3. Bảng CAIDATNGUOIDUNG (Cấu hình thói quen làm việc & AI)
CREATE TABLE caidatnguoidung (
    "id" BIGSERIAL PRIMARY KEY,
    "NguoiDungId" BIGINT NOT NULL UNIQUE REFERENCES nguoidung("id") ON DELETE CASCADE,
    "GioBatDauLamViec" TIME DEFAULT '08:00:00',
    "GioKetThucLamViec" TIME DEFAULT '18:00:00',
    "NgayLamViec" VARCHAR(50) DEFAULT 'MON,TUE,WED,THU,FRI',
    "ThoiGianDemPhut" INT DEFAULT 15,            -- Thời gian đệm giữa các việc
    "ThoiGianHieuSuatCao" VARCHAR(20) DEFAULT 'MORNING', -- MORNING, AFTERNOON, EVENING
    "ThoiGianPomodoroMacDinh" INT DEFAULT 25,
    "NghiNganMacDinh" INT DEFAULT 5,
    "NghiDaiMacDinh" INT DEFAULT 15,
    "TuDongDoiLich" BOOLEAN DEFAULT TRUE,        -- Tự động dời lịch khi trễ việc
    "MuiGio" VARCHAR(50) DEFAULT 'Asia/Ho_Chi_Minh',
    "GiaoDien" VARCHAR(20) DEFAULT 'LIGHT',       -- LIGHT, DARK, SYSTEM
    "HinhNenUrl" TEXT,
    "LoaiHinhNen" VARCHAR(20) DEFAULT 'NONE',    -- NONE, IMAGE, VIDEO
    "DoPhuToi" INT DEFAULT 50,                   -- Độ phủ tối 0-100%
    "GioNghiTruaBatDau" TIME DEFAULT '12:00:00',
    "GioNghiTruaKetThuc" TIME DEFAULT '13:00:00',
    "ChoPhepCuoiTuan" BOOLEAN DEFAULT TRUE,
    "TuDongTimKhoangTrong" BOOLEAN DEFAULT TRUE,
    "LuonHoiTruocKhiDoi" BOOLEAN DEFAULT TRUE,
    "ChoPhepChiaNhoViec" BOOLEAN DEFAULT TRUE,
    "TuDongDoiLichCoDinh" BOOLEAN DEFAULT FALSE,
    "NhacNhoTruocPhut" INT DEFAULT 15,
    "GioKhongLamPhienBatDau" TIME DEFAULT '22:00:00',
    "GioKhongLamPhienKetThuc" TIME DEFAULT '07:00:00',
    "ThongBaoThietBi" BOOLEAN DEFAULT TRUE,
    "EmailTomTatBuoiSang" BOOLEAN DEFAULT FALSE,
    "NgonNgu" VARCHAR(50) DEFAULT 'Tiếng Việt',
    "ChoPhepViTri" BOOLEAN DEFAULT FALSE,
    "ViDoHienTai" DOUBLE PRECISION,
    "KinhDoHienTai" DOUBLE PRECISION,
    "TenKhuVuc" VARCHAR(255),
    "NgayTao" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    "NgayCapNhat" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- 4. Bảng KHONGGIANLAMVIEC (Không gian làm việc độc lập)
CREATE TABLE khonggianlamviec (
    "id" BIGSERIAL PRIMARY KEY,
    "NguoiDungId" BIGINT NOT NULL REFERENCES nguoidung("id") ON DELETE CASCADE,
    "TenKhongGian" VARCHAR(100) NOT NULL,
    "MacDinh" BOOLEAN DEFAULT FALSE,
    "NgayTao" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    "NgayCapNhat" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- 5. Bảng DANHMUC (Danh mục công việc)
CREATE TABLE danhmuc (
    "id" BIGSERIAL PRIMARY KEY,
    "NguoiDungId" BIGINT NOT NULL REFERENCES nguoidung("id") ON DELETE CASCADE,
    "KhongGianId" BIGINT REFERENCES khonggianlamviec("id") ON DELETE CASCADE,
    "TenDanhMuc" VARCHAR(100) NOT NULL,
    "MaMau" VARCHAR(20) DEFAULT '#4F46E5',
    "TenBieuTuong" VARCHAR(50) DEFAULT 'Folder',
    "MacDinh" BOOLEAN DEFAULT FALSE,
    "NgayTao" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    "NgayCapNhat" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- 6. Bảng THE (Thẻ phân loại nhãn)
CREATE TABLE the (
    "id" BIGSERIAL PRIMARY KEY,
    "NguoiDungId" BIGINT NOT NULL REFERENCES nguoidung("id") ON DELETE CASCADE,
    "TenThe" VARCHAR(50) NOT NULL,
    "MaMau" VARCHAR(20) DEFAULT '#64748B',
    "NgayTao" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- 7. Bảng CONGVIEC (Công việc / Nhiệm vụ)
CREATE TABLE congviec (
    "id" BIGSERIAL PRIMARY KEY,
    "NguoiDungId" BIGINT NOT NULL REFERENCES nguoidung("id") ON DELETE CASCADE,
    "KhongGianId" BIGINT NOT NULL REFERENCES khonggianlamviec("id") ON DELETE CASCADE,
    "DanhMucId" BIGINT REFERENCES danhmuc("id") ON DELETE RESTRICT,
    "TieuDe" VARCHAR(255) NOT NULL,
    "MoTa" TEXT,
    "MucDoUuTien" VARCHAR(20) DEFAULT 'MEDIUM',           -- LOW, MEDIUM, HIGH, URGENT
    "GocPhanTu" VARCHAR(20) DEFAULT 'SCHEDULE',          -- DO_FIRST, SCHEDULE, DELEGATE, DONT_DO
    "TrangThai" VARCHAR(20) DEFAULT 'TODO',               -- TODO, IN_PROGRESS, COMPLETED, CANCELLED, OVERDUE
    "HanChot" TIMESTAMPTZ,                                -- Deadline hoàn thành
    "ThoiLuongUocTinh" INT DEFAULT 30,                    -- Thời lượng dự kiến (phút)
    "ThoiLuongThucTe" INT DEFAULT 0,                      -- Thời gian thực tế đã làm
    "LichCoDinh" BOOLEAN DEFAULT FALSE,                   -- Lịch cứng không thể tự động dời
    "BatDauCoDinh" TIMESTAMPTZ,
    "KetThucCoDinh" TIMESTAMPTZ,
    "LapLai" BOOLEAN DEFAULT FALSE,                       -- Việc lặp lại
    "QuyTacLapLai" VARCHAR(100),                         -- VD: DAILY, WEEKLY_MON_WED_FRI, MONTHLY
    "CongViecChaId" BIGINT REFERENCES congviec("id") ON DELETE CASCADE, -- Quan hệ cha-con
    "KhoaRiengTu" BOOLEAN DEFAULT FALSE,                  -- Khóa riêng tư bảo vệ bằng mật khẩu
    "DiaDiem" VARCHAR(255),                               -- Tên hoặc địa chỉ địa điểm cụ thể
    "ViDo" DOUBLE PRECISION,                              -- Vĩ độ (latitude) của địa điểm
    "KinhDo" DOUBLE PRECISION,                            -- Kinh độ (longitude) của địa điểm
    "LinkBanDo" VARCHAR(500),                             -- Đường dẫn Google Maps của địa điểm
    "GoiYDiaDiem" BOOLEAN DEFAULT FALSE,                  -- Cờ bật gợi ý địa điểm gần đây
    "HoanThanhLuc" TIMESTAMPTZ,
    "NgayTao" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    "NgayCapNhat" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- 8. Bảng CONGVIECTHE (Quan hệ nhiều - nhiều giữa Công việc và Thẻ)
CREATE TABLE congviecthe (
    "CongViecId" BIGINT NOT NULL REFERENCES congviec("id") ON DELETE CASCADE,
    "TheId" BIGINT NOT NULL REFERENCES the("id") ON DELETE CASCADE,
    PRIMARY KEY ("CongViecId", "TheId")
);

-- 9. Bảng CONGVIECCON (Checklist / Công việc con)
CREATE TABLE congvieccon (
    "id" BIGSERIAL PRIMARY KEY,
    "CongViecId" BIGINT NOT NULL REFERENCES congviec("id") ON DELETE CASCADE,
    "TieuDe" VARCHAR(255) NOT NULL,
    "HoanThanh" BOOLEAN DEFAULT FALSE,
    "ThoiLuongPhut" INT DEFAULT 15,
    "ThuTu" INT DEFAULT 0,
    "NgayTao" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- 10. Bảng KHOITHOIGIAN (Khối thời gian trên lịch trình cá nhân)
CREATE TABLE khoithoigian (
    "id" BIGSERIAL PRIMARY KEY,
    "NguoiDungId" BIGINT NOT NULL REFERENCES nguoidung("id") ON DELETE CASCADE,
    "CongViecId" BIGINT REFERENCES congviec("id") ON DELETE SET NULL,
    "TieuDe" VARCHAR(255) NOT NULL,
    "ThoiGianBatDau" TIMESTAMPTZ NOT NULL,
    "ThoiGianKetThuc" TIMESTAMPTZ NOT NULL,
    "TuDongXepLich" BOOLEAN DEFAULT FALSE,         -- Được AI xếp lịch tự động
    "TrangThai" VARCHAR(20) DEFAULT 'SCHEDULED',   -- SCHEDULED, IN_PROGRESS, COMPLETED, SKIPPED, CANCELLED
    "MaMau" VARCHAR(20),
    "GhiChu" TEXT,
    "KhoaRiengTu" BOOLEAN DEFAULT FALSE,           -- Khóa riêng tư bảo mật
    "DiaDiem" VARCHAR(255),                        -- Tên hoặc địa chỉ địa điểm cụ thể
    "ViDo" DOUBLE PRECISION,                       -- Vĩ độ (latitude) của địa điểm
    "KinhDo" DOUBLE PRECISION,                     -- Kinh độ (longitude) của địa điểm
    "LinkBanDo" VARCHAR(500),                      -- Đường dẫn Google Maps của địa điểm
    "GoiYDiaDiem" BOOLEAN DEFAULT FALSE,           -- Cờ bật gợi ý địa điểm gần đây
    "NgayTao" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    "NgayCapNhat" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- 11. Bảng PHIENTAPTRUNG (Phiên tập trung Pomodoro)
CREATE TABLE phientaptrung (
    "id" BIGSERIAL PRIMARY KEY,
    "NguoiDungId" BIGINT NOT NULL REFERENCES nguoidung("id") ON DELETE CASCADE,
    "CongViecId" BIGINT REFERENCES congviec("id") ON DELETE SET NULL,
    "ThoiGianBatDau" TIMESTAMPTZ NOT NULL,
    "ThoiGianKetThuc" TIMESTAMPTZ,
    "ThoiLuongPhut" INT NOT NULL DEFAULT 25,
    "LoaiPhien" VARCHAR(20) DEFAULT 'WORK',        -- WORK, SHORT_BREAK, LONG_BREAK
    "HoanThanh" BOOLEAN DEFAULT TRUE,
    "GhiChu" TEXT,
    "NgayTao" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- 12. Bảng NHACNHO (Nhắc nhở)
CREATE TABLE nhacnho (
    "id" BIGSERIAL PRIMARY KEY,
    "NguoiDungId" BIGINT NOT NULL REFERENCES nguoidung("id") ON DELETE CASCADE,
    "CongViecId" BIGINT NOT NULL REFERENCES congviec("id") ON DELETE CASCADE,
    "ThoiGianNhac" TIMESTAMPTZ NOT NULL,
    "KenhNhac" VARCHAR(20) DEFAULT 'PUSH',         -- PUSH, EMAIL, IN_APP
    "DaGui" BOOLEAN DEFAULT FALSE,
    "GuiLuc" TIMESTAMPTZ,
    "NgayTao" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- 13. Bảng THONGBAO (Thông báo hệ thống & Lưu trạng thái đã đọc)
CREATE TABLE thongbao (
    "id" BIGSERIAL PRIMARY KEY,
    "NguoiDungId" BIGINT NOT NULL REFERENCES nguoidung("id") ON DELETE CASCADE,
    "CongViecId" BIGINT REFERENCES congviec("id") ON DELETE SET NULL,
    "LoaiThongBao" VARCHAR(50) DEFAULT 'reminder', -- reminder, ai, alert, success
    "TieuDe" VARCHAR(255) NOT NULL,
    "NoiDung" TEXT NOT NULL,
    "DaDoc" BOOLEAN DEFAULT FALSE,
    "DaXoa" BOOLEAN DEFAULT FALSE,
    "NgayTao" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    "NgayCapNhat" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- 14. Bảng NHATKYAI (Nhật ký xử lý tự động của Gemini API)
CREATE TABLE nhatkyai (
    "id" BIGSERIAL PRIMARY KEY,
    "NguoiDungId" BIGINT NOT NULL REFERENCES nguoidung("id") ON DELETE CASCADE,
    "LoaiHanhDong" VARCHAR(50) NOT NULL,           -- AUTO_SCHEDULE, TASK_BREAKDOWN, NATURAL_PARSING, RESCHEDULE_OVERDUE
    "CauLenhDauVao" TEXT NOT NULL,
    "PhanHoiAI" JSONB,
    "TrangThai" VARCHAR(20) DEFAULT 'SUCCESS',     -- SUCCESS, FAILED, PARTIALLY_APPLIED
    "SoToken" INT DEFAULT 0,
    "ThoiGianXuLyMs" BIGINT DEFAULT 0,
    "NgayTao" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- 15. Bảng NHATKYNANGSUAT (Báo cáo & Thống kê năng suất hằng ngày)
CREATE TABLE nhatkynangsuat (
    "id" BIGSERIAL PRIMARY KEY,
    "NguoiDungId" BIGINT NOT NULL REFERENCES nguoidung("id") ON DELETE CASCADE,
    "NgayBaoCao" DATE NOT NULL,
    "TongCongViecHoanThanh" INT DEFAULT 0,
    "TongPhutTapTrung" INT DEFAULT 0,
    "TyLeDungHan" NUMERIC(5,2) DEFAULT 0.00,
    "SoCongViecQuaHan" INT DEFAULT 0,
    "NhanXetAI" TEXT,                              -- Đánh giá nhận xét tự động từ Gemini
    "NgayTao" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_nhatkynangsuat_ngaybaocao UNIQUE ("NguoiDungId", "NgayBaoCao")
);

-- 16. Bảng NHATKYTHOIQUEN (Nhật ký theo dõi thói quen hằng ngày)
CREATE TABLE nhatkythoiquen (
    "id" BIGSERIAL PRIMARY KEY,
    "NguoiDungId" BIGINT NOT NULL REFERENCES nguoidung("id") ON DELETE CASCADE,
    "CongViecId" BIGINT NOT NULL REFERENCES congviec("id") ON DELETE CASCADE,
    "NgayGhiNhan" DATE NOT NULL,
    "TrangThai" VARCHAR(20) DEFAULT 'COMPLETED', -- COMPLETED, SKIPPED
    "GhiChu" TEXT,
    "NgayTao" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_nhatkythoiquen_task_date UNIQUE ("CongViecId", "NgayGhiNhan")
);

-- 17. Bảng XACTHUCOTP (Xác thực mã OTP gửi qua Gmail đặt lại mật khẩu / xác thực email)
CREATE TABLE xacthucotp (
    "id" BIGSERIAL PRIMARY KEY,
    "Email" VARCHAR(120) NOT NULL,
    "MaOtp" VARCHAR(10) NOT NULL,
    "LoaiOtp" VARCHAR(30) DEFAULT 'FORGOT_PASSWORD', -- FORGOT_PASSWORD, VERIFY_EMAIL
    "HetHanLuc" TIMESTAMPTZ NOT NULL,
    "DaSuDung" BOOLEAN DEFAULT FALSE,
    "SoLanThu" INT DEFAULT 0,
    "NgayTao" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- 18. Bảng KHUNGGIO (Cấu hình khung giờ cố định cá nhân kèm ghi chú để AI nhận diện lịch)
CREATE TABLE khunggio (
    "id" BIGSERIAL PRIMARY KEY,
    "NguoiDungId" BIGINT NOT NULL REFERENCES nguoidung("id") ON DELETE CASCADE,
    "TenKhungGio" VARCHAR(100) NOT NULL,           -- Tiết 1, Tiết 2, Ca sáng...
    "SoThuTu" INT NOT NULL,                        -- 1, 2, 3...
    "GioBatDau" TIME NOT NULL,                     -- 07:30:00
    "GioKetThuc" TIME NOT NULL,                    -- 08:20:00
    "GhiChu" VARCHAR(255),                         -- vd: Đi học - tiết 2 (AI đọc cột này để xác định khung giờ cho lịch)
    "LoaiKhungGio" VARCHAR(50) DEFAULT 'HOC_TAP',  -- HOC_TAP, CONG_VIEC, SINH_HOAT
    "KichHoat" BOOLEAN DEFAULT TRUE,
    "NgayTao" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    "NgayCapNhat" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_khunggio_nguoidung_sothutu UNIQUE ("NguoiDungId", "SoThuTu")
);

-- 19. Bảng LICHSUDIADIEM (Lịch sử & tần suất địa điểm người dùng hay đến để gợi ý thông minh)
CREATE TABLE lichsudiadiem (
    "id" BIGSERIAL PRIMARY KEY,
    "NguoiDungId" BIGINT NOT NULL REFERENCES nguoidung("id") ON DELETE CASCADE,
    "LoaiHoatDong" VARCHAR(80) NOT NULL,            -- Nhóm hoạt động chuẩn hóa (VD: bida, quán cà phê, quán ăn...)
    "TenDiaDiem" VARCHAR(255) NOT NULL,             -- Tên địa điểm
    "DiaChi" VARCHAR(500),                          -- Địa chỉ cụ thể
    "PlaceId" VARCHAR(150),                         -- Google Maps Place ID
    "Cid" VARCHAR(80),                              -- Google Maps CID
    "ViDo" DOUBLE PRECISION,                        -- Vĩ độ địa điểm
    "KinhDo" DOUBLE PRECISION,                      -- Kinh độ địa điểm
    "DanhGiaSao" DOUBLE PRECISION,                  -- Điểm đánh giá sao trên Google Maps
    "SoLuotDanhGia" INT,                            -- Số lượt đánh giá
    "LinkBanDo" VARCHAR(500),                       -- Link Google Maps trực tiếp
    "SoLanChon" INT NOT NULL DEFAULT 1,             -- Tần suất người dùng đã chọn / thêm vào ghi chú
    "LanCuoiChon" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    "NgayTao" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    "NgayCapNhat" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_lichsudiadiem_nguoidung_hoatdong ON lichsudiadiem("NguoiDungId", "LoaiHoatDong");

-- ==============================================================================
-- INDEXES TỐI ƯU HÓA HIỆU NĂNG TRUY VẤN
-- ==============================================================================
CREATE INDEX idx_congviec_nguoidung_trangthai ON congviec("NguoiDungId", "TrangThai");
CREATE INDEX idx_congviec_nguoidung_hanchot ON congviec("NguoiDungId", "HanChot");
CREATE INDEX idx_congviec_danhmuc ON congviec("DanhMucId");
CREATE INDEX idx_khoithoigian_nguoidung_thoigian ON khoithoigian("NguoiDungId", "ThoiGianBatDau", "ThoiGianKetThuc");
CREATE INDEX idx_phientaptrung_nguoidung_batdau ON phientaptrung("NguoiDungId", "ThoiGianBatDau");
CREATE INDEX idx_nhacnho_dagui ON nhacnho("ThoiGianNhac") WHERE "DaGui" = FALSE;
CREATE INDEX idx_thongbao_nguoidung_dadoc ON thongbao("NguoiDungId", "DaDoc");
CREATE INDEX idx_nhatkythoiquen_nguoidung ON nhatkythoiquen("NguoiDungId");
CREATE INDEX idx_nhatkythoiquen_congviec ON nhatkythoiquen("CongViecId");
CREATE INDEX idx_xacthucotp_email_loai ON xacthucotp("Email", "LoaiOtp");
CREATE INDEX idx_khunggio_nguoidung ON khunggio("NguoiDungId", "SoThuTu");

-- ==============================================================================
-- DỮ LIỆU MẪU BAN ĐẦU (SEED DATA)
-- ==============================================================================
INSERT INTO vaitro ("id", "TenVaiTro", "MoTa") VALUES 
(1, 'ROLE_USER', 'Người dùng cá nhân tiêu chuẩn'),
(2, 'ROLE_ADMIN', 'Quản trị viên hệ thống')
ON CONFLICT ("id") DO NOTHING;

-- Mật khẩu mặc định: '1' cho admin@gmail.com và 'password123' cho demo
INSERT INTO nguoidung ("id", "Email", "MatKhau", "HoVaTen", "NguonXacThuc", "KichHoat", "XacThucEmail") VALUES 
(1, 'admin@gmail.com', '$2a$10$WzW1762U0K/uV5FmIomQge4qU27eP6X00D7qB9kC7q0cK8p9z0S2e', 'Minh Anh', 'LOCAL', TRUE, TRUE),
(2, 'demo@smarttask.ai', '$2a$10$7R3vP1X75lKqM8fF85F80eYlS9sXoUjH7tCq6rV4v9Q8k2p8z0S2e', 'Người Dùng Demo', 'LOCAL', TRUE, TRUE)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO vaitronguoidung ("NguoiDungId", "VaiTroId") VALUES 
(1, 2),
(2, 1)
ON CONFLICT DO NOTHING;

INSERT INTO caidatnguoidung ("id", "NguoiDungId", "GioBatDauLamViec", "GioKetThucLamViec", "NgayLamViec", "ThoiGianDemPhut", "ThoiGianHieuSuatCao") VALUES 
(1, 1, '08:00:00', '18:00:00', 'MON,TUE,WED,THU,FRI', 15, 'MORNING')
ON CONFLICT ("id") DO NOTHING;

-- Khởi tạo không gian làm việc
INSERT INTO khonggianlamviec ("id", "NguoiDungId", "TenKhongGian", "MacDinh") VALUES
(1, 1, 'Không gian cá nhân', TRUE),
(2, 1, 'Đồ án Tốt nghiệp SmartTask', FALSE),
(3, 1, 'Học tập & Nghiên cứu', FALSE)
ON CONFLICT ("id") DO NOTHING;

-- Khởi tạo danh mục thuộc workspace 1 (Không gian cá nhân)
INSERT INTO danhmuc ("id", "NguoiDungId", "KhongGianId", "TenDanhMuc", "MaMau", "TenBieuTuong", "MacDinh") VALUES 
(1, 1, 1, 'Học tập', '#3B82F6', 'GraduationCap', TRUE),
(2, 1, 1, 'Công việc', '#8B5CF6', 'Briefcase', FALSE),
(3, 1, 1, 'Sức khỏe', '#10B981', 'Heart', FALSE),
(4, 1, 1, 'Giải trí', '#F59E0B', 'Smile', FALSE)
ON CONFLICT ("id") DO NOTHING;

-- Thông báo được tự động tạo và lưu vào bảng thongbao bởi Thuật toán Quyết định Thông minh (NotificationDecisionService)


-- ============================================================================
-- BỔ SUNG KHÔNG GIAN LÀM VIỆC & LỊCH TRÌNH NHÓM (KIỂU JIRA)
-- ============================================================================
ALTER TABLE khonggianlamviec
    ADD COLUMN IF NOT EXISTS "LoaiKhongGian" VARCHAR(20) NOT NULL DEFAULT 'PERSONAL',
    ADD COLUMN IF NOT EXISTS "MaDuAn" VARCHAR(16),
    ADD COLUMN IF NOT EXISTS "MoTa" TEXT,
    ADD COLUMN IF NOT EXISTS "ChoPhepAi" BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS thanhviennhom (
    "id" BIGSERIAL PRIMARY KEY,
    "KhongGianId" BIGINT NOT NULL REFERENCES khonggianlamviec("id") ON DELETE CASCADE,
    "NguoiDungId" BIGINT NOT NULL REFERENCES nguoidung("id") ON DELETE CASCADE,
    "VaiTro" VARCHAR(20) NOT NULL DEFAULT 'MEMBER',
    "NgayThamGia" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_thanhviennhom_kg_nd UNIQUE ("KhongGianId", "NguoiDungId")
);
CREATE INDEX IF NOT EXISTS idx_thanhviennhom_nguoidung ON thanhviennhom("NguoiDungId");
CREATE INDEX IF NOT EXISTS idx_thanhviennhom_khonggian ON thanhviennhom("KhongGianId");

ALTER TABLE congviec
    ADD COLUMN IF NOT EXISTS "NguoiDuocGiaoId" BIGINT REFERENCES nguoidung("id") ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS "MaCongViec" VARCHAR(24),
    ADD COLUMN IF NOT EXISTS "LoaiCongViec" VARCHAR(20) DEFAULT 'TASK',
    ADD COLUMN IF NOT EXISTS "TrangThaiNhom" VARCHAR(24),
    ADD COLUMN IF NOT EXISTS "DiemUocLuong" INT;

CREATE INDEX IF NOT EXISTS idx_congviec_khonggian_trangthainhom
    ON congviec("KhongGianId", "TrangThaiNhom");
CREATE INDEX IF NOT EXISTS idx_congviec_nguoiduocgiao
    ON congviec("NguoiDuocGiaoId");

ALTER TABLE khonggianlamviec
    ADD COLUMN IF NOT EXISTS "MaMoi" VARCHAR(32) UNIQUE,
    ADD COLUMN IF NOT EXISTS "VaiTroMoiMacDinh" VARCHAR(20) NOT NULL DEFAULT 'MEMBER';

ALTER TABLE congviec
    ADD COLUMN IF NOT EXISTS "MaChiaSe" VARCHAR(32) UNIQUE,
    ADD COLUMN IF NOT EXISTS "QuyenChiaSeLink" VARCHAR(20) NOT NULL DEFAULT 'VIEWER';

CREATE TABLE IF NOT EXISTS chiaselich (
    "id" BIGSERIAL PRIMARY KEY,
    "CongViecId" BIGINT NOT NULL REFERENCES congviec("id") ON DELETE CASCADE,
    "NguoiMoiId" BIGINT NOT NULL REFERENCES nguoidung("id") ON DELETE CASCADE,
    "NguoiDuocMoiId" BIGINT NOT NULL REFERENCES nguoidung("id") ON DELETE CASCADE,
    "Quyen" VARCHAR(20) NOT NULL DEFAULT 'VIEWER',
    "TrangThai" VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    "LoiNhan" VARCHAR(255),
    "NgayTao" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    "NgayCapNhat" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_chiaselich_congviec_nguoi UNIQUE ("CongViecId", "NguoiDuocMoiId")
);
CREATE INDEX IF NOT EXISTS idx_chiaselich_nguoiduocmoi ON chiaselich("NguoiDuocMoiId", "TrangThai");
CREATE INDEX IF NOT EXISTS idx_chiaselich_congviec ON chiaselich("CongViecId");

-- ============================================================================
-- BỔ SUNG CHỨC NĂNG GHI CHÚ VĂN BẢN ĐỊNH DẠNG (RICH-TEXT NOTES)
-- ============================================================================
CREATE TABLE IF NOT EXISTS ghichu (
    "id" BIGSERIAL PRIMARY KEY,
    "NguoiDungId" BIGINT NOT NULL REFERENCES nguoidung("id") ON DELETE CASCADE,
    "KhongGianId" BIGINT REFERENCES khonggianlamviec("id") ON DELETE SET NULL,
    "TieuDe" VARCHAR(200) NOT NULL DEFAULT 'Ghi chú mới',
    "NoiDungHtml" TEXT NOT NULL DEFAULT '',
    "NoiDungThuan" TEXT NOT NULL DEFAULT '',
    "FontChu" VARCHAR(80) NOT NULL DEFAULT 'Inter',
    "CoChu" INT NOT NULL DEFAULT 15,
    "MauNhan" VARCHAR(20),
    "Ghim" BOOLEAN NOT NULL DEFAULT FALSE,
    "KhoaRiengTu" BOOLEAN NOT NULL DEFAULT FALSE,
    "ThuTu" INT NOT NULL DEFAULT 0,
    "DaXoa" BOOLEAN NOT NULL DEFAULT FALSE,
    "NgayTao" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "NgayCapNhat" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_ghichu_nguoidung_capnhat
    ON ghichu("NguoiDungId", "DaXoa", "Ghim" DESC, "NgayCapNhat" DESC);
CREATE INDEX IF NOT EXISTS idx_ghichu_khonggian
    ON ghichu("NguoiDungId", "KhongGianId");

-- ============================================================================
-- BỔ SUNG QUẢN TRỊ HỆ THỐNG (NHẬT KÝ HOẠT ĐỘNG & CÀI ĐẶT HỆ THỐNG)
-- ============================================================================
CREATE TABLE IF NOT EXISTS nhatkyhoatdong (
    "id" BIGSERIAL PRIMARY KEY,
    "NguoiDungId" BIGINT REFERENCES nguoidung("id") ON DELETE SET NULL,
    "EmailNguoiDung" VARCHAR(120),
    "VaiTroThucHien" VARCHAR(30) DEFAULT 'USER',
    "LoaiHanhDong" VARCHAR(60) NOT NULL,
    "PhanHe" VARCHAR(40) NOT NULL,
    "PhuongThuc" VARCHAR(10),
    "DuongDan" VARCHAR(255),
    "MoTa" TEXT NOT NULL,
    "TrangThai" VARCHAR(20) NOT NULL DEFAULT 'SUCCESS',
    "DiaChiIp" VARCHAR(64),
    "ThietBi" VARCHAR(180),
    "ChiTietJson" JSONB,
    "NgayTao" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_nhatkyhoatdong_ngaytao
    ON nhatkyhoatdong("NgayTao" DESC);
CREATE INDEX IF NOT EXISTS idx_nhatkyhoatdong_phanhe_trangthai
    ON nhatkyhoatdong("PhanHe", "TrangThai", "NgayTao" DESC);
CREATE INDEX IF NOT EXISTS idx_nhatkyhoatdong_nguoidung
    ON nhatkyhoatdong("NguoiDungId", "NgayTao" DESC);

CREATE TABLE IF NOT EXISTS caidathethong (
    "id" BIGSERIAL PRIMARY KEY,
    "TenHeThong" VARCHAR(100) NOT NULL DEFAULT 'SmartTask AI',
    "CheDoBaoTri" BOOLEAN NOT NULL DEFAULT FALSE,
    "ThongBaoBaoTri" VARCHAR(500) DEFAULT 'Hệ thống đang được bảo trì định kỳ. Vui lòng quay lại sau ít phút.',
    "ThongBaoToanHeThong" VARCHAR(500) DEFAULT '',
    "ChoPhepDangKy" BOOLEAN NOT NULL DEFAULT TRUE,
    "ChoPhepDangNhapGoogle" BOOLEAN NOT NULL DEFAULT TRUE,
    "YeuCauXacThucEmail" BOOLEAN NOT NULL DEFAULT TRUE,
    "DungLuongUploadToiDaMb" INT NOT NULL DEFAULT 50,
    "LuuNhatKyHoatDongNgay" INT NOT NULL DEFAULT 90,
    "BatTinhNangAi" BOOLEAN NOT NULL DEFAULT TRUE,
    "GioiHanAiMoiNgay" INT NOT NULL DEFAULT 100,
    "ChoPhepGroqFallback" BOOLEAN NOT NULL DEFAULT TRUE,
    "GioiHanRpmAi" INT NOT NULL DEFAULT 15,
    "BatEmailHeThong" BOOLEAN NOT NULL DEFAULT TRUE,
    "BatThongBaoTuDong" BOOLEAN NOT NULL DEFAULT TRUE,
    "SoPhienToiDaMoiUser" INT NOT NULL DEFAULT 10,
    "NguoiCapNhatId" BIGINT REFERENCES nguoidung("id") ON DELETE SET NULL,
    "NgayTao" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "NgayCapNhat" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
