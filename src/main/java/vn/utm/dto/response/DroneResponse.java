package vn.utm.dto.response;
import java.time.Instant;
import java.util.UUID;
import vn.utm.common.enums.*;
import vn.utm.model.Drone;
public record DroneResponse(
        UUID id,
        Instant createdAt,
        Instant updatedAt,
        UUID createdBy,
        UUID updatedBy,
        Instant deletedAt,
        UUID deletedBy,
        boolean isActive,
        UserAccountResponse owner,
        String serialNumber,
        String model,
        DroneType droneType,
        Integer maxFlightTime,
        Double maxSpeed,
        String uvin,
        RegistrationStatus registrationStatus,
        Instant reviewedAt,
        UUID reviewedBy,
        String reviewNote,
        boolean deleteRequested,
        Instant deleteRequestedAt,
        UUID deleteRequestedBy,
        String deleteRequestReason,
        boolean restoreRequested,
        Instant restoreRequestedAt,
        UUID restoreRequestedBy,
        String restoreRequestReason) {
    public static DroneResponse from(Drone entity) {
        if (entity == null) return null;
        return new DroneResponse(
                entity.getId(),
                entity.getCreatedAt(),
                entity.getUpdatedAt(),
                entity.getCreatedBy(),
                entity.getUpdatedBy(),
                entity.getDeletedAt(),
                entity.getDeletedBy(),
                entity.isActive(),
                UserAccountResponse.from(entity.getOwner()),
                entity.getSerialNumber(),
                entity.getModel(),
                entity.getDroneType(),
                entity.getMaxFlightTime(),
                entity.getMaxSpeed(),
                entity.getUvin(),
                entity.getRegistrationStatus(),
                entity.getReviewedAt(),
                entity.getReviewedBy(),
                entity.getReviewNote(),
                entity.isDeleteRequested(),
                entity.getDeleteRequestedAt(),
                entity.getDeleteRequestedBy(),
                entity.getDeleteRequestReason(),
                entity.isRestoreRequested(),
                entity.getRestoreRequestedAt(),
                entity.getRestoreRequestedBy(),
                entity.getRestoreRequestReason());
    }
}
