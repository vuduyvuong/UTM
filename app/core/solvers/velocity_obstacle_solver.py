"""
Deterministic Solver 2: 3D Geometric Velocity Obstacle (3D-VO / RVO-style) Solver.

Mathematical formulation:
For target UAV i with preferred velocity v_pref and every neighboring UAV j in the airspace:
    VO_{i|j}^{tau} = { v in R^3 : exists t in [0, tau] s.t. ||(p_i - p_j) + (v - v_j)*t||_h < R_h_eff
                                  AND |(z_i - z_j) + (v_z - v_zj)*t| < R_v_eff }

The solver searches the kinematically admissible 3D velocity space outside U_j VO_{i|j}^{tau}
(and clear of active NFZ polygons), minimizing the L2 velocity perturbation:
    J(v) = ||v_xy - v_xy_pref||_2 + lambda_z * |delta_z|

Every selected optimal velocity vector is translated back into a standard tactical
ResolutionAdjustment and independently audited by the SafetyShield.

Performance (exact-result optimizations, no change to the selected maneuvers):
  1. Candidates are scored FIRST (cost does not depend on collision checks) and sorted by cost.
     Only the cheapest collision-free candidate per action type is kept, so evaluation stops
     as soon as one is found for each action type (instead of testing all ~300 candidates).
  2. Far-neighbor culling: a neighbor that can never come within the horizontal threshold during
     the look-ahead window (given the max candidate speed) is skipped entirely.
  3. Nearest-threat-first ordering with move-to-front: the neighbor that rejected the previous
     candidate is tested first, so most rejected candidates exit after 1-2 CPA evaluations.
  4. NFZ culling: zones out of reach (distance or altitude band) are dropped once per target and a
     cheap bounding-box pre-check guards the expensive polygon-distance test.
"""

import math
from typing import Dict, List, Optional, Tuple

from app.core.safety_shield import SafetyShield
from app.core.solvers.base import ITacticalSolver, compute_deterministic_score
from app.core.spatial_math import (
    angular_diff_deg,
    calculate_cylindrical_cpa,
    check_nfz_breach,
    enu_to_speed_heading,
    geo_to_local_enu_m,
    local_enu_to_geo,
    point_to_polygon_distance_m,
    velocity_to_enu_mps,
)
from app.core.trajectory_predictor import TrajectoryPredictor
from app.models.schemas import (
    ConflictDetectionResult,
    GeoPosition3D,
    ObservedUAVStatePayload,
    ResolutionAdjustment,
    ResolutionOption,
    RestrictedZonePayload,
    SafetyConfigPayload,
    VelocityVector3D,
)

# Safety slack (metres) added to geometric culling bounds: covers the small difference between
# the local ENU origins used by culling and by calculate_cylindrical_cpa (mid-point of the pair).
_CULL_SLACK_M = 10.0
_NFZ_SAMPLE_START_S = 1.5
_NFZ_SAMPLE_STEP_S = 2.5
_NFZ_ALT_RAMP_S = 8.0
_METERS_PER_DEG_LAT = 111_320.0


class _ZoneInfo:
    """Pre-computed NFZ data for one target UAV (bbox in degrees inflated by the check margin)."""

    __slots__ = ("zone", "lon_min", "lon_max", "lat_min", "lat_max")

    def __init__(self, zone: RestrictedZonePayload, margin_m: float):
        lons = [p[0] for p in zone.polygon]
        lats = [p[1] for p in zone.polygon]
        mid_lat = (min(lats) + max(lats)) / 2.0
        lat_pad = (margin_m * 1.2 + 5.0) / _METERS_PER_DEG_LAT
        lon_pad = lat_pad / max(0.05, math.cos(math.radians(mid_lat)))
        self.zone = zone
        self.lon_min = min(lons) - lon_pad
        self.lon_max = max(lons) + lon_pad
        self.lat_min = min(lats) - lat_pad
        self.lat_max = max(lats) + lat_pad


class VelocityObstacle3DSolver(ITacticalSolver):
    name = "velocity_obstacle"
    description = "Thuật toán hình học nón vận tốc 3D (3D Velocity Obstacle) tối thiểu hóa độ lệch vector vận tốc"

    def __init__(self, safety_margin_scale: float = 1.15, vertical_cost_weight: float = 0.25):
        self.safety_margin_scale = safety_margin_scale
        self.vertical_cost_weight = vertical_cost_weight

    # ------------------------------------------------------------------ pruning helpers
    @staticmethod
    def _cull_neighbors(
        target: ObservedUAVStatePayload,
        uav_states: Dict[str, ObservedUAVStatePayload],
        h_eff: float,
        lookahead_s: float,
        max_cand_speed: float,
    ) -> List[ObservedUAVStatePayload]:
        """
        Keeps only neighbors that can possibly enter the horizontal protection radius during the
        look-ahead window for ANY candidate speed <= max_cand_speed. Nearest first.
        """
        kept: List[Tuple[float, ObservedUAVStatePayload]] = []
        t_lat = target.position.latitude
        t_lon = target.position.longitude
        for uid, other in uav_states.items():
            if uid == target.uav_id or other.freshness in ("LOST", "INVALID"):
                continue
            ox, oy = geo_to_local_enu_m(t_lat, t_lon, other.position.latitude, other.position.longitude)
            d0 = math.hypot(ox, oy)
            closing = max_cand_speed + other.velocity.ground_speed_mps
            if d0 - closing * lookahead_s > h_eff + _CULL_SLACK_M + 0.02 * d0:
                continue  # can never get within h_eff -> no cylindrical conflict possible
            kept.append((d0, other))
        kept.sort(key=lambda pair: pair[0])
        return [pair[1] for pair in kept]

    @staticmethod
    def _cull_zones(
        target: ObservedUAVStatePayload,
        restricted_zones: Optional[List[RestrictedZonePayload]],
        reach_m: float,
        margin_m: float,
        alt_lo: float,
        alt_hi: float,
    ) -> List[_ZoneInfo]:
        """Keeps only zones reachable (horizontally and in altitude band) from the target UAV."""
        if not restricted_zones:
            return []
        infos: List[_ZoneInfo] = []
        for zone in restricted_zones:
            if not zone.active or len(zone.polygon) < 3:
                continue
            if zone.max_altitude_m < alt_lo or zone.min_altitude_m > alt_hi:
                continue
            dist = point_to_polygon_distance_m(target.position.latitude, target.position.longitude, zone.polygon)
            if dist > reach_m + margin_m + _CULL_SLACK_M:
                continue
            infos.append(_ZoneInfo(zone, margin_m))
        return infos

    # ------------------------------------------------------------------ collision test
    def _collision_free(
        self,
        target: ObservedUAVStatePayload,
        cand_speed: float,
        cand_hdg: float,
        cand_target_alt: float,
        neighbors: List[ObservedUAVStatePayload],
        zone_infos: List[_ZoneInfo],
        h_eff: float,
        v_eff: float,
        lookahead_s: float,
        nfz_buf: float,
    ) -> bool:
        cand_pos = GeoPosition3D(
            latitude=target.position.latitude,
            longitude=target.position.longitude,
            altitude_m=cand_target_alt,
            altitude_reference=target.position.altitude_reference,
        )
        cand_vel = VelocityVector3D(
            ground_speed_mps=cand_speed,
            heading_deg=cand_hdg,
            vertical_speed_mps=0.0,
        )

        # 1. Neighbor velocity obstacles (nearest first; rejecting neighbor moves to the front)
        for idx, other in enumerate(neighbors):
            res = calculate_cylindrical_cpa(
                pos_a=cand_pos,
                vel_a=cand_vel,
                pos_b=other.position,
                vel_b=other.velocity,
                horizontal_threshold_m=h_eff,
                vertical_threshold_m=v_eff,
                max_lookahead_seconds=lookahead_s,
            )
            if res.has_cylindrical_conflict:
                if idx > 0:
                    neighbors.insert(0, neighbors.pop(idx))
                return False

        # 2. Ray-sampling against reachable NFZ polygons with geometric clearance margin
        if zone_infos:
            ve, vn = velocity_to_enu_mps(cand_speed, cand_hdg)
            start_alt = target.position.altitude_m
            nfz_margin = max(25.0, nfz_buf * 2.0)
            t_lat0 = target.position.latitude
            t_lon0 = target.position.longitude
            t = _NFZ_SAMPLE_START_S
            while t <= lookahead_s + 1e-6:
                lat, lon = local_enu_to_geo(t_lat0, t_lon0, ve * t, vn * t)
                alt = start_alt + (cand_target_alt - start_alt) * min(1.0, t / _NFZ_ALT_RAMP_S)
                for info in zone_infos:
                    if lon < info.lon_min or lon > info.lon_max or lat < info.lat_min or lat > info.lat_max:
                        continue
                    if check_nfz_breach(lat, lon, alt, [info.zone], horizontal_buffer_m=nfz_margin) is not None:
                        return False
                t += _NFZ_SAMPLE_STEP_S

        return True

    def _is_velocity_collision_free(
        self,
        target: ObservedUAVStatePayload,
        cand_speed: float,
        cand_hdg: float,
        cand_target_alt: float,
        uav_states: Dict[str, ObservedUAVStatePayload],
        restricted_zones: Optional[List[RestrictedZonePayload]],
        h_eff: float,
        v_eff: float,
        lookahead_s: float,
        nfz_buf: float,
    ) -> bool:
        """Tests whether candidate (speed, heading, target_alt) lies outside all 3D Velocity Obstacles."""
        neighbors = [
            other
            for uid, other in uav_states.items()
            if uid != target.uav_id and other.freshness not in ("LOST", "INVALID")
        ]
        nfz_margin = max(25.0, nfz_buf * 2.0)
        zone_infos = [_ZoneInfo(z, nfz_margin) for z in (restricted_zones or []) if z.active and len(z.polygon) >= 3]
        return self._collision_free(
            target, cand_speed, cand_hdg, cand_target_alt,
            neighbors, zone_infos, h_eff, v_eff, lookahead_s, nfz_buf,
        )

    # ------------------------------------------------------------------ maneuver search
    def _search_vo_maneuvers(
        self,
        target: ObservedUAVStatePayload,
        uav_states: Dict[str, ObservedUAVStatePayload],
        restricted_zones: Optional[List[RestrictedZonePayload]],
        h_eff: float,
        v_eff: float,
        min_alt: float,
        max_alt: float,
        lookahead_s: float,
        nfz_buf: float,
    ) -> List[ResolutionAdjustment]:
        """
        Searches admissible 3D velocity space outside VO cones and picks the minimum-effort
        representative maneuver per axis (horizontal, vertical, speed, compound).
        """
        limits = TrajectoryPredictor.get_limits(target)
        pref_spd = target.velocity.ground_speed_mps
        pref_hdg = target.velocity.heading_deg
        pref_alt = target.position.altitude_m
        pref_ve, pref_vn = velocity_to_enu_mps(pref_spd, pref_hdg)

        # Kinematic turn cap (3s tactical turn budget)
        max_hdg_delta = min(110.0, limits.max_turn_rate_deg_s * 3.0)
        hdg_grid = [
            d for d in (-90.0, -70.0, -50.0, -35.0, -25.0, -15.0, 0.0, 15.0, 25.0, 35.0, 50.0, 70.0, 90.0)
            if abs(d) <= max_hdg_delta + 1e-6
        ]

        raw_speeds = [
            pref_spd,
            max(limits.min_ground_speed_mps, pref_spd - 6.0),
            max(limits.min_ground_speed_mps, pref_spd - 3.0),
            min(limits.max_ground_speed_mps, pref_spd + 4.0),
        ]
        # Deduplicate speed samples
        speed_grid: List[float] = []
        for s in raw_speeds:
            if limits.min_ground_speed_mps <= s <= limits.max_ground_speed_mps:
                if all(abs(s - existing) > 0.4 for existing in speed_grid):
                    speed_grid.append(round(s, 2))

        alt_grid: List[float] = [0.0]
        for dz in (-25.0, -20.0, 20.0, 25.0, 35.0):
            cand_alt = pref_alt + dz
            if cand_alt >= min_alt and (dz < 0.0 or cand_alt <= max_alt):
                alt_grid.append(dz)

        # ---- 1. Score every candidate first (cost does not depend on collision checks)
        candidates: List[Tuple[float, int, str, float, float, float, float, float, float]] = []
        order = 0
        for dz in alt_grid:
            cand_alt = round(pref_alt + dz, 2)
            for d_hdg in hdg_grid:
                cand_hdg = round((pref_hdg + d_hdg + 360.0) % 360.0, 2)
                for cand_spd in speed_grid:
                    d_spd = round(cand_spd - pref_spd, 2)
                    if abs(dz) < 0.1 and abs(d_hdg) < 0.1 and abs(d_spd) < 0.1:
                        continue  # Skip no-op

                    changed_axes = (abs(dz) > 0.1) + (abs(d_hdg) > 0.1) + (abs(d_spd) > 0.1)
                    if changed_axes > 1:
                        action_type = "COMPOUND"
                    elif abs(dz) > 0.1:
                        action_type = "ALTITUDE_CHANGE"
                    elif abs(d_hdg) > 0.1:
                        action_type = "HEADING_CHANGE"
                    else:
                        action_type = "SPEED_CHANGE"

                    ve, vn = velocity_to_enu_mps(cand_spd, cand_hdg)
                    vel_dev = math.hypot(ve - pref_ve, vn - pref_vn)
                    # Slight right-turn tie-breaker consistent with aviation convention
                    right_bias = -0.15 if d_hdg > 0.0 else 0.0
                    cost = vel_dev + self.vertical_cost_weight * abs(dz) + right_bias
                    candidates.append((cost, order, action_type, dz, d_hdg, d_spd, cand_alt, cand_hdg, cand_spd))
                    order += 1

        if not candidates:
            return []

        # Stable by (cost, original iteration order) -> identical tie-breaking as exhaustive search
        candidates.sort(key=lambda c: (c[0], c[1]))
        pending_types = {c[2] for c in candidates}

        # ---- 2. Once-per-target culling of far neighbors and unreachable NFZ zones
        max_cand_speed = max(speed_grid) if speed_grid else pref_spd
        neighbors = self._cull_neighbors(target, uav_states, h_eff, lookahead_s, max_cand_speed)
        nfz_margin = max(25.0, nfz_buf * 2.0)
        alt_lo = pref_alt + min(alt_grid)
        alt_hi = pref_alt + max(alt_grid)
        zone_infos = self._cull_zones(
            target,
            restricted_zones,
            reach_m=max_cand_speed * lookahead_s,
            margin_m=nfz_margin,
            alt_lo=alt_lo,
            alt_hi=alt_hi,
        )

        # ---- 3. Lazy evaluation: cheapest collision-free candidate per action type
        best_by_action: Dict[str, Tuple[float, ResolutionAdjustment]] = {}
        for cost, _order, action_type, dz, d_hdg, d_spd, cand_alt, cand_hdg, cand_spd in candidates:
            if action_type in best_by_action:
                continue
            if not self._collision_free(
                target=target,
                cand_speed=cand_spd,
                cand_hdg=cand_hdg,
                cand_target_alt=cand_alt,
                neighbors=neighbors,
                zone_infos=zone_infos,
                h_eff=h_eff,
                v_eff=v_eff,
                lookahead_s=lookahead_s,
                nfz_buf=nfz_buf,
            ):
                continue

            best_by_action[action_type] = (
                cost,
                ResolutionAdjustment(
                    action_type=action_type,  # type: ignore[arg-type]
                    target_altitude_m=cand_alt if abs(dz) > 0.1 else None,
                    altitude_delta_m=dz if abs(dz) > 0.1 else None,
                    target_heading_deg=cand_hdg if abs(d_hdg) > 0.1 else None,
                    heading_delta_deg=d_hdg if abs(d_hdg) > 0.1 else None,
                    target_ground_speed_mps=cand_spd if abs(d_spd) > 0.1 else None,
                    speed_delta_mps=d_spd if abs(d_spd) > 0.1 else None,
                ),
            )
            if len(best_by_action) == len(pending_types):
                break

        return [pair[1] for pair in sorted(best_by_action.values(), key=lambda x: x[0])]

    def solve(
        self,
        conflict: ConflictDetectionResult,
        uav_states: Dict[str, ObservedUAVStatePayload],
        restricted_zones: Optional[List[RestrictedZonePayload]] = None,
        safety_config: Optional[SafetyConfigPayload] = None,
        shield: Optional[SafetyShield] = None,
    ) -> List[ResolutionOption]:
        active_shield = shield or SafetyShield()
        h_sep = safety_config.horizontal_separation_m if safety_config else active_shield.min_h_sep
        v_sep = safety_config.vertical_separation_m if safety_config else active_shield.min_v_sep
        min_alt = safety_config.min_altitude_m if safety_config else active_shield.min_alt_m
        max_alt = safety_config.max_altitude_m if safety_config else active_shield.max_alt_m
        lookahead_s = safety_config.lookahead_window_s if safety_config else active_shield.lookahead_s
        nfz_buf = safety_config.nfz_safety_buffer_m if safety_config else active_shield.nfz_buffer_m

        h_eff = h_sep * self.safety_margin_scale
        v_eff = v_sep * self.safety_margin_scale

        uav_a = uav_states.get(conflict.uav_a_id)
        uav_b = None if conflict.conflict_type == "UAV_NFZ" else uav_states.get(conflict.uav_b_id)
        targets = [u for u in (uav_a, uav_b) if u is not None]

        options: List[ResolutionOption] = []
        opt_idx = 1

        for target in targets:
            vo_adjustments = self._search_vo_maneuvers(
                target=target,
                uav_states=uav_states,
                restricted_zones=restricted_zones,
                h_eff=h_eff,
                v_eff=v_eff,
                min_alt=min_alt,
                max_alt=max_alt,
                lookahead_s=lookahead_s,
                nfz_buf=nfz_buf,
            )

            for adj in vo_adjustments:
                traj = TrajectoryPredictor.project_maneuver_trajectory(
                    target,
                    adj,
                    duration_s=lookahead_s,
                    step_s=2.0,
                    min_altitude_m=min_alt,
                    max_altitude_m=max_alt,
                )
                val = active_shield.validate(
                    target_uav=target,
                    other_uav_states=uav_states,
                    conflict=conflict,
                    adjustment=adj,
                    projected_trajectory=traj,
                    restricted_zones=restricted_zones,
                    safety_config=safety_config,
                )
                score, dev_score, risk_score, breakdown, rationale = compute_deterministic_score(
                    uav_type=target.uav_type,
                    adjustment=adj,
                    validation=val,
                    solver_tag="3D-VO",
                )
                options.append(
                    ResolutionOption(
                        option_id=f"OPT-VO-{conflict.conflict_id}-{opt_idx:02d}",
                        conflict_id=conflict.conflict_id,
                        target_uav_id=target.uav_id,
                        uav_type=target.uav_type,
                        solver_name=self.name,
                        adjustment=adj,
                        projected_trajectory=traj,
                        constraint_check=val.constraint_check,
                        plan_deviation_score=dev_score,
                        risk_reduction_score=risk_score,
                        score_breakdown=breakdown,
                        composite_rank_score=score,
                        selection_rationale=rationale,
                        status="FEASIBLE" if val.constraint_check.is_feasible else "REJECTED_CONSTRAINT",
                    )
                )
                opt_idx += 1

        options.sort(
            key=lambda o: (1 if o.constraint_check.is_feasible else 0, o.composite_rank_score),
            reverse=True,
        )
        return options
