"""Tests for Safety Shield, Rule-Based Right-of-Way Solver, 3D Velocity Obstacle Solver, and Hybrid Solver."""

import datetime

from app.core.conflict_detector import ConflictDetector
from app.core.safety_shield import SafetyShield
from app.core.solvers.hybrid_solver import HybridDeterministicSolver
from app.core.solvers.rule_based_solver import RuleBasedRightOfWaySolver
from app.core.solvers.velocity_obstacle_solver import VelocityObstacle3DSolver
from app.core.trajectory_predictor import TrajectoryPredictor
from app.models.schemas import (
    GeoPosition3D,
    ObservedUAVStatePayload,
    ResolutionAdjustment,
    RestrictedZonePayload,
    SafetyConfigPayload,
    VelocityVector3D,
)


def make_uav(
    uav_id: str,
    lat: float,
    lon: float,
    alt_m: float,
    speed_mps: float,
    hdg_deg: float,
    uav_type: str = "MULTIROTOR",
) -> ObservedUAVStatePayload:
    return ObservedUAVStatePayload(
        uav_id=uav_id,
        position=GeoPosition3D(latitude=lat, longitude=lon, altitude_m=alt_m, altitude_reference="AGL"),
        velocity=VelocityVector3D(ground_speed_mps=speed_mps, heading_deg=hdg_deg, vertical_speed_mps=0.0),
        timestamp=datetime.datetime.now(datetime.timezone.utc).isoformat(),
        freshness="FRESH",
        confidence="HIGH",
        uav_type=uav_type,
    )


def test_safety_shield_rejects_fixed_wing_stall():
    detector = ConflictDetector()
    shield = SafetyShield()
    fw = make_uav("UAV-FW", 16.0500, 108.2000, 90.0, 20.0, 90.0, uav_type="FIXED_WING")
    other = make_uav("UAV-02", 16.0500, 108.2030, 90.0, 15.0, 270.0)
    conflict = detector.detect_conflicts({"UAV-FW": fw, "UAV-02": other})[0]

    slow_adj = ResolutionAdjustment(action_type="SPEED_CHANGE", target_ground_speed_mps=6.0, speed_delta_mps=-14.0)
    traj = TrajectoryPredictor.project_maneuver_trajectory(fw, slow_adj)
    out = shield.validate(fw, {"UAV-FW": fw, "UAV-02": other}, conflict, slow_adj, traj)
    assert out.constraint_check.within_performance_envelope is False
    assert out.constraint_check.is_feasible is False


def test_safety_shield_rejects_secondary_conflict():
    detector = ConflictDetector()
    shield = SafetyShield()
    u1 = make_uav("UAV-01", 16.0500, 108.2000, 85.0, 10.0, 90.0)
    u2 = make_uav("UAV-02", 16.0500, 108.2028, 85.0, 10.0, 270.0)
    u3 = make_uav("UAV-03", 16.0500, 108.2014, 115.0, 0.0, 0.0)  # Hovering at 115m directly above CPA
    states = {"UAV-01": u1, "UAV-02": u2, "UAV-03": u3}
    conflict = detector.detect_conflicts(states)[0]

    # Climbing +30m to 115m solves u2 but hits u3!
    climb_adj = ResolutionAdjustment(action_type="ALTITUDE_CHANGE", target_altitude_m=115.0, altitude_delta_m=30.0)
    traj = TrajectoryPredictor.project_maneuver_trajectory(u1, climb_adj)
    out = shield.validate(u1, states, conflict, climb_adj, traj)
    assert out.constraint_check.causes_secondary_conflict is True
    assert out.constraint_check.is_feasible is False


def test_safety_shield_enforces_altitude_ceiling():
    detector = ConflictDetector()
    cfg = SafetyConfigPayload(max_altitude_m=120.0)
    shield = SafetyShield(max_altitude_m=120.0)
    u1 = make_uav("UAV-01", 16.0500, 108.2000, 110.0, 12.0, 90.0)
    u2 = make_uav("UAV-02", 16.0500, 108.2030, 110.0, 12.0, 270.0)
    conflict = detector.detect_conflicts({"UAV-01": u1, "UAV-02": u2}, safety_config=cfg)[0]

    climb_over = ResolutionAdjustment(action_type="ALTITUDE_CHANGE", target_altitude_m=140.0, altitude_delta_m=30.0)
    traj = TrajectoryPredictor.project_maneuver_trajectory(u1, climb_over)
    out = shield.validate(u1, {"UAV-01": u1, "UAV-02": u2}, conflict, climb_over, traj, safety_config=cfg)
    assert out.constraint_check.within_altitude_bounds is False
    assert out.constraint_check.is_feasible is False


def test_all_three_deterministic_solvers_resolve_head_on_without_fake_ai():
    detector = ConflictDetector()
    shield = SafetyShield()
    u1 = make_uav("UAV-01", 16.0610, 108.2200, 90.0, 14.0, 90.0)
    u2 = make_uav("UAV-02", 16.0610, 108.2245, 90.0, 14.0, 270.0)
    states = {"UAV-01": u1, "UAV-02": u2}
    conflict = detector.detect_conflicts(states)[0]

    for solver in (RuleBasedRightOfWaySolver(), VelocityObstacle3DSolver(), HybridDeterministicSolver()):
        options = solver.solve(conflict, states, shield=shield)
        feasible = [o for o in options if o.constraint_check.is_feasible]
        assert len(feasible) >= 1, f"{solver.name} produced no feasible option"
        best = feasible[0]
        assert best.composite_rank_score > 0.5
        assert "AI Assisted" not in best.selection_rationale
        assert "safety_margin" in best.score_breakdown


def test_solvers_resolve_nfz_intrusion():
    detector = ConflictDetector()
    shield = SafetyShield()
    u1 = make_uav("UAV-NFZ", 16.0610, 108.2210, 80.0, 14.0, 90.0)
    nfz = RestrictedZonePayload(
        zone_id="NFZ-TEST",
        name="Vùng cấm bay",
        type="NO_FLY_ZONE",
        min_altitude_m=0.0,
        max_altitude_m=160.0,
        polygon=[
            [108.2235, 16.0602],
            [108.2255, 16.0602],
            [108.2255, 16.0618],
            [108.2235, 16.0618],
        ],
    )
    states = {"UAV-NFZ": u1}
    conflicts = detector.detect_conflicts(states, restricted_zones=[nfz])
    assert len(conflicts) == 1

    hybrid = HybridDeterministicSolver()
    options = hybrid.solve(conflicts[0], states, restricted_zones=[nfz], shield=shield)
    feasible = [o for o in options if o.constraint_check.is_feasible]
    assert len(feasible) >= 1
    assert feasible[0].constraint_check.breaches_restricted_zone is False


def test_vo_far_neighbor_culling_preserves_nearby_and_drops_distant():
    u_ego = make_uav("UAV-EGO", 16.0610, 108.2200, 90.0, 15.0, 90.0)
    u_near = make_uav("UAV-NEAR", 16.0610, 108.2260, 90.0, 15.0, 270.0)  # ~640m away (reachable)
    u_far = make_uav("UAV-FAR", 16.1200, 108.3000, 90.0, 15.0, 270.0)    # >10km away (unreachable in 60s)
    states = {"UAV-EGO": u_ego, "UAV-NEAR": u_near, "UAV-FAR": u_far}

    kept = VelocityObstacle3DSolver._cull_neighbors(
        target=u_ego,
        uav_states=states,
        h_eff=57.5,
        lookahead_s=60.0,
        max_cand_speed=19.0,
    )
    kept_ids = [u.uav_id for u in kept]
    assert "UAV-NEAR" in kept_ids
    assert "UAV-FAR" not in kept_ids


def test_climbing_uav_speed_change_preserves_vz_and_rejects_head_on():
    detector = ConflictDetector()
    shield = SafetyShield()
    # Both UAVs are climbing at +3.5 m/s head-on at the exact same altitude (82m)
    u1 = make_uav("UAV-CLIMB-1", 16.0610, 108.2320, 82.0, 13.0, 90.0)
    u2 = make_uav("UAV-CLIMB-2", 16.0610, 108.2380, 82.0, 13.0, 270.0)
    u1.velocity.vertical_speed_mps = 3.5
    u2.velocity.vertical_speed_mps = 3.5
    states = {"UAV-CLIMB-1": u1, "UAV-CLIMB-2": u2}

    conflicts = detector.detect_conflicts(states)
    assert len(conflicts) == 1

    # SPEED_CHANGE does not alter altitude -> projected trajectory must keep climbing (+3.5 m/s)
    speed_adj = ResolutionAdjustment(
        action_type="SPEED_CHANGE",
        target_ground_speed_mps=10.0,
        speed_delta_mps=-3.0,
    )
    traj = TrajectoryPredictor.project_maneuver_trajectory(u1, speed_adj, duration_s=20.0, step_s=2.0)
    assert traj[-1].altitude_m > u1.position.altitude_m + 50.0

    # Because both UAVs keep climbing together head-on, SPEED_CHANGE alone cannot resolve the conflict
    val = shield.validate(
        target_uav=u1,
        other_uav_states=states,
        conflict=conflicts[0],
        adjustment=speed_adj,
        projected_trajectory=traj,
    )
    assert val.constraint_check.resolves_primary_conflict is False
    assert val.constraint_check.is_feasible is False
