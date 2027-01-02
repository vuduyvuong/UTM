package vn.utm.service;

import com.fasterxml.jackson.databind.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.utm.common.enums.AccountType;
import vn.utm.common.enums.FlightStatus;
import vn.utm.common.enums.RegistrationStatus;
import vn.utm.common.enums.VerificationStatus;
import vn.utm.dto.request.*;
import vn.utm.integration.FlightIntegrationService;
import vn.utm.model.*;
import vn.utm.repository.*;
import java.time.*;
import java.time.format.DateTimeParseException;
import java.util.*;

@Service
@Transactional
public class FlightPlanService {
    private final DroneRepository drones;
    private final FlightPlanRepository flights;
    private final CrewMemberRepository crewMembers;
    private final AuthService auth;
    private final ObjectMapper mapper;
    private final FlightIntegrationService integration;
    private final FlightTrajectoryRecallService recall;
    private final SafetyConfigRepository safetyConfigs;
    private final GeozoneRepository geozones;
    private final VertiportRepository vertiports;
    private final SystemLogService systemLogs;

    public FlightPlanService(DroneRepository drones, FlightPlanRepository flights, CrewMemberRepository crewMembers,
            AuthService auth, ObjectMapper mapper, FlightIntegrationService integration,
            FlightTrajectoryRecallService recall, SafetyConfigRepository safetyConfigs, GeozoneRepository geozones,
            VertiportRepository vertiports, SystemLogService systemLogs) {
        this.drones = drones;
        this.flights = flights;
        this.crewMembers = crewMembers;
        this.auth = auth;
        this.mapper = mapper;
        this.integration = integration;
        this.recall = recall;
        this.safetyConfigs = safetyConfigs;
        this.geozones = geozones;
        this.vertiports = vertiports;
        this.systemLogs = systemLogs;
    }

    private <T extends BaseEntity> T live(T entity) {
        if (!entity.isActive() || entity.getDeletedAt() != null)
            throw new NoSuchElementException("Bản ghi không còn hoạt động");
        return entity;
    }

    public FlightPlan flight(UUID id, UserAccount actor) {
        FlightPlan flight = flights.findById(id)
                .orElseThrow(() -> new NoSuchElementException("Không tìm thấy kế hoạch bay"));
        if (!"ADMIN".equals(actor.getRole().getCode())) {
            requireOperationalOwner(flight.getOperator().getId(), actor);
        }
        return flight;
    }

    private void requireOperationalOwner(UUID ownerId, UserAccount actor) {
        if (!"MANAGER".equals(actor.getRole().getCode()) && !ownerId.equals(actor.getId()))
            auth.deny();
    }

    private FlightPlan editableFlight(UUID id, UserAccount actor) {
        FlightPlan flight = flights.findForUpdate(id)
                .orElseThrow(() -> new NoSuchElementException("Không tìm thấy kế hoạch bay"));
        requireOperationalOwner(flight.getOperator().getId(), actor);
        return live(flight);
    }

    public FlightPlan createFlight(FlightRequestDto request, UserAccount actor) {
        auth.requireOperator(actor);
        validateTrajectory(request);
        validateSelectedVertiports(request);
        FlightPlan flight = saveFlight(request, actor, UUID.randomUUID(), 1);
        tryAutoApproveSingleFlight(flight, actor);
        return flight;
    }

    public FlightPlan updateFlight(UUID id, FlightRequestDto request, UserAccount actor) {
        auth.requireOperator(actor);
        FlightPlan flight = editableFlight(id, actor);
        if (!flight.getOperator().getId().equals(actor.getId())) auth.deny();
        if (!Set.of(FlightStatus.PENDING, FlightStatus.APPROVED).contains(flight.getStatus())
                || !flight.getStartTime().isAfter(Instant.now())) {
            throw new IllegalArgumentException("Chỉ sửa kế hoạch PENDING/APPROVED trước giờ cất cánh");
        }
        if (!flight.getDrone().getId().equals(request.droneId())) {
            throw new IllegalArgumentException("Không thể đổi UAV khi sửa kế hoạch bay");
        }

        validateTrajectory(request);
        validateSelectedVertiports(request);
        Drone drone = live(drones.findForScheduling(request.droneId())
                .orElseThrow(() -> new NoSuchElementException("Không tìm thấy drone")));
        validateSchedule(request, drone, actor.getId(), flight.getId());

        boolean wasApproved = flight.getStatus() == FlightStatus.APPROVED;
        if (wasApproved) {
            flight.setStatus(FlightStatus.CANCELLED);
            integration.publish(flight, "flightplan.cancelled");
        }
        flight.setDrone(drone);
        flight.setStartTime(request.startTime());
        flight.setEndTime(request.endTime());
        flight.setTrajectoryJson(vn.utm.common.TrajectoryTime.normalize(request.trajectoryJson(), mapper));
        flight.setDepartureName(selectedVertiportLabel(request.departureVertiportId(), request.departureName()));
        flight.setDestinationName(selectedVertiportLabel(request.destinationVertiportId(), request.destinationName()));
        flight.setCrewMember(null);
        flight.setAssignedCertificateCode(null);
        flight.setAssignedCertificateType(null);
        assignCrew(request, actor, flight);
        if (wasApproved) {
            flight.setStatus(FlightStatus.PENDING);
            flight.setReviewedAt(null);
            flight.setReviewedBy(null);
            flight.setReviewNote(null);
        }
        flight.recordActor(actor.getId());
        systemLogs.record(actor, "FLIGHT_EDIT", flight.getId().toString());
        return flight;
    }

    public List<FlightPlan> createFlightBatch(BatchFlightRequest request, UserAccount actor) {
        auth.requireOperator(actor);
        if (new HashSet<>(request.droneIds()).size() != request.droneIds().size())
            throw new IllegalArgumentException("Danh sách UAV bị trùng");
        UUID submissionId = UUID.randomUUID();
        // Lock in a fixed order, so overlapping submissions cannot deadlock each other.
        List<UUID> ids = request.droneIds().stream().sorted().toList();
        List<FlightPlan> result = new ArrayList<>();
        FlightRequestDto common = new FlightRequestDto(ids.getFirst(), request.startTime(), request.endTime(),
                request.trajectoryJson(), request.departureName(), request.destinationName(),
                request.crewMemberId(), request.certificateCode(), request.departureVertiportId(),
                request.destinationVertiportId());
        validateTrajectory(common);
        validateSelectedVertiports(common);
        for (UUID id : ids) {
            result.add(saveFlight(new FlightRequestDto(id, request.startTime(), request.endTime(),
                    request.trajectoryJson(), request.departureName(), request.destinationName(),
                    request.crewMemberId(), request.certificateCode(), request.departureVertiportId(),
                    request.destinationVertiportId()),
                    actor, submissionId, ids.size()));
        }
        if (result.size() == 1) {
            tryAutoApproveSingleFlight(result.getFirst(), actor);
        }
        return result;
    }

    private FlightPlan saveFlight(FlightRequestDto request, UserAccount actor, UUID submissionId, int uavCount) {
        Drone drone = live(drones.findForScheduling(request.droneId())
                .orElseThrow(() -> new NoSuchElementException("Không tìm thấy drone")));
        validateSchedule(request, drone, actor.getId(), null);
        FlightPlan flight = new FlightPlan();
        flight.setDrone(drone);
        flight.setOperator(actor);
        flight.setSubmissionId(submissionId);
        flight.setUavCount(uavCount);
        applyRequest(request, actor, flight);
        flight.recordActor(actor.getId());
        flights.save(flight);
        systemLogs.record(actor, "FLIGHT_SUBMIT", flight.getId().toString());
        return flight;
    }

    private void validateSchedule(FlightRequestDto request, Drone drone, UUID actorId, UUID excludingFlightId) {
        if (!drone.getOwner().getId().equals(actorId)) auth.deny();
        if (!request.endTime().isAfter(request.startTime()))
            throw new IllegalArgumentException("Hạ cánh phải sau cất cánh");
        if (Duration.between(request.startTime(), request.endTime())
                .compareTo(Duration.ofMinutes(drone.getMaxFlightTime())) > 0)
            throw new IllegalArgumentException("Thời lượng vượt khả năng bay của drone");
        if (drone.getDroneType() == null)
            throw new IllegalArgumentException("Vui lòng khai báo loại UAV trước khi nộp kế hoạch");
        if (drone.getRegistrationStatus() != RegistrationStatus.APPROVED)
            throw new IllegalArgumentException("UAV chưa được Manager phê duyệt định danh (UVIN)");
        if (!request.startTime().isAfter(Instant.now()))
            throw new IllegalArgumentException("Cất cánh phải ở tương lai");
        if (hasOverlappingFlight(drone.getId(), request.startTime(), request.endTime(), excludingFlightId))
            throw new IllegalArgumentException("UAV " + drone.getSerialNumber() + " đã có kế hoạch trùng thời gian");
    }

    private void applyRequest(FlightRequestDto request, UserAccount actor, FlightPlan flight) {
        flight.setStartTime(request.startTime());
        flight.setEndTime(request.endTime());
        flight.setTrajectoryJson(vn.utm.common.TrajectoryTime.normalize(request.trajectoryJson(), mapper));
        flight.setDepartureName(selectedVertiportLabel(request.departureVertiportId(), request.departureName()));
        flight.setDestinationName(selectedVertiportLabel(request.destinationVertiportId(), request.destinationName()));
        assignCrew(request, actor, flight);
    }

    private void assignCrew(FlightRequestDto request, UserAccount actor, FlightPlan flight) {
        if (request.crewMemberId() != null) {
            if (actor.getAccountType() != AccountType.BUSINESS) {
                throw new IllegalArgumentException("Chỉ tài khoản Doanh nghiệp mới gán nhân sự Crew cho chuyến bay");
            }
            CrewMember member = live(crewMembers.findById(request.crewMemberId())
                    .orElseThrow(() -> new NoSuchElementException("Không tìm thấy nhân sự Crew")));
            if (!member.getOperator().getId().equals(actor.getId()))
                auth.deny();
            if (member.getVerificationStatus() != VerificationStatus.VERIFIED)
                throw new IllegalArgumentException("Chứng chỉ của nhân sự Crew chưa được Manager xác thực");
            if (member.getCertificateExpiry() != null
                    && member.getCertificateExpiry().isBefore(LocalDate.now(ZoneOffset.UTC))) {
                throw new IllegalArgumentException("Chứng chỉ của nhân sự Crew đã hết hạn");
            }
            flight.setCrewMember(member);
            String certCode = trimToNull(request.certificateCode());
            flight.setAssignedCertificateCode(certCode != null ? certCode : member.getCertificateCode());
            flight.setAssignedCertificateType(member.getCertificateType());
        } else if (trimToNull(request.certificateCode()) != null) {
            flight.setAssignedCertificateCode(trimToNull(request.certificateCode()));
        }
        flight.setAltitudeReference("AGL");
    }

    private String trimToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private void validateSelectedVertiports(FlightRequestDto request) {
        if (request.departureVertiportId() == null && request.destinationVertiportId() == null)
            return;
        if (vertiports == null)
            throw new IllegalStateException("Dịch vụ sân đáp chưa được cấu hình");
        try {
            JsonNode points = mapper.readTree(request.trajectoryJson());
            if (request.departureVertiportId() != null) {
                validateSelectedVertiport(request.departureVertiportId(), points.get(0), "điểm đi");
            }
            if (request.destinationVertiportId() != null) {
                validateSelectedVertiport(request.destinationVertiportId(), points.get(points.size() - 1), "điểm đến");
            }
        } catch (java.io.IOException exception) {
            throw new IllegalArgumentException("Không đọc được tọa độ sân đáp trong lộ trình");
        }
    }

    private void validateSelectedVertiport(UUID id, JsonNode endpoint, String label) {
        Vertiport pad = vertiports.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Không tìm thấy sân đáp đã chọn cho " + label));
        if (!pad.isActive() || pad.getDeletedAt() != null || !"APPROVED".equals(pad.getApprovalStatus())) {
            throw new IllegalArgumentException("Sân đáp đã chọn cho " + label + " không còn được duyệt khai thác");
        }
        double tolerance = 0.00001;
        if (endpoint == null || !endpoint.path("latitude").isNumber() || !endpoint.path("longitude").isNumber()
                || Math.abs(endpoint.path("latitude").asDouble() - pad.getLatitude()) > tolerance
                || Math.abs(endpoint.path("longitude").asDouble() - pad.getLongitude()) > tolerance) {
            throw new IllegalArgumentException("Tọa độ waypoint " + label + " không khớp sân đáp đã chọn");
        }
        if (!endpoint.path("altitude").isNumber()
                || endpoint.path("altitude").asDouble() + 1e-6 < pad.getElevationM()) {
            throw new IllegalArgumentException(String.format(Locale.ROOT,
                    "Độ cao waypoint %s (%.1f m) không được thấp hơn cao độ sân đáp %s (%.1f m)",
                    label, endpoint.path("altitude").asDouble(0.0), pad.getCode(), pad.getElevationM()));
        }
    }

    private String selectedVertiportLabel(UUID id, String fallback) {
        if (id == null || vertiports == null)
            return trimToNull(fallback);
        Vertiport pad = vertiports.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Không tìm thấy sân đáp đã chọn"));
        return pad.getName() + " (" + pad.getCode() + ")";
    }

    private boolean hasOverlappingFlight(UUID droneId, Instant startTime, Instant endTime, UUID excludingFlightId) {
        return flights.exists((root, query, cb) -> cb.and(
                cb.equal(root.get("drone").get("id"), droneId), cb.isTrue(root.get("active")),
                cb.isNull(root.get("deletedAt")),
                root.get("status").in(FlightStatus.PENDING, FlightStatus.APPROVED, FlightStatus.ACTIVE),
                excludingFlightId == null ? cb.conjunction() : cb.notEqual(root.get("id"), excludingFlightId),
                cb.lessThan(root.get("startTime"), endTime), cb.greaterThan(root.get("endTime"), startTime)));
    }

    private void validateTrajectory(FlightRequestDto request) {
        try {
            JsonNode points = mapper.readTree(request.trajectoryJson());
            if (points == null || !points.isArray() || points.size() < 2 || points.size() > 10000)
                throw new IllegalArgumentException("Cần từ 2 đến 10000 waypoint");
            Instant previous = null;
            for (JsonNode point : points) {
                for (String field : List.of("latitude", "longitude", "altitude")) {
                    if (!point.path(field).isNumber() || !Double.isFinite(point.path(field).asDouble()))
                        throw new IllegalArgumentException("Waypoint thiếu tọa độ hợp lệ");
                }
                if (Math.abs(point.get("latitude").asDouble()) > 90 || Math.abs(point.get("longitude").asDouble()) > 180
                        || point.get("altitude").asDouble() < 0 || point.get("altitude").asDouble() > 120)
                    throw new IllegalArgumentException(
                            "Waypoint cần tọa độ hợp lệ và độ cao 0–120 m AGL trong mô phỏng");
                Instant time = vn.utm.common.UtcTime.parse(point.path("time").asText());
                if (time.isBefore(request.startTime()) || time.isAfter(request.endTime())
                        || (previous != null && !time.isAfter(previous)))
                    throw new IllegalArgumentException("Thời gian waypoint phải tăng và nằm trong khoảng bay");
                previous = time;
            }
            if (!vn.utm.common.UtcTime.parse(points.get(0).path("time").asText()).equals(request.startTime())
                    || !previous.equals(request.endTime()))
                throw new IllegalArgumentException("Waypoint đầu/cuối phải khớp thời gian cất/hạ cánh");
        } catch (java.io.IOException | DateTimeParseException exception) {
            throw new IllegalArgumentException("Quỹ đạo JSON hoặc thời gian waypoint không hợp lệ");
        }
    }

    private void tryAutoApproveSingleFlight(FlightPlan flight, UserAccount actor) {
        if (safetyConfigs == null || geozones == null)
            return;
        Optional<SafetyConfig> configOpt = safetyConfigs.findAllByActiveTrueAndDeletedAtIsNullOrderByCreatedAtAsc()
                .stream().findFirst();
        if (configOpt.isEmpty())
            return;

        SafetyConfig config = configOpt.get();
        if (!config.isAllowAutoApproveGreenZone())
            return;

        List<double[]> waypoints = parseWaypoints(flight.getTrajectoryJson());
        if (waypoints.size() < 2)
            return;

        double autoMaxAlt = config.getAutoApproveMaxAltitudeM();
        for (double[] wp : waypoints) {
            if (wp[2] > autoMaxAlt)
                return;
        }

        List<Geozone> activeZones = geozones.findAllByActiveTrueAndDeletedAtIsNull();
        for (Geozone zone : activeZones) {
            if (!isZoneEffectiveForFlight(zone, flight.getStartTime(), flight.getEndTime()))
                continue;
            if (intersectsGeozone(waypoints, zone))
                return;
        }

        flight.setStatus(FlightStatus.APPROVED);
        flight.setReviewedAt(Instant.now());
        flight.setReviewedBy(null);
        flight.setReviewNote(String.format(Locale.ROOT,
                "[Tự động duyệt] Đạt ngưỡng an toàn vùng xanh (độ cao <= %.1f m AGL)", autoMaxAlt));
        flight.recordActor(actor.getId());
        systemLogs.record(actor, "FLIGHT_AUTO_APPROVE", flight.getId() + ":autoMaxAlt=" + autoMaxAlt);
        integration.publish(flight, "flightplan.accepted");
    }

    private List<double[]> parseWaypoints(String trajectoryJson) {
        try {
            JsonNode points = mapper.readTree(trajectoryJson);
            if (points == null || !points.isArray())
                return List.of();
            List<double[]> result = new ArrayList<>(points.size());
            for (JsonNode p : points) {
                result.add(new double[] {
                        p.path("latitude").asDouble(),
                        p.path("longitude").asDouble(),
                        p.path("altitude").asDouble()
                });
            }
            return result;
        } catch (java.io.IOException e) {
            return List.of();
        }
    }

    private static boolean isZoneEffectiveForFlight(Geozone zone, Instant flightStart, Instant flightEnd) {
        if (zone.getEffectiveFrom() != null && !flightEnd.isAfter(zone.getEffectiveFrom()))
            return false;
        if (zone.getEffectiveTo() != null && !flightStart.isBefore(zone.getEffectiveTo()))
            return false;
        return true;
    }

    private static boolean intersectsGeozone(List<double[]> waypoints, Geozone zone) {
        double zoneMinAlt = Math.min(zone.getMinAltitudeM(), zone.getMaxAltitudeM());
        double zoneMaxAlt = Math.max(zone.getMinAltitudeM(), zone.getMaxAltitudeM());
        double refLat = zone.getCenterLat();
        double refLon = zone.getCenterLng();
        double radius = zone.getRadiusMeters();

        for (int i = 0; i < waypoints.size() - 1; i++) {
            double[] a = waypoints.get(i);
            double[] b = waypoints.get(i + 1);
            double segMinAlt = Math.min(a[2], b[2]);
            double segMaxAlt = Math.max(a[2], b[2]);
            if (segMaxAlt < zoneMinAlt || segMinAlt > zoneMaxAlt)
                continue;

            double[] aXy = toLocalMeters(a[0], a[1], refLat, refLon);
            double[] bXy = toLocalMeters(b[0], b[1], refLat, refLon);
            if (segmentDistanceToOriginMeters(aXy, bXy) <= radius) {
                return true;
            }
        }
        return false;
    }

    private static double[] toLocalMeters(double lat, double lon, double refLat, double refLon) {
        final double earthRadiusM = 6_371_000.0;
        double x = Math.toRadians(lon - refLon) * earthRadiusM * Math.cos(Math.toRadians(refLat));
        double y = Math.toRadians(lat - refLat) * earthRadiusM;
        return new double[] { x, y };
    }

    private static double segmentDistanceToOriginMeters(double[] a, double[] b) {
        double dx = b[0] - a[0];
        double dy = b[1] - a[1];
        double lenSq = dx * dx + dy * dy;
        if (lenSq == 0.0)
            return Math.hypot(a[0], a[1]);
        double t = Math.max(0.0, Math.min(1.0, (-a[0] * dx - a[1] * dy) / lenSq));
        return Math.hypot(a[0] + t * dx, a[1] + t * dy);
    }

    public FlightPlan status(UUID id, FlightStatus next, String reviewNote, UserAccount actor) {
        String note = trimToNull(reviewNote);
        if (next == FlightStatus.APPROVED || next == FlightStatus.REJECTED) {
            auth.requireManager(actor);
            if (next == FlightStatus.REJECTED && note == null) {
                throw new IllegalArgumentException("Vui lòng nhập lý do khi từ chối kế hoạch bay");
            }
        } else if (next == FlightStatus.ACTIVE || next == FlightStatus.COMPLETED) {
            String role = actor.getRole().getCode();
            if (!role.equals("MANAGER") && !role.equals("OPERATOR"))
                auth.deny();
        } else {
            auth.requireManager(actor);
        }
        FlightPlan flight = editableFlight(id, actor);
        boolean valid = switch (flight.getStatus()) {
            case PENDING -> next == FlightStatus.APPROVED || next == FlightStatus.REJECTED;
            case APPROVED -> next == FlightStatus.ACTIVE;
            case ACTIVE -> next == FlightStatus.COMPLETED;
            default -> false;
        };
        if (!valid)
            throw new IllegalArgumentException("Chuyển trạng thái không hợp lệ");
        if (next == FlightStatus.APPROVED || next == FlightStatus.ACTIVE) {
            live(flight.getDrone());
            live(flight.getOperator());
            if (flight.getOperator().isLocked())
                throw new IllegalArgumentException("Người vận hành đang bị khóa");
            if (!flight.getEndTime().isAfter(Instant.now())
                    || (next == FlightStatus.APPROVED && !flight.getStartTime().isAfter(Instant.now())))
                throw new IllegalArgumentException("Kế hoạch đã quá thời gian phê duyệt/kích hoạt");
        }
        FlightStatus prevStatus = flight.getStatus();
        if (next == FlightStatus.APPROVED || next == FlightStatus.REJECTED) {
            flight.setReviewedAt(Instant.now());
            flight.setReviewedBy(actor.getId());
            flight.setReviewNote(note);
        }
        String routeLabel = (flight.getDrone() != null ? flight.getDrone().getSerialNumber() + " · " : "")
                + (flight.getDepartureName() != null ? flight.getDepartureName() : "Điểm đi")
                + " → "
                + (flight.getDestinationName() != null ? flight.getDestinationName() : "Điểm đến");
        flight.setStatus(next);
        flight.recordActor(actor.getId());
        systemLogs.record(actor, "FLIGHT_STATUS", id + ":" + next, routeLabel,
                "{\"status\":\"" + prevStatus + "\"}",
                "{\"status\":\"" + next + "\""
                        + (note != null ? ",\"reviewNote\":\"" + note.replace("\"", "'") + "\"" : "") + "}");
        if (next == FlightStatus.APPROVED)
            integration.publish(flight, "flightplan.accepted");
        else if (next == FlightStatus.ACTIVE || next == FlightStatus.COMPLETED)
            integration.publish(flight, "flightplan.status.changed");
        if (recall != null && (next == FlightStatus.COMPLETED || next == FlightStatus.CANCELLED)) {
            recall.flushOnLifecycleTransition(flight.getId(), next);
        }
        return flight;
    }

    public FlightPlan revoke(UUID id, String reviewNote, UserAccount actor) {
        auth.requireManager(actor);
        String note = trimToNull(reviewNote);
        if (note == null) {
            throw new IllegalArgumentException("Vui lòng nhập lý do khi thu hồi phép bay");
        }
        FlightPlan flight = editableFlight(id, actor);
        if (!Set.of(FlightStatus.APPROVED, FlightStatus.ACTIVE).contains(flight.getStatus()))
            throw new IllegalArgumentException("Chỉ thu hồi phép bay đang ở trạng thái Đã duyệt hoặc Đang bay");
        FlightStatus prevStatus = flight.getStatus();
        flight.setStatus(FlightStatus.CANCELLED);
        flight.setReviewedAt(Instant.now());
        flight.setReviewedBy(actor.getId());
        flight.setReviewNote("[Thu hồi phép bay] " + note);
        flight.recordActor(actor.getId());
        String routeLabel = (flight.getDrone() != null ? flight.getDrone().getSerialNumber() + " · " : "")
                + (flight.getDepartureName() != null ? flight.getDepartureName() : "Điểm đi")
                + " → "
                + (flight.getDestinationName() != null ? flight.getDestinationName() : "Điểm đến");
        systemLogs.record(actor, "FLIGHT_REVOKE", id.toString(), routeLabel,
                "{\"status\":\"" + prevStatus + "\"}",
                "{\"status\":\"CANCELLED\",\"reason\":\"" + note.replace("\"", "'") + "\"}");
        integration.publish(flight, "flightplan.cancelled");
        if (recall != null)
            recall.flushOnLifecycleTransition(flight.getId(), FlightStatus.CANCELLED);
        return flight;
    }

    public FlightPlan cancel(UUID id, UserAccount actor) {
        auth.requireOperator(actor);
        FlightPlan flight = editableFlight(id, actor);
        if (!flight.getOperator().getId().equals(actor.getId()))
            auth.deny();
        if (!flight.getStartTime().isAfter(Instant.now())
                || !Set.of(FlightStatus.PENDING, FlightStatus.APPROVED).contains(flight.getStatus()))
            throw new IllegalArgumentException("Chỉ hủy kế hoạch chờ duyệt/đã duyệt trước cất cánh");
        boolean wasApproved = flight.getStatus() == FlightStatus.APPROVED;
        flight.setStatus(FlightStatus.CANCELLED);
        flight.recordActor(actor.getId());
        systemLogs.record(actor, "FLIGHT_CANCEL", id.toString());
        if (wasApproved)
            integration.publish(flight, "flightplan.cancelled");
        if (recall != null)
            recall.flushOnLifecycleTransition(flight.getId(), FlightStatus.CANCELLED);
        return flight;
    }

    public FlightPlan restoreFlight(UUID id, UserAccount actor) {
        auth.requireManager(actor);
        FlightPlan flight = flights.findById(id)
                .orElseThrow(() -> new NoSuchElementException("Không tìm thấy kế hoạch bay"));
        live(flight.getDrone());
        live(flight.getOperator());
        flight.restore(actor.getId());
        systemLogs.record(actor, "FLIGHT_RESTORE", id.toString());
        return flight;
    }
}
