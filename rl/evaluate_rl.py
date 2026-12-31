"""
Benchmark Evaluator for Trained Safe-RL PPO Policy on S01-S14 Scenarios.

Registers both:
- `rl_ppo_pure`: Trained PPO + 7-Constraint SafetyShield (NO deterministic fallback, pure RL ablation)
- `rl_ppo`: Trained PPO + 7-Constraint SafetyShield + Hybrid fallback (production Safe-RL stack)

into `SOLVER_REGISTRY` and runs the standardized 14-scenario benchmark suite against
`none`, `rule_based`, `velocity_obstacle`, and `hybrid`.

Usage:
    python -m rl.evaluate_rl --model models/ppo_tactical/ppo_tactical_best.zip
"""

from __future__ import annotations

import argparse
from pathlib import Path
from typing import List

from stable_baselines3 import PPO

from app.core.solvers.hybrid_solver import SOLVER_REGISTRY
from app.core.solvers.rl_policy_solver import RLPolicySolver
from benchmark.run_benchmark import run_benchmark_suite


def main() -> None:
    parser = argparse.ArgumentParser(description="Benchmark trained Safe-RL PPO against deterministic solvers")
    parser.add_argument(
        "--model",
        type=Path,
        default=Path("models/ppo_tactical/ppo_tactical_best.zip"),
        help="Path to trained SB3 PPO .zip model",
    )
    parser.add_argument(
        "--action-mode",
        choices=["continuous", "discrete"],
        default="continuous",
    )
    parser.add_argument(
        "--suite",
        choices=["standard", "stress", "all"],
        default="all",
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=Path("benchmark_results/rl_comparison"),
    )
    args = parser.parse_args()

    if not args.model.exists():
        raise FileNotFoundError(f"Trained PPO model not found: {args.model}")

    policy = PPO.load(str(args.model), device="cpu")
    SOLVER_REGISTRY["rl_ppo_pure"] = RLPolicySolver(
        policy=policy,
        name="rl_ppo_pure",
        action_mode=args.action_mode,
        include_deterministic_fallback=False,
    )
    SOLVER_REGISTRY["rl_ppo"] = RLPolicySolver(
        policy=policy,
        name="rl_ppo",
        action_mode=args.action_mode,
        include_deterministic_fallback=True,
    )

    solvers: List[str] = [
        "none",
        "rule_based",
        "velocity_obstacle",
        "hybrid",
        "rl_ppo_pure",
        "rl_ppo",
    ]
    result = run_benchmark_suite(solvers=solvers, output_dir=args.out, suite=args.suite)

    print("\n=== KHOI 5 BENCHMARK: DETERMINISTIC vs SAFE-RL (PPO) ===")
    header = (
        f"{'Solver':<20} {'Recall':>8} {'FPR':>7} {'Resolved':>10} "
        f"{'ZeroViol':>10} {'Overhead':>10} {'Goal':>7} {'Avg ms':>8} {'P95 ms':>8}"
    )
    print(header)
    print("-" * len(header))
    for s in result["summaries"]:
        print(
            f"{s['solver_name']:<20} "
            f"{s['detection_recall_pct']:>7.1f}% "
            f"{s['false_positive_rate_pct']:>6.1f}% "
            f"{s['conflict_resolution_rate_pct']:>9.1f}% "
            f"{s['zero_violation_rate_pct']:>9.1f}% "
            f"{s['avg_path_overhead_pct']:>9.2f}% "
            f"{s['avg_goal_reached_pct']:>6.1f}% "
            f"{s['avg_compute_ms']:>8.3f} "
            f"{s['p95_compute_ms']:>8.3f}"
        )
    print(f"\nFull reports saved to: {args.out.resolve()}")


if __name__ == "__main__":
    main()
