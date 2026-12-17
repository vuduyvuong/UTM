"""
CLI Benchmark Runner for Khối 5 Tactical Deconfliction Algorithms.

Evaluates `none` (unmitigated baseline), `rule_based`, `velocity_obstacle`, and `hybrid`
across all standardized scenarios, exporting JSON, CSV, and Markdown report tables.

Usage:
    python -m benchmark.run_benchmark
"""

import argparse
import csv
import datetime
import json
import math
from pathlib import Path
import time
from typing import Dict, List, Optional

from app.core.conflict_detector import ConflictDetector
from app.core.safety_shield import SafetyShield
from app.core.solvers.hybrid_solver import get_solver
from app.core.trajectory_predictor import KinematicStateTracker
from app.models.schemas import SafetyConfigPayload
from benchmark.metrics import (
    ScenarioRunMetrics,
    SolverAggregateSummary,
    aggregate_solver_metrics,
    percentile,
)
from benchmark.scenarios import get_all_scenarios, get_standard_scenarios, get_stress_scenarios
from benchmark.sim_engine import ClosedLoopTacticalSim, ScenarioDefinition


def run_single_scenario(
    scenario: ScenarioDefinition,
    solver_name: str,
    decision_interval_s: float = 1.0,
) -> ScenarioRunMetrics:
    """Runs a full closed-loop simulation for one (scenario, solver) pair."""
    sim = ClosedLoopTacticalSim(scenario)
    cfg = scenario.safety_config or SafetyConfigPayload()

    detector = ConflictDetector(
        horizontal_threshold_m=cfg.horizontal_separation_m,
        vertical_threshold_m=cfg.vertical_separation_m,
        lookahead_window_s=cfg.lookahead_window_s,
        time_to_cpa_warning_s=cfg.time_warning_s,
        time_to_cpa_critical_s=cfg.time_critical_s,
        nfz_safety_buffer_m=cfg.nfz_safety_buffer_m,
    )
    shield = SafetyShield(
        min_horizontal_separation_m=cfg.horizontal_separation_m,
        min_vertical_separation_m=cfg.vertical_separation_m,
        min_altitude_m=cfg.min_altitude_m,
        max_altitude_m=cfg.max_altitude_m,
        lookahead_window_s=cfg.lookahead_window_s,
        nfz_safety_buffer_m=cfg.nfz_safety_buffer_m,
    )
    use_smoothing = solver_name.endswith("_smoothed")
    base_solver_name = solver_name[:-9] if use_smoothing else solver_name
    solver = None if base_solver_name == "none" else get_solver(base_solver_name)
    tracker = KinematicStateTracker() if use_smoothing else None

    detected_any = False
    first_det_time: Optional[float] = None
    first_det_t_cpa: Optional[float] = None
    los_steps = 0
    nfz_breach_steps = 0
    min_h = float("inf")
    min_v = float("inf")
    min_norm = float("inf")
    maneuvers_issued = 0
    compute_times_ms: List[float] = []

    # Cooldown per UAV so a maneuver executes cleanly before re-evaluating
    uav_replan_cooldown: Dict[str, float] = {}
    steps_per_decision = max(1, int(round(decision_interval_s / scenario.dt_s)))
    total_steps = int(round(scenario.duration_s / scenario.dt_s))

    obs = sim.get_observed_states()
    for step_idx in range(total_steps):
        if step_idx % steps_per_decision == 0 and len(obs) > 0:
            t0 = time.perf_counter()
            eval_obs = tracker.filter_states(obs) if tracker is not None else obs
            conflicts = detector.detect_conflicts(
                uav_states=eval_obs,
                restricted_zones=scenario.restricted_zones,
                safety_config=cfg,
                include_nfz_conflicts=True,
            )

            if conflicts:
                if not detected_any:
                    detected_any = True
                    first_det_time = sim.sim_time_s
                    first_det_t_cpa = conflicts[0].time_to_cpa_seconds

                if solver is not None:
                    for conflict in conflicts:
                        # Skip if one of the involved UAVs is already mid-maneuver cooldown and conflict is not CRITICAL
                        involved = (
                            [conflict.uav_a_id]
                            if conflict.conflict_type == "UAV_NFZ"
                            else [conflict.uav_a_id, conflict.uav_b_id]
                        )
                        if (
                            conflict.severity != "CRITICAL"
                            and any(uav_replan_cooldown.get(u, 0.0) > sim.sim_time_s for u in involved)
                        ):
                            continue

                        options = solver.solve(
                            conflict=conflict,
                            uav_states=eval_obs,
                            restricted_zones=scenario.restricted_zones,
                            safety_config=cfg,
                            shield=shield,
                        )
                        feasible = [o for o in options if o.constraint_check.is_feasible]
                        if feasible:
                            best = feasible[0]
                            hold_s = max(10.0, min(22.0, conflict.time_to_cpa_seconds + 6.0))
                            if sim.apply_maneuver(best.target_uav_id, best.adjustment, hold_duration_s=hold_s):
                                maneuvers_issued += 1
                                uav_replan_cooldown[best.target_uav_id] = sim.sim_time_s + 4.0
                                # Refresh obs snapshot in-place for multi-conflict ticks
                                obs = sim.get_observed_states()
                                eval_obs = tracker.filter_states(obs) if tracker is not None else obs

            compute_times_ms.append((time.perf_counter() - t0) * 1000.0)

        obs, snap = sim.step()
        if snap["los_pairs"] > 0:
            los_steps += 1
        if snap["nfz_breaches"] > 0:
            nfz_breach_steps += 1
        if snap["min_h_m"] < min_h:
            min_h = snap["min_h_m"]
        if snap["min_v_m"] < min_v:
            min_v = snap["min_v_m"]
        if snap["min_norm"] < min_norm:
            min_norm = snap["min_norm"]

        if snap["active_uavs"] == 0 and all(rt.reached_goal for rt in sim.uavs.values()):
            break

    overheads: List[float] = []
    goals_reached = 0
    for rt in sim.uavs.values():
        if rt.reached_goal:
            goals_reached += 1
            overheads.append(max(0.0, (rt.distance_flown_m - rt.nominal_distance_m) / rt.nominal_distance_m * 100.0))
        else:
            overheads.append(max(0.0, (rt.distance_flown_m / rt.nominal_distance_m - 1.0) * 100.0))

    zero_violation = (los_steps == 0) and (nfz_breach_steps == 0)

    return ScenarioRunMetrics(
        scenario_id=scenario.scenario_id,
        scenario_name=scenario.name,
        solver_name=solver_name,
        expected_conflict=scenario.expected_conflict,
        detected_conflict=detected_any,
        false_positive=(not scenario.expected_conflict) and detected_any,
        missed_detection=scenario.expected_conflict and (not detected_any),
        first_detection_time_s=round(first_det_time, 2) if first_det_time is not None else None,
        first_detection_t_cpa_s=round(first_det_t_cpa, 2) if first_det_t_cpa is not None else None,
        los_steps=los_steps,
        los_duration_s=round(los_steps * scenario.dt_s, 2),
        nfz_breach_steps=nfz_breach_steps,
        zero_violation_success=zero_violation,
        min_horizontal_sep_m=round(min_h, 2) if math.isfinite(min_h) else None,
        min_vertical_sep_m=round(min_v, 2) if math.isfinite(min_v) else None,
        min_normalized_sep=round(min_norm, 3) if math.isfinite(min_norm) else None,
        maneuvers_issued=maneuvers_issued,
        avg_path_overhead_pct=round(sum(overheads) / max(1, len(overheads)), 2),
        goal_reached_pct=round(100.0 * goals_reached / max(1, len(sim.uavs)), 1),
        avg_compute_ms=round(sum(compute_times_ms) / max(1, len(compute_times_ms)), 3),
        p95_compute_ms=round(percentile(compute_times_ms, 95.0), 3),
        scenario_tier=scenario.tier,
    )


def run_benchmark_suite(
    solvers: Optional[List[str]] = None,
    output_dir: Optional[Path] = None,
    suite: str = "standard",
) -> Dict[str, object]:
    solver_list = solvers or ["none", "rule_based", "velocity_obstacle", "hybrid"]
    if suite == "stress":
        scenarios = get_stress_scenarios()
    elif suite == "all":
        scenarios = get_all_scenarios()
    else:
        scenarios = get_standard_scenarios()

    all_runs: List[ScenarioRunMetrics] = []
    summaries: List[SolverAggregateSummary] = []
    tier_summaries: Dict[str, List[SolverAggregateSummary]] = {}

    for solver_name in solver_list:
        solver_runs: List[ScenarioRunMetrics] = []
        for scenario in scenarios:
            res = run_single_scenario(scenario, solver_name)
            solver_runs.append(res)
            all_runs.append(res)
        summaries.append(aggregate_solver_metrics(solver_name, solver_runs))
        for tier_name in ("standard", "stress"):
            tier_runs = [r for r in solver_runs if r.scenario_tier == tier_name]
            if tier_runs:
                tier_summaries.setdefault(tier_name, []).append(
                    aggregate_solver_metrics(solver_name, tier_runs)
                )

    result = {
        "generated_at_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "suite": suite,
        "solvers": solver_list,
        "scenario_count": len(scenarios),
        "summaries": [s.to_dict() for s in summaries],
        "tier_summaries": {
            tier_name: [s.to_dict() for s in t_sums]
            for tier_name, t_sums in tier_summaries.items()
        },
        "runs": [r.to_dict() for r in all_runs],
    }

    if output_dir is not None:
        output_dir.mkdir(parents=True, exist_ok=True)
        _export_outputs(output_dir, result, summaries, all_runs, tier_summaries)

    return result


def _append_summary_table(lines: List[str], summaries: List[SolverAggregateSummary]) -> None:
    lines.extend([
        "| Thuật toán | Recall phát hiện (%) | Cảnh báo giả FPR (%) | Giải quyết xung đột sạch (%) | Tỷ lệ toàn bộ không vi phạm (%) | Độ lệch quãng đường (%) | Về đích (%) | Độ trễ TB (ms) | Độ trễ P95 (ms) |",
        "| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |",
    ])
    for s in summaries:
        lines.append(
            f"| `{s.solver_name}` | {s.detection_recall_pct}% | {s.false_positive_rate_pct}% | "
            f"{s.conflict_resolution_rate_pct}% | {s.zero_violation_rate_pct}% | "
            f"+{s.avg_path_overhead_pct}% | {s.avg_goal_reached_pct}% | "
            f"{s.avg_compute_ms} | {s.p95_compute_ms} |"
        )


def _export_outputs(
    output_dir: Path,
    result: Dict[str, object],
    summaries: List[SolverAggregateSummary],
    runs: List[ScenarioRunMetrics],
    tier_summaries: Optional[Dict[str, List[SolverAggregateSummary]]] = None,
) -> None:
    # 1. JSON
    (output_dir / "benchmark_summary.json").write_text(
        json.dumps(result, indent=2, ensure_ascii=False), encoding="utf-8"
    )

    # 2. CSV
    if runs:
        fieldnames = list(runs[0].to_dict().keys())
        with (output_dir / "benchmark_summary.csv").open("w", newline="", encoding="utf-8") as f:
            writer = csv.DictWriter(f, fieldnames=fieldnames)
            writer.writeheader()
            for r in runs:
                writer.writerow(r.to_dict())

    # 3. Markdown report table
    lines = [
        "# Báo cáo Thử nghiệm Benchmark — Khối 5 (Tactical Deconfliction)",
        "",
        f"- **Thời điểm chạy (UTC):** `{result['generated_at_utc']}`",
        f"- **Bộ kịch bản (`suite`):** `{result.get('suite', 'standard')}` ({result['scenario_count']} kịch bản)",
        "",
        "## 1. Bảng tổng hợp toàn bộ kịch bản",
        "",
    ]
    _append_summary_table(lines, summaries)

    if tier_summaries and len(tier_summaries) > 1:
        if "standard" in tier_summaries:
            lines.extend(["", "## 2A. Tổng hợp nhóm Kịch bản Chuẩn (S01–S08)", ""])
            _append_summary_table(lines, tier_summaries["standard"])
        if "stress" in tier_summaries:
            lines.extend(["", "## 2B. Tổng hợp nhóm Kịch bản Stress-Test (S09–S14)", ""])
            _append_summary_table(lines, tier_summaries["stress"])

    lines.extend([
        "",
        "## 3. Kết quả chi tiết theo từng kịch bản",
        "",
        "| Hạng | Kịch bản | Thuật toán | Kỳ vọng XĐ | Phát hiện | LoS (s) | Vi phạm NFZ | Min Sep (norm) | Số lệnh né | Lệch tuyến (%) | Về đích (%) | P95 (ms) | An toàn |",
        "| :---: | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |",
    ])
    for r in runs:
        norm_txt = f"{r.min_normalized_sep:.2f}x" if r.min_normalized_sep is not None else "N/A"
        tier_label = "Stress" if r.scenario_tier == "stress" else "Chuẩn"
        lines.append(
            f"| {tier_label} | `{r.scenario_id}` | `{r.solver_name}` | {'Có' if r.expected_conflict else 'Không'} | "
            f"{'Có' if r.detected_conflict else 'Không'} | {r.los_duration_s}s | {r.nfz_breach_steps} | "
            f"{norm_txt} | {r.maneuvers_issued} | +{r.avg_path_overhead_pct}% | {r.goal_reached_pct}% | "
            f"{r.p95_compute_ms} | {'PASS' if r.zero_violation_success else 'FAIL'} |"
        )

    (output_dir / "benchmark_report.md").write_text("\n".join(lines) + "\n", encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description="Run Khối 5 Tactical Deconfliction Benchmark Suite")
    parser.add_argument(
        "--solvers",
        nargs="+",
        default=["none", "rule_based", "velocity_obstacle", "hybrid", "hybrid_smoothed"],
        help="List of solvers to compare (append _smoothed to enable KinematicStateTracker)",
    )
    parser.add_argument(
        "--suite",
        choices=["standard", "stress", "all"],
        default="all",
        help="Benchmark suite: standard (S01-S08), stress (S09-S14), or all (14 scenarios)",
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=Path("benchmark_results"),
        help="Output directory for JSON/CSV/Markdown reports",
    )
    args = parser.parse_args()

    result = run_benchmark_suite(solvers=args.solvers, output_dir=args.out, suite=args.suite)

    print("\n=== KHOI 5 TACTICAL BENCHMARK SUMMARY ===")
    header = f"{'Solver':<20} {'Recall':>8} {'FPR':>7} {'Resolved':>10} {'ZeroViol':>10} {'Overhead':>10} {'Goal':>7} {'Avg ms':>8} {'P95 ms':>8}"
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
    print(f"\nReports written to: {args.out.resolve()}")


if __name__ == "__main__":
    main()
