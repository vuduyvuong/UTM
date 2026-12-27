package vn.utm.common;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import vn.utm.model.SystemLog;
import vn.utm.model.UserAccount;

public final class AuditLogHelper {
    private AuditLogHelper() {
    }

    public static String currentClientIp() {
        RequestAttributes attrs = RequestContextHolder.getRequestAttributes();
        if (!(attrs instanceof ServletRequestAttributes servletAttrs)) {
            return null;
        }
        HttpServletRequest req = servletAttrs.getRequest();
        String forwarded = req.getHeader("X-Forwarded-For");
        if (forwarded != null && !forwarded.isBlank()) {
            return forwarded.split(",")[0].trim();
        }
        String realIp = req.getHeader("X-Real-IP");
        if (realIp != null && !realIp.isBlank()) {
            return realIp.trim();
        }
        return req.getRemoteAddr();
    }

    public static String inferTargetType(String actionType) {
        if (actionType == null || actionType.isBlank()) return "Hệ thống";
        if (actionType.startsWith("FLIGHT_")) return "Kế hoạch bay";
        if (actionType.startsWith("DRONE_")) return "Phương tiện UAV";
        if (actionType.startsWith("GEOZONE_")) return "Không phận";
        if (actionType.startsWith("SAFETY_CONFIG_")) return "Ngưỡng an toàn";
        if (actionType.startsWith("CREW_")) return "Nhân sự Crew";
        if (actionType.startsWith("USER_") || actionType.startsWith("PROFILE_")) return "Người dùng";
        if (actionType.startsWith("ROLE_")) return "Vai trò";
        if (actionType.startsWith("MONITORING_")) return "Giám sát bay";
        if (actionType.startsWith("LOG_")) return "Nhật ký";
        return "Hệ thống";
    }

    public static SystemLog build(
            UserAccount actor,
            String actionType,
            String details,
            String targetLabel,
            String beforePayload,
            String afterPayload) {
        SystemLog entry = new SystemLog();
        entry.setUser(actor);
        entry.setActionType(actionType);
        entry.setDetails(details);
        entry.setIpAddress(currentClientIp());
        entry.setTargetType(inferTargetType(actionType));
        entry.setTargetLabel(targetLabel);
        entry.setBeforePayload(beforePayload);
        entry.setAfterPayload(afterPayload);
        if (actor != null) {
            entry.recordActor(actor.getId());
        }
        return entry;
    }
}
