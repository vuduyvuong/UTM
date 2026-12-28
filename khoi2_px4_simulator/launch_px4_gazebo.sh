#!/usr/bin/env bash
# ==============================================================================
# KHỐI 2 — LAUNCH REAL PX4 SITL + GAZEBO DA NANG WORLD + UTM BRIDGE (:8001)
#
# Usage inside Ubuntu WSL2:
#   bash /mnt/d/NCKH/UTM/utm-simulation/khoi2_px4_simulator/launch_px4_gazebo.sh                # 0 UAV idle (RAM-saving, auto-spawn on approved flight plan!)
#   NUM_UAVS=1 bash /mnt/d/NCKH/UTM/utm-simulation/khoi2_px4_simulator/launch_px4_gazebo.sh     # Pre-spawn 1 UAV
#   NUM_UAVS=2 bash /mnt/d/NCKH/UTM/utm-simulation/khoi2_px4_simulator/launch_px4_gazebo.sh     # Pre-spawn 2 UAVs
# ==============================================================================
set -euo pipefail

NUM_UAVS="${NUM_UAVS:-0}"
HEADLESS="${HEADLESS:-0}"
SPAWN_SITE="${SPAWN_SITE:-vertiport}"
UAV_MODEL="${UAV_MODEL:-gz_x500}"
PX4_DIR="${PX4_DIR:-$HOME/PX4-Autopilot}"
SIM_REPO="/mnt/d/NCKH/UTM/utm-simulation"
WORLD_NAME="danang_city_uav_world"

# Resolve spawn pose (x,y,z,roll,pitch,yaw) by site
case "$SPAWN_SITE" in
  rooftop_admin) BASE_POSE="-886.1,1393.9,114.9,0,0,0" ;;
  rooftop_west)  BASE_POSE="-975.5,838.0,105.9,0,0,0" ;;
  rooftop_north) BASE_POSE="249.1,1204.0,96.4,0,0,0" ;;
  *)             BASE_POSE="28.7,91.7,16.4,0,0,0" ;;
esac

export LIBGL_ALWAYS_SOFTWARE=1
export QT_X11_NO_MITSHM=1
export GALLIUM_DRIVER=llvmpipe
export GZ_SIM_RESOURCE_PATH="$PX4_DIR/Tools/simulation/gz/models:$PX4_DIR/Tools/simulation/gz/worlds:${GZ_SIM_RESOURCE_PATH:-}"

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

# 2. Start Khối 2 FastAPI Bridge in live PX4 Gazebo mode on :8001 (with auto-spawn enabled)
PX4_AUTO_SPAWN="${PX4_AUTO_SPAWN:-1}"
PX4_MAX_AUTO_SPAWN="${PX4_MAX_AUTO_SPAWN:-10}"
echo "[1/2] Khởi chạy Khối 2 Bridge (:8001) với KHOI2_SIM_BACKEND=px4_gazebo (UDP: ${PORTS}, AUTO_SPAWN=${PX4_AUTO_SPAWN}, MAX=${PX4_MAX_AUTO_SPAWN})..."
(
  cd "$SIM_REPO"
  KHOI2_SIM_BACKEND=px4_gazebo \
  PX4_MAVLINK_PORTS="$PORTS" \
  PX4_AUTO_SPAWN="$PX4_AUTO_SPAWN" \
  PX4_MAX_AUTO_SPAWN="$PX4_MAX_AUTO_SPAWN" \
  PX4_DIR="$PX4_DIR" \
  python3 -m uvicorn khoi2_px4_simulator.main:app --host 0.0.0.0 --port 8001
) &
PIDS+=($!)
sleep 2

# 3. Launch Gazebo Da Nang world (0 idle UAVs by default -> auto-spawns only on approved flight plan!)
echo "[2/2] Khởi chạy Gazebo (${WORLD_NAME}) với NUM_UAVS=${NUM_UAVS} (chế độ tiết kiệm RAM, tự sinh UAV khi duyệt bay)..."
cd "$PX4_DIR"

if [ "$NUM_UAVS" -eq 0 ]; then
  if [ "$HEADLESS" = "1" ]; then
    gz sim -r -s "$PX4_DIR/Tools/simulation/gz/worlds/${WORLD_NAME}.sdf"
  else
    gz sim -r "$PX4_DIR/Tools/simulation/gz/worlds/${WORLD_NAME}.sdf"
  fi
elif [ "$NUM_UAVS" -eq 1 ]; then
  if [ "$HEADLESS" = "1" ]; then
    HEADLESS=1 PX4_GZ_WORLD="$WORLD_NAME" PX4_GZ_MODEL_POSE="$BASE_POSE" \
      make px4_sitl "$UAV_MODEL"
  else
    PX4_GZ_WORLD="$WORLD_NAME" PX4_GZ_MODEL_POSE="$BASE_POSE" \
      make px4_sitl "$UAV_MODEL"
  fi
else
  # Multi-UAV: spawn each x500_i squarely on its own real Da Nang rooftop Vertiport
  ROOFTOP_POSES=(
    "28.73,91.66,16.4,0,0,0"
    "81.01,55.12,17.5,0,0,0"
    "77.77,102.30,15.1,0,0,0"
    "210.93,16.51,19.9,0,0,0"
  )
  for ((i=0; i<NUM_UAVS; i++)); do
    pose="${ROOFTOP_POSES[$((i % ${#ROOFTOP_POSES[@]}))]}"
    echo "  -> Spawning x500_${i} at rooftop pose (${pose}) on MAVLink UDP $((14540 + i))"
    if [ "$i" -eq 0 ]; then
      if [ "$HEADLESS" = "1" ]; then
        HEADLESS=1 PX4_SYS_AUTOSTART=4001 PX4_SIM_MODEL=gz_x500 \
          PX4_GZ_WORLD="$WORLD_NAME" PX4_GZ_MODEL_POSE="$pose" \
          "$PX4_DIR/build/px4_sitl_default/bin/px4" -i 0 -d &
      else
        PX4_SYS_AUTOSTART=4001 PX4_SIM_MODEL=gz_x500 \
          PX4_GZ_WORLD="$WORLD_NAME" PX4_GZ_MODEL_POSE="$pose" \
          "$PX4_DIR/build/px4_sitl_default/bin/px4" -i 0 -d &
      fi
      PIDS+=($!)
      sleep 10
    else
      PX4_GZ_STANDALONE=1 PX4_SYS_AUTOSTART=4001 PX4_SIM_MODEL=gz_x500 \
        PX4_GZ_WORLD="$WORLD_NAME" PX4_GZ_MODEL_POSE="$pose" \
        "$PX4_DIR/build/px4_sitl_default/bin/px4" -i "$i" -d &
      PIDS+=($!)
      sleep 4
    fi
  done
  wait
fi
