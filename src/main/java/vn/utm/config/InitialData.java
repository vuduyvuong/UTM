package vn.utm.config;

import java.util.Map;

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
    private final VertiportRepository vertiports;
    private final AuthService auth;
    @Value("${utm.bootstrap.username:}")
    private String username;
    @Value("${utm.bootstrap.password:}")
    private String password;
    @Value("${utm.bootstrap.manager-username:}")
    private String managerUsername;
    @Value("${utm.bootstrap.manager-password:}")
    private String managerPassword;

    public InitialData(RoleRepository roles, UserAccountRepository users, GeozoneRepository geozones,
            SafetyConfigRepository safetyConfigs, DroneRepository drones, CrewMemberRepository crewMembers,
            VertiportRepository vertiports, AuthService auth) {
        this.roles = roles;
        this.users = users;
        this.geozones = geozones;
        this.safetyConfigs = safetyConfigs;
        this.drones = drones;
        this.crewMembers = crewMembers;
        this.vertiports = vertiports;
        this.auth = auth;
    }

    @Override
    @Transactional
    public void run(String... args) {
        Map<String, String[]> systemRoles = Map.of(
                "ADMIN",
                new String[] { "Quản trị hệ thống", "Quản lý người dùng, vai trò, nhật ký và hạ tầng kỹ thuật." },
                "MANAGER",
                new String[] { "Quản lý không phận", "Quản lý sân đáp, UAV, nhân sự bay, vùng trời và kế hoạch bay." },
                "OPERATOR",
                new String[] { "Người vận hành", "Quản lý UAV, nhân sự và kế hoạch bay thuộc tài khoản của mình." });
        systemRoles.forEach((code, details) -> {
            Role role = roles.findByCode(code).orElseGet(Role::new);
            role.setCode(code);
            role.setName(details[0]);
            role.setDescription(details[1]);
            role.setSystem(true);
            roles.save(role);
        });
        seedStaffAccount(username, password, "Quản trị viên", "ADMIN");
        seedStaffAccount(managerUsername, managerPassword, "Quản lý Không phận (Nhà nước)", "MANAGER");
        seedDefaultGeozones();
        seedDefaultSafetyConfigs();
        seedDefaultVertiports();
        backfillLegacyRegistry();
    }

    private void seedStaffAccount(String targetUser, String targetPass, String fullName, String roleCode) {
        if (!targetUser.isBlank() && users.findByUsernameIgnoreCase(targetUser).isEmpty()) {
            if (!targetUser.matches("[a-zA-Z0-9_.-]{3,50}") || targetPass.length() < 12)
                throw new IllegalArgumentException("Bootstrap cần username hợp lệ và mật khẩu từ 12 ký tự");
            UserAccount user = new UserAccount();
            user.setUsername(targetUser);
            user.setPasswordHash(auth.hash(targetPass));
            user.setFullName(fullName);
            user.setEmail(targetUser + "@localhost");
            user.setPhone("00000000");
            user.setRole(roles.findByCode(roleCode).orElseThrow());
            users.save(user);
        }
    }

    private void seedDefaultGeozones() {
        if (geozones.count() > 0)
            return;
        saveZone("NFZ-DAD-AIRPORT", "Vùng cấm bay Sân bay Quốc tế Đà Nẵng", "NFZ", "STATIC",
                16.0439, 108.1994, 2500.0, 0.0, 500.0,
                "Cấm toàn bộ UAV dân sự cất cánh/xâm nhập hành lang cất hạ cánh sân bay.");
        saveZone("NFZ-SONTRA-MIL", "Vùng cấm bay Quân sự Bán đảo Sơn Trà", "NFZ", "STATIC",
                16.1150, 108.2650, 1800.0, 0.0, 400.0, "Khu vực quốc phòng đặc biệt trên bán đảo Sơn Trà.");
        saveZone("RES-HAN-CENTER", "Vùng hạn chế Trung tâm Hành chính & Cầu Rồng", "RESTRICTED", "STATIC",
                16.0678, 108.2225, 750.0, 0.0, 120.0, "Khu vực đô thị đông dân cư; giới hạn trần bay tối đa 120m AGL.");
    }

    private void saveZone(String code, String name, String zoneType, String category,
            double lat, double lng, double radius, double minAlt, double maxAlt, String description) {
        Geozone z = new Geozone();
        z.setCode(code);
        z.setName(name);
        z.setZoneType(zoneType);
        z.setCategory(category);
        z.setCenterLat(lat);
        z.setCenterLng(lng);
        z.setRadiusMeters(radius);
        z.setMinAltitudeM(minAlt);
        z.setMaxAltitudeM(maxAlt);
        z.setDescription(description);
        geozones.save(z);
    }

    private void seedDefaultSafetyConfigs() {
        if (safetyConfigs.count() > 0)
            return;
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
        cfg.setDescription(
                "Khoảng cách tách biệt tối thiểu 50m ngang / 20m dọc; trần bay tối đa 120m AGL; tự động duyệt vùng xanh dưới 50m.");
        safetyConfigs.save(cfg);
    }

    private void seedDefaultVertiports() {
        if (vertiports.count() > 0) {
            if (vertiports.findByCodeIgnoreCase("VP-DN-C4").isEmpty()) {
                saveVertiport("VP-DN-C4", "Vertiport Nóc Tòa Trung Tâm 4", "ROOFTOP_MULTIROTOR",
                        16.054148, 108.232472, 19.5, 15.5, 12.0, 5.0, "Khu trung tâm Đà Nẵng",
                        "Bãi đáp nóc tòa nhà trung tâm 4 (19.5m) đồng bộ Gazebo.");
            }
            return;
        }
        // 7 rooftop Vertiports aligned 1:1 with Gazebo danang_city_uav_world.sdf
        // (origin 16.054, 108.2305)
        saveVertiport("VP-DN-C1", "Vertiport Nóc Tòa Trung Tâm 1", "ROOFTOP_MULTIROTOR",
                16.054823, 108.230768, 16.0, 13.0, 14.0, 100.0, "Khu trung tâm Đà Nẵng",
                "Bãi cất hạ cánh nóc tòa nhà mặc định đồng bộ Gazebo.");
        saveVertiport("VP-DN-C2", "Vertiport Nóc Tòa Trung Tâm 2", "ROOFTOP_MULTIROTOR",
                16.054495, 108.231257, 17.1, 13.0, 14.0, 100.0, "Khu trung tâm Đà Nẵng",
                "Bãi đáp nóc tòa nhà liền kề.");
        saveVertiport("VP-DN-C3", "Vertiport Nóc Tòa Trung Tâm 3", "ROOFTOP_MULTIROTOR",
                16.054919, 108.231227, 14.7, 11.0, 14.5, 95.0, "Khu trung tâm Đà Nẵng",
                "Bãi đáp nóc tòa nhà cụm trung tâm.");
        saveVertiport("VP-DN-C4", "Vertiport Nóc Tòa Trung Tâm 4", "ROOFTOP_MULTIROTOR",
                16.054148, 108.232472, 19.5, 15.5, 12.0, 5.0, "Khu trung tâm Đà Nẵng",
                "Bãi đáp nóc tòa nhà trung tâm 4 (19.5m) đồng bộ Gazebo.");
        saveVertiport("VP-DN-ADMIN", "Vertiport Nóc Tháp Hành Chính Bắc", "ROOFTOP_MULTIROTOR",
                16.066522, 108.222215, 114.3, 32.0, 26.0, 175.0, "Bờ Tây Bắc Sông Hàn",
                "Bãi đáp nóc tòa tháp cao tầng 114.3m.");
        saveVertiport("VP-DN-EAST", "Vertiport Nóc Cao Ốc Bờ Đông", "ROOFTOP_MULTIROTOR",
                16.061283, 108.235535, 107.4, 17.5, 26.0, 105.0, "Bờ Đông Sông Hàn",
                "Bãi đáp nóc cao ốc bờ Đông 107.4m.");
        saveVertiport("VP-DN-WEST", "Vertiport Nóc Tháp Cầu Rồng Tây", "ROOFTOP_MULTIROTOR",
                16.061528, 108.221378, 105.6, 18.0, 11.8, 80.0, "Bờ Tây Cầu Rồng",
                "Bãi đáp nóc tòa tháp 105.6m gần Cầu Rồng.");
    }

    private void saveVertiport(String code, String name, String padType, double lat, double lng,
            double elevM, double widthM, double lengthM, double yawDeg, String address, String desc) {
        Vertiport v = new Vertiport();
        v.setCode(code);
        v.setName(name);
        v.setPadType(padType);
        v.setLatitude(lat);
        v.setLongitude(lng);
        v.setElevationM(elevM);
        v.setWidthM(widthM);
        v.setLengthM(lengthM);
        v.setYawDeg(yawDeg);
        v.setAddress(address);
        v.setDescription(desc);
        v.setApprovalStatus("APPROVED");
        v.setApprovedBy("system");
        v.setApprovalNote("Bãi đáp chuẩn đồng bộ bản đồ 3D Đà Nẵng");
        vertiports.save(v);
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
            if (c.getVerifiedAt() == null && c.getVerificationStatus() == vn.utm.common.enums.VerificationStatus.PENDING
                    && c.getCreatedAt() != null) {
                // Only backfill legacy records that existed before verificationStatus column
                // was added (verified_at is null and status column was null in DB)
            }
        }
    }
}
