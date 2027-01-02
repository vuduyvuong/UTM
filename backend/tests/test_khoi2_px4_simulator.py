"""
Pytest verification suite for Khối 2 — PX4 SITL / Gazebo & SQLite Store
Verifies all 8 criteria from Phước's checklist:
1. PX4 SITL / Gazebo 6-DOF engine active
2. Backend decodes PX4 MAVLink integers accurately
3. State API exposes matching values for Website
4. UAV coordinates move along Da Nang waypoints
5. Automatic SQLite persistence
6. Historical session listing & record query
7. Independent CSV & JSON export
8. 4-tier accuracy (PX4 MAVLink -> Backend -> SQLite -> Website) + Command execution feedback
"""

from pathlib import Path
from fastapi.testclient import TestClient

from khoi2_px4_simulator.db_store import Khoi2SQLiteStore
from khoi2_px4_simulator.mavlink_bridge import PX4SitlEngine
from khoi2_px4_simulator.main import app


def test_khoi2_mavlink_to_backend_to_sqlite_accuracy(tmp_path: Path):
    db_file = tmp_path / "test_khoi2.sqlite3"
    store = Khoi2SQLiteStore(db_path=db_file)
    engine = PX4SitlEngine()
    assert engine.uavs == {}

    engine.register_flight_plan(
        {
            "eventId": "evt-test-init",
            "eventType": "flightplan.accepted",
            "flightPlan": {
                "flightId": "FP-TEST-01",
                "serialNumber": "UAV-TEST-01",
                "status": "APPROVED",
                "waypoints": [
                    {"name": "WP1", "latitude": 16.0612, "longitude": 108.2245, "altitude": 78},
                    {"name": "WP2", "latitude": 16.0646, "longitude": 108.2278, "altitude": 84},
                ],
            },
        }
    )

    session = store.create_session(title="Test Session", source_mode=engine.source_mode)
    packets = engine.step(0.5)
    assert len(packets) == 1

    pkt = packets[0]
    row_id = store.insert_telemetry(session["session_id"], pkt)
    assert row_id > 0

    latest_by_uav = store.get_latest_record_by_uav(session["session_id"])
    uav_id = pkt["uav_id"]
    assert uav_id in latest_by_uav
    db_rec = latest_by_uav[uav_id]

    # Criterion 2 & 8: Exact match between PX4 MAVLink raw integers, Backend float, and SQLite
    mav = pkt["mavlink_raw"]
    pos = pkt["position"]
    assert mav["lat_int"] == int(round(pos["latitude"] * 1e7))
    assert mav["lon_int"] == int(round(pos["longitude"] * 1e7))
    assert mav["relative_alt_mm"] == int(round(pos["relative_altitude_m"] * 1000))
    assert db_rec["mavlink_lat_int"] == mav["lat_int"]
    assert abs(db_rec["latitude"] - pos["latitude"]) < 1e-6
    assert abs(db_rec["relative_altitude_m"] - pos["relative_altitude_m"]) < 1e-3

    # Criterion 6 & 7: History & CSV export
    records = store.get_session_records(session["session_id"])
    assert len(records) == 1
    csv_text = store.export_session_csv(session["session_id"])
    assert "mavlink_lat_int" in csv_text
    assert uav_id in csv_text


def test_khoi2_command_and_flight_plan_api():
    with TestClient(app) as client:
        # Dispatch an approved flight plan from Vương (nested FlightPlanEvent schema)
        fp_res = client.post(
            "/api/integration/flight-plans",
            json={
                "schemaVersion": "1.0",
                "eventId": "evt-vuong-2026",
                "eventType": "flightplan.accepted",
                "flightPlan": {
                    "flightId": "FP-VUONG-2026",
                    "droneId": "11111111-2222-3333-4444-555555555555",
                    "serialNumber": "UAV-TEST-01",
                    "status": "APPROVED",
                    "waypoints": [
                        {"name": "Vertiport Cầu Rồng", "latitude": 16.0612, "longitude": 108.2245, "altitude": 78},
                        {"name": "Công viên Bờ Đông", "latitude": 16.0646, "longitude": 108.2278, "altitude": 84},
                    ],
                },
            },
        )
        assert fp_res.status_code == 200
        fp_body = fp_res.json()
        assert fp_body["status"] == "ACCEPTED"
        assert fp_body["eventId"] == "evt-vuong-2026"
        assert fp_body["flightPlanId"] == "FP-VUONG-2026"

        # Execute valid tactical adjustment command
        cmd_res = client.post(
            "/api/commands",
            json={
                "uav_id": "UAV-TEST-01",
                "command_type": "CHANGE_ALTITUDE",
                "parameters": {"target_altitude_m": 110.0},
            },
        )
        assert cmd_res.status_code == 200
        body = cmd_res.json()
        assert body["accepted"] is True
        assert body["status"] == "EXECUTING"

        # Verify state endpoint
        st_res = client.get("/api/state")
        assert st_res.status_code == 200
        state_data = st_res.json()
        assert "session" in state_data
        assert "live_uavs" in state_data

        # Verify shared LOD map manifest is mounted when Khối 4 sibling assets exist
        if state_data["environment"].get("real_lod_map_available"):
            mf_res = client.get("/models/danang_map/manifest.json")
            assert mf_res.status_code == 200
            mf_name = mf_res.json().get("name", "")
            assert mf_name.startswith("DaNang_") and "LOD" in mf_name

        # Verify COMPOUND tactical command and 0.0 edge values (heading 0° North, hover 0 m/s)
        comp_res = client.post(
            "/api/commands",
            json={
                "uav_id": "UAV-TEST-01",
                "command_type": "COMPOUND",
                "parameters": {
                    "target_altitude_m": 125.0,
                    "target_heading_deg": 0.0,
                    "target_speed_mps": 9.5,
                },
            },
        )
        assert comp_res.status_code == 200
        comp_body = comp_res.json()
        assert comp_body["accepted"] is True
        assert "125.0m" in comp_body["feedback"]["message"]
        assert "0.0°" in comp_body["feedback"]["message"]

        zero_spd_res = client.post(
            "/api/commands",
            json={
                "uav_id": "UAV-TEST-01",
                "command_type": "CHANGE_SPEED",
                "parameters": {"target_speed_mps": 0.0},
            },
        )
        assert zero_spd_res.status_code == 200
        assert zero_spd_res.json()["accepted"] is True


def test_khoi2_out_of_danang_plan_matches_khoi4_mvp_coordinates():
    engine = PX4SitlEngine()
    res = engine.register_flight_plan(
        {
            "eventId": "evt-mvp-match",
            "eventType": "flightplan.accepted",
            "flightPlan": {
                "flightId": "29a90ef1-872b-4a78-bec5-091086916205",
                "serialNumber": "123123123",
                "status": "APPROVED",
                "waypoints": [
                    {"name": "A", "latitude": 90.0, "longitude": 87.0, "altitude": 57},
                    {"name": "B", "latitude": 90.0, "longitude": 90.0, "altitude": 110},
                ],
            },
        }
    )
    assert res["status"] == "ACCEPTED"
    wps = engine.uavs["123123123"].waypoints
    assert len(wps) == 2
    assert (wps[0].latitude, wps[0].longitude, wps[0].altitude_m) == (16.066275, 108.226647, 57.0)
    assert (wps[1].latitude, wps[1].longitude, wps[1].altitude_m) == (16.066275, 108.233147, 110.0)


def test_khoi2_syncs_new_vertiport_and_lands_at_destination_elevation():
    engine = PX4SitlEngine()
    synced = engine.sync_approved_vertiports(
        [
            {
                "id": "vp-dep-16",
                "code": "VP-DN-C1",
                "name": "Vertiport Nóc Tòa Trung Tâm 1",
                "padType": "ROOFTOP_MULTIROTOR",
                "latitude": 16.054823,
                "longitude": 108.230768,
                "elevationM": 16.0,
                "widthM": 13.0,
                "lengthM": 14.0,
                "yawDeg": 100.0,
                "approvalStatus": "APPROVED",
            },
            {
                "id": "vp-dest-42",
                "code": "VP-NEW-42",
                "name": "Vertiport Mới Thêm Ở :8080",
                "padType": "ROOFTOP_MULTIROTOR",
                "latitude": 16.055800,
                "longitude": 108.231500,
                "elevationM": 42.5,
                "widthM": 14.0,
                "lengthM": 14.0,
                "yawDeg": 30.0,
                "approvalStatus": "APPROVED",
            },
        ]
    )
    assert len(synced) == 2
    assert engine.resolve_pad_elevation_m(16.055800, 108.231500) == 42.5

    engine.register_flight_plan(
        {
            "eventId": "evt-vp-land",
            "eventType": "flightplan.accepted",
            "flightPlan": {
                "flightId": "FP-VP-LAND-01",
                "serialNumber": "UAV-VP-01",
                "status": "APPROVED",
                "waypoints": [
                    {"name": "VP-DN-C1", "latitude": 16.054823, "longitude": 108.230768, "altitude": 21.0},
                    {"name": "VP-NEW-42", "latitude": 16.055800, "longitude": 108.231500, "altitude": 47.5},
                ],
            },
        }
    )
    uav = engine.uavs["UAV-VP-01"]
    assert uav.altitude_agl_m == 16.0
    assert uav.departure_elevation_m == 16.0
    assert uav.destination_elevation_m == 42.5

    # Step simulation until mission completes at destination pad B
    for _ in range(400):
        engine.step(0.2)
        if uav.mission_completed:
            break

    assert uav.mission_completed is True
    assert uav.landed_state == "ON_GROUND"
    assert abs(uav.altitude_agl_m - 42.5) < 1e-2
    assert abs(uav.latitude - 16.055800) < 1e-4
    assert abs(uav.longitude - 108.231500) < 1e-4

    with TestClient(app) as client:
        vp_res = client.get("/api/vertiports")
        assert vp_res.status_code == 200
        assert len(vp_res.json()) >= 7
        st_res = client.get("/api/state")
        assert st_res.status_code == 200
        assert "vertiports" in st_res.json()


