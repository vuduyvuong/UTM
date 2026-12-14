package vn.utm.dto.request;

import jakarta.validation.constraints.Size;

public record DeleteRequestDto(
        @Size(max = 500, message = "Lý do yêu cầu xóa tối đa 500 ký tự")
        String reason) {
}
