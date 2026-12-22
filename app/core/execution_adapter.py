"""
Tactical Execution Adapters for dispatching approved avoidance commands to Khối 2 / Khối 4.

- DryRunExecutionAdapter: Safe local adapter for offline testing, unit tests, and benchmark validation.
- HttpCommandExecutionAdapter: Real HTTP POST dispatcher to Khối 2 simulator (:8001/api/commands).
"""

from abc import ABC, abstractmethod
import datetime
from typing import Any, Dict, Optional

import httpx


class ITacticalExecutionAdapter(ABC):
    @abstractmethod
    def dispatch_command(
        self,
        command_id: str,
        target_uav_id: str,
        command_payload: Dict[str, Any],
    ) -> Dict[str, Any]:
        """Dispatches an approved avoidance command and returns an ACK dict."""
        raise NotImplementedError

    @abstractmethod
    def poll_command_status(self, command_id: str) -> Dict[str, Any]:
        """Queries execution progress for a dispatched command."""
        raise NotImplementedError


class DryRunExecutionAdapter(ITacticalExecutionAdapter):
    """
    Deterministic dry-run execution adapter for standalone verification and offline testing.
    Explicitly tags responses with `execution_mode='dry_run'`.
    """

    def __init__(self, should_succeed: bool = True, simulate_timeout: bool = False):
        self.should_succeed = should_succeed
        self.simulate_timeout = simulate_timeout
        self.command_store: Dict[str, Dict[str, Any]] = {}

    def dispatch_command(
        self,
        command_id: str,
        target_uav_id: str,
        command_payload: Dict[str, Any],
    ) -> Dict[str, Any]:
        now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()

        if self.simulate_timeout:
            record = {
                "command_id": command_id,
                "target_uav_id": target_uav_id,
                "status": "TIMEOUT",
                "details": "Hết thời gian chờ phản hồi từ bộ thực thi (dry_run timeout)",
                "execution_mode": "dry_run",
                "timestamp": now_iso,
            }
            self.command_store[command_id] = record
            return record

        if not self.should_succeed:
            record = {
                "command_id": command_id,
                "target_uav_id": target_uav_id,
                "status": "REJECTED",
                "error_code": "EXECUTOR_REJECTED_MANEUVER",
                "details": "Bộ thực thi từ chối lệnh cơ động (dry_run rejection)",
                "execution_mode": "dry_run",
                "timestamp": now_iso,
            }
            self.command_store[command_id] = record
            return record

        record = {
            "command_id": command_id,
            "target_uav_id": target_uav_id,
            "status": "ACCEPTED",
            "estimated_duration_s": 10.0,
            "execution_mode": "dry_run",
            "payload": command_payload,
            "timestamp": now_iso,
        }
        self.command_store[command_id] = record
        return record

    def poll_command_status(self, command_id: str) -> Dict[str, Any]:
        now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
        record = self.command_store.get(command_id)
        if not record:
            return {"command_id": command_id, "status": "UNKNOWN", "execution_mode": "dry_run", "timestamp": now_iso}
        return {**record, "status": "COMPLETED", "updated_at": now_iso}


class HttpCommandExecutionAdapter(ITacticalExecutionAdapter):
    """Real HTTP execution adapter forwarding approved tactical maneuvers to Khối 2 (:8001/api/commands)."""

    def __init__(
        self,
        endpoint_url: str,
        integration_key: Optional[str] = None,
        timeout_s: float = 3.0,
        transport: Optional[httpx.BaseTransport] = None,
    ):
        self.endpoint_url = endpoint_url
        self.integration_key = integration_key
        self.timeout_s = timeout_s
        self.transport = transport
        self.command_store: Dict[str, Dict[str, Any]] = {}

    @staticmethod
    def translate_adjustment_to_khoi2_command(
        target_uav_id: str,
        command_payload: Dict[str, Any],
        command_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Translates Khối 5 ResolutionAdjustment dict into Khối 2 PX4 Simulator `CommandRequest` schema:
            { "uav_id": str, "command_type": str, "parameters": dict }
        """
        action_type = str(command_payload.get("action_type") or "COMPOUND").strip().upper()

        command_type_map = {
            "ALTITUDE_CHANGE": "CHANGE_ALTITUDE",
            "HEADING_CHANGE": "CHANGE_HEADING",
            "SPEED_CHANGE": "CHANGE_SPEED",
            "COMPOUND": "COMPOUND",
            "RESUME_MISSION": "RESUME_MISSION",
        }
        command_type = command_type_map.get(action_type, "COMPOUND")

        params: Dict[str, Any] = {"source": "KHOI5_TACTICAL_ENGINE"}
        if command_id:
            params["command_id"] = command_id
        if command_payload.get("reason"):
            params["reason"] = str(command_payload["reason"])

        if command_payload.get("target_altitude_m") is not None:
            params["target_altitude_m"] = float(command_payload["target_altitude_m"])
        if command_payload.get("altitude_delta_m") is not None:
            params["delta_m"] = float(command_payload["altitude_delta_m"])
            params["altitude_delta_m"] = float(command_payload["altitude_delta_m"])

        if command_payload.get("target_heading_deg") is not None:
            params["target_heading_deg"] = float(command_payload["target_heading_deg"])
        if command_payload.get("heading_delta_deg") is not None:
            params["delta_deg"] = float(command_payload["heading_delta_deg"])
            params["heading_delta_deg"] = float(command_payload["heading_delta_deg"])

        if command_payload.get("target_ground_speed_mps") is not None:
            params["target_speed_mps"] = float(command_payload["target_ground_speed_mps"])
            params["target_ground_speed_mps"] = float(command_payload["target_ground_speed_mps"])
        if command_payload.get("speed_delta_mps") is not None:
            params["speed_delta_mps"] = float(command_payload["speed_delta_mps"])

        return {
            "uav_id": target_uav_id,
            "command_type": command_type,
            "parameters": params,
        }

    def dispatch_command(
        self,
        command_id: str,
        target_uav_id: str,
        command_payload: Dict[str, Any],
    ) -> Dict[str, Any]:
        now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
        headers = {"Content-Type": "application/json"}
        if self.integration_key:
            headers["X-UTM-Integration-Key"] = self.integration_key

        body = self.translate_adjustment_to_khoi2_command(
            target_uav_id=target_uav_id,
            command_payload=command_payload,
            command_id=command_id,
        )

        try:
            client_kwargs: Dict[str, Any] = {"timeout": self.timeout_s}
            if self.transport is not None:
                client_kwargs["transport"] = self.transport
            with httpx.Client(**client_kwargs) as client:
                resp = client.post(self.endpoint_url, json=body, headers=headers)

            resp_json: Dict[str, Any] = {}
            try:
                parsed = resp.json()
                if isinstance(parsed, dict):
                    resp_json = parsed
            except Exception:
                resp_json = {}

            if 200 <= resp.status_code < 300 and resp_json.get("accepted", True):
                feedback = resp_json.get("feedback") if isinstance(resp_json.get("feedback"), dict) else {}
                details = feedback.get("message") or f"Khối 2 chấp nhận lệnh {body['command_type']} cho {target_uav_id}"
                record = {
                    "command_id": command_id,
                    "khoi2_command_id": resp_json.get("command_id"),
                    "target_uav_id": target_uav_id,
                    "status": "ACCEPTED",
                    "http_status": resp.status_code,
                    "details": details,
                    "execution_mode": "http",
                    "dispatched_payload": body,
                    "timestamp": now_iso,
                }
            else:
                detail_obj = resp_json.get("detail")
                if isinstance(detail_obj, dict):
                    fb = detail_obj.get("feedback") if isinstance(detail_obj.get("feedback"), dict) else {}
                    err_msg = fb.get("message") or str(detail_obj)[:200]
                elif detail_obj is not None:
                    err_msg = str(detail_obj)[:200]
                else:
                    err_msg = resp.text[:200]
                record = {
                    "command_id": command_id,
                    "target_uav_id": target_uav_id,
                    "status": "REJECTED",
                    "http_status": resp.status_code,
                    "details": f"Khối 2 từ chối (HTTP {resp.status_code}): {err_msg}",
                    "execution_mode": "http",
                    "dispatched_payload": body,
                    "timestamp": now_iso,
                }
        except httpx.TimeoutException:
            record = {
                "command_id": command_id,
                "target_uav_id": target_uav_id,
                "status": "TIMEOUT",
                "details": f"Timeout > {self.timeout_s}s khi gửi tới {self.endpoint_url}",
                "execution_mode": "http",
                "timestamp": now_iso,
            }
        except Exception as exc:
            record = {
                "command_id": command_id,
                "target_uav_id": target_uav_id,
                "status": "FAILED",
                "details": str(exc),
                "execution_mode": "http",
                "timestamp": now_iso,
            }

        self.command_store[command_id] = record
        return record

    def poll_command_status(self, command_id: str) -> Dict[str, Any]:
        now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
        record = self.command_store.get(command_id)
        if not record:
            return {"command_id": command_id, "status": "UNKNOWN", "execution_mode": "http", "timestamp": now_iso}
        return record
