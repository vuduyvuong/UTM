"""
Hybrid Deterministic Solver & Solver Registry.

Combines 3D Velocity Obstacle (geometrically minimal velocity perturbation) with
Aviation Right-of-Way Rule-Based maneuvers, deduplicates identical commands,
audits every option through the independent SafetyShield, and returns ranked options.

Phase 2 RL policies (e.g., PPO / MAPPO trained in Gymnasium) plug directly into SOLVER_REGISTRY.
"""

import os
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from app.core.safety_shield import SafetyShield
from app.core.solvers.base import ITacticalSolver
from app.core.solvers.rule_based_solver import RuleBasedRightOfWaySolver
from app.core.solvers.velocity_obstacle_solver import VelocityObstacle3DSolver
from app.models.schemas import (
    ConflictDetectionResult,
    ConstraintCheckResult,
    ObservedUAVStatePayload,
    ResolutionAdjustment,
    ResolutionOption,
    RestrictedZonePayload,
    SafetyConfigPayload,
)


class HybridDeterministicSolver(ITacticalSolver):
    name = "hybrid"
    description = "Kết hợp 3D Velocity Obstacle + Quy tắc nhường đường hàng không (lọc trùng & kiểm định qua Safety Shield)"

    def __init__(self):
        self.vo_solver = VelocityObstacle3DSolver()
        self.rb_solver = RuleBasedRightOfWaySolver()

    @staticmethod
    def _signature(opt: ResolutionOption) -> Tuple:
        adj = opt.adjustment
        return (
            opt.target_uav_id,
            adj.action_type,
            round(adj.altitude_delta_m or 0.0, 0),
            round(adj.heading_delta_deg or 0.0, 0),
            round(adj.speed_delta_mps or 0.0, 0),
        )

    def solve(
        self,
        conflict: ConflictDetectionResult,
        uav_states: Dict[str, ObservedUAVStatePayload],
        restricted_zones: Optional[List[RestrictedZonePayload]] = None,
        safety_config: Optional[SafetyConfigPayload] = None,
        shield: Optional[SafetyShield] = None,
    ) -> List[ResolutionOption]:
        vo_opts = self.vo_solver.solve(conflict, uav_states, restricted_zones, safety_config, shield)
        rb_opts = self.rb_solver.solve(conflict, uav_states, restricted_zones, safety_config, shield)

        # Deduplicate keeping highest-ranked option for each unique maneuver signature
        best_by_sig: Dict[Tuple, ResolutionOption] = {}
        for opt in vo_opts + rb_opts:
            sig = self._signature(opt)
            prev = best_by_sig.get(sig)
            if prev is None or (
                (1 if opt.constraint_check.is_feasible else 0, opt.composite_rank_score)
                > (1 if prev.constraint_check.is_feasible else 0, prev.composite_rank_score)
            ):
                best_by_sig[sig] = opt

        merged = list(best_by_sig.values())
        merged.sort(
            key=lambda o: (1 if o.constraint_check.is_feasible else 0, o.composite_rank_score),
            reverse=True,
        )
        return merged


def build_no_feasible_option(
    conflict: ConflictDetectionResult,
    uav_states: Dict[str, ObservedUAVStatePayload],
    solver_name: str,
) -> ResolutionOption:
    target_uav = uav_states.get(conflict.uav_a_id)
    uav_type = target_uav.uav_type if target_uav else "MULTIROTOR"
    return ResolutionOption(
        option_id=f"OPT-{conflict.conflict_id}-NO-SOLUTION",
        conflict_id=conflict.conflict_id,
        target_uav_id=conflict.uav_a_id,
        uav_type=uav_type,
        solver_name=solver_name,
        adjustment=ResolutionAdjustment(action_type="ALTITUDE_CHANGE"),
        projected_trajectory=[],
        constraint_check=ConstraintCheckResult(
            resolves_primary_conflict=False,
            causes_secondary_conflict=False,
            breaches_restricted_zone=False,
            within_performance_envelope=False,
            within_plan_deviation_budget=False,
            data_freshness_adequate=target_uav.freshness in ("FRESH", "DEGRADED") if target_uav else False,
            within_altitude_bounds=False,
            is_feasible=False,
            rejection_reasons=["Không tìm thấy phương án thỏa mãn đồng thời 7 ràng buộc an toàn."],
        ),
        plan_deviation_score=1.0,
        risk_reduction_score=0.0,
        score_breakdown={},
        composite_rank_score=0.0,
        selection_rationale="CẢNH BÁO: Không có phương án né tránh khả thi thỏa mãn toàn bộ ràng buộc an toàn.",
        status="NO_FEASIBLE_SOLUTION",
    )


SOLVER_REGISTRY: Dict[str, ITacticalSolver] = {
    "hybrid": HybridDeterministicSolver(),
    "rule_based": RuleBasedRightOfWaySolver(),
    "velocity_obstacle": VelocityObstacle3DSolver(),
}


def _try_load_rl_solver(name: str) -> Optional[ITacticalSolver]:
    """Lazily loads a trained Stable-Baselines3 PPO model when requested via `rl_ppo` / `rl_ppo_pure`."""
    default_model = Path(__file__).resolve().parents[3] / "models" / "ppo_tactical" / "ppo_tactical_best.zip"
    model_path = Path(os.getenv("TACTICAL_RL_MODEL_PATH", str(default_model)))
    if not model_path.exists():
        return None
    try:
        from stable_baselines3 import PPO  # type: ignore[import-not-found]
        from app.core.solvers.rl_policy_solver import RLPolicySolver

        policy = PPO.load(str(model_path), device="cpu")
        action_mode = os.getenv("TACTICAL_RL_ACTION_MODE", "continuous")
        solver = RLPolicySolver(
            policy=policy,
            name=name,
            action_mode=action_mode,
            include_deterministic_fallback=(name != "rl_ppo_pure"),
        )
        SOLVER_REGISTRY[name] = solver
        return solver
    except Exception:
        return None


def get_solver(name: str) -> ITacticalSolver:
    if name in SOLVER_REGISTRY:
        return SOLVER_REGISTRY[name]
    if name in ("rl_ppo", "rl_ppo_pure"):
        loaded = _try_load_rl_solver(name)
        if loaded is not None:
            return loaded
    return SOLVER_REGISTRY["hybrid"]
