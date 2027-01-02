package vn.utm.controller;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpSession;
import java.util.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import vn.utm.integration.Khoi4SyncService;
import vn.utm.model.UserAccount;
import vn.utm.model.Vertiport;
import vn.utm.repository.VertiportRepository;
import vn.utm.service.AuthService;

@RestController
@RequestMapping("/api/vertiports")
@Tag(name = "Sân đáp UAV (Vertiports)", description = "Đăng ký bãi cất/hạ cánh UAV (nóc tòa nhà, mặt đất, đường băng cánh bằng) và quy trình phê duyệt.")
public class VertiportController {
    private static final Set<String> ALLOWED_TYPES = Set.of(
            "ROOFTOP_MULTIROTOR", "GROUND_FIXED_WING", "VTOL_HYBRID");

    private final VertiportRepository repo;
    private final AuthService auth;
    private final Khoi4SyncService syncService;

    public VertiportController(VertiportRepository repo, AuthService auth) {
        this(repo, auth, null);
    }

    @Autowired
    public VertiportController(VertiportRepository repo, AuthService auth, Khoi4SyncService syncService) {
        this.repo = repo;
        this.auth = auth;
        this.syncService = syncService;
    }

    @GetMapping
    @Transactional(readOnly = true)
    @Operation(summary = "Danh sách sân đáp UAV")
    public List<Map<String, Object>> list(
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String padType,
            @RequestParam(required = false) String keyword,
            HttpSession session) {
        UserAccount me = auth.requireAccount(session);
        requireOperationalRole(me);
        boolean isStaff = isManager(me);
        String kw = keyword == null ? "" : keyword.trim().toLowerCase(Locale.ROOT);
        String stFilter = status == null ? "" : status.trim().toUpperCase(Locale.ROOT);
        String typeFilter = padType == null ? "" : padType.trim().toUpperCase(Locale.ROOT);

        List<Map<String, Object>> out = new ArrayList<>();
        for (Vertiport v : repo.findByActiveTrueOrderByCreatedAtDesc()) {
            if (v.getDeletedAt() != null) {
                continue;
            }
            boolean isMine = v.getOwner() != null && v.getOwner().getId().equals(me.getId());
            if (!isStaff && !isMine && !"APPROVED".equalsIgnoreCase(v.getApprovalStatus())) {
                continue;
            }
            if (!stFilter.isEmpty() && !"ALL".equals(stFilter) && !stFilter.equalsIgnoreCase(v.getApprovalStatus())) {
                continue;
            }
            if (!typeFilter.isEmpty() && !"ALL".equals(typeFilter) && !typeFilter.equalsIgnoreCase(v.getPadType())) {
                continue;
            }
            if (!kw.isEmpty()) {
                String hay = (v.getCode() + " " + v.getName() + " " + Objects.toString(v.getAddress(), "")
                        + " " + Objects.toString(v.getDescription(), "")).toLowerCase(Locale.ROOT);
                if (!hay.contains(kw)) {
                    continue;
                }
            }
            out.add(toDto(v));
        }
        return out;
    }

    @CrossOrigin(origins = "*", allowedHeaders = "*", methods = {RequestMethod.GET, RequestMethod.OPTIONS})
    @GetMapping("/approved")
    @Transactional(readOnly = true)
    @Operation(summary = "Danh sách sân đáp UAV đã duyệt (cho tích hợp Khối 2 Gazebo & Khối 4 3D)")
    public List<Map<String, Object>> listApprovedPublic() {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Vertiport v : repo.findByActiveTrueAndApprovalStatusOrderByCreatedAtDesc("APPROVED")) {
            if (v.getDeletedAt() != null) {
                continue;
            }
            out.add(toDto(v));
        }
        return out;
    }

    @PostMapping
    @Transactional
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Đăng ký sân đáp UAV mới", description = "Operator gửi hồ sơ chờ duyệt; Manager quản lý có thể tạo sân đáp đã duyệt.")
    public Map<String, Object> register(@RequestBody Map<String, Object> body, HttpSession session) {
        UserAccount me = auth.requireAccount(session);
        requireOperationalRole(me);
        String name = reqString(body, "name", "Tên sân đáp không được để trống");
        String code = optString(body, "code");
        if (code.isBlank()) {
            code = "VP-" + UUID.randomUUID().toString().substring(0, 6).toUpperCase(Locale.ROOT);
        } else {
            code = code.trim().toUpperCase(Locale.ROOT);
        }
        if (repo.findByCodeIgnoreCase(code).isPresent()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Mã sân đáp '" + code + "' đã tồn tại");
        }

        String padType = optString(body, "padType");
        if (padType.isBlank()) {
            padType = "ROOFTOP_MULTIROTOR";
        }
        padType = padType.trim().toUpperCase(Locale.ROOT);
        if (!ALLOWED_TYPES.contains(padType)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Loại sân đáp không hợp lệ (ROOFTOP_MULTIROTOR | GROUND_FIXED_WING | VTOL_HYBRID)");
        }

        double lat = reqDouble(body, "latitude", "Thiếu vĩ độ (latitude)");
        double lng = reqDouble(body, "longitude", "Thiếu kinh độ (longitude)");
        if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Tọa độ GPS không hợp lệ");
        }

        double elevationM = optDouble(body, "elevationM", 0.0);
        if (elevationM < 0 || elevationM > 115) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Cao độ sân đáp phải nằm trong khoảng 0–115 m (trần bay tối đa 120 m)");
        }
        double widthM = optDouble(body, "widthM", "GROUND_FIXED_WING".equals(padType) ? 20.0 : 14.0);
        double lengthM = optDouble(body, "lengthM", "GROUND_FIXED_WING".equals(padType) ? 180.0 : 14.0);
        double yawDeg = optDouble(body, "yawDeg", 0.0);
        double maxWeight = optDouble(body, "maxUavWeightKg", 25.0);
        int capacity = (int) Math.max(1, Math.min(50, Math.round(optDouble(body, "capacity", 2.0))));

        if (widthM < 4 || widthM > 500 || lengthM < 4 || lengthM > 1500) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Kích thước sân đáp không hợp lệ");
        }

        Vertiport v = new Vertiport();
        v.setCode(code);
        v.setName(name);
        v.setPadType(padType);
        v.setLatitude(lat);
        v.setLongitude(lng);
        v.setElevationM(elevationM);
        v.setWidthM(widthM);
        v.setLengthM(lengthM);
        v.setYawDeg(yawDeg);
        v.setMaxUavWeightKg(maxWeight);
        v.setCapacity(capacity);
        v.setAddress(optString(body, "address"));
        v.setDescription(optString(body, "description"));
        v.setOwner(me);
        v.recordActor(me.getId());

        if (isManager(me)) {
            v.setApprovalStatus("APPROVED");
            v.setApprovedBy(me.getUsername());
            v.setApprovalNote("Duyệt trực tiếp bởi " + me.getRole().getCode());
        } else {
            v.setApprovalStatus("PENDING");
            v.setApprovalNote("Đang chờ cơ quan quản lý thẩm định");
        }

        Vertiport saved = repo.save(v);
        if (syncService != null && "APPROVED".equalsIgnoreCase(saved.getApprovalStatus())) {
            syncService.pushVertiport("vertiport.approved", saved);
        }
        return toDto(saved);
    }

    @PutMapping("/{id}/approve")
    @Transactional
    @Operation(summary = "Phê duyệt sân đáp UAV (Manager)")
    public Map<String, Object> approve(
            @PathVariable UUID id,
            @RequestBody(required = false) Map<String, Object> body,
            HttpSession session) {
        UserAccount me = auth.requireAccount(session);
        auth.requireManager(me);
        Vertiport v = repo.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Không tìm thấy sân đáp"));
        v.setApprovalStatus("APPROVED");
        v.setApprovedBy(me.getUsername());
        String note = body == null ? "" : optString(body, "note");
        v.setApprovalNote(note.isBlank() ? "Đã phê duyệt khai thác sân đáp" : note);
        v.recordActor(me.getId());
        Vertiport saved = repo.save(v);
        if (syncService != null) {
            syncService.pushVertiport("vertiport.approved", saved);
        }
        return toDto(saved);
    }

    @PutMapping("/{id}/reject")
    @Transactional
    @Operation(summary = "Từ chối hồ sơ sân đáp UAV (Manager)")
    public Map<String, Object> reject(
            @PathVariable UUID id,
            @RequestBody(required = false) Map<String, Object> body,
            HttpSession session) {
        UserAccount me = auth.requireAccount(session);
        auth.requireManager(me);
        Vertiport v = repo.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Không tìm thấy sân đáp"));
        v.setApprovalStatus("REJECTED");
        v.setApprovedBy(me.getUsername());
        String note = body == null ? "" : optString(body, "note");
        v.setApprovalNote(note.isBlank() ? "Không đạt yêu cầu an toàn không phận" : note);
        v.recordActor(me.getId());
        Vertiport saved = repo.save(v);
        if (syncService != null) {
            syncService.pushVertiport("vertiport.rejected", saved);
        }
        return toDto(saved);
    }

    @DeleteMapping("/{id}")
    @Transactional
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(summary = "Xóa mềm sân đáp UAV")
    public void delete(@PathVariable UUID id, HttpSession session) {
        UserAccount me = auth.requireAccount(session);
        requireOperationalRole(me);
        Vertiport v = repo.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Không tìm thấy sân đáp"));
        boolean isMine = v.getOwner() != null && v.getOwner().getId().equals(me.getId());
        if (!isManager(me) && !isMine) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Bạn không có quyền xóa sân đáp này");
        }
        v.softDelete(me.getId());
        Vertiport saved = repo.save(v);
        if (syncService != null) {
            syncService.pushVertiport("vertiport.deleted", saved);
        }
    }

    private boolean isManager(UserAccount user) {
        return user.getRole() != null && "MANAGER".equalsIgnoreCase(user.getRole().getCode());
    }

    private void requireOperationalRole(UserAccount user) {
        String code = user.getRole() != null ? user.getRole().getCode() : "";
        if (!"MANAGER".equalsIgnoreCase(code) && !"OPERATOR".equalsIgnoreCase(code)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Không có quyền quản lý nghiệp vụ sân đáp");
        }
    }

    private String reqString(Map<String, Object> body, String key, String err) {
        String val = optString(body, key);
        if (val.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, err);
        }
        return val.trim();
    }

    private String optString(Map<String, Object> body, String key) {
        Object o = body.get(key);
        return o == null ? "" : String.valueOf(o).trim();
    }

    private double reqDouble(Map<String, Object> body, String key, String err) {
        Object o = body.get(key);
        if (o == null || String.valueOf(o).isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, err);
        }
        try {
            return Double.parseDouble(String.valueOf(o));
        } catch (NumberFormatException ex) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, err);
        }
    }

    private double optDouble(Map<String, Object> body, String key, double fallback) {
        Object o = body.get(key);
        if (o == null || String.valueOf(o).isBlank()) {
            return fallback;
        }
        try {
            return Double.parseDouble(String.valueOf(o));
        } catch (NumberFormatException ex) {
            return fallback;
        }
    }

    private Map<String, Object> toDto(Vertiport v) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", v.getId());
        m.put("code", v.getCode());
        m.put("name", v.getName());
        m.put("padType", v.getPadType());
        m.put("latitude", v.getLatitude());
        m.put("longitude", v.getLongitude());
        m.put("elevationM", v.getElevationM());
        m.put("widthM", v.getWidthM());
        m.put("lengthM", v.getLengthM());
        m.put("yawDeg", v.getYawDeg());
        m.put("maxUavWeightKg", v.getMaxUavWeightKg());
        m.put("capacity", v.getCapacity());
        m.put("address", v.getAddress());
        m.put("description", v.getDescription());
        m.put("approvalStatus", v.getApprovalStatus());
        m.put("approvalNote", v.getApprovalNote());
        m.put("approvedBy", v.getApprovedBy());
        m.put("ownerUsername", v.getOwner() != null ? v.getOwner().getUsername() : "system");
        m.put("ownerFullName", v.getOwner() != null ? v.getOwner().getFullName() : "Hệ thống UTM");
        m.put("createdAt", v.getCreatedAt());
        return m;
    }
}
