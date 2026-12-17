"""End-to-end verification tests for the Closed-Loop Benchmark Framework."""

from pathlib import Path
import shutil

from benchmark.run_benchmark import run_benchmark_suite


def test_benchmark_suite_compares_baseline_vs_solvers():
    out_dir = Path(".pytest_cache") / "test_benchmark_out"
    if out_dir.exists():
        shutil.rmtree(out_dir)

    try:
        result = run_benchmark_suite(
            solvers=["none", "rule_based", "velocity_obstacle", "hybrid"],
            output_dir=out_dir,
        )

        assert (out_dir / "benchmark_summary.json").exists()
        assert (out_dir / "benchmark_summary.csv").exists()
        assert (out_dir / "benchmark_report.md").exists()

        by_solver = {s["solver_name"]: s for s in result["summaries"]}

        # Unmitigated baseline MUST experience violations on all conflict scenarios
        assert by_solver["none"]["conflict_resolution_rate_pct"] == 0.0
        assert by_solver["none"]["false_positive_rate_pct"] == 0.0
        assert by_solver["none"]["detection_recall_pct"] == 100.0

        # Deterministic solvers MUST keep 0% FPR, 100% Recall, and resolve conflicts cleanly
        for name in ("rule_based", "velocity_obstacle", "hybrid"):
            assert by_solver[name]["false_positive_rate_pct"] == 0.0
            assert by_solver[name]["detection_recall_pct"] == 100.0
            assert by_solver[name]["conflict_resolution_rate_pct"] == 100.0
            assert by_solver[name]["avg_goal_reached_pct"] == 100.0
    finally:
        if out_dir.exists():
            shutil.rmtree(out_dir)


def test_stress_suite_runs_and_reports_tier_summaries():
    result = run_benchmark_suite(
        solvers=["none", "rule_based", "velocity_obstacle", "hybrid", "hybrid_smoothed"],
        output_dir=None,
        suite="stress",
    )
    assert result["scenario_count"] == 6
    by_solver = {s["solver_name"]: s for s in result["summaries"]}
    # Baseline unmitigated fails every stress scenario
    assert by_solver["none"]["conflict_resolution_rate_pct"] == 0.0
    # Deterministic solvers must detect all 6 stress scenarios cleanly and beat unmitigated baseline
    for name in ("rule_based", "velocity_obstacle", "hybrid", "hybrid_smoothed"):
        assert by_solver[name]["detection_recall_pct"] == 100.0
        assert by_solver[name]["conflict_resolution_rate_pct"] > 0.0
        assert by_solver[name]["avg_compute_ms"] < 100.0
