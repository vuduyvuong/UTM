"""
Khối 5 — Tactical Resolution Lifecycle State Machine.

Manages the full operational lifecycle:
DETECTED -> PENDING_APPROVAL -> APPROVED -> SENT -> ACCEPTED -> EXECUTING -> VERIFIED
with explicit failure/rejection branches (REJECTED, INVALID, TIMEOUT, FAILED, NO_FEASIBLE_SOLUTION).
"""

import datetime
from typing import Any, Dict, List, Optional
import uuid

from app.core.execution_adapter import DryRunExecutionAdapter, ITacticalExecutionAdapter
from app.core.spatial_math import calculate_cylindrical_cpa, check_nfz_breach, local_enu_to_geo, velocity_to_enu_mps
from app.models.schemas import (
    ConflictDetectionResult,
    ObservedUAVStatePayload,
    ResolutionOption,
    RestrictedZonePayload,
    SafetyConfigPayload,
    TacticalResolutionLifecycle,
    TacticalResolutionSession,
)


class TacticalStateMachine:
    def __init__(self, execution_adapter: Optional[ITacticalExecutionAdapter] = None):
        self.adapter = execution_adapter or DryRunExecutionAdapter()
        self.sessions: Dict[str, TacticalResolutionSession] = {}
        self.history_logs: Dict[str, List[Dict[str, Any]]] = {}
        self.session_adapters: Dict[str, ITacticalExecutionAdapter] = {}

    def _log_transition(
        self,
        session_id: str,
        from_state: TacticalResolutionLifecycle,
        to_state: TacticalResolutionLifecycle,
        details: str = "",
    ) -> None:
        entry = {
            "timestamp": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            "from_state": from_state,
            "to_state": to_state,
            "details": details,
        }
        self.history_logs.setdefault(session_id, []).append(entry)

    def create_session(
        self,
        conflict: ConflictDetectionResult,
        proposed_options: List[ResolutionOption],
        solver_used: str = "hybrid",
    ) -> TacticalResolutionSession:
        now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
        session_id = f"SES-{conflict.conflict_id}"

        has_feasible = any(o.status == "FEASIBLE" for o in proposed_options)
        initial_state: TacticalResolutionLifecycle = "PENDING_APPROVAL" if has_feasible else "NO_FEASIBLE_SOLUTION"

        session = TacticalResolutionSession(
            session_id=session_id,
            conflict=conflict,
            solver_used=solver_used,
            lifecycle_state=initial_state,
            proposed_options=proposed_options,
            selected_option_id=proposed_options[0].option_id if proposed_options else None,
            created_at=now_iso,
            updated_at=now_iso,
        )
        self.sessions[session_id] = session
        self._log_transition(
            session_id,
            "DETECTED",
            initial_state,
            f"Khởi tạo phiên xử lý bằng thuật toán '{solver_used}' ({len(proposed_options)} phương án)",
        )
        return session

    def refresh_pending_session(
        self,
        session_id: str,
        updated_conflict: ConflictDetectionResult,
        updated_options: List[ResolutionOption],
        solver_used: str = "hybrid",
    ) -> TacticalResolutionSession:
        """Refreshes a PENDING_APPROVAL / NO_FEASIBLE_SOLUTION session with latest telemetry."""
        session = self.sessions[session_id]
        now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
        has_feasible = any(o.status == "FEASIBLE" for o in updated_options)
        session.conflict = updated_conflict
        session.solver_used = solver_used
        session.proposed_options = updated_options
        session.selected_option_id = updated_options[0].option_id if updated_options else None
        session.lifecycle_state = "PENDING_APPROVAL" if has_feasible else "NO_FEASIBLE_SOLUTION"
        session.updated_at = now_iso
        return session

    def approve_option(
        self,
        session_id: str,
        option_id: str,
        operator_id: str = "OPERATOR-DANANG-UTM",
        adapter_override: Optional[ITacticalExecutionAdapter] = None,
    ) -> TacticalResolutionSession:
        session = self.sessions.get(session_id)
        if not session:
            raise ValueError(f"Không tìm thấy phiên xử lý {session_id}")
        if session.lifecycle_state not in ("PENDING_APPROVAL", "PROPOSED"):
            raise ValueError(f"Không thể phê duyệt từ trạng thái {session.lifecycle_state}")

        selected = next((o for o in session.proposed_options if o.option_id == option_id), None)
        if not selected:
            raise ValueError(f"Phương án {option_id} không tồn tại trong phiên {session_id}")

        if not selected.constraint_check.is_feasible:
            old = session.lifecycle_state
            session.lifecycle_state = "INVALID"
            session.updated_at = datetime.datetime.now(datetime.timezone.utc).isoformat()
            self._log_transition(session_id, old, "INVALID", "Từ chối kích hoạt: phương án không qua Safety Shield")
            return session

        now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
        old = session.lifecycle_state
        session.selected_option_id = option_id
        session.approved_by = operator_id
        session.approval_timestamp = now_iso
        session.lifecycle_state = "APPROVED"
        session.updated_at = now_iso
        self._log_transition(session_id, old, "APPROVED", f"Người vận hành {operator_id} phê duyệt {option_id}")

        return self.dispatch_approved_resolution(session_id, adapter_override=adapter_override)

    def reject_option(
        self,
        session_id: str,
        reason: str = "Người vận hành từ chối can thiệp",
    ) -> TacticalResolutionSession:
        session = self.sessions.get(session_id)
        if not session:
            raise ValueError(f"Không tìm thấy phiên xử lý {session_id}")

        old = session.lifecycle_state
        session.lifecycle_state = "REJECTED"
        session.updated_at = datetime.datetime.now(datetime.timezone.utc).isoformat()
        self._log_transition(session_id, old, "REJECTED", reason)
        return session

    def dispatch_approved_resolution(
        self,
        session_id: str,
        adapter_override: Optional[ITacticalExecutionAdapter] = None,
    ) -> TacticalResolutionSession:
        session = self.sessions.get(session_id)
        if not session or session.lifecycle_state != "APPROVED":
            raise ValueError(f"Phiên {session_id} chưa ở trạng thái APPROVED")

        option = next((o for o in session.proposed_options if o.option_id == session.selected_option_id), None)
        if not option:
            session.lifecycle_state = "FAILED"
            return session

        command_id = f"CMD-TAC-{uuid.uuid4().hex[:8].upper()}"
        session.command_id = command_id
        session.lifecycle_state = "SENT"
        self._log_transition(session_id, "APPROVED", "SENT", f"Gửi lệnh {command_id} cho UAV {option.target_uav_id}")

        active_adapter = adapter_override or self.adapter
        self.session_adapters[session_id] = active_adapter
        ack = active_adapter.dispatch_command(
            command_id=command_id,
            target_uav_id=option.target_uav_id,
            command_payload=option.adjustment.model_dump(),
        )
        ack_status = ack.get("status", "TIMEOUT")
        session.command_ack_status = ack_status
        session.command_execution_mode = ack.get("execution_mode")
        session.command_details = ack.get("details")

        if ack_status == "ACCEPTED":
            session.lifecycle_state = "ACCEPTED"
            self._log_transition(
                session_id,
                "SENT",
                "ACCEPTED",
                ack.get("details") or "Bộ thực thi chấp nhận lệnh",
            )
            session.lifecycle_state = "EXECUTING"
            self._log_transition(session_id, "ACCEPTED", "EXECUTING", "UAV đang thực hiện cơ động né tránh")
        elif ack_status in ("REJECTED", "FAILED"):
            session.lifecycle_state = "FAILED"
            self._log_transition(session_id, "SENT", "FAILED", f"Thực thi thất bại: {ack.get('details', '')}")
        else:
            session.lifecycle_state = "TIMEOUT"
            self._log_transition(session_id, "SENT", "TIMEOUT", f"Quá hạn phản hồi: {ack.get('details', '')}")

        session.updated_at = datetime.datetime.now(datetime.timezone.utc).isoformat()
        return session

    def _has_other_active_conflict(self, target_uav_id: str, exclude_session_id: str) -> bool:
        """Returns True if target_uav_id is still involved in any other active conflict session."""
        active_states = ("PENDING_APPROVAL", "PROPOSED", "APPROVED", "SENT", "ACCEPTED", "EXECUTING")
        for sid, other in self.sessions.items():
            if sid == exclude_session_id:
                continue
            if other.lifecycle_state not in active_states:
                continue
            c = other.conflict
            if target_uav_id == c.uav_a_id or (c.conflict_type != "UAV_NFZ" and target_uav_id == c.uav_b_id):
                return True
        return False

    def _dispatch_resume_mission_if_live(self, session: TacticalResolutionSession) -> None:
        """
        In LIVE HTTP mode, automatically sends RESUME_MISSION to Khối 2 so the maneuvered UAV
        returns to its approved Khối 1 flight plan once separation/NFZ clearance is VERIFIED.
        """
        if session.command_execution_mode != "http":
            return

        selected = next(
            (o for o in session.proposed_options if o.option_id == session.selected_option_id),
            None,
        )
        if selected is None:
            return

        target_uav_id = selected.target_uav_id
        if self._has_other_active_conflict(target_uav_id, session.session_id):
            note = f"Hoãn gửi RESUME_MISSION cho {target_uav_id}: còn xung đột khác đang hoạt động."
            session.verification_details = f"{session.verification_details} {note}".strip()
            self._log_transition(session.session_id, "VERIFIED", "VERIFIED", note)
            return

        active_adapter = self.session_adapters.get(session.session_id, self.adapter)
        resume_cmd_id = f"CMD-RES-{uuid.uuid4().hex[:8].upper()}"
        ack = active_adapter.dispatch_command(
            command_id=resume_cmd_id,
            target_uav_id=target_uav_id,
            command_payload={
                "action_type": "RESUME_MISSION",
                "reason": f"Conflict {session.conflict.conflict_id} verified safe",
            },
        )
        ack_status = ack.get("status", "UNKNOWN")
        if ack_status == "ACCEPTED":
            note = f"Đã tự động gửi RESUME_MISSION ({resume_cmd_id}) trả UAV {target_uav_id} về tuyến gốc."
        else:
            note = (
                f"Gửi RESUME_MISSION ({resume_cmd_id}) cho {target_uav_id} không thành công "
                f"(status={ack_status}: {ack.get('details', '')})."
            )
        session.verification_details = f"{session.verification_details} {note}".strip()
        self._log_transition(session.session_id, "VERIFIED", "VERIFIED", note)

    def verify_resolution_with_new_telemetry(
        self,
        session_id: str,
        latest_uav_states: Dict[str, ObservedUAVStatePayload],
        restricted_zones: Optional[List[RestrictedZonePayload]] = None,
        safety_config: Optional[SafetyConfigPayload] = None,
        min_horizontal_buffer_m: float = 50.0,
        min_vertical_buffer_m: float = 15.0,
    ) -> Optional[TacticalResolutionSession]:
        """Marks a session VERIFIED only when fresh telemetry proves separation / NFZ clearance."""
        session = self.sessions.get(session_id)
        if not session or session.lifecycle_state not in ("EXECUTING", "COMPLETED", "ACCEPTED"):
            return session

        h_buf = safety_config.horizontal_separation_m if safety_config else min_horizontal_buffer_m
        v_buf = safety_config.vertical_separation_m if safety_config else min_vertical_buffer_m
        lookahead_s = safety_config.lookahead_window_s if safety_config else 60.0
        nfz_buf = safety_config.nfz_safety_buffer_m if safety_config else 10.0

        now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()

        if session.conflict.conflict_type == "UAV_NFZ":
            uav = latest_uav_states.get(session.conflict.uav_a_id)
            if not uav:
                session.verification_status = "PENDING_TELEMETRY"
                return session

            target_zones = [
                z for z in (restricted_zones or []) if z.zone_id == session.conflict.zone_id and z.active
            ]
            ve, vn = velocity_to_enu_mps(uav.velocity.ground_speed_mps, uav.velocity.heading_deg)
            vz = uav.velocity.vertical_speed_mps if uav.velocity.vertical_speed_mps is not None else 0.0
            still_breaching = False
            t = 0.0
            while t <= lookahead_s:
                lat, lon = local_enu_to_geo(uav.position.latitude, uav.position.longitude, ve * t, vn * t)
                alt = max(0.0, uav.position.altitude_m + vz * t)
                if check_nfz_breach(lat, lon, alt, target_zones, horizontal_buffer_m=nfz_buf) is not None:
                    still_breaching = True
                    break
                t += 2.0

            if not still_breaching:
                session.lifecycle_state = "VERIFIED"
                session.verification_status = "CONFIRMED_SAFE"
                session.verification_details = (
                    f"Đã xác minh qua telemetry mới: UAV {uav.uav_id} đã thoát quỹ đạo xâm nhập {session.conflict.zone_id}."
                )
                self._log_transition(session_id, "EXECUTING", "VERIFIED", session.verification_details)
                self._dispatch_resume_mission_if_live(session)
            else:
                session.verification_status = "MANEUVER_IN_PROGRESS"
                session.verification_details = f"UAV {uav.uav_id} đang cơ động tránh vùng {session.conflict.zone_id}."
            session.updated_at = now_iso
            return session

        # UAV_UAV verification
        uav_a = latest_uav_states.get(session.conflict.uav_a_id)
        uav_b = latest_uav_states.get(session.conflict.uav_b_id)
        if not uav_a or not uav_b:
            session.verification_status = "PENDING_TELEMETRY"
            return session

        cpa = calculate_cylindrical_cpa(
            uav_a.position,
            uav_a.velocity,
            uav_b.position,
            uav_b.velocity,
            horizontal_threshold_m=h_buf,
            vertical_threshold_m=v_buf,
            max_lookahead_seconds=lookahead_s,
        )

        if not cpa.has_cylindrical_conflict:
            session.lifecycle_state = "VERIFIED"
            session.verification_status = "CONFIRMED_SAFE"
            session.verification_details = (
                f"Đã xác minh qua telemetry mới: Phân cách 3D an toàn "
                f"(CPA ngang={cpa.cpa_horizontal_m:.1f}m, đứng={cpa.cpa_vertical_m:.1f}m)."
            )
            self._log_transition(session_id, "EXECUTING", "VERIFIED", session.verification_details)
            self._dispatch_resume_mission_if_live(session)
        else:
            session.verification_status = "MANEUVER_IN_PROGRESS"
            session.verification_details = (
                f"Đang theo dõi cơ động: CPA ngang={cpa.cpa_horizontal_m:.1f}m, đứng={cpa.cpa_vertical_m:.1f}m."
            )

        session.updated_at = now_iso
        return session
