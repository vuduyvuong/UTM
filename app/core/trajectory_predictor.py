"""
Kinematic Trajectory Prediction & Lightweight Velocity Smoothing Filter.

Provides:
- Standardized UAV kinematic performance envelopes (MULTIROTOR, FIXED_WING, VTOL, HYBRID).
- Stateful exponential / alpha-beta velocity tracker to damp noisy live telemetry.
- Smooth maneuver trajectory projection respecting realistic altitude transition rates.
"""

from dataclasses import dataclass
import datetime
import math
from typing import Dict, List, Optional

from app.core.spatial_math import (
    angular_diff_deg,
    enu_to_speed_heading,
    local_enu_to_geo,
    velocity_to_enu_mps,
)
from app.models.schemas import (
    ObservedUAVStatePayload,
    ProjectedTrajectoryPoint,
    ResolutionAdjustment,
    UAVPerformanceLimits,
    UAVType,
    VelocityVector3D,
)

STANDARD_PERFORMANCE_LIMITS: Dict[UAVType, UAVPerformanceLimits] = {
    "MULTIROTOR": UAVPerformanceLimits(
        uav_type="MULTIROTOR",
        max_ground_speed_mps=23.0,
        min_ground_speed_mps=0.0,
        max_climb_rate_mps=6.0,
        max_descent_rate_mps=5.0,
        max_turn_rate_deg_s=90.0,
        mtow_kg=9.2,
    ),
    "FIXED_WING": UAVPerformanceLimits(
        uav_type="FIXED_WING",
        max_ground_speed_mps=34.0,
        min_ground_speed_mps=12.0,  # Stall speed threshold
        max_climb_rate_mps=8.0,
        max_descent_rate_mps=6.0,
        max_turn_rate_deg_s=35.0,
        mtow_kg=18.5,
    ),
    "VTOL": UAVPerformanceLimits(
        uav_type="VTOL",
        max_ground_speed_mps=30.0,
        min_ground_speed_mps=0.0,
        max_climb_rate_mps=6.5,
        max_descent_rate_mps=5.5,
        max_turn_rate_deg_s=45.0,
        mtow_kg=15.0,
    ),
    "HYBRID": UAVPerformanceLimits(
        uav_type="HYBRID",
        max_ground_speed_mps=30.0,
        min_ground_speed_mps=0.0,
        max_climb_rate_mps=6.5,
        max_descent_rate_mps=5.5,
        max_turn_rate_deg_s=45.0,
        mtow_kg=15.0,
    ),
}


@dataclass
class _FilteredTrack:
    last_timestamp_s: float
    v_east: float
    v_north: float
    v_z: float
    turn_rate_deg_s: float
    last_heading_deg: float


class KinematicStateTracker:
    """
    Lightweight per-UAV EMA/Alpha-Beta kinematic filter.
    Reduces velocity jitter on live telemetry while preserving instant response on maneuvers.
    """

    def __init__(self, alpha_vel: float = 0.65, max_gap_s: float = 5.0):
        self.alpha_vel = alpha_vel
        self.max_gap_s = max_gap_s
        self._tracks: Dict[str, _FilteredTrack] = {}

    def reset(self) -> None:
        self._tracks.clear()

    @staticmethod
    def _parse_ts(ts_str: str) -> float:
        try:
            dt = datetime.datetime.fromisoformat(ts_str.replace("Z", "+00:00"))
            return dt.timestamp()
        except Exception:
            return datetime.datetime.now(datetime.timezone.utc).timestamp()

    def filter_states(
        self, uav_states: Dict[str, ObservedUAVStatePayload]
    ) -> Dict[str, ObservedUAVStatePayload]:
        """Returns smoothed shallow copies of UAV states without mutating caller payloads."""
        filtered: Dict[str, ObservedUAVStatePayload] = {}
        for uid, uav in uav_states.items():
            ts = self._parse_ts(uav.timestamp)
            ve, vn = velocity_to_enu_mps(uav.velocity.ground_speed_mps, uav.velocity.heading_deg)
            vz = uav.velocity.vertical_speed_mps if uav.velocity.vertical_speed_mps is not None else 0.0

            prev = self._tracks.get(uid)
            if prev is None or (ts - prev.last_timestamp_s) <= 0.0 or (ts - prev.last_timestamp_s) > self.max_gap_s:
                self._tracks[uid] = _FilteredTrack(
                    last_timestamp_s=ts,
                    v_east=ve,
                    v_north=vn,
                    v_z=vz,
                    turn_rate_deg_s=0.0,
                    last_heading_deg=uav.velocity.heading_deg,
                )
                filtered[uid] = uav
                continue

            dt = ts - prev.last_timestamp_s
            a = self.alpha_vel
            new_ve = a * ve + (1.0 - a) * prev.v_east
            new_vn = a * vn + (1.0 - a) * prev.v_north
            new_vz = a * vz + (1.0 - a) * prev.v_z
            raw_turn = angular_diff_deg(uav.velocity.heading_deg, prev.last_heading_deg) / max(0.05, dt)
            new_turn = a * raw_turn + (1.0 - a) * prev.turn_rate_deg_s

            self._tracks[uid] = _FilteredTrack(
                last_timestamp_s=ts,
                v_east=new_ve,
                v_north=new_vn,
                v_z=new_vz,
                turn_rate_deg_s=new_turn,
                last_heading_deg=uav.velocity.heading_deg,
            )

            spd, hdg = enu_to_speed_heading(new_ve, new_vn)
            if spd < 1e-4:
                hdg = uav.velocity.heading_deg

            filtered_vel = VelocityVector3D(
                ground_speed_mps=round(spd, 3),
                heading_deg=round(hdg, 3),
                vertical_speed_mps=round(new_vz, 3) if uav.velocity.vertical_speed_mps is not None else None,
            )
            filtered[uid] = uav.model_copy(update={"velocity": filtered_vel})

        return filtered


class TrajectoryPredictor:
    @staticmethod
    def get_limits(uav: ObservedUAVStatePayload) -> UAVPerformanceLimits:
        base = STANDARD_PERFORMANCE_LIMITS.get(uav.uav_type, STANDARD_PERFORMANCE_LIMITS["MULTIROTOR"])
        profile = uav.uav_profile
        if not isinstance(profile, dict):
            return base
        return UAVPerformanceLimits(
            uav_type=base.uav_type,
            max_ground_speed_mps=float(
                profile.get("max_speed_mps") or profile.get("maxSpeedMps") or base.max_ground_speed_mps
            ),
            min_ground_speed_mps=float(
                profile.get("min_speed_mps") if profile.get("min_speed_mps") is not None else base.min_ground_speed_mps
            ),
            max_climb_rate_mps=float(
                profile.get("max_climb_rate_mps") or profile.get("maxClimbRateMps") or base.max_climb_rate_mps
            ),
            max_descent_rate_mps=float(
                profile.get("max_descent_rate_mps") or profile.get("maxDescentRateMps") or base.max_descent_rate_mps
            ),
            max_turn_rate_deg_s=float(
                profile.get("max_turn_rate_deg_s") or base.max_turn_rate_deg_s
            ),
            mtow_kg=float(profile.get("mtow_kg") or profile.get("maxTakeoffWeightKg") or base.mtow_kg),
        )

    @staticmethod
    def _parse_base_time(timestamp: str) -> datetime.datetime:
        try:
            return datetime.datetime.fromisoformat(timestamp.replace("Z", "+00:00"))
        except Exception:
            return datetime.datetime.now(datetime.timezone.utc)

    @classmethod
    def predict_linear_trajectory(
        cls,
        uav: ObservedUAVStatePayload,
        lookahead_seconds: float = 60.0,
        step_seconds: float = 2.0,
    ) -> List[ProjectedTrajectoryPoint]:
        """Projects dead-reckoning 3D trajectory over [0, lookahead_seconds]."""
        trajectory: List[ProjectedTrajectoryPoint] = []
        base_time = cls._parse_base_time(uav.timestamp)

        ref_lat = uav.position.latitude
        ref_lon = uav.position.longitude
        alt_m = uav.position.altitude_m

        vx, vy = velocity_to_enu_mps(uav.velocity.ground_speed_mps, uav.velocity.heading_deg)
        vz = uav.velocity.vertical_speed_mps if uav.velocity.vertical_speed_mps is not None else 0.0

        t = 0.0
        while t <= lookahead_seconds + 1e-6:
            curr_lat, curr_lon = local_enu_to_geo(ref_lat, ref_lon, vx * t, vy * t)
            curr_alt = max(0.0, alt_m + vz * t)
            pt_time = base_time + datetime.timedelta(seconds=t)
            trajectory.append(
                ProjectedTrajectoryPoint(
                    time_offset_s=round(t, 2),
                    timestamp=pt_time.isoformat(),
                    latitude=curr_lat,
                    longitude=curr_lon,
                    altitude_m=round(curr_alt, 2),
                )
            )
            t += step_seconds

        return trajectory

    @classmethod
    def project_maneuver_trajectory(
        cls,
        uav: ObservedUAVStatePayload,
        adj: ResolutionAdjustment,
        duration_s: float = 60.0,
        step_s: float = 2.0,
        min_altitude_m: float = 0.0,
        max_altitude_m: Optional[float] = None,
    ) -> List[ProjectedTrajectoryPoint]:
        """
        Projects 3D trajectory under a proposed tactical adjustment, respecting realistic
        climb/descent transition rates and finite turn transition time.
        """
        trajectory: List[ProjectedTrajectoryPoint] = []
        base_time = cls._parse_base_time(uav.timestamp)
        limits = cls.get_limits(uav)

        ref_lat = uav.position.latitude
        ref_lon = uav.position.longitude
        start_alt = uav.position.altitude_m
        has_explicit_alt = adj.target_altitude_m is not None
        target_alt = adj.target_altitude_m if has_explicit_alt else start_alt
        alt_delta = target_alt - start_alt
        raw_vz = uav.velocity.vertical_speed_mps if uav.velocity.vertical_speed_mps is not None else 0.0
        inherited_vz = (raw_vz if abs(raw_vz) >= 1.0 else 0.0) if not has_explicit_alt else 0.0

        # Realistic altitude transition time bounded by climb/descent envelope
        if alt_delta > 0.0:
            climb_rate = max(1.0, min(limits.max_climb_rate_mps * 0.75, 4.0))
            alt_transition_s = max(2.0, abs(alt_delta) / climb_rate)
        elif alt_delta < 0.0:
            descent_rate = max(1.0, min(limits.max_descent_rate_mps * 0.75, 3.5))
            alt_transition_s = max(2.0, abs(alt_delta) / descent_rate)
        else:
            alt_transition_s = 0.0

        start_speed = uav.velocity.ground_speed_mps
        target_speed = (
            adj.target_ground_speed_mps if adj.target_ground_speed_mps is not None else start_speed
        )
        start_hdg = uav.velocity.heading_deg
        target_hdg = adj.target_heading_deg if adj.target_heading_deg is not None else start_hdg
        hdg_diff = angular_diff_deg(target_hdg, start_hdg)
        turn_transition_s = max(0.0, abs(hdg_diff) / max(15.0, limits.max_turn_rate_deg_s * 0.7))

        # Integrate step-by-step in ENU for smooth curved turn + climb visualization
        e_m, n_m = 0.0, 0.0
        sub_dt = 0.5
        sim_t = 0.0
        next_emit = 0.0

        while sim_t <= duration_s + 1e-6:
            if sim_t >= next_emit - 1e-6:
                curr_lat, curr_lon = local_enu_to_geo(ref_lat, ref_lon, e_m, n_m)
                if has_explicit_alt:
                    if alt_transition_s > 0.0 and sim_t < alt_transition_s:
                        curr_alt = start_alt + alt_delta * (sim_t / alt_transition_s)
                    else:
                        curr_alt = target_alt
                else:
                    curr_alt = start_alt + inherited_vz * sim_t
                    if max_altitude_m is not None and curr_alt > max_altitude_m:
                        curr_alt = max_altitude_m
                    if curr_alt < min_altitude_m:
                        curr_alt = min_altitude_m
                pt_time = base_time + datetime.timedelta(seconds=sim_t)
                trajectory.append(
                    ProjectedTrajectoryPoint(
                        time_offset_s=round(sim_t, 2),
                        timestamp=pt_time.isoformat(),
                        latitude=curr_lat,
                        longitude=curr_lon,
                        altitude_m=round(max(0.0, curr_alt), 2),
                    )
                )
                next_emit += step_s

            # Advance kinematics by sub_dt
            if turn_transition_s > 1e-3 and sim_t < turn_transition_s:
                curr_hdg = (start_hdg + hdg_diff * (sim_t / turn_transition_s)) % 360.0
            else:
                curr_hdg = target_hdg

            speed_ratio = min(1.0, sim_t / 3.0)
            curr_speed = start_speed + (target_speed - start_speed) * speed_ratio
            ve, vn = velocity_to_enu_mps(curr_speed, curr_hdg)
            e_m += ve * sub_dt
            n_m += vn * sub_dt
            sim_t += sub_dt

        return trajectory
