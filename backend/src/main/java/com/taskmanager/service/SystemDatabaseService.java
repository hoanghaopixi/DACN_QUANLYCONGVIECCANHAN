package com.taskmanager.service;

import com.taskmanager.security.SqlInjectionSecurityGuard;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Dịch vụ kỹ thuật truy xuất thống kê bảng cơ sở dữ liệu PostgreSQL.
 * Áp dụng xác thực định danh SQL nghiêm ngặt qua SqlInjectionSecurityGuard trước khi thực thi truy vấn.
 */
@Service
@RequiredArgsConstructor
public class SystemDatabaseService {

    private final JdbcTemplate jdbcTemplate;

    @Transactional(readOnly = true)
    public Map<String, Object> getPublicTableRowStats() {
        List<String> tables = jdbcTemplate.queryForList(
                "SELECT table_name FROM information_schema.tables " +
                "WHERE table_schema = 'public' AND table_type = 'BASE TABLE' " +
                "ORDER BY table_name",
                String.class
        );

        Map<String, Long> rowCountByTable = new LinkedHashMap<>(tables.size() * 2);
        for (String table : tables) {
            try {
                // Xác thực định danh bảng theo chuẩn PostgreSQL trước khi bọc dấu ngoặc kép (chống SQLi tầng 2)
                String safeQuotedIdentifier = SqlInjectionSecurityGuard.quoteSafeSqlIdentifier(table);
                Long count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM " + safeQuotedIdentifier, Long.class);
                rowCountByTable.put(table, count != null ? count : 0L);
            } catch (Exception ex) {
                rowCountByTable.put(table, -1L);
            }
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("totalTables", tables.size());
        result.put("tables", rowCountByTable);
        return result;
    }
}
