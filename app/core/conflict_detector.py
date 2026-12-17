"""
Deterministic Multi-Type Tactical Conflict Detector (Khối 5).

Capabilities:
1. Analytic 3D Cylindrical UAV-UAV Conflict Detection (exact horizontal & vertical LoS window intersection).
2. Encounter Geometry Classification (HEAD_ON, CROSSING_RIGHT, CROSSING_LEFT, OVERTAKING, VERTICAL_CONVERGENCE)
   to feed aviation Right-of-Way tactical solvers.
3. Predictive 3D UAV-NFZ / Geozone Conflict Detection with configurable horizontal safety buffer.
4. Dynamic SafetyConfig overrides synchronized from Khối 1.
5. Canonical stable conflict_id (avoids duplicate session spamming every second as t_CPA counts down).
"""

import datetime
import math
from typing import Dict, List, Optional

from app.core.spatial_math import (
    angular_diff_deg,
    calculate_cylindrical_cpa,
    calculate_vertical_distance_m,
    check_nfz_breach,
    local_enu_to_geo,
    point_to_polygon_distance_m,
    polygon_centroid_geo,
    velocity_to_enu_mps,
)
from app.models.schemas import (
    ConflictDetectionResult,
    EncounterGeometry,
    GeoPosition3D,
    ObservedUAVStatePayload,
    RestrictedZonePayload,
    SafetyConfigPayload,
)


def classify_encounter_geometry(
    uav_a: ObservedUAVStatePayload,
    uav_b: ObservedUAVStatePayload,
) -> EncounterGeometry:
    """
    Classifies pair encounter geometry from UAV A's perspective following ICAO/FAA visual
    right-of-way sector definitions:
    - |delta_heading| >= 150°: HEAD_ON
    - |delta_heading| <= 30°: OVERTAKING
    - Otherwise: CROSSING_RIGHT if UAV B approaches from A's right (starboard), else CROSSING_LEFT.
    """
    hdg_diff = abs(angular_diff_deg(uav_b.velocity.heading_deg, uav_a.velocity.heading_deg))
    if uav_a.velocity.ground_speed_mps < 0.5 and uav_b.velocity.ground_speed_mps < 0.5:
        return "VERTICAL_CONVERGENCE"

    if hdg_diff >= 150.0:
        return "HEAD_ON"
    if hdg_diff <= 30.0:
        return "OVERTAKING"

    # Relative bearing from A to B minus A's heading -> positive means B is to A's right
    d_north = (uav_b.position.latitude - uav_a.position.latitude) * 111319.5
    d_east = (
        (uav_b.position.longitude - uav_a.position.longitude)
        * 111319.5
        * math.cos(math.radians(uav_a.position.latitude))
    )
    bearing_a_to_b = (math.degrees(math.atan2(d_east, d_north)) + 360.0) % 360.0
    rel_bearing = angular_diff_deg(bearing_a_to_b, uav_a.velocity.heading_deg)
    return "CROSSING_RIGHT" if rel_bearing >= 0.0 else "CROSSING_LEFT"


class ConflictDetector:
    def __init__(
        self,
        horizontal_threshold_m: float = 50.0,
        vertical_threshold_m: float = 15.0,
        lookahead_window_s: float = 60.0,
        time_to_cpa_warning_s: float = 45.0,
        time_to_cpa_critical_s: float = 20.0,
        nfz_safety_buffer_m: float = 10.0,
    ):
        self.h_threshold = horizontal_threshold_m
        self.v_threshold = vertical_threshold_m
        self.lookahead_s = lookahead_window_s
        self.t_warning_s = time_to_cpa_warning_s
        self.t_critical_s = time_to_cpa_critical_s
        self.nfz_buffer_m = nfz_safety_buffer_m

    def _effective_thresholds(
        self, safety_config: Optional[SafetyConfigPayload]
    ) -> tuple[float, float, float, float, float, float]:
        if safety_config is None:
            return (
                self.h_threshold,
                self.v_threshold,
                self.lookahead_s,
                self.t_warning_s,
                self.t_critical_s,
                self.nfz_buffer_m,
            )
        return (
            safety_config.horizontal_separation_m,
            safety_config.vertical_separation_m,
            safety_config.lookahead_window_s,
            safety_config.time_warning_s,
            safety_config.time_critical_s,
            safety_config.nfz_safety_buffer_m,
        )

    @staticmethod
    def _parse_base_time(ts_str: str) -> datetime.datetime:
        try:
            return datetime.datetime.fromisoformat(ts_str.replace("Z", "+00:00"))
        except Exception:
            return datetime.datetime.now(datetime.timezone.utc)

    def detect_uav_pair_conflicts(
        self,
        uav_states: Dict[str, ObservedUAVStatePayload],
        h_thresh: float,
        v_thresh: float,
        lookahead_s: float,
        t_warn_s: float,
        t_crit_s: float,
        now_iso: str,
    ) -> List[ConflictDetectionResult]:
        conflicts: List[ConflictDetectionResult] = []
        # Canonical sorted order guarantees deterministic pair IDs
        sorted_ids = sorted(uav_states.keys())
        n = len(sorted_ids)

        for i in range(n):
            for j in range(i + 1, n):
                uav_a = uav_states[sorted_ids[i]]
                uav_b = uav_states[sorted_ids[j]]

                if uav_a.freshness in ("LOST", "INVALID") or uav_b.freshness in ("LOST", "INVALID"):
                    continue

                cpa = calculate_cylindrical_cpa(
                    pos_a=uav_a.position,
                    vel_a=uav_a.velocity,
                    pos_b=uav_b.position,
                    vel_b=uav_b.velocity,
                    horizontal_threshold_m=h_thresh,
                    vertical_threshold_m=v_thresh,
                    max_lookahead_seconds=lookahead_s,
                )

                if not cpa.has_cylindrical_conflict:
                    continue

                _, requires_altitude_alignment = calculate_vertical_distance_m(
                    uav_a.position, uav_b.position
                )

                t_trigger = cpa.t_los_entry_s if cpa.t_los_entry_s is not None else cpa.t_cpa_s
                los_duration = (
                    max(0.0, cpa.t_los_exit_s - cpa.t_los_entry_s)
                    if (cpa.t_los_entry_s is not None and cpa.t_los_exit_s is not None)
                    else 0.0
                )

                if t_trigger <= t_crit_s or cpa.cpa_horizontal_m < (h_thresh * 0.5):
                    severity = "CRITICAL"
                elif t_trigger <= t_warn_s:
                    severity = "WARNING"
                else:
                    severity = "ADVISORY"

                if uav_a.confidence == "HIGH" and uav_b.confidence == "HIGH":
                    conf = "HIGH"
                elif uav_a.confidence in ("LOW", "UNRELIABLE") or uav_b.confidence in ("LOW", "UNRELIABLE"):
                    conf = "LOW"
                else:
                    conf = "MEDIUM"

                base_time = self._parse_base_time(uav_a.timestamp)
                cpa_time_iso = (base_time + datetime.timedelta(seconds=cpa.t_cpa_s)).isoformat()
                geometry = classify_encounter_geometry(uav_a, uav_b)

                # Stable canonical pair ID so ongoing conflicts update a single session cleanly
                conflict_id = f"CONF-{uav_a.uav_id}-{uav_b.uav_id}"

                desc = (
                    f"[{geometry}] Dự báo vi phạm phân cách 3D giữa {uav_a.uav_id} và {uav_b.uav_id}: "
                    f"CPA ngang={round(cpa.cpa_horizontal_m, 1)}m (< {h_thresh}m), "
                    f"đứng={round(cpa.cpa_vertical_m, 1)}m (< {v_thresh}m), "
                    f"bắt đầu mất phân cách tại t+{round(t_trigger, 1)}s (CPA tại t+{round(cpa.t_cpa_s, 1)}s)."
                )
                if requires_altitude_alignment:
                    desc += " CẢNH BÁO: Hệ mốc độ cao không đồng nhất (AGL vs MSL)."

                a_lat, a_lon, a_alt = cpa.uav_a_cpa_geo
                b_lat, b_lon, b_alt = cpa.uav_b_cpa_geo

                conflicts.append(
                    ConflictDetectionResult(
                        conflict_id=conflict_id,
                        conflict_type="UAV_UAV",
                        uav_a_id=uav_a.uav_id,
                        uav_b_id=uav_b.uav_id,
                        encounter_geometry=geometry,
                        severity=severity,
                        detected_at=now_iso,
                        time_to_cpa_seconds=round(cpa.t_cpa_s, 2),
                        time_to_los_seconds=round(t_trigger, 2),
                        los_duration_seconds=round(los_duration, 2),
                        cpa_timestamp=cpa_time_iso,
                        cpa_horizontal_distance_m=round(cpa.cpa_horizontal_m, 2),
                        cpa_vertical_distance_m=round(cpa.cpa_vertical_m, 2),
                        cpa_3d_distance_m=round(cpa.cpa_3d_m, 2),
                        uav_a_position_at_cpa=GeoPosition3D(
                            latitude=a_lat,
                            longitude=a_lon,
                            altitude_m=round(a_alt, 2),
                            altitude_reference=uav_a.position.altitude_reference,
                        ),
                        uav_b_position_at_cpa=GeoPosition3D(
                            latitude=b_lat,
                            longitude=b_lon,
                            altitude_m=round(b_alt, 2),
                            altitude_reference=uav_b.position.altitude_reference,
                        ),
                        data_confidence=conf,
                        requires_altitude_alignment=requires_altitude_alignment,
                        description=desc,
                    )
                )

        return conflicts

    def detect_nfz_conflicts(
        self,
        uav_states: Dict[str, ObservedUAVStatePayload],
        restricted_zones: List[RestrictedZonePayload],
        lookahead_s: float,
        t_warn_s: float,
        t_crit_s: float,
        nfz_buffer_m: float,
        now_iso: str,
        sample_step_s: float = 1.0,
    ) -> List[ConflictDetectionResult]:
        """Predictively checks if any active UAV trajectory will breach an active 3D Restricted Zone."""
        active_zones = [z for z in restricted_zones if z.active and len(z.polygon) >= 3]
        if not active_zones:
            return []

        conflicts: List[ConflictDetectionResult] = []
        for uav_id in sorted(uav_states.keys()):
            uav = uav_states[uav_id]
            if uav.freshness in ("LOST", "INVALID"):
                continue

            ve, vn = velocity_to_enu_mps(uav.velocity.ground_speed_mps, uav.velocity.heading_deg)
            vz = uav.velocity.vertical_speed_mps if uav.velocity.vertical_speed_mps is not None else 0.0
            base_time = self._parse_base_time(uav.timestamp)

            # Track earliest breach per zone for this UAV
            zone_breaches: Dict[str, tuple[float, float, float, float, float, RestrictedZonePayload]] = {}

            t = 0.0
            while t <= lookahead_s + 1e-6:
                lat, lon = local_enu_to_geo(uav.position.latitude, uav.position.longitude, ve * t, vn * t)
                alt = max(0.0, uav.position.altitude_m + vz * t)

                for zone in active_zones:
                    if zone.zone_id in zone_breaches:
                        continue
                    if zone.min_altitude_m <= alt <= zone.max_altitude_m:
                        dist_m = point_to_polygon_distance_m(lat, lon, zone.polygon)
                        if dist_m <= nfz_buffer_m:
                            zone_breaches[zone.zone_id] = (t, lat, lon, alt, dist_m, zone)

                t += sample_step_s

            for zone_id, (t_entry, b_lat, b_lon, b_alt, dist_m, zone) in zone_breaches.items():
                if t_entry <= t_crit_s or dist_m == 0.0 and t_entry <= 10.0:
                    severity = "CRITICAL"
                elif t_entry <= t_warn_s:
                    severity = "WARNING"
                else:
                    severity = "ADVISORY"

                cpa_time_iso = (base_time + datetime.timedelta(seconds=t_entry)).isoformat()
                z_lat, z_lon = polygon_centroid_geo(zone.polygon)
                z_mid_alt = (zone.min_altitude_m + zone.max_altitude_m) / 2.0

                conflicts.append(
                    ConflictDetectionResult(
                        conflict_id=f"CONF-NFZ-{uav.uav_id}-{zone.zone_id}",
                        conflict_type="UAV_NFZ",
                        uav_a_id=uav.uav_id,
                        uav_b_id=zone.zone_id,
                        zone_id=zone.zone_id,
                        zone_name=zone.name,
                        encounter_geometry="NFZ_INTRUSION",
                        severity=severity,
                        detected_at=now_iso,
                        time_to_cpa_seconds=round(t_entry, 2),
                        time_to_los_seconds=round(t_entry, 2),
                        los_duration_seconds=None,
                        cpa_timestamp=cpa_time_iso,
                        cpa_horizontal_distance_m=round(dist_m, 2),
                        cpa_vertical_distance_m=0.0,
                        cpa_3d_distance_m=round(dist_m, 2),
                        uav_a_position_at_cpa=GeoPosition3D(
                            latitude=b_lat,
                            longitude=b_lon,
                            altitude_m=round(b_alt, 2),
                            altitude_reference=uav.position.altitude_reference,
                        ),
                        uav_b_position_at_cpa=GeoPosition3D(
                            latitude=z_lat,
                            longitude=z_lon,
                            altitude_m=round(z_mid_alt, 2),
                            altitude_reference=uav.position.altitude_reference,
                        ),
                        data_confidence=uav.confidence,
                        requires_altitude_alignment=False,
                        description=(
                            f"[NFZ_INTRUSION] UAV {uav.uav_id} dự báo xâm nhập vùng hạn chế "
                            f"'{zone.name}' ({zone.zone_id}) tại t+{round(t_entry, 1)}s "
                            f"(độ cao {round(b_alt, 1)}m ∈ [{zone.min_altitude_m}, {zone.max_altitude_m}]m)."
                        ),
                    )
                )

        return conflicts

    def detect_conflicts(
        self,
        uav_states: Dict[str, ObservedUAVStatePayload],
        restricted_zones: Optional[List[RestrictedZonePayload]] = None,
        safety_config: Optional[SafetyConfigPayload] = None,
        include_nfz_conflicts: bool = True,
    ) -> List[ConflictDetectionResult]:
        """Scans airspace for both UAV-UAV 3D separation conflicts and UAV-NFZ intrusions."""
        h_thresh, v_thresh, lookahead_s, t_warn_s, t_crit_s, nfz_buf = self._effective_thresholds(
            safety_config
        )
        now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()

        conflicts = self.detect_uav_pair_conflicts(
            uav_states=uav_states,
            h_thresh=h_thresh,
            v_thresh=v_thresh,
            lookahead_s=lookahead_s,
            t_warn_s=t_warn_s,
            t_crit_s=t_crit_s,
            now_iso=now_iso,
        )

        if include_nfz_conflicts and restricted_zones:
            conflicts.extend(
                self.detect_nfz_conflicts(
                    uav_states=uav_states,
                    restricted_zones=restricted_zones,
                    lookahead_s=lookahead_s,
                    t_warn_s=t_warn_s,
                    t_crit_s=t_crit_s,
                    nfz_buffer_m=nfz_buf,
                    now_iso=now_iso,
                )
            )

        severity_rank = {"CRITICAL": 0, "WARNING": 1, "ADVISORY": 2}
        conflicts.sort(key=lambda c: (severity_rank[c.severity], c.time_to_cpa_seconds))
        return conflicts
