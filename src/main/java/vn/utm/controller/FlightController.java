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
public class FlightController {
    private final FlightPlanService service;
    private final QueryService queries;
    private final AuthService auth;
    private final FlightTrajectoryRecallService recallService;

    public FlightController(FlightPlanService service, QueryService queries, AuthService auth,
            FlightTrajectoryRecallService recallService) {
        this.service = service;
        this.queries = queries;
        this.auth = auth;
        this.recallService = recallService;
    }

    @PostMapping("/flights")
    @Operation(tags = {
            "Kế hoạch bay" }, summary = "Nộp kế hoạch một UAV", description = "Chỉ OPERATOR, UAV phải thuộc tài khoản hiện tại và đã có loại. Quỹ đạo mới dùng 0–120 m AGL; waypoint đầu/cuối khớp giờ cất/hạ cánh. Chưa kiểm tra xung đột không gian tự động.")
    @ResponseStatus(HttpStatus.CREATED)
    public FlightPlanResponse createFlight(@Valid @RequestBody FlightRequestDto request,
            @Parameter(hidden = true) HttpSession session) {
        return FlightPlanResponse.from(service.createFlight(request, auth.requireAccount(session)));
    }

    @PutMapping("/flights/{id}")
    @Operation(tags = { "Kế hoạch bay" }, summary = "Sửa kế hoạch trước khi bay", description = "Chủ kế hoạch OPERATOR sửa khi PENDING hoặc APPROVED và chưa tới giờ cất cánh. Sửa kế hoạch đã duyệt sẽ đưa về PENDING để MANAGER duyệt lại.")
    public FlightPlanResponse updateFlight(@PathVariable UUID id, @Valid @RequestBody FlightRequestDto request,
            @Parameter(hidden = true) HttpSession session) {
        return FlightPlanResponse.from(service.updateFlight(id, request, auth.requireAccount(session)));
    }

    @PutMapping("/flights/{id}/status")
    @Operation(tags = {
            "Kế hoạch bay" }, summary = "Xét duyệt hoặc cập nhật trạng thái", description = "MANAGER duyệt/từ chối PENDING (bắt buộc lý do khi từ chối) và điều hành kế hoạch. OPERATOR chủ sở hữu có thể kích hoạt/kết thúc chuyến bay của mình. Khi duyệt tạo bản tin bàn giao.")
    public FlightPlanResponse flightStatus(@PathVariable UUID id, @Valid @RequestBody StatusRequest request,
            @Parameter(hidden = true) HttpSession session) {
        return FlightPlanResponse
                .from(service.status(id, request.status(), request.reviewNote(), auth.requireAccount(session)));
    }

    @PutMapping("/flights/{id}/revoke")
    @Operation(tags = {
            "Kế hoạch bay" }, summary = "Thu hồi phép bay đã duyệt", description = "Chỉ MANAGER (bắt buộc lý do). Thu hồi kế hoạch APPROVED/ACTIVE (ví dụ khi có UVR khẩn cấp) và phát bản tin hủy sang mô phỏng/giám sát.")
    public FlightPlanResponse revoke(@PathVariable UUID id,
            @RequestBody(required = false) Map<String, String> body,
            @Parameter(hidden = true) HttpSession session) {
        String note = body == null ? null : body.get("reviewNote");
        return FlightPlanResponse.from(service.revoke(id, note, auth.requireAccount(session)));
    }

    @PostMapping("/flights/batch")
    @Operation(tags = {
            "Kế hoạch bay" }, summary = "Nộp kế hoạch nhiều UAV", description = "Chỉ OPERATOR. Tối đa 50 UAV không trùng, dùng chung lộ trình; tạo kế hoạch riêng cho từng UAV với cùng submissionId. Mỗi kế hoạch cần duyệt riêng. Một UAV không hợp lệ làm hủy toàn bộ đợt nộp.")
    @ResponseStatus(HttpStatus.CREATED)
    public List<FlightPlanResponse> createFlightBatch(@Valid @RequestBody BatchFlightRequest request,
            @Parameter(hidden = true) HttpSession session) {
        return service.createFlightBatch(request, auth.requireAccount(session)).stream().map(FlightPlanResponse::from)
                .toList();
    }

    @PutMapping("/flights/{id}/cancel")
    @Operation(tags = {
            "Kế hoạch bay" }, summary = "Hủy kế hoạch", description = "Chỉ chủ kế hoạch OPERATOR, trạng thái PENDING/APPROVED và trước giờ cất cánh. Kế hoạch đã duyệt phát bản tin hủy cho hai đích tích hợp.")
    public FlightPlanResponse cancel(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        return FlightPlanResponse.from(service.cancel(id, auth.requireAccount(session)));
    }

    @PutMapping("/flights/{id}/restore")
    @Operation(tags = {
            "Kế hoạch bay" }, summary = "Khôi phục bản ghi kế hoạch", description = "Chỉ MANAGER. Chỉ bỏ xóa mềm, không thay đổi trạng thái phê duyệt.")
    public FlightPlanResponse restoreFlight(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        return FlightPlanResponse.from(service.restoreFlight(id, auth.requireAccount(session)));
    }

    @GetMapping("/flights")
    @Operation(tags = {
            "Kế hoạch bay" }, summary = "Tra cứu kế hoạch bay", description = "OPERATOR chỉ thấy kế hoạch của mình; MANAGER và ADMIN (phục vụ màn hình Recall) thấy toàn hệ thống.")
    @Parameters({
            @Parameter(name = "page", in = ParameterIn.QUERY, description = "Trang bắt đầu từ 0", schema = @Schema(type = "integer", minimum = "0", defaultValue = "0")),
            @Parameter(name = "size", in = ParameterIn.QUERY, description = "Số bản ghi mỗi trang", schema = @Schema(type = "integer", minimum = "1", maximum = "100", defaultValue = "10")),
            @Parameter(name = "sort", in = ParameterIn.QUERY, description = "Dạng trường,asc hoặc trường,desc. Trường hỗ trợ: created_at, updated_at, start_time, status.", schema = @Schema(type = "string", defaultValue = "created_at,desc")),
            @Parameter(name = "isActive", in = ParameterIn.QUERY, description = "true: đang hiệu lực; false: ngừng hiệu lực hoặc xóa mềm", schema = @Schema(type = "boolean", defaultValue = "true")),
            @Parameter(name = "status", in = ParameterIn.QUERY, description = "Lọc trạng thái kế hoạch", schema = @Schema(implementation = vn.utm.common.enums.FlightStatus.class))
    })
    public PageResponse<FlightPlanResponse> flights(@Parameter(hidden = true) @RequestParam Map<String, String> params,
            @Parameter(hidden = true) HttpSession session) {
        return queries.flights(params, null, false, auth.requireAccount(session)).map(FlightPlanResponse::from);
    }

    @GetMapping("/flights/{id}")
    @Operation(tags = {
            "Kế hoạch bay" }, summary = "Xem kế hoạch bay", description = "Chủ kế hoạch, MANAGER hoặc ADMIN chỉ đọc để đối soát.")
    public FlightPlanResponse flight(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        return FlightPlanResponse.from(service.flight(id, auth.requireAccount(session)));
    }

    @GetMapping("/flights/operator/{operatorId}")
    @Operation(tags = {
            "Kế hoạch bay" }, summary = "Tra cứu theo người vận hành", description = "Chính người vận hành hoặc MANAGER.")
    @Parameters({
            @Parameter(name = "page", in = ParameterIn.QUERY, description = "Trang bắt đầu từ 0", schema = @Schema(type = "integer", minimum = "0", defaultValue = "0")),
            @Parameter(name = "size", in = ParameterIn.QUERY, description = "Số bản ghi mỗi trang", schema = @Schema(type = "integer", minimum = "1", maximum = "100", defaultValue = "10")),
            @Parameter(name = "sort", in = ParameterIn.QUERY, description = "Dạng trường,asc hoặc trường,desc. Trường hỗ trợ: created_at, updated_at, start_time, status.", schema = @Schema(type = "string", defaultValue = "created_at,desc")),
            @Parameter(name = "isActive", in = ParameterIn.QUERY, description = "true: đang hiệu lực; false: ngừng hiệu lực hoặc xóa mềm", schema = @Schema(type = "boolean", defaultValue = "true")),
            @Parameter(name = "status", in = ParameterIn.QUERY, description = "Lọc trạng thái kế hoạch", schema = @Schema(implementation = vn.utm.common.enums.FlightStatus.class))
    })
    public PageResponse<FlightPlanResponse> operatorFlights(@PathVariable UUID operatorId,
            @Parameter(hidden = true) @RequestParam Map<String, String> params,
            @Parameter(hidden = true) HttpSession session) {
        return queries.flights(params, operatorId, false, auth.requireAccount(session)).map(FlightPlanResponse::from);
    }

    @GetMapping("/flights/active-or-approved")
    @Operation(tags = {
            "Kế hoạch bay" }, summary = "Xem kế hoạch đã duyệt hoặc đang bay", description = "Chỉ lấy APPROVED/ACTIVE, vẫn áp dụng quyền sở hữu và bộ lọc.")
    @Parameters({
            @Parameter(name = "page", in = ParameterIn.QUERY, description = "Trang bắt đầu từ 0", schema = @Schema(type = "integer", minimum = "0", defaultValue = "0")),
            @Parameter(name = "size", in = ParameterIn.QUERY, description = "Số bản ghi mỗi trang", schema = @Schema(type = "integer", minimum = "1", maximum = "100", defaultValue = "10")),
            @Parameter(name = "sort", in = ParameterIn.QUERY, description = "Dạng trường,asc hoặc trường,desc. Trường hỗ trợ: created_at, updated_at, start_time, status.", schema = @Schema(type = "string", defaultValue = "created_at,desc")),
            @Parameter(name = "isActive", in = ParameterIn.QUERY, description = "true: đang hiệu lực; false: ngừng hiệu lực hoặc xóa mềm", schema = @Schema(type = "boolean", defaultValue = "true")),
            @Parameter(name = "status", in = ParameterIn.QUERY, description = "Lọc trạng thái kế hoạch", schema = @Schema(implementation = vn.utm.common.enums.FlightStatus.class))
    })
    public PageResponse<FlightPlanResponse> activeFlights(
            @Parameter(hidden = true) @RequestParam Map<String, String> params,
            @Parameter(hidden = true) HttpSession session) {
        return queries.flights(params, null, true, auth.requireAccount(session)).map(FlightPlanResponse::from);
    }

    @GetMapping(value = "/flights/export.csv", produces = "text/csv; charset=utf-8")
    @Operation(tags = {
            "Kế hoạch bay" }, summary = "Xuất báo cáo lịch sử bay CSV", description = "MANAGER xuất báo cáo vận hành toàn hệ thống; ADMIN xuất phục vụ đối soát kỹ thuật; OPERATOR chỉ xuất chuyến bay của mình.")
    public ResponseEntity<String> exportFlightsCsv(@Parameter(hidden = true) HttpSession session) {
        String csv = queries.exportFlightsCsv(auth.requireAccount(session));
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"utm-flight-history.csv\"")
                .contentType(MediaType.parseMediaType("text/csv; charset=utf-8"))
                .body(csv);
    }

    @GetMapping("/flights/{id}/trajectory-history")
    @Operation(tags = {
            "Kế hoạch bay" }, summary = "Xem lịch sử hành trình Recall", description = "Chủ kế hoạch, MANAGER hoặc ADMIN chỉ đọc phục vụ đối soát. Trả về quỹ đạo dự kiến, danh sách snapshot theo chu kỳ và tỷ lệ nén RDP.")
    public Map<String, Object> trajectoryHistory(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        FlightPlan flight = service.flight(id, auth.requireAccount(session));
        return recallService.getHistory(flight);
    }
}
