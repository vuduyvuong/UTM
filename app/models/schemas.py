"""
Khối 5 — Standardized Data Schemas for Tactical Conflict Detection & Deconfliction.

Designed to be 100% compatible with Khối 4 (UTM 3D Monitoring) and Khối 1 (SkyPermit UTM)
while cleanly separating deterministic algorithmic scoring (Phase 1) from future RL policies (Phase 2).
"""

from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field, field_validator

UAVType = Literal["MULTIROTOR", "FIXED_WING", "VTOL", "HYBRID"]
FreshnessStatus = Literal["FRESH", "DEGRADED", "STALE", "LOST", "INVALID"]
DataConfidence = Literal["HIGH", "MEDIUM", "LOW", "UNRELIABLE"]
AltitudeReference = Literal["AGL", "MSL", "WGS84", "WGS84_ELLIPSOID"]
ConflictType = Literal["UAV_UAV", "UAV_NFZ"]
EncounterGeometry = Literal["HEAD_ON", "CROSSING_RIGHT", "CROSSING_LEFT", "OVERTAKING", "VERTICAL_CONVERGENCE", "NFZ_INTRUSION", "UNKNOWN"]
SolverName = Literal["hybrid", "rule_based", "velocity_obstacle"]


class GeoPosition3D(BaseModel):
    latitude: float = Field(..., ge=-90.0, le=90.0, description="Latitude in WGS84 degrees")
    longitude: float = Field(..., ge=-180.0, le=180.0, description="Longitude in WGS84 degrees")
    altitude_m: float = Field(..., description="Altitude in meters")
    altitude_reference: AltitudeReference = Field("AGL", description="Altitude reference datum")

    @field_validator("altitude_reference", mode="before")
    @classmethod
    def normalize_alt_ref(cls, value: Any) -> str:
        if isinstance(value, str):
            upper = value.strip().upper()
            if upper == "AMSL":
                return "MSL"
            if upper in ("AGL", "MSL", "WGS84", "WGS84_ELLIPSOID"):
                return upper
        return "AGL"


class VelocityVector3D(BaseModel):
    ground_speed_mps: float = Field(..., ge=0.0, description="Horizontal ground speed (m/s)")
    heading_deg: float = Field(..., ge=0.0, le=360.0, description="Heading in degrees clockwise from True North")
    vertical_speed_mps: Optional[float] = Field(None, description="Climb/Descent rate in m/s (positive up)")


class UAVPerformanceLimits(BaseModel):
    uav_type: UAVType
    max_ground_speed_mps: float = 23.0
    min_ground_speed_mps: float = 0.0  # 0 for multirotor/VTOL hover; > 0 for fixed-wing stall speed
    max_climb_rate_mps: float = 6.0
    max_descent_rate_mps: float = 5.0
    max_turn_rate_deg_s: float = 90.0
    mtow_kg: float = 9.2


class SafetyConfigPayload(BaseModel):
    """Dynamic safety separation configuration synchronized from Khối 1."""

    horizontal_separation_m: float = Field(50.0, gt=0.0, alias="horizontalSeparationM")
    vertical_separation_m: float = Field(15.0, gt=0.0, alias="verticalSeparationM")
    lookahead_window_s: float = Field(60.0, gt=0.0, alias="lookaheadWindowSec")
    time_warning_s: float = Field(45.0, gt=0.0, alias="timeWarningSec")
    time_critical_s: float = Field(20.0, gt=0.0, alias="timeCriticalSec")
    min_altitude_m: float = Field(15.0, ge=0.0, alias="minAllowedAltitudeM")
    max_altitude_m: float = Field(120.0, gt=0.0, alias="maxAllowedAltitudeM")
    nfz_safety_buffer_m: float = Field(10.0, ge=0.0, alias="nfzSafetyBufferM")

    model_config = {"populate_by_name": True}


class ObservedUAVStatePayload(BaseModel):
    uav_id: str = Field(..., alias="uav_id")
    flight_plan_id: Optional[str] = None
    is_unlinked_plan: Optional[bool] = False
    callsign: Optional[str] = None
    status: str = "ACTIVE"
    flight_mode: Optional[str] = None
    battery_pct: Optional[float] = None
    position: GeoPosition3D
    velocity: VelocityVector3D
    timestamp: str
    freshness: FreshnessStatus = "FRESH"
    confidence: DataConfidence = "HIGH"
    uav_type: UAVType = "MULTIROTOR"
    uav_profile: Optional[Dict[str, Any]] = None

    model_config = {"populate_by_name": True}

    @field_validator("uav_type", mode="before")
    @classmethod
    def normalize_uav_type(cls, value: Any) -> str:
        if isinstance(value, str):
            upper = value.strip().upper().replace("-", "_").replace(" ", "_")
            if upper in ("MULTIROTOR", "FIXED_WING", "VTOL", "HYBRID"):
                return upper
            if "HYBRID" in upper or "VTOL" in upper:
                return "VTOL"
            if "FIXED" in upper:
                return "FIXED_WING"
        return "MULTIROTOR"


class RestrictedZonePayload(BaseModel):
    zone_id: str
    name: str
    type: Literal["NO_FLY_ZONE", "RESTRICTED_ALTITUDE", "AIRPORT_BUFFER", "WEATHER_HAZARD"] = "NO_FLY_ZONE"
    min_altitude_m: float = 0.0
    max_altitude_m: float = 500.0
    polygon: List[List[float]]  # [[lon, lat], ...]
    active: bool = True


class TacticalFeedInput(BaseModel):
    feed_timestamp: str
    active_uav_states: Dict[str, ObservedUAVStatePayload]
    restricted_zones: Optional[List[RestrictedZonePayload]] = Field(default_factory=list)
    safety_config: Optional[SafetyConfigPayload] = None
    simulation_speed: Optional[float] = 1.0


class ConflictDetectionResult(BaseModel):
    conflict_id: str
    conflict_type: ConflictType = "UAV_UAV"
    uav_a_id: str
    uav_b_id: str  # For UAV_NFZ conflicts, stores zone_id for Khối 4 table compatibility
    zone_id: Optional[str] = None
    zone_name: Optional[str] = None
    encounter_geometry: EncounterGeometry = "UNKNOWN"
    severity: Literal["CRITICAL", "WARNING", "ADVISORY"]
    detected_at: str
    time_to_cpa_seconds: float
    time_to_los_seconds: Optional[float] = None
    los_duration_seconds: Optional[float] = None
    cpa_timestamp: str
    cpa_horizontal_distance_m: float
    cpa_vertical_distance_m: float
    cpa_3d_distance_m: float
    uav_a_position_at_cpa: GeoPosition3D
    uav_b_position_at_cpa: GeoPosition3D
    data_confidence: DataConfidence
    requires_altitude_alignment: bool = False
    description: str


class ResolutionAdjustment(BaseModel):
    action_type: Literal["ALTITUDE_CHANGE", "SPEED_CHANGE", "HEADING_CHANGE", "COMPOUND"]
    target_altitude_m: Optional[float] = None
    target_ground_speed_mps: Optional[float] = None
    target_heading_deg: Optional[float] = None
    altitude_delta_m: Optional[float] = None
    speed_delta_mps: Optional[float] = None
    heading_delta_deg: Optional[float] = None


class ProjectedTrajectoryPoint(BaseModel):
    time_offset_s: float
    timestamp: str
    latitude: float
    longitude: float
    altitude_m: float


class ConstraintCheckResult(BaseModel):
    resolves_primary_conflict: bool
    causes_secondary_conflict: bool
    breaches_restricted_zone: bool
    within_performance_envelope: bool
    within_plan_deviation_budget: bool
    data_freshness_adequate: bool
    within_altitude_bounds: bool = True
    is_feasible: bool
    rejection_reasons: List[str] = Field(default_factory=list)


class ResolutionOption(BaseModel):
    option_id: str
    conflict_id: str
    target_uav_id: str
    uav_type: UAVType
    solver_name: str = "rule_based"
    adjustment: ResolutionAdjustment
    projected_trajectory: List[ProjectedTrajectoryPoint]
    constraint_check: ConstraintCheckResult
    plan_deviation_score: float  # 0.0 to 1.0 (lower deviation = better)
    risk_reduction_score: float  # 0.0 to 1.0 (higher separation margin = better)
    score_breakdown: Dict[str, float] = Field(default_factory=dict)
    composite_rank_score: float
    selection_rationale: str
    status: Literal["FEASIBLE", "REJECTED_CONSTRAINT", "NO_FEASIBLE_SOLUTION"]


TacticalResolutionLifecycle = Literal[
    "DETECTED",
    "ANALYZING",
    "PROPOSED",
    "VALIDATED",
    "PENDING_APPROVAL",
    "APPROVED",
    "SENT",
    "ACCEPTED",
    "EXECUTING",
    "COMPLETED",
    "VERIFIED",
    "REJECTED",
    "INVALID",
    "TIMEOUT",
    "FAILED",
    "NO_FEASIBLE_SOLUTION",
]


class TacticalResolutionSession(BaseModel):
    session_id: str
    conflict: ConflictDetectionResult
    solver_used: str = "hybrid"
    lifecycle_state: TacticalResolutionLifecycle
    proposed_options: List[ResolutionOption]
    selected_option_id: Optional[str] = None
    approved_by: Optional[str] = None
    approval_timestamp: Optional[str] = None
    command_id: Optional[str] = None
    command_ack_status: Optional[str] = None
    command_execution_mode: Optional[str] = None
    command_details: Optional[str] = None
    verification_status: Optional[str] = None
    verification_details: Optional[str] = None
    created_at: str
    updated_at: str


class ConflictIncidentReport(BaseModel):
    report_id: str
    conflict_id: str
    conflict_type: ConflictType = "UAV_UAV"
    uav_ids: List[str]
    solver_used: str = "hybrid"
    detected_at: str
    resolved_at: Optional[str] = None
    cpa_projected_m: float
    actual_min_observed_distance_m: Optional[float] = None
    lifecycle_history: List[Dict[str, Any]]
    chosen_resolution: Optional[Dict[str, Any]] = None
    constraint_audit: Optional[Dict[str, Any]] = None
    final_outcome: str
    operator_notes: Optional[str] = None
    generated_at: str
