package vn.utm.service;

import java.util.*;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.utm.dto.request.SafetyConfigRequest;
import vn.utm.dto.response.PageResponse;
import vn.utm.integration.Khoi4SyncService;
import vn.utm.model.*;
import vn.utm.repository.*;

@Service
@Transactional
public class SafetyConfigService {
    private final SafetyConfigRepository configs;
    private final SystemLogRepository logs;
    private final AuthService auth;
    private final Khoi4SyncService sync;

    public SafetyConfigService(SafetyConfigRepository configs, SystemLogRepository logs, AuthService auth) {
        this(configs, logs, auth, null);
    }

    @org.springframework.beans.factory.annotation.Autowired
    public SafetyConfigService(SafetyConfigRepository configs, SystemLogRepository logs, AuthService auth, Khoi4SyncService sync) {
        this.configs = configs;
        this.logs = logs;
        this.auth = auth;
        this.sync = sync;
    }

    @Transactional(readOnly = true)
    public PageResponse<SafetyConfig> list(Map<String, String> params, UserAccount actor) {
        int page = Integer.parseInt(params.getOrDefault("page", "0"));
        int size = Integer.parseInt(params.getOrDefault("size", "10"));
        if (page < 0 || size < 1 || size > 100) throw new IllegalArgumentException("page >= 0, size từ 1 đến 100");
        boolean enabled = !params.containsKey("isActive") || parseBool(params.get("isActive"), "isActive");
        String[] sort = params.getOrDefault("sort", "created_at,desc").split(",", -1);
        String field = switch (sort[0]) {
            case "created_at" -> "createdAt";
            case "updated_at" -> "updatedAt";
            default -> sort[0];
        };
        if (!Set.of("createdAt", "updatedAt", "code", "name").contains(field) || sort.length > 2)
            throw new IllegalArgumentException("Trường sắp xếp không hợp lệ");
        Sort.Direction direction = sort.length == 2 ? Sort.Direction.fromString(sort[1]) : Sort.Direction.ASC;
        Pageable pageable = PageRequest.of(page, size, Sort.by(direction, field).and(Sort.by("id")));

        Specification<SafetyConfig> spec = (root, query, cb) -> enabled
                ? cb.and(cb.isTrue(root.get("active")), cb.isNull(root.get("deletedAt")))
                : cb.isFalse(root.get("active"));

        String keyword = params.get("keyword");
        if (keyword != null && !keyword.isBlank()) {
            String like = "%" + keyword.trim().toLowerCase(Locale.ROOT) + "%";
            spec = spec.and((root, query, cb) -> cb.or(
                    cb.like(cb.lower(root.get("code")), like),
                    cb.like(cb.lower(root.get("name")), like)));
        }
        return PageResponse.from(configs.findAll(spec, pageable));
    }

    @Transactional(readOnly = true)
    public SafetyConfig get(UUID id) {
        return configs.findById(id).orElseThrow(() -> new NoSuchElementException("Không tìm thấy cấu hình ngưỡng an toàn"));
    }

    public SafetyConfig save(UUID id, SafetyConfigRequest request, UserAccount actor) {
        auth.requireManager(actor);
        String code = request.code().trim().toUpperCase(Locale.ROOT);
        String name = request.name().trim();
        if (configs.findByCodeIgnoreCase(code).filter(c -> !c.getId().equals(id)).isPresent()) {
            throw new IllegalArgumentException("Mã cấu hình ngưỡng an toàn đã tồn tại");
        }
        double hSep = request.horizontalSeparationM();
        double vSep = request.verticalSeparationM();
        int buffer = request.timeBufferSec();
        double maxAlt = request.maxAllowedAltitudeM();
        double autoAlt = request.autoApproveMaxAltitudeM();
        if (!Double.isFinite(hSep) || hSep <= 0 || hSep > 10000)
            throw new IllegalArgumentException("Khoảng cách tách biệt ngang phải từ > 0 đến 10000 m");
        if (!Double.isFinite(vSep) || vSep <= 0 || vSep > 1000)
            throw new IllegalArgumentException("Khoảng cách tách biệt dọc phải từ > 0 đến 1000 m");
        if (buffer < 0 || buffer > 3600)
            throw new IllegalArgumentException("Thời gian đệm phải từ 0 đến 3600 giây");
        if (!Double.isFinite(maxAlt) || maxAlt <= 0 || maxAlt > 500)
            throw new IllegalArgumentException("Trần độ cao tối đa phải từ > 0 đến 500 m AGL");
        if (!Double.isFinite(autoAlt) || autoAlt < 0 || autoAlt > maxAlt)
            throw new IllegalArgumentException("Ngưỡng tự động duyệt không được vượt quá trần độ cao tối đa");

        SafetyConfig config = id == null ? new SafetyConfig() : get(id);
        if (id != null && (!config.isActive() || config.getDeletedAt() != null)) {
            throw new NoSuchElementException("Cấu hình ngưỡng an toàn đã ngừng hiệu lực");
        }
        config.setCode(code);
        config.setName(name);
        config.setHorizontalSeparationM(hSep);
        config.setVerticalSeparationM(vSep);
        config.setTimeBufferSec(buffer);
        config.setMaxAllowedAltitudeM(maxAlt);
        config.setAutoApproveMaxAltitudeM(autoAlt);
        config.setAllowAutoApproveGreenZone(request.allowAutoApproveGreenZone() == null || request.allowAutoApproveGreenZone());
        config.setRequireCertForRestricted(request.requireCertForRestricted() == null || request.requireCertForRestricted());
        config.setDescription(request.description() == null || request.description().isBlank() ? null : request.description().trim());
        if (config.getUser() == null) config.setUser(actor);
        config.recordActor(actor.getId());
        configs.save(config);
        log(actor, "SAFETY_CONFIG_SAVE", config.getCode() + ":H=" + hSep + "m,V=" + vSep + "m,auto=" + autoAlt + "m");
        if (sync != null) sync.pushSafetyConfig(id == null ? "safety.created" : "safety.updated", config);
        return config;
    }

    public SafetyConfig changeActive(UUID id, boolean restore, UserAccount actor) {
        auth.requireManager(actor);
        SafetyConfig config = get(id);
        if (restore) {
            config.restore(actor.getId());
        } else {
            if (!config.isActive() || config.getDeletedAt() != null)
                throw new NoSuchElementException("Cấu hình không còn hoạt động");
            config.softDelete(actor.getId());
        }
        log(actor, restore ? "SAFETY_CONFIG_RESTORE" : "SAFETY_CONFIG_DELETE", config.getCode());
        if (sync != null) sync.pushSafetyConfig(restore ? "safety.restored" : "safety.deleted", config);
        return config;
    }

    private boolean parseBool(String value, String name) {
        if (!Set.of("true", "false").contains(value)) throw new IllegalArgumentException(name + " phải là true/false");
        return Boolean.parseBoolean(value);
    }

    private void log(UserAccount actor, String action, String details) {
        SystemLog entry = new SystemLog();
        entry.setUser(actor);
        entry.setActionType(action);
        entry.setDetails(details);
        entry.recordActor(actor.getId());
        logs.save(entry);
    }
}
