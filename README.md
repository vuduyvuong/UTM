# Khối 5 — Tactical Deconfliction Engine (`utm-tactical`, Port `8002`)

Service **FastAPI** độc lập đảm nhiệm **Phát hiện xung đột 3D thời gian thực**, **Sinh & Kiểm định phương án né tránh chiến thuật bằng thuật toán thuần (Giai đoạn 1)**, **Trang giám sát độc lập `/monitor`**, **Bộ Benchmark 14 kịch bản** và **Khung Học tăng cường Safe-RL (Giai đoạn 2)**.

---

## 1. Kiến trúc 5 service trong hệ thống UTM

```text
Khối 1 (:8080) ──► Kế hoạch bay 4D, Geozone, SafetyConfig ◄── monitoring.decision
Khối 2 (:8001) ──► Telemetry 10Hz (PX4/SITL) ◄─── POST /api/commands (CHANGE_ALT/HDG/SPD/COMPOUND/RESUME_MISSION)
                        │                                    ▲
                        ▼                                    │ (LIVE: dispatch_mode=http)
Khối 4 (:8000 / :3000) — Giám sát 3D                         │
                        │  POST /api/tactical/feed?solver=...│
                        │  POST /api/tactical/sessions/{id}/approve
                        ▼                                    │
Khối 5 (:8002) — Tactical Deconfliction Engine ──────────────┘
  ├── Web UI độc lập:  GET /monitor  +  WebSocket /api/tactical/ws
  ├── ConflictDetector: 3D Cylindrical CPA + Dự báo xâm nhập NFZ 3D
  ├── Deterministic Solvers:
  │     ├── rule_based        (Quy tắc nhường đường ICAO/FAA)
  │     ├── velocity_obstacle (3D Velocity Obstacle tối ưu cho 12+ UAV, P95 < 20ms)
  │     ├── hybrid            (Kết hợp 3D-VO + Rule-Based, lọc trùng, xếp hạng minh bạch)
  │     └── KinematicStateTracker (`*_smoothed` lọc nhiễu/trễ telemetry)
  ├── SafetyShield: Kiểm định độc lập 7 ràng buộc cứng (tái dùng làm lớp chắn Safe-RL)
  ├── Auto Resume: Tự động gửi RESUME_MISSION khi trạng thái về VERIFIED ở chế độ LIVE
  ├── Benchmark Suite: 8 kịch bản chuẩn (S01–S08) + 6 Stress-Test (S09–S14)
  └── Safe-RL Foundation (`rl/`): TacticalDeconflictionEnv (Gymnasium) + RLPolicySolver
```

### Bảng cổng & URL truy cập

| Khối | Service | Cổng | URL |
|---|---|---:|---|
| Khối 1 | SkyPermit — Quản lý UAV & Kế hoạch bay (`utm-ops-mvp`, nhánh `main`) | `8080` | `http://127.0.0.1:8080` |
| Khối 2 | PX4 / SITL 3D Simulator (`utm-simulation`, nhánh `simulation`) | `8001` | `http://127.0.0.1:8001` |
| Khối 4 | Backend Relay & Handoff (`utm-3d`, nhánh `3D`) | `8000` | `http://127.0.0.1:8000/docs` |
| Khối 4 | Frontend Giám sát 3D (`utm-3d`, nhánh `3D`) | `3000` | `http://127.0.0.1:3000` |
| **Khối 5** | **Tactical Engine API & Monitor UI (`utm-tactical`, nhánh `tactical`)** | **`8002`** | **`http://127.0.0.1:8002/monitor`** (`Swagger: /docs`) |

---

## 2. Yêu cầu môi trường & Cấu trúc thư mục

- **Python** `3.11+` (cho Khối 2, Khối 4 Backend, Khối 5)
- **Java** `21` (cho Khối 1 Spring Boot — chỉ cần khi chạy full-stack)
- **Node.js** `20+` & `npm` (cho Khối 4 Frontend — chỉ cần khi chạy full-stack)

Nếu chạy **full-stack cả 5 service**, đặt 4 thư mục cùng cấp trong 1 thư mục gốc (ví dụ `D:\NCKH\UTM\`):

```text
D:\NCKH\UTM\
├── utm-ops-mvp\      (nhánh main)
├── utm-simulation\   (nhánh simulation)
├── utm-3d\           (nhánh 3D)
└── utm-tactical\     (nhánh tactical)
```

---

## 3. Cài đặt & Khởi chạy

### Cách A — Chỉ chạy riêng Khối 5 (`:8002`)

```powershell
cd D:\NCKH\UTM\utm-tactical

# 1. Tạo môi trường ảo và cài thư viện
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt

# 2. Chạy server Khối 5 (mặc định nối lệnh sang Khối 2 ở :8001)
$env:TACTICAL_EXECUTION_MODE = "http"
$env:TACTICAL_KHOI2_COMMANDS_URL = "http://127.0.0.1:8001/api/commands"
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8002 --reload
```

Sau khi chạy, mở trình duyệt kiểm tra:
- Trang giám sát độc lập: `http://127.0.0.1:8002/monitor`
- Healthcheck JSON: `http://127.0.0.1:8002/api/tactical/health`
- API Swagger Docs: `http://127.0.0.1:8002/docs`

### Cách B — Chạy toàn bộ 5 service bằng 1 lệnh (`start_all.ps1`)

Chuẩn bị lần đầu (chỉ cần làm 1 lần):
1. Trong `utm-simulation`: tạo venv dùng chung cho Python:
   ```powershell
   cd D:\NCKH\UTM\utm-simulation
   python -m venv .venv
   .\.venv\Scripts\pip install -r requirements.txt
   .\.venv\Scripts\pip install -r ..\utm-tactical\requirements-dev.txt
   ```
2. Trong `utm-3d`: cài package frontend:
   ```powershell
   cd D:\NCKH\UTM\utm-3d
   npm install
   ```
3. Trong `utm-ops-mvp`: đảm bảo có file `application-local.properties` chứa `utm.integration.monitoring-token=<chuoi-bi-mat-toi-thieu-16-ky-tu>`. Script `start_all.ps1` sẽ tự đọc và đồng bộ token này cho cả Khối 1 (`:8080`) và Khối 4 (`:8000`).

Khởi chạy / quản lý cả 5 cổng bằng 1 lệnh:

```powershell
cd D:\NCKH\UTM\utm-tactical\scripts

.\start_all.ps1            # Bật đủ 5 service (bỏ qua cổng đã chạy)
.\start_all.ps1 -Status    # Xem trạng thái 5 cổng
.\start_all.ps1 -Restart   # Tắt rồi bật lại toàn bộ
.\start_all.ps1 -Stop      # Tắt sạch cả 5 service
.\start_all.ps1 -Rebuild   # Ép build lại file JAR Khối 1 trước khi bật
```

Log của từng service được lưu tại `D:\NCKH\UTM\logs\*.log`.

---

## 4. Hướng dẫn chạy Test & Benchmark

### 4.1. Unit & Integration Tests Khối 5 (30 test cases)

```powershell
cd D:\NCKH\UTM\utm-tactical
.\.venv\Scripts\python.exe -m pytest tests/ -v
```

> **Mẹo trên Windows:** Nếu gặp lỗi quyền ghi thư mục `Temp`, thêm cờ `--basetemp .\.pytest_tmp`.

Các nhóm test bao phủ:
- `test_api_and_lifecycle.py`: API `/feed`, `/approve`, `/reject`, `/report`, `/monitor`, WebSocket, auto `RESUME_MISSION`.
- `test_detector_and_solvers.py`: 3D CPA, dự báo NFZ, climbing `SPEED_CHANGE`, 3 thuật toán thuần (`rule_based`, `velocity_obstacle`, `hybrid`).
- `test_safety_shield.py`: 7 ràng buộc cứng `SafetyShield`.
- `test_benchmark_and_rl.py`: Bộ benchmark + môi trường Safe-RL Gymnasium.

### 4.2. Chạy bộ Benchmark 14 kịch bản (S01–S14)

```powershell
cd D:\NCKH\UTM\utm-tactical

# Chạy đầy đủ 14 kịch bản (8 Chuẩn S01–S08 + 6 Stress-Test S09–S14)
.\.venv\Scripts\python.exe -m benchmark.run_benchmark --suite all

# Hoặc chạy riêng từng nhóm
.\.venv\Scripts\python.exe -m benchmark.run_benchmark --suite standard
.\.venv\Scripts\python.exe -m benchmark.run_benchmark --suite stress
```

Kết quả được tự động xuất ra `benchmark_results/`:
- `benchmark_summary.json`
- `benchmark_summary.csv`
- `benchmark_report.md`

### 4.3. Lệnh kiểm thử nhanh cho các khối liên quan

| Khối | Thư mục | Lệnh test |
|---|---|---|
| Khối 1 | `utm-ops-mvp` | `.\mvnw.cmd test` |
| Khối 2 | `utm-simulation` | `.\.venv\Scripts\python.exe -m pytest backend/tests -q` |
| Khối 4 Backend | `utm-3d` | `..\utm-simulation\.venv\Scripts\python.exe -m pytest backend/tests -q` |
| Khối 4 Frontend | `utm-3d` | `npx vitest run` và `npm run build` |

---

## 5. Kịch bản kiểm thử trực quan (Demo End-to-End 4 khối)

1. Chạy `.\scripts\start_all.ps1` và kiểm tra cả 5 cổng đều `[ DANG CHAY ]`.
2. Mở **Khối 1** (`http://127.0.0.1:8080`):
   - Đăng nhập **Operator** → tạo UAV & nộp 2 kế hoạch bay cắt nhau.
   - Đăng nhập **Manager** → duyệt UAV (cấp UVIN).
   - Đăng nhập **Admin** → duyệt 2 kế hoạch bay.
3. Mở **Khối 2** (`http://127.0.0.1:8001`) → bấm **Đồng bộ UAV** để nạp kế hoạch bay và cho 2 UAV cất cánh.
4. Mở **Khối 4 3D** (`http://127.0.0.1:3000`) → chuyển chế độ **LIVE** → quan sát 2 UAV bay trên bản đồ 3D Đà Nẵng.
5. Khi sắp xung đột, mở **Khối 5** tại panel góc trái hoặc bấm nút mở toàn màn hình **`http://127.0.0.1:8002/monitor`**:
   - Chọn thuật toán (`Hybrid` / `3D-VO` / `Quy tắc`), kiểm tra 7/7 chốt `SafetyShield`.
   - Bấm **Phê duyệt** → Khối 5 gửi lệnh né sang Khối 2 (`OFFBOARD.TACTICAL`), đồng thời ghi nhận quyết định về trang **Giám sát bay** của Khối 1 (`:8080`).
   - Sau khi tách an toàn (`VERIFIED`), Khối 5 tự gửi `RESUME_MISSION` để UAV quay lại tuyến bay ban đầu.

---

## 6. Xử lý lỗi thường gặp (Troubleshooting)

| Lỗi | Nguyên nhân | Cách xử lý |
|---|---|---|
| `running scripts is disabled` khi chạy `start_all.ps1` | PowerShell chặn thực thi script | Chạy `powershell -ExecutionPolicy Bypass -File .\start_all.ps1` |
| Khối 4 báo `503` khi đẩy quyết định về Khối 1 | Thiếu hoặc lệch `UTM_MONITORING_TOKEN` | Kiểm tra `utm-ops-mvp\application-local.properties` có `utm.integration.monitoring-token` (≥ 16 ký tự) rồi chạy `.\start_all.ps1 -Restart` |
| `Address already in use` | Cổng `8002` đang bị tiến trình cũ chiếm | Chạy `.\scripts\start_all.ps1 -Stop` rồi bật lại |
| `pytest` lỗi `PermissionError` trong `AppData\Local\Temp` | Quyền thư mục tạm Windows | Thêm `--basetemp .\.pytest_tmp` vào lệnh `pytest` |

---

## 7. Khung Học tăng cường Safe-RL (Giai đoạn 2)

Tài liệu thiết kế chi tiết: `docs/SAFE_RL_DESIGN_PROPOSAL.md`.

```powershell
# Cài thêm thư viện huấn luyện RL (Gymnasium + Stable-Baselines3 + PyTorch)
.\.venv\Scripts\python.exe -m pip install -r requirements-rl.txt
```

Các thành phần đã sẵn sàng:
1. `rl/env.py` — `TacticalDeconflictionEnv`: môi trường chuẩn `gymnasium.Env` bọc `ClosedLoopTacticalSim`, hỗ trợ action liên tục (`Box[-1,1]^3`) hoặc rời rạc (`Discrete(9)`), reward 9 thành phần và tích hợp `SafetyShield`.
2. `rl/observation.py` — `extract_ego_observation()`: vector quan sát 52 chiều chuẩn hóa dùng chung cho huấn luyện và suy luận (zero training-serving skew).
3. `rl/scenario_generator.py` — `generate_random_tactical_scenario()`: sinh kịch bản ngẫu nhiên 3 mức curriculum (`easy` / `medium` / `hard`).
4. `app/core/solvers/rl_policy_solver.py` — `RLPolicySolver(ITacticalSolver)`: cắm trực tiếp mô hình PPO/SAC/MAPPO vào `SOLVER_REGISTRY` có lớp chắn cứng `SafetyShield` để so sánh trực tiếp với 3 thuật toán thuần trên cùng 14 kịch bản benchmark.
