package vn.utm;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import vn.utm.common.enums.DroneType;
import vn.utm.common.enums.FlightStatus;
import vn.utm.common.enums.RegistrationStatus;
import vn.utm.model.Drone;
import vn.utm.model.FlightPlan;
import vn.utm.model.Role;
import vn.utm.model.UserAccount;
import vn.utm.repository.DroneRepository;
import vn.utm.repository.FlightPlanRepository;
import vn.utm.repository.RoleRepository;
import vn.utm.repository.UserAccountRepository;
import vn.utm.service.AuthService;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:utm-registered-uavs-priority-test;DB_CLOSE_DELAY=-1",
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
class RegisteredUavsPriorityTests {

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private UserAccountRepository users;
    @Autowired private RoleRepository roles;
    @Autowired private DroneRepository drones;
    @Autowired private FlightPlanRepository flights;
    @Autowired private AuthService auth;

    @Test
    void prioritizesActivePlanOverNewerApprovedPlan() throws Exception {
        Role opRole = roles.findByCode("OPERATOR").orElseThrow();
        String suffix = UUID.randomUUID().toString().substring(0, 6);
        UserAccount operator = new UserAccount();
        operator.setUsername("prio_op_" + suffix);
        operator.setEmail("prio_" + suffix + "@utm.vn");
        operator.setPhone("093" + Math.abs(suffix.hashCode() % 10000000));
        operator.setPasswordHash(auth.hash("password123456"));
        operator.setFullName("Priority Op");
        operator.setRole(opRole);
        operator = users.save(operator);

        Drone drone = new Drone();
        drone.setOwner(operator);
        drone.setModel("Hybrid-VTOL");
        drone.setSerialNumber("HYB-" + suffix.toUpperCase());
        drone.setDroneType(DroneType.HYBRID);
        drone.setMaxFlightTime(60);
        drone.setMaxSpeed(15.0);
        drone.setRegistrationStatus(RegistrationStatus.APPROVED);
        drone.setUvin("VN-UAV-" + suffix.toUpperCase());
        drone = drones.save(drone);

        String traj = mapper.writeValueAsString(List.of(
                Map.of("latitude", 16.06, "longitude", 108.21, "altitude", 60),
                Map.of("latitude", 16.07, "longitude", 108.22, "altitude", 60)
        ));

        Instant start1 = Instant.now().plus(5, ChronoUnit.MINUTES);
        FlightPlan olderActivePlan = new FlightPlan();
        olderActivePlan.setDrone(drone);
        olderActivePlan.setOperator(operator);
        olderActivePlan.setStartTime(start1);
        olderActivePlan.setEndTime(start1.plus(15, ChronoUnit.MINUTES));
        olderActivePlan.setStatus(FlightStatus.ACTIVE);
        olderActivePlan.setTrajectoryJson(traj);
        olderActivePlan = flights.saveAndFlush(olderActivePlan);

        Thread.sleep(20);

        Instant start2 = Instant.now().plus(60, ChronoUnit.MINUTES);
        FlightPlan newerApprovedPlan = new FlightPlan();
        newerApprovedPlan.setDrone(drone);
        newerApprovedPlan.setOperator(operator);
        newerApprovedPlan.setStartTime(start2);
        newerApprovedPlan.setEndTime(start2.plus(15, ChronoUnit.MINUTES));
        newerApprovedPlan.setStatus(FlightStatus.APPROVED);
        newerApprovedPlan.setTrajectoryJson(traj);
        flights.saveAndFlush(newerApprovedPlan);

        String body = mvc.perform(get("/api/integration/registered-uavs"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();

        JsonNode root = mapper.readTree(body);
        JsonNode matched = null;
        for (JsonNode item : root) {
            if (drone.getSerialNumber().equals(item.path("serialNumber").asText())) {
                matched = item;
                break;
            }
        }
        assertNotNull(matched, "Registered UAV should be returned");
        JsonNode activeFp = matched.get("activeFlightPlan");
        assertNotNull(activeFp, "activeFlightPlan should be present");
        assertEquals(olderActivePlan.getId().toString(), activeFp.get("flightId").asText());
        assertEquals("ACTIVE", activeFp.get("status").asText());
    }
}
