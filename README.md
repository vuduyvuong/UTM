# Khối 5 — Module Xử lý Xung đột Chiến thuật Độc lập (`utm-tactical`, Port 8002)

Service **FastAPI** độc lập đảm nhiệm **Phát hiện xung đột 3D thời gian thực, Sinh & Kiểm định phương án né tránh chiến thuật bằng thuật toán thuần (Giai đoạn 1)**, **Bộ Benchmark Chuẩn + Stress-Test (14 kịch bản)** và **Khung môi trường Safe-RL chuẩn Gymnasium (Giai đoạn 2)**.

## 1. Vị trí trong kiến trúc hệ thống UTM

```text
Khối 1 (:8080) ──► Kế hoạch bay 4D, Geozone, SafetyConfig ◄── monitoring.decision
Khối 2 (:8001) ──► Telemetry 10Hz (PX4/SITL) ◄─── POST /api/commands (CHANGE_ALT/HDG/SPD/COMPOUND)
                        │                                    ▲
                        ▼                                    │ (LIVE: dispatch_mode=http)
Khối 4 (:8000 / :3000) — Giám sát 3D (Nhật Anh)              │
                        │  POST /api/tactical/feed?solver=...│
                        │  POST /api/tactical/sessions/{id}/approve
                        ▼                                    │
Khối 5 (:8002) — Tactical Deconfliction Engine (Vương) ──────┘
  ├── ConflictDetector: 3D Cylindrical CPA (giao khoảng LoS) + Dự báo xâm nhập NFZ 3D
  ├── Deterministic Solvers (Giai đoạn 1):
  │     ├── rule_based        (Quy tắc nhường đường hàng không ICAO/FAA Right-of-Way)
  │     ├── velocity_obstacle (Hình học 3D Velocity Obstacle tối thiểu độ lệch vận tốc)
  │     ├── hybrid            (Kết hợp 3D-VO + Rule-Based, lọc trùng, xếp hạng minh bạch)
  │     └── KinematicStateTracker (`_smoothed` cho telemetry nhiễu/trễ)
  ├── SafetyShield: Kiểm định độc lập 7 ràng buộc cứng (tái dùng làm lớp chắn Safe-RL)
  ├── Benchmark Suite: 8 kịch bản chuẩn (S01–S08) + 6 kịch bản Stress-Test (S09–S14)
  └── Safe-RL Foundation (`rl/`): `TacticalDeconflictionEnv` (Gymnasium) + `RLPolicySolver`
```

## 2. Cài đặt & Khởi chạy

```powershell
# Tại thư mục D:\NCKH\UTM\utm-tactical
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt

# Khởi chạy service Khối 5 trên cổng 8002 (chế độ liên kết trực tiếp sang Khối 2 :8001)
$env:TACTICAL_EXECUTION_MODE = "http"
$env:TACTICAL_KHOI2_COMMANDS_URL = "http://127.0.0.1:8001/api/commands"
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8002 --reload
```

- **Healthcheck:** `http://127.0.0.1:8002/api/tactical/health`
- **Swagger Docs:** `http://127.0.0.1:8002/docs`
- **Danh sách thuật toán:** `http://127.0.0.1:8002/api/tactical/algorithms`

## 3. Chạy Kiểm thử & Benchmark (14 kịch bản)

```powershell
# 1. Chạy toàn bộ unit & integration tests (API, Detector, Solvers, SafetyShield, Benchmark, Safe-RL)
.\.venv\Scripts\python.exe -m pytest tests/ -v

# 2. Chạy đầy đủ 14 kịch bản (8 Chuẩn S01–S08 + 6 Stress-Test S09–S14)
.\.venv\Scripts\python.exe -m benchmark.run_benchmark --suite all

# Hoặc chạy riêng nhóm chuẩn / stress-test
.\.venv\Scripts\python.exe -m benchmark.run_benchmark --suite standard
.\.venv\Scripts\python.exe -m benchmark.run_benchmark --suite stress
```

Kết quả benchmark được xuất tự động vào `benchmark_results/`:
- `benchmark_summary.json`
- `benchmark_summary.csv`
- `benchmark_report.md`

## 4. Khung Học tăng cường Safe-RL (Giai đoạn 2)

Tài liệu thiết kế đầy đủ phục vụ trao đổi với giảng viên hướng dẫn: `docs/SAFE_RL_DESIGN_PROPOSAL.md`.

```powershell
# Cài thêm thư viện huấn luyện RL (Gymnasium + Stable-Baselines3 + PyTorch)
.\.venv\Scripts\python.exe -m pip install -r requirements-rl.txt
```

Các thành phần đã sẵn sàng:
1. `rl/env.py` — `TacticalDeconflictionEnv`: môi trường chuẩn `gymnasium.Env` bọc `ClosedLoopTacticalSim`, hỗ trợ action liên tục (`Box[-1,1]^3`) hoặc rời rạc (`Discrete(9)`), reward phân tách 9 thành phần và tích hợp `SafetyShield`.
2. `rl/observation.py` — `extract_ego_observation()`: vector quan sát 52 chiều chuẩn hóa dùng chung cho huấn luyện và suy luận thực tế (zero training-serving skew).
3. `rl/scenario_generator.py` — `generate_random_tactical_scenario()`: sinh kịch bản ngẫu nhiên theo 3 mức curriculum (`easy` / `medium` / `hard`).
4. `app/core/solvers/rl_policy_solver.py` — `RLPolicySolver(ITacticalSolver)`: cắm trực tiếp mô hình PPO/SAC/MAPPO vào `SOLVER_REGISTRY` có lớp chắn cứng `SafetyShield` và so sánh thẳng với 3 thuật toán thuần trên cùng 14 kịch bản benchmark.
