"""
Standardized & Stress-Test NCKH Tactical Benchmark Scenarios over Da Nang Airspace (Origin ~16.061°N, 108.225°E).

Standard Canonical Evaluation Classes (S01–S08):
- S01: Nominal Parallel Flight (negative control -> measures False Positive Rate)
- S02: Geometric Crossing with Temporal Separation (negative control -> tests 4D time awareness)
- S03: Head-On Convergence (2 Multirotors)
- S04: 90° Crossing Mixed Fleet (Multirotor + Fixed-Wing stall constraint)
- S05: Overtaking Same Corridor (Fast VTOL catching slow Multirotor)
- S06: 4-UAV Simultaneous Star Convergence (dense multi-UAV deconfliction)
- S07: Head-On with Secondary Overhead Blocker (tests Safety Shield secondary prevention)
- S08: Dynamic NFZ Intrusion over Han River (tests predictive UAV-NFZ detection & avoidance)

High-Stress & Realism Evaluation Classes (S09–S14):
- S09: Dense 8-UAV Radial Swarm Star (mixed fleet converging on one airspace hub)
- S10: NFZ Bottleneck Corridor (4 UAVs squeezed between 2 flanking 3D NFZs + low ceiling)
- S11: Wind Gusts + GPS/Velocity Noise + 1.0s Telemetry Latency (tests KinematicStateTracker robustness)
- S12: Cascading Secondary Chain (head-on + flanking UAVs + overhead cap + Southern NFZ)
- S13: Mixed High-Speed Fixed-Wing & Multirotor Crossing (stall-speed & turn-rate constraints)
- S14: Dense 12-UAV Urban Delivery Grid + Central NFZ (scalability & compute P95 stress test)
"""

import math
from typing import List

from app.core.spatial_math import local_enu_to_geo
from app.models.schemas import RestrictedZonePayload, SafetyConfigPayload
from benchmark.sim_engine import ScenarioDefinition, SimUAVSpec

ORIGIN_LAT = 16.0610
ORIGIN_LON = 108.2250


def _pt(east_m: float, north_m: float) -> tuple[float, float]:
    return local_enu_to_geo(ORIGIN_LAT, ORIGIN_LON, east_m, north_m)


def _rect_polygon(e_min: float, e_max: float, n_min: float, n_max: float) -> List[List[float]]:
    corners_en = [(e_min, n_min), (e_max, n_min), (e_max, n_max), (e_min, n_max)]
    poly: List[List[float]] = []
    for e, n in corners_en:
        lat, lon = _pt(e, n)
        poly.append([lon, lat])
    return poly


def get_standard_scenarios() -> List[ScenarioDefinition]:
    default_cfg = SafetyConfigPayload(
        horizontal_separation_m=50.0,
        vertical_separation_m=15.0,
        lookahead_window_s=60.0,
        time_warning_s=45.0,
        time_critical_s=20.0,
        min_altitude_m=15.0,
        max_altitude_m=150.0,
        nfz_safety_buffer_m=10.0,
    )

    scenarios: List[ScenarioDefinition] = []

    # S01: Nominal parallel corridors (250m apart) — MUST produce 0 conflicts
    s1_a0, s1_a1 = _pt(-400, 0), _pt(400, 0)
    s1_b0, s1_b1 = _pt(-400, 250), _pt(400, 250)
    s1_c0, s1_c1 = _pt(-400, -250), _pt(400, -250)
    scenarios.append(
        ScenarioDefinition(
            scenario_id="S01_NOMINAL_PARALLEL",
            name="Bay song song an toàn (3 UAV)",
            description="3 UAV bay song song cách nhau 250m; kiểm tra tỷ lệ cảnh báo giả (FPR = 0%).",
            expected_conflict=False,
            safety_config=default_cfg,
            duration_s=65.0,
            uavs=[
                SimUAVSpec("UAV-01", "MULTIROTOR", s1_a0[0], s1_a0[1], 80.0, s1_a1[0], s1_a1[1], 80.0, 14.0),
                SimUAVSpec("UAV-02", "MULTIROTOR", s1_b0[0], s1_b0[1], 80.0, s1_b1[0], s1_b1[1], 80.0, 14.0),
                SimUAVSpec("UAV-03", "VTOL", s1_c0[0], s1_c0[1], 90.0, s1_c1[0], s1_c1[1], 90.0, 16.0),
            ],
        )
    )

    # S02: Same intersection but separated by 25s in time — MUST produce 0 conflicts
    s2_a0, s2_a1 = _pt(-120, 0), _pt(600, 0)
    s2_b0, s2_b1 = _pt(0, -450), _pt(0, 400)
    scenarios.append(
        ScenarioDefinition(
            scenario_id="S02_TEMPORAL_CROSSING",
            name="Giao cắt hình học nhưng lệch thời gian",
            description="2 UAV cắt cùng tọa độ (0,0) nhưng lệch nhau ~25s; phân biệt giao cắt hình học và xung đột thật.",
            expected_conflict=False,
            safety_config=default_cfg,
            duration_s=85.0,
            uavs=[
                SimUAVSpec("UAV-01", "MULTIROTOR", s2_a0[0], s2_a0[1], 90.0, s2_a1[0], s2_a1[1], 90.0, 15.0),
                SimUAVSpec("UAV-02", "MULTIROTOR", s2_b0[0], s2_b0[1], 90.0, s2_b1[0], s2_b1[1], 90.0, 12.0),
            ],
        )
    )

    # S03: Classic head-on convergence at 90m AGL
    s3_a0, s3_a1 = _pt(-450, 0), _pt(450, 0)
    s3_b0, s3_b1 = _pt(450, 0), _pt(-450, 0)
    scenarios.append(
        ScenarioDefinition(
            scenario_id="S03_HEAD_ON_CONVERGENCE",
            name="Xung đột đối đầu (Head-On)",
            description="2 Multirotor bay đối đầu trực diện ở cùng độ cao 90m AGL.",
            expected_conflict=True,
            safety_config=default_cfg,
            duration_s=75.0,
            uavs=[
                SimUAVSpec("UAV-01", "MULTIROTOR", s3_a0[0], s3_a0[1], 90.0, s3_a1[0], s3_a1[1], 90.0, 14.0),
                SimUAVSpec("UAV-02", "MULTIROTOR", s3_b0[0], s3_b0[1], 90.0, s3_b1[0], s3_b1[1], 90.0, 14.0),
            ],
        )
    )

    # S04: 90-degree crossing between Multirotor and Fixed-Wing (stall speed = 12 m/s)
    s4_a0, s4_a1 = _pt(-420, 0), _pt(420, 0)
    s4_b0, s4_b1 = _pt(0, -540), _pt(0, 540)
    scenarios.append(
        ScenarioDefinition(
            scenario_id="S04_CROSSING_90_MIXED_FLEET",
            name="Cắt ngang 90° hỗn hợp (Multirotor + Fixed-Wing)",
            description="Multirotor cắt ngang Fixed-Wing tại 95m; kiểm tra quyền ưu tiên và giới hạn stall 12 m/s.",
            expected_conflict=True,
            safety_config=default_cfg,
            duration_s=75.0,
            uavs=[
                SimUAVSpec("UAV-MR-01", "MULTIROTOR", s4_a0[0], s4_a0[1], 95.0, s4_a1[0], s4_a1[1], 95.0, 14.0),
                SimUAVSpec("UAV-FW-02", "FIXED_WING", s4_b0[0], s4_b0[1], 95.0, s4_b1[0], s4_b1[1], 95.0, 18.0),
            ],
        )
    )

    # S05: Overtaking along same corridor
    s5_a0, s5_a1 = _pt(-500, 0), _pt(600, 0)
    s5_b0, s5_b1 = _pt(-220, 0), _pt(600, 0)
    scenarios.append(
        ScenarioDefinition(
            scenario_id="S05_OVERTAKING_CORRIDOR",
            name="Vượt cùng hành lang (Overtaking)",
            description="VTOL tốc độ cao 22 m/s đuổi kịp Multirotor 10 m/s trên cùng tuyến bay 85m AGL.",
            expected_conflict=True,
            safety_config=default_cfg,
            duration_s=95.0,
            uavs=[
                SimUAVSpec("UAV-VTOL-FAST", "VTOL", s5_a0[0], s5_a0[1], 85.0, s5_a1[0], s5_a1[1], 85.0, 22.0),
                SimUAVSpec("UAV-MR-SLOW", "MULTIROTOR", s5_b0[0], s5_b0[1], 85.0, s5_b1[0], s5_b1[1], 85.0, 10.0),
            ],
        )
    )

    # S06: 4-UAV Star convergence toward (0, 0) at 90m AGL
    s6_1a, s6_1b = _pt(-450, 0), _pt(450, 0)
    s6_2a, s6_2b = _pt(450, 0), _pt(-450, 0)
    s6_3a, s6_3b = _pt(0, -450), _pt(0, 450)
    s6_4a, s6_4b = _pt(0, 450), _pt(0, -450)
    scenarios.append(
        ScenarioDefinition(
            scenario_id="S06_MULTI_UAV_4WAY_STAR",
            name="Hội tụ đa UAV 4 hướng (4-Way Star)",
            description="4 UAV đồng thời hội tụ vào tâm không phận ở 90m AGL; bài toán mật độ cao đa xung đột.",
            expected_conflict=True,
            safety_config=default_cfg,
            duration_s=85.0,
            uavs=[
                SimUAVSpec("UAV-E", "MULTIROTOR", s6_1a[0], s6_1a[1], 90.0, s6_1b[0], s6_1b[1], 90.0, 14.0),
                SimUAVSpec("UAV-W", "MULTIROTOR", s6_2a[0], s6_2a[1], 90.0, s6_2b[0], s6_2b[1], 90.0, 14.0),
                SimUAVSpec("UAV-N", "VTOL", s6_3a[0], s6_3a[1], 90.0, s6_3b[0], s6_3b[1], 90.0, 14.0),
                SimUAVSpec("UAV-S", "MULTIROTOR", s6_4a[0], s6_4a[1], 90.0, s6_4b[0], s6_4b[1], 90.0, 14.0),
            ],
        )
    )

    # S07: Head-on at 85m with a 3rd blocking UAV cruising at 110m right across the CPA
    s7_a0, s7_a1 = _pt(-420, 0), _pt(420, 0)
    s7_b0, s7_b1 = _pt(420, 0), _pt(-420, 0)
    s7_c0, s7_c1 = _pt(0, -420), _pt(0, 420)
    scenarios.append(
        ScenarioDefinition(
            scenario_id="S07_SECONDARY_BLOCKED_CLIMB",
            name="Xung đột có UAV thứ 3 chắn trần (+25m)",
            description="UAV-01 & UAV-02 đối đầu ở 85m trong khi UAV-03 bay chắn đúng lớp 110m; kiểm tra tránh xung đột thứ cấp.",
            expected_conflict=True,
            safety_config=default_cfg,
            duration_s=75.0,
            wind_noise_std_mps=0.6,
            uavs=[
                SimUAVSpec("UAV-01", "MULTIROTOR", s7_a0[0], s7_a0[1], 85.0, s7_a1[0], s7_a1[1], 85.0, 14.0),
                SimUAVSpec("UAV-02", "MULTIROTOR", s7_b0[0], s7_b0[1], 85.0, s7_b1[0], s7_b1[1], 85.0, 14.0),
                SimUAVSpec("UAV-03-CAP", "MULTIROTOR", s7_c0[0], s7_c0[1], 110.0, s7_c1[0], s7_c1[1], 110.0, 14.0),
            ],
        )
    )

    # S08: UAV flying straight into a 3D Restricted Zone (NFZ) 0-160m AGL
    s8_a0, s8_a1 = _pt(-420, 0), _pt(420, 0)
    nfz_center = RestrictedZonePayload(
        zone_id="NFZ-DANANG-ADMIN",
        name="Vùng cấm bay Trung tâm Hành chính",
        type="NO_FLY_ZONE",
        min_altitude_m=0.0,
        max_altitude_m=160.0,
        polygon=_rect_polygon(-80.0, 80.0, -70.0, 70.0),
        active=True,
    )
    scenarios.append(
        ScenarioDefinition(
            scenario_id="S08_DYNAMIC_NFZ_INTRUSION",
            name="Xâm nhập vùng cấm bay 3D (NFZ)",
            description="UAV bay thẳng về vùng cấm bay 3D (0-160m); kiểm tra phát hiện và né vòng ngoài vùng cấm.",
            expected_conflict=True,
            safety_config=default_cfg,
            restricted_zones=[nfz_center],
            duration_s=90.0,
            uavs=[
                SimUAVSpec("UAV-NFZ-01", "MULTIROTOR", s8_a0[0], s8_a0[1], 80.0, s8_a1[0], s8_a1[1], 80.0, 14.0),
            ],
        )
    )

    return scenarios


def get_stress_scenarios() -> List[ScenarioDefinition]:
    """Returns 6 high-density, constrained-airspace, and noisy stress-test scenarios (S09–S14)."""
    default_cfg = SafetyConfigPayload(
        horizontal_separation_m=50.0,
        vertical_separation_m=15.0,
        lookahead_window_s=60.0,
        time_warning_s=45.0,
        time_critical_s=20.0,
        min_altitude_m=15.0,
        max_altitude_m=150.0,
        nfz_safety_buffer_m=10.0,
    )
    tight_ceiling_cfg = SafetyConfigPayload(
        horizontal_separation_m=50.0,
        vertical_separation_m=15.0,
        lookahead_window_s=60.0,
        time_warning_s=45.0,
        time_critical_s=20.0,
        min_altitude_m=20.0,
        max_altitude_m=115.0,
        nfz_safety_buffer_m=10.0,
    )

    stress: List[ScenarioDefinition] = []

    # S09: Dense 8-UAV radial star convergence at 90m AGL (mixed fleet)
    s9_uavs: List[SimUAVSpec] = []
    fleet_types = [
        ("MULTIROTOR", 14.0),
        ("VTOL", 16.0),
        ("MULTIROTOR", 14.0),
        ("FIXED_WING", 18.0),
        ("MULTIROTOR", 14.0),
        ("VTOL", 16.0),
        ("MULTIROTOR", 14.0),
        ("FIXED_WING", 18.0),
    ]
    radius_m = 520.0
    for idx, (u_type, spd) in enumerate(fleet_types):
        angle_rad = math.radians(idx * 45.0)
        start = _pt(-radius_m * math.cos(angle_rad), -radius_m * math.sin(angle_rad))
        goal = _pt(radius_m * math.cos(angle_rad), radius_m * math.sin(angle_rad))
        alt = 90.0 if idx % 2 == 0 else 94.0
        s9_uavs.append(
            SimUAVSpec(
                uav_id=f"SWARM-{idx + 1:02d}",
                uav_type=u_type,  # type: ignore[arg-type]
                start_lat=start[0],
                start_lon=start[1],
                start_alt_m=alt,
                goal_lat=goal[0],
                goal_lon=goal[1],
                goal_alt_m=alt,
                cruise_speed_mps=spd,
            )
        )
    stress.append(
        ScenarioDefinition(
            scenario_id="S09_DENSE_8UAV_SWARM_STAR",
            name="Stress: Hội tụ 8 UAV đa chủng loại",
            description="8 UAV (Multirotor, VTOL, Fixed-Wing) đồng thời hội tụ xuyên tâm ở 90-94m AGL.",
            expected_conflict=True,
            safety_config=default_cfg,
            duration_s=110.0,
            tier="stress",
            seed=109,
            uavs=s9_uavs,
        )
    )

    # S10: 4 UAVs crossing inside a tight 140m-wide corridor squeezed between two flanking 3D NFZs + low ceiling
    nfz_north = RestrictedZonePayload(
        zone_id="NFZ-CORRIDOR-NORTH",
        name="Vùng cấm Bắc hành lang Sông Hàn",
        type="NO_FLY_ZONE",
        min_altitude_m=0.0,
        max_altitude_m=160.0,
        polygon=_rect_polygon(-280.0, 280.0, 75.0, 260.0),
        active=True,
    )
    nfz_south = RestrictedZonePayload(
        zone_id="NFZ-CORRIDOR-SOUTH",
        name="Vùng cấm Nam hành lang Sông Hàn",
        type="NO_FLY_ZONE",
        min_altitude_m=0.0,
        max_altitude_m=160.0,
        polygon=_rect_polygon(-280.0, 280.0, -260.0, -75.0),
        active=True,
    )
    s10_a0, s10_a1 = _pt(-540, -25), _pt(540, -25)
    s10_b0, s10_b1 = _pt(540, -20), _pt(-540, -20)
    s10_c0, s10_c1 = _pt(-430, 25), _pt(430, 25)
    s10_d0, s10_d1 = _pt(430, 20), _pt(-430, 20)
    stress.append(
        ScenarioDefinition(
            scenario_id="S10_NFZ_BOTTLENECK_CORRIDOR",
            name="Stress: Nút thắt hành lang kẹp 2 NFZ + trần thấp",
            description="4 UAV xuất phát an toàn rồi hội tụ đối đầu trong khe hẹp 150m giữa 2 NFZ 3D và trần bay giới hạn 115m AGL.",
            expected_conflict=True,
            safety_config=tight_ceiling_cfg,
            restricted_zones=[nfz_north, nfz_south],
            duration_s=105.0,
            tier="stress",
            seed=110,
            uavs=[
                SimUAVSpec("COR-E1", "MULTIROTOR", s10_a0[0], s10_a0[1], 76.0, s10_a1[0], s10_a1[1], 76.0, 15.0),
                SimUAVSpec("COR-W1", "MULTIROTOR", s10_b0[0], s10_b0[1], 76.0, s10_b1[0], s10_b1[1], 76.0, 15.0),
                SimUAVSpec("COR-E2", "VTOL", s10_c0[0], s10_c0[1], 95.0, s10_c1[0], s10_c1[1], 95.0, 14.0),
                SimUAVSpec("COR-W2", "MULTIROTOR", s10_d0[0], s10_d0[1], 95.0, s10_d1[0], s10_d1[1], 95.0, 14.0),
            ],
        )
    )

    # S11: Wind gusts + GPS/velocity noise + 1.0s telemetry latency
    s11_1a, s11_1b = _pt(-460, 0), _pt(460, 0)
    s11_2a, s11_2b = _pt(460, 0), _pt(-460, 0)
    s11_3a, s11_3b = _pt(0, -460), _pt(0, 460)
    s11_4a, s11_4b = _pt(0, 460), _pt(0, -460)
    stress.append(
        ScenarioDefinition(
            scenario_id="S11_WIND_GUST_AND_TELEMETRY_NOISE",
            name="Stress: Gió giật + Nhiễu GPS/Vận tốc + Trễ 1.0s",
            description="4 UAV giao cắt dưới gió ngang giật (±2.2 m/s), nhiễu GPS 4.5m, nhiễu hướng 6° và trễ telemetry 1.0s.",
            expected_conflict=True,
            safety_config=default_cfg,
            duration_s=95.0,
            wind_noise_std_mps=2.2,
            position_noise_std_m=4.5,
            velocity_noise_std_mps=1.5,
            heading_noise_std_deg=6.0,
            telemetry_delay_steps=2,
            tier="stress",
            seed=111,
            uavs=[
                SimUAVSpec("NOISE-1", "MULTIROTOR", s11_1a[0], s11_1a[1], 88.0, s11_1b[0], s11_1b[1], 88.0, 14.0, wind_east_mps=1.8, wind_north_mps=-1.2),
                SimUAVSpec("NOISE-2", "MULTIROTOR", s11_2a[0], s11_2a[1], 88.0, s11_2b[0], s11_2b[1], 88.0, 14.0, wind_east_mps=1.8, wind_north_mps=-1.2),
                SimUAVSpec("NOISE-3", "VTOL", s11_3a[0], s11_3a[1], 90.0, s11_3b[0], s11_3b[1], 90.0, 15.0, wind_east_mps=1.8, wind_north_mps=-1.2),
                SimUAVSpec("NOISE-4", "MULTIROTOR", s11_4a[0], s11_4a[1], 90.0, s11_4b[0], s11_4b[1], 90.0, 14.0, wind_east_mps=1.8, wind_north_mps=-1.2),
            ],
        )
    )

    # S12: Cascading secondary conflict chain (head-on + flanking UAVs + overhead cap + Southern NFZ)
    nfz_flank = RestrictedZonePayload(
        zone_id="NFZ-SOUTH-CHAIN",
        name="Vùng cấm chặn rẽ phải phía Nam",
        type="NO_FLY_ZONE",
        min_altitude_m=0.0,
        max_altitude_m=160.0,
        polygon=_rect_polygon(-180.0, 180.0, -190.0, -55.0),
        active=True,
    )
    s12_1a, s12_1b = _pt(-450, 0), _pt(450, 0)
    s12_2a, s12_2b = _pt(450, 0), _pt(-450, 0)
    s12_3a, s12_3b = _pt(-450, 85), _pt(450, 85)
    s12_4a, s12_4b = _pt(0, -450), _pt(0, 450)
    s12_5a, s12_5b = _pt(-350, 150), _pt(350, -150)
    stress.append(
        ScenarioDefinition(
            scenario_id="S12_CASCADING_SECONDARY_CHAIN",
            name="Stress: Xung đột dây chuyền đa lớp + NFZ chặn cánh",
            description="Đối đầu bị chặn phía Nam bởi NFZ, phía Bắc bởi UAV song song và trên đầu bởi UAV tầng 108m.",
            expected_conflict=True,
            safety_config=default_cfg,
            restricted_zones=[nfz_flank],
            duration_s=95.0,
            wind_noise_std_mps=0.8,
            tier="stress",
            seed=112,
            uavs=[
                SimUAVSpec("CHAIN-A", "MULTIROTOR", s12_1a[0], s12_1a[1], 85.0, s12_1b[0], s12_1b[1], 85.0, 14.0),
                SimUAVSpec("CHAIN-B", "MULTIROTOR", s12_2a[0], s12_2a[1], 85.0, s12_2b[0], s12_2b[1], 85.0, 14.0),
                SimUAVSpec("CHAIN-NORTH", "MULTIROTOR", s12_3a[0], s12_3a[1], 85.0, s12_3b[0], s12_3b[1], 85.0, 14.0),
                SimUAVSpec("CHAIN-CAP", "VTOL", s12_4a[0], s12_4a[1], 108.0, s12_4b[0], s12_4b[1], 108.0, 15.0),
                SimUAVSpec("CHAIN-DIAG", "MULTIROTOR", s12_5a[0], s12_5a[1], 95.0, s12_5b[0], s12_5b[1], 95.0, 14.0),
            ],
        )
    )

    # S13: Mixed high-speed Fixed-Wings (stall 12 m/s, limited turn rate 35 deg/s) + Multirotors
    s13_uavs: List[SimUAVSpec] = []
    fw_specs = [
        ("FW-01", (-620, -100), (620, 100), 90.0, 24.0),
        ("FW-02", (620, -100), (-620, 100), 92.0, 25.0),
        ("FW-03", (0, -640), (0, 640), 88.0, 24.0),
    ]
    mr_specs = [
        ("MR-01", (-360, 220), (360, -220), 90.0, 13.0),
        ("MR-02", (360, 220), (-360, -220), 92.0, 13.0),
        ("MR-03", (-380, 0), (380, 0), 88.0, 12.0),
    ]
    for uid, p0, p1, alt, spd in fw_specs:
        a, b = _pt(p0[0], p0[1]), _pt(p1[0], p1[1])
        s13_uavs.append(SimUAVSpec(uid, "FIXED_WING", a[0], a[1], alt, b[0], b[1], alt, spd))
    for uid, p0, p1, alt, spd in mr_specs:
        a, b = _pt(p0[0], p0[1]), _pt(p1[0], p1[1])
        s13_uavs.append(SimUAVSpec(uid, "MULTIROTOR", a[0], a[1], alt, b[0], b[1], alt, spd))
    stress.append(
        ScenarioDefinition(
            scenario_id="S13_MIXED_FIXED_WING_HIGH_SPEED",
            name="Stress: 6 UAV hỗn hợp Fixed-Wing tốc độ cao (25 m/s)",
            description="3 Fixed-Wing tốc độ cao (stall 12 m/s, tốc độ ngoặt chậm) cắt chéo 3 Multirotor ở 88-92m.",
            expected_conflict=True,
            safety_config=SafetyConfigPayload(
                horizontal_separation_m=50.0,
                vertical_separation_m=15.0,
                lookahead_window_s=60.0,
                time_warning_s=45.0,
                time_critical_s=20.0,
                min_altitude_m=20.0,
                max_altitude_m=125.0,
                nfz_safety_buffer_m=10.0,
            ),
            duration_s=95.0,
            tier="stress",
            seed=113,
            uavs=s13_uavs,
        )
    )

    # S14: Dense 12-UAV Urban Delivery Grid + Central NFZ
    nfz_urban = RestrictedZonePayload(
        zone_id="NFZ-URBAN-HUB",
        name="Vùng cấm trung tâm đô thị Đà Nẵng",
        type="NO_FLY_ZONE",
        min_altitude_m=0.0,
        max_altitude_m=160.0,
        polygon=_rect_polygon(-65.0, 65.0, -65.0, 65.0),
        active=True,
    )
    s14_uavs: List[SimUAVSpec] = []
    # 6 East/West delivery lanes
    ew_lanes = [(-220, 80.0, 1), (-110, 82.0, -1), (0, 85.0, 1), (110, 85.0, -1), (220, 88.0, 1), (-40, 92.0, -1)]
    for i, (y_off, alt, direction) in enumerate(ew_lanes):
        p0 = _pt(-560 * direction, y_off)
        p1 = _pt(560 * direction, y_off)
        s14_uavs.append(
            SimUAVSpec(
                f"GRID-EW-{i + 1:02d}",
                "MULTIROTOR" if i % 2 == 0 else "VTOL",
                p0[0], p0[1], alt, p1[0], p1[1], alt,
                14.0 + (i % 3),
            )
        )
    # 6 North/South delivery lanes
    ns_lanes = [(-220, 82.0, 1), (-110, 85.0, -1), (0, 85.0, 1), (110, 88.0, -1), (220, 80.0, 1), (45, 92.0, -1)]
    for i, (x_off, alt, direction) in enumerate(ns_lanes):
        p0 = _pt(x_off, -560 * direction)
        p1 = _pt(x_off, 560 * direction)
        s14_uavs.append(
            SimUAVSpec(
                f"GRID-NS-{i + 1:02d}",
                "MULTIROTOR" if i % 2 == 1 else "VTOL",
                p0[0], p0[1], alt, p1[0], p1[1], alt,
                13.5 + (i % 3),
            )
        )
    stress.append(
        ScenarioDefinition(
            scenario_id="S14_DENSE_12UAV_URBAN_GRID",
            name="Stress: Lưới giao hàng đô thị 12 UAV + NFZ trung tâm",
            description="12 UAV bay lưới giao cắt Đông-Tây & Bắc-Nam quanh vùng cấm trung tâm kèm nhiễu gió 1.0 m/s.",
            expected_conflict=True,
            safety_config=default_cfg,
            restricted_zones=[nfz_urban],
            duration_s=115.0,
            wind_noise_std_mps=1.0,
            tier="stress",
            seed=114,
            uavs=s14_uavs,
        )
    )

    return stress


def get_all_scenarios() -> List[ScenarioDefinition]:
    """Returns all 14 benchmark scenarios: 8 canonical standard + 6 high-stress."""
    return get_standard_scenarios() + get_stress_scenarios()
