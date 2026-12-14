package vn.utm.dto.request;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.*;

public record ProfileUpdateRequest(
        @NotBlank @Size(max = 100) String fullName,
        @NotBlank @Email @Size(max = 100) String email,
        @NotBlank @Pattern(regexp = "^[0-9+ .-]{8,20}$") String phone,
        @Size(max = 255) String avatarUrl,
        @Size(max = 255) String companyName,
        @Size(max = 100) String representative,
        @Size(max = 255) String address,
        @Size(max = 100) String licenseNumber,
        @Schema(format = "password", accessMode = Schema.AccessMode.WRITE_ONLY, description = "Bắt buộc khi đổi mật khẩu")
        String currentPassword,
        @Schema(format = "password", accessMode = Schema.AccessMode.WRITE_ONLY, description = "Mật khẩu mới (tùy chọn, 8–72 ký tự)")
        @Size(min = 8, max = 72) String newPassword) {
}
