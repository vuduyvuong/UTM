package vn.utm.integration;

import java.time.Instant;
import java.util.*;
import org.springframework.stereotype.Service;
import vn.utm.model.*;

/** Shared payload builder and non-blocking push helper for Khối 4 (:8000) sync. */
@Service
public class Khoi4SyncService {
    private final MonitoringHttpClient monitoring;

    public Khoi4SyncService(MonitoringHttpClient monitoring) {
        this.monitoring = monitoring;
    }

    public Map<String, Object> toGeozoneMap(Geozone z) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("id", z.getId());
        item.put("code", z.getCode());
        item.put("name", z.getName());
        item.put("zoneType", z.getZoneType());
        item.put("category", z.getCategory());
        item.put("centerLat", z.getCenterLat());
        item.put("centerLng", z.getCenterLng());
        item.put("radiusMeters", z.getRadiusMeters());
        item.put("minAltitudeM", z.getMinAltitudeM());
        item.put("maxAltitudeM", z.getMaxAltitudeM());
        item.put("description", z.getDescription());
        item.put("effectiveFrom", z.getEffectiveFrom());
        item.put("effectiveTo", z.getEffectiveTo());
        item.put("active", z.isActive() && z.getDeletedAt() == null);
        item.put("updatedAt", z.getUpdatedAt());
        return item;
    }

    public Map<String, Object> toSafetyConfigMap(SafetyConfig c) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("id", c.getId());
        item.put("code", c.getCode());
        item.put("name", c.getName());
        item.put("horizontalSeparationM", c.getHorizontalSeparationM());
        item.put("verticalSeparationM", c.getVerticalSeparationM());
        item.put("timeBufferSec", c.getTimeBufferSec());
        item.put("maxAllowedAltitudeM", c.getMaxAllowedAltitudeM());
        item.put("autoApproveMaxAltitudeM", c.getAutoApproveMaxAltitudeM());
        item.put("allowAutoApproveGreenZone", c.isAllowAutoApproveGreenZone());
        item.put("requireCertForRestricted", c.isRequireCertForRestricted());
        item.put("description", c.getDescription());
        item.put("active", c.isActive() && c.getDeletedAt() == null);
        item.put("updatedAt", c.getUpdatedAt());
        return item;
    }

    public Map<String, Object> toDroneMap(Drone d) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("droneId", d.getId());
        item.put("serialNumber", d.getSerialNumber());
        item.put("uvin", d.getUvin());
        item.put("registrationStatus", d.getRegistrationStatus() != null ? d.getRegistrationStatus().name() : null);
        item.put("reviewNote", d.getReviewNote());
        item.put("reviewedAt", d.getReviewedAt());
        item.put("model", d.getModel());
        item.put("droneType", d.getDroneType());
        item.put("maxSpeed", d.getMaxSpeed());
        item.put("maxFlightTime", d.getMaxFlightTime());
        item.put("ownerId", d.getOwner() != null ? d.getOwner().getId() : null);
        item.put("ownerUsername", d.getOwner() != null ? d.getOwner().getUsername() : null);
        item.put("ownerName", d.getOwner() != null
                ? (d.getOwner().getCompanyName() != null ? d.getOwner().getCompanyName() : d.getOwner().getFullName())
                : null);
        item.put("active", d.isActive() && d.getDeletedAt() == null);
        return item;
    }

    public Map<String, Object> toCrewMap(CrewMember m) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("id", m.getId());
        item.put("operatorId", m.getOperator() != null ? m.getOperator().getId() : null);
        item.put("operatorName", m.getOperator() != null
                ? (m.getOperator().getCompanyName() != null ? m.getOperator().getCompanyName() : m.getOperator().getFullName())
                : null);
        item.put("fullName", m.getFullName());
        item.put("phone", m.getPhone());
        item.put("email", m.getEmail());
        item.put("certificateCode", m.getCertificateCode());
        item.put("certificateType", m.getCertificateType());
        item.put("certificateExpiry", m.getCertificateExpiry());
        item.put("verificationStatus", m.getVerificationStatus() != null ? m.getVerificationStatus().name() : null);
        item.put("verificationNote", m.getVerificationNote());
        item.put("verifiedAt", m.getVerifiedAt());
        item.put("active", m.isActive() && m.getDeletedAt() == null);
        return item;
    }

    public Map<String, Object> toVertiportMap(Vertiport v) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("id", v.getId());
        item.put("code", v.getCode());
        item.put("name", v.getName());
        item.put("padType", v.getPadType());
        item.put("latitude", v.getLatitude());
        item.put("longitude", v.getLongitude());
        item.put("elevationM", v.getElevationM());
        item.put("widthM", v.getWidthM());
        item.put("lengthM", v.getLengthM());
        item.put("yawDeg", v.getYawDeg());
        item.put("maxUavWeightKg", v.getMaxUavWeightKg());
        item.put("capacity", v.getCapacity());
        item.put("address", v.getAddress());
        item.put("description", v.getDescription());
        item.put("approvalStatus", v.getApprovalStatus());
        item.put("approvalNote", v.getApprovalNote());
        item.put("approvedBy", v.getApprovedBy());
        item.put("active", v.isActive() && v.getDeletedAt() == null);
        item.put("createdAt", v.getCreatedAt());
        item.put("updatedAt", v.getUpdatedAt());
        return item;
    }

    public void pushGeozone(String eventType, Geozone z) {
        monitoring.pushMonitoringEventAsync("/api/integration/geozones",
                envelope(eventType, "geozone", toGeozoneMap(z)));
    }

    public void pushSafetyConfig(String eventType, SafetyConfig c) {
        monitoring.pushMonitoringEventAsync("/api/integration/safety-configs",
                envelope(eventType, "safetyConfig", toSafetyConfigMap(c)));
    }

    public void pushDrone(String eventType, Drone d) {
        monitoring.pushMonitoringEventAsync("/api/integration/drones",
                envelope(eventType, "drone", toDroneMap(d)));
    }

    public void pushCrew(String eventType, CrewMember m) {
        monitoring.pushMonitoringEventAsync("/api/integration/crew",
                envelope(eventType, "crewMember", toCrewMap(m)));
    }

    public void pushVertiport(String eventType, Vertiport v) {
        monitoring.pushMonitoringEventAsync("/api/integration/vertiports",
                envelope(eventType, "vertiport", toVertiportMap(v)));
    }

    private Map<String, Object> envelope(String eventType, String key, Map<String, Object> data) {
        Map<String, Object> env = new LinkedHashMap<>();
        env.put("schemaVersion", "1.0");
        env.put("eventId", UUID.randomUUID());
        env.put("eventType", eventType);
        env.put("occurredAt", Instant.now());
        env.put(key, data);
        return env;
    }
}
