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
import vn.utm.integration.Khoi4SyncService;
import vn.utm.model.*;
import vn.utm.repository.*;
import java.time.*;
import java.time.format.DateTimeParseException;
import java.util.*;

@Service
@Transactional
public class UtmService {
    private final UserAccountRepository users;
    private final RoleRepository roles;
    private final DroneRepository drones;
    private final FlightPlanRepository flights;
    private final CrewMemberRepository crewMembers;
    private final SystemLogRepository logs;
    private final AuthService auth;
    private final ObjectMapper mapper;
    private final FlightIntegrationService integration;
    private final Khoi4SyncService sync;
    private final FlightTrajectoryRecallService recall;
    private final SafetyConfigRepository safetyConfigs;
    private final GeozoneRepository geozones;

    public UtmService(UserAccountRepository users, RoleRepository roles, DroneRepository drones,
                      FlightPlanRepository flights, CrewMemberRepository crewMembers, SystemLogRepository logs,
                      AuthService auth, ObjectMapper mapper, FlightIntegrationService integration) {
        this(users, roles, drones, flights, crewMembers, logs, auth, mapper, integration, null, null, null, null);
    }

    @org.springframework.beans.factory.annotation.Autowired
    public UtmService(UserAccountRepository users, RoleRepository roles, DroneRepository drones,
                      FlightPlanRepository flights, CrewMemberRepository crewMembers, SystemLogRepository logs,
                      AuthService auth, ObjectMapper mapper, FlightIntegrationService integration,
                      Khoi4SyncService sync, FlightTrajectoryRecallService recall,
                      SafetyConfigRepository safetyConfigs, GeozoneRepository geozones) {
        this.users = users; this.roles = roles; this.drones = drones;
        this.flights = flights; this.crewMembers = crewMembers; this.logs = logs; this.auth = auth;
        this.mapper = mapper; this.integration = integration; this.sync = sync; this.recall = recall;
        this.safetyConfigs = safetyConfigs; this.geozones = geozones;
    }

    private <T extends BaseEntity> T live(T entity) {
        if (!entity.isActive() || entity.getDeletedAt() != null)
            throw new NoSuchElementException("Bản ghi không còn hoạt động");
        return entity;
    }

    public UserAccount user(UUID id, UserAccount actor) {
        auth.requireOwner(id, actor);
        return users.findById(id).orElseThrow(() -> new NoSuchElementException("Không tìm thấy người dùng"));
    }

    public Role role(UUID id) {
        return roles.findById(id).orElseThrow(() -> new NoSuchElementException("Không tìm thấy vai trò"));
    }

    public Drone drone(UUID id, UserAccount actor) {
        Drone drone = drones.findById(id).orElseThrow(() -> new NoSuchElementException("Không tìm thấy drone"));
        auth.requireOwner(drone.getOwner().getId(), actor);
        return drone;
    }

    public FlightPlan flight(UUID id, UserAccount actor) {
        FlightPlan flight = flights.findById(id).orElseThrow(() -> new NoSuchElementException("Không tìm thấy kế hoạch bay"));
        auth.requireOwner(flight.getOperator().getId(), actor);
        return flight;
    }

    private FlightPlan editableFlight(UUID id, UserAccount actor) {
        FlightPlan flight = flights.findForUpdate(id)
                .orElseThrow(() -> new NoSuchElementException("Không tìm thấy kế hoạch bay"));
        auth.requireOwner(flight.getOperator().getId(), actor);
        return live(flight);
    }

    private void log(UserAccount actor, String action, String details) {
        log(actor, action, details, null, null, null);
    }

    private void log(
            UserAccount actor,
            String action,
            String details,
            String targetLabel,
            String beforePayload,
            String afterPayload) {
        logs.save(vn.utm.common.AuditLogHelper.build(actor, action, details, targetLabel, beforePayload, afterPayload));
    }

    public UserAccount saveUser(UUID id, UserRequest request, UserAccount actor) {
        auth.requireAdmin(actor);
        if (id != null) auth.deny();
        UserAccount user = new UserAccount();
        if (users.findByUsernameIgnoreCase(request.username()).isPresent()
                || users.findByEmailIgnoreCase(request.email().trim()).isPresent())
            throw new IllegalArgumentException("Tên đăng nhập hoặc email đã được sử dụng");
        Role role = live(role(request.roleId()));
        user.setRole(role); user.setUsername(request.username()); user.setFullName(request.fullName().trim());
        user.setEmail(request.email().trim().toLowerCase(Locale.ROOT)); user.setPhone(request.phone().trim());
        user.setAvatarUrl(request.avatarUrl());
        if (request.password() != null) user.setPasswordHash(auth.hash(request.password()));
        if (user.getPasswordHash() == null) throw new IllegalArgumentException("Mật khẩu là bắt buộc khi tạo người dùng");
        user.recordActor(actor.getId()); users.save(user); log(actor, "USER_SAVE", user.getUsername());
        return user;
    }

    public UserAccount updateProfile(ProfileUpdateRequest request, UserAccount actor) {
        UserAccount user = live(user(actor.getId(), actor));
        String email = request.email().trim().toLowerCase(Locale.ROOT);
        if (users.findByEmailIgnoreCase(email).filter(u -> !u.getId().equals(actor.getId())).isPresent())
            throw new IllegalArgumentException("Email đã được sử dụng");
        user.setFullName(request.fullName().trim());
        user.setEmail(email);
        user.setPhone(request.phone().trim());
        user.setAvatarUrl(trimToNull(request.avatarUrl()));
        user.setAddress(trimToNull(request.address()));
        if (user.getAccountType() == AccountType.BUSINESS) {
            if (request.companyName() != null && !request.companyName().isBlank()) {
                user.setCompanyName(request.companyName().trim());
            }
            if (request.representative() != null && !request.representative().isBlank()) {
                user.setRepresentative(request.representative().trim());
            }
            user.setLicenseNumber(trimToNull(request.licenseNumber()));
        }
        if (request.newPassword() != null && !request.newPassword().isBlank()) {
            if (!auth.matches(request.currentPassword(), user.getPasswordHash())) {
                throw new IllegalArgumentException("Mật khẩu hiện tại không đúng");
            }
            user.setPasswordHash(auth.hash(request.newPassword()));
        }
        user.recordActor(actor.getId());
        users.save(user);
        log(actor, "PROFILE_UPDATE", user.getUsername());
        return user;
    }

    private boolean hasOpenOperatorFlight(UUID operatorId) {
        return flights.exists((root, query, cb) -> cb.and(cb.equal(root.get("operator").get("id"), operatorId),
                cb.isNull(root.get("deletedAt")), root.get("status").in(FlightStatus.PENDING, FlightStatus.APPROVED, FlightStatus.ACTIVE)));
    }

    public UserAccount requestAccountDelete(String reason, UserAccount actor) {
        auth.requireOperator(actor);
        UserAccount user = live(user(actor.getId(), actor));
        if (hasOpenOperatorFlight(actor.getId())) {
            throw new IllegalArgumentException("Không thể yêu cầu xóa tài khoản khi còn kế hoạch bay chưa kết thúc");
        }
        user.setDeleteRequested(true);
        user.setDeleteRequestedAt(Instant.now());
        user.setDeleteRequestedBy(actor.getId());
        user.setDeleteRequestReason(trimToNull(reason));
        user.recordActor(actor.getId());
        log(actor, "USER_DELETE_REQUEST", user.getUsername());
        return user;
    }

    public UserAccount cancelAccountDeleteRequest(UserAccount actor) {
        auth.requireOperator(actor);
        UserAccount user = live(user(actor.getId(), actor));
        user.clearDeleteRequest();
        user.recordActor(actor.getId());
        log(actor, "USER_DELETE_REQUEST_CANCEL", user.getUsername());
        return user;
    }

    public UserAccount rejectUserDeleteRequest(UUID id, UserAccount actor) {
        auth.requireAdmin(actor);
        UserAccount user = live(user(id, actor));
        user.clearDeleteRequest();
        user.recordActor(actor.getId());
        log(actor, "USER_DELETE_REJECT", user.getUsername());
        return user;
    }

    public void deleteUser(UUID id, UserAccount actor) {
        auth.requireAdmin(actor);
        if (actor.getId().equals(id)) throw new IllegalArgumentException("Không tự xóa tài khoản");
        UserAccount target = live(user(id, actor));
        if ("OPERATOR".equals(target.getRole().getCode())) {
            if (!target.isDeleteRequested()) {
                throw new IllegalArgumentException("Chỉ xóa mềm tài khoản Operator khi đã có yêu cầu xóa từ người dùng");
            }
            if (hasOpenOperatorFlight(id)) {
                throw new IllegalArgumentException("Operator còn kế hoạch bay chưa kết thúc");
            }
        }
        target.clearDeleteRequest();
        target.softDelete(actor.getId());
        log(actor, "USER_DELETE", id.toString());
    }

    public UserAccount lock(UUID id, boolean locked, UserAccount actor) {
        auth.requireAdmin(actor);
        if (actor.getId().equals(id)) throw new IllegalArgumentException("Không tự khóa tài khoản");
        UserAccount user = live(user(id, actor));
        user.setLocked(locked);
        if (!locked) user.setLoginFailCount(0);
        user.recordActor(actor.getId()); log(actor, locked ? "USER_LOCK" : "USER_UNLOCK", id.toString());
        return user;
    }

    public Role saveRole(UUID id, RoleRequest request, UserAccount actor) {
        auth.requireAdmin(actor);
        Role role = id == null ? new Role() : live(role(id));
        if (role.isSystem() && !role.getCode().equals(request.code()))
            throw new IllegalArgumentException("Không đổi mã vai trò hệ thống");
        if (roles.findByCode(request.code()).filter(r -> !r.getId().equals(id)).isPresent())
            throw new IllegalArgumentException("Mã vai trò đã tồn tại");
        role.setCode(request.code()); role.setName(request.name().trim()); role.setDescription(request.description());
        role.recordActor(actor.getId()); roles.save(role); log(actor, "ROLE_SAVE", role.getCode());
        return role;
    }

    public Role changeRole(UUID id, boolean restore, UserAccount actor) {
        auth.requireAdmin(actor);
        Role role = role(id);
        if (!restore && role.isSystem()) throw new IllegalArgumentException("Không xóa vai trò hệ thống");
        if (restore) role.restore(actor.getId()); else role.softDelete(actor.getId());
        log(actor, restore ? "ROLE_RESTORE" : "ROLE_DELETE", id.toString());
        return role;
    }

    public Drone saveDrone(UUID id, DroneRequest request, UserAccount actor) {
        auth.requireOperator(actor);
        Drone drone = id == null ? new Drone() : live(drone(id, actor));
        if (id != null && !drone.getOwner().getId().equals(actor.getId())) {
            auth.deny();
        }
        UUID ownerId = actor.getId();
        UserAccount owner = live(user(ownerId, actor));
        if (owner.isLocked()) throw new IllegalArgumentException("Chủ sở hữu đang bị khóa");
        if (drones.findBySerialNumber(request.serialNumber().trim()).filter(d -> !d.getId().equals(id)).isPresent())
            throw new IllegalArgumentException("Số sê-ri đã tồn tại");
        if (!Double.isFinite(request.maxSpeed())) throw new IllegalArgumentException("Tốc độ không hợp lệ");
        drone.setOwner(owner); drone.setSerialNumber(request.serialNumber().trim()); drone.setModel(request.model().trim());
        // Legacy clients may omit type; do not guess or erase an existing classification.
        if (request.droneType() != null) drone.setDroneType(request.droneType());
        drone.setMaxFlightTime(request.maxFlightTime()); drone.setMaxSpeed(request.maxSpeed());
        if (id != null && drone.getRegistrationStatus() != RegistrationStatus.PENDING) {
            drone.setRegistrationStatus(RegistrationStatus.PENDING);
            drone.setReviewedAt(null);
            drone.setReviewedBy(null);
            drone.setReviewNote(null);
        }
        drone.recordActor(actor.getId()); drones.save(drone); log(actor, "DRONE_SAVE", drone.getSerialNumber());
        return drone;
    }

    private boolean hasOpenFlight(UUID droneId) {
        return flights.exists((root, query, cb) -> cb.and(cb.equal(root.get("drone").get("id"), droneId),
                cb.isNull(root.get("deletedAt")), root.get("status").in(FlightStatus.PENDING, FlightStatus.APPROVED, FlightStatus.ACTIVE)));
    }

    public Drone requestDroneDelete(UUID id, String reason, UserAccount actor) {
        auth.requireOperator(actor);
        Drone drone = live(drone(id, actor));
        if (!drone.getOwner().getId().equals(actor.getId())) auth.deny();
        if (hasOpenFlight(id)) throw new IllegalArgumentException("Drone còn kế hoạch bay chưa kết thúc");
        drone.setDeleteRequested(true);
        drone.setDeleteRequestedAt(Instant.now());
        drone.setDeleteRequestedBy(actor.getId());
        drone.setDeleteRequestReason(trimToNull(reason));
        drone.recordActor(actor.getId());
        log(actor, "DRONE_DELETE_REQUEST", drone.getSerialNumber());
        return drone;
    }

    public Drone cancelDroneDeleteRequest(UUID id, UserAccount actor) {
        auth.requireOperator(actor);
        Drone drone = live(drone(id, actor));
        if (!drone.getOwner().getId().equals(actor.getId())) auth.deny();
        drone.clearDeleteRequest();
        drone.recordActor(actor.getId());
        log(actor, "DRONE_DELETE_REQUEST_CANCEL", drone.getSerialNumber());
        return drone;
    }

    public Drone rejectDroneDeleteRequest(UUID id, UserAccount actor) {
        auth.requireAdmin(actor);
        Drone drone = live(drone(id, actor));
        drone.clearDeleteRequest();
        drone.recordActor(actor.getId());
        log(actor, "DRONE_DELETE_REJECT", drone.getSerialNumber());
        return drone;
    }

    public Drone requestDroneRestore(UUID id, String reason, UserAccount actor) {
        auth.requireOperator(actor);
        Drone drone = drone(id, actor);
        if (!drone.getOwner().getId().equals(actor.getId())) auth.deny();
        if (drone.isActive() && drone.getDeletedAt() == null) {
            throw new IllegalArgumentException("UAV đang hoạt động, không cần yêu cầu khôi phục");
        }
        drone.setRestoreRequested(true);
        drone.setRestoreRequestedAt(Instant.now());
        drone.setRestoreRequestedBy(actor.getId());
        drone.setRestoreRequestReason(trimToNull(reason));
        drone.recordActor(actor.getId());
        log(actor, "DRONE_RESTORE_REQUEST", drone.getSerialNumber());
        return drone;
    }

    public Drone cancelDroneRestoreRequest(UUID id, UserAccount actor) {
        auth.requireOperator(actor);
        Drone drone = drone(id, actor);
        if (!drone.getOwner().getId().equals(actor.getId())) auth.deny();
        drone.clearRestoreRequest();
        drone.recordActor(actor.getId());
        log(actor, "DRONE_RESTORE_REQUEST_CANCEL", drone.getSerialNumber());
        return drone;
    }

    public Drone rejectDroneRestoreRequest(UUID id, UserAccount actor) {
        auth.requireAdmin(actor);
        Drone drone = drone(id, actor);
        if (drone.isActive() && drone.getDeletedAt() == null) {
            throw new IllegalArgumentException("UAV đang hoạt động");
        }
        drone.clearRestoreRequest();
        drone.recordActor(actor.getId());
        log(actor, "DRONE_RESTORE_REJECT", drone.getSerialNumber());
        return drone;
    }

    public Drone changeDrone(UUID id, boolean restore, UserAccount actor) {
        auth.requireAdmin(actor);
        Drone drone = drone(id, actor);
        if (restore) {
            if (drone.isActive() && drone.getDeletedAt() == null) {
                throw new IllegalArgumentException("UAV đang hoạt động");
            }
            if (!drone.isRestoreRequested()) {
                throw new IllegalArgumentException("Chỉ khôi phục UAV khi đã có yêu cầu khôi phục từ người vận hành");
            }
            live(drone.getOwner());
            drone.clearDeleteRequest();
            drone.clearRestoreRequest();
            drone.restore(actor.getId());
        } else {
            live(drone);
            if (!drone.isDeleteRequested()) {
                throw new IllegalArgumentException("Chỉ xóa mềm UAV khi đã có yêu cầu xóa từ người vận hành");
            }
            if (hasOpenFlight(id)) throw new IllegalArgumentException("Drone còn kế hoạch bay chưa kết thúc");
            drone.clearDeleteRequest();
            drone.clearRestoreRequest();
            drone.softDelete(actor.getId());
        }
        log(actor, restore ? "DRONE_RESTORE" : "DRONE_DELETE", id.toString());
        return drone;
    }

    public FlightPlan createFlight(FlightRequestDto request, UserAccount actor) {
        auth.requireOperator(actor);
        validateTrajectory(request);
        FlightPlan flight = saveFlight(request, actor, UUID.randomUUID(), 1);
        tryAutoApproveSingleFlight(flight, actor);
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
                request.crewMemberId(), request.certificateCode());
        validateTrajectory(common);
        for (UUID id : ids) {
            result.add(saveFlight(new FlightRequestDto(id, request.startTime(), request.endTime(),
                    request.trajectoryJson(), request.departureName(), request.destinationName(),
                    request.crewMemberId(), request.certificateCode()),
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
        // A submitted plan always belongs to the authenticated operator, never a client-supplied ID.
        if (!drone.getOwner().getId().equals(actor.getId())) auth.deny();
        if (!request.endTime().isAfter(request.startTime())) throw new IllegalArgumentException("Hạ cánh phải sau cất cánh");
        if (Duration.between(request.startTime(), request.endTime()).compareTo(Duration.ofMinutes(drone.getMaxFlightTime())) > 0)
            throw new IllegalArgumentException("Thời lượng vượt khả năng bay của drone");
        if (drone.getDroneType() == null) throw new IllegalArgumentException("Vui lòng khai báo loại UAV trước khi nộp kế hoạch");
        if (drone.getRegistrationStatus() != RegistrationStatus.APPROVED)
            throw new IllegalArgumentException("UAV chưa được Manager phê duyệt định danh (UVIN)");
        if (!request.startTime().isAfter(Instant.now())) throw new IllegalArgumentException("Cất cánh phải ở tương lai");
        if (hasOverlappingFlight(drone.getId(), request.startTime(), request.endTime()))
            throw new IllegalArgumentException("UAV " + drone.getSerialNumber() + " đã có kế hoạch trùng thời gian");
        FlightPlan flight = new FlightPlan();
        flight.setDrone(drone); flight.setOperator(actor); flight.setStartTime(request.startTime());
        if (request.crewMemberId() != null) {
            if (actor.getAccountType() != AccountType.BUSINESS) {
                throw new IllegalArgumentException("Chỉ tài khoản Doanh nghiệp mới gán nhân sự Crew cho chuyến bay");
            }
            CrewMember member = live(crewMembers.findById(request.crewMemberId())
                    .orElseThrow(() -> new NoSuchElementException("Không tìm thấy nhân sự Crew")));
            if (!member.getOperator().getId().equals(actor.getId())) auth.deny();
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
        flight.setSubmissionId(submissionId); flight.setUavCount(uavCount);
        flight.setDepartureName(trimToNull(request.departureName()));
        flight.setDestinationName(trimToNull(request.destinationName()));
        flight.setAltitudeReference("AGL");
        flight.setEndTime(request.endTime()); flight.setTrajectoryJson(vn.utm.common.TrajectoryTime.normalize(request.trajectoryJson(), mapper));
        flight.recordActor(actor.getId()); flights.save(flight); log(actor, "FLIGHT_SUBMIT", flight.getId().toString());
        return flight;
    }

    private String trimToNull(String value) { return value == null || value.isBlank() ? null : value.trim(); }

    private boolean hasOverlappingFlight(UUID droneId, Instant startTime, Instant endTime) {
        return flights.exists((root, query, cb) -> cb.and(
                cb.equal(root.get("drone").get("id"), droneId), cb.isTrue(root.get("active")),
                cb.isNull(root.get("deletedAt")),
                root.get("status").in(FlightStatus.PENDING, FlightStatus.APPROVED, FlightStatus.ACTIVE),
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
                    throw new IllegalArgumentException("Waypoint cần tọa độ hợp lệ và độ cao 0–120 m AGL trong mô phỏng");
                Instant time = vn.utm.common.UtcTime.parse(point.path("time").asText());
                if (time.isBefore(request.startTime()) || time.isAfter(request.endTime()) || (previous != null && !time.isAfter(previous)))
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

    /**
     * Tự động duyệt kế hoạch đơn lẻ nếu đạt ngưỡng an toàn (độ cao <= autoApproveMaxAltitudeM)
     * và nằm hoàn toàn trong Vùng xanh (không giao cắt với bất kỳ Geozone đang hiệu lực nào).
     */
    private void tryAutoApproveSingleFlight(FlightPlan flight, UserAccount actor) {
        if (safetyConfigs == null || geozones == null) return;
        Optional<SafetyConfig> configOpt = safetyConfigs.findAllByActiveTrueAndDeletedAtIsNullOrderByCreatedAtAsc()
                .stream().findFirst();
        if (configOpt.isEmpty()) return;

        SafetyConfig config = configOpt.get();
        if (!config.isAllowAutoApproveGreenZone()) return;

        List<double[]> waypoints = parseWaypoints(flight.getTrajectoryJson());
        if (waypoints.size() < 2) return;

        double autoMaxAlt = config.getAutoApproveMaxAltitudeM();
        for (double[] wp : waypoints) {
            if (wp[2] > autoMaxAlt) return;
        }

        List<Geozone> activeZones = geozones.findAllByActiveTrueAndDeletedAtIsNull();
        for (Geozone zone : activeZones) {
            if (!isZoneEffectiveForFlight(zone, flight.getStartTime(), flight.getEndTime())) continue;
            if (intersectsGeozone(waypoints, zone)) return;
        }

        flight.setStatus(FlightStatus.APPROVED);
        flight.setReviewedAt(Instant.now());
        flight.setReviewedBy(null);
        flight.setReviewNote(String.format(Locale.ROOT,
                "[Tự động duyệt] Đạt ngưỡng an toàn vùng xanh (độ cao <= %.1f m AGL)", autoMaxAlt));
        flight.recordActor(actor.getId());
        log(actor, "FLIGHT_AUTO_APPROVE", flight.getId() + ":autoMaxAlt=" + autoMaxAlt);
        integration.publish(flight, "flightplan.accepted");
    }

    private List<double[]> parseWaypoints(String trajectoryJson) {
        try {
            JsonNode points = mapper.readTree(trajectoryJson);
            if (points == null || !points.isArray()) return List.of();
            List<double[]> result = new ArrayList<>(points.size());
            for (JsonNode p : points) {
                result.add(new double[]{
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
        if (zone.getEffectiveFrom() != null && !flightEnd.isAfter(zone.getEffectiveFrom())) return false;
        if (zone.getEffectiveTo() != null && !flightStart.isBefore(zone.getEffectiveTo())) return false;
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
            if (segMaxAlt < zoneMinAlt || segMinAlt > zoneMaxAlt) continue;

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
        return new double[]{x, y};
    }

    private static double segmentDistanceToOriginMeters(double[] a, double[] b) {
        double dx = b[0] - a[0];
        double dy = b[1] - a[1];
        double lenSq = dx * dx + dy * dy;
        if (lenSq == 0.0) return Math.hypot(a[0], a[1]);
        double t = Math.max(0.0, Math.min(1.0, (-a[0] * dx - a[1] * dy) / lenSq));
        return Math.hypot(a[0] + t * dx, a[1] + t * dy);
    }

    public FlightPlan status(UUID id, FlightStatus next, UserAccount actor) {
        return status(id, next, null, actor);
    }

    public FlightPlan status(UUID id, FlightStatus next, String reviewNote, UserAccount actor) {
        String note = trimToNull(reviewNote);
        if (next == FlightStatus.APPROVED || next == FlightStatus.REJECTED) {
            auth.requireAdmin(actor);
            if (next == FlightStatus.REJECTED && note == null) {
                throw new IllegalArgumentException("Vui lòng nhập lý do khi từ chối kế hoạch bay");
            }
        } else if (next == FlightStatus.ACTIVE || next == FlightStatus.COMPLETED) {
            String role = actor.getRole().getCode();
            if (!role.equals("ADMIN") && !role.equals("OPERATOR")) auth.deny();
        } else {
            auth.requireAdmin(actor);
        }
        FlightPlan flight = editableFlight(id, actor);
        boolean valid = switch (flight.getStatus()) {
            case PENDING -> next == FlightStatus.APPROVED || next == FlightStatus.REJECTED;
            case APPROVED -> next == FlightStatus.ACTIVE;
            case ACTIVE -> next == FlightStatus.COMPLETED;
            default -> false;
        };
        if (!valid) throw new IllegalArgumentException("Chuyển trạng thái không hợp lệ");
        if (next == FlightStatus.APPROVED || next == FlightStatus.ACTIVE) {
            live(flight.getDrone()); live(flight.getOperator());
            if (flight.getOperator().isLocked()) throw new IllegalArgumentException("Người vận hành đang bị khóa");
            if (!flight.getEndTime().isAfter(Instant.now()) || (next == FlightStatus.APPROVED && !flight.getStartTime().isAfter(Instant.now())))
                throw new IllegalArgumentException("Kế hoạch đã quá thời gian phê duyệt/kích hoạt");
        }
        FlightStatus prevStatus = flight.getStatus();
        if (next == FlightStatus.APPROVED || next == FlightStatus.REJECTED) {
            flight.setReviewedAt(Instant.now()); flight.setReviewedBy(actor.getId());
            flight.setReviewNote(note);
        }
        String routeLabel = (flight.getDrone() != null ? flight.getDrone().getSerialNumber() + " · " : "")
                + (flight.getDepartureName() != null ? flight.getDepartureName() : "Điểm đi")
                + " → "
                + (flight.getDestinationName() != null ? flight.getDestinationName() : "Điểm đến");
        flight.setStatus(next); flight.recordActor(actor.getId());
        log(actor, "FLIGHT_STATUS", id + ":" + next, routeLabel,
                "{\"status\":\"" + prevStatus + "\"}",
                "{\"status\":\"" + next + "\"" + (note != null ? ",\"reviewNote\":\"" + note.replace("\"", "'") + "\"" : "") + "}");
        if (next == FlightStatus.APPROVED) integration.publish(flight, "flightplan.accepted");
        else if (next == FlightStatus.ACTIVE || next == FlightStatus.COMPLETED) integration.publish(flight, "flightplan.status.changed");
        if (recall != null && (next == FlightStatus.COMPLETED || next == FlightStatus.CANCELLED)) {
            recall.flushOnLifecycleTransition(flight.getId(), next);
        }
        return flight;
    }

    public FlightPlan revoke(UUID id, String reviewNote, UserAccount actor) {
        auth.requireAdmin(actor);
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
        log(actor, "FLIGHT_REVOKE", id.toString(), routeLabel,
                "{\"status\":\"" + prevStatus + "\"}",
                "{\"status\":\"CANCELLED\",\"reason\":\"" + note.replace("\"", "'") + "\"}");
        integration.publish(flight, "flightplan.cancelled");
        if (recall != null) recall.flushOnLifecycleTransition(flight.getId(), FlightStatus.CANCELLED);
        return flight;
    }

    public FlightPlan cancel(UUID id, UserAccount actor) {
        auth.requireOperator(actor);
        FlightPlan flight = editableFlight(id, actor);
        if (!flight.getOperator().getId().equals(actor.getId())) auth.deny();
        if (!flight.getStartTime().isAfter(Instant.now())
                || !Set.of(FlightStatus.PENDING, FlightStatus.APPROVED).contains(flight.getStatus()))
            throw new IllegalArgumentException("Chỉ hủy kế hoạch chờ duyệt/đã duyệt trước cất cánh");
        boolean wasApproved = flight.getStatus() == FlightStatus.APPROVED;
        flight.setStatus(FlightStatus.CANCELLED); flight.recordActor(actor.getId()); log(actor, "FLIGHT_CANCEL", id.toString());
        if (wasApproved) integration.publish(flight, "flightplan.cancelled");
        if (recall != null) recall.flushOnLifecycleTransition(flight.getId(), FlightStatus.CANCELLED);
        return flight;
    }

    public FlightPlan restoreFlight(UUID id, UserAccount actor) {
        auth.requireAdmin(actor);
        FlightPlan flight = flight(id, actor); live(flight.getDrone()); live(flight.getOperator());
        flight.restore(actor.getId()); log(actor, "FLIGHT_RESTORE", id.toString());
        return flight;
    }

    public SystemLog log(UUID id, UserAccount actor) {
        auth.requireStaff(actor);
        return logs.findById(id).orElseThrow(() -> new NoSuchElementException("Không tìm thấy nhật ký"));
    }

    public Drone reviewDrone(UUID id, RegistrationStatus status, String reviewNote, UserAccount actor) {
        auth.requireManager(actor);
        if (status == null || status == RegistrationStatus.PENDING) {
            throw new IllegalArgumentException("Trạng thái thẩm định UAV chỉ hỗ trợ APPROVED, REJECTED hoặc REVOKED");
        }
        String trimmedNote = trimToNull(reviewNote);
        if ((status == RegistrationStatus.REJECTED || status == RegistrationStatus.REVOKED) && trimmedNote == null) {
            throw new IllegalArgumentException("Vui lòng nhập lý do khi từ chối hoặc thu hồi định danh UAV");
        }
        Drone drone = live(drone(id, actor));
        RegistrationStatus prevStatus = drone.getRegistrationStatus();
        drone.setRegistrationStatus(status);
        if (status == RegistrationStatus.APPROVED && (drone.getUvin() == null || drone.getUvin().isBlank())) {
            drone.setUvin("VN-UAV-" + drone.getId().toString().substring(0, 8).toUpperCase(Locale.ROOT));
        }
        drone.setReviewedAt(Instant.now());
        drone.setReviewedBy(actor.getId());
        drone.setReviewNote(trimmedNote);
        drone.recordActor(actor.getId());
        log(actor, "DRONE_REVIEW",
                drone.getSerialNumber() + ":" + status + (drone.getUvin() != null ? ":" + drone.getUvin() : ""),
                drone.getSerialNumber(),
                "{\"registrationStatus\":\"" + prevStatus + "\"}",
                "{\"registrationStatus\":\"" + status + "\"" + (drone.getUvin() != null ? ",\"uvin\":\"" + drone.getUvin() + "\"" : "") + "}");
        if (sync != null) sync.pushDrone("drone.uvin.updated", drone);
        return drone;
    }

    public void clearLogs(UserAccount actor) {
        auth.requireAdmin(actor);
        logs.findAll((root, query, cb) -> cb.isNull(root.get("deletedAt"))).forEach(l -> l.softDelete(actor.getId()));
        log(actor, "LOG_CLEAR", "Xóa mềm nhật ký");
    }
}
