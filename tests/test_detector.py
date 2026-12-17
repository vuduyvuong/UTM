"""Tests for 3D Cylindrical Conflict Detector & Predictive NFZ Detection."""

import datetime

from app.core.conflict_detector import ConflictDetector, classify_encounter_geometry
from app.models.schemas import (
    GeoPosition3D,
    ObservedUAVStatePayload,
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
    v_speed_mps: float | None = None,
    alt_ref: str = "AGL",
    freshness: str = "FRESH",
    confidence: str = "HIGH",
    uav_type: str = "MULTIROTOR",
) -> ObservedUAVStatePayload:
    return ObservedUAVStatePayload(
        uav_id=uav_id,
        position=GeoPosition3D(
            latitude=lat,
            longitude=lon,
            altitude_m=alt_m,
            altitude_reference=alt_ref,
        ),
        velocity=VelocityVector3D(
            ground_speed_mps=speed_mps,
            heading_deg=hdg_deg,
            vertical_speed_mps=v_speed_mps,
        ),
        timestamp=datetime.datetime.now(datetime.timezone.utc).isoformat(),
        freshness=freshness,
        confidence=confidence,
        uav_type=uav_type,
    )


def test_parallel_safe_no_conflict():
    detector = ConflictDetector()
    u1 = make_uav("UAV-01", 16.0500, 108.2000, 100.0, 14.0, 90.0)
    u2 = make_uav("UAV-02", 16.0550, 108.2000, 100.0, 14.0, 90.0)  # ~555m north
    assert detector.detect_conflicts({"UAV-01": u1, "UAV-02": u2}) == []


def test_temporal_separation_no_conflict():
    detector = ConflictDetector(lookahead_window_s=60.0)
    u1 = make_uav("UAV-01", 16.0500, 108.2000, 100.0, 10.0, 0.0)
    u2 = make_uav("UAV-02", 16.0428, 108.2000, 100.0, 10.0, 0.0)  # ~800m behind at identical speed
    assert detector.detect_conflicts({"UAV-01": u1, "UAV-02": u2}) == []


def test_vertical_separation_safe():
    detector = ConflictDetector()
    u1 = make_uav("UAV-01", 16.0500, 108.2000, 80.0, 12.0, 90.0)
    u2 = make_uav("UAV-02", 16.0500, 108.2030, 130.0, 12.0, 270.0)
    assert detector.detect_conflicts({"UAV-01": u1, "UAV-02": u2}) == []


def test_head_on_conflict_and_stable_id():
    detector = ConflictDetector()
    u1 = make_uav("UAV-01", 16.0500, 108.2000, 100.0, 10.0, 90.0)
    u2 = make_uav("UAV-02", 16.0500, 108.2028, 100.0, 10.0, 270.0)
    conflicts = detector.detect_conflicts({"UAV-02": u2, "UAV-01": u1})
    assert len(conflicts) == 1
    c = conflicts[0]
    assert c.conflict_id == "CONF-UAV-01-UAV-02"
    assert c.conflict_type == "UAV_UAV"
    assert c.encounter_geometry == "HEAD_ON"
    assert c.severity == "CRITICAL"
    assert c.cpa_horizontal_distance_m < 50.0
    assert c.time_to_los_seconds is not None and c.time_to_los_seconds < c.time_to_cpa_seconds


def test_climbing_cylindrical_conflict_detected():
    """Catches vertical crossing inside horizontal cylinder even when altitudes differ at t=0."""
    detector = ConflictDetector(horizontal_threshold_m=50.0, vertical_threshold_m=15.0)
    # 300m apart head-on -> meet horizontally at t=15s; u1 climbs from 70m -> 100m at +2m/s
    u1 = make_uav("UAV-01", 16.0500, 108.2000, 70.0, 10.0, 90.0, v_speed_mps=2.0)
    u2 = make_uav("UAV-02", 16.0500, 108.2028, 100.0, 10.0, 270.0, v_speed_mps=0.0)
    conflicts = detector.detect_conflicts({"UAV-01": u1, "UAV-02": u2})
    assert len(conflicts) == 1
    assert conflicts[0].cpa_vertical_distance_m < 15.0


def test_stale_or_lost_gating():
    detector = ConflictDetector()
    u1 = make_uav("UAV-01", 16.0500, 108.2000, 100.0, 10.0, 90.0, freshness="LOST")
    u2 = make_uav("UAV-02", 16.0500, 108.2015, 100.0, 10.0, 270.0, freshness="FRESH")
    assert detector.detect_conflicts({"UAV-01": u1, "UAV-02": u2}) == []


def test_agl_vs_msl_alignment_flag():
    detector = ConflictDetector()
    u1 = make_uav("UAV-01", 16.0500, 108.2000, 100.0, 10.0, 90.0, alt_ref="AGL")
    u2 = make_uav("UAV-02", 16.0500, 108.2025, 100.0, 10.0, 270.0, alt_ref="AMSL")
    assert u2.position.altitude_reference == "MSL"
    conflicts = detector.detect_conflicts({"UAV-01": u1, "UAV-02": u2})
    assert len(conflicts) == 1
    assert conflicts[0].requires_altitude_alignment is True


def test_dynamic_safety_config_override():
    detector = ConflictDetector(horizontal_threshold_m=50.0)
    # 90m parallel separation: safe at 50m threshold, conflict at 120m threshold
    u1 = make_uav("UAV-01", 16.0500, 108.2000, 100.0, 10.0, 90.0)
    u2 = make_uav("UAV-02", 16.0508, 108.2000, 100.0, 10.0, 90.0)  # ~89m north
    assert detector.detect_conflicts({"UAV-01": u1, "UAV-02": u2}) == []

    strict_cfg = SafetyConfigPayload(horizontal_separation_m=120.0, vertical_separation_m=20.0)
    conflicts = detector.detect_conflicts({"UAV-01": u1, "UAV-02": u2}, safety_config=strict_cfg)
    assert len(conflicts) == 1


def test_predictive_nfz_conflict_detected():
    detector = ConflictDetector()
    # UAV flying East straight toward NFZ polygon
    u1 = make_uav("UAV-01", 16.0610, 108.2210, 80.0, 14.0, 90.0)
    nfz = RestrictedZonePayload(
        zone_id="NFZ-01",
        name="Cấm bay thử nghiệm",
        type="NO_FLY_ZONE",
        min_altitude_m=0.0,
        max_altitude_m=150.0,
        polygon=[
            [108.2230, 16.0600],
            [108.2260, 16.0600],
            [108.2260, 16.0620],
            [108.2230, 16.0620],
        ],
    )
    conflicts = detector.detect_conflicts({"UAV-01": u1}, restricted_zones=[nfz])
    assert len(conflicts) == 1
    c = conflicts[0]
    assert c.conflict_type == "UAV_NFZ"
    assert c.zone_id == "NFZ-01"
    assert c.encounter_geometry == "NFZ_INTRUSION"


def test_encounter_geometry_classification():
    # UAV-A heads North, UAV-B approaches from East heading West -> B is on A's right
    u_a = make_uav("UAV-A", 16.0500, 108.2000, 100.0, 12.0, 0.0)
    u_b = make_uav("UAV-B", 16.0520, 108.2020, 100.0, 12.0, 270.0)
    assert classify_encounter_geometry(u_a, u_b) == "CROSSING_RIGHT"
