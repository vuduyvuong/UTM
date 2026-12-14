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
public class DroneController {
    private final UtmService service;
    private final QueryService queries;
    private final AuthService auth;

    public DroneController(UtmService service, QueryService queries, AuthService auth) {
        this.service = service;
        this.queries = queries;
        this.auth = auth;
    }

    @GetMapping("/drones")
    @Operation(tags = {
            "UAV" }, summary = "Tra cứu UAV", description = "OPERATOR chỉ thấy UAV của mình; ADMIN/MANAGER thấy toàn hệ thống.")
    @Parameters({
            @Parameter(name = "page", in = ParameterIn.QUERY, description = "Trang bắt đầu từ 0", schema = @Schema(type = "integer", minimum = "0", defaultValue = "0")),
            @Parameter(name = "size", in = ParameterIn.QUERY, description = "Số bản ghi mỗi trang", schema = @Schema(type = "integer", minimum = "1", maximum = "100", defaultValue = "10")),
            @Parameter(name = "sort", in = ParameterIn.QUERY, description = "Dạng trường,asc hoặc trường,desc. Trường hỗ trợ: created_at, updated_at, serial_number, model.", schema = @Schema(type = "string", defaultValue = "created_at,desc")),
            @Parameter(name = "isActive", in = ParameterIn.QUERY, description = "true: đang hiệu lực; false: ngừng hiệu lực hoặc xóa mềm", schema = @Schema(type = "boolean", defaultValue = "true"))
    })
    public PageResponse<DroneResponse> drones(@Parameter(hidden = true) @RequestParam Map<String, String> params,
            @Parameter(hidden = true) HttpSession session) {
        return queries.drones(params, null, null, auth.requireAccount(session)).map(DroneResponse::from);
    }

    @GetMapping("/drones/{id}")
    @Operation(tags = { "UAV" }, summary = "Xem hồ sơ UAV", description = "Chủ sở hữu hoặc ADMIN/MANAGER.")
    public DroneResponse drone(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        return DroneResponse.from(service.drone(id, auth.requireAccount(session)));
    }

    @GetMapping("/drones/owner/{ownerId}")
    @Operation(tags = {
            "UAV" }, summary = "Tra cứu UAV theo chủ sở hữu", description = "Chủ sở hữu hoặc ADMIN/MANAGER.")
    @Parameters({
            @Parameter(name = "page", in = ParameterIn.QUERY, description = "Trang bắt đầu từ 0", schema = @Schema(type = "integer", minimum = "0", defaultValue = "0")),
            @Parameter(name = "size", in = ParameterIn.QUERY, description = "Số bản ghi mỗi trang", schema = @Schema(type = "integer", minimum = "1", maximum = "100", defaultValue = "10")),
            @Parameter(name = "sort", in = ParameterIn.QUERY, description = "Dạng trường,asc hoặc trường,desc. Trường hỗ trợ: created_at, updated_at, serial_number, model.", schema = @Schema(type = "string", defaultValue = "created_at,desc")),
            @Parameter(name = "isActive", in = ParameterIn.QUERY, description = "true: đang hiệu lực; false: ngừng hiệu lực hoặc xóa mềm", schema = @Schema(type = "boolean", defaultValue = "true"))
    })
    public PageResponse<DroneResponse> ownerDrones(@PathVariable UUID ownerId,
            @Parameter(hidden = true) @RequestParam Map<String, String> params,
            @Parameter(hidden = true) HttpSession session) {
        return queries.drones(params, ownerId, null, auth.requireAccount(session)).map(DroneResponse::from);
    }

    @GetMapping("/drones/search")
    @Operation(tags = {
            "UAV" }, summary = "Tìm UAV theo số sê-ri", description = "Tìm gần đúng, không phân biệt hoa thường; áp dụng quyền sở hữu.")
    @Parameters({
            @Parameter(name = "page", in = ParameterIn.QUERY, description = "Trang bắt đầu từ 0", schema = @Schema(type = "integer", minimum = "0", defaultValue = "0")),
            @Parameter(name = "size", in = ParameterIn.QUERY, description = "Số bản ghi mỗi trang", schema = @Schema(type = "integer", minimum = "1", maximum = "100", defaultValue = "10")),
            @Parameter(name = "sort", in = ParameterIn.QUERY, description = "Dạng trường,asc hoặc trường,desc. Trường hỗ trợ: created_at, updated_at, serial_number, model.", schema = @Schema(type = "string", defaultValue = "created_at,desc")),
            @Parameter(name = "isActive", in = ParameterIn.QUERY, description = "true: đang hiệu lực; false: ngừng hiệu lực hoặc xóa mềm", schema = @Schema(type = "boolean", defaultValue = "true"))
    })
    public PageResponse<DroneResponse> searchDrone(
            @Parameter(description = "Một phần số sê-ri cần tìm") @RequestParam String serialNumber,
            @Parameter(hidden = true) @RequestParam Map<String, String> params,
            @Parameter(hidden = true) HttpSession session) {
        return queries.drones(params, null, serialNumber, auth.requireAccount(session)).map(DroneResponse::from);
    }

    @PostMapping("/drones")
    @Operation(tags = {
            "UAV" }, summary = "Khai báo UAV", description = "Chỉ OPERATOR. UAV mới thuộc người vận hành đang đăng nhập.")
    @ResponseStatus(HttpStatus.CREATED)
    public DroneResponse createDrone(@Valid @RequestBody DroneRequest request,
            @Parameter(hidden = true) HttpSession session) {
        return DroneResponse.from(service.saveDrone(null, request, auth.requireAccount(session)));
    }

    @PutMapping("/drones/{id}")
    @Operation(tags = {
            "UAV" }, summary = "Cập nhật UAV", description = "Chỉ OPERATOR chủ sở hữu. Khi cập nhật, trạng thái định danh chuyển về PENDING để Manager thẩm định lại.")
    public DroneResponse updateDrone(@PathVariable UUID id, @Valid @RequestBody DroneRequest request,
            @Parameter(hidden = true) HttpSession session) {
        return DroneResponse.from(service.saveDrone(id, request, auth.requireAccount(session)));
    }

    @PostMapping("/drones/{id}/request-delete")
    @Operation(tags = {
            "UAV" }, summary = "Gửi yêu cầu xóa UAV", description = "Chỉ OPERATOR chủ sở hữu; từ chối nếu UAV còn kế hoạch bay chưa kết thúc.")
    public DroneResponse requestDeleteDrone(@PathVariable UUID id,
            @Valid @RequestBody(required = false) DeleteRequestDto request,
            @Parameter(hidden = true) HttpSession session) {
        return DroneResponse.from(service.requestDroneDelete(id, request == null ? null : request.reason(), auth.requireAccount(session)));
    }

    @DeleteMapping("/drones/{id}/request-delete")
    @Operation(tags = {
            "UAV" }, summary = "Hủy yêu cầu xóa UAV", description = "Chỉ OPERATOR chủ sở hữu.")
    public DroneResponse cancelDeleteRequest(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        return DroneResponse.from(service.cancelDroneDeleteRequest(id, auth.requireAccount(session)));
    }

    @PutMapping("/drones/{id}/reject-delete")
    @Operation(tags = {
            "UAV" }, summary = "Từ chối yêu cầu xóa UAV", description = "Chỉ ADMIN.")
    public DroneResponse rejectDeleteRequest(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        return DroneResponse.from(service.rejectDroneDeleteRequest(id, auth.requireAccount(session)));
    }

    @PostMapping("/drones/{id}/request-restore")
    @Operation(tags = {
            "UAV" }, summary = "Gửi yêu cầu khôi phục UAV", description = "Chỉ OPERATOR chủ sở hữu đối với UAV đã xóa mềm.")
    public DroneResponse requestRestoreDrone(@PathVariable UUID id,
            @Valid @RequestBody(required = false) DeleteRequestDto request,
            @Parameter(hidden = true) HttpSession session) {
        return DroneResponse.from(service.requestDroneRestore(id, request == null ? null : request.reason(), auth.requireAccount(session)));
    }

    @DeleteMapping("/drones/{id}/request-restore")
    @Operation(tags = {
            "UAV" }, summary = "Hủy yêu cầu khôi phục UAV", description = "Chỉ OPERATOR chủ sở hữu.")
    public DroneResponse cancelRestoreRequest(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        return DroneResponse.from(service.cancelDroneRestoreRequest(id, auth.requireAccount(session)));
    }

    @PutMapping("/drones/{id}/reject-restore")
    @Operation(tags = {
            "UAV" }, summary = "Từ chối yêu cầu khôi phục UAV", description = "Chỉ ADMIN.")
    public DroneResponse rejectRestoreRequest(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        return DroneResponse.from(service.rejectDroneRestoreRequest(id, auth.requireAccount(session)));
    }

    @PutMapping("/drones/{id}/restore")
    @Operation(tags = {
            "UAV" }, summary = "Khôi phục UAV", description = "Chỉ ADMIN khi đã có yêu cầu khôi phục từ OPERATOR; chủ sở hữu phải còn hoạt động.")
    public DroneResponse restoreDrone(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        return DroneResponse.from(service.changeDrone(id, true, auth.requireAccount(session)));
    }

    @DeleteMapping("/drones/{id}")
    @Operation(tags = {
            "UAV" }, summary = "Xóa mềm UAV", description = "Chỉ ADMIN khi đã có yêu cầu xóa từ OPERATOR; từ chối khi UAV còn kế hoạch chưa kết thúc.")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteDrone(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        service.changeDrone(id, false, auth.requireAccount(session));
    }
}
