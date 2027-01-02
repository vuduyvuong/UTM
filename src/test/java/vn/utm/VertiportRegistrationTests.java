package vn.utm;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:vertiport_test;DB_CLOSE_DELAY=-1",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "spring.datasource.username=sa",
        "spring.datasource.password=",
        "spring.jpa.database-platform=org.hibernate.dialect.H2Dialect",
        "spring.jpa.properties.hibernate.dialect=org.hibernate.dialect.H2Dialect",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "utm.bootstrap.username=testadmin",
        "utm.bootstrap.password=TestAdminPass#2026"
})
@AutoConfigureMockMvc
@ActiveProfiles("test")
class VertiportRegistrationTests {

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;

    private MockHttpSession login(String username, String password) throws Exception {
        MvcResult res = mvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of("username", username, "password", password))))
                .andExpect(status().isOk())
                .andReturn();
        return (MockHttpSession) res.getRequest().getSession(false);
    }

    @Test
    void operatorRegistersVertiportAndManagerApproves() throws Exception {
        // Register a fresh operator account
        String opUser = "op_vp_" + System.currentTimeMillis();
        mvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "username", opUser,
                                "password", "OperatorPass#2026",
                                "fullName", "Phi công thử nghiệm",
                                "email", opUser + "@example.com",
                                "phone", "0905123456",
                                "accountType", "INDIVIDUAL"))))
                .andExpect(status().isCreated());

        MockHttpSession opSession = login(opUser, "OperatorPass#2026");

        String vpCode = "VP-FW-" + (System.currentTimeMillis() % 100000);
        // Operator registers a new ground fixed-wing landing pad -> PENDING
        MvcResult createRes = mvc.perform(post("/api/vertiports")
                        .session(opSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "code", vpCode,
                                "name", "Sân đáp Cánh bằng Hòa Xuân",
                                "padType", "GROUND_FIXED_WING",
                                "latitude", 16.0155,
                                "longitude", 108.2215,
                                "elevationM", 2.0,
                                "widthM", 20.0,
                                "lengthM", 180.0,
                                "yawDeg", 90.0,
                                "address", "Hòa Xuân, Cẩm Lệ, Đà Nẵng"))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.approvalStatus").value("PENDING"))
                .andExpect(jsonPath("$.padType").value("GROUND_FIXED_WING"))
                .andReturn();

        JsonNode created = mapper.readTree(createRes.getResponse().getContentAsString());
        String vpId = created.get("id").asText();

        // Operator cannot self-approve
        mvc.perform(put("/api/vertiports/" + vpId + "/approve").session(opSession))
                .andExpect(status().isForbidden());

        // Admin cannot approve vertiport; Manager approves
        MockHttpSession adminSession = login("testadmin", "TestAdminPass#2026");
        mvc.perform(put("/api/vertiports/" + vpId + "/approve")
                        .session(adminSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"note\":\"Đủ điều kiện an toàn\"}"))
                .andExpect(status().isForbidden());

        String rolesRes = mvc.perform(get("/api/roles").session(adminSession))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        String managerRoleId = null;
        for (JsonNode r : mapper.readTree(rolesRes).get("content")) {
            if ("MANAGER".equals(r.get("code").asText())) {
                managerRoleId = r.get("id").asText();
                break;
            }
        }
        mvc.perform(post("/api/users")
                        .session(adminSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "username", "testmanager_vp",
                                "password", "ManagerPass#2026",
                                "fullName", "Test Manager",
                                "email", "mgr_vp@utm.vn",
                                "phone", "0909888777",
                                "roleId", managerRoleId))))
                .andExpect(status().isCreated());
        MockHttpSession managerSession = login("testmanager_vp", "ManagerPass#2026");
        mvc.perform(put("/api/vertiports/" + vpId + "/approve")
                        .session(managerSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"note\":\"Đủ điều kiện an toàn\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.approvalStatus").value("APPROVED"));

        // Public approved endpoint includes the approved vertiport + all 7 seeded pads (including VP-DN-C4) + CORS header
        mvc.perform(get("/api/vertiports/approved").header("Origin", "http://localhost:3000"))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", "*"))
                .andExpect(jsonPath("$[?(@.code=='" + vpCode + "')]").exists())
                .andExpect(jsonPath("$[?(@.code=='VP-DN-C4')]").exists());

        mvc.perform(get("/api/integration/vertiports").header("Origin", "http://localhost:3000"))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", "*"))
                .andExpect(jsonPath("$[?(@.code=='" + vpCode + "')]").exists());

        // Reject vertiport registration when elevationM > 115m (exceeds 120m ceiling safety margin)
        mvc.perform(post("/api/vertiports")
                        .session(opSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "name", "Sân quá trần",
                                "padType", "ROOFTOP_MULTIROTOR",
                                "latitude", 16.0600,
                                "longitude", 108.2250,
                                "elevationM", 118.0))))
                .andExpect(status().isBadRequest());

        // Register & approve a high rooftop pad (elevationM = 45m) and verify FlightPlan enforces endpoint altitude >= elevationM
        MvcResult highPadRes = mvc.perform(post("/api/vertiports")
                        .session(managerSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "name", "Sân đáp Nóc Tòa 45m",
                                "padType", "ROOFTOP_MULTIROTOR",
                                "latitude", 16.0585,
                                "longitude", 108.2230,
                                "elevationM", 45.0))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.approvalStatus").value("APPROVED"))
                .andReturn();
        String highPadId = mapper.readTree(highPadRes.getResponse().getContentAsString()).get("id").asText();

        // Register & approve a drone for operator
        MvcResult droneRes = mvc.perform(post("/api/drones")
                        .session(opSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "serialNumber", "UAV-VP-" + (System.currentTimeMillis() % 100000),
                                "model", "DJI Matrice 350",
                                "droneType", "MULTIROTOR",
                                "maxSpeed", 15.0,
                                "maxFlightTime", 45))))
                .andExpect(status().isCreated())
                .andReturn();
        String droneId = mapper.readTree(droneRes.getResponse().getContentAsString()).get("id").asText();
        mvc.perform(put("/api/drones/" + droneId + "/review")
                        .session(managerSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"APPROVED\",\"reviewNote\":\"OK\"}"))
                .andExpect(status().isOk());

        Instant tStart = Instant.now().plusSeconds(600);
        Instant tEnd = tStart.plusSeconds(600);

        // Flight plan with departure waypoint altitude 30m < pad elevation 45m -> 400 Bad Request
        String badTraj = mapper.writeValueAsString(List.of(
                Map.of("latitude", 16.0585, "longitude", 108.2230, "altitude", 30.0, "time", tStart.toString()),
                Map.of("latitude", 16.0155, "longitude", 108.2215, "altitude", 25.0, "time", tEnd.toString())));
        mvc.perform(post("/api/flights")
                        .session(opSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "droneId", droneId,
                                "startTime", tStart.toString(),
                                "endTime", tEnd.toString(),
                                "departureName", "Sân 45m",
                                "destinationName", "Sân Hòa Xuân",
                                "departureVertiportId", highPadId,
                                "destinationVertiportId", vpId,
                                "trajectoryJson", badTraj))))
                .andExpect(status().isBadRequest());

        // Flight plan with departure altitude 50m (45m + 5m) and destination altitude 7m (2m + 5m) -> 201 Created
        String goodTraj = mapper.writeValueAsString(List.of(
                Map.of("latitude", 16.0585, "longitude", 108.2230, "altitude", 50.0, "time", tStart.toString()),
                Map.of("latitude", 16.0155, "longitude", 108.2215, "altitude", 7.0, "time", tEnd.toString())));
        mvc.perform(post("/api/flights")
                        .session(opSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "droneId", droneId,
                                "startTime", tStart.toString(),
                                "endTime", tEnd.toString(),
                                "departureName", "Sân 45m",
                                "destinationName", "Sân Hòa Xuân",
                                "departureVertiportId", highPadId,
                                "destinationVertiportId", vpId,
                                "trajectoryJson", goodTraj))))
                .andExpect(status().isCreated());
    }
}
