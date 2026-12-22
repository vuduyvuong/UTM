package vn.utm;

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
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:utm-auto-approve-test;DB_CLOSE_DELAY=-1",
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
class FlightAutoApprovalTests {

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private UserAccountRepository users;
    @Autowired private RoleRepository roles;
    @Autowired private DroneRepository drones;
    @Autowired private SafetyConfigRepository safetyConfigs;
    @Autowired private GeozoneRepository geozones;
    @Autowired private IntegrationDeliveryRepository deliveries;
    @Autowired private AuthService auth;

    @Test
    void autoApprovesSingleGreenZoneFlightUnder50mAndKeepsOthersPending() throws Exception {
        ensureSafetyConfig();
        ensureSampleGeozone();

        UserAccount op = createOperator("auto_op_" + UUID.randomUUID().toString().substring(0, 6));
        Drone d1 = createApprovedDrone(op, "AA-1-" + UUID.randomUUID().toString().substring(0, 5));
        Drone d2 = createApprovedDrone(op, "AA-2-" + UUID.randomUUID().toString().substring(0, 5));
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(AuthService.SESSION_ACCOUNT_ID, op.getId());

        // 1. Vùng xanh (Hòa Xuân / Cẩm Lệ, xa sân bay & trung tâm), độ cao <= 50m -> tự động APPROVED
        Instant s1 = Instant.now().plus(10, ChronoUnit.MINUTES);
        Instant e1 = s1.plus(10, ChronoUnit.MINUTES);
        String okBody = buildFlightBody(d1.getId(), s1, e1, 15.9950, 108.2200, 15.9980, 108.2250, 40.0);

        String respJson = mvc.perform(post("/api/flights").session(session)
                        .contentType(MediaType.APPLICATION_JSON).content(okBody))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("APPROVED"))
                .andReturn().getResponse().getContentAsString();
        UUID approvedId = UUID.fromString(mapper.readTree(respJson).get("id").asText());
        assertEquals(2, deliveries.findTop100ByFlightIdOrderByCreatedAtDesc(approvedId).size(),
                "Kế hoạch tự duyệt phải phát bản tin flightplan.accepted cho cả MONITORING và SIMULATION");

        // 2. Vùng xanh nhưng độ cao > 50m (60m) -> giữ PENDING
        Instant s2 = e1.plus(5, ChronoUnit.MINUTES);
        Instant e2 = s2.plus(10, ChronoUnit.MINUTES);
        String highBody = buildFlightBody(d1.getId(), s2, e2, 15.9950, 108.2200, 15.9980, 108.2250, 60.0);
        mvc.perform(post("/api/flights").session(session)
                        .contentType(MediaType.APPLICATION_JSON).content(highBody))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("PENDING"));

        // 3. Độ cao <= 50m nhưng đoạn bay cắt ngang Geozone (tâm 16.0678, 108.2225, R=750m) -> giữ PENDING
        Instant s3 = e2.plus(5, ChronoUnit.MINUTES);
        Instant e3 = s3.plus(10, ChronoUnit.MINUTES);
        String crossZoneBody = buildFlightBody(d1.getId(), s3, e3, 16.0678, 108.2100, 16.0678, 108.2350, 35.0);
        mvc.perform(post("/api/flights").session(session)
                        .contentType(MediaType.APPLICATION_JSON).content(crossZoneBody))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("PENDING"));

        // 4. Nộp theo lô (batch) 1 UAV vùng xanh <= 50m (như giao diện web gửi) -> tự động APPROVED
        Instant s4Single = e3.plus(5, ChronoUnit.MINUTES);
        Instant e4Single = s4Single.plus(10, ChronoUnit.MINUTES);
        String singleBatchBody = mapper.writeValueAsString(Map.of(
                "droneIds", List.of(d2.getId()),
                "startTime", s4Single.toString(),
                "endTime", e4Single.toString(),
                "departureName", "Hoa Xuan",
                "destinationName", "Cam Le",
                "trajectoryJson", mapper.writeValueAsString(List.of(
                        Map.of("latitude", 15.9950, "longitude", 108.2200, "altitude", 40.0, "time", s4Single.toString()),
                        Map.of("latitude", 15.9980, "longitude", 108.2250, "altitude", 40.0, "time", e4Single.toString())
                ))
        ));
        mvc.perform(post("/api/flights/batch").session(session)
                        .contentType(MediaType.APPLICATION_JSON).content(singleBatchBody))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$[0].status").value("APPROVED"));

        // 5. Nộp theo lô (batch) nhiều UAV dù vùng xanh <= 50m vẫn giữ PENDING cho Admin duyệt
        Instant s4 = e4Single.plus(5, ChronoUnit.MINUTES);
        Instant e4 = s4.plus(10, ChronoUnit.MINUTES);
        String batchBody = mapper.writeValueAsString(Map.of(
                "droneIds", List.of(d1.getId(), d2.getId()),
                "startTime", s4.toString(),
                "endTime", e4.toString(),
                "departureName", "Hoa Xuan",
                "destinationName", "Cam Le",
                "trajectoryJson", mapper.writeValueAsString(List.of(
                        Map.of("latitude", 15.9950, "longitude", 108.2200, "altitude", 35.0, "time", s4.toString()),
                        Map.of("latitude", 15.9980, "longitude", 108.2250, "altitude", 35.0, "time", e4.toString())
                ))
        ));
        mvc.perform(post("/api/flights/batch").session(session)
                        .contentType(MediaType.APPLICATION_JSON).content(batchBody))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$[0].status").value("PENDING"))
                .andExpect(jsonPath("$[1].status").value("PENDING"));
    }

    private void ensureSafetyConfig() {
        if (!safetyConfigs.findAllByActiveTrueAndDeletedAtIsNullOrderByCreatedAtAsc().isEmpty()) return;
        SafetyConfig cfg = new SafetyConfig();
        cfg.setCode("TEST-STD");
        cfg.setName("Test Standard");
        cfg.setAutoApproveMaxAltitudeM(50.0);
        cfg.setAllowAutoApproveGreenZone(true);
        safetyConfigs.save(cfg);
    }

    private void ensureSampleGeozone() {
        if (geozones.findByCodeIgnoreCase("RES-TEST-CENTER").isPresent()) return;
        Geozone z = new Geozone();
        z.setCode("RES-TEST-CENTER");
        z.setName("Restricted Center");
        z.setZoneType("RESTRICTED");
        z.setCategory("STATIC");
        z.setCenterLat(16.0678);
        z.setCenterLng(108.2225);
        z.setRadiusMeters(750.0);
        z.setMinAltitudeM(0.0);
        z.setMaxAltitudeM(120.0);
        geozones.save(z);
    }

    private UserAccount createOperator(String username) {
        Role role = roles.findByCode("OPERATOR").orElseThrow();
        UserAccount u = new UserAccount();
        u.setUsername(username);
        u.setEmail(username + "@utm.vn");
        u.setPhone("091" + Math.abs(username.hashCode() % 10000000));
        u.setPasswordHash(auth.hash("operator123456"));
        u.setFullName(username);
        u.setRole(role);
        return users.save(u);
    }

    private Drone createApprovedDrone(UserAccount owner, String serial) {
        Drone d = new Drone();
        d.setOwner(owner);
        d.setModel("DJI-Mavic-3");
        d.setSerialNumber(serial);
        d.setDroneType(DroneType.MULTIROTOR);
        d.setMaxFlightTime(30);
        d.setMaxSpeed(15.0);
        d.setRegistrationStatus(RegistrationStatus.APPROVED);
        d.setUvin("VN-UAV-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase());
        return drones.save(d);
    }

    private String buildFlightBody(UUID droneId, Instant start, Instant end,
                                   double lat1, double lon1, double lat2, double lon2, double alt) throws Exception {
        return mapper.writeValueAsString(Map.of(
                "droneId", droneId,
                "startTime", start.toString(),
                "endTime", end.toString(),
                "departureName", "Diem A",
                "destinationName", "Diem B",
                "trajectoryJson", mapper.writeValueAsString(List.of(
                        Map.of("latitude", lat1, "longitude", lon1, "altitude", alt, "time", start.toString()),
                        Map.of("latitude", lat2, "longitude", lon2, "altitude", alt, "time", end.toString())
                ))
        ));
    }
}
