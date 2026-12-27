"""Unit & API tests for Khối 3 Strategic 4D Deconfliction Engine."""

from __future__ import annotations

from fastapi.testclient import TestClient

from strategic.main import app

client = TestClient(app)


def _plan(fid: str, serial: str, start: str, end: str, wps: list[dict]) -> dict:
    return {
        "flightId": fid,
        "serialNumber": serial,
        "altitudeReference": "AGL",
        "startTimeUtc": start,
        "endTimeUtc": end,
        "cruiseSpeedMps": 12.0,
        "waypoints": wps,
    }


def test_strategic_health():
    res = client.get("/api/strategic/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


def test_strategic_4d_clear_when_separated_in_time_or_altitude():
    p1 = _plan(
        "FP-1",
        "UAV-01",
        "2026-12-28T03:00:00Z",
        "2026-12-28T03:05:00Z",
        [
            {"seq": 0, "latitude": 16.0540, "longitude": 108.2250, "altitude": 60.0},
            {"seq": 1, "latitude": 16.0620, "longitude": 108.2250, "altitude": 60.0},
        ],
    )
    p2_other_alt = _plan(
        "FP-2",
        "UAV-02",
        "2026-12-28T03:00:00Z",
        "2026-12-28T03:05:00Z",
        [
            {"seq": 0, "latitude": 16.0540, "longitude": 108.2250, "altitude": 90.0},
            {"seq": 1, "latitude": 16.0620, "longitude": 108.2250, "altitude": 90.0},
        ],
    )
    res = client.post("/api/strategic/check", json={"candidatePlan": p1, "existingApprovedPlans": [p2_other_alt]})
    assert res.status_code == 200
    body = res.json()
    assert body["hasConflict"] is False
    assert body["conflicts"] == []


def test_strategic_4d_detects_crossing_conflict_and_proposes_conflict_free_suggestions():
    # Crossing paths at (16.058, 108.225, 60m) at the exact midpoint t = 03:01:00Z
    north_south = _plan(
        "FP-NS",
        "UAV-NS",
        "2026-12-28T03:00:00Z",
        "2026-12-28T03:02:00Z",
        [
            {"seq": 0, "latitude": 16.0540, "longitude": 108.2250, "altitude": 60.0},
            {"seq": 1, "latitude": 16.0620, "longitude": 108.2250, "altitude": 60.0},
        ],
    )
    west_east = _plan(
        "FP-WE",
        "UAV-WE",
        "2026-12-28T03:00:00Z",
        "2026-12-28T03:02:00Z",
        [
            {"seq": 0, "latitude": 16.0580, "longitude": 108.2210, "altitude": 60.0},
            {"seq": 1, "latitude": 16.0580, "longitude": 108.2290, "altitude": 60.0},
        ],
    )
    res = client.post(
        "/api/strategic/check",
        json={
            "candidatePlan": north_south,
            "existingApprovedPlans": [west_east],
            "safetyConfig": {"horizontalSeparationM": 50.0, "verticalSeparationM": 20.0, "maxAllowedAltitudeM": 120.0},
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["hasConflict"] is True
    assert len(body["conflicts"]) == 1
    assert body["conflicts"][0]["type"] == "UAV_4D_CONFLICT"
    assert body["conflicts"][0]["withFlightId"] == "FP-WE"
    assert len(body["suggestions"]) >= 2

    strategies = {s["strategy"] for s in body["suggestions"]}
    assert "DELAY_DEPARTURE" in strategies
    assert "ALTITUDE_SHIFT" in strategies

    # Verify every returned suggestion is genuinely conflict-free when re-checked!
    for sug in body["suggestions"]:
        recheck = client.post(
            "/api/strategic/check",
            json={"candidatePlan": sug["resolvedPlan"], "existingApprovedPlans": [west_east]},
        )
        assert recheck.status_code == 200
        assert recheck.json()["hasConflict"] is False


def test_strategic_4d_detects_nfz_breach():
    p = _plan(
        "FP-NFZ",
        "UAV-NFZ",
        "2026-12-28T04:00:00Z",
        "2026-12-28T04:03:00Z",
        [
            {"seq": 0, "latitude": 16.0400, "longitude": 108.1994, "altitude": 60.0},
            {"seq": 1, "latitude": 16.0480, "longitude": 108.1994, "altitude": 60.0},
        ],
    )
    nfz = {
        "code": "NFZ-DAD-AIRPORT",
        "name": "Sân bay Đà Nẵng",
        "zoneType": "NFZ",
        "centerLat": 16.0439,
        "centerLng": 108.1994,
        "radiusMeters": 500.0,
        "minAltitudeM": 0.0,
        "maxAltitudeM": 500.0,
    }
    res = client.post("/api/strategic/check", json={"candidatePlan": p, "geozones": [nfz]})
    assert res.status_code == 200
    body = res.json()
    assert body["hasConflict"] is True
    assert body["conflicts"][0]["type"] == "NFZ_BREACH"
    assert body["conflicts"][0]["withZoneCode"] == "NFZ-DAD-AIRPORT"
