"""
Optional Gymnasium & NumPy compatibility shim for Khối 5 Safe-RL Environment.

- When `gymnasium` and `numpy` are installed (via `pip install -r requirements-rl.txt`),
  `TacticalDeconflictionEnv` is a genuine `gymnasium.Env` ready for `check_env()` and Stable-Baselines3.
- When running in minimal deterministic environments without ML packages, provides lightweight
  API-compatible `Env`, `Box`, and `Discrete` classes so tests and dry-run rollouts work out of the box.
"""

from __future__ import annotations

import random
from typing import Any, List, Optional, Sequence, Tuple

try:
    import numpy as np  # type: ignore[import-not-found]

    HAS_NUMPY = True
except ImportError:  # pragma: no cover - active when numpy not installed
    np = None  # type: ignore[assignment]
    HAS_NUMPY = False

try:
    import gymnasium as gym  # type: ignore[import-not-found]
    from gymnasium import spaces as gym_spaces  # type: ignore[import-not-found]

    HAS_GYMNASIUM = True
except ImportError:  # pragma: no cover - active when gymnasium not installed
    gym = None  # type: ignore[assignment]
    gym_spaces = None  # type: ignore[assignment]
    HAS_GYMNASIUM = False


if HAS_GYMNASIUM and HAS_NUMPY:
    GymBaseEnv = gym.Env
else:
    class GymBaseEnv:  # type: ignore[no-redef]
        """Minimal Gymnasium-compatible base class when `gymnasium` is not installed."""

        metadata: dict[str, Any] = {"render_modes": []}
        observation_space: Any = None
        action_space: Any = None

        def reset(self, *, seed: Optional[int] = None, options: Optional[dict[str, Any]] = None):
            raise NotImplementedError

        def step(self, action: Any):
            raise NotImplementedError

        def render(self):
            return None

        def close(self):
            return None


class _FallbackBox:
    def __init__(self, low: float, high: float, shape: Tuple[int, ...]):
        self.low = [float(low)] * shape[0]
        self.high = [float(high)] * shape[0]
        self.shape = shape
        self.dtype = float

    def sample(self, rng: Optional[random.Random] = None) -> List[float]:
        r = rng or random.Random()
        return [r.uniform(lo, hi) for lo, hi in zip(self.low, self.high)]

    def contains(self, x: Sequence[float]) -> bool:
        if len(x) != self.shape[0]:
            return False
        return all(lo - 1e-6 <= float(v) <= hi + 1e-6 for v, lo, hi in zip(x, self.low, self.high))


class _FallbackDiscrete:
    def __init__(self, n: int):
        self.n = int(n)
        self.shape: Tuple[int, ...] = ()
        self.dtype = int

    def sample(self, rng: Optional[random.Random] = None) -> int:
        r = rng or random.Random()
        return r.randrange(self.n)

    def contains(self, x: Any) -> bool:
        try:
            idx = int(x)
        except (TypeError, ValueError):
            return False
        return 0 <= idx < self.n


def make_box_space(low: float, high: float, dim: int) -> Any:
    if HAS_GYMNASIUM and HAS_NUMPY:
        return gym_spaces.Box(
            low=np.full((dim,), low, dtype=np.float32),
            high=np.full((dim,), high, dtype=np.float32),
            shape=(dim,),
            dtype=np.float32,
        )
    return _FallbackBox(low=low, high=high, shape=(dim,))


def make_discrete_space(n: int) -> Any:
    if HAS_GYMNASIUM and HAS_NUMPY:
        return gym_spaces.Discrete(n)
    return _FallbackDiscrete(n)


def to_obs_array(values: Sequence[float]) -> Any:
    if HAS_NUMPY:
        return np.asarray(values, dtype=np.float32)
    return [float(v) for v in values]
