package vn.utm.controller;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpSession;
import java.util.*;
import org.springframework.web.bind.annotation.*;
import vn.utm.common.enums.RegistrationStatus;
import vn.utm.dto.response.DroneResponse;
import vn.utm.service.*;

@RestController
@RequestMapping("/api/drones")
@Tag(name = "UAV", description = "Thẩm định định danh UAV (UVIN) cho Manager.")
public class DroneRegistryController {
    private final DroneService service;
    private final AuthService auth;

    public DroneRegistryController(DroneService service, AuthService auth) {
        this.service = service;
        this.auth = auth;
    }

    @PutMapping("/{id}/review")
    @Operation(summary = "Thẩm định định danh UAV (UVIN)", description = "Chỉ MANAGER (Nhà nước). Duyệt (APPROVED) tự động cấp mã UVIN; từ chối (REJECTED) hoặc thu hồi (REVOKED) nếu vi phạm.")
    public DroneResponse review(@PathVariable UUID id, @RequestBody Map<String, String> body,
            @Parameter(hidden = true) HttpSession session) {
        String rawStatus = body == null ? null : body.get("status");
        if (rawStatus == null || rawStatus.isBlank()) {
            throw new IllegalArgumentException("Vui lòng chọn trạng thái thẩm định");
        }
        RegistrationStatus status;
        try {
            status = RegistrationStatus.valueOf(rawStatus.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw new IllegalArgumentException("Trạng thái thẩm định không hợp lệ");
        }
        return DroneResponse
                .from(service.reviewDrone(id, status, body.get("reviewNote"), auth.requireAccount(session)));
    }
}
