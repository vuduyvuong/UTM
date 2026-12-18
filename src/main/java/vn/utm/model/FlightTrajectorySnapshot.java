package vn.utm.model;

import jakarta.persistence.*;
import java.time.Instant;
import vn.utm.common.enums.SnapshotFlushReason;

/**
 * Bản ghi snapshot hành trình bay thực tế theo cửa sổ thời gian (Windows Recall pattern),
 * lưu các điểm đổi hướng/sự kiện đã nén bằng Thresholding + Ramer-Douglas-Peucker (RDP).
 */
@Entity
@Table(
        name = "flight_trajectory_snapshots",
        uniqueConstraints = @UniqueConstraint(
                name = "ux_snapshot_flight_window",
                columnNames = {"flight_id", "window_index"}
        ),
        indexes = @Index(
                name = "ix_snapshot_flight_window",
                columnList = "flight_id, window_index"
        )
)
public class FlightTrajectorySnapshot extends BaseEntity {
    @ManyToOne(optional = false)
    @JoinColumn(name = "flight_id", nullable = false)
    private FlightPlan flight;

    @ManyToOne(optional = false)
    @JoinColumn(name = "drone_id", nullable = false)
    private Drone drone;

    @Column(name = "window_index", nullable = false)
    private int windowIndex;

    @Column(name = "window_start_utc", nullable = false)
    @org.hibernate.annotations.JdbcTypeCode(org.hibernate.type.SqlTypes.TIMESTAMP)
    private Instant windowStartUtc;

    @Column(name = "window_end_utc", nullable = false)
    @org.hibernate.annotations.JdbcTypeCode(org.hibernate.type.SqlTypes.TIMESTAMP)
    private Instant windowEndUtc;

    private Double endLatitude;
    private Double endLongitude;
    private Double endAltitude;
    private Double endHeading;
    private Double endSpeed;

    @Lob
    @org.hibernate.annotations.Nationalized
    @Column(name = "events_json", nullable = false)
    private String eventsJson = "[]";

    @Column(name = "raw_point_count", nullable = false)
    private int rawPointCount;

    @Column(name = "retained_point_count", nullable = false)
    private int retainedPointCount;

    @Enumerated(EnumType.STRING)
    @Column(name = "flush_reason", nullable = false, length = 30)
    private SnapshotFlushReason flushReason = SnapshotFlushReason.PERIODIC;

    public FlightPlan getFlight() { return flight; }
    public void setFlight(FlightPlan flight) { this.flight = flight; }

    public Drone getDrone() { return drone; }
    public void setDrone(Drone drone) { this.drone = drone; }

    public int getWindowIndex() { return windowIndex; }
    public void setWindowIndex(int windowIndex) { this.windowIndex = windowIndex; }

    public Instant getWindowStartUtc() { return windowStartUtc; }
    public void setWindowStartUtc(Instant windowStartUtc) { this.windowStartUtc = windowStartUtc; }

    public Instant getWindowEndUtc() { return windowEndUtc; }
    public void setWindowEndUtc(Instant windowEndUtc) { this.windowEndUtc = windowEndUtc; }

    public Double getEndLatitude() { return endLatitude; }
    public void setEndLatitude(Double endLatitude) { this.endLatitude = endLatitude; }

    public Double getEndLongitude() { return endLongitude; }
    public void setEndLongitude(Double endLongitude) { this.endLongitude = endLongitude; }

    public Double getEndAltitude() { return endAltitude; }
    public void setEndAltitude(Double endAltitude) { this.endAltitude = endAltitude; }

    public Double getEndHeading() { return endHeading; }
    public void setEndHeading(Double endHeading) { this.endHeading = endHeading; }

    public Double getEndSpeed() { return endSpeed; }
    public void setEndSpeed(Double endSpeed) { this.endSpeed = endSpeed; }

    public String getEventsJson() { return eventsJson; }
    public void setEventsJson(String eventsJson) { this.eventsJson = eventsJson; }

    public int getRawPointCount() { return rawPointCount; }
    public void setRawPointCount(int rawPointCount) { this.rawPointCount = rawPointCount; }

    public int getRetainedPointCount() { return retainedPointCount; }
    public void setRetainedPointCount(int retainedPointCount) { this.retainedPointCount = retainedPointCount; }

    public SnapshotFlushReason getFlushReason() { return flushReason; }
    public void setFlushReason(SnapshotFlushReason flushReason) { this.flushReason = flushReason; }
}
