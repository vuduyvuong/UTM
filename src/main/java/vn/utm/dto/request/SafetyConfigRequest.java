package vn.utm.dto.request;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.*;

public record SafetyConfigRequest(
        @Schema(description = "Mã cấu hình ngưỡng an toàn (duy nhất)")
        @NotBlank @Size(max = 50) String code,
        @Schema(description = "Tên bộ ngưỡng an toàn")
        @NotBlank @Size(max = 150) String name,
        @Schema(description = "Khoảng cách tách biệt ngang tối thiểu (mét)")
        @NotNull @Positive Double horizontalSeparationM,
        @Schema(description = "Khoảng cách tách biệt dọc tối thiểu (mét)")
        @NotNull @Positive Double verticalSeparationM,
        @Schema(description = "Thời gian đệm tối thiểu giữa hai chuyến bay (giây)")
        @NotNull @Min(0) Integer timeBufferSec,
        @Schema(description = "Trần độ cao tối đa cho phép (m AGL)")
        @NotNull @Positive Double maxAllowedAltitudeM,
        @Schema(description = "Ngưỡng độ cao tự động duyệt ở vùng xanh (m AGL)")
        @NotNull @Min(0) Double autoApproveMaxAltitudeM,
        @Schema(description = "Cho phép tự động duyệt khi bay dưới ngưỡng ở vùng xanh")
        Boolean allowAutoApproveGreenZone,
        @Schema(description = "Bắt buộc chứng chỉ khi bay trong vùng hạn chế")
        Boolean requireCertForRestricted,
        @Schema(description = "Mô tả quy tắc và căn cứ áp dụng")
        @Size(max = 500) String description) {
}
