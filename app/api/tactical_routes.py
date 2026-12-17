"""
Khối 5 — FastAPI Tactical Router (Port 8002).

100% compatible with Khối 4 (`tacticalClient.ts`) endpoints:
  - GET  /api/tactical/health
  - POST /api/tactical/reset
  - POST /api/tactical/feed
  - GET  /api/tactical/conflicts
  - POST /api/tactical/sessions/{session_id}/approve
  - POST /api/tactical/sessions/{session_id}/reject
  - GET  /api/tactical/reports/{session_id}/json
  - GET  /api/tactical/reports/{session_id}/csv
  - WS   /api/tactical/ws

Extended standalone Khối 5 endpoints:
  - GET  /api/tactical/algorithms
  - GET  /api/tactical/config
  - PUT  /api/tactical/config
"""

import time
from typing import Dict, List, Literal, Optional

from fastapi import APIRouter, HTTPException, Query, Response, WebSocket, WebSocketDisconnect

from app.config import TacticalSettings
from app.core.conflict_detector import ConflictDetector
from app.core.execution_adapter import DryRunExecutionAdapter, HttpCommandExecutionAdapter
from app.core.report_generator import IncidentReportGenerator
from app.core.safety_shield import SafetyShield
from app.core.solvers.hybrid_solver import SOLVER_REGISTRY, build_no_feasible_option, get_solver
from app.core.state_machine import TacticalStateMachine
from app.core.trajectory_predictor import KinematicStateTracker
from app.models.schemas import (
    SafetyConfigPayload,
    TacticalFeedInput,
    TacticalResolutionSession,
)

router = APIRouter(prefix="/api/tactical", tags=["tactical"])


class TacticalConnectionManager:
    def __init__(self):
        self.active_connections: List[WebSocket] = []

    async def connect(self, websocket: WebSocket) -> None:
        await websocket.accept()
        self.active_connections.append(websocket)

    def disconnect(self, websocket: WebSocket) -> None:
        if websocket in self.active_connections:
            self.active_connections.remove(websocket)

    async def broadcast(self, message: dict) -> None:
        dead: List[WebSocket] = []
        for conn in self.active_connections:
            try:
                await conn.send_json(message)
            except Exception:
                dead.append(conn)
        for conn in dead:
            self.disconnect(conn)


class TacticalServiceContainer:
    """Holds runtime singletons cleanly so tests can reset or reconfigure state safely."""

    def __init__(self, settings: Optional[TacticalSettings] = None):
        self.settings = settings or TacticalSettings.from_env()
        self.safety_config = SafetyConfigPayload(
            horizontal_separation_m=self.settings.horizontal_separation_m,
            vertical_separation_m=self.settings.vertical_separation_m,
            lookahead_window_s=self.settings.lookahead_window_s,
            time_warning_s=self.settings.time_warning_s,
            time_critical_s=self.settings.time_critical_s,
            min_altitude_m=self.settings.min_altitude_m,
            max_altitude_m=self.settings.max_altitude_m,
            nfz_safety_buffer_m=self.settings.nfz_safety_buffer_m,
        )
        self.detector = ConflictDetector(
            horizontal_threshold_m=self.safety_config.horizontal_separation_m,
            vertical_threshold_m=self.safety_config.vertical_separation_m,
            lookahead_window_s=self.safety_config.lookahead_window_s,
            time_to_cpa_warning_s=self.safety_config.time_warning_s,
            time_to_cpa_critical_s=self.safety_config.time_critical_s,
            nfz_safety_buffer_m=self.safety_config.nfz_safety_buffer_m,
        )
        self.shield = SafetyShield(
            min_horizontal_separation_m=self.safety_config.horizontal_separation_m,
            min_vertical_separation_m=self.safety_config.vertical_separation_m,
            min_altitude_m=self.safety_config.min_altitude_m,
            max_altitude_m=self.safety_config.max_altitude_m,
            lookahead_window_s=self.safety_config.lookahead_window_s,
            nfz_safety_buffer_m=self.safety_config.nfz_safety_buffer_m,
        )
        self.tracker = KinematicStateTracker()
        adapter = (
            HttpCommandExecutionAdapter(
                endpoint_url=self.settings.khoi2_commands_url,
                integration_key=self.settings.integration_key,
            )
            if self.settings.execution_mode == "http"
            else DryRunExecutionAdapter()
        )
        self.state_machine = TacticalStateMachine(execution_adapter=adapter)
        self.ws_manager = TacticalConnectionManager()

    def apply_safety_config(self, cfg: SafetyConfigPayload) -> None:
        self.safety_config = cfg
        self.detector = ConflictDetector(
            horizontal_threshold_m=cfg.horizontal_separation_m,
            vertical_threshold_m=cfg.vertical_separation_m,
            lookahead_window_s=cfg.lookahead_window_s,
            time_to_cpa_warning_s=cfg.time_warning_s,
            time_to_cpa_critical_s=cfg.time_critical_s,
            nfz_safety_buffer_m=cfg.nfz_safety_buffer_m,
        )
        self.shield = SafetyShield(
            min_horizontal_separation_m=cfg.horizontal_separation_m,
            min_vertical_separation_m=cfg.vertical_separation_m,
            min_altitude_m=cfg.min_altitude_m,
            max_altitude_m=cfg.max_altitude_m,
            lookahead_window_s=cfg.lookahead_window_s,
            nfz_safety_buffer_m=cfg.nfz_safety_buffer_m,
        )

    def reset(self) -> None:
        self.state_machine.sessions.clear()
        self.state_machine.history_logs.clear()
        self.tracker.reset()


service = TacticalServiceContainer()


@router.get("/health")
def health_check():
    return {
        "status": "HEALTHY",
        "service": "UTM Tactical Deconfliction Engine (Khối 5 — Standalone)",
        "version": "2.0.0",
        "mode": "deterministic_algorithms",
        "default_solver": service.settings.default_solver,
        "execution_mode": service.settings.execution_mode,
        "khoi2_commands_url": service.settings.khoi2_commands_url,
        "capabilities": {
            "max_concurrent_uavs": 50,
            "conflict_types": ["UAV_UAV", "UAV_NFZ"],
            "algorithms": list(SOLVER_REGISTRY.keys()),
            "supported_uav_types": ["MULTIROTOR", "FIXED_WING", "VTOL", "HYBRID"],
            "rl_extension_ready": True,
        },
    }


@router.get("/algorithms")
def list_algorithms():
    return {
        "default_solver": service.settings.default_solver,
        "algorithms": [
            {"name": solver.name, "description": solver.description}
            for solver in SOLVER_REGISTRY.values()
        ],
    }


@router.get("/config")
def get_safety_config():
    return service.safety_config.model_dump()


@router.put("/config")
def update_safety_config(cfg: SafetyConfigPayload):
    service.apply_safety_config(cfg)
    return {"status": "UPDATED", "safety_config": service.safety_config.model_dump()}


@router.post("/reset")
def reset_state():
    service.reset()
    return {"status": "RESET_SUCCESS"}


@router.post("/feed")
async def ingest_feed(
    feed: TacticalFeedInput,
    solver: Optional[str] = Query(
        None,
        description="Deterministic solver: 'hybrid' | 'rule_based' | 'velocity_obstacle'",
    ),
    use_smoothing: bool = Query(False, description="Enable kinematic velocity smoothing filter"),
    include_nfz: bool = Query(True, description="Detect predictive UAV-NFZ intrusions"),
    # Legacy query param accepted gracefully so existing Khối 4 clients never fail
    use_ai: Optional[bool] = Query(None, deprecated=True),
):
    """
    Ingests verified UAV observations from Khối 4, runs 3D cylindrical + NFZ conflict detection,
    solves conflicts using deterministic tactical algorithms, and updates session lifecycles.
    """
    t0 = time.perf_counter()

    # Resolve active solver cleanly (legacy use_ai=False maps to 'rule_based', True/None to default 'hybrid')
    if solver is not None:
        solver_name = solver if solver in SOLVER_REGISTRY else service.settings.default_solver
    elif use_ai is False:
        solver_name = "rule_based"
    else:
        solver_name = service.settings.default_solver

    active_solver = get_solver(solver_name)
    effective_cfg = feed.safety_config or service.safety_config

    uav_states = (
        service.tracker.filter_states(feed.active_uav_states)
        if use_smoothing
        else feed.active_uav_states
    )

    conflicts = service.detector.detect_conflicts(
        uav_states=uav_states,
        restricted_zones=feed.restricted_zones,
        safety_config=effective_cfg,
        include_nfz_conflicts=include_nfz,
    )

    active_sessions: List[TacticalResolutionSession] = []
    detected_session_ids = set()

    for conflict in conflicts:
        session_id = f"SES-{conflict.conflict_id}"
        detected_session_ids.add(session_id)
        existing = service.state_machine.sessions.get(session_id)

        if existing is None:
            options = active_solver.solve(
                conflict=conflict,
                uav_states=uav_states,
                restricted_zones=feed.restricted_zones,
                safety_config=effective_cfg,
                shield=service.shield,
            )
            if not any(o.constraint_check.is_feasible for o in options):
                options.append(build_no_feasible_option(conflict, uav_states, solver_name))
            session = service.state_machine.create_session(conflict, options, solver_used=solver_name)
            active_sessions.append(session)
        elif existing.lifecycle_state in ("PENDING_APPROVAL", "NO_FEASIBLE_SOLUTION"):
            options = active_solver.solve(
                conflict=conflict,
                uav_states=uav_states,
                restricted_zones=feed.restricted_zones,
                safety_config=effective_cfg,
                shield=service.shield,
            )
            if not any(o.constraint_check.is_feasible for o in options):
                options.append(build_no_feasible_option(conflict, uav_states, solver_name))
            session = service.state_machine.refresh_pending_session(
                session_id, conflict, options, solver_used=solver_name
            )
            active_sessions.append(session)
        else:
            if existing.lifecycle_state in ("EXECUTING", "ACCEPTED"):
                service.state_machine.verify_resolution_with_new_telemetry(
                    session_id=session_id,
                    latest_uav_states=uav_states,
                    restricted_zones=feed.restricted_zones,
                    safety_config=effective_cfg,
                )
            active_sessions.append(existing)

    # Also verify previously EXECUTING sessions whose conflict has now cleared!
    for sid, existing in list(service.state_machine.sessions.items()):
        if sid not in detected_session_ids and existing.lifecycle_state in ("EXECUTING", "ACCEPTED"):
            service.state_machine.verify_resolution_with_new_telemetry(
                session_id=sid,
                latest_uav_states=uav_states,
                restricted_zones=feed.restricted_zones,
                safety_config=effective_cfg,
            )
            active_sessions.append(existing)

    compute_ms = round((time.perf_counter() - t0) * 1000.0, 3)

    payload = {
        "type": "tactical.feed.update",
        "solver_used": solver_name,
        "compute_ms": compute_ms,
        "conflicts": [c.model_dump() for c in conflicts],
        "sessions": [s.model_dump() for s in active_sessions],
    }
    await service.ws_manager.broadcast(payload)

    return {
        "status": "PROCESSED",
        "solver_used": solver_name,
        "compute_ms": compute_ms,
        "conflict_count": len(conflicts),
        "conflicts": conflicts,
        "sessions": active_sessions,
    }


@router.get("/conflicts")
def get_conflicts():
    return {"sessions": list(service.state_machine.sessions.values())}


@router.post("/sessions/{session_id}/approve")
async def approve_resolution(
    session_id: str,
    option_id: str = Query(...),
    operator_id: str = Query("OPERATOR-DANANG-UTM"),
    dispatch_mode: Literal["auto", "dry_run", "http"] = Query(
        "auto",
        description="Command dispatch mode: 'auto' (service default) | 'dry_run' (demo) | 'http' (dispatch directly to Khối 2)",
    ),
    commands_url: Optional[str] = Query(
        None,
        description="Optional Khối 2 /api/commands URL override when dispatch_mode='http'",
    ),
):
    adapter_override = None
    if dispatch_mode == "dry_run":
        adapter_override = DryRunExecutionAdapter(should_succeed=True)
    elif dispatch_mode == "http":
        target_url = (
            commands_url.strip()
            if commands_url and commands_url.strip().startswith(("http://", "https://"))
            else service.settings.khoi2_commands_url
        )
        adapter_override = HttpCommandExecutionAdapter(
            endpoint_url=target_url,
            integration_key=service.settings.integration_key,
        )

    try:
        session = service.state_machine.approve_option(
            session_id,
            option_id,
            operator_id,
            adapter_override=adapter_override,
        )
        await service.ws_manager.broadcast(
            {"type": "tactical.session.approved", "session": session.model_dump()}
        )
        return session
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/sessions/{session_id}/reject")
async def reject_resolution(
    session_id: str,
    reason: str = Query("Từ chối bởi người vận hành"),
):
    try:
        session = service.state_machine.reject_option(session_id, reason)
        await service.ws_manager.broadcast(
            {"type": "tactical.session.rejected", "session": session.model_dump()}
        )
        return session
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/reports/{session_id}/json")
def get_report_json(session_id: str):
    session = service.state_machine.sessions.get(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Không tìm thấy phiên xử lý")
    history = service.state_machine.history_logs.get(session_id, [])
    report = IncidentReportGenerator.generate_report_object(session, history)
    return Response(
        content=IncidentReportGenerator.export_to_json_str(report),
        media_type="application/json",
        headers={"Content-Disposition": f"attachment; filename=tactical_report_{session_id}.json"},
    )


@router.get("/reports/{session_id}/csv")
def get_report_csv(session_id: str):
    session = service.state_machine.sessions.get(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Không tìm thấy phiên xử lý")
    history = service.state_machine.history_logs.get(session_id, [])
    report = IncidentReportGenerator.generate_report_object(session, history)
    return Response(
        content=IncidentReportGenerator.export_to_csv_str(report),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f"attachment; filename=tactical_report_{session_id}.csv"},
    )


@router.websocket("/ws")
async def tactical_websocket(websocket: WebSocket):
    await service.ws_manager.connect(websocket)
    try:
        await websocket.send_json(
            {
                "type": "tactical.snapshot",
                "sessions": [s.model_dump() for s in service.state_machine.sessions.values()],
            }
        )
        while True:
            _ = await websocket.receive_text()
    except WebSocketDisconnect:
        service.ws_manager.disconnect(websocket)
