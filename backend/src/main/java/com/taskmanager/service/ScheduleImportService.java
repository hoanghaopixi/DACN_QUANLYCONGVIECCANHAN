package com.taskmanager.service;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import com.taskmanager.client.gemini.GeminiApiClient;
import com.taskmanager.dto.ScheduleImportDto;
import com.taskmanager.dto.TaskDto;
import com.taskmanager.entity.CaiDatNguoiDung;
import com.taskmanager.entity.CongViec;
import com.taskmanager.entity.KhoiThoiGian;
import com.taskmanager.entity.KhongGianLamViec;
import com.taskmanager.repository.TaskRepository;
import com.taskmanager.repository.TimeBlockRepository;
import com.taskmanager.repository.UserPreferenceRepository;
import com.taskmanager.repository.WorkspaceRepository;
import com.taskmanager.util.RequestLanguageResolver;
import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.ss.usermodel.FormulaEvaluator;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.ss.usermodel.WorkbookFactory;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.io.ByteArrayInputStream;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

@Service
public class ScheduleImportService {
    private static final long MAX_BYTES = 10L * 1024 * 1024;
    private static final ZoneId VN = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final int MAX_EVENTS = 100;
    private static final int MAX_EXTRACTED_CHARS = 100_000;
    private static final int MAX_FILES = 5;
    private static final long MAX_TOTAL_BYTES = 20L * 1024 * 1024;

    private final GeminiApiClient gemini;
    private final TimeBlockRepository timeBlocks;
    private final WorkspaceRepository workspaces;
    private final TaskService tasks;
    private final JsonMapper mapper;
    private final KhungGioService khungGioService;
    private final AiMemoryService aiMemoryService;
    private final UserPreferenceRepository userPreferences;
    private final TaskRepository taskRepository;

    @Autowired
    public ScheduleImportService(GeminiApiClient gemini, TimeBlockRepository timeBlocks, WorkspaceRepository workspaces,
                                 TaskService tasks, JsonMapper mapper, KhungGioService khungGioService,
                                 AiMemoryService aiMemoryService, UserPreferenceRepository userPreferences,
                                 TaskRepository taskRepository) {
        this.gemini = gemini;
        this.timeBlocks = timeBlocks;
        this.workspaces = workspaces;
        this.tasks = tasks;
        this.mapper = mapper;
        this.khungGioService = khungGioService;
        this.aiMemoryService = aiMemoryService;
        this.userPreferences = userPreferences;
        this.taskRepository = taskRepository;
    }

    public ScheduleImportService(GeminiApiClient gemini, TimeBlockRepository timeBlocks, WorkspaceRepository workspaces,
                                 TaskService tasks, JsonMapper mapper, KhungGioService khungGioService,
                                 AiMemoryService aiMemoryService) {
        this(gemini, timeBlocks, workspaces, tasks, mapper, khungGioService, aiMemoryService, null, null);
    }

    // Overloaded constructor for backwards compatibility and easy testing
    public ScheduleImportService(GeminiApiClient gemini, TimeBlockRepository timeBlocks, WorkspaceRepository workspaces,
                                 TaskService tasks, JsonMapper mapper) {
        this(gemini, timeBlocks, workspaces, tasks, mapper, null, null, null, null);
    }

    public ScheduleImportDto.Preview preview(Long userId, List<MultipartFile> files) {
        return preview(userId, files, null);
    }

    public ScheduleImportDto.Preview preview(Long userId, List<MultipartFile> files, String userPrompt) {
        if (userId == null) throw new IllegalArgumentException("Phiên đăng nhập không hợp lệ.");
        if (userPrompt != null && userPrompt.trim().length() > 4000) {
            throw new IllegalArgumentException("Ghi chú bổ sung không được vượt quá 4.000 ký tự.");
        }
        CaiDatNguoiDung pref = userPreferences != null ? userPreferences.findByUserId(userId).orElse(null) : null;
        boolean isEnglish = RequestLanguageResolver.resolveIsEnglish(null, pref);
        if (files == null || files.isEmpty()) throw new IllegalArgumentException("Vui lòng chọn hoặc dán ảnh thời khóa biểu.");
        if (!gemini.isConfigured()) {
            throw new IllegalArgumentException("Trợ lý AI hiện chưa sẵn sàng. Vui lòng thử lại sau ít phút.");
        }
        if (files.size() > MAX_FILES) throw new IllegalArgumentException("Mỗi lần chỉ nhận tối đa 5 tệp.");
        if (files.stream().anyMatch(file -> file == null || file.isEmpty()))
            throw new IllegalArgumentException("Có tệp đính kèm bị trống.");
        long totalBytes = files.stream().mapToLong(MultipartFile::getSize).sum();
        if (totalBytes > MAX_TOTAL_BYTES) throw new IllegalArgumentException("Tổng dung lượng tệp không được vượt quá 20 MB.");
        if (files.stream().anyMatch(file -> file.getSize() > MAX_BYTES))
            throw new IllegalArgumentException("Mỗi tệp không được vượt quá 10 MB.");

        List<String> filenames = files.stream().map(file -> file.getOriginalFilename() == null ? "thoi-khoa-bieu" : file.getOriginalFilename()).toList();
        String sourceName = String.join(", ", filenames);
        long startMs = System.currentTimeMillis();
        try {
            String prompt;
            List<GeminiApiClient.ImageAttachment> images = new ArrayList<>();
            boolean allImages = files.stream().allMatch(this::isImageFile);

            String timeSlotsConfig = (khungGioService != null)
                    ? khungGioService.getFormattedKhungGioForAiPrompt(userId)
                    : "";

            String timeSlotGuideline = "";
            if (timeSlotsConfig != null && !timeSlotsConfig.isBlank()) {
                timeSlotGuideline = "\n\nCẤU HÌNH KHUNG GIỜ CỐ ĐỊNH (KhungGio) CỦA NGƯỜI DÙNG:\n" + timeSlotsConfig
                        + "\nQUY TẮC BẮT BUỘC KHI XÁC ĐỊNH GIỜ CHO LỊCH/TIẾT HỌC:\n"
                        + "1. Cột 'Ghi chú' và 'Tên' trong bảng khung giờ mô tả mục đích sử dụng (Ví dụ: 'Đi học - tiết 2', 'Đi học - tiết 1-5', 'Học chính khóa',...).\n"
                        + "2. Hãy đọc thời khóa biểu/tài liệu, nếu thấy ghi số tiết (vd: 'Tiết 2', 'Tiết 1-3', 'Tiết 7-9') hoặc loại công việc phù hợp với 'Ghi chú', bạn PHẢI tự động lấy đúng Giờ bắt đầu và Giờ kết thúc theo khung giờ tương ứng.\n"
                        + "3. Trường hợp học nhiều tiết liên tiếp (ví dụ: 'Tiết 1-3' hoặc 'Tiết 7-9'): Giờ bắt đầu lấy theo giờ bắt đầu của tiết đầu, Giờ kết thúc lấy theo giờ kết thúc của tiết cuối.";
            }

            if (allImages) {
                if (!gemini.isGeminiConfigured()) {
                    throw new IllegalArgumentException("Tính năng đọc ảnh thời khóa biểu bằng AI hiện chưa sẵn sàng.");
                }
                for (int i = 0; i < files.size(); i++) {
                    String ext = imageExtension(files.get(i));
                    byte[] data = files.get(i).getBytes();
                    images.add(new GeminiApiClient.ImageAttachment(data, imageMime(ext, data)));
                }
                String instruction = "Hãy đọc và phân tích kỹ lưỡng nội dung trong toàn bộ ảnh/tệp đính kèm (đặc biệt chú trọng nhận diện chữ viết tay tiếng Việt, thiệp mời sự kiện, giấy hẹn và thời khóa biểu). Nếu ảnh là các trang/buổi của cùng một lịch, ghép thông tin từ tất cả ảnh; không bỏ qua trang nào."
                        + timeSlotGuideline;
                if (userPrompt != null && !userPrompt.isBlank()) {
                    instruction += "\n\nLƯU Ý VÀ QUY TẮC BỔ SUNG TRỰC TIẾP TỪ NGƯỜI DÙNG (ƯU TIÊN CAO NHẤT): \"" + userPrompt.trim() + "\". Hãy áp dụng chính xác các chỉ dẫn này khi trích xuất.";
                }
                prompt = extractionPrompt(instruction, isEnglish);
            } else {
                if (files.size() != 1) throw new IllegalArgumentException("Hãy đính kèm một tệp DOCX/XLSX/TXT hoặc các ảnh/PDF.");
                String ext = extension(filenames.get(0));
                byte[] data = files.get(0).getBytes();
                String extracted = switch (ext) {
                    case ".txt" -> decodeText(data);
                    case ".docx" -> extractDocx(data);
                    case ".xlsx" -> extractXlsx(data);
                    default -> throw new IllegalArgumentException("Chỉ nhận tệp DOCX, XLSX, TXT, PNG, JPG hoặc PDF.");
                };
                if (extracted.isBlank()) throw new IllegalArgumentException("Không tìm thấy nội dung trong tệp.");
                if (extracted.length() > MAX_EXTRACTED_CHARS) {
                    throw new IllegalArgumentException("Nội dung tệp quá dài. Hãy tách thành các tệp nhỏ hơn.");
                }
                String contentWithNote = "Nội dung đã trích xuất từ tệp " + ext + ":\n" + extracted + timeSlotGuideline;
                if (userPrompt != null && !userPrompt.isBlank()) {
                    contentWithNote += "\n\nLƯU Ý VÀ QUY TẮC BỔ SUNG TRỰC TIẾP TỪ NGƯỜI DÙNG (ƯU TIÊN CAO NHẤT): \"" + userPrompt.trim() + "\".";
                }
                prompt = extractionPrompt(contentWithNote, isEnglish);
            }

            var response = images.isEmpty()
                    ? gemini.generateScheduleImportJson(prompt)
                    : gemini.generateScheduleImportJson(prompt, images);
            if (response.isEmpty()) throw new IllegalStateException("Gemini không thể trích xuất thời khóa biểu từ tệp. Vui lòng thử lại với ảnh rõ hơn hoặc kiểm tra kết nối AI.");
            ScheduleImportDto.Preview previewResult = toPreview(response.get().text(), sourceName, userId, response.get().model(), isEnglish);
            if (aiMemoryService != null) {
                aiMemoryService.recordLog(
                        userId,
                        "IMPORT_SCHEDULE",
                        "Trích xuất lịch từ tệp: " + sourceName + (userPrompt != null && !userPrompt.isBlank() ? " | " + userPrompt.trim() : ""),
                        java.util.Map.of(
                                "sourceName", sourceName,
                                "model", String.valueOf(previewResult.modelUsed()),
                                "eventCount", previewResult.entries().size()
                        ),
                        "SUCCESS",
                        System.currentTimeMillis() - startMs
                );
            }
            return previewResult;
        } catch (IllegalArgumentException | IllegalStateException e) {
            if (aiMemoryService != null) {
                aiMemoryService.recordLog(userId, "IMPORT_SCHEDULE", "Trích xuất lịch từ tệp: " + sourceName,
                        java.util.Map.of("error", String.valueOf(e.getMessage())), "FAILED", System.currentTimeMillis() - startMs);
            }
            throw e;
        } catch (Exception e) {
            if (aiMemoryService != null) {
                aiMemoryService.recordLog(userId, "IMPORT_SCHEDULE", "Trích xuất lịch từ tệp: " + sourceName,
                        java.util.Map.of("error", e.getClass().getSimpleName()), "FAILED", System.currentTimeMillis() - startMs);
            }
            throw new IllegalArgumentException("Không thể đọc tệp này. Hãy kiểm tra định dạng và thử lại.");
        }
    }

    private String extractionPrompt(String source, boolean isEnglish) {
        String template = """
                Bạn là Siêu Trợ lý Trí tuệ Nhân tạo chuyên gia đỉnh cao về Thị giác Máy tính (Computer Vision), OCR Tiếng Việt Đa phương thức và Phân tích Trích xuất Lịch trình Lịch hẹn từ mọi nguồn hình ảnh/tài liệu thực tế.

                NHIỆM VỤ CỐT LÕI:
                Phân tích toàn diện hình ảnh hoặc nội dung tài liệu được cung cấp (bao gồm chữ viết tay, thiệp mời, giấy hẹn, thông báo, thời khóa biểu, lịch ca trực) để trích xuất thành danh sách sự kiện lịch trình chuẩn xác tuyệt đối.

                QUY TẮC BẮT BUỘC THEO TỪNG LOẠI NGUỒN TÀI LIỆU:

                1. ĐỐI VỚI THIỆP MỜI / GIẤY MỜI / THƯ HẸN (TIỆC CƯỚI, SINH NHẬT, KHÁM BỆNH, HỘI NGHỊ...):
                   - ĐẶT TIÊU ĐỀ (title) CÓ NGHĨA VÀ CHÍNH XÁC:
                     + Tuyệt đối KHÔNG đặt tiêu đề chung chung hoặc dùng các câu nghi thức xã giao như "Trân trọng kính mời", "Kính mời", "Giấy mời", "Thiệp hồng", "Thư mời tham dự".
                     + Phải xác định mục đích thực sự của sự kiện:
                       * Tiệc cưới: "Tiệc cưới Chú rể & Cô dâu" hoặc "Lễ thành hôn / Vu quy: [Tên Chú rể] & [Tên Cô dâu]".
                       * Sinh nhật / Thôi nôi: "Tiệc sinh nhật [Tên]" hoặc "Thôi nôi bé [Tên]".
                       * Khám bệnh / Tái khám: "Lịch khám / Tái khám [Tên chuyên khoa hoặc Bệnh viện]".
                       * Khai trương / Kỷ niệm: "Lễ khai trương [Tên cơ sở / công ty]".
                       * Họp phụ huynh / Hội thảo: "Họp phụ huynh lớp [Tên lớp]" hoặc "Hội thảo [Tên chủ đề]".
                   - QUY TẮC VÀNG VỀ NGÀY DƯƠNG LỊCH VÀ ÂM LỊCH:
                     + Trên thiệp mời / thiệp cưới Việt Nam thường in song song CẢ NGÀY DƯƠNG LỊCH VÀ NGÀY ÂM LỊCH (ví dụ: "Chủ Nhật ngày 15/11/2026 (Nhằm ngày 07/10 Âm lịch)").
                     + BẮT BUỘC 100%: Dùng NGÀY DƯƠNG LỊCH để tính startTime và endTime cho hệ thống. TUYỆT ĐỐI KHÔNG dùng ngày âm lịch làm mốc ISO-8601.
                     + Thông tin ngày Âm lịch (nếu có) PHẢI được ghi chú rõ ràng vào trường 'note' (Ví dụ: "Nhằm ngày 07/10 Âm lịch (Bính Ngọ)").
                   - ƯỚC TÍNH THỜI LƯỢNG KHI THIỆP CHỈ CÓ MỘT MỐC GIỜ BẮT ĐẦU:
                     + Nếu có cả giờ đón khách và giờ khai tiệc: Lấy giờ đón khách (hoặc giờ sớm hơn) làm startTime.
                     + Nếu thiệp chỉ ghi một mốc giờ bắt đầu duy nhất và không ghi giờ kết thúc (rất phổ biến):
                       * Tiệc cưới / Tiệc mừng / Sinh nhật / Gala: Ước tính thời lượng chuẩn là 2.5 giờ (150 phút).
                       * Lịch hẹn khám bệnh / Bác sĩ / Phỏng vấn: Ước tính thời lượng chuẩn là 1.5 giờ (90 phút).
                       * Hội thảo / Họp / Lễ khai trương: Ước tính thời lượng chuẩn là 2.0 giờ (120 phút).
                       * Gặp mặt / Cà phê: Ước tính 1.0 giờ (60 phút).
                   - TRÍCH XUẤT ĐỊA ĐIỂM VÀ THÔNG TIN CHI TIẾT VÀO 'note':
                     + Ghi rõ: Tên nhà hàng / Trung tâm tiệc cưới, Sảnh (Hall / Ballroom / Lầu), Địa chỉ cụ thể (Số nhà, đường, phường, quận/huyện, tỉnh/TP).
                     + Ghi chú dress code (trang phục yêu cầu), số bàn tiệc, bác sĩ phụ trách (nếu có).

                2. ĐỐI VỚI CHỮ VIẾT TAY / SỔ TAY GHI CHÉP / TO-DO LIST (HANDWRITTEN NOTES):
                   - BẢN ĐỒ GIẢI MÃ KÝ HIỆU VÀ VIẾT TẮT TIẾNG VIỆT:
                     + Thứ trong tuần: 'T2, Th2, Hai' -> Thứ Hai; 'T3' -> Thứ Ba; 'T4, Tư' -> Thứ Tư; 'T5, Năm' -> Thứ Năm; 'T6' -> Thứ Sáu; 'T7, Bảy' -> Thứ Bảy; 'CN' -> Chủ Nhật.
                     + Giờ giấc: '8h, 8g, 8h30, 8g30p, 14h, 2h chiều (=14:00), 7h tối (=19:00), 9h tối (=21:00), 6h sáng (=06:00), 12h trưa (=12:00)'.
                     + Thời lượng: '1h30, 90p, 45p, 2 tiếng, 2h' -> cộng vào startTime để ra endTime.
                     + Thuật ngữ học tập / công việc: 'P., p.' (Phòng); 'GV/ThS/TS' (Giảng viên / Bác sĩ); 'TH/Th' (Thực hành); 'LT' (Lý thuyết); 'KT/Thi' (Kiểm tra / Thi); 'B/c, bc' (Báo cáo); 'Đ/c, dc' (Địa chỉ).
                   - PHỤC HỒI CHỮ VÀ DẤU THANH THEO NGỮ CẢNH (LEXICAL RESTORATION):
                     + Chữ viết tay tiếng Việt thường bị ngoáy dấu hoặc nhạt nét. Dùng vốn từ vựng ngữ cảnh tự nhiên để khôi phục đúng từ có dấu chuẩn xác (Ví dụ: 'hop phong 302' -> 'Họp phòng 302', 'kham rang dinh ky' -> 'Khám răng định kỳ', 'nop bao cao do an' -> 'Nộp báo cáo đồ án').
                   - BỐ CỤC KHÔNG GIAN VÀ KÝ HIỆU NỐI:
                     + Nối mốc thời gian ở cột bên trái hoặc đầu dòng với nội dung việc làm ở bên phải (qua dấu '->', '=>', ':', '-', '*').
                     + Nếu một dòng hoặc công việc bị gạch ngang xuyên suốt (strikethrough / gạch xóa bỏ), hãy BỎ QUA vì người dùng đã hủy hoặc làm xong việc đó.
                   - SUY LUẬN NGÀY THÁNG CHO CHỮ VIẾT TAY:
                     + Hôm nay là {{TODAY}} (theo giờ Việt Nam +07:00).
                     + 'Mai' / 'Ngày mai': Hôm nay + 1 ngày.
                     + 'Mốt' / 'Ngày kia': Hôm nay + 2 ngày.
                     + Nếu ghi các thứ trong tuần (vd 'T5' hoặc 'Thứ 6'): Ánh xạ vào ngày của thứ đó trong tuần gần nhất (nếu thứ đó đã trôi qua trong tuần này, lấy thứ đó ở tuần kế tiếp).

                3. ĐỐI VỚI THỜI KHÓA BIỂU / BẢNG LỊCH HỌC / CA TRỰC:
                   - Đọc theo ma trận hàng x cột (Thứ 2 - Chủ Nhật, Tiết 1 - 12 hoặc Ca sáng / chiều / tối).
                   - TUÂN THỦ TUYỆT ĐỐI cấu hình KhungGio (khung giờ cố định của người dùng) nếu có bên dưới để quy đổi chính xác số tiết sang giờ bắt đầu và kết thúc.
                   - Nếu học nhiều tiết liên tiếp (vd: 'Tiết 1-3' hoặc 'Tiết 7-9'): startTime lấy giờ bắt đầu của tiết đầu, endTime lấy giờ kết thúc của tiết cuối.

                4. ĐÁNH GIÁ ĐỘ TIN CẬY (confidence score):
                   - 0.90 - 1.0: Văn bản in rõ nét, thời gian ngày tháng địa điểm hoàn toàn minh bạch.
                   - 0.80 - 0.89: Chữ viết tay dễ đọc hoặc thiệp mời chụp rõ nét.
                   - 0.65 - 0.79: Chữ viết tay ngoáy nhanh, thiệp hơi mờ hoặc phải suy luận ngữ cảnh thời gian.
                   - 0.50 - 0.64: Chữ mờ nhòe nhiều hoặc thiếu thông tin phải phỏng đoán.

                5. QUY CHUẨN ĐẦU RA JSON:
                   - Trả về DUY NHẤT một chuỗi JSON thuần túy (không bọc trong văn bản giải thích nào khác ngoài JSON):
                   {
                     "events": [
                       {
                         "title": "string (Tên sự kiện / môn học / công việc cô đọng, rõ ràng)",
                         "startTime": "ISO-8601 có offset +07:00 (ví dụ: 2026-11-23T08:00:00+07:00)",
                         "endTime": "ISO-8601 có offset +07:00 (ví dụ: 2026-11-23T10:30:00+07:00)",
                         "note": "string (Địa điểm, sảnh, địa chỉ, âm lịch, phòng học, giảng viên, dress code...)",
                         "confidence": 0.95
                       }
                     ]
                   }
                   - Múi giờ Asia/Ho_Chi_Minh (+07:00).
                   - endTime BẮT BUỘC phải sau startTime.
                   - Tối đa {{MAX_EVENTS}} mục sự kiện. Không tự bịa đặt sự kiện khi tài liệu không có thông tin.

                DỮ LIỆU ĐẦU VÀO VÀ HƯỚNG DẪN CỤ THỂ:
                {{SOURCE}}
                """;
        String base = template
                .replace("{{TODAY}}", LocalDate.now(VN).toString())
                .replace("{{MAX_EVENTS}}", String.valueOf(MAX_EVENTS))
                .replace("{{SOURCE}}", source != null ? source : "");
        if (!isEnglish) return base;
        return base + "\n\nCRITICAL OUTPUT LANGUAGE RULE (ENGLISH UI): The user's interface is in English. You may still read Vietnamese or English dates, abbreviations, and handwriting from the source, MUST KEEP proper names/course codes/locations accurate, and MUST write all extracted `title` and `note` fields in clear, natural English.";
    }

    private ScheduleImportDto.Preview toPreview(String raw, String filename, Long userId, String modelUsed, boolean isEnglish) throws Exception {
        String json = GeminiApiClient.extractJsonString(raw);
        JsonNode events = mapper.readTree(json).path("events");
        if (!events.isArray() || events.isEmpty()) {
            return new ScheduleImportDto.Preview(List.of(), filename,
                    isEnglish ? "No entries with both a date and a time were found." : "Không tìm thấy lịch đủ ngày và giờ để nhập.",
                    modelUsed);
        }
        List<ScheduleImportDto.Entry> entries = new ArrayList<>();
        int limit = Math.min(events.size(), MAX_EVENTS);
        for (int i = 0; i < limit; i++) {
            JsonNode item = events.get(i);
            try {
                String title = item.path("title").asString("").trim();
                if (title.isBlank() || title.length() > 255) continue;
                OffsetDateTime start = parseVnFlexible(item.path("startTime").asString(""));
                OffsetDateTime end = parseVnFlexible(item.path("endTime").asString(""));
                if (!end.isAfter(start) || Duration.between(start, end).toMinutes() > 1440) continue;
                List<ScheduleImportDto.Conflict> conflicts = timeBlocks.findActiveOverlaps(userId, start, end).stream()
                        .map(b -> new ScheduleImportDto.Conflict(
                                b.getId(),
                                isBlockLockedOrAiBlocked(b, userId)
                                        ? (isEnglish ? "Private schedule" : "Lịch trình riêng tư")
                                        : b.getTitle(),
                                b.getStartTime().atZoneSameInstant(VN).toOffsetDateTime().toString(),
                                b.getEndTime().atZoneSameInstant(VN).toOffsetDateTime().toString()))
                        .toList();
                String noteVal = item.path("note").asString("");
                String catType = normalizeImportCategoryType(item.path("categoryType").asString("STUDY"));
                entries.add(new ScheduleImportDto.Entry(UUID.randomUUID().toString(), title, start.toString(), end.toString(),
                    noteVal.substring(0, Math.min(2000, noteVal.length())),
                    Math.max(0, Math.min(1, item.path("confidence").asDouble(0.5))), conflicts, catType));
            } catch (RuntimeException ignored) {
                // Invalid individual rows are excluded from the preview, never silently saved.
            }
        }
        for (int i = 0; i < entries.size(); i++) {
            ScheduleImportDto.Entry current = entries.get(i);
            List<ScheduleImportDto.Conflict> allConflicts = new ArrayList<>(current.conflicts());
            OffsetDateTime currentStart = OffsetDateTime.parse(current.startTime());
            OffsetDateTime currentEnd = OffsetDateTime.parse(current.endTime());
            for (int j = 0; j < entries.size(); j++) {
                if (i == j) continue;
                ScheduleImportDto.Entry other = entries.get(j);
                OffsetDateTime otherStart = OffsetDateTime.parse(other.startTime());
                OffsetDateTime otherEnd = OffsetDateTime.parse(other.endTime());
                if (currentStart.isBefore(otherEnd) && currentEnd.isAfter(otherStart)) {
                    allConflicts.add(new ScheduleImportDto.Conflict(-(long) j - 1, other.title(), other.startTime(), other.endTime()));
                }
            }
            entries.set(i, new ScheduleImportDto.Entry(current.key(), current.title(), current.startTime(), current.endTime(),
                    current.note(), current.confidence(), allConflicts, current.categoryType()));
        }
        return new ScheduleImportDto.Preview(entries, filename,
                entries.isEmpty()
                        ? (isEnglish ? "No valid calendar entries to import." : "Không có mục lịch hợp lệ để nhập.")
                        : (isEnglish ? "Schedule extracted. Review each entry before saving." : "Đã trích xuất. Kiểm tra từng mục trước khi lưu."),
                modelUsed);
    }

    @Transactional
    public ScheduleImportDto.ApplyResult apply(Long userId, ScheduleImportDto.ApplyRequest request) {
        if (request == null || request.decisions() == null || request.decisions().size() > MAX_EVENTS)
            throw new IllegalArgumentException("Danh sách lịch cần nhập không hợp lệ.");
        KhongGianLamViec targetWorkspace = request.workspaceId() != null
                ? workspaces.findByIdAndUserId(request.workspaceId(), userId).orElse(null)
                : null;
        if (targetWorkspace == null)
            throw new IllegalArgumentException("Không gian làm việc không hợp lệ hoặc không thuộc tài khoản của bạn.");
        if (Boolean.FALSE.equals(targetWorkspace.getAiAllowed()))
            throw new IllegalArgumentException("Không gian này đang bị khóa quyền truy cập AI để bảo vệ dữ liệu riêng tư.");
        int imported = 0, skipped = 0, moved = 0;
        Set<Long> createdTaskIds = new HashSet<>();
        Set<Long> deletedTaskIds = new HashSet<>();
        for (ScheduleImportDto.Decision decision : request.decisions()) {
            if (decision == null || "SKIP".equalsIgnoreCase(decision.action())) { skipped++; continue; }
            String title = decision.title() == null ? "" : decision.title().trim();
            OffsetDateTime start = parseVn(decision.startTime()), end = parseVn(decision.endTime());
            if (title.isBlank() || title.length() > 255 || !end.isAfter(start) || Duration.between(start, end).toMinutes() > 1440)
                throw new IllegalArgumentException("Một mục lịch có dữ liệu không hợp lệ.");
            List<KhoiThoiGian> conflicts = timeBlocks.findActiveOverlaps(userId, start, end).stream()
                    .filter(b -> b.getTaskId() == null || !createdTaskIds.contains(b.getTaskId()))
                    .toList();
            String action = decision.action() == null ? "" : decision.action().toUpperCase(Locale.ROOT);
            if (!List.of("IMPORT", "SKIP", "REPLACE", "MOVE_EXISTING").contains(action))
                throw new IllegalArgumentException("Cách xử lý một mục lịch không hợp lệ.");
            if (!conflicts.isEmpty() && !List.of("REPLACE", "MOVE_EXISTING").contains(action))
                throw new IllegalArgumentException("Lịch đã bị xung đột. Hãy tải lại bản xem trước và chọn cách xử lý.");
            if ("REPLACE".equals(action)) {
                for (KhoiThoiGian conflict : conflicts) {
                    if (isBlockLockedOrAiBlocked(conflict, userId)) {
                        throw new AccessDeniedException("Không thể thay thế lịch trình đang khóa riêng tư hoặc thuộc không gian tắt AI.");
                    }
                }
                for (KhoiThoiGian conflict : conflicts) {
                    if (conflict.getTaskId() != null) {
                        if (deletedTaskIds.add(conflict.getTaskId())) {
                            tasks.deleteTask(userId, conflict.getTaskId());
                        }
                    } else {
                        timeBlocks.delete(conflict);
                    }
                }
            } else if ("MOVE_EXISTING".equals(action)) {
                for (KhoiThoiGian conflict : conflicts) {
                    if (isBlockLockedOrAiBlocked(conflict, userId)) {
                        throw new AccessDeniedException("Không thể dời lịch trình đang khóa riêng tư hoặc thuộc không gian tắt AI.");
                    }
                }
                for (KhoiThoiGian conflict : conflicts) {
                    Duration duration = Duration.between(conflict.getStartTime(), conflict.getEndTime());
                    OffsetDateTime free = findNextFree(userId, end.plusMinutes(15), duration);
                    conflict.setStartTime(free);
                    conflict.setEndTime(free.plus(duration));
                    conflict.setUpdatedAt(OffsetDateTime.now(VN));
                    timeBlocks.save(conflict);
                    moved++;
                }
            } else if (!conflicts.isEmpty()) {
                throw new IllegalArgumentException("Cách xử lý xung đột không hợp lệ.");
            }
            var created = tasks.createTask(userId, TaskDto.builder().workspaceId(request.workspaceId()).title(title)
                    .description(decision.note()).note(decision.note())
                    .categoryType(normalizeImportCategoryType(decision.categoryType())).priority("MEDIUM")
                    .status("TODO").eisenhowerQuadrant("SCHEDULE").startTime(start).endTime(end)
                    .estimatedDurationMinutes((int) Math.max(1, Duration.between(start, end).toMinutes()))
                    .isAutoScheduled(false).isLocked(false).build());
            if (created != null && created.getId() != null) {
                createdTaskIds.add(created.getId());
            }
            imported++;
        }
        return new ScheduleImportDto.ApplyResult(imported, skipped, moved);
    }

    private OffsetDateTime findNextFree(Long userId, OffsetDateTime candidate, Duration duration) {
        CaiDatNguoiDung pref = userPreferences != null ? userPreferences.findByUserId(userId).orElse(null) : null;
        LocalTime workStart = (pref != null && pref.getWorkStartTime() != null) ? pref.getWorkStartTime() : LocalTime.of(7, 0);
        LocalTime workEnd = (pref != null && pref.getWorkEndTime() != null) ? pref.getWorkEndTime() : LocalTime.of(22, 0);
        if (!workEnd.isAfter(workStart)) {
            workStart = LocalTime.of(7, 0);
            workEnd = LocalTime.of(22, 0);
        }
        int bufferMinutes = (pref != null && pref.getBufferMinutes() != null
                && pref.getBufferMinutes() >= 0 && pref.getBufferMinutes() <= 120)
                ? pref.getBufferMinutes()
                : 15;

        OffsetDateTime cursor = candidate.atZoneSameInstant(VN).toOffsetDateTime();
        for (int day = 0; day < 60; day++, cursor = cursor.plusDays(1).withHour(workStart.getHour()).withMinute(workStart.getMinute()).withSecond(0).withNano(0)) {
            if (cursor.toLocalTime().isBefore(workStart)) {
                cursor = cursor.withHour(workStart.getHour()).withMinute(workStart.getMinute()).withSecond(0).withNano(0);
            }
            OffsetDateTime dayEnd = cursor.toLocalDate().atTime(workEnd).atZone(VN).toOffsetDateTime();
            for (int guard = 0; guard < 100; guard++) {
                OffsetDateTime end = cursor.plus(duration);
                if (end.isAfter(dayEnd)) break;
                List<KhoiThoiGian> conflicts = timeBlocks.findActiveOverlaps(userId, cursor, end).stream()
                        .sorted(Comparator.comparing(KhoiThoiGian::getStartTime)).toList();
                if (conflicts.isEmpty()) return cursor;
                cursor = conflicts.get(0).getEndTime().atZoneSameInstant(VN).toOffsetDateTime().plusMinutes(bufferMinutes);
            }
        }
        throw new IllegalArgumentException("Không tìm thấy giờ trống để dời lịch cũ trong 60 ngày tới.");
    }

    private OffsetDateTime parseVn(String value) {
        if (value == null) throw new IllegalArgumentException("Thiếu ngày giờ.");
        return parseVnFlexible(value);
    }

    private OffsetDateTime parseVnFlexible(String value) {
        if (value == null || value.isBlank()) throw new IllegalArgumentException("Thiếu ngày giờ.");
        String trimmed = value.trim();
        try {
            return OffsetDateTime.parse(trimmed).atZoneSameInstant(VN).toOffsetDateTime();
        } catch (Exception ignored) {}
        try {
            return LocalDateTime.parse(trimmed).atZone(VN).toOffsetDateTime();
        } catch (Exception ignored) {}
        return Instant.parse(trimmed).atZone(VN).toOffsetDateTime();
    }

    private String normalizeImportCategoryType(String raw) {
        if (raw == null || raw.isBlank()) return "STUDY";
        String upper = raw.trim().toUpperCase(Locale.ROOT);
        if (Set.of("WORK", "STUDY", "HEALTH", "ENTERTAINMENT").contains(upper)) {
            return upper;
        }
        return "STUDY";
    }

    private boolean isBlockLockedOrAiBlocked(KhoiThoiGian block, Long userId) {
        if (block == null) return false;
        if (Boolean.TRUE.equals(block.getIsLocked())) return true;
        if (block.getTaskId() == null || taskRepository == null) return false;
        CongViec task = taskRepository.findById(block.getTaskId()).orElse(null);
        if (task == null) return false;
        if (Boolean.TRUE.equals(task.getIsLocked())) return true;
        if (task.getWorkspaceId() != null) {
            KhongGianLamViec ws = workspaces.findByIdAndUserId(task.getWorkspaceId(), userId).orElse(null);
            return ws != null && Boolean.FALSE.equals(ws.getAiAllowed());
        }
        return false;
    }

    private String extension(String name) {
        if (name == null) return "";
        String lower = name.toLowerCase(Locale.ROOT);
        int dot = lower.lastIndexOf('.');
        return dot < 0 ? "" : lower.substring(dot);
    }

    private boolean isImageExtension(String ext) {
        return ".png".equals(ext) || ".jpg".equals(ext) || ".jpeg".equals(ext) || ".webp".equals(ext) || ".pdf".equals(ext);
    }

    private boolean isImageFile(MultipartFile file) {
        String ext = extension(file.getOriginalFilename());
        String contentType = file.getContentType();
        return isImageExtension(ext)
                || (contentType != null && (contentType.toLowerCase(Locale.ROOT).startsWith("image/")
                || "application/pdf".equalsIgnoreCase(contentType)));
    }

    private String imageExtension(MultipartFile file) {
        String ext = extension(file.getOriginalFilename());
        if (isImageExtension(ext)) return ext;
        String contentType = file.getContentType();
        if (contentType != null) {
            String lower = contentType.toLowerCase(Locale.ROOT);
            if (lower.contains("pdf")) return ".pdf";
            if (lower.contains("png")) return ".png";
            if (lower.contains("jpeg") || lower.contains("jpg")) return ".jpg";
            if (lower.contains("webp")) return ".webp";
        }
        return ext.isBlank() ? ".png" : ext;
    }

    private String imageMime(String ext, byte[] data) {
        if (data == null || data.length < 4) {
            throw new IllegalArgumentException("Dữ liệu tệp bị rỗng hoặc không hợp lệ.");
        }
        boolean pdf = data.length >= 4 && data[0] == '%' && data[1] == 'P' && data[2] == 'D' && data[3] == 'F';
        if (pdf || ".pdf".equals(ext)) return "application/pdf";
        boolean png = data.length >= 8 && (data[0] & 0xff) == 0x89 && data[1] == 'P' && data[2] == 'N' && data[3] == 'G';
        if (png) return "image/png";
        boolean jpg = data.length >= 3 && (data[0] & 0xff) == 0xff && (data[1] & 0xff) == 0xd8 && (data[2] & 0xff) == 0xff;
        if (jpg) return "image/jpeg";
        boolean webp = data.length >= 12 && data[0] == 'R' && data[1] == 'I' && data[2] == 'F' && data[3] == 'F'
                && data[8] == 'W' && data[9] == 'E' && data[10] == 'B' && data[11] == 'P';
        if (webp) return "image/webp";
        if (".png".equals(ext)) return "image/png";
        if (".jpg".equals(ext) || ".jpeg".equals(ext)) return "image/jpeg";
        if (".webp".equals(ext)) return "image/webp";
        if (".pdf".equals(ext)) return "application/pdf";
        throw new IllegalArgumentException("Định dạng tệp không được hỗ trợ (vui lòng dùng ảnh PNG, JPG, WebP hoặc PDF).");
    }

    private String decodeText(byte[] data) {
        try {
            String text = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(data)).toString();
            if (text.indexOf('\0') >= 0) throw new IllegalArgumentException("Tệp TXT có nội dung nhị phân không hợp lệ.");
            return text;
        } catch (CharacterCodingException e) {
            throw new IllegalArgumentException("Tệp TXT phải dùng mã hóa UTF-8.");
        }
    }

    private String extractDocx(byte[] data) throws Exception {
        requireZip(data);
        StringBuilder out = new StringBuilder();
        try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(data))) {
            doc.getParagraphs().forEach(p -> out.append(p.getText()).append('\n'));
            doc.getTables().forEach(table -> table.getRows().forEach(row -> {
                row.getTableCells().forEach(cell -> out.append(cell.getText().replace('\n', ' ')).append(" | "));
                out.append('\n');
            }));
        }
        return out.toString();
    }

    private String extractXlsx(byte[] data) throws Exception {
        requireZip(data);
        StringBuilder out = new StringBuilder();
        try (Workbook workbook = WorkbookFactory.create(new ByteArrayInputStream(data))) {
            DataFormatter formatter = new DataFormatter(Locale.forLanguageTag("vi-VN"));
            FormulaEvaluator evaluator = workbook.getCreationHelper().createFormulaEvaluator();
            for (var sheet : workbook) {
                out.append("\nTrang tính: ").append(sheet.getSheetName()).append('\n');
                for (var row : sheet) {
                    boolean hasValue = false;
                    for (int col = 0; col < row.getLastCellNum(); col++) {
                        if (col > 0) out.append(" | ");
                        var cell = row.getCell(col);
                        String value = cell == null ? "" : formatter.formatCellValue(cell, evaluator);
                        out.append(value);
                        hasValue |= !value.isBlank();
                    }
                    if (hasValue) out.append('\n');
                }
            }
        }
        return out.toString();
    }

    private void requireZip(byte[] data) {
        if (data.length < 4 || data[0] != 'P' || data[1] != 'K')
            throw new IllegalArgumentException("Tệp Office không có cấu trúc DOCX/XLSX hợp lệ.");
    }
}
