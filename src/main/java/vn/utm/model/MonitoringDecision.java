package vn.utm.model;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

/**
 * Bản ghi lưu trữ vĩnh viễn các quyết định điều phối từ Khối 4 (/api/integration/monitoring-decisions)
 * cùng trạng thái xác nhận/can thiệp trên Khối 1.
 */
@Entity
@Table(
        name = "monitoring_decisions",
        uniqueConstraints = @UniqueConstraint(name = "ux_monitoring_decision_id", columnNames = "decision_id"),
        indexes = {
                @Index(name = "ix_monitoring_decision_received", columnList = "is_active, received_at_utc"),
                @Index(name = "ix_monitoring_decision_flight", columnList = "flight_id")
        }
)
public class MonitoringDecision extends BaseEntity {
    @Column(name = "decision_id", nullable = false, length = 64)
    private String decisionId;

    @Column(name = "flight_id")
    private UUID flightId;

    @Column(name = "drone_id", nullable = false, length = 100)
    private String droneId;

    @Column(length = 100)
    private String callsign;

    @Column(name = "action_type", length = 50)
    private String actionType;

    @Column(name = "decision_status", length = 30)
    private String decisionStatus;

    @Column(name = "instruction_summary", length = 500)
    private String instructionSummary;

    @Column(length = 500)
    private String reason;

    @Lob
    @org.hibernate.annotations.Nationalized
    @Column(name = "parameters_json")
    private String parametersJson;

    @Column(name = "timestamp_utc")
    @org.hibernate.annotations.JdbcTypeCode(org.hibernate.type.SqlTypes.TIMESTAMP)
    private Instant timestampUtc;

    @Column(name = "received_at_utc", nullable = false)
    @org.hibernate.annotations.JdbcTypeCode(org.hibernate.type.SqlTypes.TIMESTAMP)
    private Instant receivedAtUtc;

    @Column(name = "handling_status", nullable = false, length = 30)
    private String handlingStatus = "PENDING_ACTION";

    @Column(name = "handled_by", length = 100)
    private String handledBy;

    @Column(name = "handled_at_utc")
    @org.hibernate.annotations.JdbcTypeCode(org.hibernate.type.SqlTypes.TIMESTAMP)
    private Instant handledAtUtc;

    @Column(name = "handling_note", length = 500)
    private String handlingNote;

    public String getDecisionId() { return decisionId; }
    public void setDecisionId(String decisionId) { this.decisionId = decisionId; }
    public UUID getFlightId() { return flightId; }
    public void setFlightId(UUID flightId) { this.flightId = flightId; }
    public String getDroneId() { return droneId; }
    public void setDroneId(String droneId) { this.droneId = droneId; }
    public String getCallsign() { return callsign; }
    public void setCallsign(String callsign) { this.callsign = callsign; }
    public String getActionType() { return actionType; }
    public void setActionType(String actionType) { this.actionType = actionType; }
    public String getDecisionStatus() { return decisionStatus; }
    public void setDecisionStatus(String decisionStatus) { this.decisionStatus = decisionStatus; }
    public String getInstructionSummary() { return instructionSummary; }
    public void setInstructionSummary(String instructionSummary) { this.instructionSummary = instructionSummary; }
    public String getReason() { return reason; }
    public void setReason(String reason) { this.reason = reason; }
    public String getParametersJson() { return parametersJson; }
    public void setParametersJson(String parametersJson) { this.parametersJson = parametersJson; }
    public Instant getTimestampUtc() { return timestampUtc; }
    public void setTimestampUtc(Instant timestampUtc) { this.timestampUtc = timestampUtc; }
    public Instant getReceivedAtUtc() { return receivedAtUtc; }
    public void setReceivedAtUtc(Instant receivedAtUtc) { this.receivedAtUtc = receivedAtUtc; }
    public String getHandlingStatus() { return handlingStatus; }
    public void setHandlingStatus(String handlingStatus) { this.handlingStatus = handlingStatus; }
    public String getHandledBy() { return handledBy; }
    public void setHandledBy(String handledBy) { this.handledBy = handledBy; }
    public Instant getHandledAtUtc() { return handledAtUtc; }
    public void setHandledAtUtc(Instant handledAtUtc) { this.handledAtUtc = handledAtUtc; }
    public String getHandlingNote() { return handlingNote; }
    public void setHandlingNote(String handlingNote) { this.handlingNote = handlingNote; }
}
