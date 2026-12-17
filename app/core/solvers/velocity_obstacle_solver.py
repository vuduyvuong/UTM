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
    local_enu_to_geo,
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


class VelocityObstacle3DSolver(ITacticalSolver):
    name = "velocity_obstacle"
    description = "Thuật toán hình học nón vận tốc 3D (3D Velocity Obstacle) tối thiểu hóa độ lệch vector vận tốc"

    def __init__(self, safety_margin_scale: float = 1.15, vertical_cost_weight: float = 0.25):
        self.safety_margin_scale = safety_margin_scale
        self.vertical_cost_weight = vertical_cost_weight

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

        # 1. Check all neighboring UAVs' velocity obstacles
        for uid, other in uav_states.items():
            if uid == target.uav_id or other.freshness in ("LOST", "INVALID"):
                continue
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
                return False

        # 2. Fast ray-sampling against active NFZ polygons with geometric clearance margin
        if restricted_zones:
            ve, vn = velocity_to_enu_mps(cand_speed, cand_hdg)
            start_alt = target.position.altitude_m
            nfz_margin = max(25.0, nfz_buf * 2.0)
            t = 1.5
            while t <= lookahead_s + 1e-6:
                lat, lon = local_enu_to_geo(target.position.latitude, target.position.longitude, ve * t, vn * t)
                alt = start_alt + (cand_target_alt - start_alt) * min(1.0, t / 8.0)
                if check_nfz_breach(lat, lon, alt, restricted_zones, horizontal_buffer_m=nfz_margin) is not None:
                    return False
                t += 2.5

        return True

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

        best_by_action: Dict[str, Tuple[float, ResolutionAdjustment]] = {}

        for dz in alt_grid:
            cand_alt = round(pref_alt + dz, 2)
            for d_hdg in hdg_grid:
                cand_hdg = round((pref_hdg + d_hdg + 360.0) % 360.0, 2)
                for cand_spd in speed_grid:
                    d_spd = round(cand_spd - pref_spd, 2)
                    if abs(dz) < 0.1 and abs(d_hdg) < 0.1 and abs(d_spd) < 0.1:
                        continue  # Skip no-op

                    # Classify action type
                    changed_axes = (abs(dz) > 0.1) + (abs(d_hdg) > 0.1) + (abs(d_spd) > 0.1)
                    if changed_axes > 1:
                        action_type = "COMPOUND"
                    elif abs(dz) > 0.1:
                        action_type = "ALTITUDE_CHANGE"
                    elif abs(d_hdg) > 0.1:
                        action_type = "HEADING_CHANGE"
                    else:
                        action_type = "SPEED_CHANGE"

                    if not self._is_velocity_collision_free(
                        target=target,
                        cand_speed=cand_spd,
                        cand_hdg=cand_hdg,
                        cand_target_alt=cand_alt,
                        uav_states=uav_states,
                        restricted_zones=restricted_zones,
                        h_eff=h_eff,
                        v_eff=v_eff,
                        lookahead_s=lookahead_s,
                        nfz_buf=nfz_buf,
                    ):
                        continue

                    # L2 perturbation cost in 3D velocity + altitude space
                    ve, vn = velocity_to_enu_mps(cand_spd, cand_hdg)
                    vel_dev = math.hypot(ve - pref_ve, vn - pref_vn)
                    # Slight right-turn tie-breaker consistent with aviation convention
                    right_bias = -0.15 if d_hdg > 0.0 else 0.0
                    cost = vel_dev + self.vertical_cost_weight * abs(dz) + right_bias

                    adj = ResolutionAdjustment(
                        action_type=action_type,  # type: ignore[arg-type]
                        target_altitude_m=cand_alt if abs(dz) > 0.1 else None,
                        altitude_delta_m=dz if abs(dz) > 0.1 else None,
                        target_heading_deg=cand_hdg if abs(d_hdg) > 0.1 else None,
                        heading_delta_deg=d_hdg if abs(d_hdg) > 0.1 else None,
                        target_ground_speed_mps=cand_spd if abs(d_spd) > 0.1 else None,
                        speed_delta_mps=d_spd if abs(d_spd) > 0.1 else None,
                    )

                    prev = best_by_action.get(action_type)
                    if prev is None or cost < prev[0]:
                        best_by_action[action_type] = (cost, adj)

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
                    target, adj, duration_s=lookahead_s, step_s=2.0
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
