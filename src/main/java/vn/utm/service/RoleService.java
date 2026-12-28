
package vn.utm.service;

import com.fasterxml.jackson.databind.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.utm.common.enums.AccountType;
import vn.utm.common.enums.FlightStatus;
import vn.utm.common.enums.RegistrationStatus;
import vn.utm.common.enums.VerificationStatus;
import vn.utm.dto.request.*;
import vn.utm.integration.FlightIntegrationService;
import vn.utm.integration.Khoi4SyncService;
import vn.utm.model.*;
import vn.utm.repository.*;
import java.time.*;
import java.time.format.DateTimeParseException;
import java.util.*;

@Service
@Transactional
public class RoleService {
    private final RoleRepository roles;
    private final AuthService auth;
    private final SystemLogService systemLogs;

    public RoleService(RoleRepository roles, AuthService auth, SystemLogService systemLogs) {
        this.roles = roles;
        this.auth = auth;
        this.systemLogs = systemLogs;
    }

    private <T extends BaseEntity> T live(T entity) {
        if (!entity.isActive() || entity.getDeletedAt() != null)
            throw new NoSuchElementException("Bản ghi không còn hoạt động");
        return entity;
    }

    public Role role(UUID id) {
        return roles.findById(id).orElseThrow(() -> new NoSuchElementException("Không tìm thấy vai trò"));
    }

    public Role saveRole(UUID id, RoleRequest request, UserAccount actor) {
        auth.requireAdmin(actor);
        Role role = id == null ? new Role() : live(role(id));
        if (role.isSystem() && !role.getCode().equals(request.code()))
            throw new IllegalArgumentException("Không đổi mã vai trò hệ thống");
        if (roles.findByCode(request.code()).filter(r -> !r.getId().equals(id)).isPresent())
            throw new IllegalArgumentException("Mã vai trò đã tồn tại");
        role.setCode(request.code());
        role.setName(request.name().trim());
        role.setDescription(request.description());
        role.recordActor(actor.getId());
        roles.save(role);
        systemLogs.record(actor, "ROLE_SAVE", role.getCode());
        return role;
    }

    public Role changeRole(UUID id, boolean restore, UserAccount actor) {
        auth.requireAdmin(actor);
        Role role = role(id);
        if (!restore && role.isSystem())
            throw new IllegalArgumentException("Không xóa vai trò hệ thống");
        if (restore)
            role.restore(actor.getId());
        else
            role.softDelete(actor.getId());
        systemLogs.record(actor, restore ? "ROLE_RESTORE" : "ROLE_DELETE", id.toString());
        return role;
    }

}
