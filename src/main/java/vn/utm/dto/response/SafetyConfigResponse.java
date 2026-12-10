package vn.utm.dto.response;

import java.time.Instant;
import java.util.UUID;
import vn.utm.model.SafetyConfig;

public record SafetyConfigResponse(
        UUID id,
        Instant createdAt,
        Instant updatedAt,
        UUID createdBy,
        UUID updatedBy,
        Instant deletedAt,
        UUID deletedBy,
        boolean isActive,
        String code,
        String name,
        double horizontalSeparationM,
        double verticalSeparationM,
        int timeBufferSec,
        double maxAllowedAltitudeM,
        double autoApproveMaxAltitudeM,
        boolean allowAutoApproveGreenZone,
        boolean requireCertForRestricted,
        String description,
        UUID userId,
        String createdByUsername) {
    public static SafetyConfigResponse from(SafetyConfig c) {
        if (c == null) return null;
        return new SafetyConfigResponse(
                c.getId(), c.getCreatedAt(), c.getUpdatedAt(), c.getCreatedBy(), c.getUpdatedBy(),
                c.getDeletedAt(), c.getDeletedBy(), c.isActive(),
                c.getCode(), c.getName(),
                c.getHorizontalSeparationM(), c.getVerticalSeparationM(), c.getTimeBufferSec(),
                c.getMaxAllowedAltitudeM(), c.getAutoApproveMaxAltitudeM(),
                c.isAllowAutoApproveGreenZone(), c.isRequireCertForRestricted(),
                c.getDescription(),
                c.getUser() != null ? c.getUser().getId() : null,
                c.getUser() != null ? c.getUser().getUsername() : null);
    }
}
