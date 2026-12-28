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
public class SystemLogService {
    private final SystemLogRepository logs;
    private final AuthService auth;

    public SystemLogService(SystemLogRepository logs, AuthService auth) {
        this.logs = logs;
        this.auth = auth;
    }

    public SystemLog log(UUID id, UserAccount actor) {
        auth.requireAdmin(actor);
        return logs.findById(id).orElseThrow(() -> new NoSuchElementException("Không tìm thấy nhật ký"));
    }

    public void record(UserAccount actor, String action, String details) {
        record(actor, action, details, null, null, null);
    }

    public void record(UserAccount actor, String action, String details, String targetLabel, String beforePayload,
            String afterPayload) {
        logs.save(vn.utm.common.AuditLogHelper.build(actor, action, details, targetLabel, beforePayload, afterPayload));
    }

    public void clearLogs(UserAccount actor) {
        auth.requireAdmin(actor);
        logs.findAll((root, query, cb) -> cb.isNull(root.get("deletedAt"))).forEach(l -> l.softDelete(actor.getId()));
        record(actor, "LOG_CLEAR", "Xóa mềm nhật ký");
    }
}
