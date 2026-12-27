package vn.utm;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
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

        // Admin/Manager approves
        MockHttpSession adminSession = login("testadmin", "TestAdminPass#2026");
        mvc.perform(put("/api/vertiports/" + vpId + "/approve")
                        .session(adminSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"note\":\"Đủ điều kiện an toàn\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.approvalStatus").value("APPROVED"));

        // Public approved endpoint includes the approved vertiport + seeded pads
        mvc.perform(get("/api/vertiports/approved"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.code=='" + vpCode + "')]").exists());
    }
}
