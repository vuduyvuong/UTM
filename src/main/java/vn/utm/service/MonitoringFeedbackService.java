package vn.utm.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedDeque;
import java.util.concurrent.atomic.AtomicLong;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.utm.common.enums.FlightStatus;
import vn.utm.model.FlightPlan;
import vn.utm.model.MonitoringDecision;
import vn.utm.model.SystemLog;
import vn.utm.model.UserAccount;
import vn.utm.repository.FlightPlanRepository;
import vn.utm.repository.MonitoringDecisionRepository;
import vn.utm.repository.SystemLogRepository;

/** Thread-safe store & DB-backed lifecycle bridge for outbound monitoring updates & tactical decisions from Khối 4 (:3000). */
@Service
public class MonitoringFeedbackService {
    private static final int MAX_HISTORY = 50;
    private final ConcurrentHashMap<String, Map<String, Object>> latestProgressByKey = new ConcurrentHashMap<>();
    private final ConcurrentLinkedDeque<Map<String, Object>> recentDecisions = new ConcurrentLinkedDeque<>();
    private final AtomicLong progressCount = new AtomicLong(0);
    private final AtomicLong decisionCount = new AtomicLong(0);
    private final FlightTrajectoryRecallService recallService;
    private final FlightPlanRepository flights;
    private final MonitoringDecisionRepository decisionsRepo;
    private final SystemLogRepository logs;
    private final UtmService utm;
    private final AuthService auth;
    private final ObjectMapper mapper;

    public MonitoringFeedbackService() {
        this(null, null, null, null, null, null, null);
    }

    public MonitoringFeedbackService(FlightTrajectoryRecallService recallService) {
        this(recallService, null, null, null, null, null, null);
    }

    @Autowired
    public MonitoringFeedbackService(
            FlightTrajectoryRecallService recallService,
            FlightPlanRepository flights,
            MonitoringDecisionRepository decisionsRepo,
            SystemLogRepository logs,
            UtmService utm,
            AuthService auth,
            ObjectMapper mapper) {
        this.recallService = recallService;
        this.flights = flights;
        this.decisionsRepo = decisionsRepo;
        this.logs = logs;
        this.utm = utm;
        this.auth = auth;
        this.mapper = mapper;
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
        Instant now = Instant.now();
        String receivedAt = now.toString();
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

        long total;
        if (decisionsRepo != null) {
            MonitoringDecision entity = new MonitoringDecision();
            entity.setDecisionId(truncate(String.valueOf(entry.get("decisionId")), 64));
            entity.setFlightId(linkedFlight != null ? linkedFlight.getId() : parseUuid(entry.get("flightId")));
            entity.setDroneId(truncate(String.valueOf(entry.getOrDefault("droneId", "unknown")), 100));
            entity.setCallsign(truncateOrNull(entry.get("callsign"), 100));
            entity.setActionType(truncateOrNull(entry.get("actionType"), 50));
            entity.setDecisionStatus(truncateOrNull(entry.get("decisionStatus"), 30));
            entity.setInstructionSummary(truncateOrNull(entry.get("instructionSummary"), 500));
            entity.setReason(truncateOrNull(entry.get("reason"), 500));
            entity.setParametersJson(serializeJson(entry.get("parameters")));
            entity.setTimestampUtc(parseInstantOrNull(entry.get("timestampUtc")));
            entity.setReceivedAtUtc(now);
            entity.setHandlingStatus("PENDING_ACTION");
            decisionsRepo.save(entity);
            total = decisionsRepo.countByActiveTrueAndDeletedAtIsNull();
        } else {
            recentDecisions.addFirst(entry);
            while (recentDecisions.size() > MAX_HISTORY) {
                recentDecisions.pollLast();
            }
            total = decisionCount.incrementAndGet();
        }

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

        MonitoringDecision dbEntity = decisionsRepo != null
                ? decisionsRepo.findByDecisionId(decisionId)
                        .filter(d -> d.isActive() && d.getDeletedAt() == null)
                        .orElseThrow(() -> new NoSuchElementException("Không tìm thấy quyết định điều phối"))
                : null;

        Map<String, Object> memEntry = dbEntity == null
                ? findDecision(decisionId).orElseThrow(() -> new NoSuchElementException("Không tìm thấy quyết định điều phối"))
                : null;

        String action = actionRaw == null ? "" : actionRaw.trim().toUpperCase(Locale.ROOT);
        if (!Set.of("ACCEPT", "REVOKE").contains(action)) {
            throw new IllegalArgumentException("Hành động không hợp lệ; hỗ trợ ACCEPT hoặc REVOKE");
        }

        Object flightIdObj = dbEntity != null ? dbEntity.getFlightId() : memEntry.get("flightId");
        FlightPlan flight = resolveFlight(flightIdObj);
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
        String defaultSummary = dbEntity != null
                ? (dbEntity.getInstructionSummary() != null ? dbEntity.getInstructionSummary() : "Điều phối Khối 4")
                : String.valueOf(memEntry.getOrDefault("instructionSummary", "Điều phối Khối 4"));
        String summaryNote = note != null ? note : defaultSummary;

        if (!Set.of(FlightStatus.APPROVED, FlightStatus.ACTIVE).contains(flight.getStatus())) {
            throw new IllegalArgumentException("Kế hoạch bay đã kết thúc hoặc bị hủy; không thể thao tác thêm");
        }

        String currentHandling = dbEntity != null
                ? dbEntity.getHandlingStatus()
                : String.valueOf(memEntry.get("handlingStatus"));

        if (!"PENDING_ACTION".equals(currentHandling)) {
            throw new IllegalArgumentException("Quyết định điều phối này đã được xử lý trước đó");
        }

        if ("ACCEPT".equals(action)) {
            if (utm != null && flight.getStatus() == FlightStatus.APPROVED) {
                utm.status(flight.getId(), FlightStatus.ACTIVE, "[Chấp nhận điều phối Khối 4] " + summaryNote, actor);
            }
            recordSystemLog(actor, "MONITORING_DECISION_ACCEPTED", flight.getId() + ":" + summaryNote);
            if (dbEntity != null) {
                dbEntity.setHandlingStatus("OPERATOR_ACCEPTED");
                dbEntity.setHandlingNote(truncate(summaryNote, 500));
            } else {
                memEntry.put("handlingStatus", "OPERATOR_ACCEPTED");
                memEntry.put("handlingNote", summaryNote);
            }
        } else {
            if (note == null) {
                throw new IllegalArgumentException("Vui lòng nhập lý do khi thu hồi phép bay");
            }
            if (utm != null) {
                utm.revoke(flight.getId(), note, actor);
            }
            recordSystemLog(actor, "MONITORING_DECISION_REVOKED", flight.getId() + ":" + note);
            if (dbEntity != null) {
                dbEntity.setHandlingStatus("ADMIN_INTERVENED");
                dbEntity.setHandlingNote(truncate(note, 500));
            } else {
                memEntry.put("handlingStatus", "ADMIN_INTERVENED");
                memEntry.put("handlingNote", note);
            }
        }

        FlightPlan refreshed = resolveFlight(flight.getId());
        Instant handledAt = Instant.now();
        if (dbEntity != null) {
            dbEntity.setHandledBy(truncate(actor.getUsername(), 100));
            dbEntity.setHandledAtUtc(handledAt);
            dbEntity.recordActor(actor.getId());
            decisionsRepo.save(dbEntity);
            return toDecisionMap(dbEntity, refreshed);
        } else {
            if (refreshed != null) memEntry.put("flightStatus", refreshed.getStatus().name());
            memEntry.put("handledBy", actor.getUsername());
            memEntry.put("handledAtUtc", handledAt.toString());
            return new LinkedHashMap<>(memEntry);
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
        long totalDecisions;
        if (decisionsRepo != null) {
            for (MonitoringDecision dec : decisionsRepo.findTop50ByActiveTrueAndDeletedAtIsNullOrderByReceivedAtUtcDesc()) {
                FlightPlan current = resolveFlight(dec.getFlightId());
                Map<String, Object> mapped = toDecisionMap(dec, current);
                if (!filter || matchesScope(mapped, safeUavs, safeFlights)) {
                    decisions.add(mapped);
                }
            }
            totalDecisions = decisionsRepo.countByActiveTrueAndDeletedAtIsNull();
        } else {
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
            totalDecisions = decisionCount.get();
        }

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("scope", scopeLabel);
        res.put("activeUavs", activeUavs);
        res.put("recentDecisions", decisions);
        res.put("totalProgressReceived", progressCount.get());
        res.put("totalDecisionsReceived", totalDecisions);
        res.put("serverTimeUtc", Instant.now().toString());
        return res;
    }

    private Map<String, Object> toDecisionMap(MonitoringDecision dec, FlightPlan currentFlight) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("decisionId", dec.getDecisionId());
        m.put("flightId", dec.getFlightId() != null ? dec.getFlightId().toString() : "UNLINKED");
        m.put("droneId", dec.getDroneId());
        if (dec.getCallsign() != null) m.put("callsign", dec.getCallsign());
        m.put("actionType", dec.getActionType());
        m.put("decisionStatus", dec.getDecisionStatus());
        m.put("instructionSummary", dec.getInstructionSummary());
        m.put("reason", dec.getReason());
        m.put("timestampUtc", dec.getTimestampUtc() != null ? dec.getTimestampUtc().toString() : dec.getReceivedAtUtc().toString());
        m.put("receivedAtUtc", dec.getReceivedAtUtc().toString());
        m.put("handlingStatus", dec.getHandlingStatus());
        m.put("handledBy", dec.getHandledBy());
        m.put("handledAtUtc", dec.getHandledAtUtc() != null ? dec.getHandledAtUtc().toString() : null);
        m.put("handlingNote", dec.getHandlingNote());
        if (currentFlight != null) {
            m.put("flightStatus", currentFlight.getStatus().name());
            m.put("departureName", currentFlight.getDepartureName());
            m.put("destinationName", currentFlight.getDestinationName());
            m.put("operatorId", currentFlight.getOperator().getId().toString());
        }
        return m;
    }

    private String serializeJson(Object value) {
        if (value == null || mapper == null) return null;
        try { return mapper.writeValueAsString(value); }
        catch (JsonProcessingException e) { return null; }
    }

    private static UUID parseUuid(Object value) {
        if (value == null) return null;
        try { return UUID.fromString(String.valueOf(value).trim()); }
        catch (IllegalArgumentException e) { return null; }
    }

    private static Instant parseInstantOrNull(Object value) {
        if (value == null) return null;
        try { return Instant.parse(String.valueOf(value).trim()); }
        catch (DateTimeParseException e) { return null; }
    }

    private static String truncate(String s, int max) {
        if (s == null) return "";
        return s.length() > max ? s.substring(0, max) : s;
    }

    private static String truncateOrNull(Object val, int max) {
        if (val == null) return null;
        String s = String.valueOf(val).trim();
        if (s.isEmpty()) return null;
        return s.length() > max ? s.substring(0, max) : s;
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
