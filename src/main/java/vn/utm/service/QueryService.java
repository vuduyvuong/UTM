package vn.utm.service;

import org.springframework.data.domain.*;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.utm.common.enums.FlightStatus;
import vn.utm.dto.response.PageResponse;
import vn.utm.model.*;
import vn.utm.repository.*;
import java.util.*;

@Service
@Transactional(readOnly = true)
public class QueryService {
    private final UserAccountRepository users;
    private final RoleRepository roles;
    private final DroneRepository drones;
    private final FlightPlanRepository flights;
    private final SystemLogRepository logs;
    private final GeozoneRepository geozones;
    private final SafetyConfigRepository safetyConfigs;
    private final AuthService auth;

    public QueryService(UserAccountRepository users, RoleRepository roles, DroneRepository drones,
                        FlightPlanRepository flights, SystemLogRepository logs,
                        GeozoneRepository geozones, SafetyConfigRepository safetyConfigs, AuthService auth) {
        this.users = users; this.roles = roles; this.drones = drones;
        this.flights = flights; this.logs = logs;
        this.geozones = geozones; this.safetyConfigs = safetyConfigs; this.auth = auth;
    }

    private Pageable pageable(Map<String, String> params, Set<String> allowedSorts) {
        int page = Integer.parseInt(params.getOrDefault("page", "0"));
        int size = Integer.parseInt(params.getOrDefault("size", "10"));
        if (page < 0 || size < 1 || size > 100) throw new IllegalArgumentException("page >= 0, size từ 1 đến 100");
        String[] sort = params.getOrDefault("sort", "created_at,desc").split(",", -1);
        String field = switch (sort[0]) {
            case "created_at" -> "createdAt";
            case "updated_at" -> "updatedAt";
            case "serial_number" -> "serialNumber";
            case "full_name" -> "fullName";
            case "start_time" -> "startTime";
            default -> sort[0];
        };
        if (!allowedSorts.contains(field) || sort.length > 2) throw new IllegalArgumentException("Trường sắp xếp không hợp lệ");
        Sort.Direction direction = sort.length == 2 ? Sort.Direction.fromString(sort[1]) : Sort.Direction.ASC;
        return PageRequest.of(page, size, Sort.by(direction, field).and(Sort.by("id")));
    }

    private boolean booleanParam(Map<String, String> params, String name) {
        String value = params.get(name);
        if (!Set.of("true", "false").contains(value)) throw new IllegalArgumentException(name + " phải là true/false");
        return Boolean.parseBoolean(value);
    }

    private <T extends BaseEntity> Specification<T> active(Map<String, String> params) {
        boolean enabled = !params.containsKey("isActive") || booleanParam(params, "isActive");
        return (root, query, cb) -> enabled
                ? cb.and(cb.isTrue(root.get("active")), cb.isNull(root.get("deletedAt")))
                : cb.isFalse(root.get("active"));
    }

    public PageResponse<UserAccount> users(Map<String, String> params, UserAccount actor) {
        auth.requireAdmin(actor);
        Specification<UserAccount> spec = active(params);
        if (params.containsKey("keyword")) {
            String keyword = "%" + params.get("keyword").toLowerCase(Locale.ROOT) + "%";
            spec = spec.and((root, query, cb) -> cb.or(cb.like(cb.lower(root.get("username")), keyword),
                    cb.like(cb.lower(root.get("fullName")), keyword), cb.like(cb.lower(root.get("email")), keyword)));
        }
        if (params.containsKey("isLocked")) {
            boolean locked = booleanParam(params, "isLocked");
            spec = spec.and((root, query, cb) -> cb.equal(root.get("locked"), locked));
        }
        return PageResponse.from(users.findAll(spec, pageable(params, Set.of("createdAt", "updatedAt", "username", "fullName", "email"))));
    }

    public PageResponse<Role> roles(Map<String, String> params, UserAccount actor) {
        auth.requireAdmin(actor);
        return PageResponse.from(roles.findAll(active(params), pageable(params, Set.of("createdAt", "updatedAt", "code", "name"))));
    }

    public PageResponse<Drone> drones(Map<String, String> params, UUID ownerId, String serialNumber, UserAccount actor) {
        boolean isManager = "MANAGER".equals(actor.getRole().getCode());
        if (!isManager) auth.requireOperator(actor);
        Specification<Drone> spec = active(params);
        if (!isManager) spec = spec.and((root, query, cb) -> cb.equal(root.get("owner").get("id"), actor.getId()));
        if (ownerId != null) {
            auth.requireOwner(ownerId, actor);
            spec = spec.and((root, query, cb) -> cb.equal(root.get("owner").get("id"), ownerId));
        }
        if (serialNumber != null) {
            String keyword = "%" + serialNumber.toLowerCase(Locale.ROOT) + "%";
            spec = spec.and((root, query, cb) -> cb.like(cb.lower(root.get("serialNumber")), keyword));
        }
        String regStatus = params.get("registrationStatus");
        if (regStatus != null && !regStatus.isBlank()) {
            vn.utm.common.enums.RegistrationStatus parsed = vn.utm.common.enums.RegistrationStatus.valueOf(regStatus.trim().toUpperCase(Locale.ROOT));
            spec = spec.and((root, query, cb) -> cb.equal(root.get("registrationStatus"), parsed));
        }
        return PageResponse.from(drones.findAll(spec, pageable(params, Set.of("createdAt", "updatedAt", "serialNumber", "model"))));
    }

    public PageResponse<FlightPlan> flights(Map<String, String> params, UUID operatorId, boolean approvedOrActive, UserAccount actor) {
        boolean isManager = "MANAGER".equals(actor.getRole().getCode());
        boolean isAdmin = "ADMIN".equals(actor.getRole().getCode());
        if (!isManager && !isAdmin) auth.requireOperator(actor);
        Specification<FlightPlan> spec = active(params);
        if (!isManager && !isAdmin) spec = spec.and((root, query, cb) -> cb.equal(root.get("operator").get("id"), actor.getId()));
        if (operatorId != null) {
            auth.requireOwner(operatorId, actor);
            spec = spec.and((root, query, cb) -> cb.equal(root.get("operator").get("id"), operatorId));
        }
        if (approvedOrActive) spec = spec.and((root, query, cb) -> root.get("status").in(FlightStatus.APPROVED, FlightStatus.ACTIVE));
        String rawStatus = params.get("status");
        if (rawStatus != null && !rawStatus.isBlank()) {
            List<FlightStatus> statuses = Arrays.stream(rawStatus.split(","))
                    .map(String::trim)
                    .filter(s -> !s.isEmpty())
                    .map(FlightStatus::valueOf)
                    .toList();
            if (!statuses.isEmpty()) {
                spec = spec.and((root, query, cb) -> root.get("status").in(statuses));
            }
        }
        String keyword = params.get("keyword");
        if (keyword != null && !keyword.isBlank()) {
            String like = "%" + keyword.trim().toLowerCase(Locale.ROOT) + "%";
            spec = spec.and((root, query, cb) -> cb.or(
                    cb.like(cb.lower(root.get("drone").get("serialNumber")), like),
                    cb.like(cb.lower(cb.coalesce(root.get("departureName"), "")), like),
                    cb.like(cb.lower(cb.coalesce(root.get("destinationName"), "")), like),
                    cb.like(cb.lower(cb.coalesce(root.get("operator").get("companyName"), root.get("operator").get("fullName"))), like)));
        }
        return PageResponse.from(flights.findAll(spec, pageable(params, Set.of("createdAt", "updatedAt", "startTime", "status"))));
    }

    public PageResponse<SystemLog> logs(Map<String, String> params, UUID userId, String actionType, UserAccount actor) {
        auth.requireAdmin(actor);
        Specification<SystemLog> spec = logSpec(params, userId, actionType);
        return PageResponse.from(logs.findAll(spec, pageable(params, Set.of("createdAt", "updatedAt", "actionType"))));
    }

    private Specification<SystemLog> logSpec(Map<String, String> params, UUID userId, String actionType) {
        Specification<SystemLog> spec = active(params);
        if (userId != null) spec = spec.and((root, query, cb) -> cb.equal(root.get("user").get("id"), userId));
        String type = actionType != null && !actionType.isBlank() ? actionType.trim() : params.get("type");
        if (type != null && !type.isBlank()) {
            String upper = type.trim().toUpperCase(Locale.ROOT);
            spec = spec.and((root, query, cb) -> cb.equal(cb.upper(root.get("actionType")), upper));
        }
        String keyword = params.get("keyword");
        if (keyword != null && !keyword.isBlank()) {
            String raw = keyword.trim();
            String like = "%" + raw.toLowerCase(Locale.ROOT) + "%";
            String likeRaw = "%" + raw + "%";
            String likeUpper = "%" + raw.toUpperCase(Locale.ROOT) + "%";
            spec = spec.and((root, query, cb) -> cb.or(
                    cb.like(cb.lower(root.get("actionType")), like),
                    cb.like(root.get("details"), likeRaw),
                    cb.like(root.get("details"), likeUpper),
                    cb.like(cb.lower(cb.coalesce(root.join("user", jakarta.persistence.criteria.JoinType.LEFT).get("username"), "")), like)));
        }
        return spec;
    }

    public Map<String, Object> staffSummary(UserAccount actor) {
        auth.requireStaff(actor);
        Specification<Geozone> liveZone = (r, q, cb) -> cb.and(cb.isTrue(r.get("active")), cb.isNull(r.get("deletedAt")));
        long activeGeozones = geozones.count(liveZone);
        long dynamicGeozones = geozones.count(liveZone.and((r, q, cb) -> cb.equal(r.get("category"), "DYNAMIC")));
        long activeSafetyConfigs = safetyConfigs.count((r, q, cb) -> cb.and(cb.isTrue(r.get("active")), cb.isNull(r.get("deletedAt"))));
        Specification<FlightPlan> liveFlight = (r, q, cb) -> cb.and(cb.isTrue(r.get("active")), cb.isNull(r.get("deletedAt")));
        long totalFlights = flights.count(liveFlight);
        long pendingFlights = flights.count(liveFlight.and((r, q, cb) -> cb.equal(r.get("status"), FlightStatus.PENDING)));
        long approvedFlights = flights.count(liveFlight.and((r, q, cb) -> cb.equal(r.get("status"), FlightStatus.APPROVED)));
        long activeFlights = flights.count(liveFlight.and((r, q, cb) -> cb.equal(r.get("status"), FlightStatus.ACTIVE)));
        long completedFlights = flights.count(liveFlight.and((r, q, cb) -> cb.equal(r.get("status"), FlightStatus.COMPLETED)));
        long activeDrones = drones.count((r, q, cb) -> cb.and(cb.isTrue(r.get("active")), cb.isNull(r.get("deletedAt"))));
        long activeUsers = users.count((r, q, cb) -> cb.and(cb.isTrue(r.get("active")), cb.isNull(r.get("deletedAt"))));
        long totalLogs = logs.count((r, q, cb) -> cb.and(cb.isTrue(r.get("active")), cb.isNull(r.get("deletedAt"))));

        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("activeGeozones", activeGeozones);
        summary.put("dynamicGeozones", dynamicGeozones);
        summary.put("activeSafetyConfigs", activeSafetyConfigs);
        summary.put("totalFlights", totalFlights);
        summary.put("pendingFlights", pendingFlights);
        summary.put("approvedFlights", approvedFlights);
        summary.put("activeFlights", activeFlights);
        summary.put("completedFlights", completedFlights);
        summary.put("activeDrones", activeDrones);
        summary.put("activeUsers", activeUsers);
        summary.put("totalLogs", totalLogs);
        return summary;
    }

    public Map<String, Object> logSummary(UserAccount actor) {
        auth.requireAdmin(actor);
        List<SystemLog> all = logs.findAll((r, q, cb) -> cb.and(cb.isTrue(r.get("active")), cb.isNull(r.get("deletedAt"))));
        Map<String, Long> byAction = new TreeMap<>();
        for (SystemLog entry : all) {
            byAction.merge(entry.getActionType(), 1L, Long::sum);
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("totalLogs", all.size());
        result.put("byAction", byAction);
        return result;
    }

    public String exportLogsCsv(Map<String, String> params, UserAccount actor) {
        auth.requireAdmin(actor);
        List<SystemLog> rows = logs.findAll(logSpec(params, null, null),
                Sort.by(Sort.Direction.DESC, "createdAt").and(Sort.by("id")));
        StringBuilder sb = new StringBuilder("\uFEFF");
        sb.append("log_id,created_at_utc,actor_username,actor_role,action_type,details\n");
        for (SystemLog l : rows) {
            sb.append(csvCell(l.getId())).append(',')
              .append(csvCell(l.getCreatedAt())).append(',')
              .append(csvCell(l.getUser() != null ? l.getUser().getUsername() : "SYSTEM")).append(',')
              .append(csvCell(l.getUser() != null && l.getUser().getRole() != null ? l.getUser().getRole().getCode() : "SYSTEM")).append(',')
              .append(csvCell(l.getActionType())).append(',')
              .append(csvCell(l.getDetails())).append('\n');
        }
        return sb.toString();
    }

    public PageResponse<SystemLog> myLogs(Map<String, String> params, UserAccount actor) {
        auth.requireAdmin(actor);
        Specification<SystemLog> spec = active(params);
        spec = spec.and((root, query, cb) -> cb.equal(root.get("user").get("id"), actor.getId()));
        String actionType = params.get("type");
        if (actionType != null && !actionType.isBlank()) {
            spec = spec.and((root, query, cb) -> cb.equal(root.get("actionType"), actionType.trim()));
        }
        return PageResponse.from(logs.findAll(spec, pageable(params, Set.of("createdAt", "updatedAt", "actionType"))));
    }

    public String exportFlightsCsv(UserAccount actor) {
        boolean isManager = "MANAGER".equals(actor.getRole().getCode());
        boolean isAdmin = "ADMIN".equals(actor.getRole().getCode());
        if (!isManager && !isAdmin) auth.requireOperator(actor);
        Specification<FlightPlan> spec = (root, query, cb) -> cb.and(cb.isTrue(root.get("active")), cb.isNull(root.get("deletedAt")));
        if (!isManager && !isAdmin) {
            spec = spec.and((root, query, cb) -> cb.equal(root.get("operator").get("id"), actor.getId()));
        }
        List<FlightPlan> rows = flights.findAll(spec, Sort.by(Sort.Direction.DESC, "createdAt").and(Sort.by("id")));
        StringBuilder sb = new StringBuilder("\uFEFF");
        sb.append("flight_id,serial_number,operator,departure,destination,start_time_utc,end_time_utc,altitude_ref,status,review_note\n");
        for (FlightPlan f : rows) {
            sb.append(csvCell(f.getId())).append(',')
              .append(csvCell(f.getDrone().getSerialNumber())).append(',')
              .append(csvCell(f.getOperator().displayName())).append(',')
              .append(csvCell(f.getDepartureName())).append(',')
              .append(csvCell(f.getDestinationName())).append(',')
              .append(csvCell(f.getStartTime())).append(',')
              .append(csvCell(f.getEndTime())).append(',')
              .append(csvCell(f.getAltitudeReference())).append(',')
              .append(csvCell(f.getStatus())).append(',')
              .append(csvCell(f.getReviewNote())).append('\n');
        }
        return sb.toString();
    }

    private String csvCell(Object val) {
        if (val == null) return "";
        String s = String.valueOf(val);
        if (s.contains(",") || s.contains("\"") || s.contains("\n") || s.contains("\r")) {
            return '"' + s.replace("\"", "\"\"") + '"';
        }
        return s;
    }
}
