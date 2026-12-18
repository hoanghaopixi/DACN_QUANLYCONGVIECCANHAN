package com.taskmanager.controller;

import com.taskmanager.service.SystemDatabaseService;
import com.taskmanager.service.SystemSettingService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/**
 * REST Controller cung cấp trạng thái công khai và thống kê bảng CSDL (/api/system).
 */
@RestController
@RequestMapping("/system")
@RequiredArgsConstructor
public class DatabaseStatsController {

    private final SystemDatabaseService systemDatabaseService;
    private final SystemSettingService systemSettingService;

    @GetMapping("/public-status")
    public Map<String, Object> getPublicStatus() {
        return systemSettingService.getPublicStatus();
    }

    @GetMapping("/table-stats")
    public Map<String, Object> getTableStats() {
        return systemDatabaseService.getPublicTableRowStats();
    }
}
