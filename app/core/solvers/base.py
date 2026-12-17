"""
Solver Interface & Transparent Deterministic Multi-Criteria Scoring.

Every tactical solver (Rule-Based, 3D Velocity Obstacle, Hybrid, and future Phase 2 RL policies)
implements ITacticalSolver so they can be swapped cleanly in both production API and benchmarks.
"""

from abc import ABC, abstractmethod
from typing import Dict, List, Optional, Tuple

from app.core.safety_shield import SafetyShield, SafetyValidationOutput
from app.models.schemas import (
    ConflictDetectionResult,
    ObservedUAVStatePayload,
    ResolutionAdjustment,
    ResolutionOption,
    RestrictedZonePayload,
    SafetyConfigPayload,
    UAVType,
)

# Transparent deterministic cost weights (no fake AI labels)
DETERMINISTIC_WEIGHTS: Dict[str, float] = {
    "safety_margin": 0.45,        # Achieved cylindrical separation buffer above threshold
    "flight_efficiency": 0.30,    # Minimal deviation from nominal altitude, heading, and speed
    "maneuver_smoothness": 0.15,  # Preference for gentle, low-jerk maneuvers
    "kinematic_suitability": 0.10, # Match maneuver axis to vehicle dynamics (Multirotor vs Fixed-Wing)
}


def compute_deterministic_score(
    uav_type: UAVType,
    adjustment: ResolutionAdjustment,
    validation: SafetyValidationOutput,
    solver_tag: str,
) -> Tuple[float, float, float, Dict[str, float], str]:
    """
    Computes a transparent deterministic utility score in [0, 1] for a candidate resolution.

    Returns:
        (composite_score, plan_deviation_score, risk_reduction_score, score_breakdown, rationale)
    """
    if not validation.constraint_check.is_feasible:
        reasons = "; ".join(validation.constraint_check.rejection_reasons[:2]) or "Vi phạm ràng buộc an toàn"
        return (
            0.0,
            1.0,
            0.0,
            {"safety_margin": 0.0, "flight_efficiency": 0.0, "maneuver_smoothness": 0.0, "kinematic_suitability": 0.0},
            f"[{solver_tag}] Loại bỏ: {reasons}",
        )

    alt_delta = abs(adjustment.altitude_delta_m or 0.0)
    spd_delta = abs(adjustment.speed_delta_mps or 0.0)
    hdg_delta = abs(adjustment.heading_delta_deg or 0.0)

    # 1. Safety Margin Score from actual achieved normalized separation (1.0 = exact threshold, >=2.5 = saturated)
    excess = max(0.0, validation.min_normalized_sep - 1.0)
    safety_margin = min(1.0, 0.55 + 0.45 * min(1.0, excess / 1.5))

    # 2. Plan Deviation & Flight Efficiency
    norm_alt = min(1.0, alt_delta / 50.0)
    norm_spd = min(1.0, spd_delta / 10.0)
    norm_hdg = min(1.0, hdg_delta / 60.0)
    deviation = min(1.0, 0.40 * norm_alt + 0.25 * norm_spd + 0.35 * norm_hdg)
    flight_efficiency = max(0.0, 1.0 - deviation)

    # 3. Maneuver Smoothness (penalizes abrupt heading + simultaneous multi-axis maneuvers)
    multi_axis_penalty = 0.12 if adjustment.action_type == "COMPOUND" else 0.0
    smoothness = max(0.0, 1.0 - (0.65 * norm_hdg + 0.35 * norm_alt + multi_axis_penalty))

    # 4. Kinematic Suitability by UAV class
    if uav_type == "MULTIROTOR":
        suitability = 1.0 if adjustment.action_type in ("ALTITUDE_CHANGE", "HEADING_CHANGE") else 0.85
    elif uav_type == "FIXED_WING":
        suitability = 1.0 if adjustment.action_type in ("HEADING_CHANGE", "SPEED_CHANGE") else 0.65
    else:  # VTOL / HYBRID
        suitability = 0.95

    w = DETERMINISTIC_WEIGHTS
    composite = (
        w["safety_margin"] * safety_margin
        + w["flight_efficiency"] * flight_efficiency
        + w["maneuver_smoothness"] * smoothness
        + w["kinematic_suitability"] * suitability
    )

    breakdown = {
        "safety_margin": round(safety_margin, 4),
        "flight_efficiency": round(flight_efficiency, 4),
        "maneuver_smoothness": round(smoothness, 4),
        "kinematic_suitability": round(suitability, 4),
    }

    rationale = (
        f"[{solver_tag}] Điểm={composite * 100:.1f}/100 | "
        f"Biên an toàn={safety_margin * 100:.0f}% (sep_norm={validation.min_normalized_sep:.2f}x), "
        f"Lệch tuyến={deviation * 100:.0f}%, Êm dịu={smoothness * 100:.0f}%, "
        f"Khí động {uav_type}={suitability * 100:.0f}%."
    )

    return (
        round(composite, 4),
        round(deviation, 4),
        round(safety_margin, 4),
        breakdown,
        rationale,
    )


class ITacticalSolver(ABC):
    """Unified interface for all tactical deconfliction solvers (Algorithmic and future RL)."""

    name: str = "base"
    description: str = ""

    @abstractmethod
    def solve(
        self,
        conflict: ConflictDetectionResult,
        uav_states: Dict[str, ObservedUAVStatePayload],
        restricted_zones: Optional[List[RestrictedZonePayload]] = None,
        safety_config: Optional[SafetyConfigPayload] = None,
        shield: Optional[SafetyShield] = None,
    ) -> List[ResolutionOption]:
        """Generates, validates (via SafetyShield), and ranks candidate resolution options."""
        raise NotImplementedError
