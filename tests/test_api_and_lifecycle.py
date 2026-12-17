"""FastAPI API compatibility & end-to-end tactical lifecycle tests."""

import datetime
import json

import httpx
from fastapi.testclient import TestClient

from app.api.tactical_routes import service
from app.core.execution_adapter import DryRunExecutionAdapter, HttpCommandExecutionAdapter
from app.main import app


client = TestClient(app)


def _sample_feed_payload(u1_alt: float = 90.0, u2_alt: float = 90.0):
    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
    return {
        "feed_timestamp": now_iso,
        "active_uav_states": {
            "UAV-01": {
                "uav_id": "UAV-01",
                "position": {"latitude": 16.0610, "longitude": 108.2200, "altitude_m": u1_alt, "altitude_reference": "AGL"},
                "velocity": {"ground_speed_mps": 14.0, "heading_deg": 90.0, "vertical_speed_mps": 0.0},
                "timestamp": now_iso,
                "freshness": "FRESH",
                "confidence": "HIGH",
                "uav_type": "MULTIROTOR",
            },
            "UAV-02": {
                "uav_id": "UAV-02",
                "position": {"latitude": 16.0610, "longitude": 108.2242, "altitude_m": u2_alt, "altitude_reference": "AGL"},
                "velocity": {"ground_speed_mps": 14.0, "heading_deg": 270.0, "vertical_speed_mps": 0.0},
                "timestamp": now_iso,
                "freshness": "FRESH",
                "confidence": "HIGH",
                "uav_type": "MULTIROTOR",
            },
        },
        "restricted_zones": [],
    }


def test_health_and_algorithms_endpoints():
    r = client.get("/api/tactical/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "HEALTHY"
    assert body["mode"] == "deterministic_algorithms"
    assert "velocity_obstacle" in body["capabilities"]["algorithms"]

    r_alg = client.get("/api/tactical/algorithms")
    assert r_alg.status_code == 200
    names = {a["name"] for a in r_alg.json()["algorithms"]}
    assert {"hybrid", "rule_based", "velocity_obstacle"}.issubset(names)


def test_config_update_and_reset():
    r_put = client.put(
        "/api/tactical/config",
        json={"horizontalSeparationM": 60.0, "verticalSeparationM": 20.0, "maxAllowedAltitudeM": 140.0},
    )
    assert r_put.status_code == 200
    assert r_put.json()["safety_config"]["horizontal_separation_m"] == 60.0

    # Restore default for subsequent tests
    client.put(
        "/api/tactical/config",
        json={"horizontalSeparationM": 50.0, "verticalSeparationM": 15.0, "maxAllowedAltitudeM": 150.0},
    )


def test_full_lifecycle_approve_verify_and_reports():
    client.post("/api/tactical/reset")
    service.state_machine.adapter = DryRunExecutionAdapter(should_succeed=True)

    # 1. Send converging feed (also verifies legacy `use_ai=true` query param compatibility)
    r_feed = client.post("/api/tactical/feed?use_ai=true", json=_sample_feed_payload(90.0, 90.0))
    assert r_feed.status_code == 200
    data = r_feed.json()
    assert data["conflict_count"] == 1
    session = data["sessions"][0]
    session_id = session["session_id"]
    assert session["lifecycle_state"] == "PENDING_APPROVAL"
    feasible_opt = next(o for o in session["proposed_options"] if o["constraint_check"]["is_feasible"])

    # 2. Approve top option -> EXECUTING
    r_app = client.post(
        f"/api/tactical/sessions/{session_id}/approve",
        params={"option_id": feasible_opt["option_id"], "operator_id": "OP-VUONG"},
    )
    assert r_app.status_code == 200
    assert r_app.json()["lifecycle_state"] == "EXECUTING"

    # 3. Send updated telemetry showing separation restored (UAV-01 climbed +30m to 120m) -> VERIFIED
    r_verify = client.post("/api/tactical/feed?solver=velocity_obstacle", json=_sample_feed_payload(120.0, 90.0))
    assert r_verify.status_code == 200
    assert r_verify.json()["conflict_count"] == 0
    sessions_after = client.get("/api/tactical/conflicts").json()["sessions"]
    verified = next(s for s in sessions_after if s["session_id"] == session_id)
    assert verified["lifecycle_state"] == "VERIFIED"
    assert verified["verification_status"] == "CONFIRMED_SAFE"

    # 4. Export JSON & CSV incident reports
    r_json = client.get(f"/api/tactical/reports/{session_id}/json")
    assert r_json.status_code == 200
    assert session["conflict"]["conflict_id"] in r_json.text

    r_csv = client.get(f"/api/tactical/reports/{session_id}/csv")
    assert r_csv.status_code == 200
    assert "MÃ BÁO CÁO" in r_csv.text


def test_reject_and_executor_failure_branches():
    client.post("/api/tactical/reset")
    r_feed = client.post("/api/tactical/feed?solver=rule_based", json=_sample_feed_payload())
    session_id = r_feed.json()["sessions"][0]["session_id"]

    r_rej = client.post(f"/api/tactical/sessions/{session_id}/reject", params={"reason": "Test reject"})
    assert r_rej.status_code == 200
    assert r_rej.json()["lifecycle_state"] == "REJECTED"

    # Timeout branch
    client.post("/api/tactical/reset")
    service.state_machine.adapter = DryRunExecutionAdapter(simulate_timeout=True)
    r_feed2 = client.post("/api/tactical/feed?solver=hybrid", json=_sample_feed_payload())
    s2 = r_feed2.json()["sessions"][0]
    opt = next(o for o in s2["proposed_options"] if o["constraint_check"]["is_feasible"])
    r_timeout = client.post(
        f"/api/tactical/sessions/{s2['session_id']}/approve",
        params={"option_id": opt["option_id"]},
    )
    assert r_timeout.status_code == 200
    assert r_timeout.json()["lifecycle_state"] == "TIMEOUT"
    service.state_machine.adapter = DryRunExecutionAdapter(should_succeed=True)


def test_khoi2_command_translation_and_http_dispatch():
    # 1. Verify translation for all 4 adjustment types including 0.0 edge values
    alt_cmd = HttpCommandExecutionAdapter.translate_adjustment_to_khoi2_command(
        "uav-1",
        {"action_type": "ALTITUDE_CHANGE", "target_altitude_m": 115.0, "altitude_delta_m": 30.0},
        command_id="CMD-1",
    )
    assert alt_cmd["uav_id"] == "uav-1"
    assert alt_cmd["command_type"] == "CHANGE_ALTITUDE"
    assert alt_cmd["parameters"]["target_altitude_m"] == 115.0
    assert alt_cmd["parameters"]["delta_m"] == 30.0

    hdg_cmd = HttpCommandExecutionAdapter.translate_adjustment_to_khoi2_command(
        "uav-2",
        {"action_type": "HEADING_CHANGE", "target_heading_deg": 0.0, "heading_delta_deg": 35.0},
    )
    assert hdg_cmd["command_type"] == "CHANGE_HEADING"
    assert hdg_cmd["parameters"]["target_heading_deg"] == 0.0
    assert hdg_cmd["parameters"]["delta_deg"] == 35.0

    spd_cmd = HttpCommandExecutionAdapter.translate_adjustment_to_khoi2_command(
        "uav-2",
        {"action_type": "SPEED_CHANGE", "target_ground_speed_mps": 0.0, "speed_delta_mps": -12.0},
    )
    assert spd_cmd["command_type"] == "CHANGE_SPEED"
    assert spd_cmd["parameters"]["target_speed_mps"] == 0.0
    assert spd_cmd["parameters"]["speed_delta_mps"] == -12.0

    comp_cmd = HttpCommandExecutionAdapter.translate_adjustment_to_khoi2_command(
        "uav-1",
        {
            "action_type": "COMPOUND",
            "target_altitude_m": 120.0,
            "altitude_delta_m": 25.0,
            "target_heading_deg": 135.0,
            "heading_delta_deg": 45.0,
        },
    )
    assert comp_cmd["command_type"] == "COMPOUND"
    assert comp_cmd["parameters"]["target_altitude_m"] == 120.0
    assert comp_cmd["parameters"]["target_heading_deg"] == 135.0

    # 2. Verify HTTP dispatch payload conforms to Khối 2 CommandRequest & parses ACK
    captured = {}

    def mock_handler(request: httpx.Request) -> httpx.Response:
        captured["body"] = json.loads(request.content.decode("utf-8"))
        return httpx.Response(
            200,
            json={
                "accepted": True,
                "command_id": "CMD-K2-9999",
                "status": "EXECUTING",
                "feedback": {"message": "PX4 MAV_CMD_DO_CHANGE_ALTITUDE: OK"},
            },
        )

    adapter = HttpCommandExecutionAdapter(
        endpoint_url="http://127.0.0.1:8001/api/commands",
        transport=httpx.MockTransport(mock_handler),
    )
    ack = adapter.dispatch_command(
        command_id="CMD-TAC-TEST",
        target_uav_id="uav-1",
        command_payload={"action_type": "ALTITUDE_CHANGE", "target_altitude_m": 110.0, "altitude_delta_m": 20.0},
    )
    assert ack["status"] == "ACCEPTED"
    assert ack["execution_mode"] == "http"
    assert ack["khoi2_command_id"] == "CMD-K2-9999"
    assert captured["body"]["uav_id"] == "uav-1"
    assert captured["body"]["command_type"] == "CHANGE_ALTITUDE"
    assert captured["body"]["parameters"]["target_altitude_m"] == 110.0
