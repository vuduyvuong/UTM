"""
Phase 2 RL Policy Adapter implementing `ITacticalSolver`.

Wraps any trained RL model (e.g. Stable-Baselines3 PPO/SAC/MAPPO exposing `.predict(obs, deterministic=True)`
or any callable `policy_fn(obs) -> action`) inside Khối 5's deterministic `SafetyShield` + fallback stack.
Guarantees that an RL policy can NEVER bypass hard aviation separation, NFZ, or envelope limits.
"""

from __future__ import annotations

from typing import Any, Callable, Dict, List, Optional

from app.core.safety_shield import SafetyShield
from app.core.solvers.base import ITacticalSolver, compute_deterministic_score
from app.core.solvers.hybrid_solver import HybridDeterministicSolver
from app.core.trajectory_predictor import TrajectoryPredictor
from app.models.schemas import (
    ConflictDetectionResult,
    ObservedUAVStatePayload,
    ResolutionOption,
    RestrictedZonePayload,
    SafetyConfigPayload,
)
from rl.observation import decode_rl_action, extract_ego_observation
from rl.spaces import to_obs_array


class RLPolicySolver(ITacticalSolver):
    """
    Safe-RL solver plugin for Khối 5 (`SOLVER_REGISTRY`).

    Workflow per conflict:
    1. Extracts the standardized 52-dim ego observation vector (`extract_ego_observation`).
    2. Queries the RL policy (`predict(obs, deterministic=True)` or callable).
    3. Decodes raw action into a physical `ResolutionAdjustment`.
    4. Audits the RL proposal with the independent 7-constraint `SafetyShield`.
    5. Ranks the RL option alongside safe deterministic fallback options so the operator
       always receives a verified feasible maneuver even if RL proposes an out-of-envelope action.
    """

    def __init__(
        self,
        policy: Any,
        name: str = "rl_ppo",
        action_mode: str = "continuous",
        max_neighbors: int = 4,
        include_deterministic_fallback: bool = True,
    ):
        self.policy = policy
        self.name = name
        self.description = f"Chính sách Học tăng cường Safe-RL ({name}) có lớp chắn cứng SafetyShield"
        self.action_mode = action_mode
        self.max_neighbors = max_neighbors
        self.include_deterministic_fallback = include_deterministic_fallback
        self._fallback = HybridDeterministicSolver()

    def _predict_action(self, obs_arr: Any) -> Any:
        if hasattr(self.policy, "predict") and callable(self.policy.predict):
            out = self.policy.predict(obs_arr, deterministic=True)
            # Stable-Baselines3 returns (action, _states)
            if isinstance(out, tuple) and len(out) >= 1:
                return out[0]
            return out
        if callable(self.policy):
            return self.policy(obs_arr)
        raise TypeError("RL policy must implement `.predict(obs, deterministic=True)` or be callable")

    def solve(
        self,
        conflict: ConflictDetectionResult,
        uav_states: Dict[str, ObservedUAVStatePayload],
        restricted_zones: Optional[List[RestrictedZonePayload]] = None,
        safety_config: Optional[SafetyConfigPayload] = None,
        shield: Optional[SafetyShield] = None,
    ) -> List[ResolutionOption]:
        active_shield = shield or SafetyShield()
        cfg = safety_config or SafetyConfigPayload()
        ego_id = conflict.uav_a_id
        ego = uav_states.get(ego_id)
        options: List[ResolutionOption] = []

        if ego is not None:
            obs_vec = extract_ego_observation(
                ego_id=ego_id,
                uav_states=uav_states,
                restricted_zones=restricted_zones,
                safety_config=cfg,
                max_neighbors=self.max_neighbors,
            )
            raw_action = self._predict_action(to_obs_array(obs_vec))
            adj = decode_rl_action(
                raw_action,
                ego_state=ego,
                safety_config=cfg,
                action_mode=self.action_mode,
            )
            if adj is not None:
                projected_traj = TrajectoryPredictor.project_maneuver_trajectory(
                    ego,
                    adj,
                    duration_s=cfg.lookahead_window_s,
                    step_s=2.0,
                )
                other_states = {uid: st for uid, st in uav_states.items() if uid != ego_id}
                validation = active_shield.validate(
                    target_uav=ego,
                    other_uav_states=other_states,
                    conflict=conflict,
                    adjustment=adj,
                    projected_trajectory=projected_traj,
                    restricted_zones=restricted_zones,
                    safety_config=cfg,
                )
                comp, dev, risk, breakdown, rationale = compute_deterministic_score(
                    uav_type=ego.uav_type,
                    adjustment=adj,
                    validation=validation,
                    solver_tag=f"Safe-RL:{self.name}",
                )
                options.append(
                    ResolutionOption(
                        option_id=f"OPT-{conflict.conflict_id}-RL-{ego_id}",
                        conflict_id=conflict.conflict_id,
                        target_uav_id=ego_id,
                        uav_type=ego.uav_type,
                        solver_name=self.name,
                        adjustment=adj,
                        projected_trajectory=projected_traj,
                        constraint_check=validation.constraint_check,
                        plan_deviation_score=dev,
                        risk_reduction_score=risk,
                        score_breakdown=breakdown,
                        composite_rank_score=comp,
                        selection_rationale=rationale,
                        status="FEASIBLE" if validation.constraint_check.is_feasible else "REJECTED_CONSTRAINT",
                    )
                )

        if self.include_deterministic_fallback:
            fb_opts = self._fallback.solve(conflict, uav_states, restricted_zones, cfg, active_shield)
            options.extend(fb_opts)

        options.sort(
            key=lambda o: (1 if o.constraint_check.is_feasible else 0, o.composite_rank_score),
            reverse=True,
        )
        return options


def make_callable_rl_solver(
    policy_fn: Callable[[Any], Any],
    name: str = "rl_custom",
    action_mode: str = "continuous",
) -> RLPolicySolver:
    return RLPolicySolver(policy=policy_fn, name=name, action_mode=action_mode)
