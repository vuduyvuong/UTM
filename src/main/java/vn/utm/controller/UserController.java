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
public class UserController {
    private final UtmService service;
    private final QueryService queries;
    private final AuthService auth;

    public UserController(UtmService service, QueryService queries, AuthService auth) {
        this.service = service;
        this.queries = queries;
        this.auth = auth;
    }

    @GetMapping("/users")
    @Operation(tags = {
            "Người dùng" }, summary = "Tra cứu người dùng", description = "ADMIN/MANAGER. Lọc theo tên đăng nhập, họ tên, email và tình trạng khóa.")
    @Parameters({
            @Parameter(name = "page", in = ParameterIn.QUERY, description = "Trang bắt đầu từ 0", schema = @Schema(type = "integer", minimum = "0", defaultValue = "0")),
            @Parameter(name = "size", in = ParameterIn.QUERY, description = "Số bản ghi mỗi trang", schema = @Schema(type = "integer", minimum = "1", maximum = "100", defaultValue = "10")),
            @Parameter(name = "sort", in = ParameterIn.QUERY, description = "Dạng trường,asc hoặc trường,desc. Trường hỗ trợ: created_at, updated_at, username, full_name, email.", schema = @Schema(type = "string", defaultValue = "created_at,desc")),
            @Parameter(name = "isActive", in = ParameterIn.QUERY, description = "true: đang hiệu lực; false: ngừng hiệu lực hoặc xóa mềm", schema = @Schema(type = "boolean", defaultValue = "true")),
            @Parameter(name = "keyword", in = ParameterIn.QUERY, description = "Tìm trong username, fullName hoặc email", schema = @Schema(type = "string")),
            @Parameter(name = "isLocked", in = ParameterIn.QUERY, description = "Lọc tình trạng khóa; bỏ trống để lấy tất cả", schema = @Schema(type = "boolean"))
    })
    public PageResponse<UserAccountResponse> users(@Parameter(hidden = true) @RequestParam Map<String, String> params,
            @Parameter(hidden = true) HttpSession session) {
        return queries.users(params, auth.requireAccount(session)).map(UserAccountResponse::from);
    }

    @GetMapping("/users/{id}")
    @Operation(tags = { "Người dùng" }, summary = "Xem người dùng", description = "Chủ tài khoản hoặc ADMIN/MANAGER.")
    public UserAccountResponse user(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        return UserAccountResponse.from(service.user(id, auth.requireAccount(session)));
    }

    @PostMapping("/users")
    @Operation(tags = {
            "Người dùng" }, summary = "Tạo người dùng", description = "Chỉ ADMIN. Gán roleId từ danh mục vai trò; tài khoản mới cần mật khẩu.")
    @ResponseStatus(HttpStatus.CREATED)
    public UserAccountResponse createUser(@Valid @RequestBody UserRequest request,
            @Parameter(hidden = true) HttpSession session) {
        return UserAccountResponse.from(service.saveUser(null, request, auth.requireAccount(session)));
    }

    @PutMapping("/users/{id}/reject-delete")
    @Operation(tags = {
            "Người dùng" }, summary = "Từ chối yêu cầu xóa tài khoản Operator", description = "Chỉ ADMIN.")
    public UserAccountResponse rejectDelete(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        return UserAccountResponse.from(service.rejectUserDeleteRequest(id, auth.requireAccount(session)));
    }

    @PutMapping("/users/{id}/lock")
    @Operation(tags = {
            "Người dùng" }, summary = "Khóa tài khoản", description = "Chỉ ADMIN; không tự khóa tài khoản đang dùng.")
    public UserAccountResponse lock(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        return UserAccountResponse.from(service.lock(id, true, auth.requireAccount(session)));
    }

    @PutMapping("/users/{id}/unlock")
    @Operation(tags = {
            "Người dùng" }, summary = "Mở khóa tài khoản", description = "Chỉ ADMIN; đồng thời đặt lại số lần đăng nhập sai.")
    public UserAccountResponse unlock(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        return UserAccountResponse.from(service.lock(id, false, auth.requireAccount(session)));
    }

    @DeleteMapping("/users/{id}")
    @Operation(tags = {
            "Người dùng" }, summary = "Xóa mềm người dùng", description = "Chỉ ADMIN; với MANAGER có thể xóa trực tiếp, với OPERATOR chỉ xóa khi đã có yêu cầu xóa và không còn kế hoạch bay chưa kết thúc.")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteUser(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        service.deleteUser(id, auth.requireAccount(session));
    }
}
