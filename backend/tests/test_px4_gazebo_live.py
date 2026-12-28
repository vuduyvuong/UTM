"""Unit tests for Khối 2 real PX4 SITL + Gazebo MAVLink bridge (`px4_mavlink_live.py`)."""

from __future__ import annotations

import time

from khoi2_px4_simulator.px4_mavlink_live import (
    PX4_MAIN_MODE_AUTO,
    PX4_MAIN_MODE_OFFBOARD,
    PX4_SUB_MODE_AUTO_LOITER,
    PX4_SUB_MODE_AUTO_MISSION,
    PX4_SUB_MODE_AUTO_RTL,
    PX4GazeboLiveEngine,
    decode_px4_flight_mode,
)


def test_decode_px4_flight_mode():
    assert decode_px4_flight_mode((PX4_MAIN_MODE_AUTO << 16) | (PX4_SUB_MODE_AUTO_MISSION << 24)) == "AUTO.MISSION"
    assert decode_px4_flight_mode((PX4_MAIN_MODE_AUTO << 16) | (PX4_SUB_MODE_AUTO_LOITER << 24)) == "AUTO.LOITER"
    assert decode_px4_flight_mode((PX4_MAIN_MODE_AUTO << 16) | (PX4_SUB_MODE_AUTO_RTL << 24)) == "AUTO.RTL"
    assert decode_px4_flight_mode(PX4_MAIN_MODE_OFFBOARD << 16) == "OFFBOARD"


def test_px4_gazebo_live_engine_overrides_telemetry_when_link_is_fresh():
    # Use high ephemeral ports and avoid conflicting with live 14540
    engine = PX4GazeboLiveEngine(ports=[19540, 19541])
    try:
        # Live PX4 mode must NOT spawn hardcoded mock uav-1/uav-2
        assert engine.uavs == {}

        # Register a real Khối 1 UAV
        engine.register_flight_plan(
            {
                "eventId": "evt-test-1234",
                "flightPlan": {
                    "flightId": "FP-REAL-1234",
                    "serialNumber": "1234",
                    "waypoints": [
                        {"name": "WP1", "latitude": 16.054, "longitude": 108.2305, "altitude": 60},
                        {"name": "WP2", "latitude": 16.062, "longitude": 108.2250, "altitude": 60},
                    ],
                },
            }
        )

        link = engine.links[19540]
        # Simulate incoming live MAVLink telemetry from PX4 Gazebo
        with link._lock:
            link.state.connected = True
            link.state.has_position = True
            link.state.last_rx_monotonic = time.monotonic()
            link.state.sysid = 1
            link.state.armed = True
            link.state.flight_mode = "AUTO.MISSION"
            link.state.landed_state = "IN_AIR"
            link.state.latitude = 16.0625
            link.state.longitude = 108.2255
            link.state.altitude_msl_m = 64.2
            link.state.relative_altitude_m = 60.0
            link.state.groundspeed_m_s = 12.5
            link.state.heading_deg = 90.0
            link.state.battery_percent = 91.0

        packets = engine.step(0.1)
        uav1_pkt = next(p for p in packets if p["uav_id"] == "1234")
        assert "PX4_GAZEBO_LIVE" in uav1_pkt["simulator_source"]["engine"]
        assert uav1_pkt["position"]["latitude"] == 16.0625
        assert uav1_pkt["position"]["longitude"] == 108.2255
        assert uav1_pkt["position"]["relative_altitude_m"] == 60.0
        assert uav1_pkt["status"]["flight_mode"] == "AUTO.MISSION"
        assert uav1_pkt["battery"]["remaining_percent"] == 91.0

        status = engine.get_live_link_status()
        assert status["ports"]["19540"]["fresh"] is True
        assert status["uav_port_map"]["1234"] == 19540
        assert status["auto_spawn_enabled"] is False
    finally:
        engine.close()
