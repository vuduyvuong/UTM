package vn.utm.dto.request;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.time.LocalDate;

public record CrewMemberRequest(
        @Schema(description = "Họ và tên người điều khiển drone")
        @NotBlank @Size(max = 100) String fullName,
        @Schema(description = "Số điện thoại liên hệ")
        @Size(max = 20) String phone,
        @Schema(description = "Email liên hệ")
        @Email @Size(max = 100) String email,
        @Schema(description = "Số CCCD/CMND")
        @Size(max = 50) String identityNumber,
        @Schema(description = "Mã chứng chỉ/bằng lái cơ bản")
        @Size(max = 100) String certificateCode,
        @Schema(description = "Loại chứng chỉ cơ bản (vd: RPIC, VLOS, BVLOS, NIGHT_OPS)")
        @Size(max = 50) String certificateType,
        @Schema(description = "Ngày hết hạn chứng chỉ (YYYY-MM-DD)")
        LocalDate certificateExpiry) {
}
