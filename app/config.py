"""Runtime configuration for Khối 5 Tactical Deconfliction Service."""

from dataclasses import dataclass
import os


@dataclass
class TacticalSettings:
    host: str = "127.0.0.1"
    port: int = 8002

    # Safety separation defaults (synchronized/overridable via Khối 1 SafetyConfig)
    horizontal_separation_m: float = 50.0
    vertical_separation_m: float = 15.0
    lookahead_window_s: float = 60.0
    time_warning_s: float = 45.0
    time_critical_s: float = 20.0
    min_altitude_m: float = 15.0
    max_altitude_m: float = 120.0
    nfz_safety_buffer_m: float = 10.0

    # Deterministic solver selection: 'hybrid' | 'rule_based' | 'velocity_obstacle'
    default_solver: str = "hybrid"

    # Execution dispatch
    execution_mode: str = "dry_run"  # 'dry_run' | 'http'
    khoi2_commands_url: str = "http://127.0.0.1:8001/api/commands"
    integration_key: str = "danang-utm-shared-secret-2026"

    @classmethod
    def from_env(cls) -> "TacticalSettings":
        return cls(
            host=os.getenv("TACTICAL_HOST", "127.0.0.1"),
            port=int(os.getenv("TACTICAL_PORT", "8002")),
            horizontal_separation_m=float(os.getenv("TACTICAL_HORIZONTAL_SEPARATION_M", "50.0")),
            vertical_separation_m=float(os.getenv("TACTICAL_VERTICAL_SEPARATION_M", "15.0")),
            lookahead_window_s=float(os.getenv("TACTICAL_LOOKAHEAD_WINDOW_S", "60.0")),
            time_warning_s=float(os.getenv("TACTICAL_TIME_WARNING_S", "45.0")),
            time_critical_s=float(os.getenv("TACTICAL_TIME_CRITICAL_S", "20.0")),
            min_altitude_m=float(os.getenv("TACTICAL_MIN_ALTITUDE_M", "15.0")),
            max_altitude_m=float(os.getenv("TACTICAL_MAX_ALTITUDE_M", "120.0")),
            nfz_safety_buffer_m=float(os.getenv("TACTICAL_NFZ_SAFETY_BUFFER_M", "10.0")),
            default_solver=os.getenv("TACTICAL_DEFAULT_SOLVER", "hybrid"),
            execution_mode=os.getenv("TACTICAL_EXECUTION_MODE", "dry_run"),
            khoi2_commands_url=os.getenv(
                "TACTICAL_KHOI2_COMMANDS_URL", "http://127.0.0.1:8001/api/commands"
            ),
            integration_key=os.getenv(
                "TACTICAL_INTEGRATION_KEY", "danang-utm-shared-secret-2026"
            ),
        )
