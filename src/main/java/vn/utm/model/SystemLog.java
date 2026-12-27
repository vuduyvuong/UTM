package vn.utm.model;

import jakarta.persistence.*;

@Entity
@Table(name = "system_logs")
public class SystemLog extends BaseEntity {
    @ManyToOne @JoinColumn(name = "user_id")
    private UserAccount user;
    @Column(nullable = false, length = 50)
    private String actionType;
    @Lob @org.hibernate.annotations.Nationalized
    private String details;
    @Column(length = 64)
    private String ipAddress;
    @Column(length = 64)
    private String targetType;
    @Column(length = 255)
    private String targetLabel;
    @Lob @org.hibernate.annotations.Nationalized
    private String beforePayload;
    @Lob @org.hibernate.annotations.Nationalized
    private String afterPayload;
    public UserAccount getUser() { return user; }
    public void setUser(UserAccount user) { this.user = user; }
    public String getActionType() { return actionType; }
    public void setActionType(String actionType) { this.actionType = actionType; }
    public String getDetails() { return details; }
    public void setDetails(String details) { this.details = details; }
    public String getIpAddress() { return ipAddress; }
    public void setIpAddress(String ipAddress) { this.ipAddress = ipAddress; }
    public String getTargetType() { return targetType; }
    public void setTargetType(String targetType) { this.targetType = targetType; }
    public String getTargetLabel() { return targetLabel; }
    public void setTargetLabel(String targetLabel) { this.targetLabel = targetLabel; }
    public String getBeforePayload() { return beforePayload; }
    public void setBeforePayload(String beforePayload) { this.beforePayload = beforePayload; }
    public String getAfterPayload() { return afterPayload; }
    public void setAfterPayload(String afterPayload) { this.afterPayload = afterPayload; }
}
