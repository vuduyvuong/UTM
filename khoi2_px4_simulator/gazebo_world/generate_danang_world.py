"""
Generates `danang_city_uav_world.sdf` with:
  - Real 40 km² Da Nang 3D HD city mesh (`overview.glb` shared with Khối 4)
  - 5 detailed rooftop Vertiports placed flush on real building roofs (FATO ring, ICAO 'H',
    corner LED beacons, perimeter safety rails, collision decks)
  - 1 wide riverside Fixed-Wing UAV Airfield along the East Bank of the Han River
    (240m x 22m asphalt runway, dashed centerline, edge lines, threshold piano keys,
    runway edge lights, taxiway, apron, hangar, mini ATC tower, windsock)
"""

from __future__ import annotations

import math
from pathlib import Path
from xml.etree import ElementTree as ET


def _box_visual(name: str, pose: str, size: str, rgba: str) -> str:
    return f"""        <visual name="{name}">
          <pose>{pose}</pose>
          <geometry><box><size>{size}</size></box></geometry>
          <material>
            <ambient>{rgba}</ambient>
            <diffuse>{rgba}</diffuse>
          </material>
        </visual>"""


def _cyl_visual(name: str, pose: str, radius: float, length: float, rgba: str) -> str:
    return f"""        <visual name="{name}">
          <pose>{pose}</pose>
          <geometry><cylinder><radius>{radius}</radius><length>{length}</length></cylinder></geometry>
          <material>
            <ambient>{rgba}</ambient>
            <diffuse>{rgba}</diffuse>
          </material>
        </visual>"""


def build_rooftop_vertiport(
    model_name: str,
    x: float,
    y: float,
    roof_z: float,
    width_x: float = 13.0,
    depth_y: float = 14.0,
    yaw_deg: float = 0.0,
) -> str:
    """
    Builds a sleek rectangular rooftop UAV Vertiport rotated to exact building `yaw_deg`
    and sized to fit cleanly inside the real building roof with a margin on all 4 sides.
    """
    half_x = width_x / 2.0
    half_y = depth_y / 2.0
    min_dim = min(width_x, depth_y)
    deck_thick = 0.20
    pad_center_z = roof_z + deck_thick / 2.0
    top = deck_thick / 2.0  # local z of deck top surface (+0.10)
    yaw_rad = math.radians(yaw_deg)

    ring_r = round(min_dim * 0.34, 2)
    h_len = round(min_dim * 0.28, 2)
    h_w = round(max(0.35, min_dim * 0.045), 2)
    h_off = round(min_dim * 0.11, 2)
    rail_x = round(half_x - 0.18, 2)
    rail_y = round(half_y - 0.18, 2)
    beacon_x = round(half_x - 0.60, 2)
    beacon_y = round(half_y - 0.60, 2)

    parts = [
        # Sleek dark slate helipad mat sitting flush on the building roof
        _box_visual("deck_concrete", "0 0 0 0 0 0", f"{width_x:.1f} {depth_y:.1f} {deck_thick}", "0.15 0.20 0.28 1"),
        # Yellow FATO outer ring + dark inner cutout circle
        _cyl_visual("fato_ring_yellow", f"0 0 {top + 0.015:.3f} 0 0 0", ring_r, 0.03, "0.96 0.78 0.12 1"),
        _cyl_visual("fato_inner_deck", f"0 0 {top + 0.025:.3f} 0 0 0", round(ring_r - 0.42, 2), 0.03, "0.15 0.20 0.28 1"),
        # Crisp white ICAO 'H' marking (left leg, right leg, crossbar)
        _box_visual("icao_h_left", f"{-h_off} 0 {top + 0.045:.3f} 0 0 0", f"{h_w} {h_len} 0.03", "0.97 0.98 1.0 1"),
        _box_visual("icao_h_right", f"{h_off} 0 {top + 0.045:.3f} 0 0 0", f"{h_w} {h_len} 0.03", "0.97 0.98 1.0 1"),
        _box_visual("icao_h_bar", f"0 0 {top + 0.045:.3f} 0 0 0", f"{h_off * 2:.2f} {h_w} 0.03", "0.97 0.98 1.0 1"),
        # Low perimeter safety curb (yellow hazard border)
        _box_visual("rail_north", f"0 {rail_y} {top + 0.14:.3f} 0 0 0", f"{width_x:.1f} 0.16 0.28", "0.92 0.65 0.10 1"),
        _box_visual("rail_south", f"0 {-rail_y} {top + 0.14:.3f} 0 0 0", f"{width_x:.1f} 0.16 0.28", "0.92 0.65 0.10 1"),
        _box_visual("rail_east", f"{rail_x} 0 {top + 0.14:.3f} 0 0 0", f"0.16 {depth_y:.1f} 0.28", "0.92 0.65 0.10 1"),
        _box_visual("rail_west", f"{-rail_x} 0 {top + 0.14:.3f} 0 0 0", f"0.16 {depth_y:.1f} 0.28", "0.92 0.65 0.10 1"),
        # 4 corner green LED approach beacons
        _cyl_visual("beacon_ne", f"{beacon_x} {beacon_y} {top + 0.22:.3f} 0 0 0", 0.22, 0.44, "0.10 0.95 0.45 1"),
        _cyl_visual("beacon_nw", f"{-beacon_x} {beacon_y} {top + 0.22:.3f} 0 0 0", 0.22, 0.44, "0.10 0.95 0.45 1"),
        _cyl_visual("beacon_se", f"{beacon_x} {-beacon_y} {top + 0.22:.3f} 0 0 0", 0.22, 0.44, "0.10 0.95 0.45 1"),
        _cyl_visual("beacon_sw", f"{-beacon_x} {-beacon_y} {top + 0.22:.3f} 0 0 0", 0.22, 0.44, "0.10 0.95 0.45 1"),
    ]

    visuals_xml = "\n".join(parts)
    return f"""    <model name="{model_name}">
      <static>true</static>
      <pose>{x:.2f} {y:.2f} {pad_center_z:.2f} 0 0 {yaw_rad:.4f}</pose>
      <link name="pad_link">
        <collision name="deck_collision">
          <geometry><box><size>{width_x:.1f} {depth_y:.1f} {deck_thick}</size></box></geometry>
          <surface>
            <friction><ode><mu>1.0</mu><mu2>1.0</mu2></ode></friction>
          </surface>
        </collision>
{visuals_xml}
      </link>
    </model>"""


def build_fixed_wing_riverside_airfield(x: float = -220.0, y: float = 460.0, ground_z: float = 3.5) -> str:
    """
    Builds a wide riverside Fixed-Wing UAV Airfield (280m long x 74m wide) along the East Bank
    of the Han River (between Dragon Bridge and Tran Thi Ly Bridge), aligned North-South (Runway 18/36).
    Top runway surface is at exact z = ground_z.
    """
    slab_thick = 0.6
    slab_center_z = ground_z - slab_thick / 2.0
    top = slab_thick / 2.0  # +0.30 local z

    parts = [
        # Wide green riverside turf foundation (74m wide x 280m long)
        _box_visual("riverside_turf", "0 0 0 0 0 0", f"74 280 {slab_thick}", "0.24 0.46 0.26 1"),
        # Main asphalt runway 18/36 (22m wide x 240m long, shifted left x=-16)
        _box_visual("runway_asphalt", f"-16 0 {top + 0.02:.3f} 0 0 0", "22 240 0.04", "0.14 0.16 0.20 1"),
        # Left & right continuous white runway edge lines
        _box_visual("edge_line_west", f"-26.2 0 {top + 0.045:.3f} 0 0 0", "0.45 236 0.02", "0.96 0.97 1.0 1"),
        _box_visual("edge_line_east", f"-5.8 0 {top + 0.045:.3f} 0 0 0", "0.45 236 0.02", "0.96 0.97 1.0 1"),
        # Taxiway connecting runway center to East apron
        _box_visual("taxiway_main", f"5 0 {top + 0.02:.3f} 0 0 0", "22 14 0.04", "0.18 0.20 0.25 1"),
        _box_visual("taxiway_center_yellow", f"5 0 {top + 0.045:.3f} 0 0 0", "20 0.4 0.02", "0.95 0.78 0.12 1"),
        # Fixed-wing parking Apron (28m x 64m)
        _box_visual("apron_concrete", f"22 0 {top + 0.02:.3f} 0 0 0", "28 64 0.04", "0.34 0.37 0.42 1"),
        # Apron parking bay lines (2 bays for fixed-wing UAVs)
        _box_visual("apron_bay_1", f"22 14 {top + 0.045:.3f} 0 0 0", "16 0.35 0.02", "0.95 0.78 0.12 1"),
        _box_visual("apron_bay_2", f"22 -14 {top + 0.045:.3f} 0 0 0", "16 0.35 0.02", "0.95 0.78 0.12 1"),
        # Hangar building (North-East side of apron)
        _box_visual("hangar_body", f"24 48 {top + 4.0:.3f} 0 0 0", "22 18 8.0", "0.78 0.82 0.86 1"),
        _box_visual("hangar_roof", f"24 48 {top + 8.3:.3f} 0 0 0", "23 19 0.6", "0.18 0.42 0.68 1"),
        _box_visual("hangar_door", f"12.9 48 {top + 3.0:.3f} 0 0 0", "0.3 14 6.0", "0.22 0.26 0.32 1"),
        # Mini ATC / Ground Control Tower (South-East side of apron)
        _box_visual("atc_shaft", f"26 -44 {top + 6.0:.3f} 0 0 0", "6.0 6.0 12.0", "0.86 0.88 0.90 1"),
        _box_visual("atc_cabin_glass", f"26 -44 {top + 13.5:.3f} 0 0 0", "8.2 8.2 3.0", "0.15 0.55 0.82 1"),
        _box_visual("atc_roof", f"26 -44 {top + 15.3:.3f} 0 0 0", "9.0 9.0 0.6", "0.20 0.24 0.30 1"),
        # Windsock mast & orange cone near South threshold
        _cyl_visual("windsock_pole", f"2 -100 {top + 4.0:.3f} 0 0 0", 0.15, 8.0, "0.92 0.94 0.96 1"),
        _cyl_visual("windsock_cone", f"3.2 -100 {top + 7.6:.3f} 0 1.57 0", 0.45, 2.4, "0.98 0.42 0.08 1"),
    ]

    # Dashed white centerline along 240m runway (9 dashes)
    for idx, dy in enumerate(range(-96, 97, 24)):
        parts.append(
            _box_visual(f"center_dash_{idx}", f"-16 {dy} {top + 0.045:.3f} 0 0 0", "0.55 12.0 0.02", "0.96 0.97 1.0 1")
        )

    # Threshold piano-key markings at South (y=-112) and North (y=+112) ends
    for end_name, ey in (("south", -112), ("north", 112)):
        for k, dx in enumerate((-23.0, -19.5, -12.5, -9.0)):
            parts.append(
                _box_visual(
                    f"thresh_{end_name}_{k}",
                    f"{dx:.1f} {ey} {top + 0.045:.3f} 0 0 0",
                    "1.6 10.0 0.02",
                    "0.96 0.97 1.0 1",
                )
            )
        # Green threshold approach lights
        for k, dx in enumerate((-25.0, -20.5, -16.0, -11.5, -7.0)):
            parts.append(
                _cyl_visual(
                    f"light_thresh_{end_name}_{k}",
                    f"{dx:.1f} {ey + (-9 if ey < 0 else 9)} {top + 0.25:.3f} 0 0 0",
                    0.35,
                    0.5,
                    "0.12 0.95 0.40 1",
                )
            )

    # Runway edge lights every 30m along both edges
    for idx, dy in enumerate(range(-105, 106, 30)):
        parts.append(
            _cyl_visual(f"edge_light_w_{idx}", f"-28.2 {dy} {top + 0.25:.3f} 0 0 0", 0.28, 0.5, "0.98 0.85 0.20 1")
        )
        parts.append(
            _cyl_visual(f"edge_light_e_{idx}", f"-3.8 {dy} {top + 0.25:.3f} 0 0 0", 0.28, 0.5, "0.98 0.85 0.20 1")
        )

    visuals_xml = "\n".join(parts)
    return f"""    <!-- Wide Han River East Bank Fixed-Wing UAV Airfield (Runway 18/36, 240m x 22m, z = {ground_z}m) -->
    <model name="fixed_wing_riverside_airfield">
      <static>true</static>
      <pose>{x:.1f} {y:.1f} {slab_center_z:.2f} 0 0 0</pose>
      <link name="airfield_link">
        <collision name="airfield_deck_collision">
          <geometry><box><size>74 280 {slab_thick}</size></box></geometry>
          <surface>
            <friction><ode><mu>1.0</mu><mu2>1.0</mu2></ode></friction>
          </surface>
        </collision>
{visuals_xml}
      </link>
    </model>"""


def generate_sdf() -> str:
    # Exact oriented rectangular rooftops extracted from overview.glb (100% aligned to building yaw,
    # ~2m inset margin on all 4 sides so zero corners ever poke outside a building wall!)
    vertiports = [
        # 1. Central Building 1 (default x500_0 spawn: OBB 15.2x16.1m, yaw=100°, H=16.0m)
        build_rooftop_vertiport("vertiport_rooftop_center_1", 28.73, 91.66, 16.0, width_x=13.0, depth_y=14.0, yaw_deg=100.0),
        # 2. Central Building 2 (OBB 15.2x16.1m, yaw=100°, H=17.1m)
        build_rooftop_vertiport("vertiport_rooftop_center_2", 81.01, 55.12, 17.1, width_x=13.0, depth_y=14.0, yaw_deg=100.0),
        # 3. Central Building 3 (OBB 13.3x17.1m, yaw=95°, H=14.7m)
        build_rooftop_vertiport("vertiport_rooftop_center_3", 77.77, 102.30, 14.7, width_x=11.0, depth_y=14.5, yaw_deg=95.0),
        # 4. Central Building 4 (OBB 18.5x14.3m, yaw=5°, H=19.5m)
        build_rooftop_vertiport("vertiport_rooftop_center_4", 210.93, 16.51, 19.5, width_x=15.5, depth_y=12.0, yaw_deg=5.0),
        # 5. North-West Tallest Tower (OBB 40.6x32.4m, yaw=175°, H=114.3m)
        build_rooftop_vertiport("vertiport_rooftop_admin_tower", -886.11, 1393.94, 114.3, width_x=32.0, depth_y=26.0, yaw_deg=175.0),
        # 6. East Bank Skyscraper (OBB 21.1x60.5m, yaw=105°, H=107.4m)
        build_rooftop_vertiport("vertiport_rooftop_east_tower", 538.49, 810.67, 107.4, width_x=17.5, depth_y=26.0, yaw_deg=105.0),
        # 7. Dragon Bridge West High-Rise (OBB 22.0x14.4m, yaw=80°, H=105.6m)
        build_rooftop_vertiport("vertiport_rooftop_dragon_west", -975.59, 838.07, 105.6, width_x=18.0, depth_y=11.8, yaw_deg=80.0),
    ]
    airfield = build_fixed_wing_riverside_airfield(x=-220.0, y=460.0, ground_z=3.5)

    sdf = f"""<?xml version="1.0" encoding="UTF-8"?>
<!--
  Khối 2 — Gazebo Sim 3D World (danang_city_uav_world.sdf)
  Generated by generate_danang_world.py.
  - Real 40 km² Da Nang 3D HD map (overview.glb shared with Khối 4)
  - 5 detailed rooftop Vertiports on real Da Nang high-rise rooftops
  - 1 wide Han River East Bank Fixed-Wing UAV Airfield (Runway 18/36, 240m x 22m)
  - Exact WGS84 origin: 16.054 N, 108.2305 E
-->
<sdf version="1.9">
  <world name="danang_city_uav_world">
    <physics type="ode">
      <max_step_size>0.004</max_step_size>
      <real_time_factor>1.0</real_time_factor>
      <real_time_update_rate>250</real_time_update_rate>
    </physics>

    <!-- Required PX4 SITL + Gazebo Garden/Harmonic system plugins -->
    <plugin name="gz::sim::systems::Physics" filename="gz-sim-physics-system"/>
    <plugin name="gz::sim::systems::UserCommands" filename="gz-sim-user-commands-system"/>
    <plugin name="gz::sim::systems::SceneBroadcaster" filename="gz-sim-scene-broadcaster-system"/>
    <plugin name="gz::sim::systems::Contact" filename="gz-sim-contact-system"/>
    <plugin name="gz::sim::systems::Imu" filename="gz-sim-imu-system"/>
    <plugin name="gz::sim::systems::AirPressure" filename="gz-sim-air-pressure-system"/>
    <plugin name="gz::sim::systems::ApplyLinkWrench" filename="gz-sim-apply-link-wrench-system"/>
    <plugin name="gz::sim::systems::NavSat" filename="gz-sim-navsat-system"/>
    <plugin name="gz::sim::systems::Sensors" filename="gz-sim-sensors-system">
      <render_engine>ogre2</render_engine>
    </plugin>

    <!-- Pre-positioned GUI camera looking directly at x500_0 on the central rooftop Vertiport -->
    <gui fullscreen="false">
      <plugin filename="MinimalScene" name="3D View">
        <gz-gui>
          <title>3D View</title>
          <property type="bool" key="showTitleBar">false</property>
          <property type="string" key="state">docked</property>
        </gz-gui>
        <engine>ogre2</engine>
        <scene>scene</scene>
        <ambient_light>0.65 0.68 0.72 1</ambient_light>
        <background_color>0.68 0.84 0.96 1</background_color>
        <camera_pose>14 76 28 0 0.48 0.785</camera_pose>
        <camera_clip>
          <near>0.25</near>
          <far>25000</far>
        </camera_clip>
      </plugin>
      <plugin filename="GzSceneManager" name="Scene Manager">
        <gz-gui>
          <property key="resizable" type="bool">false</property>
          <property key="width" type="double">5</property>
          <property key="height" type="double">5</property>
          <property key="state" type="string">floating</property>
          <property key="showTitleBar" type="bool">false</property>
        </gz-gui>
      </plugin>
      <plugin filename="InteractiveViewControl" name="Interactive view control">
        <gz-gui>
          <property key="resizable" type="bool">false</property>
          <property key="width" type="double">5</property>
          <property key="height" type="double">5</property>
          <property key="state" type="string">floating</property>
          <property key="showTitleBar" type="bool">false</property>
        </gz-gui>
      </plugin>
      <plugin filename="CameraTracking" name="Camera Tracking">
        <gz-gui>
          <property key="resizable" type="bool">false</property>
          <property key="width" type="double">5</property>
          <property key="height" type="double">5</property>
          <property key="state" type="string">floating</property>
          <property key="showTitleBar" type="bool">false</property>
        </gz-gui>
      </plugin>
      <plugin filename="WorldControl" name="World control">
        <gz-gui>
          <title>World control</title>
          <property type="bool" key="showTitleBar">false</property>
          <property type="bool" key="resizable">false</property>
          <property type="double" key="height">72</property>
          <property type="double" key="width">121</property>
          <property type="double" key="z">1</property>
          <property type="string" key="state">floating</property>
          <anchors target="3D View">
            <line own="left" target="left"/>
            <line own="bottom" target="bottom"/>
          </anchors>
        </gz-gui>
        <play_pause>true</play_pause>
        <step>true</step>
        <start_paused>false</start_paused>
      </plugin>
      <plugin filename="EntityTree" name="Entity tree"/>
    </gui>

    <gravity>0 0 -9.8</gravity>
    <magnetic_field>6e-06 2.3e-05 -4.2e-05</magnetic_field>
    <atmosphere type="adiabatic"/>

    <scene>
      <grid>false</grid>
      <ambient>0.65 0.68 0.72 1</ambient>
      <background>0.68 0.84 0.96 1</background>
      <shadows>false</shadows>
    </scene>

    <!-- Exact WGS84 origin matching utm-3d/public/models/danang_map/manifest.json -->
    <spherical_coordinates>
      <surface_model>EARTH_WGS84</surface_model>
      <world_frame_orientation>ENU</world_frame_orientation>
      <latitude_deg>16.054</latitude_deg>
      <longitude_deg>108.2305</longitude_deg>
      <elevation>0.0</elevation>
      <heading_deg>0</heading_deg>
    </spherical_coordinates>

    <light type="directional" name="sun">
      <cast_shadows>false</cast_shadows>
      <pose>0 0 800 0 0 0</pose>
      <diffuse>0.95 0.95 0.95 1</diffuse>
      <specular>0.25 0.25 0.25 1</specular>
      <direction>-0.4 0.3 -0.85</direction>
    </light>

    <!-- Fast flat ground plane (collision at z=0, soft urban matte visual at z=-0.15 so
         satellite-textured overview.glb shows on top while missing tiles never look blinding white) -->
    <model name="city_ground_collision">
      <static>true</static>
      <pose>0 0 -0.5 0 0 0</pose>
      <link name="link">
        <collision name="col">
          <geometry><box><size>12000 12000 1</size></box></geometry>
          <surface>
            <friction><ode><mu>1.0</mu><mu2>1.0</mu2></ode></friction>
          </surface>
        </collision>
        <visual name="ground_backdrop">
          <pose>0 0 -0.15 0 0 0</pose>
          <geometry><box><size>12000 12000 1</size></box></geometry>
          <material>
            <ambient>0.36 0.39 0.37 1</ambient>
            <diffuse>0.40 0.43 0.41 1</diffuse>
          </material>
        </visual>
      </link>
    </model>

    <!-- === 7 DETAILED ROOFTOP VERTIPORTS === -->
{chr(10).join(vertiports)}

    <!-- Real 40 km² Da Nang 3D City Mesh (shared with Khối 4 utm-3d)
         Rotate +90° around X (roll = +pi/2) to convert glTF Y-up to Gazebo Z-up ENU -->
    <model name="danang_40km2_hd_map">
      <static>true</static>
      <pose>0 0 0 1.5707963 0 0</pose>
      <link name="map_link">
        <visual name="danang_mesh_visual">
          <geometry>
            <mesh>
              <uri>file:///mnt/d/NCKH/UTM/utm-3d/public/models/danang_map/overview.glb</uri>
              <scale>1 1 1</scale>
            </mesh>
          </geometry>
        </visual>
      </link>
    </model>
  </world>
</sdf>
"""
    # Validate XML well-formedness
    ET.fromstring(sdf)
    return sdf


def main() -> None:
    out_path = Path(__file__).resolve().parent / "danang_city_uav_world.sdf"
    sdf_text = generate_sdf()
    out_path.write_text(sdf_text, encoding="utf-8")
    print(f"Generated valid SDF ({len(sdf_text):,} bytes) -> {out_path}")


if __name__ == "__main__":
    main()
