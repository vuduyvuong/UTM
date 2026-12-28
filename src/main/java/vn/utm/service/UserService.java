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
public class UserService {
    private final UserAccountRepository users;
    private final RoleRepository roles;
    private final FlightPlanRepository flights;
    private final AuthService auth;
    private final SystemLogService systemLogs;

    public UserService(UserAccountRepository users, RoleRepository roles, FlightPlanRepository flights,
            AuthService auth, SystemLogService systemLogs) {
        this.users = users;
        this.roles = roles;
        this.flights = flights;
        this.auth = auth;
        this.systemLogs = systemLogs;
    }

    private <T extends BaseEntity> T live(T entity) {
        if (!entity.isActive() || entity.getDeletedAt() != null)
            throw new NoSuchElementException("Bản ghi không còn hoạt động");
        return entity;
    }

    public UserAccount user(UUID id, UserAccount actor) {
        if (!"ADMIN".equals(actor.getRole().getCode()) && !id.equals(actor.getId()))
            auth.deny();
        return users.findById(id).orElseThrow(() -> new NoSuchElementException("Không tìm thấy người dùng"));
    }

    public UserAccount saveUser(UUID id, UserRequest request, UserAccount actor) {
        auth.requireAdmin(actor);
        if (id != null)
            auth.deny();
        UserAccount user = new UserAccount();
        if (users.findByUsernameIgnoreCase(request.username()).isPresent()
                || users.findByEmailIgnoreCase(request.email().trim()).isPresent())
            throw new IllegalArgumentException("Tên đăng nhập hoặc email đã được sử dụng");
        Role role = live(roles.findById(request.roleId())
                .orElseThrow(() -> new NoSuchElementException("Không tìm thấy vai trò")));
        user.setRole(role);
        user.setUsername(request.username());
        user.setFullName(request.fullName().trim());
        user.setEmail(request.email().trim().toLowerCase(Locale.ROOT));
        user.setPhone(request.phone().trim());
        user.setAvatarUrl(request.avatarUrl());
        if (request.password() != null)
            user.setPasswordHash(auth.hash(request.password()));
        if (user.getPasswordHash() == null)
            throw new IllegalArgumentException("Mật khẩu là bắt buộc khi tạo người dùng");
        user.recordActor(actor.getId());
        users.save(user);
        systemLogs.record(actor, "USER_SAVE", user.getUsername());
        return user;
    }

    public UserAccount updateProfile(ProfileUpdateRequest request, UserAccount actor) {
        UserAccount user = live(user(actor.getId(), actor));
        String email = request.email().trim().toLowerCase(Locale.ROOT);
        if (users.findByEmailIgnoreCase(email).filter(u -> !u.getId().equals(actor.getId())).isPresent())
            throw new IllegalArgumentException("Email đã được sử dụng");
        user.setFullName(request.fullName().trim());
        user.setEmail(email);
        user.setPhone(request.phone().trim());
        user.setAvatarUrl(trimToNull(request.avatarUrl()));
        user.setAddress(trimToNull(request.address()));
        if (user.getAccountType() == AccountType.BUSINESS) {
            if (request.companyName() != null && !request.companyName().isBlank()) {
                user.setCompanyName(request.companyName().trim());
            }
            if (request.representative() != null && !request.representative().isBlank()) {
                user.setRepresentative(request.representative().trim());
            }
            user.setLicenseNumber(trimToNull(request.licenseNumber()));
        }
        if (request.newPassword() != null && !request.newPassword().isBlank()) {
            if (!auth.matches(request.currentPassword(), user.getPasswordHash())) {
                throw new IllegalArgumentException("Mật khẩu hiện tại không đúng");
            }
            user.setPasswordHash(auth.hash(request.newPassword()));
        }
        user.recordActor(actor.getId());
        users.save(user);
        systemLogs.record(actor, "PROFILE_UPDATE", user.getUsername());
        return user;
    }

    private boolean hasOpenOperatorFlight(UUID operatorId) {
        return flights.exists((root, query, cb) -> cb.and(cb.equal(root.get("operator").get("id"), operatorId),
                cb.isNull(root.get("deletedAt")),
                root.get("status").in(FlightStatus.PENDING, FlightStatus.APPROVED, FlightStatus.ACTIVE)));
    }

    public UserAccount requestAccountDelete(String reason, UserAccount actor) {
        auth.requireOperator(actor);
        UserAccount user = live(user(actor.getId(), actor));
        if (hasOpenOperatorFlight(actor.getId())) {
            throw new IllegalArgumentException("Không thể yêu cầu xóa tài khoản khi còn kế hoạch bay chưa kết thúc");
        }
        user.setDeleteRequested(true);
        user.setDeleteRequestedAt(Instant.now());
        user.setDeleteRequestedBy(actor.getId());
        user.setDeleteRequestReason(trimToNull(reason));
        user.recordActor(actor.getId());
        systemLogs.record(actor, "USER_DELETE_REQUEST", user.getUsername());
        return user;
    }

    public UserAccount cancelAccountDeleteRequest(UserAccount actor) {
        auth.requireOperator(actor);
        UserAccount user = live(user(actor.getId(), actor));
        user.clearDeleteRequest();
        user.recordActor(actor.getId());
        systemLogs.record(actor, "USER_DELETE_REQUEST_CANCEL", user.getUsername());
        return user;
    }

    public UserAccount rejectUserDeleteRequest(UUID id, UserAccount actor) {
        auth.requireAdmin(actor);
        UserAccount user = live(user(id, actor));
        user.clearDeleteRequest();
        user.recordActor(actor.getId());
        systemLogs.record(actor, "USER_DELETE_REJECT", user.getUsername());
        return user;
    }

    public void deleteUser(UUID id, UserAccount actor) {
        auth.requireAdmin(actor);
        if (actor.getId().equals(id))
            throw new IllegalArgumentException("Không tự xóa tài khoản");
        UserAccount target = live(user(id, actor));
        if ("OPERATOR".equals(target.getRole().getCode())) {
            if (!target.isDeleteRequested()) {
                throw new IllegalArgumentException(
                        "Chỉ xóa mềm tài khoản Operator khi đã có yêu cầu xóa từ người dùng");
            }
            if (hasOpenOperatorFlight(id)) {
                throw new IllegalArgumentException("Operator còn kế hoạch bay chưa kết thúc");
            }
        }
        target.clearDeleteRequest();
        target.softDelete(actor.getId());
        systemLogs.record(actor, "USER_DELETE", id.toString());
    }

    public UserAccount lock(UUID id, boolean locked, UserAccount actor) {
        auth.requireAdmin(actor);
        if (actor.getId().equals(id))
            throw new IllegalArgumentException("Không tự khóa tài khoản");
        UserAccount user = live(user(id, actor));
        user.setLocked(locked);
        if (!locked)
            user.setLoginFailCount(0);
        user.recordActor(actor.getId());
        systemLogs.record(actor, locked ? "USER_LOCK" : "USER_UNLOCK", id.toString());
        return user;
    }

    private String trimToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
}
