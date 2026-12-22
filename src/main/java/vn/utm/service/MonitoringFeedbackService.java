package vn.utm.service;

import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedDeque;
import java.util.concurrent.atomic.AtomicLong;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.utm.common.enums.FlightStatus;
import vn.utm.model.FlightPlan;
import vn.utm.model.SystemLog;
import vn.utm.model.UserAccount;
import vn.utm.repository.FlightPlanRepository;
import vn.utm.repository.SystemLogRepository;

/** Thread-safe in-memory store & lifecycle bridge for outbound monitoring updates & tactical decisions from Khối 4 (:3000). */
@Service
public class MonitoringFeedbackService {
    private static final int MAX_HISTORY = 50;
    private final ConcurrentHashMap<String, Map<String, Object>> latestProgressByKey = new ConcurrentHashMap<>();
    private final ConcurrentLinkedDeque<Map<String, Object>> recentDecisions = new ConcurrentLinkedDeque<>();
    private final AtomicLong progressCount = new AtomicLong(0);
    private final AtomicLong decisionCount = new AtomicLong(0);
    private final FlightTrajectoryRecallService recallService;
    private final FlightPlanRepository flights;
    private final SystemLogRepository logs;
    private final UtmService utm;
    private final AuthService auth;

    public MonitoringFeedbackService() {
        this(null, null, null, null, null);
    }

    public MonitoringFeedbackService(FlightTrajectoryRecallService recallService) {
        this(recallService, null, null, null, null);
    }

    @Autowired
    public MonitoringFeedbackService(
            FlightTrajectoryRecallService recallService,
            FlightPlanRepository flights,
            SystemLogRepository logs,
            UtmService utm,
            AuthService auth) {
        this.recallService = recallService;
        this.flights = flights;
        this.logs = logs;
        this.utm = utm;
        this.auth = auth;
    }

    public Map<String, Object> recordProgress(Map<String, Object> payload) {
        String receivedAt = Instant.now().toString();
        Map<String, Object> entry = new LinkedHashMap<>(payload == null ? Map.of() : payload);
        entry.put("receivedAtUtc", receivedAt);

        String droneId = String.valueOf(entry.getOrDefault("droneId", "unknown"));
        String flightId = String.valueOf(entry.getOrDefault("flightId", "UNLINKED"));
        latestProgressByKey.put(flightId + ":" + droneId, entry);
        long total = progressCount.incrementAndGet();

        if (recallService != null) {
            recallService.recordTelemetry(entry);
        }

        Map<String, Object> ack = new LinkedHashMap<>();
        ack.put("status", "ACCEPTED");
        ack.put("eventType", "monitoring.progress");
        ack.put("receivedAt", receivedAt);
        ack.put("totalProgressReceived", total);
        return ack;
    }

    @Transactional
    public Map<String, Object> recordDecision(Map<String, Object> payload) {
        String receivedAt = Instant.now().toString();
        Map<String, Object> entry = new LinkedHashMap<>(payload == null ? Map.of() : payload);
        entry.put("receivedAtUtc", receivedAt);
        entry.putIfAbsent("decisionId", UUID.randomUUID().toString());
        entry.putIfAbsent("handlingStatus", "PENDING_ACTION");

        FlightPlan linkedFlight = resolveFlight(entry.get("flightId"));
        if (linkedFlight != null) {
            entry.put("flightStatus", linkedFlight.getStatus().name());
            entry.put("departureName", linkedFlight.getDepartureName());
            entry.put("destinationName", linkedFlight.getDestinationName());
            entry.put("operatorId", linkedFlight.getOperator().getId().toString());
        }

        recentDecisions.addFirst(entry);
        while (recentDecisions.size() > MAX_HISTORY) {
            recentDecisions.pollLast();
        }
        long total = decisionCount.incrementAndGet();

        recordSystemLog(null, "MONITORING_DECISION_RECEIVED", summarizeDecision(entry));

        Map<String, Object> ack = new LinkedHashMap<>();
        ack.put("status", "ACCEPTED");
        ack.put("eventType", "monitoring.decision");
        ack.put("decisionId", entry.get("decisionId"));
        ack.put("linkedFlightId", linkedFlight != null ? linkedFlight.getId().toString() : null);
        ack.put("receivedAt", receivedAt);
        ack.put("totalDecisionsReceived", total);
        return ack;
    }

    @Transactional
    public Map<String, Object> handleDecisionAction(String decisionId, String actionRaw, String noteRaw, UserAccount actor) {
        if (actor == null) throw new IllegalArgumentException("Chưa đăng nhập");
        Map<String, Object> entry = findDecision(decisionId)
                .orElseThrow(() -> new NoSuchElementException("Không tìm thấy quyết định điều phối (có thể đã quá 50 bản tin gần nhất)"));

        String action = actionRaw == null ? "" : actionRaw.trim().toUpperCase(Locale.ROOT);
        if (!Set.of("ACCEPT", "REVOKE").contains(action)) {
            throw new IllegalArgumentException("Hành động không hợp lệ; hỗ trợ ACCEPT hoặc REVOKE");
        }

        FlightPlan flight = resolveFlight(entry.get("flightId"));
        if (flight == null) {
            throw new IllegalArgumentException("Quyết định này chưa liên kết với kế hoạch bay hợp lệ trên Khối 1");
        }

        String role = actor.getRole().getCode();
        boolean isOperator = "OPERATOR".equals(role);
        boolean isOwner = flight.getOperator().getId().equals(actor.getId());
        if ("REVOKE".equals(action)) {
            if (auth != null) auth.requireAdmin(actor);
            else if (!"ADMIN".equals(role)) throw new SecurityException("Chỉ ADMIN mới có quyền thu hồi phép bay");
        } else if (!isOperator || !isOwner) {
            if (auth != null) auth.deny();
            else throw new SecurityException("Chỉ OPERATOR chủ kế hoạch mới có quyền chấp nhận điều phối");
        }

        String note = noteRaw == null || noteRaw.isBlank() ? null : noteRaw.trim();
        String summaryNote = note != null ? note : String.valueOf(entry.getOrDefault("instructionSummary", "Điều phối Khối 4"));

        synchronized (entry) {
            if (!Set.of(FlightStatus.APPROVED, FlightStatus.ACTIVE).contains(flight.getStatus())) {
                throw new IllegalArgumentException("Kế hoạch bay đã kết thúc hoặc bị hủy; không thể thao tác thêm");
            }
            if ("ACCEPT".equals(action)) {
                if (!"PENDING_ACTION".equals(String.valueOf(entry.get("handlingStatus")))) {
                    throw new IllegalArgumentException("Quyết định điều phối này đã được xử lý trước đó");
                }
                if (utm != null && flight.getStatus() == FlightStatus.APPROVED) {
                    utm.status(flight.getId(), FlightStatus.ACTIVE, "[Chấp nhận điều phối Khối 4] " + summaryNote, actor);
                }
                entry.put("handlingStatus", "OPERATOR_ACCEPTED");
                entry.put("handlingNote", summaryNote);
                recordSystemLog(actor, "MONITORING_DECISION_ACCEPTED", flight.getId() + ":" + summaryNote);
            } else {
                if (note == null) {
                    throw new IllegalArgumentException("Vui lòng nhập lý do khi thu hồi phép bay");
                }
                if (utm != null) {
                    utm.revoke(flight.getId(), note, actor);
                }
                entry.put("handlingStatus", "ADMIN_INTERVENED");
                entry.put("handlingNote", note);
                recordSystemLog(actor, "MONITORING_DECISION_REVOKED", flight.getId() + ":" + note);
            }

            FlightPlan refreshed = resolveFlight(entry.get("flightId"));
            if (refreshed != null) {
                entry.put("flightStatus", refreshed.getStatus().name());
            }
            entry.put("handledBy", actor.getUsername());
            entry.put("handledAtUtc", Instant.now().toString());
            return new LinkedHashMap<>(entry);
        }
    }

    private Optional<Map<String, Object>> findDecision(String decisionId) {
        if (decisionId == null || decisionId.isBlank()) return Optional.empty();
        for (Map<String, Object> item : recentDecisions) {
            if (decisionId.equals(String.valueOf(item.get("decisionId")))) {
                return Optional.of(item);
            }
        }
        return Optional.empty();
    }

    private FlightPlan resolveFlight(Object flightIdObj) {
        if (flights == null || flightIdObj == null) return null;
        String raw = String.valueOf(flightIdObj).trim();
        if (raw.isEmpty() || "UNLINKED".equalsIgnoreCase(raw)) return null;
        try {
            UUID id = UUID.fromString(raw);
            return flights.findById(id)
                    .filter(f -> f.isActive() && f.getDeletedAt() == null)
                    .orElse(null);
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private void recordSystemLog(UserAccount actor, String actionType, String details) {
        if (logs == null) return;
        SystemLog entry = new SystemLog();
        entry.setUser(actor);
        entry.setActionType(actionType);
        String safe = details == null ? "" : details;
        entry.setDetails(safe.length() > 500 ? safe.substring(0, 500) : safe);
        if (actor != null) entry.recordActor(actor.getId());
        logs.save(entry);
    }

    private static String summarizeDecision(Map<String, Object> entry) {
        return String.format("%s | drone=%s | %s | %s",
                entry.getOrDefault("flightId", "UNLINKED"),
                entry.getOrDefault("droneId", "unknown"),
                entry.getOrDefault("actionType", "DECISION"),
                entry.getOrDefault("instructionSummary", ""));
    }

    public Map<String, Object> snapshot() {
        return snapshot(null, null, "ALL_SYSTEM");
    }

    public Map<String, Object> snapshot(Set<String> allowedUavIds, Set<String> allowedFlightIds, String scopeLabel) {
        boolean filter = allowedUavIds != null || allowedFlightIds != null;
        Set<String> safeUavs = allowedUavIds == null ? Set.of() : allowedUavIds;
        Set<String> safeFlights = allowedFlightIds == null ? Set.of() : allowedFlightIds;

        List<Map<String, Object>> activeUavs = new ArrayList<>();
        for (Map<String, Object> item : latestProgressByKey.values()) {
            if (!filter || matchesScope(item, safeUavs, safeFlights)) {
                activeUavs.add(item);
            }
        }
        activeUavs.sort((a, b) -> String.valueOf(b.getOrDefault("receivedAtUtc", ""))
                .compareTo(String.valueOf(a.getOrDefault("receivedAtUtc", ""))));

        List<Map<String, Object>> decisions = new ArrayList<>();
        for (Map<String, Object> dec : recentDecisions) {
            if (!filter || matchesScope(dec, safeUavs, safeFlights)) {
                Map<String, Object> copy = new LinkedHashMap<>(dec);
                FlightPlan current = resolveFlight(copy.get("flightId"));
                if (current != null) {
                    copy.put("flightStatus", current.getStatus().name());
                }
                decisions.add(copy);
            }
        }

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("scope", scopeLabel);
        res.put("activeUavs", activeUavs);
        res.put("recentDecisions", decisions);
        res.put("totalProgressReceived", progressCount.get());
        res.put("totalDecisionsReceived", decisionCount.get());
        res.put("serverTimeUtc", Instant.now().toString());
        return res;
    }

    private boolean matchesScope(Map<String, Object> entry, Set<String> allowedUavIds, Set<String> allowedFlightIds) {
        String droneId = String.valueOf(entry.getOrDefault("droneId", ""));
        String callsign = String.valueOf(entry.getOrDefault("callsign", ""));
        String flightId = String.valueOf(entry.getOrDefault("flightId", ""));
        return allowedUavIds.contains(droneId)
                || (!callsign.isBlank() && allowedUavIds.contains(callsign))
                || (!flightId.isBlank() && allowedFlightIds.contains(flightId));
    }
}
