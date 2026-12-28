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
public class DroneService {
    private final UserAccountRepository users;
    private final DroneRepository drones;
    private final FlightPlanRepository flights;
    private final AuthService auth;
    private final Khoi4SyncService sync;
    private final SystemLogService systemLogs;

    public DroneService(UserAccountRepository users, DroneRepository drones, FlightPlanRepository flights,
            AuthService auth, Khoi4SyncService sync, SystemLogService systemLogs) {
        this.users = users;
        this.drones = drones;
        this.flights = flights;
        this.auth = auth;
        this.sync = sync;
        this.systemLogs = systemLogs;
    }

    private <T extends BaseEntity> T live(T entity) {
        if (!entity.isActive() || entity.getDeletedAt() != null)
            throw new NoSuchElementException("Bản ghi không còn hoạt động");
        return entity;
    }

    public Drone drone(UUID id, UserAccount actor) {
        Drone drone = drones.findById(id).orElseThrow(() -> new NoSuchElementException("Không tìm thấy drone"));
        requireOperationalOwner(drone.getOwner().getId(), actor);
        return drone;
    }

    private void requireOperationalOwner(UUID ownerId, UserAccount actor) {
        if (!"MANAGER".equals(actor.getRole().getCode()) && !ownerId.equals(actor.getId()))
            auth.deny();
    }

    public Drone saveDrone(UUID id, DroneRequest request, UserAccount actor) {
        auth.requireOperator(actor);
        Drone drone = id == null ? new Drone() : live(drone(id, actor));
        if (id != null && !drone.getOwner().getId().equals(actor.getId())) {
            auth.deny();
        }
        UUID ownerId = actor.getId();
        UserAccount owner = live(
                users.findById(ownerId).orElseThrow(() -> new NoSuchElementException("Không tìm thấy người dùng")));
        if (owner.isLocked())
            throw new IllegalArgumentException("Chủ sở hữu đang bị khóa");
        if (drones.findBySerialNumber(request.serialNumber().trim()).filter(d -> !d.getId().equals(id)).isPresent())
            throw new IllegalArgumentException("Số sê-ri đã tồn tại");
        if (!Double.isFinite(request.maxSpeed()))
            throw new IllegalArgumentException("Tốc độ không hợp lệ");
        drone.setOwner(owner);
        drone.setSerialNumber(request.serialNumber().trim());
        drone.setModel(request.model().trim());
        // Legacy clients may omit type; do not guess or erase an existing
        // classification.
        if (request.droneType() != null)
            drone.setDroneType(request.droneType());
        drone.setMaxFlightTime(request.maxFlightTime());
        drone.setMaxSpeed(request.maxSpeed());
        if (id != null && drone.getRegistrationStatus() != RegistrationStatus.PENDING) {
            drone.setRegistrationStatus(RegistrationStatus.PENDING);
            drone.setReviewedAt(null);
            drone.setReviewedBy(null);
            drone.setReviewNote(null);
        }
        drone.recordActor(actor.getId());
        drones.save(drone);
        systemLogs.record(actor, "DRONE_SAVE", drone.getSerialNumber());
        return drone;
    }

    private boolean hasOpenFlight(UUID droneId) {
        return flights.exists((root, query, cb) -> cb.and(cb.equal(root.get("drone").get("id"), droneId),
                cb.isNull(root.get("deletedAt")),
                root.get("status").in(FlightStatus.PENDING, FlightStatus.APPROVED, FlightStatus.ACTIVE)));
    }

    public Drone requestDroneDelete(UUID id, String reason, UserAccount actor) {
        auth.requireOperator(actor);
        Drone drone = live(drone(id, actor));
        if (!drone.getOwner().getId().equals(actor.getId()))
            auth.deny();
        if (hasOpenFlight(id))
            throw new IllegalArgumentException("Drone còn kế hoạch bay chưa kết thúc");
        drone.setDeleteRequested(true);
        drone.setDeleteRequestedAt(Instant.now());
        drone.setDeleteRequestedBy(actor.getId());
        drone.setDeleteRequestReason(trimToNull(reason));
        drone.recordActor(actor.getId());
        systemLogs.record(actor, "DRONE_DELETE_REQUEST", drone.getSerialNumber());
        return drone;
    }

    public Drone cancelDroneDeleteRequest(UUID id, UserAccount actor) {
        auth.requireOperator(actor);
        Drone drone = live(drone(id, actor));
        if (!drone.getOwner().getId().equals(actor.getId()))
            auth.deny();
        drone.clearDeleteRequest();
        drone.recordActor(actor.getId());
        systemLogs.record(actor, "DRONE_DELETE_REQUEST_CANCEL", drone.getSerialNumber());
        return drone;
    }

    public Drone rejectDroneDeleteRequest(UUID id, UserAccount actor) {
        auth.requireManager(actor);
        Drone drone = live(drone(id, actor));
        drone.clearDeleteRequest();
        drone.recordActor(actor.getId());
        systemLogs.record(actor, "DRONE_DELETE_REJECT", drone.getSerialNumber());
        return drone;
    }

    public Drone requestDroneRestore(UUID id, String reason, UserAccount actor) {
        auth.requireOperator(actor);
        Drone drone = drone(id, actor);
        if (!drone.getOwner().getId().equals(actor.getId()))
            auth.deny();
        if (drone.isActive() && drone.getDeletedAt() == null) {
            throw new IllegalArgumentException("UAV đang hoạt động, không cần yêu cầu khôi phục");
        }
        drone.setRestoreRequested(true);
        drone.setRestoreRequestedAt(Instant.now());
        drone.setRestoreRequestedBy(actor.getId());
        drone.setRestoreRequestReason(trimToNull(reason));
        drone.recordActor(actor.getId());
        systemLogs.record(actor, "DRONE_RESTORE_REQUEST", drone.getSerialNumber());
        return drone;
    }

    public Drone cancelDroneRestoreRequest(UUID id, UserAccount actor) {
        auth.requireOperator(actor);
        Drone drone = drone(id, actor);
        if (!drone.getOwner().getId().equals(actor.getId()))
            auth.deny();
        drone.clearRestoreRequest();
        drone.recordActor(actor.getId());
        systemLogs.record(actor, "DRONE_RESTORE_REQUEST_CANCEL", drone.getSerialNumber());
        return drone;
    }

    public Drone rejectDroneRestoreRequest(UUID id, UserAccount actor) {
        auth.requireManager(actor);
        Drone drone = drone(id, actor);
        if (drone.isActive() && drone.getDeletedAt() == null) {
            throw new IllegalArgumentException("UAV đang hoạt động");
        }
        drone.clearRestoreRequest();
        drone.recordActor(actor.getId());
        systemLogs.record(actor, "DRONE_RESTORE_REJECT", drone.getSerialNumber());
        return drone;
    }

    public Drone changeDrone(UUID id, boolean restore, UserAccount actor) {
        auth.requireManager(actor);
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
            if (hasOpenFlight(id))
                throw new IllegalArgumentException("Drone còn kế hoạch bay chưa kết thúc");
            drone.clearDeleteRequest();
            drone.clearRestoreRequest();
            drone.softDelete(actor.getId());
        }
        systemLogs.record(actor, restore ? "DRONE_RESTORE" : "DRONE_DELETE", id.toString());
        return drone;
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
        systemLogs.record(actor, "DRONE_REVIEW",
                drone.getSerialNumber() + ":" + status + (drone.getUvin() != null ? ":" + drone.getUvin() : ""),
                drone.getSerialNumber(),
                "{\"registrationStatus\":\"" + prevStatus + "\"}",
                "{\"registrationStatus\":\"" + status + "\""
                        + (drone.getUvin() != null ? ",\"uvin\":\"" + drone.getUvin() + "\"" : "") + "}");
        if (sync != null)
            sync.pushDrone("drone.uvin.updated", drone);
        return drone;
    }

    private String trimToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
}
