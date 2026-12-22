"""
Deterministic Solver 1: Aviation Right-of-Way & Kinematic Rule-Based Solver.

Uses explicit, explainable ICAO/FAA encounter rules:
- Vehicle maneuverability hierarchy: Multirotor/VTOL yield vertically/laterally before Fixed-Wing.
- HEAD_ON: Right-hand (starboard) turn priority + vertical climb/descent options.
- CROSSING_RIGHT: UAV A yields (right turn behind B, speed reduction, or climb).
- CROSSING_LEFT: UAV B yields.
- OVERTAKING: Faster overtaking UAV maneuvers laterally or vertically.
- UAV_NFZ: Steers away from NFZ polygon centroid or clears NFZ vertical band.
"""

import math
from typing import Dict, List, Optional

from app.core.safety_shield import SafetyShield
from app.core.solvers.base import ITacticalSolver, compute_deterministic_score
from app.core.spatial_math import angular_diff_deg, polygon_centroid_geo
from app.core.trajectory_predictor import TrajectoryPredictor
from app.models.schemas import (
    ConflictDetectionResult,
    ObservedUAVStatePayload,
    ResolutionAdjustment,
    ResolutionOption,
    RestrictedZonePayload,
    SafetyConfigPayload,
)


class RuleBasedRightOfWaySolver(ITacticalSolver):
    name = "rule_based"
    description = "Thuật toán quy tắc nhường đường hàng không (ICAO/FAA Right-of-Way) kết hợp ràng buộc động học 3D"

    @staticmethod
    def _select_target_uavs(
        conflict: ConflictDetectionResult,
        uav_states: Dict[str, ObservedUAVStatePayload],
    ) -> List[ObservedUAVStatePayload]:
        uav_a = uav_states.get(conflict.uav_a_id)
        if conflict.conflict_type == "UAV_NFZ":
            return [uav_a] if uav_a else []

        uav_b = uav_states.get(conflict.uav_b_id)
        if not uav_a or not uav_b:
            return [u for u in (uav_a, uav_b) if u is not None]

        # 1. Vehicle maneuverability priority (Multirotor/VTOL yields to Fixed-Wing)
        if uav_a.uav_type != "FIXED_WING" and uav_b.uav_type == "FIXED_WING":
            return [uav_a, uav_b]
        if uav_b.uav_type != "FIXED_WING" and uav_a.uav_type == "FIXED_WING":
            return [uav_b, uav_a]

        # 2. Aviation Right-of-Way ordering
        if conflict.encounter_geometry == "CROSSING_RIGHT":
            return [uav_a, uav_b]  # A has B on its right -> A gives way first
        if conflict.encounter_geometry == "CROSSING_LEFT":
            return [uav_b, uav_a]  # B has A on its right -> B gives way first
        if conflict.encounter_geometry == "OVERTAKING":
            # Faster UAV is overtaking -> gives way
            if uav_a.velocity.ground_speed_mps >= uav_b.velocity.ground_speed_mps:
                return [uav_a, uav_b]
            return [uav_b, uav_a]

        return [uav_a, uav_b]

    @staticmethod
    def _candidates_for_uav_pair(
        target: ObservedUAVStatePayload,
        conflict: ConflictDetectionResult,
        min_alt: float,
        max_alt: float,
    ) -> List[ResolutionAdjustment]:
        curr_alt = target.position.altitude_m
        curr_spd = target.velocity.ground_speed_mps
        curr_hdg = target.velocity.heading_deg
        limits = TrajectoryPredictor.get_limits(target)

        candidates: List[ResolutionAdjustment] = []

        # Starboard (right) turns prioritized by aviation right-of-way
        heading_offsets = [+30.0, +45.0, -30.0, -45.0, +60.0]
        if conflict.encounter_geometry == "HEAD_ON":
            heading_offsets = [+25.0, +40.0, +60.0, -35.0]

        for d_hdg in heading_offsets:
            candidates.append(
                ResolutionAdjustment(
                    action_type="HEADING_CHANGE",
                    target_heading_deg=round((curr_hdg + d_hdg + 360.0) % 360.0, 2),
                    heading_delta_deg=d_hdg,
                )
            )

        # Vertical separation maneuvers
        for d_alt in (+20.0, +30.0, -20.0, -30.0):
            t_alt = round(curr_alt + d_alt, 2)
            if t_alt >= min_alt and (d_alt < 0.0 or t_alt <= max_alt):
                candidates.append(
                    ResolutionAdjustment(
                        action_type="ALTITUDE_CHANGE",
                        target_altitude_m=t_alt,
                        altitude_delta_m=d_alt,
                    )
                )

        # Speed adjustments bounded within vehicle envelope
        for d_spd in (-5.0, -3.0, +4.0):
            t_spd = round(curr_spd + d_spd, 2)
            if limits.min_ground_speed_mps <= t_spd <= limits.max_ground_speed_mps and abs(t_spd - curr_spd) > 0.5:
                candidates.append(
                    ResolutionAdjustment(
                        action_type="SPEED_CHANGE",
                        target_ground_speed_mps=t_spd,
                        speed_delta_mps=round(t_spd - curr_spd, 2),
                    )
                )

        # Compound backup maneuvers for urgent/dense conflicts
        if curr_alt + 20.0 <= max_alt:
            candidates.append(
                ResolutionAdjustment(
                    action_type="COMPOUND",
                    target_altitude_m=round(curr_alt + 20.0, 2),
                    altitude_delta_m=+20.0,
                    target_heading_deg=round((curr_hdg + 30.0) % 360.0, 2),
                    heading_delta_deg=+30.0,
                )
            )
        if curr_spd - 4.0 >= limits.min_ground_speed_mps:
            candidates.append(
                ResolutionAdjustment(
                    action_type="COMPOUND",
                    target_heading_deg=round((curr_hdg + 35.0) % 360.0, 2),
                    heading_delta_deg=+35.0,
                    target_ground_speed_mps=round(curr_spd - 4.0, 2),
                    speed_delta_mps=-4.0,
                )
            )

        return candidates

    @staticmethod
    def _candidates_for_nfz(
        target: ObservedUAVStatePayload,
        conflict: ConflictDetectionResult,
        restricted_zones: Optional[List[RestrictedZonePayload]],
        min_alt: float,
        max_alt: float,
    ) -> List[ResolutionAdjustment]:
        curr_alt = target.position.altitude_m
        curr_hdg = target.velocity.heading_deg
        zone = next((z for z in (restricted_zones or []) if z.zone_id == conflict.zone_id), None)

        # Determine which side turns away from the zone centroid
        preferred_sign = 1.0
        if zone is not None and len(zone.polygon) >= 3:
            z_lat, z_lon = polygon_centroid_geo(zone.polygon)
            d_north = (z_lat - target.position.latitude) * 111319.5
            d_east = (
                (z_lon - target.position.longitude)
                * 111319.5
                * math.cos(math.radians(target.position.latitude))
            )
            bearing_to_zone = (math.degrees(math.atan2(d_east, d_north)) + 360.0) % 360.0
            rel = angular_diff_deg(bearing_to_zone, curr_hdg)
            preferred_sign = -1.0 if rel >= 0.0 else 1.0

        candidates: List[ResolutionAdjustment] = []
        for mag in (35.0, 55.0, 75.0, 95.0):
            for sign in (preferred_sign, -preferred_sign):
                d_hdg = sign * mag
                candidates.append(
                    ResolutionAdjustment(
                        action_type="HEADING_CHANGE",
                        target_heading_deg=round((curr_hdg + d_hdg + 360.0) % 360.0, 2),
                        heading_delta_deg=d_hdg,
                    )
                )

        # Climb above or descend below NFZ vertical band if legally allowed
        if zone is not None:
            above_alt = round(zone.max_altitude_m + 15.0, 2)
            if above_alt <= max_alt and above_alt > curr_alt:
                candidates.append(
                    ResolutionAdjustment(
                        action_type="ALTITUDE_CHANGE",
                        target_altitude_m=above_alt,
                        altitude_delta_m=round(above_alt - curr_alt, 2),
                    )
                )
            below_alt = round(zone.min_altitude_m - 15.0, 2)
            if below_alt >= min_alt and below_alt < curr_alt:
                candidates.append(
                    ResolutionAdjustment(
                        action_type="ALTITUDE_CHANGE",
                        target_altitude_m=below_alt,
                        altitude_delta_m=round(below_alt - curr_alt, 2),
                    )
                )

        return candidates

    def solve(
        self,
        conflict: ConflictDetectionResult,
        uav_states: Dict[str, ObservedUAVStatePayload],
        restricted_zones: Optional[List[RestrictedZonePayload]] = None,
        safety_config: Optional[SafetyConfigPayload] = None,
        shield: Optional[SafetyShield] = None,
    ) -> List[ResolutionOption]:
        active_shield = shield or SafetyShield()
        min_alt = safety_config.min_altitude_m if safety_config else active_shield.min_alt_m
        max_alt = safety_config.max_altitude_m if safety_config else active_shield.max_alt_m
        lookahead_s = safety_config.lookahead_window_s if safety_config else active_shield.lookahead_s

        targets = self._select_target_uavs(conflict, uav_states)
        options: List[ResolutionOption] = []
        opt_idx = 1

        for priority_idx, target in enumerate(targets):
            if conflict.conflict_type == "UAV_NFZ":
                adjustments = self._candidates_for_nfz(target, conflict, restricted_zones, min_alt, max_alt)
            else:
                adjustments = self._candidates_for_uav_pair(target, conflict, min_alt, max_alt)

            for adj in adjustments:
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
                    solver_tag="Rule-Based/RoW",
                )
                # Slight deterministic bonus for the designated yield UAV under aviation Right-of-Way
                if val.constraint_check.is_feasible and priority_idx == 0 and len(targets) > 1:
                    score = round(min(1.0, score + 0.03), 4)
                    breakdown["right_of_way_bonus"] = 0.03

                options.append(
                    ResolutionOption(
                        option_id=f"OPT-RB-{conflict.conflict_id}-{opt_idx:02d}",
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
