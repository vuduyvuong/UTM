"""
Shared State Representation & Action Decoder for Tactical Safe-RL (Zero Training-Serving Skew).

Used identically by:
1. `TacticalDeconflictionEnv` during RL training in simulation.
2. `RLPolicySolver` during production inference & benchmark evaluation.
"""

from __future__ import annotations

import math
from typing import Dict, List, Optional, Sequence, Tuple

from app.core.spatial_math import (
    angular_diff_deg,
    calculate_cylindrical_cpa,
    geo_to_local_enu_m,
    point_to_polygon_distance_m,
    polygon_centroid_geo,
    velocity_to_enu_mps,
)
from app.core.trajectory_predictor import STANDARD_PERFORMANCE_LIMITS
from app.models.schemas import (
    ObservedUAVStatePayload,
    ResolutionAdjustment,
    RestrictedZonePayload,
    SafetyConfigPayload,
)

EGO_FEATURE_DIM = 11
NEIGHBOR_FEATURE_DIM = 9
NFZ_FEATURE_DIM = 5

# 9 discrete macro-actions for DQN / Discrete-PPO baselines
DISCRETE_MACRO_ACTIONS: List[Tuple[str, float, float, float]] = [
    ("HOLD_NOMINAL", 0.0, 0.0, 0.0),
    ("TURN_RIGHT_30", 30.0, 0.0, 0.0),
    ("TURN_LEFT_30", -30.0, 0.0, 0.0),
    ("TURN_RIGHT_50", 50.0, 0.0, 0.0),
    ("TURN_LEFT_50", -50.0, 0.0, 0.0),
    ("CLIMB_20", 0.0, 20.0, 0.0),
    ("DESCEND_20", 0.0, -20.0, 0.0),
    ("SLOW_DOWN", 0.0, 0.0, -4.0),
    ("SPEED_UP", 0.0, 0.0, 4.0),
]


def observation_dim(max_neighbors: int = 4) -> int:
    return EGO_FEATURE_DIM + max_neighbors * NEIGHBOR_FEATURE_DIM + NFZ_FEATURE_DIM


def _clip(val: float, lo: float = -1.0, hi: float = 1.0) -> float:
    return max(lo, min(hi, float(val)))


def extract_ego_observation(
    ego_id: str,
    uav_states: Dict[str, ObservedUAVStatePayload],
    goal_lat: Optional[float] = None,
    goal_lon: Optional[float] = None,
    goal_alt_m: Optional[float] = None,
    restricted_zones: Optional[List[RestrictedZonePayload]] = None,
    safety_config: Optional[SafetyConfigPayload] = None,
    max_neighbors: int = 4,
) -> List[float]:
    """
    Constructs a fixed-length normalized observation vector in [-1, 1] for `ego_id`.

    Layout (default max_neighbors=4 -> 52 dims):
    - Ego state (11): relative goal ENU, bearing sin/cos, norm speed/vz, floor/ceil margins, fixed_wing flag, conflict flag
    - Top-K neighbors (K * 9): present, rel ENU pos, rel ENU vel, norm CPA dist, urgency (1 - t_cpa/horizon)
    - Nearest active NFZ (5): present, rel centroid ENU, norm edge distance, altitude overlap flag
    """
    cfg = safety_config or SafetyConfigPayload()
    ego = uav_states.get(ego_id)
    if ego is None:
        return [0.0] * observation_dim(max_neighbors)

    limits = STANDARD_PERFORMANCE_LIMITS.get(ego.uav_type, STANDARD_PERFORMANCE_LIMITS["MULTIROTOR"])
    ve_ego, vn_ego = velocity_to_enu_mps(ego.velocity.ground_speed_mps, ego.velocity.heading_deg)
    vz_ego = ego.velocity.vertical_speed_mps or 0.0

    # If goal is not supplied (e.g. online inference without flight plan), project 500m ahead along heading
    if goal_lat is not None and goal_lon is not None:
        g_east, g_north = geo_to_local_enu_m(ego.position.latitude, ego.position.longitude, goal_lat, goal_lon)
        g_dalt = (goal_alt_m if goal_alt_m is not None else ego.position.altitude_m) - ego.position.altitude_m
    else:
        hdg_rad = math.radians(ego.velocity.heading_deg)
        g_east = 500.0 * math.sin(hdg_rad)
        g_north = 500.0 * math.cos(hdg_rad)
        g_dalt = 0.0

    goal_bearing_deg = (math.degrees(math.atan2(g_east, g_north)) + 360.0) % 360.0
    bearing_err_rad = math.radians(angular_diff_deg(goal_bearing_deg, ego.velocity.heading_deg))

    alt_span = max(1.0, cfg.max_altitude_m - cfg.min_altitude_m)
    alt_above_floor = _clip((ego.position.altitude_m - cfg.min_altitude_m) / alt_span, 0.0, 1.0)
    alt_below_ceil = _clip((cfg.max_altitude_m - ego.position.altitude_m) / alt_span, 0.0, 1.0)

    # Neighbor evaluation sorted by urgency (active conflict first, then smallest t_cpa / distance)
    scored_neighbors: List[Tuple[float, List[float], bool]] = []
    any_conflict = False
    for other_id, other in uav_states.items():
        if other_id == ego_id:
            continue
        re, rn = geo_to_local_enu_m(
            ego.position.latitude, ego.position.longitude, other.position.latitude, other.position.longitude
        )
        rz = other.position.altitude_m - ego.position.altitude_m
        ve_o, vn_o = velocity_to_enu_mps(other.velocity.ground_speed_mps, other.velocity.heading_deg)
        vz_o = other.velocity.vertical_speed_mps or 0.0

        cpa = calculate_cylindrical_cpa(
            ego.position,
            ego.velocity,
            other.position,
            other.velocity,
            horizontal_threshold_m=cfg.horizontal_separation_m,
            vertical_threshold_m=cfg.vertical_separation_m,
            max_lookahead_seconds=cfg.lookahead_window_s,
        )
        cpa_norm = cpa.min_normalized_sep
        is_conf = cpa.has_cylindrical_conflict
        if is_conf:
            any_conflict = True
        urgency = (
            _clip(1.0 - cpa.t_cpa_s / max(1.0, cfg.lookahead_window_s), 0.0, 1.0)
            if is_conf
            else 0.0
        )

        # Lower sort_key = higher priority
        dist_3d = math.sqrt(re * re + rn * rn + (rz * 3.0) ** 2)
        sort_key = (0.0 if is_conf else 10_000.0) + (cpa.t_cpa_s * 10.0 if is_conf else dist_3d)

        feat = [
            1.0,
            _clip(re / 500.0),
            _clip(rn / 500.0),
            _clip(rz / 100.0),
            _clip((ve_o - ve_ego) / 30.0),
            _clip((vn_o - vn_ego) / 30.0),
            _clip((vz_o - vz_ego) / 10.0),
            _clip(cpa_norm / 3.0, 0.0, 1.0),
            urgency,
        ]
        scored_neighbors.append((sort_key, feat, is_conf))

    scored_neighbors.sort(key=lambda item: item[0])

    ego_features = [
        _clip(g_east / 1000.0),
        _clip(g_north / 1000.0),
        _clip(g_dalt / 100.0),
        math.sin(bearing_err_rad),
        math.cos(bearing_err_rad),
        _clip(ego.velocity.ground_speed_mps / max(1.0, limits.max_ground_speed_mps), 0.0, 1.0),
        _clip(vz_ego / max(1.0, limits.max_climb_rate_mps)),
        alt_above_floor,
        alt_below_ceil,
        1.0 if ego.uav_type == "FIXED_WING" else 0.0,
        1.0 if any_conflict else 0.0,
    ]

    neighbor_features: List[float] = []
    for i in range(max_neighbors):
        if i < len(scored_neighbors):
            neighbor_features.extend(scored_neighbors[i][1])
        else:
            neighbor_features.extend([0.0] * NEIGHBOR_FEATURE_DIM)

    # Nearest active NFZ features
    nfz_features = [0.0] * NFZ_FEATURE_DIM
    active_zones = [z for z in (restricted_zones or []) if z.active and len(z.polygon) >= 3]
    if active_zones:
        best_dist = float("inf")
        best_zone = active_zones[0]
        for z in active_zones:
            d = point_to_polygon_distance_m(ego.position.latitude, ego.position.longitude, z.polygon)
            if d < best_dist:
                best_dist = d
                best_zone = z
        avg_lat, avg_lon = polygon_centroid_geo(best_zone.polygon)
        ze, zn = geo_to_local_enu_m(ego.position.latitude, ego.position.longitude, avg_lat, avg_lon)
        alt_overlap = (
            1.0
            if (best_zone.min_altitude_m <= ego.position.altitude_m <= best_zone.max_altitude_m)
            else 0.0
        )
        nfz_features = [
            1.0,
            _clip(ze / 500.0),
            _clip(zn / 500.0),
            _clip(best_dist / 500.0, 0.0, 1.0),
            alt_overlap,
        ]

    return ego_features + neighbor_features + nfz_features


def decode_rl_action(
    action: object,
    ego_state: ObservedUAVStatePayload,
    safety_config: Optional[SafetyConfigPayload] = None,
    action_mode: str = "continuous",
) -> Optional[ResolutionAdjustment]:
    """
    Decodes a continuous [-1, 1]^3 or discrete [0..8] RL action into a physical `ResolutionAdjustment`.
    Returns `None` when action represents HOLD_NOMINAL (resume nominal flight plan).
    """
    cfg = safety_config or SafetyConfigPayload()
    limits = STANDARD_PERFORMANCE_LIMITS.get(ego_state.uav_type, STANDARD_PERFORMANCE_LIMITS["MULTIROTOR"])

    if action_mode == "discrete":
        idx = max(0, min(len(DISCRETE_MACRO_ACTIONS) - 1, int(action)))  # type: ignore[arg-type]
        _, d_hdg, d_alt, d_spd = DISCRETE_MACRO_ACTIONS[idx]
        if idx == 0:
            return None
    else:
        vals: Sequence[float] = list(action)  # type: ignore[arg-type]
        a_hdg = _clip(vals[0] if len(vals) > 0 else 0.0)
        a_alt = _clip(vals[1] if len(vals) > 1 else 0.0)
        a_spd = _clip(vals[2] if len(vals) > 2 else 0.0)

        # Deadband for smooth nominal flight when no avoidance needed
        d_hdg = round(a_hdg * 60.0, 1) if abs(a_hdg) >= 0.12 else 0.0
        d_alt = round(a_alt * 30.0, 1) if abs(a_alt) >= 0.12 else 0.0
        d_spd = round(a_spd * 6.0, 1) if abs(a_spd) >= 0.15 else 0.0

        if d_hdg == 0.0 and d_alt == 0.0 and d_spd == 0.0:
            return None

    active_axes = int(d_hdg != 0.0) + int(d_alt != 0.0) + int(d_spd != 0.0)
    if active_axes > 1:
        action_type = "COMPOUND"
    elif d_alt != 0.0:
        action_type = "ALTITUDE_CHANGE"
    elif d_hdg != 0.0:
        action_type = "HEADING_CHANGE"
    else:
        action_type = "SPEED_CHANGE"

    target_hdg = (
        round((ego_state.velocity.heading_deg + d_hdg + 360.0) % 360.0, 1) if d_hdg != 0.0 else None
    )
    target_alt = (
        round(max(cfg.min_altitude_m, min(cfg.max_altitude_m, ego_state.position.altitude_m + d_alt)), 1)
        if d_alt != 0.0
        else None
    )
    target_spd = (
        round(
            max(
                limits.min_ground_speed_mps,
                min(limits.max_ground_speed_mps, ego_state.velocity.ground_speed_mps + d_spd),
            ),
            1,
        )
        if d_spd != 0.0
        else None
    )

    return ResolutionAdjustment(
        action_type=action_type,  # type: ignore[arg-type]
        target_heading_deg=target_hdg,
        heading_delta_deg=d_hdg if d_hdg != 0.0 else None,
        target_altitude_m=target_alt,
        altitude_delta_m=round(target_alt - ego_state.position.altitude_m, 1) if target_alt is not None else None,
        target_ground_speed_mps=target_spd,
        speed_delta_mps=round(target_spd - ego_state.velocity.ground_speed_mps, 1) if target_spd is not None else None,
    )
