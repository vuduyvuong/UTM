"""Unit & integration tests for Khối 5 Phase 2 Safe-RL Gymnasium environment and RLPolicySolver."""

import math

from app.core.conflict_detector import ConflictDetector
from app.core.safety_shield import SafetyShield
from app.core.solvers.rl_policy_solver import make_callable_rl_solver
from benchmark.scenarios import get_standard_scenarios
from benchmark.sim_engine import ClosedLoopTacticalSim
from rl.env import RLConfig, TacticalDeconflictionEnv
from rl.observation import observation_dim
from rl.scenario_generator import generate_random_tactical_scenario


def test_procedural_scenario_generator_reproducibility_and_tiers():
    s_easy = generate_random_tactical_scenario(seed=7, difficulty="easy")
    s_easy_repeat = generate_random_tactical_scenario(seed=7, difficulty="easy")
    assert len(s_easy.uavs) == len(s_easy_repeat.uavs)
    assert s_easy.uavs[0].start_lat == s_easy_repeat.uavs[0].start_lat

    s_hard = generate_random_tactical_scenario(seed=99, difficulty="hard")
    assert 6 <= len(s_hard.uavs) <= 10
    assert len(s_hard.restricted_zones) >= 2
    assert s_hard.wind_noise_std_mps > 0.0
    assert s_hard.position_noise_std_m > 0.0
    assert s_hard.telemetry_delay_steps >= 1


def test_gym_env_continuous_rollout_and_safety_shield():
    s03 = next(s for s in get_standard_scenarios() if s.scenario_id == "S03_HEAD_ON_CONVERGENCE")
    env = TacticalDeconflictionEnv(
        RLConfig(
            max_neighbors=4,
            action_mode="continuous",
            use_safety_shield=True,
            fixed_scenario=s03,
        )
    )
    obs, info = env.reset(seed=42)
    assert len(obs) == observation_dim(4) == 52
    assert all(math.isfinite(float(v)) for v in obs)
    assert env.observation_space.contains(obs)
    assert info["scenario_id"] == "S03_HEAD_ON_CONVERGENCE"

    # Deliberately feed naive zero action (straight into head-on collision) -> SafetyShield MUST intervene & prevent LoS!
    total_reward = 0.0
    done = False
    steps = 0
    last_info = info
    while not done and steps < 100:
        obs, reward, terminated, truncated, last_info = env.step([0.0, 0.0, 0.0])
        assert all(math.isfinite(float(v)) for v in obs)
        assert "reward_breakdown" in last_info
        total_reward += reward
        done = terminated or truncated
        steps += 1

    assert done
    assert last_info["shield_interventions"] >= 1
    assert last_info["total_los_steps"] == 0
    assert last_info["reached_goal"] is True
    assert total_reward > 0.0


def test_gym_env_discrete_procedural_episode():
    env = TacticalDeconflictionEnv(
        RLConfig(
            max_neighbors=4,
            action_mode="discrete",
            difficulty="medium",
            use_safety_shield=True,
        )
    )
    obs, _ = env.reset(seed=123)
    assert len(obs) == 52
    assert env.action_space.n == 9

    for action in [0, 1, 5, 0, 2, 0]:
        obs, reward, terminated, truncated, info = env.step(action)
        assert len(obs) == 52
        assert math.isfinite(reward)
        if terminated or truncated:
            break


def test_rl_policy_solver_integrates_with_detector_and_shield():
    s03 = next(s for s in get_standard_scenarios() if s.scenario_id == "S03_HEAD_ON_CONVERGENCE")
    sim = ClosedLoopTacticalSim(s03)
    obs = sim.get_observed_states()
    detector = ConflictDetector()
    shield = SafetyShield()
    conflicts = detector.detect_conflicts(obs, safety_config=s03.safety_config)
    assert len(conflicts) == 1

    # Mock RL policy proposing +25m climb (alt_norm = +0.85 -> +25.5m)
    rl_solver = make_callable_rl_solver(lambda _obs: [0.0, 0.85, 0.0], name="rl_ppo_mock")
    options = rl_solver.solve(
        conflict=conflicts[0],
        uav_states=obs,
        restricted_zones=s03.restricted_zones,
        safety_config=s03.safety_config,
        shield=shield,
    )
    assert len(options) >= 1
    rl_opts = [o for o in options if o.solver_name == "rl_ppo_mock"]
    assert len(rl_opts) == 1
    assert rl_opts[0].constraint_check.is_feasible is True
    assert len(rl_opts[0].projected_trajectory) >= 5
