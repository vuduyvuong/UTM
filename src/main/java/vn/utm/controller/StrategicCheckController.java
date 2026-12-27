package vn.utm.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpSession;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import vn.utm.common.enums.FlightStatus;
import vn.utm.model.*;
import vn.utm.repository.*;
import vn.utm.service.AuthService;

@RestController
@RequestMapping("/api/flights")
@Tag(name = "Chiến lược 4D", description = "Kiểm tra xung đột 4D trước khi bay (nối sang Khối 3 :8003) và áp dụng gợi ý điều phối.")
public class StrategicCheckController {
    private final FlightPlanRepository flightPlans;
    private final GeozoneRepository geozones;
    private final SafetyConfigRepository safetyConfigs;
    private final AuthService auth;
    private final ObjectMapper mapper;
    private final HttpClient httpClient;
    private final String strategicCheckUrl;

    public StrategicCheckController(
            FlightPlanRepository flightPlans,
            GeozoneRepository geozones,
            SafetyConfigRepository safetyConfigs,
            AuthService auth,
            ObjectMapper mapper,
            @Value("${utm.strategic.url:http://127.0.0.1:8003/api/strategic/check}") String strategicCheckUrl) {
        this.flightPlans = flightPlans;
        this.geozones = geozones;
        this.safetyConfigs = safetyConfigs;
        this.auth = auth;
        this.mapper = mapper;
        this.strategicCheckUrl = strategicCheckUrl;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(2))
                .build();
    }

    @PostMapping("/{id}/strategic-check")
    @Transactional(readOnly = true)
    @Operation(summary = "Kiểm tra xung đột chiến lược 4D cho kế hoạch bay")
    public Map<String, Object> checkStrategic4D(@PathVariable UUID id, HttpSession session) {
        UserAccount me = auth.requireAccount(session);
        FlightPlan target = flightPlans.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Không tìm thấy kế hoạch bay"));
        ensureCanAccess(me, target);

        SafetyConfig cfg = safetyConfigs.findAllByActiveTrueAndDeletedAtIsNullOrderByCreatedAtAsc()
                .stream().findFirst().orElse(null);
        int bufferSec = cfg != null ? cfg.getTimeBufferSec() : 60;

        Instant winStart = target.getStartTime().minusSeconds(bufferSec);
        Instant winEnd = target.getEndTime().plusSeconds(bufferSec);

        List<Map<String, Object>> overlappingApproved = new ArrayList<>();
        for (FlightPlan fp : flightPlans.findAll()) {
            if (!fp.isActive() || fp.getId().equals(target.getId())) continue;
            if (fp.getStatus() != FlightStatus.APPROVED) continue;
            if (fp.getEndTime().isBefore(winStart) || fp.getStartTime().isAfter(winEnd)) continue;
            overlappingApproved.add(toPlan4D(fp));
        }

        List<Map<String, Object>> activeZones = new ArrayList<>();
        for (Geozone z : geozones.findAllByActiveTrueAndDeletedAtIsNull()) {
            Map<String, Object> zm = new LinkedHashMap<>();
            zm.put("code", z.getCode());
            zm.put("name", z.getName());
            zm.put("zoneType", z.getZoneType());
            zm.put("centerLat", z.getCenterLat());
            zm.put("centerLng", z.getCenterLng());
            zm.put("radiusMeters", z.getRadiusMeters());
            zm.put("minAltitudeM", z.getMinAltitudeM());
            zm.put("maxAltitudeM", z.getMaxAltitudeM());
            activeZones.add(zm);
        }

        Map<String, Object> safetyMap = new LinkedHashMap<>();
        safetyMap.put("horizontalSeparationM", cfg != null ? cfg.getHorizontalSeparationM() : 50.0);
        safetyMap.put("verticalSeparationM", cfg != null ? cfg.getVerticalSeparationM() : 20.0);
        safetyMap.put("timeBufferSec", bufferSec);
        safetyMap.put("minAllowedAltitudeM", 15.0);
        safetyMap.put("maxAllowedAltitudeM", cfg != null ? cfg.getMaxAllowedAltitudeM() : 120.0);

        Map<String, Object> reqPayload = new LinkedHashMap<>();
        reqPayload.put("candidatePlan", toPlan4D(target));
        reqPayload.put("existingApprovedPlans", overlappingApproved);
        reqPayload.put("geozones", activeZones);
        reqPayload.put("safetyConfig", safetyMap);

        try {
            String jsonBody = mapper.writeValueAsString(reqPayload);
            HttpRequest httpReq = HttpRequest.newBuilder()
                    .uri(URI.create(strategicCheckUrl))
                    .timeout(Duration.ofSeconds(4))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(jsonBody))
                    .build();
            HttpResponse<String> resp = httpClient.send(httpReq, HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() >= 200 && resp.statusCode() < 300) {
                @SuppressWarnings("unchecked")
                Map<String, Object> parsed = mapper.readValue(resp.body(), LinkedHashMap.class);
                parsed.put("available", true);
                return parsed;
            }
            return offlineFallback("Khối 3 (:8003) trả về HTTP " + resp.statusCode());
        } catch (Exception ex) {
            return offlineFallback("Chưa kết nối được dịch vụ Chiến lược 4D (:8003). Chạy start_all.ps1 để bật.");
        }
    }

    @PostMapping("/{id}/apply-strategic-suggestion")
    @Transactional
    @Operation(summary = "Áp dụng gợi ý điều phối 4D (dời giờ / đổi tầng độ cao) vào kế hoạch bay PENDING")
    public Map<String, Object> applySuggestion(
            @PathVariable UUID id,
            @RequestBody Map<String, Object> resolvedPlan,
            HttpSession session) {
        UserAccount me = auth.requireAccount(session);
        FlightPlan target = flightPlans.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Không tìm thấy kế hoạch bay"));
        ensureCanAccess(me, target);
        if (target.getStatus() != FlightStatus.PENDING) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Chỉ áp dụng gợi ý 4D cho kế hoạch đang chờ duyệt (PENDING)");
        }

        Object startRaw = resolvedPlan.get("startTimeUtc");
        Object endRaw = resolvedPlan.get("endTimeUtc");
        Object wpsRaw = resolvedPlan.get("waypoints");
        if (startRaw == null || endRaw == null || !(wpsRaw instanceof List<?>)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Thiếu startTimeUtc, endTimeUtc hoặc waypoints trong resolvedPlan");
        }

        try {
            target.setStartTime(Instant.parse(String.valueOf(startRaw)));
            target.setEndTime(Instant.parse(String.valueOf(endRaw)));
            target.setTrajectoryJson(mapper.writeValueAsString(wpsRaw));
            target.recordActor(me.getId());
            flightPlans.save(target);
        } catch (Exception ex) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Dữ liệu kế hoạch 4D không hợp lệ: " + ex.getMessage());
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("status", "APPLIED");
        out.put("flightId", target.getId());
        out.put("startTime", target.getStartTime());
        out.put("endTime", target.getEndTime());
        return out;
    }

    private void ensureCanAccess(UserAccount me, FlightPlan fp) {
        String role = me.getRole() != null ? me.getRole().getCode() : "";
        boolean isStaff = "ADMIN".equalsIgnoreCase(role) || "MANAGER".equalsIgnoreCase(role);
        boolean isOwner = fp.getOperator() != null && fp.getOperator().getId().equals(me.getId());
        if (!isStaff && !isOwner) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Không có quyền truy cập kế hoạch bay này");
        }
    }

    private Map<String, Object> toPlan4D(FlightPlan fp) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("flightId", fp.getId().toString());
        m.put("serialNumber", fp.getDrone() != null ? fp.getDrone().getSerialNumber() : "");
        m.put("altitudeReference", fp.getAltitudeReference() != null ? fp.getAltitudeReference() : "AGL");
        m.put("startTimeUtc", fp.getStartTime().toString());
        m.put("endTimeUtc", fp.getEndTime().toString());
        double speed = (fp.getDrone() != null && fp.getDrone().getMaxSpeed() > 0)
                ? Math.min(20.0, Math.max(8.0, fp.getDrone().getMaxSpeed()))
                : 12.0;
        m.put("cruiseSpeedMps", speed);
        m.put("waypoints", parseWaypoints(fp.getTrajectoryJson()));
        return m;
    }

    private List<Map<String, Object>> parseWaypoints(String trajectoryJson) {
        List<Map<String, Object>> list = new ArrayList<>();
        if (trajectoryJson == null || trajectoryJson.isBlank()) return list;
        try {
            JsonNode root = mapper.readTree(trajectoryJson);
            JsonNode arr = root.isArray() ? root : root.path("waypoints");
            if (arr.isArray()) {
                int idx = 0;
                for (JsonNode n : arr) {
                    double lat = n.path("latitude").asDouble(n.path("lat").asDouble(Double.NaN));
                    double lon = n.path("longitude").asDouble(n.path("lng").asDouble(n.path("lon").asDouble(Double.NaN)));
                    if (Double.isNaN(lat) || Double.isNaN(lon)) continue;
                    Map<String, Object> wp = new LinkedHashMap<>();
                    wp.put("seq", idx++);
                    wp.put("name", n.path("name").asText("WP-" + idx));
                    wp.put("latitude", lat);
                    wp.put("longitude", lon);
                    wp.put("altitude", n.path("altitude").asDouble(n.path("alt").asDouble(60.0)));
                    if (n.hasNonNull("time") && !n.path("time").asText("").isBlank()) {
                        wp.put("time", n.path("time").asText());
                    }
                    list.add(wp);
                }
            }
        } catch (Exception ignored) {
        }
        return list;
    }

    private Map<String, Object> offlineFallback(String message) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("available", false);
        m.put("hasConflict", false);
        m.put("computeMs", 0.0);
        m.put("checkedAgainstPlans", 0);
        m.put("checkedAgainstZones", 0);
        m.put("conflicts", List.of());
        m.put("suggestions", List.of());
        m.put("message", message);
        return m;
    }
}
