package vn.utm;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import vn.utm.common.enums.DroneType;
import vn.utm.common.enums.FlightStatus;
import vn.utm.common.enums.RegistrationStatus;
import vn.utm.common.enums.SnapshotFlushReason;
import vn.utm.model.*;
import vn.utm.repository.*;
import vn.utm.service.AuthService;
import vn.utm.service.FlightTrajectoryRecallService;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:utm-recall-test;DB_CLOSE_DELAY=-1",
        "spring.config.import=",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "spring.datasource.username=sa",
        "spring.datasource.password=",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "spring.jpa.properties.hibernate.dialect=org.hibernate.dialect.H2Dialect",
        "spring.sql.init.schema-locations=classpath:db/h2-time-marker.sql",
        "utm.integration.mode=mock",
        "utm.bootstrap.username=",
        "utm.bootstrap.password=",
        "utm.recall.snapshot-interval-ms=3600000",
        "logging.level.root=WARN"
})
@ActiveProfiles("test")
@AutoConfigureMockMvc
class FlightTrajectoryRecallTests {

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private UserAccountRepository users;
    @Autowired private RoleRepository roles;
    @Autowired private DroneRepository drones;
    @Autowired private FlightPlanRepository flights;
    @Autowired private FlightTrajectorySnapshotRepository snapshots;
    @Autowired private AuthService auth;
    @Autowired private FlightTrajectoryRecallService recallService;

    @Test
    void recordsHeadingChangeCompressesWithRdpFlushesOnLandedAndEnforcesPermissions() throws Exception {
        UserAccount op1 = createUser("recall_op1", "OPERATOR");
        UserAccount op2 = createUser("recall_op2", "OPERATOR");
        UserAccount admin = createUser("recall_admin", "ADMIN");

        Drone drone = new Drone();
        drone.setOwner(op1);
        drone.setModel("DJI-M300");
        drone.setSerialNumber("RC-" + UUID.randomUUID().toString().substring(0, 6));
        drone.setDroneType(DroneType.MULTIROTOR);
        drone.setMaxFlightTime(30);
        drone.setMaxSpeed(20.0);
        drone.setRegistrationStatus(RegistrationStatus.APPROVED);
        drone = drones.save(drone);

        Instant start = Instant.now().plus(1, ChronoUnit.MINUTES);
        Instant end = start.plus(20, ChronoUnit.MINUTES);
        FlightPlan plan = new FlightPlan();
        plan.setDrone(drone);
        plan.setOperator(op1);
        plan.setStartTime(start);
        plan.setEndTime(end);
        plan.setDepartureName("Hoa Xuan");
        plan.setDestinationName("Son Tra");
        plan.setStatus(FlightStatus.APPROVED);
        plan.setTrajectoryJson(mapper.writeValueAsString(List.of(
                Map.of("latitude", 16.0500, "longitude", 108.2000, "altitude", 40.0, "time", start.toString()),
                Map.of("latitude", 16.0600, "longitude", 108.2100, "altitude", 40.0, "time", end.toString())
        )));
        plan = flights.save(plan);

        // 1. Gửi gói UNLINKED -> không được lưu vào bảng snapshot
        mvc.perform(post("/api/integration/monitoring-updates")
                .contentType(MediaType.APPLICATION_JSON)
                .content(mapper.writeValueAsString(Map.of(
                        "droneId", drone.getSerialNumber(),
                        "latitude", 16.0500,
                        "longitude", 108.2000,
                        "altitude", 20.0
                ))))
                .andExpect(status().isOk());
        assertEquals(0, snapshots.countByFlightId(plan.getId()));

        // 2. Khung 1: bay thẳng 6 điểm + 1 điểm đổi hướng >= 15° -> nén RDP
        Instant t0 = Instant.now();
        for (int i = 0; i < 6; i++) {
            postTelemetry(plan.getId(), drone.getId(),
                    16.0500 + i * 0.0002, 108.2000, 40.0, 0.0, 8.0, "AIRBORNE", t0.plusSeconds(i * 5L));
        }
        // Đổi hướng sang Đông (90°)
        postTelemetry(plan.getId(), drone.getId(),
                16.0512, 108.2005, 40.0, 90.0, 8.0, "AIRBORNE", t0.plusSeconds(35));
        postTelemetry(plan.getId(), drone.getId(),
                16.0512, 108.2015, 40.0, 90.0, 8.0, "AIRBORNE", t0.plusSeconds(40));

        recallService.flushPeriodicSnapshots();

        List<FlightTrajectorySnapshot> saved = snapshots.findByFlightIdOrderByWindowIndexAsc(plan.getId());
        assertEquals(1, saved.size());
        FlightTrajectorySnapshot first = saved.get(0);
        assertEquals(1, first.getWindowIndex());
        assertEquals(8, first.getRawPointCount());
        assertTrue(first.getRetainedPointCount() < first.getRawPointCount(), "RDP + Thresholding phải nén giảm số điểm");
        assertEquals(SnapshotFlushReason.PERIODIC, first.getFlushReason());

        JsonNode events = mapper.readTree(first.getEventsJson());
        List<String> types = new ArrayList<>();
        events.forEach(ev -> types.add(ev.get("eventType").asText()));
        assertTrue(types.stream().anyMatch(t -> t.contains("TAKEOFF")));
        assertTrue(types.stream().anyMatch(t -> t.contains("HEADING_CHANGE")));

        // 3. Khung 2: nhận gói LANDED -> tự động flush ngay không cần đợi chu kỳ
        postTelemetry(plan.getId(), drone.getId(),
                16.0512, 108.2020, 35.0, 90.0, 5.0, "AIRBORNE", t0.plusSeconds(50));
        postTelemetry(plan.getId(), drone.getId(),
                16.0512, 108.2022, 0.0, 90.0, 0.0, "LANDED", t0.plusSeconds(60));

        saved = snapshots.findByFlightIdOrderByWindowIndexAsc(plan.getId());
        assertEquals(2, saved.size());
        assertEquals(SnapshotFlushReason.LANDED, saved.get(1).getFlushReason());

        // 4. Kiểm tra API trajectory-history & phân quyền
        MockHttpSession op1Session = loginSession(op1);
        MockHttpSession op2Session = loginSession(op2);
        MockHttpSession adminSession = loginSession(admin);

        mvc.perform(get("/api/flights/{id}/trajectory-history", plan.getId()).session(op2Session))
                .andExpect(status().isForbidden());

        mvc.perform(get("/api/flights/{id}/trajectory-history", plan.getId()).session(op1Session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.snapshotCount").value(2))
                .andExpect(jsonPath("$.totalRawPoints").value(10))
                .andExpect(jsonPath("$.snapshots[0].flushReason").value("PERIODIC"))
                .andExpect(jsonPath("$.snapshots[1].flushReason").value("LANDED"));

        mvc.perform(get("/api/flights/{id}/trajectory-history", plan.getId()).session(adminSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.plannedWaypoints.length()").value(2));
    }

    @Test
    void acceptsNestedCurrentPositionFromKhoi4AndDeduplicatesLanded() throws Exception {
        UserAccount op = createUser("recall_k4_op", "OPERATOR");

        Drone drone = new Drone();
        drone.setOwner(op);
        drone.setModel("DJI-M350");
        drone.setSerialNumber("K4-" + UUID.randomUUID().toString().substring(0, 6));
        drone.setDroneType(DroneType.MULTIROTOR);
        drone.setMaxFlightTime(30);
        drone.setMaxSpeed(20.0);
        drone.setRegistrationStatus(RegistrationStatus.APPROVED);
        drone = drones.save(drone);

        Instant start = Instant.now().plus(1, ChronoUnit.MINUTES);
        Instant end = start.plus(15, ChronoUnit.MINUTES);
        FlightPlan plan = new FlightPlan();
        plan.setDrone(drone);
        plan.setOperator(op);
        plan.setStartTime(start);
        plan.setEndTime(end);
        plan.setDepartureName("Cau Rong");
        plan.setDestinationName("Song Han");
        plan.setStatus(FlightStatus.APPROVED);
        plan.setTrajectoryJson(mapper.writeValueAsString(List.of(
                Map.of("latitude", 16.0612, "longitude", 108.2245, "altitude", 60.0, "time", start.toString()),
                Map.of("latitude", 16.0723, "longitude", 108.2256, "altitude", 60.0, "time", end.toString())
        )));
        plan = flights.save(plan);

        Instant t0 = Instant.now();
        postNestedKhoi4Telemetry(plan.getId(), drone.getSerialNumber(), 16.0612, 108.2245, 60.0, 0.0, 10.0, "FLYING", t0);
        postNestedKhoi4Telemetry(plan.getId(), drone.getSerialNumber(), 16.0650, 108.2250, 60.0, 25.0, 10.0, "FLYING", t0.plusSeconds(4));
        postNestedKhoi4Telemetry(plan.getId(), drone.getSerialNumber(), 16.0723, 108.2256, 0.0, 0.0, 0.0, "LANDED", t0.plusSeconds(8));
        // Duplicate LANDED packet should be ignored cleanly
        postNestedKhoi4Telemetry(plan.getId(), drone.getSerialNumber(), 16.0723, 108.2256, 0.0, 0.0, 0.0, "LANDED", t0.plusSeconds(10));

        List<FlightTrajectorySnapshot> saved = snapshots.findByFlightIdOrderByWindowIndexAsc(plan.getId());
        assertEquals(1, saved.size());
        assertEquals(SnapshotFlushReason.LANDED, saved.get(0).getFlushReason());
        assertEquals(3, saved.get(0).getRawPointCount());
        assertEquals(16.0723, saved.get(0).getEndLatitude(), 1e-6);
    }

    private void postNestedKhoi4Telemetry(UUID flightId, String droneId, double lat, double lon, double alt,
                                          double heading, double speed, String flightState, Instant ts) throws Exception {
        Map<String, Object> currentPos = new LinkedHashMap<>();
        currentPos.put("latitude", lat);
        currentPos.put("longitude", lon);
        currentPos.put("altitudeM", alt);
        currentPos.put("headingDeg", heading);
        currentPos.put("groundSpeedMps", speed);

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("schemaVersion", "1.0");
        body.put("eventType", "monitoring.progress");
        body.put("flightId", flightId.toString());
        body.put("droneId", droneId);
        body.put("flightState", flightState);
        body.put("timestampUtc", ts.toString());
        body.put("currentPosition", currentPos);

        mvc.perform(post("/api/integration/monitoring-updates")
                .contentType(MediaType.APPLICATION_JSON)
                .content(mapper.writeValueAsString(body)))
                .andExpect(status().isOk());
    }

    private void postTelemetry(UUID flightId, UUID droneId, double lat, double lon, double alt,
                               double heading, double speed, String flightState, Instant ts) throws Exception {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("flightId", flightId.toString());
        body.put("droneId", droneId.toString());
        body.put("latitude", lat);
        body.put("longitude", lon);
        body.put("altitude", alt);
        body.put("heading", heading);
        body.put("speed", speed);
        body.put("flightState", flightState);
        body.put("timestampUtc", ts.toString());
        mvc.perform(post("/api/integration/monitoring-updates")
                .contentType(MediaType.APPLICATION_JSON)
                .content(mapper.writeValueAsString(body)))
                .andExpect(status().isOk());
    }

    private UserAccount createUser(String username, String roleCode) {
        Role role = roles.findByCode(roleCode).orElseThrow();
        UserAccount u = new UserAccount();
        u.setUsername(username);
        u.setEmail(username + "@utm.vn");
        u.setPhone("090" + Math.abs(username.hashCode() % 10000000));
        u.setPasswordHash("hashed");
        u.setFullName(username);
        u.setRole(role);
        return users.save(u);
    }

    private MockHttpSession loginSession(UserAccount account) {
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(AuthService.SESSION_ACCOUNT_ID, account.getId());
        return session;
    }
}
