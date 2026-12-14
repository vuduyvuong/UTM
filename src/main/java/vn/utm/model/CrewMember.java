package vn.utm.model;

import jakarta.persistence.*;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;
import vn.utm.common.enums.VerificationStatus;

@Entity
@Table(name = "crew_members")
public class CrewMember extends BaseEntity {
    @ManyToOne(optional = false)
    @JoinColumn(name = "operator_id", nullable = false)
    private UserAccount operator;

    @Column(nullable = false, length = 100)
    private String fullName;

    @Column(length = 20)
    private String phone;

    @Column(length = 100)
    private String email;

    @Column(length = 50)
    private String identityNumber;

    @Column(length = 100)
    private String certificateCode;

    @Column(length = 50)
    private String certificateType;

    private LocalDate certificateExpiry;

    @Enumerated(EnumType.STRING)
    @Column(length = 20)
    private VerificationStatus verificationStatus = VerificationStatus.PENDING;

    @org.hibernate.annotations.JdbcTypeCode(org.hibernate.type.SqlTypes.TIMESTAMP)
    private Instant verifiedAt;

    private UUID verifiedBy;

    @Column(length = 500)
    private String verificationNote;

    private Boolean deleteRequested = false;

    @org.hibernate.annotations.JdbcTypeCode(org.hibernate.type.SqlTypes.TIMESTAMP)
    private Instant deleteRequestedAt;

    private UUID deleteRequestedBy;

    @Column(length = 500)
    private String deleteRequestReason;

    private Boolean restoreRequested = false;

    @org.hibernate.annotations.JdbcTypeCode(org.hibernate.type.SqlTypes.TIMESTAMP)
    private Instant restoreRequestedAt;

    private UUID restoreRequestedBy;

    @Column(length = 500)
    private String restoreRequestReason;

    public UserAccount getOperator() { return operator; }
    public void setOperator(UserAccount operator) { this.operator = operator; }
    public String getFullName() { return fullName; }
    public void setFullName(String fullName) { this.fullName = fullName; }
    public String getPhone() { return phone; }
    public void setPhone(String phone) { this.phone = phone; }
    public String getEmail() { return email; }
    public void setEmail(String email) { this.email = email; }
    public String getIdentityNumber() { return identityNumber; }
    public void setIdentityNumber(String identityNumber) { this.identityNumber = identityNumber; }
    public String getCertificateCode() { return certificateCode; }
    public void setCertificateCode(String certificateCode) { this.certificateCode = certificateCode; }
    public String getCertificateType() { return certificateType; }
    public void setCertificateType(String certificateType) { this.certificateType = certificateType; }
    public LocalDate getCertificateExpiry() { return certificateExpiry; }
    public void setCertificateExpiry(LocalDate certificateExpiry) { this.certificateExpiry = certificateExpiry; }
    public VerificationStatus getVerificationStatus() {
        return verificationStatus == null ? VerificationStatus.PENDING : verificationStatus;
    }
    public void setVerificationStatus(VerificationStatus verificationStatus) { this.verificationStatus = verificationStatus; }
    public Instant getVerifiedAt() { return verifiedAt; }
    public void setVerifiedAt(Instant verifiedAt) { this.verifiedAt = verifiedAt; }
    public UUID getVerifiedBy() { return verifiedBy; }
    public void setVerifiedBy(UUID verifiedBy) { this.verifiedBy = verifiedBy; }
    public String getVerificationNote() { return verificationNote; }
    public void setVerificationNote(String verificationNote) { this.verificationNote = verificationNote; }
    public boolean isDeleteRequested() { return Boolean.TRUE.equals(deleteRequested); }
    public void setDeleteRequested(boolean deleteRequested) { this.deleteRequested = deleteRequested; }
    public Instant getDeleteRequestedAt() { return deleteRequestedAt; }
    public void setDeleteRequestedAt(Instant deleteRequestedAt) { this.deleteRequestedAt = deleteRequestedAt; }
    public UUID getDeleteRequestedBy() { return deleteRequestedBy; }
    public void setDeleteRequestedBy(UUID deleteRequestedBy) { this.deleteRequestedBy = deleteRequestedBy; }
    public String getDeleteRequestReason() { return deleteRequestReason; }
    public void setDeleteRequestReason(String deleteRequestReason) { this.deleteRequestReason = deleteRequestReason; }
    public void clearDeleteRequest() {
        this.deleteRequested = false;
        this.deleteRequestedAt = null;
        this.deleteRequestedBy = null;
        this.deleteRequestReason = null;
    }
    public boolean isRestoreRequested() { return Boolean.TRUE.equals(restoreRequested); }
    public void setRestoreRequested(boolean restoreRequested) { this.restoreRequested = restoreRequested; }
    public Instant getRestoreRequestedAt() { return restoreRequestedAt; }
    public void setRestoreRequestedAt(Instant restoreRequestedAt) { this.restoreRequestedAt = restoreRequestedAt; }
    public UUID getRestoreRequestedBy() { return restoreRequestedBy; }
    public void setRestoreRequestedBy(UUID restoreRequestedBy) { this.restoreRequestedBy = restoreRequestedBy; }
    public String getRestoreRequestReason() { return restoreRequestReason; }
    public void setRestoreRequestReason(String restoreRequestReason) { this.restoreRequestReason = restoreRequestReason; }
    public void clearRestoreRequest() {
        this.restoreRequested = false;
        this.restoreRequestedAt = null;
        this.restoreRequestedBy = null;
        this.restoreRequestReason = null;
    }
}
