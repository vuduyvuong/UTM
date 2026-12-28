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
public class RoleController {
    private final RoleService service;
    private final QueryService queries;
    private final AuthService auth;

    public RoleController(RoleService service, QueryService queries, AuthService auth) {
        this.service = service;
        this.queries = queries;
        this.auth = auth;
    }

    @GetMapping("/roles")
    @Operation(tags = { "Vai trò" }, summary = "Tra cứu vai trò", description = "Tài khoản đã đăng nhập.")
    @Parameters({
            @Parameter(name = "page", in = ParameterIn.QUERY, description = "Trang bắt đầu từ 0", schema = @Schema(type = "integer", minimum = "0", defaultValue = "0")),
            @Parameter(name = "size", in = ParameterIn.QUERY, description = "Số bản ghi mỗi trang", schema = @Schema(type = "integer", minimum = "1", maximum = "100", defaultValue = "10")),
            @Parameter(name = "sort", in = ParameterIn.QUERY, description = "Dạng trường,asc hoặc trường,desc. Trường hỗ trợ: created_at, updated_at, code, name.", schema = @Schema(type = "string", defaultValue = "created_at,desc")),
            @Parameter(name = "isActive", in = ParameterIn.QUERY, description = "true: đang hiệu lực; false: ngừng hiệu lực hoặc xóa mềm", schema = @Schema(type = "boolean", defaultValue = "true"))
    })
    public PageResponse<RoleResponse> roles(@Parameter(hidden = true) @RequestParam Map<String, String> params,
            @Parameter(hidden = true) HttpSession session) {
        return queries.roles(params, auth.requireAccount(session)).map(RoleResponse::from);
    }

    @GetMapping("/roles/{id}")
    @Operation(tags = { "Vai trò" }, summary = "Xem vai trò", description = "Tài khoản đã đăng nhập.")
    public RoleResponse role(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        auth.requireAdmin(auth.requireAccount(session));
        return RoleResponse.from(service.role(id));
    }

    @DeleteMapping("/roles/{id}")
    @Operation(tags = {
            "Vai trò" }, summary = "Xóa mềm vai trò", description = "Chỉ ADMIN; không xóa vai trò hệ thống.")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteRole(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        service.changeRole(id, false, auth.requireAccount(session));
    }

    @PostMapping("/roles")
    @Operation(tags = {
            "Vai trò" }, summary = "Tạo vai trò", description = "Chỉ ADMIN. Vai trò tùy chỉnh hiện là danh mục, chưa cấp quyền nghiệp vụ động.")
    @ResponseStatus(HttpStatus.CREATED)
    public RoleResponse createRole(@Valid @RequestBody RoleRequest request,
            @Parameter(hidden = true) HttpSession session) {
        return RoleResponse.from(service.saveRole(null, request, auth.requireAccount(session)));
    }

    @PutMapping("/roles/{id}")
    @Operation(tags = {
            "Vai trò" }, summary = "Cập nhật vai trò", description = "Chỉ ADMIN; không đổi mã vai trò hệ thống.")
    public RoleResponse updateRole(@PathVariable UUID id, @Valid @RequestBody RoleRequest request,
            @Parameter(hidden = true) HttpSession session) {
        return RoleResponse.from(service.saveRole(id, request, auth.requireAccount(session)));
    }

    @PutMapping("/roles/{id}/restore")
    @Operation(tags = { "Vai trò" }, summary = "Khôi phục vai trò", description = "Chỉ ADMIN.")
    public RoleResponse restoreRole(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        return RoleResponse.from(service.changeRole(id, true, auth.requireAccount(session)));
    }
}
