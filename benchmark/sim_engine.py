"""
Closed-Loop 3D Kinematic Tactical Simulation Engine (Phase 1 Benchmark & Phase 2 RL Foundation).

Simulates N concurrent UAVs in local Da Nang WGS84/ENU airspace at fixed dt (default 0.5s):
- Respects vehicle performance envelopes (turn rate, climb/descent rate, acceleration, stall speed).
- Supports wind drift perturbations and 3D Restricted Zones (NFZ).
- Applies tactical maneuvers issued by any ITacticalSolver, holds maneuver until clear, then resumes goal.
- Exposes clean reset() / step() semantics ready to wrap as a Gymnasium Env for Phase 2 RL training.
"""

from dataclasses import dataclass, field
import datetime
import math
import random
from typing import Dict, List, Optional, Tuple

from app.core.spatial_math import (
    angular_diff_deg,
    check_nfz_breach,
    geo_to_local_enu_m,
    haversine_distance_m,
    local_enu_to_geo,
    velocity_to_enu_mps,
)
from app.core.trajectory_predictor import STANDARD_PERFORMANCE_LIMITS
from app.models.schemas import (
    GeoPosition3D,
    ObservedUAVStatePayload,
    ResolutionAdjustment,
    RestrictedZonePayload,
    SafetyConfigPayload,
    UAVType,
    VelocityVector3D,
)


@dataclass
class SimUAVSpec:
    uav_id: str
    uav_type: UAVType
    start_lat: float
    start_lon: float
    start_alt_m: float
    goal_lat: float
    goal_lon: float
    goal_alt_m: float
    cruise_speed_mps: float
    start_delay_s: float = 0.0
    wind_east_mps: float = 0.0
    wind_north_mps: float = 0.0


@dataclass
class SimUAVRuntime:
    spec: SimUAVSpec
    lat: float
    lon: float
    alt_m: float
    speed_mps: float
    heading_deg: float
    v_z_mps: float = 0.0
    active: bool = True
    reached_goal: bool = False
    distance_flown_m: float = 0.0
    nominal_distance_m: float = 0.0
    # Tactical maneuver hold state
    active_maneuver: Optional[ResolutionAdjustment] = None
    maneuver_hold_remaining_s: float = 0.0


@dataclass
class ScenarioDefinition:
    scenario_id: str
    name: str
    description: str
    expected_conflict: bool
    uavs: List[SimUAVSpec]
    restricted_zones: List[RestrictedZonePayload] = field(default_factory=list)
    safety_config: Optional[SafetyConfigPayload] = None
    duration_s: float = 90.0
    dt_s: float = 0.5
    wind_noise_std_mps: float = 0.0
    position_noise_std_m: float = 0.0
    velocity_noise_std_mps: float = 0.0
    heading_noise_std_deg: float = 0.0
    telemetry_delay_steps: int = 0
    tier: str = "standard"  # "standard" | "stress" | "procedural"
    seed: int = 42


def _bearing_deg(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    de, dn = geo_to_local_enu_m(lat1, lon1, lat2, lon2)
    if math.hypot(de, dn) < 1e-4:
        return 0.0
    return (math.degrees(math.atan2(de, dn)) + 360.0) % 360.0


class ClosedLoopTacticalSim:
    """Deterministic closed-loop 3D multi-UAV simulator."""

    def __init__(self, scenario: ScenarioDefinition):
        self.scenario = scenario
        self.rng = random.Random(scenario.seed)
        self._obs_rng = random.Random(scenario.seed + 10_007)
        self.base_time = datetime.datetime(2026, 12, 17, 9, 0, 0, tzinfo=datetime.timezone.utc)
        self.sim_time_s: float = 0.0
        self.uavs: Dict[str, SimUAVRuntime] = {}
        self._obs_buffer: List[Dict[str, ObservedUAVStatePayload]] = []
        self.reset()

    def reset(self) -> Dict[str, ObservedUAVStatePayload]:
        self.rng = random.Random(self.scenario.seed)
        self._obs_rng = random.Random(self.scenario.seed + 10_007)
        self.sim_time_s = 0.0
        self.uavs = {}
        self._obs_buffer = []

        for spec in self.scenario.uavs:
            init_hdg = _bearing_deg(spec.start_lat, spec.start_lon, spec.goal_lat, spec.goal_lon)
            nom_dist = haversine_distance_m(spec.start_lat, spec.start_lon, spec.goal_lat, spec.goal_lon)
            self.uavs[spec.uav_id] = SimUAVRuntime(
                spec=spec,
                lat=spec.start_lat,
                lon=spec.start_lon,
                alt_m=spec.start_alt_m,
                speed_mps=spec.cruise_speed_mps,
                heading_deg=init_hdg,
                v_z_mps=0.0,
                active=(spec.start_delay_s <= 0.0),
                reached_goal=False,
                distance_flown_m=0.0,
                nominal_distance_m=max(1.0, nom_dist),
            )
        initial_obs = self._build_current_observation()
        self._obs_buffer.append(initial_obs)
        return self.get_observed_states()

    def apply_maneuver(self, uav_id: str, adjustment: ResolutionAdjustment, hold_duration_s: float = 14.0) -> bool:
        rt = self.uavs.get(uav_id)
        if rt is None or rt.reached_goal:
            return False
        rt.active_maneuver = adjustment
        rt.maneuver_hold_remaining_s = hold_duration_s
        return True

    def get_true_states(self) -> Dict[str, ObservedUAVStatePayload]:
        """Returns exact noiseless ground-truth physical states of active UAVs."""
        ts_iso = (self.base_time + datetime.timedelta(seconds=self.sim_time_s)).isoformat()
        obs: Dict[str, ObservedUAVStatePayload] = {}
        for uid, rt in self.uavs.items():
            if not rt.active or rt.reached_goal:
                continue
            obs[uid] = ObservedUAVStatePayload(
                uav_id=uid,
                flight_plan_id=f"PLAN-{self.scenario.scenario_id}-{uid}",
                callsign=uid,
                status="ACTIVE",
                flight_mode="TACTICAL_AVOID" if rt.active_maneuver else "AUTO_MISSION",
                position=GeoPosition3D(
                    latitude=rt.lat,
                    longitude=rt.lon,
                    altitude_m=round(rt.alt_m, 3),
                    altitude_reference="AGL",
                ),
                velocity=VelocityVector3D(
                    ground_speed_mps=round(rt.speed_mps, 3),
                    heading_deg=round(rt.heading_deg, 3),
                    vertical_speed_mps=round(rt.v_z_mps, 3),
                ),
                timestamp=ts_iso,
                freshness="FRESH",
                confidence="HIGH",
                uav_type=rt.spec.uav_type,
            )
        return obs

    def _build_current_observation(self) -> Dict[str, ObservedUAVStatePayload]:
        """Applies optional GPS/velocity/heading observation noise on top of ground truth."""
        true_states = self.get_true_states()
        pos_std = self.scenario.position_noise_std_m
        vel_std = self.scenario.velocity_noise_std_mps
        hdg_std = self.scenario.heading_noise_std_deg
        if pos_std <= 0.0 and vel_std <= 0.0 and hdg_std <= 0.0:
            return true_states

        noisy: Dict[str, ObservedUAVStatePayload] = {}
        for uid, st in true_states.items():
            lat, lon, alt = st.position.latitude, st.position.longitude, st.position.altitude_m
            if pos_std > 0.0:
                lat, lon = local_enu_to_geo(
                    lat,
                    lon,
                    self._obs_rng.gauss(0.0, pos_std),
                    self._obs_rng.gauss(0.0, pos_std),
                )
                alt = max(0.0, alt + self._obs_rng.gauss(0.0, pos_std * 0.4))

            spd = st.velocity.ground_speed_mps
            vz = st.velocity.vertical_speed_mps or 0.0
            hdg = st.velocity.heading_deg
            if vel_std > 0.0:
                spd = max(0.0, spd + self._obs_rng.gauss(0.0, vel_std))
                vz = vz + self._obs_rng.gauss(0.0, vel_std * 0.3)
            if hdg_std > 0.0:
                hdg = (hdg + self._obs_rng.gauss(0.0, hdg_std) + 360.0) % 360.0

            noisy[uid] = st.model_copy(
                update={
                    "position": GeoPosition3D(
                        latitude=lat,
                        longitude=lon,
                        altitude_m=round(alt, 3),
                        altitude_reference=st.position.altitude_reference,
                    ),
                    "velocity": VelocityVector3D(
                        ground_speed_mps=round(spd, 3),
                        heading_deg=round(hdg, 3),
                        vertical_speed_mps=round(vz, 3),
                    ),
                    "freshness": "DEGRADED" if self.scenario.telemetry_delay_steps >= 2 else "FRESH",
                    "confidence": "MEDIUM" if (pos_std >= 3.0 or vel_std >= 1.0) else "HIGH",
                }
            )
        return noisy

    def get_observed_states(self) -> Dict[str, ObservedUAVStatePayload]:
        """Returns observed telemetry (with configured delay & measurement noise)."""
        delay = max(0, int(self.scenario.telemetry_delay_steps))
        if not self._obs_buffer:
            return self.get_true_states()
        if delay <= 0 or len(self._obs_buffer) <= delay:
            return self._obs_buffer[-1] if delay <= 0 else self._obs_buffer[0]
        return self._obs_buffer[-1 - delay]

    def step(self) -> Tuple[Dict[str, ObservedUAVStatePayload], Dict[str, float]]:
        """Advances all UAVs by dt_s and returns (observed_states, step_safety_snapshot)."""
        dt = self.scenario.dt_s
        self.sim_time_s = round(self.sim_time_s + dt, 4)

        for rt in self.uavs.values():
            if not rt.active:
                if self.sim_time_s >= rt.spec.start_delay_s:
                    rt.active = True
                else:
                    continue
            if rt.reached_goal:
                continue

            limits = STANDARD_PERFORMANCE_LIMITS[rt.spec.uav_type]

            # Check goal arrival
            dist_to_goal = haversine_distance_m(rt.lat, rt.lon, rt.spec.goal_lat, rt.spec.goal_lon)
            if dist_to_goal < max(12.0, rt.speed_mps * dt * 1.5) and rt.maneuver_hold_remaining_s <= 0.0:
                rt.reached_goal = True
                rt.speed_mps = 0.0
                rt.v_z_mps = 0.0
                continue

            # Desired targets (either active tactical maneuver or nominal goal tracking)
            if rt.active_maneuver is not None and rt.maneuver_hold_remaining_s > 0.0:
                adj = rt.active_maneuver
                des_hdg = (
                    adj.target_heading_deg
                    if adj.target_heading_deg is not None
                    else rt.heading_deg
                )
                des_spd = (
                    adj.target_ground_speed_mps
                    if adj.target_ground_speed_mps is not None
                    else rt.spec.cruise_speed_mps
                )
                des_alt = (
                    adj.target_altitude_m
                    if adj.target_altitude_m is not None
                    else rt.alt_m
                )
                rt.maneuver_hold_remaining_s = max(0.0, rt.maneuver_hold_remaining_s - dt)
                if rt.maneuver_hold_remaining_s <= 0.0:
                    rt.active_maneuver = None
            else:
                des_hdg = _bearing_deg(rt.lat, rt.lon, rt.spec.goal_lat, rt.spec.goal_lon)
                des_spd = rt.spec.cruise_speed_mps
                des_alt = rt.spec.goal_alt_m

            # Bound heading change by max turn rate
            hdg_err = angular_diff_deg(des_hdg, rt.heading_deg)
            max_turn = limits.max_turn_rate_deg_s * dt
            rt.heading_deg = (rt.heading_deg + max(-max_turn, min(max_turn, hdg_err)) + 360.0) % 360.0

            # Bound speed change by acceleration limit (3 m/s^2) and vehicle speed envelope
            des_spd = max(limits.min_ground_speed_mps, min(limits.max_ground_speed_mps, des_spd))
            spd_err = des_spd - rt.speed_mps
            max_dv = 3.5 * dt
            rt.speed_mps = max(
                limits.min_ground_speed_mps,
                min(limits.max_ground_speed_mps, rt.speed_mps + max(-max_dv, min(max_dv, spd_err))),
            )

            # Bound altitude rate by climb/descent envelope
            alt_err = des_alt - rt.alt_m
            if alt_err >= 0.0:
                vz = min(limits.max_climb_rate_mps * 0.85, alt_err / max(dt, 1.0))
            else:
                vz = max(-limits.max_descent_rate_mps * 0.85, alt_err / max(dt, 1.0))
            rt.v_z_mps = vz
            rt.alt_m = max(0.0, rt.alt_m + vz * dt)

            # Integrate ENU position + optional wind
            ve, vn = velocity_to_enu_mps(rt.speed_mps, rt.heading_deg)
            wind_e = rt.spec.wind_east_mps
            wind_n = rt.spec.wind_north_mps
            if self.scenario.wind_noise_std_mps > 0.0:
                wind_e += self.rng.gauss(0.0, self.scenario.wind_noise_std_mps)
                wind_n += self.rng.gauss(0.0, self.scenario.wind_noise_std_mps)

            de = (ve + wind_e) * dt
            dn = (vn + wind_n) * dt
            rt.lat, rt.lon = local_enu_to_geo(rt.lat, rt.lon, de, dn)
            rt.distance_flown_m += math.hypot(de, dn)

        # Compute instantaneous physical separation & NFZ audit
        cfg = self.scenario.safety_config or SafetyConfigPayload()
        active_list = [rt for rt in self.uavs.values() if rt.active and not rt.reached_goal]

        min_h = float("inf")
        min_v = float("inf")
        min_norm = float("inf")
        los_now = 0
        nfz_breach_now = 0

        for i in range(len(active_list)):
            a = active_list[i]
            if self.scenario.restricted_zones:
                if check_nfz_breach(a.lat, a.lon, a.alt_m, self.scenario.restricted_zones, horizontal_buffer_m=0.0):
                    nfz_breach_now += 1
            for j in range(i + 1, len(active_list)):
                b = active_list[j]
                dh = haversine_distance_m(a.lat, a.lon, b.lat, b.lon)
                dv = abs(a.alt_m - b.alt_m)
                norm = max(dh / cfg.horizontal_separation_m, dv / cfg.vertical_separation_m)
                if dh < min_h:
                    min_h = dh
                if dv < min_v:
                    min_v = dv
                if norm < min_norm:
                    min_norm = norm
                if dh < cfg.horizontal_separation_m and dv < cfg.vertical_separation_m:
                    los_now += 1

        snapshot = {
            "min_h_m": min_h,
            "min_v_m": min_v,
            "min_norm": min_norm,
            "los_pairs": float(los_now),
            "nfz_breaches": float(nfz_breach_now),
            "active_uavs": float(len(active_list)),
        }
        self._obs_buffer.append(self._build_current_observation())
        max_keep = max(4, int(self.scenario.telemetry_delay_steps) + 3)
        if len(self._obs_buffer) > max_keep:
            self._obs_buffer = self._obs_buffer[-max_keep:]
        return self.get_observed_states(), snapshot
