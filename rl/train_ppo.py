"""
Safe-RL PPO Training Pipeline for Khối 5 Tactical Deconfliction.

Trains a Proximal Policy Optimization (PPO) agent using Stable-Baselines3 on
`TacticalDeconflictionEnv` with 3-stage Curriculum Learning (`easy` -> `medium` -> `hard`)
and 7-constraint `SafetyShield` action shielding.

Usage:
    python -m rl.train_ppo --total-steps 60000 --out models/ppo_tactical
    python -m rl.train_ppo --total-steps 150000 --action-mode continuous --seed 42
"""

from __future__ import annotations

import argparse
import datetime
import json
from pathlib import Path
import time
from typing import Any, Dict, List, Literal, Optional

import numpy as np
from stable_baselines3 import PPO
from stable_baselines3.common.callbacks import BaseCallback
from stable_baselines3.common.env_checker import check_env
from stable_baselines3.common.monitor import Monitor

from rl.env import RLConfig, TacticalDeconflictionEnv
from rl.scenario_generator import DifficultyLevel


class TacticalMetricsCallback(BaseCallback):
    """Logs episode-level safety, shield-override, and reward statistics for NCKH reporting."""

    def __init__(self, stage_name: str, history: List[Dict[str, Any]], log_every: int = 25):
        super().__init__(verbose=0)
        self.stage_name = stage_name
        self.history = history
        self.log_every = log_every
        self._ep_count = 0
        self._ep_reward = 0.0
        self._ep_len = 0
        self._ep_los = 0
        self._ep_nfz = 0
        self._ep_shield = 0

    def _on_step(self) -> bool:
        rewards = self.locals.get("rewards", [0.0])
        dones = self.locals.get("dones", [False])
        infos = self.locals.get("infos", [{}])

        self._ep_reward += float(rewards[0])
        self._ep_len += 1
        info = infos[0] if infos else {}
        if info.get("in_los"):
            self._ep_los += 1
        if info.get("in_nfz"):
            self._ep_nfz += 1
        if info.get("shield_overridden"):
            self._ep_shield += 1

        if bool(dones[0]):
            self._ep_count += 1
            record = {
                "stage": self.stage_name,
                "timesteps": int(self.num_timesteps),
                "episode": self._ep_count,
                "reward": round(self._ep_reward, 3),
                "length": self._ep_len,
                "los_steps": self._ep_los,
                "nfz_steps": self._ep_nfz,
                "shield_overrides": self._ep_shield,
                "goal_reached": bool(info.get("goal_reached", False)),
                "safe_episode": (self._ep_los == 0 and self._ep_nfz == 0),
            }
            self.history.append(record)

            if self._ep_count % self.log_every == 0:
                recent = self.history[-self.log_every :]
                avg_r = sum(x["reward"] for x in recent) / len(recent)
                safe_pct = 100.0 * sum(1 for x in recent if x["safe_episode"]) / len(recent)
                goal_pct = 100.0 * sum(1 for x in recent if x["goal_reached"]) / len(recent)
                avg_sh = sum(x["shield_overrides"] for x in recent) / len(recent)
                print(
                    f"  [{self.stage_name:<6}] step={self.num_timesteps:>7} | ep={self._ep_count:>4} | "
                    f"avg_reward={avg_r:>7.2f} | safe={safe_pct:>5.1f}% | goal={goal_pct:>5.1f}% | "
                    f"shield_overrides={avg_sh:.2f}",
                    flush=True,
                )

            self._ep_reward = 0.0
            self._ep_len = 0
            self._ep_los = 0
            self._ep_nfz = 0
            self._ep_shield = 0

        return True


def evaluate_policy_on_stage(
    model: PPO,
    difficulty: DifficultyLevel,
    action_mode: Literal["continuous", "discrete"],
    episodes: int = 12,
    seed: int = 1000,
) -> Dict[str, Any]:
    """Evaluates a trained PPO policy deterministically on held-out procedural scenarios."""
    env = TacticalDeconflictionEnv(
        RLConfig(
            action_mode=action_mode,
            difficulty=difficulty,
            use_safety_shield=True,
            background_solver="none",
        )
    )
    rewards: List[float] = []
    safe_eps = 0
    goal_eps = 0
    total_shield = 0
    total_los = 0
    total_nfz = 0

    for ep in range(episodes):
        obs, _ = env.reset(seed=seed + ep)
        done = False
        ep_r = 0.0
        ep_los = 0
        ep_nfz = 0
        ep_goal = False
        while not done:
            action, _ = model.predict(obs, deterministic=True)
            obs, reward, terminated, truncated, info = env.step(action)
            ep_r += float(reward)
            if info.get("in_los"):
                ep_los += 1
            if info.get("in_nfz"):
                ep_nfz += 1
            if info.get("shield_overridden"):
                total_shield += 1
            if info.get("goal_reached"):
                ep_goal = True
            done = bool(terminated or truncated)
        rewards.append(ep_r)
        total_los += ep_los
        total_nfz += ep_nfz
        if ep_los == 0 and ep_nfz == 0:
            safe_eps += 1
        if ep_goal:
            goal_eps += 1

    return {
        "difficulty": difficulty,
        "episodes": episodes,
        "mean_reward": round(float(np.mean(rewards)), 3),
        "std_reward": round(float(np.std(rewards)), 3),
        "safe_episode_rate_pct": round(100.0 * safe_eps / max(1, episodes), 1),
        "goal_reached_rate_pct": round(100.0 * goal_eps / max(1, episodes), 1),
        "avg_shield_overrides": round(total_shield / max(1, episodes), 2),
        "total_los_steps": total_los,
        "total_nfz_steps": total_nfz,
    }


def make_env(
    difficulty: DifficultyLevel,
    action_mode: Literal["continuous", "discrete"],
    use_safety_shield: bool = True,
) -> Monitor:
    env = TacticalDeconflictionEnv(
        RLConfig(
            action_mode=action_mode,
            difficulty=difficulty,
            use_safety_shield=use_safety_shield,
            background_solver="none",
        )
    )
    return Monitor(env)


def train_curriculum_ppo(
    total_steps: int = 60_000,
    action_mode: Literal["continuous", "discrete"] = "continuous",
    out_dir: Path = Path("models/ppo_tactical"),
    seed: int = 42,
    use_safety_shield: bool = True,
) -> Dict[str, Any]:
    out_dir.mkdir(parents=True, exist_ok=True)
    t_start = time.perf_counter()

    # 1. Verify Gymnasium compliance on the raw environment
    raw_env = TacticalDeconflictionEnv(
        RLConfig(action_mode=action_mode, difficulty="easy", use_safety_shield=use_safety_shield)
    )
    check_env(raw_env, warn=True)
    print(
        f"[OK] Gymnasium check_env passed | obs_dim={raw_env.obs_dim} | "
        f"action_mode={action_mode} | shield={use_safety_shield}",
        flush=True,
    )

    # 2. Split total steps across 3 curriculum stages: 25% easy -> 40% medium -> 35% hard
    easy_steps = max(4096, int(total_steps * 0.25))
    medium_steps = max(4096, int(total_steps * 0.40))
    hard_steps = max(4096, total_steps - easy_steps - medium_steps)
    stages: List[tuple[DifficultyLevel, int]] = [
        ("easy", easy_steps),
        ("medium", medium_steps),
        ("hard", hard_steps),
    ]

    env = make_env("easy", action_mode=action_mode, use_safety_shield=use_safety_shield)
    model = PPO(
        policy="MlpPolicy",
        env=env,
        learning_rate=3e-4,
        n_steps=1024,
        batch_size=64,
        n_epochs=10,
        gamma=0.99,
        gae_lambda=0.95,
        clip_range=0.2,
        ent_coef=0.01,
        policy_kwargs={"net_arch": [128, 128]},
        seed=seed,
        device="cpu",
        verbose=0,
    )

    history: List[Dict[str, Any]] = []
    stage_evals: List[Dict[str, Any]] = []
    best_score = -1e9
    best_model_path = out_dir / "ppo_tactical_best.zip"

    for stage_idx, (difficulty, steps) in enumerate(stages, start=1):
        print(
            f"\n=== Curriculum Stage {stage_idx}/3: difficulty='{difficulty}' ({steps:,} steps) ===",
            flush=True,
        )
        stage_env = make_env(difficulty, action_mode=action_mode, use_safety_shield=use_safety_shield)
        model.set_env(stage_env)
        cb = TacticalMetricsCallback(stage_name=difficulty, history=history, log_every=20)
        model.learn(total_timesteps=steps, callback=cb, reset_num_timesteps=False)

        eval_res = evaluate_policy_on_stage(
            model=model,
            difficulty=difficulty,
            action_mode=action_mode,
            episodes=12,
            seed=2000 + stage_idx * 100,
        )
        stage_evals.append(eval_res)
        print(f"  [EVAL {difficulty}] {eval_res}", flush=True)

        # Save stage checkpoint & track best model by safety-weighted score
        stage_ckpt = out_dir / f"ppo_tactical_{difficulty}.zip"
        model.save(str(stage_ckpt))
        composite_eval = eval_res["safe_episode_rate_pct"] * 1.0 + eval_res["mean_reward"] * 0.5
        if composite_eval >= best_score or stage_idx == len(stages):
            best_score = composite_eval
            model.save(str(best_model_path))

    final_model_path = out_dir / "ppo_tactical_final.zip"
    model.save(str(final_model_path))

    # Cross-stage final evaluation on all 3 difficulties
    final_evals = {
        diff: evaluate_policy_on_stage(
            model=model,
            difficulty=diff,
            action_mode=action_mode,
            episodes=15,
            seed=5000 + idx * 100,
        )
        for idx, diff in enumerate(("easy", "medium", "hard"))
    }

    elapsed_s = round(time.perf_counter() - t_start, 2)
    summary = {
        "generated_at_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "algorithm": "PPO (Stable-Baselines3) + 7-Constraint SafetyShield",
        "action_mode": action_mode,
        "use_safety_shield": use_safety_shield,
        "total_steps_trained": int(model.num_timesteps),
        "elapsed_seconds": elapsed_s,
        "seed": seed,
        "net_arch": [128, 128],
        "best_model_path": str(best_model_path),
        "final_model_path": str(final_model_path),
        "stage_evaluations": stage_evals,
        "final_cross_stage_eval": final_evals,
        "episodes_logged": len(history),
    }

    (out_dir / "training_summary.json").write_text(
        json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    (out_dir / "training_history.json").write_text(
        json.dumps(history, indent=2, ensure_ascii=False), encoding="utf-8"
    )

    print("\n=== TRAINING COMPLETE ===", flush=True)
    print(f"Total steps : {summary['total_steps_trained']:,} in {elapsed_s}s")
    print(f"Best model  : {best_model_path.resolve()}")
    for diff, ev in final_evals.items():
        print(
            f"  Final [{diff:<6}] safe={ev['safe_episode_rate_pct']:>5.1f}% | "
            f"goal={ev['goal_reached_rate_pct']:>5.1f}% | mean_reward={ev['mean_reward']:>7.2f} | "
            f"avg_shield={ev['avg_shield_overrides']:.2f}"
        )
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description="Train Safe-RL PPO policy for Khối 5 Tactical Deconfliction")
    parser.add_argument("--total-steps", type=int, default=60_000, help="Total PPO environment steps")
    parser.add_argument(
        "--action-mode",
        choices=["continuous", "discrete"],
        default="continuous",
        help="RL action space mode",
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=Path("models/ppo_tactical"),
        help="Directory to save trained PPO checkpoints and logs",
    )
    parser.add_argument("--seed", type=int, default=42, help="Random seed")
    parser.add_argument(
        "--no-shield",
        action="store_true",
        help="Disable SafetyShield during training (ablation study only)",
    )
    args = parser.parse_args()

    train_curriculum_ppo(
        total_steps=args.total_steps,
        action_mode=args.action_mode,
        out_dir=args.out,
        seed=args.seed,
        use_safety_shield=not args.no_shield,
    )


if __name__ == "__main__":
    main()
