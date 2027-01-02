package vn.utm.controller;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.tags.Tag;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpSession;
import java.util.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import vn.utm.common.enums.FlightStatus;
import vn.utm.dto.response.IntegrationDeliveryResponse;
import vn.utm.integration.*;
import vn.utm.model.*;
import vn.utm.repository.*;
import vn.utm.service.*;

@RestController
@RequestMapping("/api")
@Transactional(readOnly = true)
@Tag(name = "Tích hợp", description = "Bàn giao kế hoạch đã duyệt tới mô phỏng/giám sát. MOCK_DELIVERED chỉ là phản hồi giả lập, chưa chạy chuyến bay.")
public class IntegrationController {
    private final FlightIntegrationService integration;
    private final FlightPlanService flightPlans;
    private final AuthService auth;
    private final MonitoringFeedbackService monitoringFeedback;
    private final DroneRepository drones;
    private final FlightPlanRepository flights;
    private final GeozoneRepository geozones;
    private final SafetyConfigRepository safetyConfigs;
    private final CrewMemberRepository crewMembers;
    private final VertiportRepository vertiports;
    private final Khoi4SyncService syncService;
    private final ObjectMapper mapper;

    public IntegrationController(FlightIntegrationService integration, FlightPlanService flightPlans, AuthService auth,
            MonitoringFeedbackService monitoringFeedback, DroneRepository drones, FlightPlanRepository flights,
            GeozoneRepository geozones, SafetyConfigRepository safetyConfigs, CrewMemberRepository crewMembers,
            VertiportRepository vertiports, Khoi4SyncService syncService, ObjectMapper mapper) {
        this.integration = integration; this.flightPlans = flightPlans; this.auth = auth;
        this.monitoringFeedback = monitoringFeedback;
        this.drones = drones;
        this.flights = flights;
        this.geozones = geozones;
        this.safetyConfigs = safetyConfigs;
        this.crewMembers = crewMembers;
        this.vertiports = vertiports;
        this.syncService = syncService;
        this.mapper = mapper;
    }

    @GetMapping("/integrations")
    @Operation(summary = "Xem bản tin tích hợp", description = "Chỉ ADMIN. Tối đa 100 bản tin mới nhất; không dùng tham số phân trang.")
    public List<IntegrationDeliveryResponse> list(
            @Parameter(description = "Lọc trạng thái bàn giao", schema = @Schema(implementation = vn.utm.common.enums.DeliveryStatus.class))
            @RequestParam(required = false) String status, @Parameter(hidden = true) HttpSession session) {
        return integration.list(status, auth.requireAccount(session)).stream().map(IntegrationDeliveryResponse::from).toList();
    }

    @GetMapping("/flights/{id}/integration")
    @Operation(summary = "Xem bàn giao theo kế hoạch", description = "Chủ kế hoạch hoặc MANAGER; tối đa 100 bản tin mới nhất của kế hoạch.")
    public List<IntegrationDeliveryResponse> forFlight(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        UserAccount actor = auth.requireAccount(session);
        return integration.forFlight(flightPlans.flight(id, actor), actor).stream().map(IntegrationDeliveryResponse::from).toList();
    }

    @GetMapping("/flights/{id}/accepted-plan")
    @Operation(summary = "Tải lộ trình đã duyệt", description = "Chủ kế hoạch hoặc MANAGER. Chỉ xuất kế hoạch còn hiệu lực ở APPROVED/ACTIVE/COMPLETED. Snapshot giữ thông tin lúc duyệt; currentStatus cho biết trạng thái hiện tại.")
    public JsonNode acceptedPlan(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        UserAccount actor = auth.requireAccount(session);
        return integration.acceptedPlan(flightPlans.flight(id, actor), actor);
    }

    @PostMapping("/integrations/{id}/retry")
    @Operation(summary = "Gửi lại bản tin tích hợp", description = "Chỉ ADMIN. Không phát lặp bản tin đã tiếp nhận; từ chối chấp thuận cũ khi kế hoạch đã hủy hoặc qua giờ cất cánh.")
    @Transactional
    public IntegrationDeliveryResponse retry(@PathVariable UUID id, @Parameter(hidden = true) HttpSession session) {
        return IntegrationDeliveryResponse.from(integration.retry(id, auth.requireAccount(session)));
    }

    @CrossOrigin(origins = "*", allowedHeaders = "*", methods = {RequestMethod.GET, RequestMethod.POST, RequestMethod.OPTIONS})
    @PostMapping("/integration/monitoring-updates")
    @Transactional
    @Operation(summary = "Nhận tiến độ giám sát từ Khối 4", description = "Tiếp nhận monitoring.progress định kỳ từ Khối 4 (Nhật Anh :3000).")
    public Map<String, Object> receiveMonitoringProgress(@RequestBody Map<String, Object> payload) {
        return monitoringFeedback.recordProgress(payload);
    }

    @CrossOrigin(origins = "*", allowedHeaders = "*", methods = {RequestMethod.GET, RequestMethod.POST, RequestMethod.OPTIONS})
    @PostMapping("/integration/monitoring-decisions")
    @Transactional
    @Operation(summary = "Nhận quyết định điều phối từ Khối 4", description = "Tiếp nhận monitoring.decision từ Khối 4 (Nhật Anh :3000), liên kết với FlightPlan và ghi SystemLog.")
    public Map<String, Object> receiveMonitoringDecision(@RequestBody Map<String, Object> payload) {
        return monitoringFeedback.recordDecision(payload);
    }

    @PostMapping("/integration/monitoring-decisions/{decisionId}/action")
    @Transactional
    @Operation(summary = "Xử lý quyết định điều phối từ Khối 4", description = "OPERATOR chủ kế hoạch chấp nhận điều phối (ACCEPT); MANAGER thu hồi phép bay khẩn cấp (REVOKE).")
    public Map<String, Object> actOnMonitoringDecision(
            @PathVariable String decisionId,
            @RequestBody Map<String, String> body,
            @Parameter(hidden = true) HttpSession session) {
        String action = body == null ? null : body.get("action");
        String note = body == null ? null : body.get("note");
        return monitoringFeedback.handleDecisionAction(decisionId, action, note, auth.requireAccount(session));
    }

    @CrossOrigin(origins = "*", allowedHeaders = "*", methods = {RequestMethod.GET, RequestMethod.OPTIONS})
    @GetMapping("/integration/monitoring-feed")
    @Operation(summary = "Xem luồng phản hồi giám sát từ Khối 4", description = "OPERATOR chỉ thấy UAV/chuyến bay của mình; ADMIN/MANAGER thấy toàn hệ thống.")
    public Map<String, Object> getMonitoringFeed(@Parameter(hidden = true) HttpSession session) {
        var account = auth.findAccount(session);
        if (account.isPresent() && "OPERATOR".equals(account.get().getRole().getCode())) {
            UUID ownerId = account.get().getId();
            Set<String> allowedUavs = new HashSet<>();
            for (Drone d : drones.findByOwnerId(ownerId)) {
                if (d.getSerialNumber() != null) allowedUavs.add(d.getSerialNumber());
                if (d.getId() != null) allowedUavs.add(d.getId().toString());
            }
            Set<String> allowedFlights = new HashSet<>();
            for (FlightPlan f : flights.findByOperatorId(ownerId)) {
                if (f.getId() != null) allowedFlights.add(f.getId().toString());
            }
            return monitoringFeedback.snapshot(allowedUavs, allowedFlights, "OWN_ONLY");
        }
        return monitoringFeedback.snapshot();
    }

    @CrossOrigin(origins = "*", allowedHeaders = "*", methods = {RequestMethod.GET, RequestMethod.OPTIONS})
    @GetMapping("/integration/registered-uavs")
    @Operation(summary = "Danh sách UAV đã đăng ký cho Khối 2 đồng bộ", description = "Trả toàn bộ UAV đang hiệu lực kèm kế hoạch bay APPROVED/ACTIVE mới nhất (nếu có).")
    public List<Map<String, Object>> getRegisteredUavs() {
        List<Drone> activeDrones = drones.findAll().stream()
                .filter(d -> d.isActive() && d.getDeletedAt() == null)
                .sorted(Comparator.comparing(Drone::getCreatedAt, Comparator.nullsLast(Comparator.reverseOrder())))
                .toList();

        List<FlightPlan> activePlans = flights.findAll().stream()
                .filter(f -> f.isActive() && f.getDeletedAt() == null
                        && (f.getStatus() == FlightStatus.APPROVED || f.getStatus() == FlightStatus.ACTIVE))
                .sorted(Comparator
                        .comparingInt((FlightPlan f) -> f.getStatus() == FlightStatus.ACTIVE ? 0 : 1)
                        .thenComparing(FlightPlan::getCreatedAt, Comparator.nullsLast(Comparator.reverseOrder())))
                .toList();

        Map<UUID, FlightPlan> latestPlanByDrone = new HashMap<>();
        for (FlightPlan fp : activePlans) {
            if (fp.getDrone() != null && fp.getDrone().getId() != null) {
                latestPlanByDrone.putIfAbsent(fp.getDrone().getId(), fp);
            }
        }

        List<Map<String, Object>> result = new ArrayList<>();
        for (Drone d : activeDrones) {
            Map<String, Object> item = syncService.toDroneMap(d);
            FlightPlan fp = latestPlanByDrone.get(d.getId());
            if (fp != null) {
                Map<String, Object> fpMap = new LinkedHashMap<>();
                fpMap.put("flightId", fp.getId());
                fpMap.put("status", fp.getStatus());
                fpMap.put("departureName", fp.getDepartureName());
                fpMap.put("destinationName", fp.getDestinationName());
                fpMap.put("trajectoryJson", fp.getTrajectoryJson());
                item.put("activeFlightPlan", fpMap);
            } else {
                item.put("activeFlightPlan", null);
            }
            result.add(item);
        }
        return result;
    }

    @CrossOrigin(origins = "*", allowedHeaders = "*", methods = {RequestMethod.GET, RequestMethod.OPTIONS})
    @GetMapping("/integration/flight-plans")
    @Operation(summary = "Danh sách kế hoạch bay cho Khối 4", description = "Trả các kế hoạch bay APPROVED/ACTIVE/COMPLETED kèm waypoints để Khối 4 đồng bộ hiển thị realtime.")
    public List<Map<String, Object>> getIntegrationFlightPlans() {
        List<FlightPlan> relevant = flights.findAll().stream()
                .filter(f -> f.isActive() && f.getDeletedAt() == null
                        && (f.getStatus() == FlightStatus.APPROVED
                                || f.getStatus() == FlightStatus.ACTIVE
                                || f.getStatus() == FlightStatus.COMPLETED))
                .sorted(Comparator.comparing(FlightPlan::getCreatedAt, Comparator.nullsLast(Comparator.reverseOrder())))
                .toList();

        List<Map<String, Object>> result = new ArrayList<>();
        for (FlightPlan fp : relevant) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("plan_id", fp.getId() != null ? fp.getId().toString() : null);
            item.put("uav_id", fp.getDrone() != null ? fp.getDrone().getSerialNumber() : null);
            item.put("callsign", fp.getDrone() != null ? fp.getDrone().getSerialNumber() : null);
            item.put("operator_id", fp.getOperator() != null && fp.getOperator().getId() != null ? fp.getOperator().getId().toString() : null);
            item.put("status", fp.getStatus() != null ? fp.getStatus().name() : "APPROVED");
            item.put("altitude_reference", fp.getAltitudeReference());
            item.put("departure_name", fp.getDepartureName());
            item.put("destination_name", fp.getDestinationName());
            item.put("departure_time_utc", fp.getStartTime() != null ? fp.getStartTime().toString() : null);
            item.put("estimated_arrival_time_utc", fp.getEndTime() != null ? fp.getEndTime().toString() : null);
            if (fp.getDrone() != null) {
                item.put("uvin", fp.getDrone().getUvin());
                item.put("registration_status", fp.getDrone().getRegistrationStatus() != null
                        ? fp.getDrone().getRegistrationStatus().name() : null);
                Map<String, Object> profile = new LinkedHashMap<>();
                profile.put("max_speed_mps", fp.getDrone().getMaxSpeed());
                profile.put("max_flight_time_min", fp.getDrone().getMaxFlightTime());
                item.put("uav_profile", profile);
            }
            if (fp.getCrewMember() != null || fp.getAssignedCertificateCode() != null) {
                Map<String, Object> crewInfo = new LinkedHashMap<>();
                if (fp.getCrewMember() != null) {
                    crewInfo.put("crew_member_id", fp.getCrewMember().getId());
                    crewInfo.put("full_name", fp.getCrewMember().getFullName());
                    crewInfo.put("verification_status", fp.getCrewMember().getVerificationStatus() != null
                            ? fp.getCrewMember().getVerificationStatus().name() : null);
                }
                crewInfo.put("assigned_certificate_code", fp.getAssignedCertificateCode());
                crewInfo.put("assigned_certificate_type", fp.getAssignedCertificateType());
                item.put("crew", crewInfo);
            }
            try {
                item.put("waypoints", fp.getTrajectoryJson() != null ? mapper.readTree(fp.getTrajectoryJson()) : List.of());
            } catch (Exception ignored) {
                item.put("waypoints", List.of());
            }
            result.add(item);
        }
        return result;
    }

    @CrossOrigin(origins = "*", allowedHeaders = "*", methods = {RequestMethod.GET, RequestMethod.OPTIONS})
    @GetMapping("/integration/geozones")
    @Operation(summary = "Danh sách vùng cấm/hạn chế bay cho Khối 4", description = "Trả toàn bộ Geozones (NFZ/Restricted/TFR_UVR) đang hiệu lực để Khối 4 hiển thị và cảnh báo xâm nhập.")
    public List<Map<String, Object>> getIntegrationGeozones() {
        return geozones.findAll().stream()
                .filter(z -> z.isActive() && z.getDeletedAt() == null)
                .sorted(Comparator.comparing(Geozone::getCreatedAt, Comparator.nullsLast(Comparator.reverseOrder())))
                .map(syncService::toGeozoneMap)
                .toList();
    }

    @CrossOrigin(origins = "*", allowedHeaders = "*", methods = {RequestMethod.GET, RequestMethod.OPTIONS})
    @GetMapping("/integration/safety-configs")
    @Operation(summary = "Danh sách ngưỡng an toàn cho Khối 4", description = "Trả các bộ cấu hình tách biệt ngang/dọc, đệm thời gian và trần bay đang hiệu lực cho Khối 4.")
    public List<Map<String, Object>> getIntegrationSafetyConfigs() {
        return safetyConfigs.findAll().stream()
                .filter(c -> c.isActive() && c.getDeletedAt() == null)
                .sorted(Comparator.comparing(SafetyConfig::getCreatedAt, Comparator.nullsLast(Comparator.reverseOrder())))
                .map(syncService::toSafetyConfigMap)
                .toList();
    }

    @CrossOrigin(origins = "*", allowedHeaders = "*", methods = {RequestMethod.GET, RequestMethod.OPTIONS})
    @GetMapping("/integration/drones")
    @Operation(summary = "Danh sách UAV & mã UVIN cho Khối 4", description = "Trả toàn bộ UAV đang hiệu lực kèm mã định danh UVIN và trạng thái thẩm định.")
    public List<Map<String, Object>> getIntegrationDrones() {
        return drones.findAll().stream()
                .filter(d -> d.isActive() && d.getDeletedAt() == null)
                .sorted(Comparator.comparing(Drone::getCreatedAt, Comparator.nullsLast(Comparator.reverseOrder())))
                .map(syncService::toDroneMap)
                .toList();
    }

    @CrossOrigin(origins = "*", allowedHeaders = "*", methods = {RequestMethod.GET, RequestMethod.OPTIONS})
    @GetMapping("/integration/crew")
    @Operation(summary = "Danh sách nhân sự Crew & chứng chỉ cho Khối 4", description = "Trả toàn bộ nhân sự điều khiển đang hiệu lực kèm thông tin chứng chỉ và trạng thái xác thực.")
    public List<Map<String, Object>> getIntegrationCrew() {
        return crewMembers.findAll().stream()
                .filter(m -> m.isActive() && m.getDeletedAt() == null)
                .sorted(Comparator.comparing(CrewMember::getCreatedAt, Comparator.nullsLast(Comparator.reverseOrder())))
                .map(syncService::toCrewMap)
                .toList();
    }

    @CrossOrigin(origins = "*", allowedHeaders = "*", methods = {RequestMethod.GET, RequestMethod.OPTIONS})
    @GetMapping("/integration/vertiports")
    @Operation(summary = "Danh sách sân đáp UAV đã duyệt cho Khối 2 & Khối 4", description = "Trả toàn bộ sân đáp APPROVED đang hiệu lực kèm tọa độ & cao độ elevationM.")
    public List<Map<String, Object>> getIntegrationVertiports() {
        return vertiports.findByActiveTrueAndApprovalStatusOrderByCreatedAtDesc("APPROVED").stream()
                .filter(v -> v.getDeletedAt() == null)
                .map(syncService::toVertiportMap)
                .toList();
    }
}
