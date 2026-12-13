package vn.utm.controller;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.Parameters;
import io.swagger.v3.oas.annotations.enums.ParameterIn;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import vn.utm.dto.request.*;
import vn.utm.dto.response.*;
import vn.utm.model.*;
import vn.utm.service.*;
import java.util.*;

@RestController
@RequestMapping("/api")
public class UtmController {
    private final QueryService queries;
    private final AuthService auth;

    public UtmController(QueryService queries, AuthService auth) {
        this.queries = queries;
        this.auth = auth;
    }

    @GetMapping("/dashboard/summary")
    @Operation(tags = {
            "Quản lý" }, summary = "Thống kê tổng quan hệ thống", description = "ADMIN/MANAGER xem số liệu không phận, ngưỡng an toàn, kế hoạch bay và nhật ký.")
    public Map<String, Object> staffSummary(@Parameter(hidden = true) HttpSession session) {
        return queries.staffSummary(auth.requireAccount(session));
    }
}
