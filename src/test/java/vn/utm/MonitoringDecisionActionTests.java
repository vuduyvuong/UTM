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
import vn.utm.common.enums.*;
import vn.utm.model.*;
import vn.utm.repository.*;
import vn.utm.service.AuthService;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:utm-decision-action-test;DB_CLOSE_DELAY=-1",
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
        "logging.level.root=WARN"
})
@ActiveProfiles("test")
@AutoConfigureMockMvc
class MonitoringDecisionActionTests {

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private UserAccountRepository users;
    @Autowired private RoleRepository roles;
    @Autowired private DroneRepository drones;
    @Autowired private FlightPlanRepository flights;
    @Autowired private MonitoringDecisionRepository decisionsRepo;
    @Autowired private SystemLogRepository logs;
    @Autowired private AuthService auth;

    @Test
    void linksDecisionToFlightPlanAllowsOperatorAcceptAndAdminRevoke() throws Exception {
        UserAccount op1 = createUser("dec_op1_" + UUID.randomUUID().toString().substring(0, 5), "OPERATOR");
        UserAccount op2 = createUser("dec_op2_" + UUID.randomUUID().toString().substring(0, 5), "OPERATOR");
        UserAccount admin = createUser("dec_adm_" + UUID.randomUUID().toString().substring(0, 5), "ADMIN");

        Drone drone = new Drone();
        drone.setOwner(op1);
        drone.setModel("DJI-M30");
        drone.setSerialNumber("DEC-" + UUID.randomUUID().toString().substring(0, 6));
        drone.setDroneType(DroneType.MULTIROTOR);
        drone.setMaxFlightTime(30);
        drone.setMaxSpeed(20.0);
        drone.setRegistrationStatus(RegistrationStatus.APPROVED);
        drone.setUvin("VN-UAV-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase());
        drone = drones.save(drone);

        Instant start = Instant.now().plus(5, ChronoUnit.MINUTES);
        Instant end = start.plus(20, ChronoUnit.MINUTES);
        FlightPlan plan = new FlightPlan();
        plan.setDrone(drone);
        plan.setOperator(op1);
        plan.setStartTime(start);
        plan.setEndTime(end);
        plan.setStatus(FlightStatus.APPROVED);
        plan.setTrajectoryJson(mapper.writeValueAsString(List.of(
                Map.of("latitude", 16.0, "longitude", 108.2, "altitude", 40.0, "time", start.toString()),
                Map.of("latitude", 16.01, "longitude", 108.21, "altitude", 40.0, "time", end.toString())
        )));
        plan = flights.save(plan);

        // 1. Khối 4 gửi quyết định điều phối về Khối 1
        String decRes = mvc.perform(post("/api/integration/monitoring-decisions")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "flightId", plan.getId().toString(),
                                "droneId", drone.getSerialNumber(),
                                "actionType", "ALTITUDE_CHANGE",
                                "decisionStatus", "EXECUTING",
                                "instructionSummary", "Đổi độ cao +20m (mục tiêu 60m)",
                                "reason", "Tránh xung đột không phận"
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.linkedFlightId").value(plan.getId().toString()))
                .andReturn().getResponse().getContentAsString();
        String decisionId = mapper.readTree(decRes).get("decisionId").asText();

        assertTrue(decisionsRepo.findByDecisionId(decisionId).isPresent(), "Quyết định phải được lưu bền vững vào bảng monitoring_decisions");
        assertTrue(logs.findAll().stream().anyMatch(l -> "MONITORING_DECISION_RECEIVED".equals(l.getActionType())));

        MockHttpSession op1Session = loginSession(op1);
        MockHttpSession op2Session = loginSession(op2);
        MockHttpSession adminSession = loginSession(admin);

        // 2. Operator khác và Admin không được bấm ACCEPT
        mvc.perform(post("/api/integration/monitoring-decisions/{id}/action", decisionId)
                        .session(op2Session)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"action\":\"ACCEPT\"}"))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/integration/monitoring-decisions/{id}/action", decisionId)
                        .session(adminSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"action\":\"ACCEPT\"}"))
                .andExpect(status().isForbidden());

        // 3. Operator chủ chuyến bay ACCEPT -> FlightPlan APPROVED -> ACTIVE; bấm lại lần 2 bị chặn
        mvc.perform(post("/api/integration/monitoring-decisions/{id}/action", decisionId)
                        .session(op1Session)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"action\":\"ACCEPT\",\"note\":\"Đã tăng độ cao\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.handlingStatus").value("OPERATOR_ACCEPTED"))
                .andExpect(jsonPath("$.flightStatus").value("ACTIVE"));

        mvc.perform(post("/api/integration/monitoring-decisions/{id}/action", decisionId)
                        .session(op1Session)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"action\":\"ACCEPT\"}"))
                .andExpect(status().isBadRequest());

        assertEquals(FlightStatus.ACTIVE, flights.findById(plan.getId()).orElseThrow().getStatus());

        // 4. Operator và Admin không được REVOKE; Manager cũng không được REVOKE trên quyết định đã OPERATOR_ACCEPTED
        UserAccount manager = createUser("dec_manager", "MANAGER");
        MockHttpSession managerSession = loginSession(manager);

        mvc.perform(post("/api/integration/monitoring-decisions/{id}/action", decisionId)
                        .session(op1Session)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"action\":\"REVOKE\",\"note\":\"Test\"}"))
                .andExpect(status().isForbidden());

        mvc.perform(post("/api/integration/monitoring-decisions/{id}/action", decisionId)
                        .session(adminSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"action\":\"REVOKE\",\"note\":\"Test\"}"))
                .andExpect(status().isForbidden());

        mvc.perform(post("/api/integration/monitoring-decisions/{id}/action", decisionId)
                        .session(managerSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"action\":\"REVOKE\",\"note\":\"Hủy khẩn cấp từ Khối 4\"}"))
                .andExpect(status().isBadRequest());

        // 5. Tạo quyết định mới (PENDING_ACTION) -> Manager REVOKE thành công -> FlightPlan ACTIVE -> CANCELLED
        String decisionId2 = "DEC-TEST-002";
        mvc.perform(post("/api/integration/monitoring-decisions")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "decisionId": "%s",
                                  "flightId": "%s",
                                  "droneId": "DRONE-DEC-01",
                                  "actionType": "HOLD",
                                  "decisionStatus": "EXECUTING",
                                  "instructionSummary": "Giữ vị trí khẩn cấp",
                                  "reason": "Vi phạm không phận"
                                }
                                """.formatted(decisionId2, plan.getId())))
                .andExpect(status().isOk());

        mvc.perform(post("/api/integration/monitoring-decisions/{id}/action", decisionId2)
                        .session(managerSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"action\":\"REVOKE\",\"note\":\"Hủy khẩn cấp từ Khối 4\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.handlingStatus").value("MANAGER_INTERVENED"))
                .andExpect(jsonPath("$.flightStatus").value("CANCELLED"));

        assertEquals(FlightStatus.CANCELLED, flights.findById(plan.getId()).orElseThrow().getStatus());

        // 6. Kiểm tra monitoring-feed trả về trạng thái mới nhất
        String feedJson = mvc.perform(get("/api/integration/monitoring-feed").session(adminSession))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        JsonNode feed = mapper.readTree(feedJson);
        assertEquals("CANCELLED", feed.get("recentDecisions").get(0).get("flightStatus").asText());
    }

    private UserAccount createUser(String username, String roleCode) {
        Role role = roles.findByCode(roleCode).orElseThrow();
        UserAccount u = new UserAccount();
        u.setUsername(username);
        u.setEmail(username + "@utm.vn");
        u.setPhone("092" + Math.abs(username.hashCode() % 10000000));
        u.setPasswordHash(auth.hash("password123456"));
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
