package vn.utm.dto.response;

import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;
import vn.utm.model.CrewMember;

public record CrewMemberResponse(
        UUID id,
        Instant createdAt,
        Instant updatedAt,
        UUID createdBy,
        UUID updatedBy,
        Instant deletedAt,
        UUID deletedBy,
        boolean isActive,
        UUID operatorId,
        String operatorName,
        String fullName,
        String phone,
        String email,
        String identityNumber,
        String certificateCode,
        String certificateType,
        LocalDate certificateExpiry,
        vn.utm.common.enums.VerificationStatus verificationStatus,
        Instant verifiedAt,
        UUID verifiedBy,
        String verificationNote,
        boolean deleteRequested,
        Instant deleteRequestedAt,
        UUID deleteRequestedBy,
        String deleteRequestReason,
        boolean restoreRequested,
        Instant restoreRequestedAt,
        UUID restoreRequestedBy,
        String restoreRequestReason) {
    public static CrewMemberResponse from(CrewMember c) {
        if (c == null) return null;
        return new CrewMemberResponse(
                c.getId(), c.getCreatedAt(), c.getUpdatedAt(), c.getCreatedBy(), c.getUpdatedBy(),
                c.getDeletedAt(), c.getDeletedBy(), c.isActive(),
                c.getOperator() != null ? c.getOperator().getId() : null,
                c.getOperator() != null ? c.getOperator().displayName() : null,
                c.getFullName(), c.getPhone(), c.getEmail(), c.getIdentityNumber(),
                c.getCertificateCode(), c.getCertificateType(), c.getCertificateExpiry(),
                c.getVerificationStatus(), c.getVerifiedAt(), c.getVerifiedBy(), c.getVerificationNote(),
                c.isDeleteRequested(), c.getDeleteRequestedAt(), c.getDeleteRequestedBy(), c.getDeleteRequestReason(),
                c.isRestoreRequested(), c.getRestoreRequestedAt(), c.getRestoreRequestedBy(), c.getRestoreRequestReason());
    }
}
