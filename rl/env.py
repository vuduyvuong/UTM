"""
Gymnasium-Compatible Safe-RL Environment wrapping `ClosedLoopTacticalSim`.

Supports:
- Standard Gymnasium API (`reset`, `step`, `observation_space`, `action_space`)
- Continuous (Box[-1, 1]^3) or Discrete (9 macro-actions) action spaces
- Procedural curriculum scenarios (`easy` | `medium` | `hard`) OR fixed benchmark scenarios
- Built-in Safe-RL Action Shielding through the exact production 7-constraint `SafetyShield`
- Decomposed reward breakdown in `info["reward_breakdown"]` for transparent RL debugging
"""

from __future__ import annotations

from dataclasses import dataclass
import math
import random
from typing import Any, Dict, List, Literal, Optional, Sequence, Tuple

from app.core.conflict_detector import ConflictDetector
from app.core.safety_shield import SafetyShield
from app.core.solvers.hybrid_solver import HybridDeterministicSolver, get_solver
from app.core.spatial_math import check_nfz_breach, haversine_distance_m
from app.core.trajectory_predictor import TrajectoryPredictor
from app.models.schemas import SafetyConfigPayload
from benchmark.sim_engine import ClosedLoopTacticalSim, ScenarioDefinition
from rl.observation import (
    DISCRETE_MACRO_ACTIONS,
    decode_rl_action,
    extract_ego_observation,
    observation_dim,
)
from rl.scenario_generator import DifficultyLevel, generate_random_tactical_scenario
from rl.spaces import GymBaseEnv, make_box_space, make_discrete_space, to_obs_array


@dataclass
class RewardWeights:
    """Transparent reward shaping weights for Tactical Deconfliction Safe-RL."""

    goal_progress: float = 2.0        # Reward per 100m progress toward goal
    goal_reached: float = 25.0        # Terminal bonus on reaching goal safely
    los_penalty: float = 15.0         # Heavy penalty per decision step in Loss of Separation
    nfz_penalty: float = 20.0         # Heavy penalty per decision step inside 3D NFZ
    margin_shaping: float = 1.5       # Smooth penalty when normalized sep < 1.5x
    effort_penalty: float = 0.25      # Penalty proportional to maneuver magnitude
    jerk_penalty: float = 0.15        # Penalty on abrupt action changes between consecutive steps
    shield_penalty: float = 1.0       # Penalty when SafetyShield overrides an unsafe RL action
    time_penalty: float = 0.05        # Mild per-step time penalty to prevent loitering


@dataclass
class RLConfig:
    max_neighbors: int = 4
    action_mode: Literal["continuous", "discrete"] = "continuous"
    decision_interval_s: float = 1.0
    use_safety_shield: bool = True
    difficulty: DifficultyLevel = "medium"
    background_solver: Literal["none", "rule_based", "velocity_obstacle", "hybrid"] = "none"
    fixed_scenario: Optional[ScenarioDefinition] = None
    ego_uav_id: Optional[str] = None
    rewards: RewardWeights = None  # type: ignore[assignment]

    def __post_init__(self) -> None:
        if self.rewards is None:
            self.rewards = RewardWeights()


class TacticalDeconflictionEnv(GymBaseEnv):
    """
    Single-agent Ego-centric Safe-RL Gymnasium environment in 3D Da Nang airspace.
    Can also serve as the foundation for Multi-Agent RL (CTDE / MAPPO) by stepping all UAVs simultaneously.
    """

    metadata = {"render_modes": ["ansi"]}

    def __init__(self, config: Optional[RLConfig] = None):
        super().__init__()
        self.config = config or RLConfig()
        self.obs_dim = observation_dim(self.config.max_neighbors)
        self.observation_space = make_box_space(-1.0, 1.0, self.obs_dim)
        if self.config.action_mode == "discrete":
            self.action_space = make_discrete_space(len(DISCRETE_MACRO_ACTIONS))
        else:
            self.action_space = make_box_space(-1.0, 1.0, 3)

        self._seed: int = 42
        self._episode_counter: int = 0
        self._rng = random.Random(self._seed)

        self.scenario: Optional[ScenarioDefinition] = None
        self.sim: Optional[ClosedLoopTacticalSim] = None
        self.ego_id: str = "EGO-01"
        self.safety_config: SafetyConfigPayload = SafetyConfigPayload()
        self.detector: Optional[ConflictDetector] = None
        self.shield: Optional[SafetyShield] = None
        self.fallback_solver = HybridDeterministicSolver()
        self.bg_solver = (
            None if self.config.background_solver == "none" else get_solver(self.config.background_solver)
        )

        self._prev_dist_to_goal: float = 0.0
        self._prev_action_vec: Tuple[float, float, float] = (0.0, 0.0, 0.0)
        self._step_count: int = 0
        self._total_los_steps: int = 0
        self._total_nfz_steps: int = 0
        self._shield_interventions: int = 0

    def reset(
        self,
        *,
        seed: Optional[int] = None,
        options: Optional[Dict[str, Any]] = None,
    ) -> Tuple[Any, Dict[str, Any]]:
        if seed is not None:
            self._seed = int(seed)
            self._rng = random.Random(self._seed)
            self._episode_counter = 0

        self._episode_counter += 1
        ep_seed = self._seed + self._episode_counter * 97

        opts = options or {}
        if "scenario" in opts and isinstance(opts["scenario"], ScenarioDefinition):
            self.scenario = opts["scenario"]
        elif self.config.fixed_scenario is not None:
            self.scenario = self.config.fixed_scenario
        else:
            diff = opts.get("difficulty", self.config.difficulty)
            self.scenario = generate_random_tactical_scenario(seed=ep_seed, difficulty=diff)

        self.sim = ClosedLoopTacticalSim(self.scenario)
        self.safety_config = self.scenario.safety_config or SafetyConfigPayload()
        self.ego_id = (
            self.config.ego_uav_id
            if (self.config.ego_uav_id and self.config.ego_uav_id in self.sim.uavs)
            else next(iter(self.sim.uavs.keys()))
        )

        self.detector = ConflictDetector(
            horizontal_threshold_m=self.safety_config.horizontal_separation_m,
            vertical_threshold_m=self.safety_config.vertical_separation_m,
            lookahead_window_s=self.safety_config.lookahead_window_s,
            time_to_cpa_warning_s=self.safety_config.time_warning_s,
            time_to_cpa_critical_s=self.safety_config.time_critical_s,
            nfz_safety_buffer_m=self.safety_config.nfz_safety_buffer_m,
        )
        self.shield = SafetyShield(
            min_horizontal_separation_m=self.safety_config.horizontal_separation_m,
            min_vertical_separation_m=self.safety_config.vertical_separation_m,
            min_altitude_m=self.safety_config.min_altitude_m,
            max_altitude_m=self.safety_config.max_altitude_m,
            lookahead_window_s=self.safety_config.lookahead_window_s,
            nfz_safety_buffer_m=self.safety_config.nfz_safety_buffer_m,
        )

        ego_rt = self.sim.uavs[self.ego_id]
        self._prev_dist_to_goal = haversine_distance_m(
            ego_rt.lat, ego_rt.lon, ego_rt.spec.goal_lat, ego_rt.spec.goal_lon
        )
        self._prev_action_vec = (0.0, 0.0, 0.0)
        self._step_count = 0
        self._total_los_steps = 0
        self._total_nfz_steps = 0
        self._shield_interventions = 0

        obs = self._get_ego_obs()
        info = {
            "scenario_id": self.scenario.scenario_id,
            "ego_id": self.ego_id,
            "num_uavs": len(self.sim.uavs),
            "num_nfzs": len(self.scenario.restricted_zones),
            "dist_to_goal_m": round(self._prev_dist_to_goal, 2),
        }
        return obs, info

    def _get_ego_obs(self) -> Any:
        assert self.sim is not None and self.scenario is not None
        obs_map = self.sim.get_observed_states()
        ego_rt = self.sim.uavs[self.ego_id]
        vec = extract_ego_observation(
            ego_id=self.ego_id,
            uav_states=obs_map,
            goal_lat=ego_rt.spec.goal_lat,
            goal_lon=ego_rt.spec.goal_lon,
            goal_alt_m=ego_rt.spec.goal_alt_m,
            restricted_zones=self.scenario.restricted_zones,
            safety_config=self.safety_config,
            max_neighbors=self.config.max_neighbors,
        )
        return to_obs_array(vec)

    def _action_as_norm_vec(self, action: Any) -> Tuple[float, float, float]:
        if self.config.action_mode == "discrete":
            idx = max(0, min(len(DISCRETE_MACRO_ACTIONS) - 1, int(action)))
            _, dh, da, ds = DISCRETE_MACRO_ACTIONS[idx]
            return (dh / 60.0, da / 30.0, ds / 6.0)
        vals: Sequence[float] = list(action)
        return (
            float(vals[0]) if len(vals) > 0 else 0.0,
            float(vals[1]) if len(vals) > 1 else 0.0,
            float(vals[2]) if len(vals) > 2 else 0.0,
        )

    def _ego_physical_audit(self) -> Tuple[float, bool, bool]:
        """Audits ego UAV ground-truth separation and NFZ compliance."""
        assert self.sim is not None and self.scenario is not None
        ego_rt = self.sim.uavs[self.ego_id]
        cfg = self.safety_config

        nfz_breach = False
        if self.scenario.restricted_zones:
            nfz_breach = (
                check_nfz_breach(
                    ego_rt.lat,
                    ego_rt.lon,
                    ego_rt.alt_m,
                    self.scenario.restricted_zones,
                    horizontal_buffer_m=0.0,
                )
                is not None
            )

        min_norm = float("inf")
        in_los = False
        for uid, other in self.sim.uavs.items():
            if uid == self.ego_id or not other.active or other.reached_goal:
                continue
            dh = haversine_distance_m(ego_rt.lat, ego_rt.lon, other.lat, other.lon)
            dv = abs(ego_rt.alt_m - other.alt_m)
            norm = max(dh / cfg.horizontal_separation_m, dv / cfg.vertical_separation_m)
            if norm < min_norm:
                min_norm = norm
            if dh < cfg.horizontal_separation_m and dv < cfg.vertical_separation_m:
                in_los = True

        return min_norm, in_los, nfz_breach

    def step(self, action: Any) -> Tuple[Any, float, bool, bool, Dict[str, Any]]:
        if self.sim is None or self.scenario is None or self.detector is None or self.shield is None:
            raise RuntimeError("Gọi reset() trước khi gọi step().")

        self._step_count += 1
        obs_map = self.sim.get_observed_states()
        ego_obs = obs_map.get(self.ego_id)
        ego_rt = self.sim.uavs[self.ego_id]
        shield_triggered = False

        # Detect current conflicts involving ego & background UAVs
        conflicts = self.detector.detect_conflicts(
            uav_states=obs_map,
            restricted_zones=self.scenario.restricted_zones,
            safety_config=self.safety_config,
            include_nfz_conflicts=True,
        )
        ego_conflicts = [
            c for c in conflicts if c.uav_a_id == self.ego_id or c.uav_b_id == self.ego_id
        ]

        # Decode RL action & optionally filter through production SafetyShield
        if ego_obs is not None and not ego_rt.reached_goal:
            raw_adj = decode_rl_action(
                action,
                ego_state=ego_obs,
                safety_config=self.safety_config,
                action_mode=self.config.action_mode,
            )

            chosen_adj = raw_adj
            if self.config.use_safety_shield:
                other_states = {uid: st for uid, st in obs_map.items() if uid != self.ego_id}
                if ego_conflicts:
                    primary_conflict = ego_conflicts[0]
                    is_raw_safe = False
                    if raw_adj is not None:
                        proj_traj = TrajectoryPredictor.project_maneuver_trajectory(
                            ego_obs,
                            raw_adj,
                            duration_s=self.safety_config.lookahead_window_s,
                            step_s=2.0,
                        )
                        val = self.shield.validate(
                            target_uav=ego_obs,
                            other_uav_states=other_states,
                            conflict=primary_conflict,
                            adjustment=raw_adj,
                            projected_trajectory=proj_traj,
                            restricted_zones=self.scenario.restricted_zones,
                            safety_config=self.safety_config,
                        )
                        is_raw_safe = val.constraint_check.is_feasible

                    if not is_raw_safe:
                        # Shield intervenes with highest-ranked feasible deterministic fallback for ego
                        fb_opts = self.fallback_solver.solve(
                            conflict=primary_conflict,
                            uav_states=obs_map,
                            restricted_zones=self.scenario.restricted_zones,
                            safety_config=self.safety_config,
                            shield=self.shield,
                        )
                        ego_fb = [
                            o
                            for o in fb_opts
                            if o.constraint_check.is_feasible and o.target_uav_id == self.ego_id
                        ]
                        any_fb = [o for o in fb_opts if o.constraint_check.is_feasible]
                        if ego_fb:
                            chosen_adj = ego_fb[0].adjustment
                            shield_triggered = True
                        elif any_fb and any_fb[0].target_uav_id == self.ego_id:
                            chosen_adj = any_fb[0].adjustment
                            shield_triggered = True
                elif raw_adj is not None:
                    # Even without an active primary conflict, ensure RL maneuver doesn't enter NFZ or breach bounds
                    proj_traj = TrajectoryPredictor.project_maneuver_trajectory(
                        ego_obs,
                        raw_adj,
                        duration_s=min(20.0, self.safety_config.lookahead_window_s),
                        step_s=2.0,
                    )
                    breaches_nfz = any(
                        check_nfz_breach(
                            pt.latitude,
                            pt.longitude,
                            pt.altitude_m,
                            self.scenario.restricted_zones,
                            horizontal_buffer_m=self.safety_config.nfz_safety_buffer_m if pt.time_offset_s > 0 else 0.0,
                        )
                        is not None
                        for pt in proj_traj
                    ) if self.scenario.restricted_zones else False
                    out_of_alt = any(
                        pt.altitude_m < self.safety_config.min_altitude_m - 1e-3
                        or pt.altitude_m > self.safety_config.max_altitude_m + 1e-3
                        for pt in proj_traj
                    )
                    causes_uav_breach = any(
                        SafetyShield._evaluate_trajectory_vs_uav(
                            proj_traj,
                            other_st,
                            self.safety_config.horizontal_separation_m,
                            self.safety_config.vertical_separation_m,
                        )[0]
                        for other_st in other_states.values()
                    )
                    if breaches_nfz or out_of_alt or causes_uav_breach:
                        chosen_adj = None
                        shield_triggered = True

            if shield_triggered:
                self._shield_interventions += 1

            if chosen_adj is not None:
                self.sim.apply_maneuver(
                    self.ego_id, chosen_adj, hold_duration_s=max(2.0, self.config.decision_interval_s * 1.5)
                )
            else:
                ego_rt.active_maneuver = None
                ego_rt.maneuver_hold_remaining_s = 0.0

        # Optionally let background UAVs run cooperative deterministic deconfliction
        if self.bg_solver is not None and conflicts:
            for c in conflicts:
                if c.uav_a_id == self.ego_id or c.uav_b_id == self.ego_id:
                    continue
                opts = self.bg_solver.solve(
                    conflict=c,
                    uav_states=obs_map,
                    restricted_zones=self.scenario.restricted_zones,
                    safety_config=self.safety_config,
                    shield=self.shield,
                )
                feasible = [o for o in opts if o.constraint_check.is_feasible]
                if feasible:
                    self.sim.apply_maneuver(feasible[0].target_uav_id, feasible[0].adjustment, hold_duration_s=6.0)

        # Advance physics for `decision_interval_s`
        sub_steps = max(1, int(round(self.config.decision_interval_s / self.scenario.dt_s)))
        step_los = False
        step_nfz = False
        step_min_norm = float("inf")

        for _ in range(sub_steps):
            self.sim.step()
            min_norm, in_los, nfz_breach = self._ego_physical_audit()
            if min_norm < step_min_norm:
                step_min_norm = min_norm
            if in_los:
                step_los = True
            if nfz_breach:
                step_nfz = True
            if ego_rt.reached_goal:
                break

        if step_los:
            self._total_los_steps += 1
        if step_nfz:
            self._total_nfz_steps += 1

        # Compute decomposed reward
        w = self.config.rewards
        curr_dist = haversine_distance_m(
            ego_rt.lat, ego_rt.lon, ego_rt.spec.goal_lat, ego_rt.spec.goal_lon
        )
        progress_m = self._prev_dist_to_goal - curr_dist
        self._prev_dist_to_goal = curr_dist

        a_vec = self._action_as_norm_vec(action)
        effort = (abs(a_vec[0]) + abs(a_vec[1]) + abs(a_vec[2])) / 3.0
        jerk = math.sqrt(
            (a_vec[0] - self._prev_action_vec[0]) ** 2
            + (a_vec[1] - self._prev_action_vec[1]) ** 2
            + (a_vec[2] - self._prev_action_vec[2]) ** 2
        )
        self._prev_action_vec = a_vec

        r_prog = w.goal_progress * (progress_m / 100.0)
        r_goal = w.goal_reached if ego_rt.reached_goal else 0.0
        r_los = -w.los_penalty if step_los else 0.0
        r_nfz = -w.nfz_penalty if step_nfz else 0.0
        r_margin = (
            -w.margin_shaping * max(0.0, 1.5 - step_min_norm)
            if math.isfinite(step_min_norm) and step_min_norm < 1.5
            else 0.0
        )
        r_effort = -w.effort_penalty * effort
        r_jerk = -w.jerk_penalty * jerk
        r_shield = -w.shield_penalty if shield_triggered else 0.0
        r_time = -w.time_penalty

        total_reward = round(
            r_prog + r_goal + r_los + r_nfz + r_margin + r_effort + r_jerk + r_shield + r_time,
            4,
        )

        terminated = bool(ego_rt.reached_goal)
        truncated = bool(self.sim.sim_time_s >= self.scenario.duration_s and not terminated)

        next_obs = self._get_ego_obs()
        info = {
            "sim_time_s": self.sim.sim_time_s,
            "step": self._step_count,
            "dist_to_goal_m": round(curr_dist, 2),
            "ego_min_norm_sep": round(step_min_norm, 3) if math.isfinite(step_min_norm) else None,
            "in_los": step_los,
            "in_nfz": step_nfz,
            "total_los_steps": self._total_los_steps,
            "total_nfz_steps": self._total_nfz_steps,
            "shield_triggered": shield_triggered,
            "shield_interventions": self._shield_interventions,
            "reached_goal": ego_rt.reached_goal,
            "reward_breakdown": {
                "progress": round(r_prog, 4),
                "goal": round(r_goal, 4),
                "los": round(r_los, 4),
                "nfz": round(r_nfz, 4),
                "margin": round(r_margin, 4),
                "effort": round(r_effort, 4),
                "jerk": round(r_jerk, 4),
                "shield": round(r_shield, 4),
                "time": round(r_time, 4),
            },
        }
        return next_obs, total_reward, terminated, truncated, info
