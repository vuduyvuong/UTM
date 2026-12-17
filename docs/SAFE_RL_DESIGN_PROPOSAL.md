# Đề xuất Thiết kế Học Tăng Cường An Toàn (Safe-RL) cho Xử lý Xung đột Chiến thuật UAV (Khối 5 — `utm-tactical`)

- **Phụ trách:** Vũ Duy Vương (Module Chiến thuật Khối 5) phối hợp Nhật Anh (Khối 4 — Giám sát 3D)
- **Mục tiêu tài liệu:** Trình bày kết quả thử nghiệm định lượng Giai đoạn 1 (thuật toán thuần) và đề xuất mô hình MDP, hàm thưởng, lớp chắn an toàn (`SafetyShield`) cùng lộ trình huấn luyện **Safe-RL (PPO → MAPPO)** trong không gian mô phỏng để xin ý kiến giảng viên hướng dẫn.

---

## 1. Hiện trạng Giai đoạn 1 & Động lực chuyển sang Học Tăng Cường

Module độc lập `utm-tactical` (FastAPI, cổng `8002`) đã liên kết khép kín với Khối 1 (`:8080`), Khối 2 (`:8001`) và Khối 4 (`:3000`). Bộ thử nghiệm đã được mở rộng lên **14 kịch bản** (**8 kịch bản chuẩn `S01`–`S08`** và **6 kịch bản Stress-Test `S09`–`S14`** gồm hội tụ 8 UAV, nút thắt 2 NFZ + trần bay thấp, gió giật + nhiễu GPS/vận tốc + trễ telemetry 1.0s, xung đột dây chuyền đa lớp, đội bay Fixed-Wing 25 m/s và lưới đô thị 12 UAV).

### Bảng tổng hợp nhóm Stress-Test (`S09`–`S14`)

| Thuật toán (Giai đoạn 1) | Recall (%) | FPR (%) | Giải quyết sạch (%) | Lệch tuyến TB (%) | Về đích (%) | Độ trễ TB (ms) | Độ trễ P95 (ms) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `none` (không can thiệp) | 100.0% | 0.0% | 0.0% | +0.16% | 100.0% | 1.118 | 3.593 |
| `rule_based` (ICAO/FAA) | 100.0% | 0.0% | 100.0% | **+10.91%** | 95.3% | **2.777** | **25.905** |
| `velocity_obstacle` (3D-VO) | 100.0% | 0.0% | 100.0% | **+6.01%** | **98.6%** | 9.248 | 177.636 |
| `hybrid` (VO + Rule) | 100.0% | 0.0% | 100.0% | +8.53% | 95.3% | 9.883 | 149.040 |
| `hybrid_smoothed` (+lọc vận tốc) | 100.0% | 0.0% | 100.0% | +7.53% | 95.8% | 11.938 | 283.520 |

### 3 hạn chế thực nghiệm của thuật toán thuần (lý do cần Safe-RL)
1. **Lệch tuyến cao & né lặp ở mật độ đông:** Các thuật toán giải theo cặp (pairwise myopic) không dự tính chuỗi tương tác nhiều bước → ở `S12` (xung đột dây chuyền) và `S14` (lưới 12 UAV), `rule_based`/`hybrid` phải phát tới `21–37` lệnh né, lệch tuyến lên `+15.97%` đến `+19.34%` và tỷ lệ về đích giảm còn `80%–91.7%`.
2. **Độ trễ tính toán tăng mạnh theo số UAV ($O(N^2)$ + lưới mẫu VO):** Từ `< 0.4 ms` ở kịch bản 2–4 UAV vọt lên `149–283 ms` (P95) ở lưới 12 UAV + NFZ (`S14`).
3. **Nhạy cảm với nhiễu gió & trễ telemetry:** Bộ lọc vận tốc `hybrid_smoothed` giúp giảm lệch tuyến ở `S11` (`+8.67% → +6.27%`) và `S12` (`+19.05% → +7.60%`), nhưng gây trễ pha khi mật độ cực dày (`S14`).

---

## 2. Kiến trúc Safe-RL đề xuất (Mô phỏng khép kín + Action Shielding)

Nguyên tắc cốt lõi: **RL tối ưu hóa tính chủ động & hiệu quả quỹ đạo, còn `SafetyShield` đảm bảo an toàn cứng (Hard Safety Guarantee)**.

```text
  [ClosedLoopTacticalSim + Procedural Curriculum Generator]
                           │  Observed UAV States + 3D NFZ + SafetyConfig
                           ▼
        [Shared Feature Extractor: 52-dim Normalized Obs]   <── Dùng chung Train & Inference
                           │
                           ▼
           [RL Policy Network: PPO / SAC / MAPPO]
                           │  Raw Action: (Δheading, Δaltitude, Δspeed)
                           ▼
        [SafetyShield — 7 Ràng buộc Cứng (Production)]
           ├── An toàn? ──► Thực thi lệnh RL trực tiếp
           └── Vi phạm? ──► Chắn lệnh, thay bằng Hybrid Fallback + Phạt r_shield
```

Toàn bộ phần nền đã được hiện thực sẵn trong `utm-tactical`:
- Môi trường chuẩn Gymnasium: `rl/env.py` (`TacticalDeconflictionEnv`)
- Bộ trích xuất đặc trưng dùng chung: `rl/observation.py` (`extract_ego_observation`, `decode_rl_action`)
- Bộ sinh kịch bản ngẫu nhiên 3 cấp độ (`easy` / `medium` / `hard`): `rl/scenario_generator.py`
- Bộ cắm vào hệ thống thật & benchmark: `app/core/solvers/rl_policy_solver.py` (`RLPolicySolver(ITacticalSolver)`)

---

## 3. Mô hình hóa bài toán MDP

### 3.1. Không gian trạng thái quan sát ($s_t \in [-1, 1]^{52}$, với $K=4$ UAV gần nhất)
Mọi đặc trưng đều chuẩn hóa về $[-1, 1]$ theo hệ tọa độ cục bộ ENU quanh UAV mục tiêu (bất biến tịnh tiến, khái quát hóa tốt cho toàn không phận Đà Nẵng):

| Nhóm đặc trưng | Số chiều | Thành phần cụ thể |
| :--- | :---: | :--- |
| **Trạng thái bản thân (Ego)** | `11` | Vector tương đối tới đích $(\Delta E, \Delta N, \Delta Z)$, $(\sin\Delta\psi, \cos\Delta\psi)$, vận tốc ngang $v/v_{\max}$, vận tốc đứng $v_z/v_{z,\max}$, biên độ cao sàn/trần, cờ `FIXED_WING`, cờ đang có xung đột. |
| **Top-$K$ UAV lân cận ($K=4$)** | `4 × 9 = 36` | Sắp xếp theo mức độ khẩn cấp ($t_{\text{CPA}}$ nhỏ nhất trước): cờ hiện diện, vị trí tương đối $(\Delta E, \Delta N, \Delta Z)$, vận tốc tương đối $(\Delta v_E, \Delta v_N, \Delta v_z)$, phân cách CPA chuẩn hóa, độ khẩn cấp $1 - t_{\text{CPA}}/T_{\text{lookahead}}$. |
| **Vùng cấm NFZ 3D gần nhất** | `5` | Cờ hiện diện, vector tới tâm NFZ $(\Delta E, \Delta N)$, khoảng cách chuẩn hóa tới cạnh đa giác, cờ giao cắt khoảng độ cao $[z_{\min}, z_{\max}]$. |

### 3.2. Không gian hành động ($a_t$)
Hỗ trợ sẵn 2 chế độ để thử nghiệm so sánh:
- **Liên tục (`action_mode="continuous"`, khuyến nghị cho PPO/SAC):** $a_t \in [-1, 1]^3$ ánh xạ sang:
  - $\Delta\psi \in [-60^\circ, +60^\circ]$, $\Delta z \in [-30\text{m}, +30\text{m}]$, $\Delta v \in [-6, +6]\text{ m/s}$ (kèm vùng chết *deadband* để bay bám tuyến êm khi không có xung đột).
- **Rời rạc (`action_mode="discrete"`, dễ hội tụ ban đầu):** 9 hành động vĩ mô (`HOLD_NOMINAL`, rẽ phải/trái `±30°/±50°`, leo/hạ `±20m`, giảm/tăng tốc `±4 m/s`).

### 3.3. Hàm thưởng đa mục tiêu ($r_t$)
$$r_t = r_{\text{prog}} + r_{\text{goal}} + r_{\text{LoS}} + r_{\text{NFZ}} + r_{\text{margin}} + r_{\text{effort}} + r_{\text{jerk}} + r_{\text{shield}} + r_{\text{time}}$$

| Thành phần | Trọng số mặc định | Ý nghĩa vật lý |
| :--- | :---: | :--- |
| $r_{\text{prog}}$ | $+2.0$ / 100m tiến gần đích | Khuyến khích bám lộ trình về đích, không bay lòng vòng. |
| $r_{\text{goal}}$ | $+25.0$ | Thưởng lớn khi hoàn thành chuyến bay. |
| $r_{\text{LoS}}$ | $-15.0$ / bước vi phạm | Phạt nặng khi vi phạm trụ an toàn ($d_H < 50\text{m}$ và $d_V < 15\text{m}$). |
| $r_{\text{NFZ}}$ | $-20.0$ / bước xâm nhập | Phạt cực nặng khi xâm nhập vùng cấm bay 3D. |
| $r_{\text{margin}}$ | $-1.5 \cdot \max(0, 1.5 - d_{\text{norm}})$ | Trường thế mềm giữ biên an toàn $\ge 1.5\times$ ngưỡng tối thiểu. |
| $r_{\text{effort}}, r_{\text{jerk}}$ | $-0.25$, $-0.15$ | Giảm độ lệch tuyến và tránh giật cục giữa 2 bước liên tiếp. |
| $r_{\text{shield}}$ | $-1.0$ / lần bị chắn | Dạy chính sách RL tự học cách **không cần `SafetyShield` can thiệp**. |
| $r_{\text{time}}$ | $-0.05$ / bước | Tránh lơ lửng câu giờ. |

---

## 4. Lộ trình huấn luyện & Kiểm chứng đề xuất

1. **Bước 1 — Baseline Single-Agent Safe-PPO (1–2 tuần):**
   - Cài `requirements-rl.txt` (`gymnasium`, `stable-baselines3`, `torch`).
   - Huấn luyện **PPO** (mạng MLP `[128, 128]`) theo **Curriculum Learning**: `easy` (2–3 UAV, 200k steps) → `medium` (4–6 UAV + NFZ, 400k steps) → `hard` (6–10 UAV + gió/nhiễu/trễ, 600k steps).
   - Lưu model tốt nhất, bọc qua `RLPolicySolver` và chạy so sánh trực tiếp trên **cùng 14 kịch bản benchmark** (`python -m benchmark.run_benchmark --suite all --solvers none rule_based velocity_obstacle hybrid rl_ppo`).
2. **Bước 2 — Multi-Agent Cooperative RL (MAPPO / Parameter Sharing, 2–3 tuần):**
   - Mở rộng sang điều khiển đồng thời nhiều UAV theo mô hình **CTDE** (Centralized Training, Decentralized Execution — chia sẻ trọng số actor trên không gian quan sát cục bộ 52 chiều để mỗi UAV tự quyết định trong $< 2\text{ms}$).
   - Mục tiêu đánh bại thuật toán thuần ở 3 chỉ số trên nhóm Stress-Test: **Độ lệch tuyến $< 4\%$**, **Tỷ lệ về đích $\ge 99\%$**, **Độ trễ P95 $< 5\text{ms}$** với **0% vi phạm LoS/NFZ**.
3. **Bước 3 — Tích hợp trực tiếp vào Khối 5 & Khối 4:**
   - Đăng ký `rl_ppo` / `rl_mappo` vào `SOLVER_REGISTRY` của `utm-tactical:8002` (không cần đổi giao thức API với Khối 4; người vận hành chọn thêm tab thuật toán RL ngay trên bảng Khối 5 ở Khối 4).

---

## 5. Các câu hỏi cần xin ý kiến Thầy ngày mai

1. **Phạm vi thuật toán RL ưu tiên:** Thầy khuyến nghị tập trung chốt kỹ **Single-Agent Safe-PPO** (điều khiển UAV có quyền nhường đường, dễ hội tụ và giải thích) trước, hay làm thẳng **Multi-Agent (MAPPO / parameter sharing)** điều khiển đồng thời tất cả UAV trong vùng xung đột?
2. **Không gian hành động:** Nên bắt đầu huấn luyện bằng **Discrete (9 lệnh vĩ mô)** để dễ so sánh trực tiếp với lệnh MAVLink ở Khối 2, hay **Continuous (`Δheading, Δalt, Δspeed`)** để tối ưu độ lệch tuyến?
3. **Liên kết Chiến lược ↔ Chiến thuật:** Khi nhóm @Phước và @Khánh Tạ dùng RL cho phần **Chiến lược** (lập lịch/tách kế hoạch bay 4D trước khi cất cánh), có cần dùng chung một bộ mô phỏng/tập dữ liệu kế hoạch bay từ Khối 1 để đánh giá hiệu quả **2 tầng (Chiến lược + Chiến thuật)** không?
