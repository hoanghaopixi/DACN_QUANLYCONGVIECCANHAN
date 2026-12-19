package com.taskmanager.config;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.CommandLineRunner;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Slf4j
@Component
@Order(1)
@RequiredArgsConstructor
public class DatabaseTableInitializer implements CommandLineRunner {

    private final JdbcTemplate jdbcTemplate;

    @Override
    public void run(String... args) {
        try {
            log.info("Dang kiem tra va khoi tao cau truc bang 'khunggio' neu chua ton tai...");
            String createTableSql = """
                        CREATE TABLE IF NOT EXISTS khunggio (
                            "id" BIGSERIAL PRIMARY KEY,
                            "NguoiDungId" BIGINT NOT NULL REFERENCES nguoidung("id") ON DELETE CASCADE,
                            "TenKhungGio" VARCHAR(100) NOT NULL,
                            "SoThuTu" INT NOT NULL,
                            "GioBatDau" TIME NOT NULL,
                            "GioKetThuc" TIME NOT NULL,
                            "GhiChu" VARCHAR(255),
                            "LoaiKhungGio" VARCHAR(50) DEFAULT 'HOC_TAP',
                            "KichHoat" BOOLEAN DEFAULT TRUE,
                            "NgayTao" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
                            "NgayCapNhat" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
                            CONSTRAINT uq_khunggio_nguoidung_sothutu UNIQUE ("NguoiDungId", "SoThuTu")
                        );
                        CREATE INDEX IF NOT EXISTS idx_khunggio_nguoidung ON khunggio("NguoiDungId", "SoThuTu");

                        -- Xóa bảng cũ khunggiotiet nếu còn tồn tại
                        DROP TABLE IF EXISTS khunggiotiet CASCADE;
                    """;
            jdbcTemplate.execute(createTableSql);
            log.info("Khoi tao cau truc bang 'khunggio' thanh cong!");

            // Bổ sung các cột lưu trữ địa điểm & quyền định vị người dùng (tuân thủ
            // PascalCase tiếng Việt)
            String alterLocationColumnsSql = """
                        ALTER TABLE congviec
                            ADD COLUMN IF NOT EXISTS "DiaDiem" VARCHAR(255),
                            ADD COLUMN IF NOT EXISTS "ViDo" DOUBLE PRECISION,
                            ADD COLUMN IF NOT EXISTS "KinhDo" DOUBLE PRECISION,
                            ADD COLUMN IF NOT EXISTS "LinkBanDo" VARCHAR(500),
                            ADD COLUMN IF NOT EXISTS "GoiYDiaDiem" BOOLEAN DEFAULT FALSE;

                        ALTER TABLE khoithoigian
                            ADD COLUMN IF NOT EXISTS "DiaDiem" VARCHAR(255),
                            ADD COLUMN IF NOT EXISTS "ViDo" DOUBLE PRECISION,
                            ADD COLUMN IF NOT EXISTS "KinhDo" DOUBLE PRECISION,
                            ADD COLUMN IF NOT EXISTS "LinkBanDo" VARCHAR(500),
                            ADD COLUMN IF NOT EXISTS "GoiYDiaDiem" BOOLEAN DEFAULT FALSE;

                        ALTER TABLE caidatnguoidung
                            ADD COLUMN IF NOT EXISTS "ChoPhepViTri" BOOLEAN DEFAULT FALSE,
                            ADD COLUMN IF NOT EXISTS "ViDoHienTai" DOUBLE PRECISION,
                            ADD COLUMN IF NOT EXISTS "KinhDoHienTai" DOUBLE PRECISION,
                            ADD COLUMN IF NOT EXISTS "TenKhuVuc" VARCHAR(255),
                            ADD COLUMN IF NOT EXISTS "GioGuiEmailTomTat" TIME DEFAULT '07:30:00',
                            ADD COLUMN IF NOT EXISTS "NgayGuiEmailTomTatGanNhat" DATE;

                        ALTER TABLE nguoidung
                            ADD COLUMN IF NOT EXISTS "XacThucEmail" BOOLEAN DEFAULT FALSE;

                        CREATE TABLE IF NOT EXISTS lichsudiadiem (
                            "id" BIGSERIAL PRIMARY KEY,
                            "NguoiDungId" BIGINT NOT NULL REFERENCES nguoidung("id") ON DELETE CASCADE,
                            "LoaiHoatDong" VARCHAR(80) NOT NULL,
                            "TenDiaDiem" VARCHAR(255) NOT NULL,
                            "DiaChi" VARCHAR(500),
                            "PlaceId" VARCHAR(150),
                            "Cid" VARCHAR(80),
                            "ViDo" DOUBLE PRECISION,
                            "KinhDo" DOUBLE PRECISION,
                            "DanhGiaSao" DOUBLE PRECISION,
                            "SoLuotDanhGia" INT,
                            "LinkBanDo" VARCHAR(500),
                            "SoLanChon" INT NOT NULL DEFAULT 1,
                            "LanCuoiChon" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
                            "NgayTao" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
                            "NgayCapNhat" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
                        );
                        CREATE INDEX IF NOT EXISTS idx_lichsudiadiem_nguoidung_hoatdong
                            ON lichsudiadiem("NguoiDungId", "LoaiHoatDong");
                    """;
            jdbcTemplate.execute(alterLocationColumnsSql);
            log.info("Da dong bo cac cot dia diem & bang 'lichsudiadiem' thanh cong.");

            // Bổ sung cấu trúc Không gian làm việc Nhóm (kiểu Jira) — gọn nhẹ, đúng chuẩn
            // PascalCase
            String teamWorkspaceSql = """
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

                        ALTER TABLE khonggianlamviec ADD COLUMN IF NOT EXISTS "MaMoi" VARCHAR(32) UNIQUE;
                        ALTER TABLE khonggianlamviec ADD COLUMN IF NOT EXISTS "VaiTroMoiMacDinh" VARCHAR(20) NOT NULL DEFAULT 'MEMBER';

                        ALTER TABLE congviec ADD COLUMN IF NOT EXISTS "MaChiaSe" VARCHAR(32) UNIQUE;
                        ALTER TABLE congviec ADD COLUMN IF NOT EXISTS "QuyenChiaSeLink" VARCHAR(20) NOT NULL DEFAULT 'VIEWER';
                        DROP TABLE IF EXISTS binhluancv CASCADE;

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

                        CREATE TABLE IF NOT EXISTS phiendangnhap (
                            "id" BIGSERIAL PRIMARY KEY,
                            "NguoiDungId" BIGINT NOT NULL REFERENCES nguoidung("id") ON DELETE CASCADE,
                            "MaPhien" VARCHAR(64) NOT NULL UNIQUE,
                            "TenThietBi" VARCHAR(120),
                            "LoaiThietBi" VARCHAR(20) NOT NULL DEFAULT 'DESKTOP',
                            "TrinhDuyet" VARCHAR(60),
                            "HeDieuHanh" VARCHAR(60),
                            "DiaChiIp" VARCHAR(64),
                            "KhuVuc" VARCHAR(120),
                            "ThuHoi" BOOLEAN NOT NULL DEFAULT FALSE,
                            "LanHoatDongCuoi" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
                            "NgayTao" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
                        );
                        CREATE INDEX IF NOT EXISTS idx_phiendangnhap_nguoidung
                            ON phiendangnhap("NguoiDungId", "ThuHoi", "LanHoatDongCuoi" DESC);
                    """;
            jdbcTemplate.execute(teamWorkspaceSql);
            log.info("Da dong bo cau truc Khong gian Nhom, 'thanhviennhom' & 'chiaselich' thanh cong.");

            String notesSql = """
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
                    """;
            jdbcTemplate.execute(notesSql);
            log.info("Da dong bo cau truc bang 'ghichu' thanh cong.");

            String adminTablesSql = """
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

                        INSERT INTO caidathethong (
                            "id", "TenHeThong", "CheDoBaoTri", "ThongBaoBaoTri", "ThongBaoToanHeThong",
                            "ChoPhepDangKy", "ChoPhepDangNhapGoogle", "YeuCauXacThucEmail",
                            "DungLuongUploadToiDaMb", "LuuNhatKyHoatDongNgay", "BatTinhNangAi",
                            "GioiHanAiMoiNgay", "ChoPhepGroqFallback", "GioiHanRpmAi",
                            "BatEmailHeThong", "BatThongBaoTuDong", "SoPhienToiDaMoiUser"
                        )
                        SELECT
                            1, 'SmartTask AI', FALSE,
                            'Hệ thống đang được bảo trì định kỳ. Vui lòng quay lại sau ít phút.',
                            '', TRUE, TRUE, TRUE, 50, 90, TRUE, 100, TRUE, 15, TRUE, TRUE, 10
                        WHERE NOT EXISTS (SELECT 1 FROM caidathethong);
                    """;
            jdbcTemplate.execute(adminTablesSql);
            log.info("Da dong bo cau truc bang 'nhatkyhoatdong' & 'caidathethong' thanh cong.");
        } catch (Exception e) {
            log.error("Khong the khoi tao/cap nhat cau truc bang CSDL: {}", e.getMessage(), e);
        }
    }
}
