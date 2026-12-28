package vn.utm.controller;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.security.SecurityRequirements;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.*;
import jakarta.validation.Valid;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;

import vn.utm.dto.request.DeleteRequestDto;
import vn.utm.dto.request.LoginRequest;
import vn.utm.dto.request.ProfileUpdateRequest;
import vn.utm.dto.request.RegisterRequest;
import vn.utm.dto.response.AuthResponse;
import vn.utm.model.UserAccount;
import vn.utm.service.AuthService;
import vn.utm.service.UserService;

@RestController
@RequestMapping("/api/auth")
@Tag(name = "Xác thực", description = "Đăng nhập tạo cookie phiên JSESSIONID; trình duyệt tự gửi cookie cho các API tiếp theo.")
public class AuthController {
    private final AuthService auth;
    private final UserService users;

    public AuthController(AuthService auth, UserService users) {
        this.auth = auth;
        this.users = users;
    }

    @PostMapping("/register")
    @Operation(summary = "Đăng ký người vận hành", description = "Tạo tài khoản cá nhân/doanh nghiệp với vai trò OPERATOR và đăng nhập ngay. Không nhận quyền ADMIN từ request.")
    @SecurityRequirements
    @ResponseStatus(HttpStatus.CREATED)
    public AuthResponse register(@Valid @RequestBody RegisterRequest request,
            @Parameter(hidden = true) HttpServletRequest servletRequest) {
        UserAccount account = auth.register(request);
        HttpSession session = servletRequest.getSession(true);
        servletRequest.changeSessionId();
        session.setAttribute(AuthService.SESSION_ACCOUNT_ID, account.getId());
        return AuthResponse.from(account);
    }

    @PostMapping("/login")
    @Operation(summary = "Đăng nhập", description = "Dùng Try it out với username và password hiện có. Cookie HttpOnly được trình duyệt lưu để thử các API cùng website; không nhập JWT hoặc cookie vào Authorize.")
    @SecurityRequirements
    public AuthResponse login(@Valid @RequestBody LoginRequest request,
            @Parameter(hidden = true) HttpServletRequest servletRequest) {
        UserAccount account = auth.login(request);
        HttpSession session = servletRequest.getSession(true);
        servletRequest.changeSessionId();
        session.setAttribute(AuthService.SESSION_ACCOUNT_ID, account.getId());
        return AuthResponse.from(account);
    }

    @GetMapping("/me")
    @Operation(summary = "Xem tài khoản đang đăng nhập")
    public AuthResponse me(@Parameter(hidden = true) HttpSession session) {
        return AuthResponse.from(auth.requireAccount(session));
    }

    @PutMapping("/me")
    @Operation(summary = "Cập nhật hồ sơ cá nhân", description = "Chủ tài khoản tự cập nhật họ tên, email, SĐT, ảnh đại diện, địa chỉ, thông tin doanh nghiệp và đổi mật khẩu.")
    public AuthResponse updateMe(@Valid @RequestBody ProfileUpdateRequest request,
            @Parameter(hidden = true) HttpSession session) {
        return AuthResponse.from(users.updateProfile(request, auth.requireAccount(session)));
    }

    @PostMapping("/me/request-delete")
    @Operation(summary = "Gửi yêu cầu xóa tài khoản", description = "Chỉ OPERATOR; từ chối nếu còn kế hoạch bay chưa kết thúc.")
    public AuthResponse requestDelete(@Valid @RequestBody(required = false) DeleteRequestDto request,
            @Parameter(hidden = true) HttpSession session) {
        return AuthResponse.from(
                users.requestAccountDelete(request == null ? null : request.reason(), auth.requireAccount(session)));
    }

    @DeleteMapping("/me/request-delete")
    @Operation(summary = "Hủy yêu cầu xóa tài khoản", description = "Chỉ OPERATOR.")
    public AuthResponse cancelDeleteRequest(@Parameter(hidden = true) HttpSession session) {
        return AuthResponse.from(users.cancelAccountDeleteRequest(auth.requireAccount(session)));
    }

    @PostMapping("/logout")
    @Operation(summary = "Đăng xuất", description = "Hủy phiên hiện tại. Muốn thử API theo tài khoản khác, đăng xuất rồi đăng nhập lại.")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void logout(@Parameter(hidden = true) HttpSession session) {
        session.invalidate();
    }
}
