"""Quantitative evaluation metrics for Khối 5 Tactical Deconfliction benchmarks."""

from dataclasses import asdict, dataclass
import math
from typing import Any, Dict, List, Optional


@dataclass
class ScenarioRunMetrics:
    scenario_id: str
    scenario_name: str
    solver_name: str
    expected_conflict: bool
    detected_conflict: bool
    false_positive: bool
    missed_detection: bool
    first_detection_time_s: Optional[float]
    first_detection_t_cpa_s: Optional[float]
    los_steps: int
    los_duration_s: float
    nfz_breach_steps: int
    zero_violation_success: bool
    min_horizontal_sep_m: Optional[float]
    min_vertical_sep_m: Optional[float]
    min_normalized_sep: Optional[float]
    maneuvers_issued: int
    avg_path_overhead_pct: float
    goal_reached_pct: float
    avg_compute_ms: float
    p95_compute_ms: float
    scenario_tier: str = "standard"

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass
class SolverAggregateSummary:
    solver_name: str
    total_scenarios: int
    conflict_scenarios: int
    nominal_scenarios: int
    detection_recall_pct: float
    false_positive_rate_pct: float
    zero_violation_rate_pct: float
    conflict_resolution_rate_pct: float
    avg_path_overhead_pct: float
    avg_goal_reached_pct: float
    avg_compute_ms: float
    p95_compute_ms: float

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


def percentile(values: List[float], pct: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    idx = min(len(ordered) - 1, max(0, int(math.ceil((pct / 100.0) * len(ordered))) - 1))
    return ordered[idx]


def aggregate_solver_metrics(solver_name: str, runs: List[ScenarioRunMetrics]) -> SolverAggregateSummary:
    conflict_runs = [r for r in runs if r.expected_conflict]
    nominal_runs = [r for r in runs if not r.expected_conflict]

    tp = sum(1 for r in conflict_runs if r.detected_conflict)
    fp = sum(1 for r in nominal_runs if r.false_positive)
    zero_viol_all = sum(1 for r in runs if r.zero_violation_success)
    zero_viol_conf = sum(1 for r in conflict_runs if r.zero_violation_success)

    recall = (100.0 * tp / len(conflict_runs)) if conflict_runs else 100.0
    fpr = (100.0 * fp / len(nominal_runs)) if nominal_runs else 0.0
    zero_viol_rate = (100.0 * zero_viol_all / len(runs)) if runs else 0.0
    conf_res_rate = (100.0 * zero_viol_conf / len(conflict_runs)) if conflict_runs else 100.0

    avg_overhead = sum(r.avg_path_overhead_pct for r in runs) / max(1, len(runs))
    avg_goal = sum(r.goal_reached_pct for r in runs) / max(1, len(runs))
    avg_ms = sum(r.avg_compute_ms for r in runs) / max(1, len(runs))
    p95_ms = max((r.p95_compute_ms for r in runs), default=0.0)

    return SolverAggregateSummary(
        solver_name=solver_name,
        total_scenarios=len(runs),
        conflict_scenarios=len(conflict_runs),
        nominal_scenarios=len(nominal_runs),
        detection_recall_pct=round(recall, 1),
        false_positive_rate_pct=round(fpr, 1),
        zero_violation_rate_pct=round(zero_viol_rate, 1),
        conflict_resolution_rate_pct=round(conf_res_rate, 1),
        avg_path_overhead_pct=round(avg_overhead, 2),
        avg_goal_reached_pct=round(avg_goal, 1),
        avg_compute_ms=round(avg_ms, 3),
        p95_compute_ms=round(p95_ms, 3),
    )
