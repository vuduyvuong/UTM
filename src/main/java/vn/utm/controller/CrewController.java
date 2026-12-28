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
import org.springframework.web.bind.annotation.*;
import vn.utm.dto.request.CrewMemberRequest;
import vn.utm.dto.request.DeleteRequestDto;
import vn.utm.dto.response.*;
import vn.utm.service.*;

@RestController
@RequestMapping("/api/crew")
@Tag(name = "Nhân sự điều khiển (Crew)", description = "Quản lý danh sách người điều khiển drone và chứng chỉ cơ bản cho Operator Doanh nghiệp (BUSINESS).")
public class CrewController {
    private final CrewService service;
    private final AuthService auth;

    public CrewController(CrewService service, AuthService auth) {
        this.service = service;
        this.auth = auth;
    }

    @GetMapping
    @Operation(summary = "Tra cứu danh sách Crew", description = "OPERATOR chỉ thấy Crew của doanh nghiệp mình; MANAGER thấy toàn hệ thống (có thể lọc theo operatorId).")
    @Parameters({
        @Parameter(name = "page", in = ParameterIn.QUERY, schema = @Schema(type = "integer", minimum = "0", defaultValue = "0")),
        @Parameter(name = "size", in = ParameterIn.QUERY, schema = @Schema(type = "integer", minimum = "1", maximum = "100", defaultValue = "10")),
        @Parameter(name = "sort", in = ParameterIn.QUERY, schema = @Schema(type = "string", defaultValue = "created_at,desc")),
        @Parameter(name = "isActive", in = ParameterIn.QUERY, schema = @Schema(type = "boolean", defaultValue = "true")),
        @Parameter(name = "operatorId", in = ParameterIn.QUERY, schema = @Schema(type = "string", format = "uuid")),
        @Parameter(name = "keyword", in = ParameterIn.QUERY, schema = @Schema(type = "string"))
    })
    public PageResponse<CrewMemberResponse> list(
            @Parameter(hidden = true) @RequestParam Map<String, String> params,
            @RequestParam(required = false) UUID operatorId,
            @Parameter(hidden = true) HttpSession session) {
        return service.list(params, operatorId, auth.requireAccount(session)).map(CrewMemberResponse::from);
    }

    @GetMapping("/{id}")
    @Operation(summary = "Xem chi tiết nhân sự Crew")
    public CrewMemberResponse get(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        return CrewMemberResponse.from(service.get(id, auth.requireAccount(session)));
    }

    @PostMapping
    @Operation(summary = "Thêm nhân sự Crew", description = "Chỉ OPERATOR có accountType = BUSINESS.")
    @ResponseStatus(HttpStatus.CREATED)
    public CrewMemberResponse create(@Valid @RequestBody CrewMemberRequest request,
            @Parameter(hidden = true) HttpSession session) {
        return CrewMemberResponse.from(service.create(request, auth.requireAccount(session)));
    }

    @PutMapping("/{id}")
    @Operation(summary = "Cập nhật thông tin & chứng chỉ nhân sự Crew", description = "Chỉ OPERATOR chủ sở hữu (BUSINESS). Khi cập nhật, trạng thái xác thực chuyển về PENDING để Manager xác thực lại.")
    public CrewMemberResponse update(@PathVariable UUID id, @Valid @RequestBody CrewMemberRequest request,
            @Parameter(hidden = true) HttpSession session) {
        return CrewMemberResponse.from(service.update(id, request, auth.requireAccount(session)));
    }

    @PostMapping("/{id}/request-delete")
    @Operation(summary = "Gửi yêu cầu xóa nhân sự Crew", description = "Chỉ OPERATOR chủ sở hữu (BUSINESS).")
    public CrewMemberResponse requestDelete(@PathVariable UUID id,
            @Valid @RequestBody(required = false) DeleteRequestDto request,
            @Parameter(hidden = true) HttpSession session) {
        return CrewMemberResponse.from(service.requestDelete(id, request == null ? null : request.reason(), auth.requireAccount(session)));
    }

    @DeleteMapping("/{id}/request-delete")
    @Operation(summary = "Hủy yêu cầu xóa nhân sự Crew", description = "Chỉ OPERATOR chủ sở hữu (BUSINESS).")
    public CrewMemberResponse cancelDeleteRequest(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        return CrewMemberResponse.from(service.cancelDeleteRequest(id, auth.requireAccount(session)));
    }

    @PutMapping("/{id}/reject-delete")
    @Operation(summary = "Từ chối yêu cầu xóa nhân sự Crew", description = "Chỉ MANAGER.")
    public CrewMemberResponse rejectDeleteRequest(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        return CrewMemberResponse.from(service.rejectDeleteRequest(id, auth.requireAccount(session)));
    }

    @PostMapping("/{id}/request-restore")
    @Operation(summary = "Gửi yêu cầu khôi phục nhân sự Crew", description = "Chỉ OPERATOR chủ sở hữu (BUSINESS) đối với nhân sự đã xóa mềm.")
    public CrewMemberResponse requestRestore(@PathVariable UUID id,
            @Valid @RequestBody(required = false) DeleteRequestDto request,
            @Parameter(hidden = true) HttpSession session) {
        return CrewMemberResponse.from(service.requestRestore(id, request == null ? null : request.reason(), auth.requireAccount(session)));
    }

    @DeleteMapping("/{id}/request-restore")
    @Operation(summary = "Hủy yêu cầu khôi phục nhân sự Crew", description = "Chỉ OPERATOR chủ sở hữu (BUSINESS).")
    public CrewMemberResponse cancelRestoreRequest(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        return CrewMemberResponse.from(service.cancelRestoreRequest(id, auth.requireAccount(session)));
    }

    @PutMapping("/{id}/reject-restore")
    @Operation(summary = "Từ chối yêu cầu khôi phục nhân sự Crew", description = "Chỉ MANAGER.")
    public CrewMemberResponse rejectRestoreRequest(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        return CrewMemberResponse.from(service.rejectRestoreRequest(id, auth.requireAccount(session)));
    }

    @DeleteMapping("/{id}")
    @Operation(summary = "Xóa mềm nhân sự Crew", description = "Chỉ MANAGER khi đã có yêu cầu xóa từ OPERATOR.")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        service.changeActive(id, false, auth.requireAccount(session));
    }

    @PutMapping("/{id}/restore")
    @Operation(summary = "Khôi phục nhân sự Crew", description = "Chỉ MANAGER khi đã có yêu cầu khôi phục từ OPERATOR.")
    public CrewMemberResponse restore(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        return CrewMemberResponse.from(service.changeActive(id, true, auth.requireAccount(session)));
    }

    @PutMapping("/{id}/verify")
    @Operation(summary = "Xác thực chứng chỉ nhân sự Crew", description = "Chỉ MANAGER (Nhà nước). Duyệt (VERIFIED), từ chối (REJECTED) hoặc thu hồi (REVOKED).")
    public CrewMemberResponse verify(@PathVariable UUID id, @RequestBody Map<String, String> body,
            @Parameter(hidden = true) HttpSession session) {
        String rawStatus = body == null ? null : body.get("status");
        if (rawStatus == null || rawStatus.isBlank()) throw new IllegalArgumentException("Vui lòng chọn trạng thái xác thực");
        vn.utm.common.enums.VerificationStatus status;
        try { status = vn.utm.common.enums.VerificationStatus.valueOf(rawStatus.trim().toUpperCase(Locale.ROOT)); }
        catch (IllegalArgumentException ex) { throw new IllegalArgumentException("Trạng thái xác thực không hợp lệ"); }
        return CrewMemberResponse.from(service.verify(id, status, body.get("verificationNote"), auth.requireAccount(session)));
    }
}
