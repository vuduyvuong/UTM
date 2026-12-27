package vn.utm.model;

import jakarta.persistence.*;

@Entity
@Table(name = "vertiports")
public class Vertiport extends BaseEntity {
    @Column(nullable = false, unique = true, length = 50)
    private String code;

    @Column(nullable = false, length = 160)
    private String name;

    @Column(nullable = false, length = 30)
    private String padType = "ROOFTOP_MULTIROTOR"; // ROOFTOP_MULTIROTOR, GROUND_FIXED_WING, VTOL_HYBRID

    @Column(nullable = false)
    private double latitude;

    @Column(nullable = false)
    private double longitude;

    @Column(nullable = false)
    private double elevationM = 0.0;

    @Column(nullable = false)
    private double widthM = 14.0;

    @Column(nullable = false)
    private double lengthM = 14.0;

    @Column(nullable = false)
    private double yawDeg = 0.0;

    @Column(nullable = false)
    private double maxUavWeightKg = 25.0;

    @Column(nullable = false)
    private int capacity = 2;

    @Column(length = 255)
    private String address;

    @Column(length = 500)
    private String description;

    @Column(nullable = false, length = 20)
    private String approvalStatus = "PENDING"; // PENDING, APPROVED, REJECTED

    @Column(length = 300)
    private String approvalNote;

    @Column(length = 80)
    private String approvedBy;

    @ManyToOne(fetch = FetchType.EAGER)
    @JoinColumn(name = "owner_id")
    private UserAccount owner;

    public String getCode() {
        return code;
    }

    public void setCode(String code) {
        this.code = code;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public String getPadType() {
        return padType;
    }

    public void setPadType(String padType) {
        this.padType = padType;
    }

    public double getLatitude() {
        return latitude;
    }

    public void setLatitude(double latitude) {
        this.latitude = latitude;
    }

    public double getLongitude() {
        return longitude;
    }

    public void setLongitude(double longitude) {
        this.longitude = longitude;
    }

    public double getElevationM() {
        return elevationM;
    }

    public void setElevationM(double elevationM) {
        this.elevationM = elevationM;
    }

    public double getWidthM() {
        return widthM;
    }

    public void setWidthM(double widthM) {
        this.widthM = widthM;
    }

    public double getLengthM() {
        return lengthM;
    }

    public void setLengthM(double lengthM) {
        this.lengthM = lengthM;
    }

    public double getYawDeg() {
        return yawDeg;
    }

    public void setYawDeg(double yawDeg) {
        this.yawDeg = yawDeg;
    }

    public double getMaxUavWeightKg() {
        return maxUavWeightKg;
    }

    public void setMaxUavWeightKg(double maxUavWeightKg) {
        this.maxUavWeightKg = maxUavWeightKg;
    }

    public int getCapacity() {
        return capacity;
    }

    public void setCapacity(int capacity) {
        this.capacity = capacity;
    }

    public String getAddress() {
        return address;
    }

    public void setAddress(String address) {
        this.address = address;
    }

    public String getDescription() {
        return description;
    }

    public void setDescription(String description) {
        this.description = description;
    }

    public String getApprovalStatus() {
        return approvalStatus;
    }

    public void setApprovalStatus(String approvalStatus) {
        this.approvalStatus = approvalStatus;
    }

    public String getApprovalNote() {
        return approvalNote;
    }

    public void setApprovalNote(String approvalNote) {
        this.approvalNote = approvalNote;
    }

    public String getApprovedBy() {
        return approvedBy;
    }

    public void setApprovedBy(String approvedBy) {
        this.approvedBy = approvedBy;
    }

    public UserAccount getOwner() {
        return owner;
    }

    public void setOwner(UserAccount owner) {
        this.owner = owner;
    }
}
