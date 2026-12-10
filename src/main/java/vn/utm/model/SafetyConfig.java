package vn.utm.model;

import jakarta.persistence.*;

@Entity
@Table(name = "safety_configs")
public class SafetyConfig extends BaseEntity {
    @Column(nullable = false, unique = true, length = 50)
    private String code;

    @Column(nullable = false, length = 150)
    private String name;

    @Column(nullable = false)
    private double horizontalSeparationM = 50.0;

    @Column(nullable = false)
    private double verticalSeparationM = 20.0;

    @Column(nullable = false)
    private int timeBufferSec = 60;

    @Column(nullable = false)
    private double maxAllowedAltitudeM = 120.0;

    @Column(nullable = false)
    private double autoApproveMaxAltitudeM = 50.0;

    @Column(nullable = false)
    private boolean allowAutoApproveGreenZone = true;

    @Column(nullable = false)
    private boolean requireCertForRestricted = true;

    @Column(length = 500)
    private String description;

    @ManyToOne
    @JoinColumn(name = "user_id")
    private UserAccount user;

    public String getCode() { return code; }
    public void setCode(String code) { this.code = code; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public double getHorizontalSeparationM() { return horizontalSeparationM; }
    public void setHorizontalSeparationM(double horizontalSeparationM) { this.horizontalSeparationM = horizontalSeparationM; }
    public double getVerticalSeparationM() { return verticalSeparationM; }
    public void setVerticalSeparationM(double verticalSeparationM) { this.verticalSeparationM = verticalSeparationM; }
    public int getTimeBufferSec() { return timeBufferSec; }
    public void setTimeBufferSec(int timeBufferSec) { this.timeBufferSec = timeBufferSec; }
    public double getMaxAllowedAltitudeM() { return maxAllowedAltitudeM; }
    public void setMaxAllowedAltitudeM(double maxAllowedAltitudeM) { this.maxAllowedAltitudeM = maxAllowedAltitudeM; }
    public double getAutoApproveMaxAltitudeM() { return autoApproveMaxAltitudeM; }
    public void setAutoApproveMaxAltitudeM(double autoApproveMaxAltitudeM) { this.autoApproveMaxAltitudeM = autoApproveMaxAltitudeM; }
    public boolean isAllowAutoApproveGreenZone() { return allowAutoApproveGreenZone; }
    public void setAllowAutoApproveGreenZone(boolean allowAutoApproveGreenZone) { this.allowAutoApproveGreenZone = allowAutoApproveGreenZone; }
    public boolean isRequireCertForRestricted() { return requireCertForRestricted; }
    public void setRequireCertForRestricted(boolean requireCertForRestricted) { this.requireCertForRestricted = requireCertForRestricted; }
    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }
    public UserAccount getUser() { return user; }
    public void setUser(UserAccount user) { this.user = user; }
}
