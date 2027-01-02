package vn.utm.controller;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.Parameters;
import io.swagger.v3.oas.annotations.enums.ParameterIn;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import vn.utm.dto.request.SafetyConfigRequest;
import vn.utm.dto.response.*;
import vn.utm.service.*;

@RestController
@RequestMapping("/api/safety-configs")
@Tag(name = "Ngưỡng an toàn", description = "Cấu hình tham số tách biệt (Separation Minima) và ngưỡng quy tắc duyệt: MANAGER toàn quyền CRUD; OPERATOR xem để đối chiếu; ADMIN không can thiệp.")
public class SafetyConfigController {
    private final SafetyConfigService service;
    private final AuthService auth;

    public SafetyConfigController(SafetyConfigService service, AuthService auth) {
        this.service = service;
        this.auth = auth;
    }

    @GetMapping
    @Transactional(readOnly = true)
    @Operation(summary = "Tra cứu cấu hình ngưỡng an toàn", description = "Chỉ MANAGER và OPERATOR.")
    @Parameters({
        @Parameter(name = "page", in = ParameterIn.QUERY, schema = @Schema(type = "integer", minimum = "0", defaultValue = "0")),
        @Parameter(name = "size", in = ParameterIn.QUERY, schema = @Schema(type = "integer", minimum = "1", maximum = "100", defaultValue = "10")),
        @Parameter(name = "sort", in = ParameterIn.QUERY, schema = @Schema(type = "string", defaultValue = "created_at,desc")),
        @Parameter(name = "isActive", in = ParameterIn.QUERY, schema = @Schema(type = "boolean", defaultValue = "true")),
        @Parameter(name = "keyword", in = ParameterIn.QUERY, schema = @Schema(type = "string"))
    })
    public PageResponse<SafetyConfigResponse> list(
            @Parameter(hidden = true) @RequestParam Map<String, String> params,
            @Parameter(hidden = true) HttpSession session) {
        return service.list(params, auth.requireAccount(session)).map(SafetyConfigResponse::from);
    }

    @GetMapping("/{id}")
    @Transactional(readOnly = true)
    @Operation(summary = "Xem chi tiết cấu hình ngưỡng an toàn", description = "Chỉ MANAGER và OPERATOR.")
    public SafetyConfigResponse get(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        auth.requireOperational(auth.requireAccount(session));
        return SafetyConfigResponse.from(service.get(id));
    }

    @PostMapping
    @Operation(summary = "Tạo cấu hình ngưỡng an toàn mới", description = "Chỉ MANAGER (Nhà nước).")
    @ResponseStatus(HttpStatus.CREATED)
    public SafetyConfigResponse create(@Valid @RequestBody SafetyConfigRequest request,
            @Parameter(hidden = true) HttpSession session) {
        return SafetyConfigResponse.from(service.save(null, request, auth.requireAccount(session)));
    }

    @PutMapping("/{id}")
    @Operation(summary = "Cập nhật cấu hình ngưỡng an toàn", description = "Chỉ MANAGER (Nhà nước).")
    public SafetyConfigResponse update(@PathVariable UUID id, @Valid @RequestBody SafetyConfigRequest request,
            @Parameter(hidden = true) HttpSession session) {
        return SafetyConfigResponse.from(service.save(id, request, auth.requireAccount(session)));
    }

    @DeleteMapping("/{id}")
    @Operation(summary = "Xóa mềm cấu hình ngưỡng an toàn", description = "Chỉ MANAGER (Nhà nước).")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        service.changeActive(id, false, auth.requireAccount(session));
    }

    @PutMapping("/{id}/restore")
    @Operation(summary = "Khôi phục cấu hình ngưỡng an toàn", description = "Chỉ MANAGER (Nhà nước).")
    public SafetyConfigResponse restore(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        return SafetyConfigResponse.from(service.changeActive(id, true, auth.requireAccount(session)));
    }
}
