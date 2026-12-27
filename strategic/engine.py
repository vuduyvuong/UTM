"""
Khối 3 — Deterministic 4D Strategic Conflict Detection & Resolution Engine.

Uses the exact same Da Nang ENU coordinate origin (16.054 N, 108.2305 E) shared with
Khối 2 (Gazebo/PX4), Khối 4 (3D WebGL), and Khối 5 (Tactical Deconfliction).
"""

from __future__ import annotations

import math
import time
from datetime import datetime, timedelta, timezone
from typing import List, Optional, Tuple

from .schemas import (
    FlightPlan4D,
    Geozone4D,
    SafetyConfig4D,
    StrategicCheckRequest,
    StrategicCheckResponse,
    StrategicConflict,
    StrategicSuggestion,
    Waypoint4D,
)

# Shared Da Nang ENU origin (matches utm-3d/public/models/danang_map/manifest.json)
ORIGIN_LAT = 16.054
ORIGIN_LON = 108.2305
METERS_PER_DEG_LAT = 111320.0
METERS_PER_DEG_LON = 111320.0 * math.cos(math.radians(ORIGIN_LAT))


def latlon_to_enu(lat: float, lon: float) -> Tuple[float, float]:
    return (lon - ORIGIN_LON) * METERS_PER_DEG_LON, (lat - ORIGIN_LAT) * METERS_PER_DEG_LAT


def enu_to_latlon(x: float, y: float) -> Tuple[float, float]:
    return ORIGIN_LAT + y / METERS_PER_DEG_LAT, ORIGIN_LON + x / METERS_PER_DEG_LON


def parse_utc(ts: str) -> datetime:
    raw = (ts or "").strip()
    if raw.endswith("Z"):
        raw = raw[:-1] + "+00:00"
    dt = datetime.fromisoformat(raw)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def fmt_utc(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def normalize_plan_4d(plan: FlightPlan4D) -> Tuple[List[Tuple[float, float, float, float]], datetime, datetime]:
    """
    Converts a FlightPlan4D into a chronologically ordered list of ENU 4D nodes:
        [(t_epoch_sec, x_m, y_m, alt_m), ...]
    Auto-interpolates waypoint timestamps proportionally by 3D distance if any `time` is omitted.
    """
    start_dt = parse_utc(plan.startTimeUtc)
    end_dt = parse_utc(plan.endTimeUtc)
    if end_dt <= start_dt:
        end_dt = start_dt + timedelta(seconds=60)

    wps = plan.waypoints
    if not wps:
        return [], start_dt, end_dt

    enu_pts = [(*latlon_to_enu(w.latitude, w.longitude), float(w.altitude)) for w in wps]
    if len(enu_pts) == 1:
        x, y, z = enu_pts[0]
        return [(start_dt.timestamp(), x, y, z), (end_dt.timestamp(), x, y, z)], start_dt, end_dt

    # Check if every waypoint already has a valid monotonically non-decreasing timestamp
    parsed_times: List[Optional[float]] = []
    all_have_time = True
    for w in wps:
        if w.time:
            try:
                parsed_times.append(parse_utc(w.time).timestamp())
                continue
            except Exception:
                pass
        all_have_time = False
        parsed_times.append(None)

    if all_have_time and all(
        parsed_times[i] <= parsed_times[i + 1] for i in range(len(parsed_times) - 1)  # type: ignore[operator]
    ):
        nodes = [(float(parsed_times[i]), enu_pts[i][0], enu_pts[i][1], enu_pts[i][2]) for i in range(len(enu_pts))]
        return nodes, start_dt, end_dt

    # Auto-interpolate timestamps by cumulative 3D path distance
    cum_dist = [0.0]
    for i in range(1, len(enu_pts)):
        dx = enu_pts[i][0] - enu_pts[i - 1][0]
        dy = enu_pts[i][1] - enu_pts[i - 1][1]
        dz = enu_pts[i][2] - enu_pts[i - 1][2]
        cum_dist.append(cum_dist[-1] + math.sqrt(dx * dx + dy * dy + dz * dz))

    total_dist = cum_dist[-1]
    t0 = start_dt.timestamp()
    span = max(1.0, (end_dt - start_dt).total_seconds())
    nodes: List[Tuple[float, float, float, float]] = []
    for i, (x, y, z) in enumerate(enu_pts):
        frac = (cum_dist[i] / total_dist) if total_dist > 1e-3 else (i / max(1, len(enu_pts) - 1))
        nodes.append((t0 + frac * span, x, y, z))
    return nodes, start_dt, end_dt


def sample_position_at(nodes: List[Tuple[float, float, float, float]], t: float) -> Optional[Tuple[float, float, float]]:
    """Linearly interpolates (x, y, alt) along 4D nodes at epoch time `t`."""
    if not nodes or t < nodes[0][0] or t > nodes[-1][0]:
        return None
    if len(nodes) == 1:
        return nodes[0][1], nodes[0][2], nodes[0][3]
    for i in range(len(nodes) - 1):
        t0, x0, y0, z0 = nodes[i]
        t1, x1, y1, z1 = nodes[i + 1]
        if t0 <= t <= t1:
            if t1 - t0 < 1e-6:
                return x1, y1, z1
            u = (t - t0) / (t1 - t0)
            return x0 + u * (x1 - x0), y0 + u * (y1 - y0), z0 + u * (z1 - z0)
    return nodes[-1][1], nodes[-1][2], nodes[-1][3]


def shift_plan(plan: FlightPlan4D, delay_sec: int = 0, alt_delta_m: float = 0.0) -> FlightPlan4D:
    """Returns a deep-copied FlightPlan4D shifted in time (delay_sec) and/or altitude (alt_delta_m)."""
    start_dt = parse_utc(plan.startTimeUtc) + timedelta(seconds=delay_sec)
    end_dt = parse_utc(plan.endTimeUtc) + timedelta(seconds=delay_sec)
    new_wps: List[Waypoint4D] = []
    for wp in plan.waypoints:
        new_time = fmt_utc(parse_utc(wp.time) + timedelta(seconds=delay_sec)) if wp.time else None
        new_wps.append(
            Waypoint4D(
                seq=wp.seq,
                name=wp.name,
                latitude=wp.latitude,
                longitude=wp.longitude,
                altitude=round(max(10.0, wp.altitude + alt_delta_m), 1),
                time=new_time,
            )
        )
    return FlightPlan4D(
        flightId=plan.flightId,
        serialNumber=plan.serialNumber,
        altitudeReference=plan.altitudeReference,
        startTimeUtc=fmt_utc(start_dt),
        endTimeUtc=fmt_utc(end_dt),
        cruiseSpeedMps=plan.cruiseSpeedMps,
        waypoints=new_wps,
    )


def detect_4d_conflicts(
    candidate: FlightPlan4D,
    existing_plans: List[FlightPlan4D],
    geozones: List[Geozone4D],
    cfg: SafetyConfig4D,
    step_sec: float = 1.0,
) -> List[StrategicConflict]:
    """Detects all 4D UAV-UAV and UAV-NFZ strategic conflicts for `candidate`."""
    conflicts: List[StrategicConflict] = []
    c_nodes, c_start, c_end = normalize_plan_4d(candidate)
    if not c_nodes:
        return conflicts

    c_t0 = c_nodes[0][0]
    c_t1 = c_nodes[-1][0]

    # 1. Check NFZ / Restricted Zone breaches along candidate 4D trajectory
    nfz_zones = [
        (z, *latlon_to_enu(z.centerLat, z.centerLng))
        for z in geozones
        if z.zoneType.upper() in ("NFZ", "TFR_UVR")
    ]
    for z, zx, zy in nfz_zones:
        worst: Optional[Tuple[float, float, float, float, float]] = None  # (d_h, t, x, y, alt)
        t = c_t0
        while t <= c_t1 + 1e-6:
            pos = sample_position_at(c_nodes, min(t, c_t1))
            if pos is not None:
                px, py, palt = pos
                if z.minAltitudeM <= palt <= z.maxAltitudeM:
                    dh = math.hypot(px - zx, py - zy)
                    if dh < z.radiusMeters:
                        if worst is None or dh < worst[0]:
                            worst = (dh, t, px, py, palt)
            t += step_sec
        if worst is not None:
            dh, wt, wx, wy, walt = worst
            wlat, wlon = enu_to_latlon(wx, wy)
            conflicts.append(
                StrategicConflict(
                    type="NFZ_BREACH",
                    withZoneCode=z.code,
                    conflictTimeUtc=fmt_utc(datetime.fromtimestamp(wt, tz=timezone.utc)),
                    minHorizontalM=round(dh, 1),
                    minVerticalM=0.0,
                    latitude=round(wlat, 6),
                    longitude=round(wlon, 6),
                    altitudeM=round(walt, 1),
                    message=f"Lộ trình 4D xâm nhập vùng cấm '{z.name or z.code}' ({z.code}) tại độ cao {walt:.0f}m AGL",
                )
            )

    # 2. Check 4D spatiotemporal overlap with each approved flight plan
    buf = float(cfg.timeBufferSec)
    for other in existing_plans:
        if other.flightId == candidate.flightId:
            continue
        o_nodes, _, _ = normalize_plan_4d(other)
        if not o_nodes:
            continue
        o_t0, o_t1 = o_nodes[0][0], o_nodes[-1][0]
        # Coarse temporal overlap filter
        if c_t1 + buf < o_t0 or o_t1 + buf < c_t0:
            continue

        ov_start = max(c_t0, o_t0)
        ov_end = min(c_t1, o_t1)
        if ov_end < ov_start:
            continue

        worst_pair: Optional[Tuple[float, float, float, float, float, float]] = None
        t = ov_start
        while t <= ov_end + 1e-6:
            tt = min(t, ov_end)
            p1 = sample_position_at(c_nodes, tt)
            p2 = sample_position_at(o_nodes, tt)
            if p1 is not None and p2 is not None:
                dh = math.hypot(p1[0] - p2[0], p1[1] - p2[1])
                dv = abs(p1[2] - p2[2])
                if dh < cfg.horizontalSeparationM and dv < cfg.verticalSeparationM:
                    if worst_pair is None or dh < worst_pair[0]:
                        worst_pair = (dh, dv, tt, p1[0], p1[1], p1[2])
            t += step_sec

        if worst_pair is not None:
            dh, dv, wt, wx, wy, walt = worst_pair
            wlat, wlon = enu_to_latlon(wx, wy)
            other_label = other.serialNumber or other.flightId[:8]
            conflicts.append(
                StrategicConflict(
                    type="UAV_4D_CONFLICT",
                    withFlightId=other.flightId,
                    conflictTimeUtc=fmt_utc(datetime.fromtimestamp(wt, tz=timezone.utc)),
                    minHorizontalM=round(dh, 1),
                    minVerticalM=round(dv, 1),
                    latitude=round(wlat, 6),
                    longitude=round(wlon, 6),
                    altitudeM=round(walt, 1),
                    message=(
                        f"Trùng không phận 4D với chuyến {other_label} ({other.flightId[:8]}): "
                        f"cách ngang {dh:.1f}m (< {cfg.horizontalSeparationM:.0f}m), "
                        f"cách đứng {dv:.1f}m (< {cfg.verticalSeparationM:.0f}m)"
                    ),
                )
            )

    return conflicts


def generate_strategic_suggestions(
    candidate: FlightPlan4D,
    existing_plans: List[FlightPlan4D],
    geozones: List[Geozone4D],
    cfg: SafetyConfig4D,
    step_sec: float = 1.0,
) -> List[StrategicSuggestion]:
    """Generates conflict-free deterministic 4D strategic resolution suggestions."""
    suggestions: List[StrategicSuggestion] = []

    # 1. Strategy A: Departure delay (+30s .. +600s)
    for delay in (30, 60, 90, 120, 180, 300, 600):
        shifted = shift_plan(candidate, delay_sec=delay, alt_delta_m=0.0)
        if not detect_4d_conflicts(shifted, existing_plans, geozones, cfg, step_sec=step_sec):
            suggestions.append(
                StrategicSuggestion(
                    strategy="DELAY_DEPARTURE",
                    label=f"Dời giờ cất cánh +{delay} giây",
                    delaySec=delay,
                    altitudeDeltaM=0.0,
                    resolvedPlan=shifted,
                )
            )
            break

    # 2. Strategy B: Altitude layer shift (respecting min/max altitude bounds)
    alts = [w.altitude for w in candidate.waypoints] or [60.0]
    min_alt, max_alt = min(alts), max(alts)
    for delta in (25.0, -25.0, 35.0, -35.0, 50.0, -50.0):
        if min_alt + delta < cfg.minAllowedAltitudeM or max_alt + delta > cfg.maxAllowedAltitudeM:
            continue
        shifted = shift_plan(candidate, delay_sec=0, alt_delta_m=delta)
        if not detect_4d_conflicts(shifted, existing_plans, geozones, cfg, step_sec=step_sec):
            verb = "Nâng tầng bay" if delta > 0 else "Hạ tầng bay"
            sign = "+" if delta > 0 else ""
            suggestions.append(
                StrategicSuggestion(
                    strategy="ALTITUDE_SHIFT",
                    label=f"{verb} {sign}{delta:.0f}m (độ cao mới {min_alt + delta:.0f}m AGL)",
                    delaySec=0,
                    altitudeDeltaM=delta,
                    resolvedPlan=shifted,
                )
            )
            break

    # 3. Strategy C: Combined delay + altitude if neither single-axis strategy worked
    if not suggestions:
        for delay in (60, 120, 180):
            for delta in (25.0, -25.0):
                if min_alt + delta < cfg.minAllowedAltitudeM or max_alt + delta > cfg.maxAllowedAltitudeM:
                    continue
                shifted = shift_plan(candidate, delay_sec=delay, alt_delta_m=delta)
                if not detect_4d_conflicts(shifted, existing_plans, geozones, cfg, step_sec=step_sec):
                    sign = "+" if delta > 0 else ""
                    suggestions.append(
                        StrategicSuggestion(
                            strategy="COMBINED_DELAY_AND_ALTITUDE",
                            label=f"Dời giờ +{delay}s kết hợp đổi tầng {sign}{delta:.0f}m",
                            delaySec=delay,
                            altitudeDeltaM=delta,
                            resolvedPlan=shifted,
                        )
                    )
                    return suggestions

    return suggestions


def evaluate_strategic_check(req: StrategicCheckRequest) -> StrategicCheckResponse:
    t0 = time.perf_counter()
    conflicts = detect_4d_conflicts(
        candidate=req.candidatePlan,
        existing_plans=req.existingApprovedPlans,
        geozones=req.geozones,
        cfg=req.safetyConfig,
        step_sec=req.sampleStepSec,
    )
    suggestions: List[StrategicSuggestion] = []
    if conflicts:
        suggestions = generate_strategic_suggestions(
            candidate=req.candidatePlan,
            existing_plans=req.existingApprovedPlans,
            geozones=req.geozones,
            cfg=req.safetyConfig,
            step_sec=req.sampleStepSec,
        )
    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    return StrategicCheckResponse(
        hasConflict=len(conflicts) > 0,
        computeMs=elapsed_ms,
        checkedAgainstPlans=len(req.existingApprovedPlans),
        checkedAgainstZones=len(req.geozones),
        conflicts=conflicts,
        suggestions=suggestions,
    )
