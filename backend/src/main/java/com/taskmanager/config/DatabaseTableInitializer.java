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
            log.info("Đang kiểm tra và khởi tạo cấu trúc bảng 'khunggio' nếu chưa tồn tại...");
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
            log.info("Khởi tạo cấu trúc bảng 'khunggio' thành công!");
        } catch (Exception e) {
            log.error("Không thể khởi tạo bảng 'khunggio': {}", e.getMessage(), e);
        }
    }
}
