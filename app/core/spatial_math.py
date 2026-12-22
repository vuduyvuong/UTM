"""
3D Geodesic Kinematics, Analytic Cylindrical CPA / Loss-of-Separation Windows,
and 3D Restricted Zone (NFZ) Spatial Geometry.
"""

from dataclasses import dataclass
import math
from typing import List, Optional, Tuple

from app.models.schemas import GeoPosition3D, RestrictedZonePayload, VelocityVector3D

EARTH_RADIUS_M = 6371008.8


@dataclass(frozen=True)
class CylindricalCPAResult:
    """Exact analytic 3D cylindrical separation & CPA assessment."""

    has_cylindrical_conflict: bool
    t_cpa_s: float
    t_los_entry_s: Optional[float]
    t_los_exit_s: Optional[float]
    cpa_horizontal_m: float
    cpa_vertical_m: float
    cpa_3d_m: float
    uav_a_cpa_geo: Tuple[float, float, float]  # (lat, lon, alt_m)
    uav_b_cpa_geo: Tuple[float, float, float]  # (lat, lon, alt_m)
    min_normalized_sep: float  # min_t max(d_h(t)/R_h, d_v(t)/R_v); < 1.0 iff cylindrical LoS


def haversine_distance_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Great-circle distance between two WGS84 coordinates in meters."""
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    delta_phi = math.radians(lat2 - lat1)
    delta_lambda = math.radians(lon2 - lon1)

    a = (
        math.sin(delta_phi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(delta_lambda / 2.0) ** 2
    )
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))
    return EARTH_RADIUS_M * c


def geo_to_local_enu_m(ref_lat: float, ref_lon: float, lat: float, lon: float) -> Tuple[float, float]:
    """Converts WGS84 (lat, lon) into local tangent-plane (east_m, north_m)."""
    lat_rad = math.radians(ref_lat)
    d_lat = math.radians(lat - ref_lat)
    d_lon = math.radians(lon - ref_lon)

    north_m = d_lat * EARTH_RADIUS_M
    east_m = d_lon * EARTH_RADIUS_M * math.cos(lat_rad)
    return (east_m, north_m)


def local_enu_to_geo(ref_lat: float, ref_lon: float, east_m: float, north_m: float) -> Tuple[float, float]:
    """Converts local ENU offsets (east_m, north_m) back into WGS84 (lat, lon)."""
    lat_rad = math.radians(ref_lat)
    d_lat = north_m / EARTH_RADIUS_M
    cos_lat = max(1e-6, math.cos(lat_rad))
    d_lon = east_m / (EARTH_RADIUS_M * cos_lat)

    new_lat = ref_lat + math.degrees(d_lat)
    new_lon = ref_lon + math.degrees(d_lon)
    return (new_lat, new_lon)


def velocity_to_enu_mps(ground_speed_mps: float, heading_deg: float) -> Tuple[float, float]:
    """Converts (ground_speed_mps, heading_deg [0=N, 90=E]) into (v_east, v_north)."""
    rad = math.radians(heading_deg)
    v_north = ground_speed_mps * math.cos(rad)
    v_east = ground_speed_mps * math.sin(rad)
    return (v_east, v_north)


def enu_to_speed_heading(v_east: float, v_north: float) -> Tuple[float, float]:
    """Converts (v_east, v_north) into (ground_speed_mps, heading_deg in [0, 360))."""
    speed = math.hypot(v_east, v_north)
    if speed < 1e-6:
        return (0.0, 0.0)
    heading = (math.degrees(math.atan2(v_east, v_north)) + 360.0) % 360.0
    return (speed, heading)


def angular_diff_deg(target_deg: float, source_deg: float) -> float:
    """Signed shortest angle difference (target - source) in (-180, 180]."""
    diff = (target_deg - source_deg + 180.0) % 360.0 - 180.0
    return 180.0 if diff == -180.0 else diff


def calculate_vertical_distance_m(pos_a: GeoPosition3D, pos_b: GeoPosition3D) -> Tuple[float, bool]:
    """Calculates |alt_a - alt_b| and flags whether altitude datums differ."""
    requires_alignment = pos_a.altitude_reference != pos_b.altitude_reference
    return (abs(pos_a.altitude_m - pos_b.altitude_m), requires_alignment)


def _solve_quadratic_less_than(a: float, b: float, c: float, t_max: float) -> Optional[Tuple[float, float]]:
    """Solves a*t^2 + b*t + c < 0 on [0, t_max]. Returns (t_in, t_out) or None."""
    if abs(a) < 1e-9:
        if abs(b) < 1e-9:
            return (0.0, t_max) if c < 0.0 else None
        root = -c / b
        if b > 0.0:
            t_in, t_out = 0.0, min(t_max, root)
        else:
            t_in, t_out = max(0.0, root), t_max
        return (t_in, t_out) if t_in < t_out else None

    disc = b * b - 4.0 * a * c
    if disc <= 0.0:
        return None
    sqrt_disc = math.sqrt(disc)
    r1 = (-b - sqrt_disc) / (2.0 * a)
    r2 = (-b + sqrt_disc) / (2.0 * a)
    t_in = max(0.0, min(r1, r2))
    t_out = min(t_max, max(r1, r2))
    if t_in < t_out:
        return (t_in, t_out)
    # Include exact instant t=0 breach if already inside at t=0
    if c < 0.0 and t_out >= 0.0:
        return (0.0, max(0.0, t_out))
    return None


def _solve_abs_linear_less_than(r0: float, rv: float, bound: float, t_max: float) -> Optional[Tuple[float, float]]:
    """Solves |r0 + rv*t| < bound on [0, t_max]. Returns (t_in, t_out) or None."""
    if abs(rv) < 1e-9:
        return (0.0, t_max) if abs(r0) < bound else None
    t1 = (-bound - r0) / rv
    t2 = (bound - r0) / rv
    t_in = max(0.0, min(t1, t2))
    t_out = min(t_max, max(t1, t2))
    if t_in < t_out:
        return (t_in, t_out)
    if abs(r0) < bound and t_out >= 0.0:
        return (0.0, max(0.0, t_out))
    return None


def calculate_cylindrical_cpa(
    pos_a: GeoPosition3D,
    vel_a: VelocityVector3D,
    pos_b: GeoPosition3D,
    vel_b: VelocityVector3D,
    horizontal_threshold_m: float = 50.0,
    vertical_threshold_m: float = 15.0,
    max_lookahead_seconds: float = 60.0,
) -> CylindricalCPAResult:
    """
    Exact analytic 3D cylindrical conflict & CPA evaluation over [0, max_lookahead_seconds].

    Unlike checking only at horizontal t_CPA, this intersects the horizontal breach interval
    [t_h_in, t_h_out] with the vertical breach interval [t_v_in, t_v_out], accurately catching
    climbing/descending conflicts even when vertical crossing does not coincide with horizontal CPA.
    """
    mid_lat = (pos_a.latitude + pos_b.latitude) / 2.0
    mid_lon = (pos_a.longitude + pos_b.longitude) / 2.0

    ax0, ay0 = geo_to_local_enu_m(mid_lat, mid_lon, pos_a.latitude, pos_a.longitude)
    bx0, by0 = geo_to_local_enu_m(mid_lat, mid_lon, pos_b.latitude, pos_b.longitude)
    az0 = pos_a.altitude_m
    bz0 = pos_b.altitude_m

    avx, avy = velocity_to_enu_mps(vel_a.ground_speed_mps, vel_a.heading_deg)
    bvx, bvy = velocity_to_enu_mps(vel_b.ground_speed_mps, vel_b.heading_deg)
    avz = vel_a.vertical_speed_mps if vel_a.vertical_speed_mps is not None else 0.0
    bvz = vel_b.vertical_speed_mps if vel_b.vertical_speed_mps is not None else 0.0

    rx0, ry0, rz0 = ax0 - bx0, ay0 - by0, az0 - bz0
    rvx, rvy, rvz = avx - bvx, avy - bvy, avz - bvz

    # 1. Exact horizontal and vertical breach intervals
    h_quad_a = rvx * rvx + rvy * rvy
    h_quad_b = 2.0 * (rx0 * rvx + ry0 * rvy)
    h_quad_c = (rx0 * rx0 + ry0 * ry0) - (horizontal_threshold_m ** 2)

    h_interval = _solve_quadratic_less_than(h_quad_a, h_quad_b, h_quad_c, max_lookahead_seconds)
    v_interval = _solve_abs_linear_less_than(rz0, rvz, vertical_threshold_m, max_lookahead_seconds)

    has_conflict = False
    t_los_entry: Optional[float] = None
    t_los_exit: Optional[float] = None

    if h_interval is not None and v_interval is not None:
        t_in = max(h_interval[0], v_interval[0])
        t_out = min(h_interval[1], v_interval[1])
        if t_in < t_out or (t_in == t_out == 0.0 and h_quad_c < 0.0 and abs(rz0) < vertical_threshold_m):
            has_conflict = True
            t_los_entry = t_in
            t_los_exit = t_out

    # 2. Compute critical CPA instant:
    #    - If a cylindrical conflict exists, pick the instant within [t_los_entry, t_los_exit]
    #      that minimizes horizontal CPA (or midpoint if parallel), guaranteeing reported CPA
    #      represents the true worst violation inside the conflict window.
    #    - Otherwise pick standard horizontal CPA clamped to [0, max_lookahead_seconds].
    if h_quad_a > 1e-6:
        t_horiz_cpa = -(rx0 * rvx + ry0 * rvy) / h_quad_a
    else:
        t_horiz_cpa = 0.0

    if has_conflict and t_los_entry is not None and t_los_exit is not None:
        t_cpa = min(max(t_horiz_cpa, t_los_entry), t_los_exit)
    else:
        t_cpa = min(max(t_horiz_cpa, 0.0), max_lookahead_seconds)

    ax_cpa = ax0 + avx * t_cpa
    ay_cpa = ay0 + avy * t_cpa
    az_cpa = az0 + avz * t_cpa

    bx_cpa = bx0 + bvx * t_cpa
    by_cpa = by0 + bvy * t_cpa
    bz_cpa = bz0 + bvz * t_cpa

    a_lat_cpa, a_lon_cpa = local_enu_to_geo(mid_lat, mid_lon, ax_cpa, ay_cpa)
    b_lat_cpa, b_lon_cpa = local_enu_to_geo(mid_lat, mid_lon, bx_cpa, by_cpa)

    cpa_horiz_m = math.hypot(ax_cpa - bx_cpa, ay_cpa - by_cpa)
    cpa_vert_m = abs(az_cpa - bz_cpa)
    cpa_3d_m = math.hypot(cpa_horiz_m, cpa_vert_m)

    # Normalized minimum cylindrical separation (candidate times: 0, t_cpa, t_vert_zero, t_max)
    cand_times = [0.0, t_cpa, max_lookahead_seconds]
    if abs(rvz) > 1e-6:
        t_v0 = -rz0 / rvz
        if 0.0 <= t_v0 <= max_lookahead_seconds:
            cand_times.append(t_v0)
    if t_los_entry is not None:
        cand_times.append(t_los_entry)

    min_norm = float("inf")
    for tc in cand_times:
        dh = math.hypot(rx0 + rvx * tc, ry0 + rvy * tc)
        dv = abs(rz0 + rvz * tc)
        norm_sep = max(dh / max(1e-3, horizontal_threshold_m), dv / max(1e-3, vertical_threshold_m))
        if norm_sep < min_norm:
            min_norm = norm_sep

    return CylindricalCPAResult(
        has_cylindrical_conflict=has_conflict,
        t_cpa_s=t_cpa,
        t_los_entry_s=t_los_entry,
        t_los_exit_s=t_los_exit,
        cpa_horizontal_m=cpa_horiz_m,
        cpa_vertical_m=cpa_vert_m,
        cpa_3d_m=cpa_3d_m,
        uav_a_cpa_geo=(a_lat_cpa, a_lon_cpa, az_cpa),
        uav_b_cpa_geo=(b_lat_cpa, b_lon_cpa, bz_cpa),
        min_normalized_sep=min_norm,
    )


def calculate_cpa(
    pos_a: GeoPosition3D,
    vel_a: VelocityVector3D,
    pos_b: GeoPosition3D,
    vel_b: VelocityVector3D,
    max_lookahead_seconds: float = 60.0,
) -> Tuple[float, float, float, float, Tuple[float, float, float], Tuple[float, float, float]]:
    """Backwards-compatible tuple wrapper returning classic 3D CPA metrics."""
    res = calculate_cylindrical_cpa(
        pos_a=pos_a,
        vel_a=vel_a,
        pos_b=pos_b,
        vel_b=vel_b,
        max_lookahead_seconds=max_lookahead_seconds,
    )
    return (
        res.t_cpa_s,
        res.cpa_horizontal_m,
        res.cpa_vertical_m,
        res.cpa_3d_m,
        res.uav_a_cpa_geo,
        res.uav_b_cpa_geo,
    )


def point_in_polygon(lon: float, lat: float, polygon: List[List[float]]) -> bool:
    """Ray-casting point-in-polygon check. polygon items are [lon, lat]."""
    n = len(polygon)
    if n < 3:
        return False

    inside = False
    p1x, p1y = polygon[0][0], polygon[0][1]
    for i in range(1, n + 1):
        p2x, p2y = polygon[i % n][0], polygon[i % n][1]
        if lat > min(p1y, p2y):
            if lat <= max(p1y, p2y):
                if lon <= max(p1x, p2x):
                    xinters = p1x
                    if p1y != p2y:
                        xinters = (lat - p1y) * (p2x - p1x) / (p2y - p1y) + p1x
                    if p1x == p2x or lon <= xinters:
                        inside = not inside
        p1x, p1y = p2x, p2y

    return inside


def _point_to_segment_dist_m(px: float, py: float, ax: float, ay: float, bx: float, by: float) -> float:
    dx, dy = bx - ax, by - ay
    seg_sq = dx * dx + dy * dy
    if seg_sq < 1e-9:
        return math.hypot(px - ax, py - ay)
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / seg_sq))
    proj_x = ax + t * dx
    proj_y = ay + t * dy
    return math.hypot(px - proj_x, py - proj_y)


def point_to_polygon_distance_m(lat: float, lon: float, polygon: List[List[float]]) -> float:
    """Returns 0.0 if inside polygon, otherwise minimum horizontal distance in meters to its boundary."""
    if len(polygon) < 3:
        return float("inf")
    if point_in_polygon(lon, lat, polygon):
        return 0.0

    enu_pts = [geo_to_local_enu_m(lat, lon, pt[1], pt[0]) for pt in polygon]
    min_d = float("inf")
    n = len(enu_pts)
    for i in range(n):
        ax, ay = enu_pts[i]
        bx, by = enu_pts[(i + 1) % n]
        d = _point_to_segment_dist_m(0.0, 0.0, ax, ay, bx, by)
        if d < min_d:
            min_d = d
    return min_d


def polygon_centroid_geo(polygon: List[List[float]]) -> Tuple[float, float]:
    """Returns (lat, lon) centroid of a polygon [[lon, lat], ...]."""
    if not polygon:
        return (0.0, 0.0)
    avg_lon = sum(p[0] for p in polygon) / len(polygon)
    avg_lat = sum(p[1] for p in polygon) / len(polygon)
    return (avg_lat, avg_lon)


def check_nfz_breach(
    lat: float,
    lon: float,
    alt_m: float,
    zones: List[RestrictedZonePayload],
    horizontal_buffer_m: float = 0.0,
) -> Optional[RestrictedZonePayload]:
    """Checks if a 3D point penetrates any active Restricted Zone (optionally with horizontal buffer)."""
    lat_pad = (horizontal_buffer_m + 5.0) / 111_000.0
    cos_lat = max(0.05, math.cos(math.radians(lat)))
    lon_pad = lat_pad / cos_lat

    for zone in zones:
        if not zone.active or len(zone.polygon) < 3:
            continue
        if zone.min_altitude_m <= alt_m <= zone.max_altitude_m:
            # Fast axis-aligned bounding-box rejection before ray-casting / segment distance
            poly = zone.polygon
            min_lon = max_lon = poly[0][0]
            min_lat = max_lat = poly[0][1]
            for pt in poly[1:]:
                px, py = pt[0], pt[1]
                if px < min_lon:
                    min_lon = px
                elif px > max_lon:
                    max_lon = px
                if py < min_lat:
                    min_lat = py
                elif py > max_lat:
                    max_lat = py
            if (
                lon < min_lon - lon_pad
                or lon > max_lon + lon_pad
                or lat < min_lat - lat_pad
                or lat > max_lat + lat_pad
            ):
                continue

            if point_in_polygon(lon, lat, poly):
                return zone
            if horizontal_buffer_m > 0.0:
                if point_to_polygon_distance_m(lat, lon, poly) < horizontal_buffer_m:
                    return zone
    return None
