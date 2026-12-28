"""
Khối 2 — Real PX4 SITL + Gazebo MAVLink Live Bridge (`px4_mavlink_live.py`)

Connects directly to one or more real PX4 SITL instances running in Gazebo
(UDP ports 14540, 14541, ...) via `pymavlink`:
  - Streams authentic 10Hz telemetry (GPS, relative alt, velocity, attitude, battery, flight mode)
    into Khối 2 (:8001), Khối 4 (:3000), and Khối 5 (:8002/monitor).
  - Uploads approved 4D Flight Plan waypoints from Khối 1 (:8080) as real PX4 Missions
    (TAKEOFF + NAV_WAYPOINT list) and automatically arms & starts AUTO.MISSION.
  - Translates tactical commands from Khối 5 (:8002) (CHANGE_ALTITUDE, CHANGE_HEADING,
    CHANGE_SPEED, COMPOUND, HOLD_POSITION, RESUME_MISSION, RTL, TAKEOFF, LAND) into
    real MAVLink commands (DO_REPOSITION, DO_CHANGE_SPEED, DO_SET_MODE, RTL, etc.).

Activate with environment variable:
    KHOI2_SIM_BACKEND=px4_gazebo
    PX4_MAVLINK_PORTS=14540,14541   (optional, default: 14540,14541)
"""

from __future__ import annotations

import logging
import math
import os
import subprocess
import threading
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from .mavlink_bridge import PX4SitlEngine, SimulatedUAV, Waypoint4D, _move_lat_lon

logger = logging.getLogger("khoi2.px4_live")

try:
    from pymavlink import mavutil  # type: ignore

    PYMAVLINK_AVAILABLE = True
except Exception:  # pragma: no cover
    mavutil = None
    PYMAVLINK_AVAILABLE = False


# PX4 custom_mode main_mode / sub_mode constants
PX4_MAIN_MODE_MANUAL = 1
PX4_MAIN_MODE_ALTCTL = 2
PX4_MAIN_MODE_POSCTL = 3
PX4_MAIN_MODE_AUTO = 4
PX4_MAIN_MODE_ACRO = 5
PX4_MAIN_MODE_OFFBOARD = 6
PX4_MAIN_MODE_STABILIZED = 7

PX4_SUB_MODE_AUTO_READY = 1
PX4_SUB_MODE_AUTO_TAKEOFF = 2
PX4_SUB_MODE_AUTO_LOITER = 3
PX4_SUB_MODE_AUTO_MISSION = 4
PX4_SUB_MODE_AUTO_RTL = 5
PX4_SUB_MODE_AUTO_LAND = 6

MAV_MODE_FLAG_CUSTOM_MODE_ENABLED = 1
MAV_MODE_FLAG_SAFETY_ARMED = 128


def decode_px4_flight_mode(custom_mode: int) -> str:
    """Decodes PX4 HEARTBEAT custom_mode bitfield into readable mode strings."""
    main_mode = (custom_mode >> 16) & 0xFF
    sub_mode = (custom_mode >> 24) & 0xFF
    if main_mode == PX4_MAIN_MODE_AUTO:
        return {
            PX4_SUB_MODE_AUTO_READY: "AUTO.READY",
            PX4_SUB_MODE_AUTO_TAKEOFF: "AUTO.TAKEOFF",
            PX4_SUB_MODE_AUTO_LOITER: "AUTO.LOITER",
            PX4_SUB_MODE_AUTO_MISSION: "AUTO.MISSION",
            PX4_SUB_MODE_AUTO_RTL: "AUTO.RTL",
            PX4_SUB_MODE_AUTO_LAND: "AUTO.LAND",
        }.get(sub_mode, f"AUTO.{sub_mode}")
    return {
        PX4_MAIN_MODE_MANUAL: "MANUAL",
        PX4_MAIN_MODE_ALTCTL: "ALTCTL",
        PX4_MAIN_MODE_POSCTL: "POSCTL",
        PX4_MAIN_MODE_ACRO: "ACRO",
        PX4_MAIN_MODE_OFFBOARD: "OFFBOARD",
        PX4_MAIN_MODE_STABILIZED: "STABILIZED",
    }.get(main_mode, f"MODE_{main_mode}")


@dataclass
class LiveTelemetrySnapshot:
    connected: bool = False
    last_rx_monotonic: float = 0.0
    sysid: int = 1
    compid: int = 1
    armed: bool = False
    flight_mode: str = "AUTO.READY"
    landed_state: str = "ON_GROUND"
    latitude: float = 16.0612
    longitude: float = 108.2245
    altitude_msl_m: float = 4.2
    relative_altitude_m: float = 0.0
    vx_m_s: float = 0.0
    vy_m_s: float = 0.0
    vz_m_s: float = 0.0
    groundspeed_m_s: float = 0.0
    climb_rate_m_s: float = 0.0
    roll_deg: float = 0.0
    pitch_deg: float = 0.0
    yaw_deg: float = 0.0
    heading_deg: float = 0.0
    battery_percent: float = 100.0
    voltage_v: float = 16.2
    gps_fix_type: int = 3
    gps_satellites: int = 12
    current_wp_idx: int = 0
    time_boot_ms: int = 0
    has_position: bool = False


class LivePX4Link:
    """Manages one live MAVLink UDP connection to a single PX4 SITL instance."""

    def __init__(self, udp_port: int, bind_host: str = "0.0.0.0") -> None:
        self.udp_port = udp_port
        self.bind_host = bind_host
        self.conn_str = f"udpin:{bind_host}:{udp_port}"
        self.state = LiveTelemetrySnapshot()
        self._lock = threading.Lock()
        self._tx_lock = threading.Lock()
        self._stop_event = threading.Event()
        self._conn: Any = None
        self._thread: Optional[threading.Thread] = None
        self._mission_items: List[Tuple[int, float, float, float]] = []
        self._mission_ack_event = threading.Event()
        self._mission_ack_result: Optional[int] = None

    def start(self) -> None:
        if not PYMAVLINK_AVAILABLE:
            logger.warning("pymavlink not installed; cannot open %s", self.conn_str)
            return
        if self._thread and self._thread.is_alive():
            return
        self._conn = mavutil.mavlink_connection(self.conn_str, source_system=255, source_component=190)
        self._stop_event.clear()
        self._thread = threading.Thread(target=self._rx_loop, name=f"px4-mav-{self.udp_port}", daemon=True)
        self._thread.start()
        logger.info("Listening for PX4 MAVLink on %s", self.conn_str)

    def stop(self) -> None:
        self._stop_event.set()
        if self._conn is not None:
            try:
                self._conn.close()
            except Exception:
                pass
            self._conn = None

    def is_fresh(self, max_age_sec: float = 5.0) -> bool:
        with self._lock:
            return (
                self.state.connected
                and self.state.has_position
                and (time.monotonic() - self.state.last_rx_monotonic) <= max_age_sec
            )

    def snapshot(self) -> LiveTelemetrySnapshot:
        with self._lock:
            return LiveTelemetrySnapshot(**self.state.__dict__)

    def _rx_loop(self) -> None:
        while not self._stop_event.is_set() and self._conn is not None:
            try:
                msg = self._conn.recv_match(blocking=True, timeout=0.2)
            except Exception:
                time.sleep(0.1)
                continue
            if msg is None:
                continue

            mtype = msg.get_type()
            if mtype == "BAD_DATA":
                continue

            now_m = time.monotonic()

            # Handle mission protocol handshakes immediately on RX thread
            if mtype in ("MISSION_REQUEST_INT", "MISSION_REQUEST"):
                self._send_mission_item(int(msg.seq))
                continue
            if mtype == "MISSION_ACK":
                self._mission_ack_result = int(getattr(msg, "type", -1))
                self._mission_ack_event.set()
                continue

            with self._lock:
                self.state.connected = True
                self.state.last_rx_monotonic = now_m
                src_sys = msg.get_srcSystem()
                if src_sys and src_sys != 255:
                    self.state.sysid = src_sys
                    self.state.compid = msg.get_srcComponent() or 1

                if mtype == "HEARTBEAT":
                    base_mode = int(getattr(msg, "base_mode", 0))
                    custom_mode = int(getattr(msg, "custom_mode", 0))
                    self.state.armed = bool(base_mode & MAV_MODE_FLAG_SAFETY_ARMED)
                    self.state.flight_mode = decode_px4_flight_mode(custom_mode)

                elif mtype == "GLOBAL_POSITION_INT":
                    self.state.time_boot_ms = int(msg.time_boot_ms)
                    self.state.latitude = msg.lat / 1e7
                    self.state.longitude = msg.lon / 1e7
                    self.state.altitude_msl_m = msg.alt / 1000.0
                    self.state.relative_altitude_m = max(0.0, msg.relative_alt / 1000.0)
                    self.state.vx_m_s = msg.vx / 100.0
                    self.state.vy_m_s = msg.vy / 100.0
                    self.state.vz_m_s = msg.vz / 100.0
                    self.state.groundspeed_m_s = math.hypot(self.state.vx_m_s, self.state.vy_m_s)
                    self.state.climb_rate_m_s = -self.state.vz_m_s
                    if msg.hdg != 65535:
                        self.state.heading_deg = (msg.hdg / 100.0) % 360.0
                    self.state.has_position = True

                elif mtype == "ATTITUDE":
                    self.state.roll_deg = round(math.degrees(msg.roll), 2)
                    self.state.pitch_deg = round(math.degrees(msg.pitch), 2)
                    self.state.yaw_deg = round((math.degrees(msg.yaw) + 360.0) % 360.0, 2)

                elif mtype == "VFR_HUD":
                    self.state.groundspeed_m_s = float(msg.groundspeed)
                    self.state.climb_rate_m_s = float(msg.climb)
                    self.state.heading_deg = float(msg.heading) % 360.0

                elif mtype == "SYS_STATUS":
                    if msg.battery_remaining >= 0:
                        self.state.battery_percent = float(msg.battery_remaining)
                    if msg.voltage_battery != 65535:
                        self.state.voltage_v = round(msg.voltage_battery / 1000.0, 2)

                elif mtype == "GPS_RAW_INT":
                    self.state.gps_fix_type = int(msg.fix_type)
                    self.state.gps_satellites = int(msg.satellites_visible)

                elif mtype == "EXTENDED_SYS_STATE":
                    ls_map = {1: "ON_GROUND", 2: "IN_AIR", 3: "TAKING_OFF", 4: "LANDING"}
                    self.state.landed_state = ls_map.get(int(msg.landed_state), "IN_AIR")

                elif mtype == "MISSION_CURRENT":
                    self.state.current_wp_idx = max(0, int(msg.seq) - 1)

    def _target_ids(self) -> Tuple[int, int]:
        with self._lock:
            return self.state.sysid or 1, self.state.compid or 1

    def send_command_long(
        self,
        command: int,
        p1: float = 0.0,
        p2: float = 0.0,
        p3: float = 0.0,
        p4: float = 0.0,
        p5: float = 0.0,
        p6: float = 0.0,
        p7: float = 0.0,
    ) -> bool:
        if self._conn is None:
            return False
        sysid, compid = self._target_ids()
        with self._tx_lock:
            try:
                self._conn.mav.command_long_send(
                    sysid, compid, command, 0, p1, p2, p3, p4, p5, p6, p7
                )
                return True
            except Exception as exc:
                logger.warning("send_command_long(%s) failed on port %s: %s", command, self.udp_port, exc)
                return False

    def send_command_int(
        self,
        frame: int,
        command: int,
        p1: float = 0.0,
        p2: float = 0.0,
        p3: float = 0.0,
        p4: float = 0.0,
        x_int: int = 0,
        y_int: int = 0,
        z: float = 0.0,
    ) -> bool:
        if self._conn is None:
            return False
        sysid, compid = self._target_ids()
        with self._tx_lock:
            try:
                self._conn.mav.command_int_send(
                    sysid, compid, frame, command, 0, 0, p1, p2, p3, p4, x_int, y_int, z
                )
                return True
            except Exception as exc:
                logger.warning("send_command_int(%s) failed on port %s: %s", command, self.udp_port, exc)
                return False

    def set_px4_mode(self, main_mode: int, sub_mode: int = 0) -> bool:
        return self.send_command_long(
            mavutil.mavlink.MAV_CMD_DO_SET_MODE,
            float(MAV_MODE_FLAG_CUSTOM_MODE_ENABLED),
            float(main_mode),
            float(sub_mode),
        )

    def arm(self, arm_flag: bool = True) -> bool:
        return self.send_command_long(
            mavutil.mavlink.MAV_CMD_COMPONENT_ARM_DISARM,
            1.0 if arm_flag else 0.0,
            0.0,
        )

    def _send_mission_item(self, seq: int) -> None:
        if self._conn is None or seq < 0 or seq >= len(self._mission_items):
            return
        cmd, lat, lon, alt = self._mission_items[seq]
        sysid, compid = self._target_ids()
        with self._tx_lock:
            self._conn.mav.mission_item_int_send(
                sysid,
                compid,
                seq,
                mavutil.mavlink.MAV_FRAME_GLOBAL_RELATIVE_ALT_INT,
                cmd,
                1 if seq == 0 else 0,  # current
                1,  # autocontinue
                0.0,  # param1 (hold time / pitch)
                5.0,  # param2 (acceptance radius m)
                0.0,  # param3 (pass radius)
                float("nan"),  # param4 (yaw)
                int(round(lat * 1e7)),
                int(round(lon * 1e7)),
                float(alt),
                mavutil.mavlink.MAV_MISSION_TYPE_MISSION,
            )

    def upload_and_start_mission(self, waypoints: List[Waypoint4D], auto_start: bool = True) -> bool:
        """Uploads a 4D waypoint list to PX4 via MAVLink Mission Protocol and starts AUTO.MISSION."""
        if not PYMAVLINK_AVAILABLE or self._conn is None or not waypoints:
            return False

        snap = self.snapshot()
        items: List[Tuple[int, float, float, float]] = []
        first_wp = waypoints[0]
        takeoff_alt = max(15.0, min(120.0, float(first_wp.altitude_m or 40.0)))
        if not snap.armed or snap.relative_altitude_m < 3.0:
            items.append((mavutil.mavlink.MAV_CMD_NAV_TAKEOFF, first_wp.latitude, first_wp.longitude, takeoff_alt))
        for wp in waypoints:
            alt = max(15.0, min(200.0, float(wp.altitude_m or takeoff_alt)))
            items.append((mavutil.mavlink.MAV_CMD_NAV_WAYPOINT, wp.latitude, wp.longitude, alt))

        self._mission_items = items
        self._mission_ack_event.clear()
        self._mission_ack_result = None

        sysid, compid = self._target_ids()
        with self._tx_lock:
            self._conn.mav.mission_clear_all_send(sysid, compid, mavutil.mavlink.MAV_MISSION_TYPE_MISSION)
        time.sleep(0.15)
        with self._tx_lock:
            self._conn.mav.mission_count_send(sysid, compid, len(items), mavutil.mavlink.MAV_MISSION_TYPE_MISSION)

        accepted = self._mission_ack_event.wait(timeout=5.0) and self._mission_ack_result == 0
        if not accepted:
            logger.warning(
                "PX4 mission upload on port %s ack=%s (count=%d)",
                self.udp_port,
                self._mission_ack_result,
                len(items),
            )
            return False

        if auto_start:
            with self._tx_lock:
                self._conn.mav.mission_set_current_send(sysid, compid, 0)
            self.set_px4_mode(PX4_MAIN_MODE_AUTO, PX4_SUB_MODE_AUTO_MISSION)
            for _ in range(5):
                if self.snapshot().armed:
                    break
                self.arm(True)
                time.sleep(1.5)
            self.set_px4_mode(PX4_MAIN_MODE_AUTO, PX4_SUB_MODE_AUTO_MISSION)
            self.send_command_long(mavutil.mavlink.MAV_CMD_MISSION_START)
        logger.info("Uploaded & started %d-item PX4 mission on UDP:%d", len(items), self.udp_port)
        return True

    def dispatch_tactical_command(
        self,
        cmd: str,
        uav: SimulatedUAV,
        terrain_msl_offset_m: float = 4.2,
    ) -> bool:
        """Maps validated Khối 2 / Khối 5 command to real PX4 MAVLink action."""
        if not PYMAVLINK_AVAILABLE or self._conn is None:
            return False

        snap = self.snapshot()
        cmd = cmd.strip().upper()

        if cmd == "TAKEOFF":
            if not snap.armed:
                self.arm(True)
                time.sleep(0.3)
            alt_msl = snap.altitude_msl_m - snap.relative_altitude_m + max(15.0, uav.target_altitude_m)
            return self.send_command_long(
                mavutil.mavlink.MAV_CMD_NAV_TAKEOFF,
                0.0,
                0.0,
                0.0,
                float("nan"),
                snap.latitude,
                snap.longitude,
                alt_msl,
            )

        if cmd == "LAND":
            return self.set_px4_mode(PX4_MAIN_MODE_AUTO, PX4_SUB_MODE_AUTO_LAND)

        if cmd in ("RTL", "RETURN_TO_LAUNCH"):
            return self.set_px4_mode(PX4_MAIN_MODE_AUTO, PX4_SUB_MODE_AUTO_RTL)

        if cmd in ("HOLD_POSITION", "LOITER", "HOLD"):
            return self.set_px4_mode(PX4_MAIN_MODE_AUTO, PX4_SUB_MODE_AUTO_LOITER)

        if cmd in ("RESUME_MISSION", "RESUME"):
            return self.set_px4_mode(PX4_MAIN_MODE_AUTO, PX4_SUB_MODE_AUTO_MISSION)

        if cmd in ("CHANGE_SPEED", "SPEED_CHANGE"):
            return self.send_command_long(
                mavutil.mavlink.MAV_CMD_DO_CHANGE_SPEED,
                1.0,  # ground speed
                float(uav.target_speed_m_s),
                -1.0,
            )

        if cmd in (
            "CHANGE_ALTITUDE",
            "ALTITUDE_CHANGE",
            "CHANGE_HEADING",
            "HEADING_CHANGE",
            "COMPOUND",
            "COMPOUND_MANEUVER",
            "TACTICAL_COMPOUND",
        ):
            # Use PX4 native MAV_CMD_DO_REPOSITION (192) to fly cleanly to target heading/altitude/speed
            heading = uav.target_heading_deg if uav.target_heading_deg is not None else snap.heading_deg
            project_dist_m = 180.0 if uav.target_heading_deg is not None else 40.0
            dest_lat, dest_lon = _move_lat_lon(snap.latitude, snap.longitude, heading, project_dist_m)
            ground_msl = snap.altitude_msl_m - snap.relative_altitude_m if snap.has_position else terrain_msl_offset_m
            dest_alt_msl = ground_msl + float(uav.target_altitude_m)
            yaw_rad = math.radians(heading)

            ok = self.send_command_int(
                mavutil.mavlink.MAV_FRAME_GLOBAL,
                mavutil.mavlink.MAV_CMD_DO_REPOSITION,
                float(max(2.0, uav.target_speed_m_s)),  # ground speed m/s
                1.0,  # MAV_DO_REPOSITION_FLAGS_CHANGE_MODE -> switch to LOITER/reposition
                0.0,
                yaw_rad,
                int(round(dest_lat * 1e7)),
                int(round(dest_lon * 1e7)),
                float(dest_alt_msl),
            )
            if uav.target_speed_m_s > 0.0:
                self.send_command_long(
                    mavutil.mavlink.MAV_CMD_DO_CHANGE_SPEED,
                    1.0,
                    float(uav.target_speed_m_s),
                    -1.0,
                )
            return ok

        return False


def _parse_mavlink_ports(raw: str, allow_empty: bool = False) -> List[int]:
    ports: List[int] = []
    for item in raw.split(","):
        item = item.strip()
        if not item:
            continue
        try:
            ports.append(int(item))
        except ValueError:
            pass
    if ports or allow_empty:
        return ports
    return [14540, 14541]


# All 7 clean rooftop Vertiport spawn poses in danang_city_uav_world.sdf (x, y, z)
ROOFTOP_SPAWN_POSES: List[Tuple[float, float, float]] = [
    (28.73, 91.66, 16.4),
    (81.01, 55.12, 17.5),
    (77.77, 102.30, 15.1),
    (210.93, 16.51, 19.9),
    (-886.11, 1393.94, 114.7),
    (538.49, 810.67, 107.8),
    (-975.59, 838.07, 106.0),
]


class PX4GazeboLiveEngine(PX4SitlEngine):
    """
    Drop-in replacement for PX4SitlEngine backed by real PX4 SITL + Gazebo MAVLink links.
    Any UAV bound to a live PX4 instance streams real Gazebo physics/GPS telemetry and executes
    real PX4 missions & tactical commands; unbound UAVs fall back cleanly to 6-DOF simulation.
    When PX4_AUTO_SPAWN=1 (default in launch_px4_gazebo.sh), approving a new flight plan
    automatically spawns a fresh x500 instance inside the running Gazebo Da Nang world.
    """

    def __init__(
        self,
        ports: Optional[List[int]] = None,
        bind_host: str = "0.0.0.0",
        auto_spawn: Optional[bool] = None,
        max_auto_spawn: Optional[int] = None,
    ) -> None:
        super().__init__()
        # In real PX4 + Gazebo mode, remove hardcoded mock uav-1/uav-2 so only real UAVs
        # approved/synced from Khối 1 (:8080) fly and appear in Khối 4 (:3000) & Khối 5 (:8002).
        self.uavs.clear()
        self.source_mode = "PX4_GAZEBO_LIVE"
        self.gazebo_world = "danang_city_uav_world.sdf"
        self.bind_host = bind_host
        self.auto_spawn_enabled = (
            auto_spawn
            if auto_spawn is not None
            else os.environ.get("PX4_AUTO_SPAWN", "0").strip().lower() in ("1", "true", "yes")
        )
        raw_ports = os.environ.get("PX4_MAVLINK_PORTS", "" if self.auto_spawn_enabled else "14540,14541")
        env_ports = _parse_mavlink_ports(raw_ports, allow_empty=self.auto_spawn_enabled)
        self.ports = list(ports) if ports is not None else env_ports
        self.max_auto_spawn = (
            max_auto_spawn
            if max_auto_spawn is not None
            else max(1, min(16, int(os.environ.get("PX4_MAX_AUTO_SPAWN", "10"))))
        )
        self.px4_dir = Path(os.environ.get("PX4_DIR", str(Path.home() / "PX4-Autopilot")))
        self.links: Dict[int, LivePX4Link] = {p: LivePX4Link(p, bind_host=bind_host) for p in self.ports}
        self._uav_port_map: Dict[str, int] = {}
        self._spawned_procs: Dict[int, subprocess.Popen] = {}
        self._spawn_lock = threading.Lock()
        self._start_links()

    def _start_links(self) -> None:
        for link in self.links.values():
            link.start()

    def close(self) -> None:
        for link in self.links.values():
            link.stop()
        for proc in self._spawned_procs.values():
            try:
                proc.terminate()
            except Exception:
                pass
        self._spawned_procs.clear()

    def _auto_spawn_px4_instance(self, uav_id: str) -> Optional[LivePX4Link]:
        """Dynamically spawns a new standalone PX4 x500 instance in the running Gazebo world."""
        with self._spawn_lock:
            if not self.auto_spawn_enabled:
                return None
            if len(self.ports) >= self.max_auto_spawn:
                logger.warning(
                    "Auto-spawn cap (%d) reached; '%s' will run on 6-DOF fallback",
                    self.max_auto_spawn,
                    uav_id,
                )
                return None
            px4_bin = self.px4_dir / "build" / "px4_sitl_default" / "bin" / "px4"
            if not px4_bin.is_file():
                logger.warning("PX4 binary not found at %s; cannot auto-spawn '%s'", px4_bin, uav_id)
                return None

            # Pick next free instance index & UDP port (14540 + inst_idx)
            used_ports = set(self.ports)
            inst_idx = 0
            while (14540 + inst_idx) in used_ports:
                inst_idx += 1
            new_port = 14540 + inst_idx

            # Place on a clean Da Nang rooftop Vertiport (offset slightly if > 7 UAVs share large rooftops)
            base_idx = inst_idx % len(ROOFTOP_SPAWN_POSES)
            slot = inst_idx // len(ROOFTOP_SPAWN_POSES)
            rx, ry, rz = ROOFTOP_SPAWN_POSES[base_idx]
            rx += slot * 3.0
            pose_str = f"{rx:.2f},{ry:.2f},{rz:.2f},0,0,0"

            new_link = LivePX4Link(new_port, bind_host=self.bind_host)
            new_link.start()
            self.ports.append(new_port)
            self.links[new_port] = new_link
            self._uav_port_map[uav_id] = new_port

            env = os.environ.copy()
            models_dir = str(self.px4_dir / "Tools" / "simulation" / "gz" / "models")
            worlds_dir = str(self.px4_dir / "Tools" / "simulation" / "gz" / "worlds")
            prev_res = env.get("GZ_SIM_RESOURCE_PATH", "")
            env["GZ_SIM_RESOURCE_PATH"] = f"{models_dir}:{worlds_dir}" + (f":{prev_res}" if prev_res else "")
            env["PX4_GZ_STANDALONE"] = "1"
            env["PX4_SYS_AUTOSTART"] = "4001"
            env["PX4_SIM_MODEL"] = "gz_x500"
            env["PX4_GZ_WORLD"] = "danang_city_uav_world"
            env["PX4_GZ_MODEL_POSE"] = pose_str

            try:
                proc = subprocess.Popen(
                    [str(px4_bin), "-i", str(inst_idx), "-d"],
                    cwd=str(self.px4_dir),
                    env=env,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
                self._spawned_procs[new_port] = proc
                logger.info(
                    "Auto-spawned x500_%d in Gazebo at (%s) on UDP:%d for UAV '%s' (PID %d)",
                    inst_idx,
                    pose_str,
                    new_port,
                    uav_id,
                    proc.pid,
                )
                return new_link
            except Exception as exc:
                logger.error("Failed to auto-spawn x500_%d for '%s': %s", inst_idx, uav_id, exc)
                return None

    def _wait_and_upload_mission(self, link: LivePX4Link, waypoints: List[Waypoint4D], timeout_sec: float = 30.0) -> None:
        deadline = time.monotonic() + timeout_sec
        while time.monotonic() < deadline:
            if link.is_fresh():
                time.sleep(2.0)  # brief settle for EKF2 GPS convergence
                link.upload_and_start_mission(waypoints, auto_start=True)
                return
            time.sleep(0.5)
        logger.warning("Timed out waiting for auto-spawned PX4 on UDP:%d to become fresh", link.udp_port)

    def _resolve_link_for_uav(self, uav_id: str, prefer_takeover: bool = False) -> Optional[LivePX4Link]:
        if uav_id in self._uav_port_map:
            return self.links.get(self._uav_port_map[uav_id])
        # Auto-assign first free port in deterministic order
        used_ports = set(self._uav_port_map.values())
        for port in self.ports:
            if port not in used_ports:
                self._uav_port_map[uav_id] = port
                return self.links[port]
        # If all ports are held by default placeholder UAVs (uav-1 / uav-2), reassign to real Khối 1 UAV
        if prefer_takeover:
            for holder_id, port in list(self._uav_port_map.items()):
                holder = self.uavs.get(holder_id)
                is_placeholder = holder_id in ("uav-1", "uav-2") and (
                    holder is None or str(holder.flight_plan_id).startswith("FP-DANANG-UAV")
                )
                if is_placeholder:
                    del self._uav_port_map[holder_id]
                    self._uav_port_map[uav_id] = port
                    logger.info("Reassigned live PX4 UDP:%d from placeholder '%s' -> real UAV '%s'", port, holder_id, uav_id)
                    return self.links[port]
        return None

    def get_live_link_status(self) -> Dict[str, Any]:
        return {
            "backend": self.source_mode,
            "pymavlink_available": PYMAVLINK_AVAILABLE,
            "auto_spawn_enabled": self.auto_spawn_enabled,
            "max_auto_spawn": self.max_auto_spawn,
            "auto_spawned_ports": sorted(self._spawned_procs.keys()),
            "ports": {
                str(p): {
                    "connected": link.state.connected,
                    "fresh": link.is_fresh(),
                    "sysid": link.state.sysid,
                    "flight_mode": link.state.flight_mode,
                    "armed": link.state.armed,
                    "lat": round(link.state.latitude, 6),
                    "lon": round(link.state.longitude, 6),
                    "rel_alt_m": round(link.state.relative_altitude_m, 2),
                }
                for p, link in self.links.items()
            },
            "uav_port_map": dict(self._uav_port_map),
        }

    def despawn_uav(self, uav_id: str) -> bool:
        """Stops the PX4 SITL process and releases UDP port + RAM for a finished/cancelled UAV."""
        with self._spawn_lock:
            port = self._uav_port_map.pop(uav_id, None)
            if port is None:
                return False
            link = self.links.pop(port, None)
            if link is not None:
                link.stop()
            proc = self._spawned_procs.pop(port, None)
            if proc is not None:
                try:
                    proc.terminate()
                except Exception:
                    pass
            if port in self.ports:
                self.ports.remove(port)
            logger.info("Despawned PX4 instance on UDP:%d for UAV '%s' (RAM released)", port, uav_id)
            return True

    def sync_registered_uavs(self, vuong_uavs: List[Dict[str, Any]]) -> List[str]:
        # To save 16 GB RAM, periodic 5s sync NEVER auto-spawns PX4 instances in Gazebo.
        # UAVs only spawn inside Gazebo when an APPROVED/ACTIVE flight plan is dispatched.
        return super().sync_registered_uavs(vuong_uavs)

    def register_flight_plan(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        fp_obj = payload.get("flightPlan") if isinstance(payload.get("flightPlan"), dict) else payload
        event_type = str(payload.get("eventType") or "").strip().upper()
        fp_status = str(fp_obj.get("status") or "APPROVED").strip().upper()

        result = super().register_flight_plan(payload)
        uav_id = result["uav_id"]
        uav = self.uavs.get(uav_id)

        # If flight is cancelled/completed/revoked, release its Gazebo PX4 process immediately
        if fp_status in ("CANCELLED", "COMPLETED", "REJECTED", "REVOKED") or event_type in (
            "FLIGHTPLAN.CANCELLED",
            "FLIGHTPLAN.REVOKED",
            "FLIGHTPLAN.COMPLETED",
        ):
            self.despawn_uav(uav_id)
            result["px4_mission_dispatched"] = False
            result["px4_auto_spawned"] = False
            return result

        # Only spawn/fly in Gazebo for APPROVED or ACTIVE flight plans
        if fp_status not in ("APPROVED", "ACTIVE", ""):
            result["px4_mission_dispatched"] = False
            result["px4_auto_spawned"] = False
            return result

        link = self._resolve_link_for_uav(uav_id, prefer_takeover=True)
        auto_spawned = False
        if link is None and uav is not None and self.auto_spawn_enabled:
            link = self._auto_spawn_px4_instance(uav_id)
            auto_spawned = link is not None

        if uav is not None and link is not None:
            if link.state.connected and not auto_spawned:
                threading.Thread(
                    target=link.upload_and_start_mission,
                    args=(list(uav.waypoints), True),
                    daemon=True,
                ).start()
            else:
                threading.Thread(
                    target=self._wait_and_upload_mission,
                    args=(link, list(uav.waypoints)),
                    daemon=True,
                ).start()
            result["px4_mission_dispatched"] = True
            result["px4_auto_spawned"] = auto_spawned
            result["px4_udp_port"] = link.udp_port
        else:
            result["px4_mission_dispatched"] = False
            result["px4_auto_spawned"] = False
        return result

    def execute_command(
        self,
        uav_id: str,
        command_type: str,
        parameters: Dict[str, Any],
    ) -> Tuple[bool, str, Dict[str, Any]]:
        ok, status_code, feedback = super().execute_command(uav_id, command_type, parameters)
        if not ok:
            return ok, status_code, feedback

        uav = self.uavs.get(uav_id)
        link = self._resolve_link_for_uav(uav_id)
        if uav is not None and link is not None and link.state.connected:
            sent = link.dispatch_tactical_command(
                command_type, uav, terrain_msl_offset_m=self.TERRAIN_MSL_OFFSET_M
            )
            feedback["px4_live_dispatched"] = sent
            feedback["px4_udp_port"] = link.udp_port
            if sent:
                feedback["message"] = f"[PX4 LIVE :{link.udp_port}] {feedback.get('message', '')}"
        else:
            feedback["px4_live_dispatched"] = False
        return ok, status_code, feedback

    def step(self, dt_sec: float = 0.1) -> List[Dict[str, Any]]:
        # First let parent update any fallback UAVs and build baseline packets
        packets = super().step(dt_sec)
        now_iso = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")

        for pkt in packets:
            uav_id = str(pkt["uav_id"])
            uav = self.uavs.get(uav_id)
            link = self._resolve_link_for_uav(uav_id)
            if uav is None or link is None or not link.is_fresh():
                continue

            snap = link.snapshot()
            lat_r = round(snap.latitude, 6)
            lon_r = round(snap.longitude, 6)
            rel_alt_r = round(snap.relative_altitude_m, 2)
            msl_alt_r = round(snap.altitude_msl_m, 2)
            spd_r = round(snap.groundspeed_m_s, 2)
            climb_r = round(snap.climb_rate_m_s, 2)
            hdg_r = round(snap.heading_deg, 2)

            # Sync real PX4 state back onto SimulatedUAV so /api/state & commands see real values
            uav.latitude = lat_r
            uav.longitude = lon_r
            uav.altitude_agl_m = rel_alt_r
            uav.groundspeed_m_s = spd_r
            uav.climb_rate_m_s = climb_r
            uav.heading_deg = hdg_r
            uav.roll_deg = snap.roll_deg
            uav.pitch_deg = snap.pitch_deg
            uav.yaw_deg = snap.yaw_deg
            uav.battery_percent = snap.battery_percent
            uav.flight_mode = snap.flight_mode
            uav.armed = snap.armed
            uav.landed_state = snap.landed_state
            if uav.waypoints:
                uav.current_wp_idx = min(snap.current_wp_idx, len(uav.waypoints) - 1)
            if uav.trail:
                uav.trail[-1] = (lat_r, lon_r, rel_alt_r)

            pkt["system_id"] = snap.sysid
            pkt["simulator_source"]["engine"] = f"PX4_GAZEBO_LIVE (UDP:{link.udp_port})"
            pkt["simulator_source"]["gazebo_world"] = self.gazebo_world
            pkt["simulator_source"]["target_waypoint_index"] = uav.current_wp_idx
            pkt["status"].update(
                {
                    "connected": True,
                    "armed": snap.armed,
                    "flight_mode": snap.flight_mode,
                    "landed_state": snap.landed_state,
                }
            )
            pkt["position"].update(
                {
                    "latitude": lat_r,
                    "longitude": lon_r,
                    "altitude_msl_m": msl_alt_r,
                    "relative_altitude_m": rel_alt_r,
                }
            )
            pkt["velocity"].update(
                {
                    "vx_m_s": round(snap.vx_m_s, 2),
                    "vy_m_s": round(snap.vy_m_s, 2),
                    "vz_m_s": round(snap.vz_m_s, 2),
                    "groundspeed_m_s": spd_r,
                    "climb_rate_m_s": climb_r,
                }
            )
            pkt["attitude"].update(
                {
                    "roll_deg": snap.roll_deg,
                    "pitch_deg": snap.pitch_deg,
                    "yaw_deg": snap.yaw_deg,
                    "heading_deg": hdg_r,
                }
            )
            pkt["battery"].update(
                {
                    "voltage_v": snap.voltage_v,
                    "remaining_percent": snap.battery_percent,
                }
            )
            pkt["gps"].update(
                {
                    "fix_type": snap.gps_fix_type,
                    "satellites": snap.gps_satellites,
                }
            )
            pkt["mavlink_raw"].update(
                {
                    "sysid": snap.sysid,
                    "compid": snap.compid,
                    "time_boot_ms": snap.time_boot_ms,
                    "lat_int": int(round(lat_r * 1e7)),
                    "lon_int": int(round(lon_r * 1e7)),
                    "alt_mm": int(round(msl_alt_r * 1000)),
                    "relative_alt_mm": int(round(rel_alt_r * 1000)),
                    "vx_cms": int(round(snap.vx_m_s * 100)),
                    "vy_cms": int(round(snap.vy_m_s * 100)),
                    "vz_cms": int(round(snap.vz_m_s * 100)),
                    "hdg_cdeg": int(round(hdg_r * 100)) % 36000,
                }
            )
            pkt["timestamps"]["source_timestamp_ms"] = snap.time_boot_ms
            pkt["timestamps"]["backend_timestamp"] = now_iso

        return packets
