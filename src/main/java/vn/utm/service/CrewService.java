package vn.utm.service;

import java.time.Instant;
import java.util.*;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.utm.common.enums.AccountType;
import vn.utm.common.enums.VerificationStatus;
import vn.utm.dto.request.CrewMemberRequest;
import vn.utm.dto.response.PageResponse;
import vn.utm.integration.Khoi4SyncService;
import vn.utm.model.*;
import vn.utm.repository.*;

@Service
@Transactional
public class CrewService {
    private final CrewMemberRepository crew;
    private final SystemLogRepository logs;
    private final AuthService auth;
    private final Khoi4SyncService sync;

    public CrewService(CrewMemberRepository crew, SystemLogRepository logs, AuthService auth) {
        this(crew, logs, auth, null);
    }

    @org.springframework.beans.factory.annotation.Autowired
    public CrewService(CrewMemberRepository crew, SystemLogRepository logs, AuthService auth, Khoi4SyncService sync) {
        this.crew = crew;
        this.logs = logs;
        this.auth = auth;
        this.sync = sync;
    }

    @Transactional(readOnly = true)
    public PageResponse<CrewMember> list(Map<String, String> params, UUID operatorId, UserAccount actor) {
        String roleCode = actor.getRole().getCode();
        boolean isStaff = "MANAGER".equals(roleCode) || "ADMIN".equals(roleCode);
        if (!isStaff) auth.requireOperator(actor);
        if (operatorId != null && !isStaff) auth.requireOwner(operatorId, actor);
        int page = Integer.parseInt(params.getOrDefault("page", "0"));
        int size = Integer.parseInt(params.getOrDefault("size", "10"));
        if (page < 0 || size < 1 || size > 100) throw new IllegalArgumentException("page >= 0, size từ 1 đến 100");
        boolean enabled = !params.containsKey("isActive") || parseBool(params.get("isActive"), "isActive");
        String[] sort = params.getOrDefault("sort", "created_at,desc").split(",", -1);
        String field = switch (sort[0]) {
            case "created_at" -> "createdAt";
            case "updated_at" -> "updatedAt";
            case "full_name" -> "fullName";
            default -> sort[0];
        };
        if (!Set.of("createdAt", "updatedAt", "fullName").contains(field) || sort.length > 2)
            throw new IllegalArgumentException("Trường sắp xếp không hợp lệ");
        Sort.Direction direction = sort.length == 2 ? Sort.Direction.fromString(sort[1]) : Sort.Direction.ASC;
        Pageable pageable = PageRequest.of(page, size, Sort.by(direction, field).and(Sort.by("id")));

        Specification<CrewMember> spec = (root, query, cb) -> enabled
                ? cb.and(cb.isTrue(root.get("active")), cb.isNull(root.get("deletedAt")))
                : cb.isFalse(root.get("active"));

        UUID scopedOperatorId = isStaff ? operatorId : actor.getId();
        if (scopedOperatorId != null) {
            spec = spec.and((root, query, cb) -> cb.equal(root.get("operator").get("id"), scopedOperatorId));
        }
        String keyword = params.get("keyword");
        if (keyword != null && !keyword.isBlank()) {
            String like = "%" + keyword.trim().toLowerCase(Locale.ROOT) + "%";
            spec = spec.and((root, query, cb) -> cb.or(
                    cb.like(cb.lower(root.get("fullName")), like),
                    cb.like(cb.lower(cb.coalesce(root.get("certificateCode"), "")), like),
                    cb.like(cb.lower(cb.coalesce(root.get("email"), "")), like)));
        }
        return PageResponse.from(crew.findAll(spec, pageable));
    }

    @Transactional(readOnly = true)
    public CrewMember get(UUID id, UserAccount actor) {
        CrewMember member = crew.findById(id)
                .orElseThrow(() -> new NoSuchElementException("Không tìm thấy nhân sự điều khiển drone"));
        String roleCode = actor.getRole().getCode();
        if (!"MANAGER".equals(roleCode) && !"ADMIN".equals(roleCode)) {
            auth.requireOperator(actor);
            if (!member.getOperator().getId().equals(actor.getId())) auth.deny();
        }
        return member;
    }

    public CrewMember create(CrewMemberRequest request, UserAccount actor) {
        requireBusinessOperator(actor);
        CrewMember member = new CrewMember();
        member.setOperator(actor);
        apply(member, request);
        member.recordActor(actor.getId());
        crew.save(member);
        log(actor, "CREW_CREATE", member.getFullName());
        if (sync != null) sync.pushCrew("crew.created", member);
        return member;
    }

    public CrewMember update(UUID id, CrewMemberRequest request, UserAccount actor) {
        requireBusinessOperator(actor);
        CrewMember member = get(id, actor);
        if (!member.isActive() || member.getDeletedAt() != null)
            throw new NoSuchElementException("Nhân sự đã ngừng hoạt động");
        apply(member, request);
        if (member.getVerificationStatus() != VerificationStatus.PENDING) {
            member.setVerificationStatus(VerificationStatus.PENDING);
            member.setVerifiedAt(null);
            member.setVerifiedBy(null);
            member.setVerificationNote(null);
        }
        member.recordActor(actor.getId());
        log(actor, "CREW_UPDATE", member.getId().toString());
        if (sync != null) sync.pushCrew("crew.updated", member);
        return member;
    }

    public CrewMember requestDelete(UUID id, String reason, UserAccount actor) {
        requireBusinessOperator(actor);
        CrewMember member = get(id, actor);
        if (!member.isActive() || member.getDeletedAt() != null)
            throw new NoSuchElementException("Nhân sự đã ngừng hoạt động");
        member.setDeleteRequested(true);
        member.setDeleteRequestedAt(Instant.now());
        member.setDeleteRequestedBy(actor.getId());
        member.setDeleteRequestReason(trimToNull(reason));
        member.recordActor(actor.getId());
        log(actor, "CREW_DELETE_REQUEST", member.getFullName());
        return member;
    }

    public CrewMember cancelDeleteRequest(UUID id, UserAccount actor) {
        requireBusinessOperator(actor);
        CrewMember member = get(id, actor);
        if (!member.isActive() || member.getDeletedAt() != null)
            throw new NoSuchElementException("Nhân sự đã ngừng hoạt động");
        member.clearDeleteRequest();
        member.recordActor(actor.getId());
        log(actor, "CREW_DELETE_REQUEST_CANCEL", member.getFullName());
        return member;
    }

    public CrewMember rejectDeleteRequest(UUID id, UserAccount actor) {
        auth.requireManager(actor);
        CrewMember member = get(id, actor);
        if (!member.isActive() || member.getDeletedAt() != null)
            throw new NoSuchElementException("Nhân sự đã ngừng hoạt động");
        member.clearDeleteRequest();
        member.recordActor(actor.getId());
        log(actor, "CREW_DELETE_REJECT", member.getFullName());
        return member;
    }

    public CrewMember requestRestore(UUID id, String reason, UserAccount actor) {
        requireBusinessOperator(actor);
        CrewMember member = get(id, actor);
        if (member.isActive() && member.getDeletedAt() == null)
            throw new IllegalArgumentException("Nhân sự đang hoạt động, không cần yêu cầu khôi phục");
        member.setRestoreRequested(true);
        member.setRestoreRequestedAt(Instant.now());
        member.setRestoreRequestedBy(actor.getId());
        member.setRestoreRequestReason(trimToNull(reason));
        member.recordActor(actor.getId());
        log(actor, "CREW_RESTORE_REQUEST", member.getFullName());
        return member;
    }

    public CrewMember cancelRestoreRequest(UUID id, UserAccount actor) {
        requireBusinessOperator(actor);
        CrewMember member = get(id, actor);
        member.clearRestoreRequest();
        member.recordActor(actor.getId());
        log(actor, "CREW_RESTORE_REQUEST_CANCEL", member.getFullName());
        return member;
    }

    public CrewMember rejectRestoreRequest(UUID id, UserAccount actor) {
        auth.requireManager(actor);
        CrewMember member = get(id, actor);
        if (member.isActive() && member.getDeletedAt() == null)
            throw new IllegalArgumentException("Nhân sự đang hoạt động");
        member.clearRestoreRequest();
        member.recordActor(actor.getId());
        log(actor, "CREW_RESTORE_REJECT", member.getFullName());
        return member;
    }

    public CrewMember changeActive(UUID id, boolean restore, UserAccount actor) {
        auth.requireManager(actor);
        CrewMember member = get(id, actor);
        if (restore) {
            if (member.isActive() && member.getDeletedAt() == null)
                throw new IllegalArgumentException("Nhân sự đang hoạt động");
            if (!member.isRestoreRequested())
                throw new IllegalArgumentException("Chỉ khôi phục nhân sự Crew khi đã có yêu cầu khôi phục từ người vận hành");
            member.clearDeleteRequest();
            member.clearRestoreRequest();
            member.restore(actor.getId());
        } else {
            if (!member.isActive() || member.getDeletedAt() != null)
                throw new NoSuchElementException("Nhân sự không còn hoạt động");
            if (!member.isDeleteRequested())
                throw new IllegalArgumentException("Chỉ xóa mềm nhân sự Crew khi đã có yêu cầu xóa từ người vận hành");
            member.clearDeleteRequest();
            member.clearRestoreRequest();
            member.softDelete(actor.getId());
        }
        log(actor, restore ? "CREW_RESTORE" : "CREW_DELETE", member.getId().toString());
        if (sync != null) sync.pushCrew(restore ? "crew.restored" : "crew.deleted", member);
        return member;
    }

    public CrewMember verify(UUID id, VerificationStatus status, String verificationNote, UserAccount actor) {
        auth.requireManager(actor);
        if (status == null || status == VerificationStatus.PENDING) {
            throw new IllegalArgumentException("Trạng thái xác thực chứng chỉ chỉ hỗ trợ VERIFIED, REJECTED hoặc REVOKED");
        }
        String trimmedNote = trimToNull(verificationNote);
        if ((status == VerificationStatus.REJECTED || status == VerificationStatus.REVOKED) && trimmedNote == null) {
            throw new IllegalArgumentException("Vui lòng nhập lý do khi từ chối hoặc thu hồi chứng chỉ Crew");
        }
        CrewMember member = get(id, actor);
        if (!member.isActive() || member.getDeletedAt() != null) {
            throw new NoSuchElementException("Nhân sự đã ngừng hoạt động");
        }
        member.setVerificationStatus(status);
        member.setVerifiedAt(Instant.now());
        member.setVerifiedBy(actor.getId());
        member.setVerificationNote(trimmedNote);
        member.recordActor(actor.getId());
        log(actor, "CREW_VERIFY", member.getFullName() + ":" + status);
        if (sync != null) sync.pushCrew("crew.verified", member);
        return member;
    }

    private void requireBusinessOperator(UserAccount actor) {
        auth.requireOperator(actor);
        if (actor.getAccountType() != AccountType.BUSINESS) {
            throw new IllegalArgumentException("Chỉ tài khoản Doanh nghiệp (BUSINESS) mới được quản lý danh sách Crew");
        }
    }

    private void apply(CrewMember member, CrewMemberRequest request) {
        member.setFullName(request.fullName().trim());
        member.setPhone(trimToNull(request.phone()));
        member.setEmail(trimToNull(request.email()));
        member.setIdentityNumber(trimToNull(request.identityNumber()));
        member.setCertificateCode(trimToNull(request.certificateCode()));
        String certType = trimToNull(request.certificateType());
        member.setCertificateType(certType == null ? null : certType.toUpperCase(Locale.ROOT));
        member.setCertificateExpiry(request.certificateExpiry());
    }

    private String trimToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private boolean parseBool(String value, String name) {
        if (!Set.of("true", "false").contains(value)) throw new IllegalArgumentException(name + " phải là true/false");
        return Boolean.parseBoolean(value);
    }

    private void log(UserAccount actor, String action, String details) {
        logs.save(vn.utm.common.AuditLogHelper.build(actor, action, details, details, null, null));
    }
}
