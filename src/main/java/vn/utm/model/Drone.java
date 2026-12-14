package vn.utm.model;

import jakarta.persistence.*;

@Entity
@Table(name = "drones")
public class Drone extends BaseEntity {
    @ManyToOne(optional = false) @JoinColumn(name = "owner_id", nullable = false)
    private UserAccount owner;
    @Column(nullable = false, unique = true, length = 100)
    private String serialNumber;
    @Column(nullable = false, length = 100)
    private String model;
    @Enumerated(EnumType.STRING)
    @Column(length = 20)
    private vn.utm.common.enums.DroneType droneType;
    @Column(nullable = false)
    private Integer maxFlightTime;
    @Column(nullable = false)
    private Double maxSpeed;
    @Column(unique = true, length = 40)
    private String uvin;
    @Enumerated(EnumType.STRING)
    @Column(length = 20)
    private vn.utm.common.enums.RegistrationStatus registrationStatus = vn.utm.common.enums.RegistrationStatus.PENDING;
    @org.hibernate.annotations.JdbcTypeCode(org.hibernate.type.SqlTypes.TIMESTAMP)
    private java.time.Instant reviewedAt;
    private java.util.UUID reviewedBy;
    @Column(length = 500)
    private String reviewNote;
    private Boolean deleteRequested = false;
    @org.hibernate.annotations.JdbcTypeCode(org.hibernate.type.SqlTypes.TIMESTAMP)
    private java.time.Instant deleteRequestedAt;
    private java.util.UUID deleteRequestedBy;
    @Column(length = 500)
    private String deleteRequestReason;
    private Boolean restoreRequested = false;
    @org.hibernate.annotations.JdbcTypeCode(org.hibernate.type.SqlTypes.TIMESTAMP)
    private java.time.Instant restoreRequestedAt;
    private java.util.UUID restoreRequestedBy;
    @Column(length = 500)
    private String restoreRequestReason;
    public UserAccount getOwner() { return owner; }
    public void setOwner(UserAccount owner) { this.owner = owner; }
    public String getSerialNumber() { return serialNumber; }
    public void setSerialNumber(String serialNumber) { this.serialNumber = serialNumber; }
    public String getModel() { return model; }
    public void setModel(String model) { this.model = model; }
    public vn.utm.common.enums.DroneType getDroneType() { return droneType; }
    public void setDroneType(vn.utm.common.enums.DroneType droneType) { this.droneType = droneType; }
    public Integer getMaxFlightTime() { return maxFlightTime; }
    public void setMaxFlightTime(Integer maxFlightTime) { this.maxFlightTime = maxFlightTime; }
    public Double getMaxSpeed() { return maxSpeed; }
    public void setMaxSpeed(Double maxSpeed) { this.maxSpeed = maxSpeed; }
    public String getUvin() { return uvin; }
    public void setUvin(String uvin) { this.uvin = uvin; }
    public vn.utm.common.enums.RegistrationStatus getRegistrationStatus() {
        return registrationStatus == null ? vn.utm.common.enums.RegistrationStatus.PENDING : registrationStatus;
    }
    public void setRegistrationStatus(vn.utm.common.enums.RegistrationStatus registrationStatus) {
        this.registrationStatus = registrationStatus;
    }
    public java.time.Instant getReviewedAt() { return reviewedAt; }
    public void setReviewedAt(java.time.Instant reviewedAt) { this.reviewedAt = reviewedAt; }
    public java.util.UUID getReviewedBy() { return reviewedBy; }
    public void setReviewedBy(java.util.UUID reviewedBy) { this.reviewedBy = reviewedBy; }
    public String getReviewNote() { return reviewNote; }
    public void setReviewNote(String reviewNote) { this.reviewNote = reviewNote; }
    public boolean isDeleteRequested() { return Boolean.TRUE.equals(deleteRequested); }
    public void setDeleteRequested(boolean deleteRequested) { this.deleteRequested = deleteRequested; }
    public java.time.Instant getDeleteRequestedAt() { return deleteRequestedAt; }
    public void setDeleteRequestedAt(java.time.Instant deleteRequestedAt) { this.deleteRequestedAt = deleteRequestedAt; }
    public java.util.UUID getDeleteRequestedBy() { return deleteRequestedBy; }
    public void setDeleteRequestedBy(java.util.UUID deleteRequestedBy) { this.deleteRequestedBy = deleteRequestedBy; }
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
    public java.time.Instant getRestoreRequestedAt() { return restoreRequestedAt; }
    public void setRestoreRequestedAt(java.time.Instant restoreRequestedAt) { this.restoreRequestedAt = restoreRequestedAt; }
    public java.util.UUID getRestoreRequestedBy() { return restoreRequestedBy; }
    public void setRestoreRequestedBy(java.util.UUID restoreRequestedBy) { this.restoreRequestedBy = restoreRequestedBy; }
    public String getRestoreRequestReason() { return restoreRequestReason; }
    public void setRestoreRequestReason(String restoreRequestReason) { this.restoreRequestReason = restoreRequestReason; }
    public void clearRestoreRequest() {
        this.restoreRequested = false;
        this.restoreRequestedAt = null;
        this.restoreRequestedBy = null;
        this.restoreRequestReason = null;
    }
}
