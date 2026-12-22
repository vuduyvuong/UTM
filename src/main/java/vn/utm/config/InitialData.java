package vn.utm.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import vn.utm.model.*;
import vn.utm.repository.*;
import vn.utm.service.AuthService;

@Component
@org.springframework.core.annotation.Order(100)
public class InitialData implements CommandLineRunner {
    private final RoleRepository roles;
    private final UserAccountRepository users;
    private final GeozoneRepository geozones;
    private final SafetyConfigRepository safetyConfigs;
    private final DroneRepository drones;
    private final CrewMemberRepository crewMembers;
    private final AuthService auth;
    @Value("${utm.bootstrap.username:}") private String username;
    @Value("${utm.bootstrap.password:}") private String password;
    @Value("${utm.bootstrap.manager-username:}") private String managerUsername;
    @Value("${utm.bootstrap.manager-password:}") private String managerPassword;

    public InitialData(RoleRepository roles, UserAccountRepository users, GeozoneRepository geozones,
            SafetyConfigRepository safetyConfigs, DroneRepository drones, CrewMemberRepository crewMembers,
            AuthService auth) {
        this.roles = roles;
        this.users = users;
        this.geozones = geozones;
        this.safetyConfigs = safetyConfigs;
        this.drones = drones;
        this.crewMembers = crewMembers;
        this.auth = auth;
    }

    @Override
    @Transactional
    public void run(String... args) {
        for (String code : new String[]{"ADMIN", "MANAGER", "OPERATOR"}) {
            if (roles.findByCode(code).isEmpty()) {
                Role role = new Role();
                role.setCode(code); role.setName(code); role.setSystem(true);
                roles.save(role);
            }
        }
        seedStaffAccount(username, password, "Quản trị viên", "ADMIN");
        seedStaffAccount(managerUsername, managerPassword, "Quản lý Không phận (Nhà nước)", "MANAGER");
        seedDefaultGeozones();
        seedDefaultSafetyConfigs();
        backfillLegacyRegistry();
    }

    private void seedStaffAccount(String targetUser, String targetPass, String fullName, String roleCode) {
        if (!targetUser.isBlank() && users.findByUsernameIgnoreCase(targetUser).isEmpty()) {
            if (!targetUser.matches("[a-zA-Z0-9_.-]{3,50}") || targetPass.length() < 12)
                throw new IllegalArgumentException("Bootstrap cần username hợp lệ và mật khẩu từ 12 ký tự");
            UserAccount user = new UserAccount();
            user.setUsername(targetUser); user.setPasswordHash(auth.hash(targetPass));
            user.setFullName(fullName); user.setEmail(targetUser + "@localhost"); user.setPhone("00000000");
            user.setRole(roles.findByCode(roleCode).orElseThrow());
            users.save(user);
        }
    }

    private void seedDefaultGeozones() {
        if (geozones.count() > 0) return;
        saveZone("NFZ-DAD-AIRPORT", "Vùng cấm bay Sân bay Quốc tế Đà Nẵng", "NFZ", "STATIC",
                16.0439, 108.1994, 2500.0, 0.0, 500.0, "Cấm toàn bộ UAV dân sự cất cánh/xâm nhập hành lang cất hạ cánh sân bay.");
        saveZone("NFZ-SONTRA-MIL", "Vùng cấm bay Quân sự Bán đảo Sơn Trà", "NFZ", "STATIC",
                16.1150, 108.2650, 1800.0, 0.0, 400.0, "Khu vực quốc phòng đặc biệt trên bán đảo Sơn Trà.");
        saveZone("RES-HAN-CENTER", "Vùng hạn chế Trung tâm Hành chính & Cầu Rồng", "RESTRICTED", "STATIC",
                16.0678, 108.2225, 750.0, 0.0, 120.0, "Khu vực đô thị đông dân cư; giới hạn trần bay tối đa 120m AGL.");
    }

    private void saveZone(String code, String name, String zoneType, String category,
            double lat, double lng, double radius, double minAlt, double maxAlt, String description) {
        Geozone z = new Geozone();
        z.setCode(code); z.setName(name); z.setZoneType(zoneType); z.setCategory(category);
        z.setCenterLat(lat); z.setCenterLng(lng); z.setRadiusMeters(radius);
        z.setMinAltitudeM(minAlt); z.setMaxAltitudeM(maxAlt); z.setDescription(description);
        geozones.save(z);
    }

    private void seedDefaultSafetyConfigs() {
        if (safetyConfigs.count() > 0) return;
        SafetyConfig cfg = new SafetyConfig();
        cfg.setCode("DEFAULT-UTM-STD");
        cfg.setName("Ngưỡng an toàn & tách biệt tiêu chuẩn (FAA ConOps v2.0)");
        cfg.setHorizontalSeparationM(50.0);
        cfg.setVerticalSeparationM(20.0);
        cfg.setTimeBufferSec(60);
        cfg.setMaxAllowedAltitudeM(120.0);
        cfg.setAutoApproveMaxAltitudeM(50.0);
        cfg.setAllowAutoApproveGreenZone(true);
        cfg.setRequireCertForRestricted(true);
        cfg.setDescription("Khoảng cách tách biệt tối thiểu 50m ngang / 20m dọc; trần bay tối đa 120m AGL; tự động duyệt vùng xanh dưới 50m.");
        safetyConfigs.save(cfg);
    }

    private void backfillLegacyRegistry() {
        for (Drone d : drones.findAll()) {
            if (d.getUvin() == null) {
                d.setRegistrationStatus(vn.utm.common.enums.RegistrationStatus.APPROVED);
                d.setUvin("VN-UAV-" + d.getId().toString().substring(0, 8).toUpperCase(java.util.Locale.ROOT));
                drones.save(d);
            }
        }
        for (CrewMember c : crewMembers.findAll()) {
            if (c.getVerifiedAt() == null && c.getVerificationStatus() == vn.utm.common.enums.VerificationStatus.PENDING && c.getCreatedAt() != null) {
                // Only backfill legacy records that existed before verificationStatus column was added (verified_at is null and status column was null in DB)
            }
        }
    }
}
