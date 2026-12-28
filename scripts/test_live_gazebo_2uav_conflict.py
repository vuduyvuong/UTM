"""
Live Closed-Loop Verification: 2 Real PX4 SITL x500 UAVs in Gazebo Da Nang World
  -> Crossing 3D Flight Plans at 45m AGL
  -> Khối 5 (:8002) Real-Time Conflict Detection (Hybrid + 7-point SafetyShield)
  -> Khối 5 Approve (dispatch_mode=http -> POST :8001/api/commands -> real PX4 MAVLink)
  -> Safe Separation (VERIFIED) -> Automatic RESUME_MISSION back to AUTO.MISSION.

Prerequisites:
  - Khối 2 running in live Gazebo mode with 2 UAVs:
      wsl -d Ubuntu-22.04 -- env NUM_UAVS=2 bash /mnt/d/NCKH/UTM/utm-simulation/khoi2_px4_simulator/launch_px4_gazebo.sh
  - Khối 5 running on http://127.0.0.1:8002 with TACTICAL_EXECUTION_MODE=http
"""

from __future__ import annotations

import math
import sys
import time
from datetime import datetime, timezone

import httpx

KHOI2_URL = "http://127.0.0.1:8001"
KHOI5_URL = "http://127.0.0.1:8002/api/tactical"


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))


def main() -> int:
    with httpx.Client(timeout=10.0) as client:
        # 1. Verify both real PX4 Gazebo links are live
        st = client.get(f"{KHOI2_URL}/api/px4-live/status").json()
        ports = st.get("ports", {})
        if not (ports.get("14540", {}).get("fresh") and ports.get("14541", {}).get("fresh")):
            print("ERROR: Both PX4 Gazebo ports 14540 and 14541 must be fresh:", ports)
            return 1
        print(f"[OK] Gazebo PX4 live links ready: 14540 & 14541 (backend={st.get('backend')})")

        # 2. Reset Khối 5 sessions
        client.post(f"{KHOI5_URL}/reset")

        # 3. Dispatch 2 crossing head-on flight plans at 45m AGL (~320m corridor so Khối 5 has full lookahead)
        # Swap target directions dynamically if UAVs are already airborne from a prior run
        st_now = client.get(f"{KHOI2_URL}/api/state").json().get("live_uavs", {})
        p1_now = (st_now.get("GZ-UAV-1") or {}).get("position") or {}
        p2_now = (st_now.get("GZ-UAV-2") or {}).get("position") or {}
        u1_lat = p1_now.get("latitude", 16.054828)
        u1_lon = p1_now.get("longitude", 108.230768)
        u2_lat = p2_now.get("latitude", 16.054498)
        u2_lon = p2_now.get("longitude", 108.231257)
        if haversine_m(u1_lat, u1_lon, u2_lat, u2_lon) > 150.0:
            # Already airborne & separated -> fly straight toward each other!
            wps1 = [
                {"name": "Cur-1", "latitude": u1_lat, "longitude": u1_lon, "altitude": 45.0},
                {"name": "Cross-Mid", "latitude": (u1_lat + u2_lat) / 2, "longitude": (u1_lon + u2_lon) / 2, "altitude": 45.0},
                {"name": "Target-2", "latitude": u2_lat, "longitude": u2_lon, "altitude": 45.0},
            ]
            wps2 = [
                {"name": "Cur-2", "latitude": u2_lat, "longitude": u2_lon, "altitude": 45.0},
                {"name": "Cross-Mid", "latitude": (u1_lat + u2_lat) / 2, "longitude": (u1_lon + u2_lon) / 2, "altitude": 45.0},
                {"name": "Target-1", "latitude": u1_lat, "longitude": u1_lon, "altitude": 45.0},
            ]
        else:
            wps1 = [
                {"name": "VP-Center-1", "latitude": 16.054828, "longitude": 108.230768, "altitude": 45.0},
                {"name": "Mid-Cross-SE", "latitude": 16.054100, "longitude": 108.231900, "altitude": 45.0},
                {"name": "Dest-SE", "latitude": 16.053400, "longitude": 108.233000, "altitude": 45.0},
            ]
            wps2 = [
                {"name": "VP-Center-2", "latitude": 16.054498, "longitude": 108.231257, "altitude": 45.0},
                {"name": "Mid-Cross-NW", "latitude": 16.055200, "longitude": 108.230150, "altitude": 45.0},
                {"name": "Dest-NW", "latitude": 16.055900, "longitude": 108.229050, "altitude": 45.0},
            ]

        fp1 = {
            "eventId": f"evt-gz-uav1-{int(time.time())}",
            "eventType": "flightplan.accepted",
            "flightPlan": {
                "flightId": "FP-GZ-LIVE-01",
                "serialNumber": "GZ-UAV-1",
                "status": "APPROVED",
                "waypoints": wps1,
            },
        }
        fp2 = {
            "eventId": f"evt-gz-uav2-{int(time.time())}",
            "eventType": "flightplan.accepted",
            "flightPlan": {
                "flightId": "FP-GZ-LIVE-02",
                "serialNumber": "GZ-UAV-2",
                "status": "APPROVED",
                "waypoints": wps2,
            },
        }
        r1 = client.post(f"{KHOI2_URL}/api/integration/flight-plans", json=fp1).json()
        r2 = client.post(f"{KHOI2_URL}/api/integration/flight-plans", json=fp2).json()
        print("[OK] Dispatched FP-GZ-LIVE-01 ->", r1.get("px4_udp_port"), "dispatched=", r1.get("px4_mission_dispatched"))
        print("[OK] Dispatched FP-GZ-LIVE-02 ->", r2.get("px4_udp_port"), "dispatched=", r2.get("px4_mission_dispatched"))

        approved_session_id: str | None = None
        verified_ok = False
        resume_ok = False
        min_sep_h = 9999.0
        min_sep_v = 9999.0

        print("\n--- Streaming live Gazebo telemetry -> Khối 5 (:8002) for up to 75s ---")
        t_start = time.monotonic()
        step = 0
        while time.monotonic() - t_start < 75.0:
            step += 1
            state = client.get(f"{KHOI2_URL}/api/state").json()
            live_uavs = state.get("live_uavs", {})
            u1 = live_uavs.get("GZ-UAV-1")
            u2 = live_uavs.get("GZ-UAV-2")
            if not u1 or not u2:
                time.sleep(0.5)
                continue

            p1, p2 = u1["position"], u2["position"]
            v1, v2 = u1["velocity"], u2["velocity"]
            a1, a2 = u1["attitude"], u2["attitude"]
            s1, s2 = u1["status"], u2["status"]

            dh = haversine_m(p1["latitude"], p1["longitude"], p2["latitude"], p2["longitude"])
            dv = abs(p1["relative_altitude_m"] - p2["relative_altitude_m"])
            if p1["relative_altitude_m"] > 10.0 and p2["relative_altitude_m"] > 10.0:
                min_sep_h = min(min_sep_h, dh)
                min_sep_v = min(min_sep_v, dv)

            now_iso = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
            feed_payload = {
                "feed_timestamp": now_iso,
                "active_uav_states": {
                    "GZ-UAV-1": {
                        "uav_id": "GZ-UAV-1",
                        "flight_plan_id": "FP-GZ-LIVE-01",
                        "callsign": "GZ-UAV-1",
                        "status": "ACTIVE",
                        "flight_mode": s1["flight_mode"],
                        "position": {
                            "latitude": p1["latitude"],
                            "longitude": p1["longitude"],
                            "altitude_m": p1["relative_altitude_m"],
                            "altitude_reference": "AGL",
                        },
                        "velocity": {
                            "ground_speed_mps": v1["groundspeed_m_s"],
                            "heading_deg": a1["heading_deg"],
                            "vertical_speed_mps": v1["climb_rate_m_s"],
                        },
                        "timestamp": now_iso,
                        "freshness": "FRESH",
                        "confidence": "HIGH",
                        "uav_type": "MULTIROTOR",
                    },
                    "GZ-UAV-2": {
                        "uav_id": "GZ-UAV-2",
                        "flight_plan_id": "FP-GZ-LIVE-02",
                        "callsign": "GZ-UAV-2",
                        "status": "ACTIVE",
                        "flight_mode": s2["flight_mode"],
                        "position": {
                            "latitude": p2["latitude"],
                            "longitude": p2["longitude"],
                            "altitude_m": p2["relative_altitude_m"],
                            "altitude_reference": "AGL",
                        },
                        "velocity": {
                            "ground_speed_mps": v2["groundspeed_m_s"],
                            "heading_deg": a2["heading_deg"],
                            "vertical_speed_mps": v2["climb_rate_m_s"],
                        },
                        "timestamp": now_iso,
                        "freshness": "FRESH",
                        "confidence": "HIGH",
                        "uav_type": "MULTIROTOR",
                    },
                },
                "restricted_zones": [],
            }
            resp = client.post(
                f"{KHOI5_URL}/feed",
                params={"solver": "hybrid", "include_nfz": "false"},
                json=feed_payload,
            )
            resp.raise_for_status()
            feed_res = resp.json()

            sessions = feed_res.get("sessions", [])
            if step % 3 == 0:
                print(
                    f"t={time.monotonic()-t_start:4.1f}s | "
                    f"U1: {s1['flight_mode']} alt={p1['relative_altitude_m']:4.1f}m spd={v1['groundspeed_m_s']:4.1f} | "
                    f"U2: {s2['flight_mode']} alt={p2['relative_altitude_m']:4.1f}m spd={v2['groundspeed_m_s']:4.1f} | "
                    f"dH={dh:5.1f}m dV={dv:4.1f}m | sessions={len(sessions)}"
                )

            # Approve first feasible pending session via real HTTP dispatch to Khối 2 -> PX4 Gazebo
            if approved_session_id is None:
                for sess in sessions:
                    if sess.get("lifecycle_state") == "PENDING_APPROVAL":
                        feasible = [
                            o for o in sess.get("proposed_options", [])
                            if (o.get("constraint_check") or {}).get("is_feasible")
                        ]
                        if feasible:
                            best = feasible[0]
                            sid = sess["session_id"]
                            oid = best["option_id"]
                            print(
                                f"\n>>> [CONFLICT DETECTED] {sid} | approving {best['target_uav_id']} "
                                f"action={best['adjustment']['action_type']} via dispatch_mode=http"
                            )
                            app_res = client.post(
                                f"{KHOI5_URL}/sessions/{sid}/approve",
                                params={"option_id": oid, "dispatch_mode": "http"},
                            ).json()
                            print(
                                f">>> [APPROVED] state={app_res.get('lifecycle_state')} "
                                f"cmd_mode={app_res.get('command_execution_mode')} "
                                f"details={app_res.get('command_details')}\n"
                            )
                            approved_session_id = sid
                            break
            else:
                # Check if approved session reached VERIFIED & auto-dispatched RESUME_MISSION
                for sess in sessions:
                    if sess["session_id"] == approved_session_id:
                        lstate = sess.get("lifecycle_state")
                        vdetails = sess.get("verification_details") or ""
                        if lstate == "VERIFIED":
                            verified_ok = True
                            resume_ok = "RESUME_MISSION" in vdetails
                            print(f"\n>>> [VERIFIED] {approved_session_id} | {vdetails}")
                            break
                if verified_ok:
                    break

            time.sleep(0.5)

        print("\n================= LIVE 2-UAV GAZEBO TEST SUMMARY =================")
        print(f"Conflict Detected & Approved (HTTP->PX4): {approved_session_id is not None} ({approved_session_id})")
        print(f"Safe Separation Verified (VERIFIED):      {verified_ok}")
        print(f"Auto RESUME_MISSION Dispatched:           {resume_ok}")
        print(f"Min Airborne Separation Observed:         dH={min_sep_h:.1f}m, dV={min_sep_v:.1f}m")
        return 0 if (approved_session_id and verified_ok and resume_ok) else 2


if __name__ == "__main__":
    sys.exit(main())
