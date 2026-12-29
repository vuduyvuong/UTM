package vn.utm.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PreDestroy;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.utm.common.enums.FlightStatus;
import vn.utm.common.enums.SnapshotFlushReason;
import vn.utm.model.Drone;
import vn.utm.model.FlightPlan;
import vn.utm.model.FlightTrajectorySnapshot;
import vn.utm.repository.FlightPlanRepository;
import vn.utm.repository.FlightTrajectorySnapshotRepository;

/**
 * Lưu trữ hành trình bay thực tế theo mô hình Windows Recall (Time-Bucket
 * Snapshot)
 * kết hợp lọc ngưỡng (Thresholding) và nén hình học Ramer-Douglas-Peucker
 * (RDP).
 */
@Service
public class FlightTrajectoryRecallService {
    private static final double EARTH_RADIUS_M = 6_371_000.0;

    private final FlightPlanRepository flights;
    private final FlightTrajectorySnapshotRepository snapshots;
    private final ObjectMapper mapper;

    private final double headingThresholdDeg;
    private final double altitudeThresholdM;
    private final double deviationThresholdM;
    private final double rdpEpsilonM;

    private final ConcurrentHashMap<UUID, RecallBuffer> activeBuffers = new ConcurrentHashMap<>();

    public FlightTrajectoryRecallService(
            FlightPlanRepository flights,
            FlightTrajectorySnapshotRepository snapshots,
            ObjectMapper mapper,
            @Value("${utm.recall.heading-threshold-deg:15.0}") double headingThresholdDeg,
            @Value("${utm.recall.altitude-threshold-m:5.0}") double altitudeThresholdM,
            @Value("${utm.recall.deviation-threshold-m:30.0}") double deviationThresholdM,
            @Value("${utm.recall.rdp-epsilon-m:5.0}") double rdpEpsilonM) {
        this.flights = flights;
        this.snapshots = snapshots;
        this.mapper = mapper;
        this.headingThresholdDeg = headingThresholdDeg;
        this.altitudeThresholdM = altitudeThresholdM;
        this.deviationThresholdM = deviationThresholdM;
        this.rdpEpsilonM = rdpEpsilonM;
    }

    /**
     * Tiếp nhận gói telemetry từ Khối 2 / Khối 4 và đưa vào bộ đệm Recall nếu hợp
     * lệ.
     */
    public void recordTelemetry(Map<String, Object> payload) {
        if (payload == null || payload.isEmpty())
            return;
        UUID flightId = parseUuid(firstNonNull(payload, "flightId", "flight_id", "planId", "plan_id"));
        if (flightId == null)
            return;

        Map<?, ?> currentPos = payload.get("currentPosition") instanceof Map<?, ?> cp ? cp : Collections.emptyMap();
        Double lat = parseDouble(firstNonNull(payload, "latitude", "lat"));
        if (lat == null)
            lat = parseDouble(firstNonNull(currentPos, "latitude", "lat"));
        Double lon = parseDouble(firstNonNull(payload, "longitude", "lon", "lng"));
        if (lon == null)
            lon = parseDouble(firstNonNull(currentPos, "longitude", "lon", "lng"));
        if (lat == null || lon == null || !Double.isFinite(lat) || !Double.isFinite(lon))
            return;

        Optional<FlightPlan> flightOpt = flights.findById(flightId);
        if (flightOpt.isEmpty())
            return;
        FlightPlan flight = flightOpt.get();
        if (!flight.isActive() || flight.getDeletedAt() != null)
            return;
        if (flight.getStatus() != FlightStatus.APPROVED && flight.getStatus() != FlightStatus.ACTIVE)
            return;

        Double alt = parseDouble(firstNonNull(payload, "altitude", "alt", "relative_alt"));
        if (alt == null)
            alt = parseDouble(firstNonNull(currentPos, "altitudeM", "altitude", "alt", "relative_alt"));
        Double speed = parseDouble(firstNonNull(payload, "speed", "groundspeed", "groundSpeed"));
        if (speed == null)
            speed = parseDouble(firstNonNull(currentPos, "groundSpeedMps", "speed", "groundspeed", "groundSpeed"));
        Double explicitHeading = parseDouble(firstNonNull(payload, "heading", "yaw"));
        if (explicitHeading == null)
            explicitHeading = parseDouble(firstNonNull(currentPos, "headingDeg", "heading", "yaw"));
        Instant timestamp = parseTimestamp(firstNonNull(payload, "timestampUtc", "timestamp", "time"));
        String stateRaw = stringValue(firstNonNull(payload, "flightState", "flight_state", "status"));
        SnapshotFlushReason preTerminalReason = resolveTerminalReason(stateRaw);
        if (preTerminalReason != null && !activeBuffers.containsKey(flightId)) {
            boolean alreadyTerminated = snapshots.findTopByFlightIdOrderByWindowIndexDesc(flightId)
                    .map(s -> s.getFlushReason() == SnapshotFlushReason.LANDED
                            || s.getFlushReason() == SnapshotFlushReason.COMPLETED
                            || s.getFlushReason() == SnapshotFlushReason.CANCELLED)
                    .orElse(false);
            if (alreadyTerminated) {
                return;
            }
        }

        RecallBuffer buffer = activeBuffers.computeIfAbsent(flightId, id -> {
            int nextIndex = snapshots.findTopByFlightIdOrderByWindowIndexDesc(id)
                    .map(s -> s.getWindowIndex() + 1)
                    .orElse(1);
            return new RecallBuffer(id, flight.getDrone().getId(), nextIndex,
                    parsePlannedPath(flight.getTrajectoryJson()));
        });

        synchronized (buffer) {
            if (buffer.windowStart == null) {
                buffer.windowStart = timestamp;
            }
            Double heading = explicitHeading != null ? normalizeAngle(explicitHeading) : null;
            if (heading == null && buffer.lastPoint != null) {
                double dist = haversineMeters(buffer.lastPoint.lat, buffer.lastPoint.lon, lat, lon);
                if (dist >= 1.0) {
                    heading = bearingDegrees(buffer.lastPoint.lat, buffer.lastPoint.lon, lat, lon);
                } else {
                    heading = buffer.lastPoint.heading;
                }
            }

            List<String> tags = new ArrayList<>();
            if (!buffer.hasAnyRecordedInFlight && buffer.nextWindowIndex == 1 && buffer.rawPoints.isEmpty()) {
                tags.add("TAKEOFF");
                buffer.hasAnyRecordedInFlight = true;
            }

            if (buffer.lastReferencePoint != null) {
                double movedDist = haversineMeters(buffer.lastReferencePoint.lat, buffer.lastReferencePoint.lon, lat,
                        lon);
                boolean moving = (speed != null && speed > 0.5) || movedDist > 1.5;
                if (moving && heading != null && buffer.lastReferencePoint.heading != null) {
                    double deltaHeading = angularDiffDegrees(buffer.lastReferencePoint.heading, heading);
                    if (deltaHeading >= headingThresholdDeg) {
                        tags.add("HEADING_CHANGE");
                    }
                }
                if (alt != null && buffer.lastReferencePoint.alt != null
                        && Math.abs(alt - buffer.lastReferencePoint.alt) >= altitudeThresholdM) {
                    tags.add("ALTITUDE_CHANGE");
                }
            }

            if (!buffer.plannedPath.isEmpty()) {
                double crossTrackM = minDistanceToPathMeters(lat, lon, buffer.plannedPath);
                if (crossTrackM > deviationThresholdM) {
                    tags.add("PATH_DEVIATION");
                }
            }

            SnapshotFlushReason terminalReason = resolveTerminalReason(stateRaw);
            if (terminalReason == SnapshotFlushReason.LANDED) {
                tags.add("LANDED");
            }

            TelemetryPoint point = new TelemetryPoint(timestamp, lat, lon, alt, heading, speed, tags);
            buffer.rawPoints.add(point);
            buffer.lastPoint = point;
            if (!tags.isEmpty() || buffer.lastReferencePoint == null) {
                buffer.lastReferencePoint = point;
            }

            if (terminalReason != null) {
                flushBufferLocked(buffer, terminalReason);
                activeBuffers.remove(flightId, buffer);
            }
        }
    }

    /**
     * Scheduler chạy theo cấu hình utm.recall.snapshot-interval-ms để đóng gói
     * Snapshot định kỳ.
     */
    @Scheduled(initialDelayString = "${utm.recall.snapshot-interval-ms:300000}", fixedDelayString = "${utm.recall.snapshot-interval-ms:300000}")
    @Transactional
    public void flushPeriodicSnapshots() {
        flushAll(SnapshotFlushReason.PERIODIC);
    }

    /**
     * Ép lưu toàn bộ dữ liệu còn trong bộ đệm khi chuyến bay kết thúc/hủy/thu hồi
     * trên Khối 1.
     */
    @Transactional
    public void flushOnLifecycleTransition(UUID flightId, FlightStatus nextStatus) {
        if (flightId == null || nextStatus == null)
            return;
        SnapshotFlushReason reason = switch (nextStatus) {
            case COMPLETED -> SnapshotFlushReason.COMPLETED;
            case CANCELLED -> SnapshotFlushReason.CANCELLED;
            default -> null;
        };
        if (reason == null)
            return;
        flushFlight(flightId, reason);
    }

    /** Ép lưu dữ liệu của một chuyến bay cụ thể. */
    @Transactional
    public void flushFlight(UUID flightId, SnapshotFlushReason reason) {
        RecallBuffer buffer = activeBuffers.get(flightId);
        if (buffer == null)
            return;
        synchronized (buffer) {
            flushBufferLocked(buffer, reason);
            if (reason != SnapshotFlushReason.PERIODIC) {
                activeBuffers.remove(flightId, buffer);
            }
        }
    }

    @PreDestroy
    public void onShutdown() {
        flushAll(SnapshotFlushReason.SHUTDOWN);
    }

    public void flushAll(SnapshotFlushReason reason) {
        for (UUID flightId : new ArrayList<>(activeBuffers.keySet())) {
            flushFlight(flightId, reason);
        }
    }

    /** Truy xuất toàn bộ lịch sử Recall + thống kê tỷ lệ nén cho API & UI. */
    @Transactional(readOnly = true)
    public Map<String, Object> getHistory(FlightPlan flight) {
        List<FlightTrajectorySnapshot> rows = snapshots.findByFlightIdOrderByWindowIndexAsc(flight.getId());
        long totalRaw = 0;
        long totalRetained = 0;
        List<Map<String, Object>> snapshotItems = new ArrayList<>();

        for (FlightTrajectorySnapshot row : rows) {
            totalRaw += row.getRawPointCount();
            totalRetained += row.getRetainedPointCount();

            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", row.getId());
            item.put("windowIndex", row.getWindowIndex());
            item.put("windowStartUtc", row.getWindowStartUtc());
            item.put("windowEndUtc", row.getWindowEndUtc());
            item.put("endLatitude", row.getEndLatitude());
            item.put("endLongitude", row.getEndLongitude());
            item.put("endAltitude", row.getEndAltitude());
            item.put("endHeading", row.getEndHeading());
            item.put("endSpeed", row.getEndSpeed());
            item.put("rawPointCount", row.getRawPointCount());
            item.put("retainedPointCount", row.getRetainedPointCount());
            item.put("flushReason", row.getFlushReason().name());
            item.put("events", readJsonArray(row.getEventsJson()));
            snapshotItems.add(item);
        }

        double compressionRatio = totalRaw > 0
                ? Math.round(((double) (totalRaw - totalRetained) / totalRaw) * 10000.0) / 100.0
                : 0.0;

        Map<String, Object> response = new LinkedHashMap<>();
        response.put("flightId", flight.getId());
        response.put("droneId", flight.getDrone() != null ? flight.getDrone().getId() : null);
        response.put("serialNumber", flight.getDrone() != null ? flight.getDrone().getSerialNumber() : null);
        response.put("status", flight.getStatus().name());
        response.put("departureName", flight.getDepartureName());
        response.put("destinationName", flight.getDestinationName());
        response.put("plannedWaypoints", readJsonArray(flight.getTrajectoryJson()));
        response.put("snapshotCount", snapshotItems.size());
        response.put("totalRawPoints", totalRaw);
        response.put("totalRetainedPoints", totalRetained);
        response.put("compressionRatioPercent", compressionRatio);
        response.put("snapshots", snapshotItems);
        return response;
    }

    /**
     * Nén một danh sách điểm theo Ramer-Douglas-Peucker (RDP) và trả về tập chỉ số
     * được giữ lại.
     */
    static Set<Integer> rdpIndices(List<TelemetryPoint> points, double epsilonMeters) {
        Set<Integer> keep = new TreeSet<>();
        if (points.isEmpty())
            return keep;
        keep.add(0);
        keep.add(points.size() - 1);
        if (points.size() <= 2)
            return keep;

        double refLat = points.get(0).lat;
        double refLon = points.get(0).lon;
        double[][] xy = new double[points.size()][2];
        for (int i = 0; i < points.size(); i++) {
            xy[i] = toLocalMeters(points.get(i).lat, points.get(i).lon, refLat, refLon);
        }
        rdpRecurse(xy, 0, points.size() - 1, Math.max(0.1, epsilonMeters), keep);
        return keep;
    }

    private static void rdpRecurse(double[][] xy, int start, int end, double epsilon, Set<Integer> keep) {
        if (end <= start + 1)
            return;
        double maxDist = -1.0;
        int index = -1;
        for (int i = start + 1; i < end; i++) {
            double d = perpendicularDistanceMeters(xy[i], xy[start], xy[end]);
            if (d > maxDist) {
                maxDist = d;
                index = i;
            }
        }
        if (maxDist > epsilon && index != -1) {
            keep.add(index);
            rdpRecurse(xy, start, index, epsilon, keep);
            rdpRecurse(xy, index, end, epsilon, keep);
        }
    }

    private void flushBufferLocked(RecallBuffer buffer, SnapshotFlushReason reason) {
        if (buffer.rawPoints.isEmpty())
            return;

        FlightPlan flight = flights.findById(buffer.flightId).orElse(null);
        if (flight == null)
            return;
        Drone drone = flight.getDrone();
        if (drone == null)
            return;

        List<TelemetryPoint> raw = buffer.rawPoints;
        Set<Integer> rdpKept = rdpIndices(raw, rdpEpsilonM);
        Set<Integer> retainedIndices = new TreeSet<>(rdpKept);
        for (int i = 0; i < raw.size(); i++) {
            if (!raw.get(i).tags.isEmpty()) {
                retainedIndices.add(i);
            }
        }

        List<Map<String, Object>> events = new ArrayList<>();
        for (int idx : retainedIndices) {
            TelemetryPoint pt = raw.get(idx);
            String eventType;
            if (!pt.tags.isEmpty()) {
                eventType = String.join(",", pt.tags);
            } else if (idx == 0) {
                eventType = "WINDOW_START";
            } else if (idx == raw.size() - 1) {
                eventType = "WINDOW_END";
            } else {
                eventType = "RDP_CORNER";
            }

            Map<String, Object> ev = new LinkedHashMap<>();
            ev.put("timestampUtc", pt.timestamp.toString());
            ev.put("eventType", eventType);
            ev.put("latitude", pt.lat);
            ev.put("longitude", pt.lon);
            ev.put("altitude", pt.alt);
            ev.put("heading", pt.heading);
            ev.put("speed", pt.speed);
            events.add(ev);
        }

        TelemetryPoint last = raw.get(raw.size() - 1);
        FlightTrajectorySnapshot snapshot = new FlightTrajectorySnapshot();
        snapshot.setFlight(flight);
        snapshot.setDrone(drone);
        snapshot.setWindowIndex(buffer.nextWindowIndex++);
        snapshot.setWindowStartUtc(buffer.windowStart != null ? buffer.windowStart : raw.get(0).timestamp);
        snapshot.setWindowEndUtc(last.timestamp);
        snapshot.setEndLatitude(last.lat);
        snapshot.setEndLongitude(last.lon);
        snapshot.setEndAltitude(last.alt);
        snapshot.setEndHeading(last.heading);
        snapshot.setEndSpeed(last.speed);
        snapshot.setRawPointCount(raw.size());
        snapshot.setRetainedPointCount(events.size());
        snapshot.setFlushReason(reason);
        try {
            snapshot.setEventsJson(mapper.writeValueAsString(events));
        } catch (JsonProcessingException e) {
            snapshot.setEventsJson("[]");
        }
        snapshots.save(snapshot);

        buffer.rawPoints.clear();
        buffer.windowStart = null;
    }

    private SnapshotFlushReason resolveTerminalReason(String stateRaw) {
        if (stateRaw == null || stateRaw.isBlank())
            return null;
        String upper = stateRaw.trim().toUpperCase(Locale.ROOT);
        if ("LANDED".equals(upper))
            return SnapshotFlushReason.LANDED;
        try {
            FlightStatus parsed = FlightStatus.valueOf(upper);
            if (parsed == FlightStatus.COMPLETED)
                return SnapshotFlushReason.COMPLETED;
            if (parsed == FlightStatus.CANCELLED)
                return SnapshotFlushReason.CANCELLED;
        } catch (IllegalArgumentException ignored) {
        }
        return null;
    }

    private List<double[]> parsePlannedPath(String trajectoryJson) {
        if (trajectoryJson == null || trajectoryJson.isBlank())
            return List.of();
        try {
            JsonNode arr = mapper.readTree(trajectoryJson);
            if (!arr.isArray())
                return List.of();
            List<double[]> path = new ArrayList<>();
            for (JsonNode n : arr) {
                if (n.path("latitude").isNumber() && n.path("longitude").isNumber()) {
                    path.add(new double[] { n.get("latitude").asDouble(), n.get("longitude").asDouble() });
                }
            }
            return path;
        } catch (Exception e) {
            return List.of();
        }
    }

    private JsonNode readJsonArray(String json) {
        try {
            return json == null || json.isBlank() ? mapper.createArrayNode() : mapper.readTree(json);
        } catch (Exception e) {
            return mapper.createArrayNode();
        }
    }

    private static double minDistanceToPathMeters(double lat, double lon, List<double[]> path) {
        if (path.isEmpty())
            return 0.0;
        if (path.size() == 1)
            return haversineMeters(lat, lon, path.get(0)[0], path.get(0)[1]);
        double min = Double.MAX_VALUE;
        for (int i = 0; i < path.size() - 1; i++) {
            double[] a = path.get(i);
            double[] b = path.get(i + 1);
            double[] pXy = toLocalMeters(lat, lon, a[0], a[1]);
            double[] aXy = new double[] { 0.0, 0.0 };
            double[] bXy = toLocalMeters(b[0], b[1], a[0], a[1]);
            double d = segmentDistanceMeters(pXy, aXy, bXy);
            if (d < min)
                min = d;
        }
        return min;
    }

    private static double segmentDistanceMeters(double[] p, double[] a, double[] b) {
        double dx = b[0] - a[0];
        double dy = b[1] - a[1];
        double lenSq = dx * dx + dy * dy;
        if (lenSq == 0.0)
            return Math.hypot(p[0] - a[0], p[1] - a[1]);
        double t = Math.max(0.0, Math.min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq));
        return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
    }

    private static double perpendicularDistanceMeters(double[] p, double[] a, double[] b) {
        double dx = b[0] - a[0];
        double dy = b[1] - a[1];
        double len = Math.hypot(dx, dy);
        if (len == 0.0)
            return Math.hypot(p[0] - a[0], p[1] - a[1]);
        return Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / len;
    }

    private static double[] toLocalMeters(double lat, double lon, double refLat, double refLon) {
        double x = Math.toRadians(lon - refLon) * EARTH_RADIUS_M * Math.cos(Math.toRadians(refLat));
        double y = Math.toRadians(lat - refLat) * EARTH_RADIUS_M;
        return new double[] { x, y };
    }

    private static double haversineMeters(double lat1, double lon1, double lat2, double lon2) {
        double dLat = Math.toRadians(lat2 - lat1);
        double dLon = Math.toRadians(lon2 - lon1);
        double a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
                + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2))
                        * Math.sin(dLon / 2) * Math.sin(dLon / 2);
        return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }

    private static double bearingDegrees(double lat1, double lon1, double lat2, double lon2) {
        double phi1 = Math.toRadians(lat1);
        double phi2 = Math.toRadians(lat2);
        double dLon = Math.toRadians(lon2 - lon1);
        double y = Math.sin(dLon) * Math.cos(phi2);
        double x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon);
        return normalizeAngle(Math.toDegrees(Math.atan2(y, x)));
    }

    private static double normalizeAngle(double deg) {
        double res = deg % 360.0;
        return res < 0 ? res + 360.0 : res;
    }

    private static double angularDiffDegrees(double a, double b) {
        double diff = Math.abs(normalizeAngle(a) - normalizeAngle(b));
        return diff > 180.0 ? 360.0 - diff : diff;
    }

    private static Object firstNonNull(Map<?, ?> map, String... keys) {
        if (map == null || map.isEmpty())
            return null;
        for (String key : keys) {
            if (map.containsKey(key) && map.get(key) != null)
                return map.get(key);
        }
        return null;
    }

    private static UUID parseUuid(Object value) {
        if (value == null)
            return null;
        try {
            return UUID.fromString(String.valueOf(value).trim());
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private static Double parseDouble(Object value) {
        if (value == null)
            return null;
        if (value instanceof Number n)
            return n.doubleValue();
        try {
            return Double.parseDouble(String.valueOf(value).trim());
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static String stringValue(Object value) {
        return value == null ? null : String.valueOf(value);
    }

    private static Instant parseTimestamp(Object value) {
        if (value == null)
            return Instant.now();
        try {
            return Instant.parse(String.valueOf(value).trim());
        } catch (DateTimeParseException e) {
            return Instant.now();
        }
    }

    static final class TelemetryPoint {
        final Instant timestamp;
        final double lat;
        final double lon;
        final Double alt;
        final Double heading;
        final Double speed;
        final List<String> tags;

        TelemetryPoint(Instant timestamp, double lat, double lon, Double alt, Double heading, Double speed,
                List<String> tags) {
            this.timestamp = timestamp;
            this.lat = lat;
            this.lon = lon;
            this.alt = alt;
            this.heading = heading;
            this.speed = speed;
            this.tags = tags;
        }
    }

    private static final class RecallBuffer {
        final UUID flightId;
        final UUID droneId;
        final List<double[]> plannedPath;
        final List<TelemetryPoint> rawPoints = new ArrayList<>();
        int nextWindowIndex;
        Instant windowStart;
        TelemetryPoint lastPoint;
        TelemetryPoint lastReferencePoint;
        boolean hasAnyRecordedInFlight;

        RecallBuffer(UUID flightId, UUID droneId, int nextWindowIndex, List<double[]> plannedPath) {
            this.flightId = flightId;
            this.droneId = droneId;
            this.nextWindowIndex = nextWindowIndex;
            this.plannedPath = plannedPath;
        }
    }
}
