#!/usr/bin/env bash
# ==============================================================================
# KHỐI 2 — LAUNCH REAL PX4 SITL + GAZEBO DA NANG WORLD + UTM BRIDGE (:8001)
#
# Usage inside Ubuntu WSL2:
#   bash /mnt/d/NCKH/UTM/utm-simulation/khoi2_px4_simulator/launch_px4_gazebo.sh
#   NUM_UAVS=2 bash /mnt/d/NCKH/UTM/utm-simulation/khoi2_px4_simulator/launch_px4_gazebo.sh
#   SPAWN_SITE=runway UAV_MODEL=gz_standard_vtol bash /mnt/d/NCKH/UTM/utm-simulation/khoi2_px4_simulator/launch_px4_gazebo.sh
#   SPAWN_SITE=rooftop_admin bash /mnt/d/NCKH/UTM/utm-simulation/khoi2_px4_simulator/launch_px4_gazebo.sh
# ==============================================================================
set -euo pipefail

NUM_UAVS="${NUM_UAVS:-1}"
HEADLESS="${HEADLESS:-0}"
SPAWN_SITE="${SPAWN_SITE:-vertiport}"
UAV_MODEL="${UAV_MODEL:-gz_x500}"
PX4_DIR="${PX4_DIR:-$HOME/PX4-Autopilot}"
SIM_REPO="/mnt/d/NCKH/UTM/utm-simulation"
WORLD_NAME="danang_city_uav_world"

# Resolve spawn pose (x,y,z,roll,pitch,yaw) by site
case "$SPAWN_SITE" in
  runway)        BASE_POSE="-236,355,3.8,0,0,1.5708" ;;
  rooftop_admin) BASE_POSE="-886.1,1393.9,114.7,0,0,0" ;;
  rooftop_east)  BASE_POSE="574.9,819.1,107.7,0,0,0" ;;
  rooftop_west)  BASE_POSE="-975.5,838.0,105.9,0,0,0" ;;
  rooftop_north) BASE_POSE="249.1,1204.0,96.3,0,0,0" ;;
  *)             BASE_POSE="0,0,15.2,0,0,0" ;;
esac

export LIBGL_ALWAYS_SOFTWARE=1
export QT_X11_NO_MITSHM=1
export GALLIUM_DRIVER=llvmpipe

echo "================================================================"
echo " [KHỐI 2] PX4 SITL + Gazebo Da Nang World (${NUM_UAVS} UAV) -> :8001"
echo "================================================================"

if [ ! -x "$PX4_DIR/build/px4_sitl_default/bin/px4" ]; then
  echo "[ERROR] Chưa build PX4 SITL tại $PX4_DIR/build/px4_sitl_default/bin/px4"
  exit 1
fi

# 1. Sync latest Da Nang SDF world into PX4 Gazebo worlds folder
cp "$SIM_REPO/khoi2_px4_simulator/gazebo_world/${WORLD_NAME}.sdf" \
   "$PX4_DIR/Tools/simulation/gz/worlds/${WORLD_NAME}.sdf"

# Build port list (14540, 14541, ...)
PORTS=""
for ((i=0; i<NUM_UAVS; i++)); do
  p=$((14540 + i))
  if [ -z "$PORTS" ]; then PORTS="$p"; else PORTS="${PORTS},${p}"; fi
done

PIDS=()
cleanup() {
  echo ""
  echo "[STOP] Đang tắt PX4 SITL, Gazebo và Backend Khối 2..."
  for pid in "${PIDS[@]}"; do
    kill "$pid" 2>/dev/null || true
  done
  pkill -f "gz sim" 2>/dev/null || true
  pkill -f "bin/px4" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

# 2. Start Khối 2 FastAPI Bridge in live PX4 Gazebo mode on :8001
echo "[1/2] Khởi chạy Khối 2 Bridge (:8001) với KHOI2_SIM_BACKEND=px4_gazebo (UDP: ${PORTS})..."
(
  cd "$SIM_REPO"
  KHOI2_SIM_BACKEND=px4_gazebo \
  PX4_MAVLINK_PORTS="$PORTS" \
  python3 -m uvicorn khoi2_px4_simulator.main:app --host 0.0.0.0 --port 8001
) &
PIDS+=($!)
sleep 2

# 3. Launch PX4 SITL + Gazebo Da Nang world
echo "[2/2] Khởi chạy ${NUM_UAVS} UAV (${UAV_MODEL}) tại '${SPAWN_SITE}' (${BASE_POSE}) trong Gazebo (${WORLD_NAME})..."
cd "$PX4_DIR"

if [ "$NUM_UAVS" -eq 1 ]; then
  if [ "$HEADLESS" = "1" ]; then
    HEADLESS=1 PX4_GZ_WORLD="$WORLD_NAME" PX4_GZ_MODEL_POSE="$BASE_POSE" \
      make px4_sitl "$UAV_MODEL"
  else
    PX4_GZ_WORLD="$WORLD_NAME" PX4_GZ_MODEL_POSE="$BASE_POSE" \
      make px4_sitl "$UAV_MODEL"
  fi
else
  # Multi-UAV: launch instance 0 first (starts Gazebo server/GUI), then instances 1..N-1
  for ((i=0; i<NUM_UAVS; i++)); do
    y_offset=$(( (i - 1) * 4 ))
    echo "  -> Spawning x500_${i} at pose (0, ${y_offset}, 15.2) on MAVLink UDP $((14540 + i))"
    if [ "$i" -eq 0 ]; then
      if [ "$HEADLESS" = "1" ]; then
        HEADLESS=1 PX4_SYS_AUTOSTART=4001 PX4_SIM_MODEL=gz_x500 \
          PX4_GZ_WORLD="$WORLD_NAME" PX4_GZ_MODEL_POSE="0,${y_offset},15.2,0,0,0" \
          "$PX4_DIR/build/px4_sitl_default/bin/px4" -i 0 &
      else
        PX4_SYS_AUTOSTART=4001 PX4_SIM_MODEL=gz_x500 \
          PX4_GZ_WORLD="$WORLD_NAME" PX4_GZ_MODEL_POSE="0,${y_offset},15.2,0,0,0" \
          "$PX4_DIR/build/px4_sitl_default/bin/px4" -i 0 &
      fi
      PIDS+=($!)
      sleep 8
    else
      PX4_GZ_STANDALONE=1 PX4_SYS_AUTOSTART=4001 PX4_SIM_MODEL=gz_x500 \
        PX4_GZ_WORLD="$WORLD_NAME" PX4_GZ_MODEL_POSE="0,${y_offset},15.2,0,0,0" \
        "$PX4_DIR/build/px4_sitl_default/bin/px4" -i "$i" &
      PIDS+=($!)
      sleep 3
    fi
  done
  wait
fi
