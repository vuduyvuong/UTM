package vn.utm.controller;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.Parameters;
import io.swagger.v3.oas.annotations.enums.ParameterIn;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import vn.utm.dto.request.*;
import vn.utm.dto.response.*;
import vn.utm.model.*;
import vn.utm.service.*;
import java.util.*;

@RestController
@RequestMapping("/api")
public class LogController {
    private final UtmService service;
    private final QueryService queries;
    private final AuthService auth;

    public LogController(UtmService service, QueryService queries, AuthService auth) {
        this.service = service;
        this.queries = queries;
        this.auth = auth;
    }

    @GetMapping("/logs")
    @Operation(tags = { "Nhật ký" }, summary = "Tra cứu nhật ký", description = "ADMIN/MANAGER.")
    @Parameters({
            @Parameter(name = "page", in = ParameterIn.QUERY, description = "Trang bắt đầu từ 0", schema = @Schema(type = "integer", minimum = "0", defaultValue = "0")),
            @Parameter(name = "size", in = ParameterIn.QUERY, description = "Số bản ghi mỗi trang", schema = @Schema(type = "integer", minimum = "1", maximum = "100", defaultValue = "10")),
            @Parameter(name = "sort", in = ParameterIn.QUERY, description = "Dạng trường,asc hoặc trường,desc. Trường hỗ trợ: created_at, updated_at, actionType.", schema = @Schema(type = "string", defaultValue = "created_at,desc")),
            @Parameter(name = "isActive", in = ParameterIn.QUERY, description = "true: đang hiệu lực; false: ngừng hiệu lực hoặc xóa mềm", schema = @Schema(type = "boolean", defaultValue = "true"))
    })
    public PageResponse<SystemLogResponse> logs(@Parameter(hidden = true) @RequestParam Map<String, String> params,
            @Parameter(hidden = true) HttpSession session) {
        return queries.logs(params, null, null, auth.requireAccount(session)).map(SystemLogResponse::from);
    }

    @GetMapping("/logs/{id}")
    @Operation(tags = { "Nhật ký" }, summary = "Xem chi tiết nhật ký", description = "ADMIN/MANAGER.")
    public SystemLogResponse log(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        return SystemLogResponse.from(service.log(id, auth.requireAccount(session)));
    }

    @GetMapping("/logs/user/{userId}")
    @Operation(tags = { "Nhật ký" }, summary = "Tra cứu nhật ký theo người dùng", description = "ADMIN/MANAGER.")
    @Parameters({
            @Parameter(name = "page", in = ParameterIn.QUERY, description = "Trang bắt đầu từ 0", schema = @Schema(type = "integer", minimum = "0", defaultValue = "0")),
            @Parameter(name = "size", in = ParameterIn.QUERY, description = "Số bản ghi mỗi trang", schema = @Schema(type = "integer", minimum = "1", maximum = "100", defaultValue = "10")),
            @Parameter(name = "sort", in = ParameterIn.QUERY, description = "Dạng trường,asc hoặc trường,desc. Trường hỗ trợ: created_at, updated_at, actionType.", schema = @Schema(type = "string", defaultValue = "created_at,desc")),
            @Parameter(name = "isActive", in = ParameterIn.QUERY, description = "true: đang hiệu lực; false: ngừng hiệu lực hoặc xóa mềm", schema = @Schema(type = "boolean", defaultValue = "true"))
    })
    public PageResponse<SystemLogResponse> userLogs(@PathVariable UUID userId,
            @Parameter(hidden = true) @RequestParam Map<String, String> params,
            @Parameter(hidden = true) HttpSession session) {
        return queries.logs(params, userId, null, auth.requireAccount(session)).map(SystemLogResponse::from);
    }

    @GetMapping("/logs/action")
    @Operation(tags = { "Nhật ký" }, summary = "Tra cứu nhật ký theo hành động", description = "ADMIN/MANAGER.")
    @Parameters({
            @Parameter(name = "page", in = ParameterIn.QUERY, description = "Trang bắt đầu từ 0", schema = @Schema(type = "integer", minimum = "0", defaultValue = "0")),
            @Parameter(name = "size", in = ParameterIn.QUERY, description = "Số bản ghi mỗi trang", schema = @Schema(type = "integer", minimum = "1", maximum = "100", defaultValue = "10")),
            @Parameter(name = "sort", in = ParameterIn.QUERY, description = "Dạng trường,asc hoặc trường,desc. Trường hỗ trợ: created_at, updated_at, actionType.", schema = @Schema(type = "string", defaultValue = "created_at,desc")),
            @Parameter(name = "isActive", in = ParameterIn.QUERY, description = "true: đang hiệu lực; false: ngừng hiệu lực hoặc xóa mềm", schema = @Schema(type = "boolean", defaultValue = "true"))
    })
    public PageResponse<SystemLogResponse> actionLogs(
            @Parameter(description = "Mã hành động, ví dụ FLIGHT_SUBMIT hoặc FLIGHT_STATUS") @RequestParam String type,
            @Parameter(hidden = true) @RequestParam Map<String, String> params,
            @Parameter(hidden = true) HttpSession session) {
        return queries.logs(params, null, type, auth.requireAccount(session)).map(SystemLogResponse::from);
    }

    @GetMapping("/logs/my")
    @Operation(tags = {
            "Nhật ký" }, summary = "Xem nhật ký của tôi", description = "Mọi tài khoản đều xem được lịch sử thao tác và chuyến bay của chính mình.")
    public PageResponse<SystemLogResponse> myLogs(@Parameter(hidden = true) @RequestParam Map<String, String> params,
            @Parameter(hidden = true) HttpSession session) {
        return queries.myLogs(params, auth.requireAccount(session)).map(SystemLogResponse::from);
    }

    @GetMapping("/logs/summary")
    @Operation(tags = { "Nhật ký" }, summary = "Thống kê tổng hợp nhật ký hệ thống", description = "ADMIN/MANAGER.")
    public Map<String, Object> logSummary(@Parameter(hidden = true) HttpSession session) {
        return queries.logSummary(auth.requireAccount(session));
    }

    @GetMapping(value = "/logs/export.csv", produces = "text/csv; charset=utf-8")
    @Operation(tags = {
            "Nhật ký" }, summary = "Xuất báo cáo nhật ký hệ thống CSV", description = "ADMIN/MANAGER xuất báo cáo System Log theo bộ lọc hiện hành.")
    public ResponseEntity<String> exportLogsCsv(@Parameter(hidden = true) @RequestParam Map<String, String> params,
            @Parameter(hidden = true) HttpSession session) {
        String csv = queries.exportLogsCsv(params, auth.requireAccount(session));
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"utm-system-logs.csv\"")
                .contentType(MediaType.parseMediaType("text/csv; charset=utf-8"))
                .body(csv);
    }

    @DeleteMapping("/logs/clear")
    @Operation(tags = { "Nhật ký" }, summary = "Xóa mềm nhật ký", description = "Chỉ ADMIN; giữ lại bản ghi LOG_CLEAR.")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void clearLogs(@Parameter(hidden = true) HttpSession session) {
        service.clearLogs(auth.requireAccount(session));
    }
}
