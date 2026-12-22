"""
Khối 5 — Independent Tactical Safety Shield (7-Constraint Hard Validator).

Acts as an independent safety barrier for EVERY candidate maneuver — both Phase 1
deterministic solvers (Rule-Based, 3D Velocity Obstacle) and future Phase 2 RL policies.
Uses time-synchronized trajectory checks so finite climb/turn transition times are respected.
"""

from dataclasses import dataclass
import math
from typing import Dict, List, Optional, Tuple

from app.core.spatial_math import (
    calculate_cylindrical_cpa,
    check_nfz_breach,
    haversine_distance_m,
    local_enu_to_geo,
    velocity_to_enu_mps,
)
from app.core.trajectory_predictor import TrajectoryPredictor
from app.models.schemas import (
    ConflictDetectionResult,
    ConstraintCheckResult,
    GeoPosition3D,
    ObservedUAVStatePayload,
    ProjectedTrajectoryPoint,
    ResolutionAdjustment,
    RestrictedZonePayload,
    SafetyConfigPayload,
    VelocityVector3D,
)


@dataclass(frozen=True)
class SafetyValidationOutput:
    constraint_check: ConstraintCheckResult
    min_horizontal_sep_m: float
    min_vertical_sep_m: float
    min_normalized_sep: float  # >= 1.0 means cylindrical separation maintained everywhere


class SafetyShield:
    """Strict 7-constraint tactical safety validator."""

    def __init__(
        self,
        min_horizontal_separation_m: float = 50.0,
        min_vertical_separation_m: float = 15.0,
        min_altitude_m: float = 15.0,
        max_altitude_m: float = 180.0,
        lookahead_window_s: float = 60.0,
        nfz_safety_buffer_m: float = 10.0,
    ):
        self.min_h_sep = min_horizontal_separation_m
        self.min_v_sep = min_vertical_separation_m
        self.min_alt_m = min_altitude_m
        self.max_alt_m = max_altitude_m
        self.lookahead_s = lookahead_window_s
        self.nfz_buffer_m = nfz_safety_buffer_m

    def _effective_params(
        self, safety_config: Optional[SafetyConfigPayload]
    ) -> Tuple[float, float, float, float, float, float]:
        if safety_config is None:
            return (
                self.min_h_sep,
                self.min_v_sep,
                self.min_alt_m,
                self.max_alt_m,
                self.lookahead_s,
                self.nfz_buffer_m,
            )
        return (
            safety_config.horizontal_separation_m,
            safety_config.vertical_separation_m,
            safety_config.min_altitude_m,
            safety_config.max_altitude_m,
            safety_config.lookahead_window_s,
            safety_config.nfz_safety_buffer_m,
        )

    @staticmethod
    def _evaluate_trajectory_vs_uav(
        target_traj: List[ProjectedTrajectoryPoint],
        other_uav: ObservedUAVStatePayload,
        h_sep: float,
        v_sep: float,
    ) -> Tuple[bool, float, float, float]:
        """
        Checks separation point-by-point along the maneuver transition trajectory against
        an obstacle UAV's dead-reckoning motion using fast local tangent-plane ENU coordinates.
        Returns: (has_breach, min_h_m, min_v_m, min_norm_sep)
        """
        if not target_traj:
            return (False, float("inf"), float("inf"), float("inf"))

        ove, ovn = velocity_to_enu_mps(other_uav.velocity.ground_speed_mps, other_uav.velocity.heading_deg)
        ovz = other_uav.velocity.vertical_speed_mps if other_uav.velocity.vertical_speed_mps is not None else 0.0

        o_lat0 = other_uav.position.latitude
        o_lon0 = other_uav.position.longitude
        o_alt0 = other_uav.position.altitude_m
        # Local ENU scale factors centered at other_uav's starting position (exact to <0.01% within urban airspace)
        m_per_deg_lat = 111_194.92664455873
        m_per_deg_lon = m_per_deg_lat * max(1e-6, math.cos(math.radians(o_lat0)))
        inv_h = 1.0 / max(1e-3, h_sep)
        inv_v = 1.0 / max(1e-3, v_sep)

        min_h = float("inf")
        min_v = float("inf")
        min_norm = float("inf")
        breach = False

        for pt in target_traj:
            t = pt.time_offset_s
            dx = (pt.longitude - o_lon0) * m_per_deg_lon - ove * t
            dy = (pt.latitude - o_lat0) * m_per_deg_lat - ovn * t
            dh = math.hypot(dx, dy)
            o_alt = o_alt0 + ovz * t
            if o_alt < 0.0:
                o_alt = 0.0
            dv = abs(pt.altitude_m - o_alt)
            nh = dh * inv_h
            nv = dv * inv_v
            norm = nh if nh >= nv else nv

            if dh < min_h:
                min_h = dh
            if dv < min_v:
                min_v = dv
            if norm < min_norm:
                min_norm = norm
            if dh < h_sep and dv < v_sep:
                breach = True

        return (breach, min_h, min_v, min_norm)

    def validate(
        self,
        target_uav: ObservedUAVStatePayload,
        other_uav_states: Dict[str, ObservedUAVStatePayload],
        conflict: ConflictDetectionResult,
        adjustment: ResolutionAdjustment,
        projected_trajectory: List[ProjectedTrajectoryPoint],
        restricted_zones: Optional[List[RestrictedZonePayload]] = None,
        safety_config: Optional[SafetyConfigPayload] = None,
    ) -> SafetyValidationOutput:
        h_sep, v_sep, min_alt, max_alt, lookahead_s, nfz_buf = self._effective_params(safety_config)
        rejection_reasons: List[str] = []
        limits = TrajectoryPredictor.get_limits(target_uav)

        # 1. Data freshness check
        freshness_ok = target_uav.freshness in ("FRESH", "DEGRADED")
        if not freshness_ok:
            rejection_reasons.append(
                f"Dữ liệu UAV {target_uav.uav_id} không đủ tin cậy (freshness={target_uav.freshness})"
            )

        # 2. Performance envelope check
        perf_ok = True
        if adjustment.target_ground_speed_mps is not None:
            if adjustment.target_ground_speed_mps > limits.max_ground_speed_mps + 1e-6:
                perf_ok = False
                rejection_reasons.append(
                    f"Vận tốc đề xuất {adjustment.target_ground_speed_mps:.1f} m/s vượt giới hạn tối đa "
                    f"{limits.max_ground_speed_mps:.1f} m/s của {limits.uav_type}"
                )
            if adjustment.target_ground_speed_mps < limits.min_ground_speed_mps - 1e-6:
                perf_ok = False
                rejection_reasons.append(
                    f"Vận tốc đề xuất {adjustment.target_ground_speed_mps:.1f} m/s thấp hơn vận tốc stall "
                    f"{limits.min_ground_speed_mps:.1f} m/s của {limits.uav_type}"
                )

        if adjustment.altitude_delta_m is not None:
            maneuver_window_s = 10.0
            req_rate = abs(adjustment.altitude_delta_m) / maneuver_window_s
            if adjustment.altitude_delta_m > 0.0 and req_rate > limits.max_climb_rate_mps + 1e-6:
                perf_ok = False
                rejection_reasons.append(
                    f"Tốc độ leo cao yêu cầu {req_rate:.1f} m/s vượt giới hạn {limits.max_climb_rate_mps:.1f} m/s"
                )
            elif adjustment.altitude_delta_m < 0.0 and req_rate > limits.max_descent_rate_mps + 1e-6:
                perf_ok = False
                rejection_reasons.append(
                    f"Tốc độ hạ độ cao yêu cầu {req_rate:.1f} m/s vượt giới hạn {limits.max_descent_rate_mps:.1f} m/s"
                )

        if adjustment.heading_delta_deg is not None:
            turn_budget_s = 3.0
            req_turn_rate = abs(adjustment.heading_delta_deg) / turn_budget_s
            if req_turn_rate > limits.max_turn_rate_deg_s + 1e-6:
                perf_ok = False
                rejection_reasons.append(
                    f"Tốc độ quay {req_turn_rate:.1f} deg/s vượt giới hạn {limits.max_turn_rate_deg_s:.1f} deg/s của {limits.uav_type}"
                )

        # 3. Altitude floor / ceiling check
        alt_bounds_ok = True
        target_alt = (
            adjustment.target_altitude_m
            if adjustment.target_altitude_m is not None
            else target_uav.position.altitude_m
        )
        if target_alt < min_alt - 1e-6:
            alt_bounds_ok = False
            rejection_reasons.append(
                f"Độ cao đích {target_alt:.1f}m thấp hơn sàn an toàn tối thiểu {min_alt:.1f}m"
            )
        # Allow descending back toward safe band if already above ceiling, but forbid climbing past ceiling
        effective_ceiling = (
            max(max_alt, target_uav.position.altitude_m)
            if (adjustment.altitude_delta_m is None or adjustment.altitude_delta_m <= 0.0)
            else max_alt
        )
        if target_alt > effective_ceiling + 1e-6:
            alt_bounds_ok = False
            rejection_reasons.append(
                f"Độ cao đích {target_alt:.1f}m vượt trần bay cho phép {effective_ceiling:.1f}m"
            )

        # 4. Restricted Zone / NFZ check along full projected trajectory
        nfz_breached = False
        if restricted_zones and projected_trajectory:
            for pt in projected_trajectory:
                # At t=0 the UAV is at its current observed point; enforce hard polygon boundary at t=0
                # and enforce full safety buffer for t > 0 so an UAV grazing the soft buffer can still escape.
                eff_buf = 0.0 if pt.time_offset_s <= 0.5 else nfz_buf
                breach = check_nfz_breach(
                    pt.latitude, pt.longitude, pt.altitude_m, restricted_zones, horizontal_buffer_m=eff_buf
                )
                if breach is not None:
                    nfz_breached = True
                    rejection_reasons.append(
                        f"Quỹ đạo xâm phạm vùng hạn chế '{breach.name}' ({breach.zone_id}) tại t+{pt.time_offset_s:.1f}s (alt={pt.altitude_m:.1f}m)"
                    )
                    break

        # Build post-maneuver steady kinematic state for analytic CPA verification
        test_pos = GeoPosition3D(
            latitude=target_uav.position.latitude,
            longitude=target_uav.position.longitude,
            altitude_m=target_alt,
            altitude_reference=target_uav.position.altitude_reference,
        )
        raw_vz = target_uav.velocity.vertical_speed_mps if target_uav.velocity.vertical_speed_mps is not None else 0.0
        if adjustment.target_altitude_m is not None or abs(raw_vz) < 1.0:
            steady_vz = 0.0
        elif (raw_vz > 0.0 and target_alt >= effective_ceiling - 2.0) or (
            raw_vz < 0.0 and target_alt <= min_alt + 2.0
        ):
            steady_vz = 0.0
        else:
            steady_vz = raw_vz

        test_vel = VelocityVector3D(
            ground_speed_mps=(
                adjustment.target_ground_speed_mps
                if adjustment.target_ground_speed_mps is not None
                else target_uav.velocity.ground_speed_mps
            ),
            heading_deg=(
                adjustment.target_heading_deg
                if adjustment.target_heading_deg is not None
                else target_uav.velocity.heading_deg
            ),
            vertical_speed_mps=steady_vz,
        )

        # 5. Primary conflict resolution check
        min_h_sep = float("inf")
        min_v_sep = float("inf")
        min_norm_sep = float("inf")
        resolves_primary = False

        if conflict.conflict_type == "UAV_NFZ":
            # Primary conflict is NFZ intrusion -> resolved iff trajectory has zero NFZ breaches
            resolves_primary = (not nfz_breached) and len(projected_trajectory) > 0
            if not resolves_primary and not nfz_breached:
                rejection_reasons.append("Không có quỹ đạo dự báo để xác nhận tránh vùng cấm bay")
            min_norm_sep = 2.0 if resolves_primary else 0.0
        else:
            primary_other_id = (
                conflict.uav_b_id if target_uav.uav_id == conflict.uav_a_id else conflict.uav_a_id
            )
            primary_uav = other_uav_states.get(primary_other_id)
            if primary_uav is not None:
                cpa_post = calculate_cylindrical_cpa(
                    test_pos, test_vel, primary_uav.position, primary_uav.velocity,
                    horizontal_threshold_m=h_sep,
                    vertical_threshold_m=v_sep,
                    max_lookahead_seconds=lookahead_s,
                )
                traj_breach, traj_h, traj_v, traj_norm = self._evaluate_trajectory_vs_uav(
                    projected_trajectory, primary_uav, h_sep, v_sep
                )

                min_h_sep = min(cpa_post.cpa_horizontal_m, traj_h)
                min_v_sep = min(cpa_post.cpa_vertical_m, traj_v)
                min_norm_sep = min(cpa_post.min_normalized_sep, traj_norm)
                has_primary_breach = cpa_post.has_cylindrical_conflict or traj_breach

                # Conservative check when UAV has non-zero vz on a horizontal maneuver:
                # evaluate worst-case separation across BOTH continuing climb/descent AND level-off (vz=0).
                if steady_vz != 0.0:
                    cpa_level = calculate_cylindrical_cpa(
                        test_pos,
                        VelocityVector3D(
                            ground_speed_mps=test_vel.ground_speed_mps,
                            heading_deg=test_vel.heading_deg,
                            vertical_speed_mps=0.0,
                        ),
                        primary_uav.position,
                        primary_uav.velocity,
                        horizontal_threshold_m=h_sep,
                        vertical_threshold_m=v_sep,
                        max_lookahead_seconds=lookahead_s,
                    )
                    min_h_sep = min(min_h_sep, cpa_level.cpa_horizontal_m)
                    min_v_sep = min(min_v_sep, cpa_level.cpa_vertical_m)
                    min_norm_sep = min(min_norm_sep, cpa_level.min_normalized_sep)
                    has_primary_breach = has_primary_breach or cpa_level.has_cylindrical_conflict

                if not has_primary_breach:
                    resolves_primary = True
                else:
                    rejection_reasons.append(
                        f"Phương án chưa giải quyết triệt để xung đột chính với {primary_other_id} "
                        f"(min_norm={min_norm_sep:.2f} < 1.0, ngang={min_h_sep:.1f}m, đứng={min_v_sep:.1f}m)"
                    )
            else:
                resolves_primary = True
                min_norm_sep = 2.0

        # 6. Secondary conflict check with ALL other UAVs (N >= 3 airspace)
        causes_secondary = False
        primary_other_id = (
            None
            if conflict.conflict_type == "UAV_NFZ"
            else (conflict.uav_b_id if target_uav.uav_id == conflict.uav_a_id else conflict.uav_a_id)
        )
        for uid, other_uav in other_uav_states.items():
            if uid == target_uav.uav_id or uid == primary_other_id:
                continue
            if other_uav.freshness in ("LOST", "INVALID"):
                continue

            cpa_sec = calculate_cylindrical_cpa(
                test_pos, test_vel, other_uav.position, other_uav.velocity,
                horizontal_threshold_m=h_sep,
                vertical_threshold_m=v_sep,
                max_lookahead_seconds=lookahead_s,
            )
            traj_breach_sec, sec_h, sec_v, sec_norm = self._evaluate_trajectory_vs_uav(
                projected_trajectory, other_uav, h_sep, v_sep
            )
            sec_min_norm = min(cpa_sec.min_normalized_sep, sec_norm)
            sec_conflict = cpa_sec.has_cylindrical_conflict or traj_breach_sec
            if steady_vz != 0.0:
                cpa_sec_level = calculate_cylindrical_cpa(
                    test_pos,
                    VelocityVector3D(
                        ground_speed_mps=test_vel.ground_speed_mps,
                        heading_deg=test_vel.heading_deg,
                        vertical_speed_mps=0.0,
                    ),
                    other_uav.position,
                    other_uav.velocity,
                    horizontal_threshold_m=h_sep,
                    vertical_threshold_m=v_sep,
                    max_lookahead_seconds=lookahead_s,
                )
                sec_min_norm = min(sec_min_norm, cpa_sec_level.min_normalized_sep)
                sec_conflict = sec_conflict or cpa_sec_level.has_cylindrical_conflict

            min_norm_sep = min(min_norm_sep, sec_min_norm)
            if sec_conflict:
                causes_secondary = True
                rejection_reasons.append(
                    f"Phương án gây xung đột thứ cấp với UAV {uid} "
                    f"(CPA ngang={min(cpa_sec.cpa_horizontal_m, sec_h):.1f}m, đứng={min(cpa_sec.cpa_vertical_m, sec_v):.1f}m)"
                )
                break

        # 7. Plan deviation budget check
        within_budget = True
        if adjustment.altitude_delta_m is not None and abs(adjustment.altitude_delta_m) > 80.0:
            within_budget = False
            rejection_reasons.append("Độ lệch cao độ vượt ngân sách nhiệm vụ (+/- 80m)")
        if adjustment.heading_delta_deg is not None and abs(adjustment.heading_delta_deg) > 135.0:
            within_budget = False
            rejection_reasons.append("Độ lệch hướng bay vượt ngân sách nhiệm vụ (+/- 135°)")

        is_feasible = (
            freshness_ok
            and perf_ok
            and alt_bounds_ok
            and (not nfz_breached)
            and resolves_primary
            and (not causes_secondary)
            and within_budget
        )

        if not math.isfinite(min_h_sep):
            min_h_sep = 0.0
        if not math.isfinite(min_v_sep):
            min_v_sep = 0.0
        if not math.isfinite(min_norm_sep):
            min_norm_sep = 0.0

        return SafetyValidationOutput(
            constraint_check=ConstraintCheckResult(
                resolves_primary_conflict=resolves_primary,
                causes_secondary_conflict=causes_secondary,
                breaches_restricted_zone=nfz_breached,
                within_performance_envelope=perf_ok,
                within_plan_deviation_budget=within_budget,
                data_freshness_adequate=freshness_ok,
                within_altitude_bounds=alt_bounds_ok,
                is_feasible=is_feasible,
                rejection_reasons=rejection_reasons,
            ),
            min_horizontal_sep_m=round(min_h_sep, 2),
            min_vertical_sep_m=round(min_v_sep, 2),
            min_normalized_sep=round(min_norm_sep, 3),
        )
