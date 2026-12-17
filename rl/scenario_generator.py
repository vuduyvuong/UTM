"""
Procedural Multi-UAV & 3D-NFZ Scenario Generator for Phase 2 RL Curriculum Training.

Generates diverse, reproducible Da Nang airspace conflict encounters across 3 difficulty tiers:
- easy:   2–3 UAVs, 0–1 NFZ, calm wind, clean telemetry
- medium: 4–6 UAVs, 1–2 NFZs, light wind gusts
- hard:   6–10 UAVs, 2–3 NFZs, wind gusts + GPS/velocity noise + 0.5–1.0s telemetry latency
"""

from __future__ import annotations

import math
import random
from typing import List, Literal, Optional

from app.core.spatial_math import local_enu_to_geo
from app.models.schemas import RestrictedZonePayload, SafetyConfigPayload, UAVType
from benchmark.scenarios import ORIGIN_LAT, ORIGIN_LON
from benchmark.sim_engine import ScenarioDefinition, SimUAVSpec

DifficultyLevel = Literal["easy", "medium", "hard"]


def _en_to_geo(east_m: float, north_m: float) -> tuple[float, float]:
    return local_enu_to_geo(ORIGIN_LAT, ORIGIN_LON, east_m, north_m)


def _rect_nfz(zone_id: str, cx: float, cy: float, half_w: float, half_h: float, max_alt: float) -> RestrictedZonePayload:
    corners = [
        (cx - half_w, cy - half_h),
        (cx + half_w, cy - half_h),
        (cx + half_w, cy + half_h),
        (cx - half_w, cy + half_h),
    ]
    poly = []
    for e, n in corners:
        lat, lon = _en_to_geo(e, n)
        poly.append([lon, lat])
    return RestrictedZonePayload(
        zone_id=zone_id,
        name=f"Procedural NFZ {zone_id}",
        type="NO_FLY_ZONE",
        min_altitude_m=0.0,
        max_altitude_m=max_alt,
        polygon=poly,
        active=True,
    )


def generate_random_tactical_scenario(
    seed: int = 42,
    difficulty: DifficultyLevel = "medium",
    num_uavs: Optional[int] = None,
    num_nfzs: Optional[int] = None,
) -> ScenarioDefinition:
    """Generates a deterministic, seeded randomized tactical encounter for RL training/evaluation."""
    rng = random.Random(seed)

    if difficulty == "easy":
        n_uav = num_uavs if num_uavs is not None else rng.randint(2, 3)
        n_nfz = num_nfzs if num_nfzs is not None else rng.randint(0, 1)
        wind_std = 0.0
        pos_noise = 0.0
        vel_noise = 0.0
        hdg_noise = 0.0
        delay_steps = 0
        duration_s = 75.0
    elif difficulty == "hard":
        n_uav = num_uavs if num_uavs is not None else rng.randint(6, 10)
        n_nfz = num_nfzs if num_nfzs is not None else rng.randint(2, 3)
        wind_std = rng.uniform(1.0, 2.2)
        pos_noise = rng.uniform(2.0, 4.5)
        vel_noise = rng.uniform(0.6, 1.5)
        hdg_noise = rng.uniform(2.5, 6.0)
        delay_steps = rng.choice([1, 2])
        duration_s = 105.0
    else:  # medium
        n_uav = num_uavs if num_uavs is not None else rng.randint(4, 6)
        n_nfz = num_nfzs if num_nfzs is not None else rng.randint(1, 2)
        wind_std = rng.uniform(0.3, 1.0)
        pos_noise = rng.uniform(0.0, 2.0)
        vel_noise = rng.uniform(0.0, 0.5)
        hdg_noise = rng.uniform(0.0, 2.0)
        delay_steps = rng.choice([0, 1])
        duration_s = 90.0

    n_uav = max(2, n_uav)

    cfg = SafetyConfigPayload(
        horizontal_separation_m=50.0,
        vertical_separation_m=15.0,
        lookahead_window_s=60.0,
        time_warning_s=45.0,
        time_critical_s=20.0,
        min_altitude_m=15.0,
        max_altitude_m=145.0,
        nfz_safety_buffer_m=10.0,
    )

    # Ego UAV flies roughly across the central conflict hub (0, 0)
    radius = rng.uniform(380.0, 520.0)
    ego_angle = rng.uniform(0.0, 2.0 * math.pi)
    ego_alt = rng.uniform(70.0, 105.0)
    ego_start = _en_to_geo(-radius * math.cos(ego_angle), -radius * math.sin(ego_angle))
    ego_goal = _en_to_geo(radius * math.cos(ego_angle), radius * math.sin(ego_angle))
    ego_type: UAVType = rng.choice(["MULTIROTOR", "MULTIROTOR", "VTOL"])
    ego_speed = rng.uniform(12.0, 16.0)

    wind_e = rng.uniform(-1.5, 1.5) if difficulty != "easy" else 0.0
    wind_n = rng.uniform(-1.5, 1.5) if difficulty != "easy" else 0.0

    uavs: List[SimUAVSpec] = [
        SimUAVSpec(
            uav_id="EGO-01",
            uav_type=ego_type,
            start_lat=ego_start[0],
            start_lon=ego_start[1],
            start_alt_m=round(ego_alt, 1),
            goal_lat=ego_goal[0],
            goal_lon=ego_goal[1],
            goal_alt_m=round(ego_alt, 1),
            cruise_speed_mps=round(ego_speed, 1),
            wind_east_mps=round(wind_e, 2),
            wind_north_mps=round(wind_n, 2),
        )
    ]

    # Ensure Intruder-01 creates a genuine conflict geometry with EGO-01 near the hub
    intruder_types: List[UAVType] = ["MULTIROTOR", "VTOL", "FIXED_WING"]
    for idx in range(1, n_uav):
        if idx == 1:
            # Guaranteed conflict: crossing/head-on near (0, 0) at matching altitude
            offset_deg = rng.choice([180.0, 90.0, -90.0, 135.0, -135.0]) + rng.uniform(-15.0, 15.0)
            ang = ego_angle + math.radians(offset_deg)
            u_alt = ego_alt + rng.uniform(-6.0, 6.0)
            hub_jitter_e = rng.uniform(-25.0, 25.0)
            hub_jitter_n = rng.uniform(-25.0, 25.0)
        else:
            ang = ego_angle + math.radians((360.0 * idx) / n_uav + rng.uniform(-25.0, 25.0))
            u_alt = ego_alt + rng.uniform(-20.0, 20.0)
            hub_jitter_e = rng.uniform(-130.0, 130.0)
            hub_jitter_n = rng.uniform(-130.0, 130.0)

        u_alt = max(35.0, min(125.0, u_alt))
        u_type: UAVType = rng.choice(intruder_types)
        u_spd = rng.uniform(16.0, 24.0) if u_type == "FIXED_WING" else rng.uniform(11.0, 17.0)
        r_u = radius * (u_spd / ego_speed)
        r_u = max(300.0, min(650.0, r_u))

        s_pt = _en_to_geo(hub_jitter_e - r_u * math.cos(ang), hub_jitter_n - r_u * math.sin(ang))
        g_pt = _en_to_geo(hub_jitter_e + r_u * math.cos(ang), hub_jitter_n + r_u * math.sin(ang))

        uavs.append(
            SimUAVSpec(
                uav_id=f"INTR-{idx:02d}",
                uav_type=u_type,
                start_lat=s_pt[0],
                start_lon=s_pt[1],
                start_alt_m=round(u_alt, 1),
                goal_lat=g_pt[0],
                goal_lon=g_pt[1],
                goal_alt_m=round(u_alt, 1),
                cruise_speed_mps=round(u_spd, 1),
                wind_east_mps=round(wind_e, 2),
                wind_north_mps=round(wind_n, 2),
            )
        )

    # Place NFZs outside starting/goal pads so episodes are always feasible
    zones: List[RestrictedZonePayload] = []
    for z_idx in range(n_nfz):
        z_ang = ego_angle + math.radians(rng.choice([70.0, -70.0, 110.0, -110.0]) + z_idx * 45.0)
        z_dist = rng.uniform(130.0, 230.0)
        cx = z_dist * math.cos(z_ang)
        cy = z_dist * math.sin(z_ang)
        half_w = rng.uniform(45.0, 75.0)
        half_h = rng.uniform(45.0, 75.0)
        zones.append(_rect_nfz(f"NFZ-R{z_idx + 1}", cx, cy, half_w, half_h, max_alt=160.0))

    return ScenarioDefinition(
        scenario_id=f"PROC_{difficulty.upper()}_{seed}",
        name=f"Procedural {difficulty} ({n_uav} UAV, {n_nfz} NFZ)",
        description="Ngẫu nhiên hóa phục vụ huấn luyện Safe-RL (PPO/MAPPO).",
        expected_conflict=True,
        uavs=uavs,
        restricted_zones=zones,
        safety_config=cfg,
        duration_s=duration_s,
        dt_s=0.5,
        wind_noise_std_mps=round(wind_std, 2),
        position_noise_std_m=round(pos_noise, 2),
        velocity_noise_std_mps=round(vel_noise, 2),
        heading_noise_std_deg=round(hdg_noise, 2),
        telemetry_delay_steps=delay_steps,
        tier="procedural",
        seed=seed,
    )
