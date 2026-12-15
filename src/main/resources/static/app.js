'use strict';

const $ = selector => document.querySelector(selector);
const state = {me: null, tab: 'drones', page: 0, rows: [], totalPages: 0, review: null, generation: 0, loadId: 0, myDroneSerials: new Set(), myCrew: [], pausedFlights: new Set(), completedFlights: new Set()};
let monitoringFeedTimer = null;
let flightLivePollTimer = null;
const staff = () => ['ADMIN', 'MANAGER'].includes(state.me?.role);
const admin = () => state.me?.role === 'ADMIN';
const manager = () => state.me?.role === 'MANAGER';
const operator = () => state.me?.role === 'OPERATOR';
const businessOperator = () => operator() && state.me?.accountType === 'BUSINESS';
const canViewCrew = () => businessOperator();
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
function avatarInitials(name) {
  const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return parts.length === 1 ? parts[0].slice(0, 2).toUpperCase() : (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
function safeAvatarUrl(url) {
  const raw = String(url || '').trim();
  if (!raw) return '';
  if (raw.startsWith('/') || /^https?:\/\//i.test(raw)) return raw;
  return '';
}
function avatarHtml(url, name, sizeClass = 'avatar-sm') {
  const safeUrl = safeAvatarUrl(url);
  const initials = escape(avatarInitials(name));
  if (!safeUrl) return `<span class="avatar-circle ${sizeClass}">${initials}</span>`;
  return `<span class="avatar-circle ${sizeClass}"><img src="${escape(safeUrl)}" alt="${escape(name || 'Avatar')}" referrerpolicy="no-referrer" onerror="this.parentElement.textContent='${initials}'"></span>`;
}
function renderAvatar(el, url, name) {
  if (!el) return;
  const safeUrl = safeAvatarUrl(url);
  const initials = avatarInitials(name);
  el.textContent = '';
  if (!safeUrl) {
    el.textContent = initials;
    return;
  }
  const img = document.createElement('img');
  img.referrerPolicy = 'no-referrer';
  img.src = safeUrl;
  img.alt = name || 'Avatar';
  img.onerror = () => { el.textContent = initials; };
  el.append(img);
}
const notice = (message, isError = false) => {
  const el = $('#notice');
  el.textContent = message;
  el.classList.toggle('notice-error', Boolean(message && isError));
};
const titles = {drones: 'Phương tiện', crew: 'Nhân sự Crew', flights: 'Kế hoạch bay', geozones: 'Vùng cấm bay', safety: 'Ngưỡng an toàn', monitoring: 'Giám sát chuyến bay', users: 'Người dùng', roles: 'Vai trò', logs: 'Nhật ký hệ thống', integrations: 'Tích hợp', profile: 'Hồ sơ cá nhân'};
const descriptions = {
  drones: 'Khai báo hồ sơ UAV trước khi lập kế hoạch bay.',
  crew: 'Quản lý danh sách người điều khiển drone và chứng chỉ cơ bản của Doanh nghiệp.',
  flights: 'Nộp quỹ đạo 4D và theo dõi trạng thái phê duyệt.',
  geozones: 'Tra cứu và quản lý vùng cấm bay (NFZ/Restricted) và hạn chế động (UVR/TFR).',
  safety: 'Cấu hình tham số tách biệt tối thiểu (ngang/dọc/thời gian đệm) và ngưỡng tự động duyệt.',
  monitoring: 'Theo dõi vị trí UAV trực tiếp, dự đoán 12s tới và hành lang bay nhận từ Khối 4 (Nhật Anh).',
  users: 'Tra cứu thông tin, khóa/mở khóa và xử lý yêu cầu xóa tài khoản.',
  roles: 'Quản lý danh mục vai trò của người dùng.',
  logs: 'Tra cứu lịch sử thao tác, chuyến bay và các thay đổi trong hệ thống.',
  integrations: 'Theo dõi kế hoạch đã gửi đến mô phỏng và giám sát.',
  profile: 'Cập nhật thông tin cá nhân, mật khẩu và yêu cầu xóa tài khoản.'
};
const labels = {PENDING: 'Chờ duyệt', APPROVED: 'Đã duyệt', REJECTED: 'Từ chối', ACTIVE: 'Đang bay', COMPLETED: 'Hoàn thành', CANCELLED: 'Đã hủy'};
const droneTypes = {MULTIROTOR: 'Multirotor · Đa cánh quạt', FIXED_WING: 'Fixed-wing · Cánh bằng', HYBRID: 'Hybrid VTOL · Lai VTOL'};
const deliveryLabels = {PENDING: 'Đang chờ', MOCK_DELIVERED: 'Mock đã nhận', DELIVERED: 'Đã chuyển thành công', SUPERSEDED: 'Đã có bản tin mới hơn', FAILED: 'Lỗi chuyển dữ liệu'};
const targetLabels = {SIMULATION: 'Mô phỏng', MONITORING: 'Giám sát'};

async function api(path, method = 'GET', body) {
  const generation = state.generation;
  const response = await fetch('/api' + path, {
    method, credentials: 'same-origin', headers: body ? {'Content-Type': 'application/json'} : {},
    body: body ? JSON.stringify(body) : undefined
  });
  const text = response.status === 204 ? '' : await response.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = {message: text}; }
  }
  if (!response.ok) {
    if (response.status === 401 && state.me && generation === state.generation) showAuth();
    throw new Error(data?.message || `Yêu cầu không thành công (${response.status})`);
  }
  return data;
}

async function run(action, button) {
  if (button) button.disabled = true;
  notice('');
  try { await action(); } catch (error) { notice(error.message, true); }
  finally { if (button) button.disabled = false; }
}

function formData(form) { return Object.fromEntries(new FormData(form)); }
function stopMonitoringFeedPolling() {
  if (monitoringFeedTimer) {
    clearInterval(monitoringFeedTimer);
    monitoringFeedTimer = null;
  }
}

function stopFlightLivePolling() {
  if (flightLivePollTimer) {
    clearInterval(flightLivePollTimer);
    flightLivePollTimer = null;
  }
}

async function syncFlightLiveStatus() {
  if (state.tab !== 'flights' || !state.rows.some(r => r.status === 'ACTIVE')) {
    stopFlightLivePolling();
    return;
  }
  try {
    const res = await fetch('http://127.0.0.1:8001/api/state');
    if (!res.ok) return;
    const data = await res.json();
    const liveUavs = data?.live_uavs || {};
    let changed = false;
    for (const row of state.rows) {
      if (row.status !== 'ACTIVE') continue;
      const pkt =
        Object.values(liveUavs).find(u => u.flightPlanId === row.id) ||
        Object.values(liveUavs).find(u => !u.flightPlanId && u.uav_id === row.drone?.serialNumber);
      if (!pkt) continue;
      const isPaused = pkt.status?.flight_mode === 'AUTO.LOITER';
      const isCompleted = Boolean(pkt.status?.mission_completed || pkt.mission_completed);
      if (isPaused !== state.pausedFlights.has(row.id)) {
        if (isPaused) state.pausedFlights.add(row.id);
        else state.pausedFlights.delete(row.id);
        changed = true;
      }
      if (isCompleted !== state.completedFlights.has(row.id)) {
        if (isCompleted) state.completedFlights.add(row.id);
        else state.completedFlights.delete(row.id);
        changed = true;
      }
    }
    if (changed) {
      renderFlightRowsOnly();
    }
  } catch {
    // Khối 2 offline; keep current UI state
  }
}

function renderFlightRowsOnly() {
  if (state.tab !== 'flights') return;
  const tbody = $('#list tbody');
  if (!tbody) return;
  tbody.innerHTML = state.rows.map(row => `<tr>${renderRow(row)}</tr>`).join('');
}

function ensureFlightLivePolling() {
  if (state.tab === 'flights' && state.rows.some(r => r.status === 'ACTIVE')) {
    void syncFlightLiveStatus();
    if (!flightLivePollTimer) {
      flightLivePollTimer = setInterval(() => { void syncFlightLiveStatus(); }, 2000);
    }
  } else {
    stopFlightLivePolling();
  }
}

function showAuth() {
  stopMonitoringFeedPolling();
  stopFlightLivePolling();
  state.generation++;
  state.loadId++;
  state.me = null;
  state.review = null;
  state.rows = [];
  state.myDroneSerials = new Set();
  state.pausedFlights = new Set();
  state.completedFlights = new Set();
  state.page = 0;
  state.totalPages = 0;
  $('#list').replaceChildren();
  $('#pageInfo').textContent = '';
  $('#droneSelect').replaceChildren();
  $('#roleSelect').replaceChildren();
  document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
  $('#deliveryContent').replaceChildren();
  $('#authRoot').hidden = false;
  $('#appShell').hidden = true;
  document.querySelectorAll('#appShell form').forEach(form => form.reset());
  document.querySelectorAll('[data-auth]').forEach(element => element.classList.toggle('active', element.dataset.auth === 'login'));
  $('#loginForm').hidden = false;
  $('#registerForm').hidden = true;
}

async function enter(me) {
  const generation = ++state.generation;
  state.me = me;
  $('#authRoot').hidden = true;
  $('#appShell').hidden = false;
  $('#identity').textContent = me.displayName || me.fullName;
  $('#roleName').textContent = me.role;
  renderAvatar($('#sidebarAvatar'), me.avatarUrl, me.displayName || me.fullName);
  document.querySelectorAll('[data-staff]').forEach(element => element.hidden = !staff());
  document.querySelectorAll('[data-admin]').forEach(element => element.hidden = !admin());
  document.querySelectorAll('[data-manager]').forEach(element => element.hidden = !manager());
  document.querySelectorAll('[data-operator]').forEach(element => element.hidden = !operator());
  document.querySelectorAll('[data-crew]').forEach(element => element.hidden = !canViewCrew());
  document.querySelectorAll('[data-business-operator]').forEach(element => element.hidden = !businessOperator());
  $('#droneFormCard').hidden = !operator();
  $('#droneFormTitle').textContent = operator() ? 'Khai báo phương tiện' : 'Cập nhật hồ sơ phương tiện';
  $('#droneReset').textContent = operator() ? 'Nhập mới' : 'Hủy chỉnh sửa';
  $('#portalLabel').textContent = admin() ? 'CỔNG ĐIỀU PHỐI (ADMIN)' : manager() ? 'CỔNG QUẢN LÝ NHÀ NƯỚC' : 'CỔNG NGƯỜI VẬN HÀNH';
  $('#portalBadge').textContent = admin() ? '● Khu vực phê duyệt & điều phối' : manager() ? '● Khu vực không phận & hậu kiểm' : '● Khu vực đăng ký & vận hành bay';
  $('#nav [data-tab="flights"]').textContent = admin() ? '✓ Duyệt kế hoạch bay' : manager() ? '◎ Giám sát kế hoạch bay' : '↗ Kế hoạch bay của tôi';
  $('#nav [data-tab="geozones"]').textContent = manager() ? '⛔ Quản lý không phận' : '⛔ Vùng cấm bay';
  $('#nav [data-tab="drones"]').textContent = staff() ? '◎ Quản lý phương tiện' : '◎ Phương tiện của tôi';
  $('#nav [data-tab="logs"]').textContent = staff() ? '≡ Nhật ký & Báo cáo' : '≡ Lịch sử của tôi';
  if (manager()) {
    const managerNavOrder = ['drones', 'users', 'geozones', 'safety', 'flights', 'monitoring', 'logs', 'integrations', 'profile'];
    const nav = $('#nav');
    managerNavOrder.forEach(name => nav.append(nav.querySelector(`[data-tab="${name}"]`)));
  } else if (admin()) {
    const adminNavOrder = ['drones', 'users', 'roles', 'geozones', 'safety', 'flights', 'monitoring', 'logs', 'integrations', 'profile'];
    const nav = $('#nav');
    adminNavOrder.forEach(name => nav.append(nav.querySelector(`[data-tab="${name}"]`)));
  }
  await choices();
  if (generation !== state.generation) return;
  await loadStaffSummary();
  await tab(manager() ? 'geozones' : admin() ? 'flights' : 'drones');
}

async function loadStaffSummary() {
  if (!staff() || !$('#staffSummaryBar')) return;
  try {
    const s = await api('/dashboard/summary');
    $('#kpiGeozones').textContent = s.activeGeozones ?? 0;
    $('#kpiGeozonesSub').textContent = `${s.dynamicGeozones ?? 0} UVR/TFR động`;
    $('#kpiSafety').textContent = s.activeSafetyConfigs ?? 0;
    $('#kpiFlights').textContent = s.totalFlights ?? 0;
    $('#kpiFlightsSub').textContent = `${s.activeFlights ?? 0} đang bay · ${s.pendingFlights ?? 0} chờ duyệt`;
    $('#kpiLogs').textContent = s.totalLogs ?? 0;
  } catch {}
}

async function loadLogSummary() {
  const box = $('#logSummaryChips');
  if (!staff() || !box) return;
  try {
    const data = await api('/logs/summary');
    const entries = Object.entries(data.byAction || {});
    box.innerHTML = `<span class="summary-chip">Tổng nhật ký: ${data.totalLogs ?? 0}</span>`
      + entries.slice(0, 8).map(([k, v]) => `<span class="summary-chip">${escape(k)}: ${v}</span>`).join('');
  } catch { box.innerHTML = ''; }
}

async function allPages(path) {
  const rows = [];
  let page = 0, result;
  do {
    result = await api(`${path}${path.includes('?') ? '&' : '?'}size=100&page=${page++}`);
    rows.push(...result.content);
  } while (page < result.totalPages);
  return rows;
}

async function choices() {
  const generation = state.generation;
  const selectedDrones = new Set(Array.from($('#droneSelect').selectedOptions, option => option.value));
  const drones = operator() ? await allPages('/drones/owner/' + state.me.id) : [];
  if (generation !== state.generation) return;
  state.myDroneSerials = new Set(drones.map(drone => drone.serialNumber));
  const autoSelectSingle = drones.length === 1 && selectedDrones.size === 0;
  $('#droneSelect').innerHTML = drones.map(drone =>
    `<option value="${escape(drone.id)}"${(selectedDrones.has(drone.id) || autoSelectSingle) ? ' selected' : ''}>${escape(drone.serialNumber)} · ${escape(droneTypes[drone.droneType] || 'Chưa khai báo loại')} · ${escape(drone.model)}</option>`).join('');
  updateUavCount();
  if (businessOperator()) {
    const selectedCrew = $('#crewSelect') ? $('#crewSelect').value : '';
    const crewList = await allPages('/crew');
    if (generation !== state.generation) return;
    state.myCrew = crewList;
    if ($('#crewSelect')) {
      $('#crewSelect').innerHTML = '<option value="">-- Chọn phi công trực thuộc (tùy chọn) --</option>' + crewList.map(member =>
        `<option value="${escape(member.id)}">${escape(member.fullName)}${member.certificateType ? ' · ' + escape(member.certificateType) : ''}${member.certificateCode ? ' (' + escape(member.certificateCode) + ')' : ''}</option>`).join('');
      if (selectedCrew && crewList.some(m => m.id === selectedCrew)) $('#crewSelect').value = selectedCrew;
    }
  } else {
    state.myCrew = [];
    if ($('#crewSelect')) $('#crewSelect').innerHTML = '<option value="">-- Chọn phi công trực thuộc (tùy chọn) --</option>';
  }
  if (admin()) {
    const selectedRole = $('#roleSelect').value;
    const roles = await allPages('/roles');
    if (generation !== state.generation) return;
    $('#roleSelect').innerHTML = roles.map(role => `<option value="${role.id}">${escape(role.name)} (${escape(role.code)})</option>`).join('');
    if (selectedRole) $('#roleSelect').value = selectedRole;
  }
}

async function tab(name) {
  if ((['users', 'integrations'].includes(name) && !staff()) || (name === 'roles' && !admin()) || (name === 'crew' && !canViewCrew())) return;
  state.tab = name;
  state.page = 0;
  state.rows = [];
  $('#sharedListCard').hidden = ['monitoring', 'profile'].includes(name);
  $('#exportFlightsCsv').hidden = name !== 'flights';
  if ($('#exportLogsCsv')) $('#exportLogsCsv').hidden = !(name === 'logs' && staff());
  $('#list').innerHTML = '<p class="empty">Đang tải dữ liệu…</p>';
  $('#pageInfo').textContent = '';
  $('#keyword').value = '';
  $('#activeFilter').value = 'true';
  $('#lockedFilter').value = '';
  $('#lockedFilter').hidden = name !== 'users';
  if ($('#zoneTypeFilter')) { $('#zoneTypeFilter').value = ''; $('#zoneTypeFilter').hidden = name !== 'geozones'; }
  if ($('#zoneCategoryFilter')) { $('#zoneCategoryFilter').value = ''; $('#zoneCategoryFilter').hidden = name !== 'geozones'; }
  if ($('#droneRegFilter')) { $('#droneRegFilter').value = ''; $('#droneRegFilter').hidden = name !== 'drones'; }
  if ($('#logActionFilter')) { $('#logActionFilter').value = ''; $('#logActionFilter').hidden = !(name === 'logs' && staff()); }
  $('#flightFilter').value = name === 'flights' && admin() ? 'PENDING,APPROVED' : '';
  $('#flightFilter').hidden = name !== 'flights';
  $('#integrationFilter').hidden = name !== 'integrations';
  $('#activeFilter').hidden = name === 'integrations';
  $('#sortFilter').hidden = name === 'integrations';
  document.querySelectorAll('#nav button').forEach(button => button.classList.toggle('active', button.dataset.tab === name));
  Object.keys(titles).forEach(key => $('#' + key + 'Panel').hidden = key !== name);
  $('#pageTitle').textContent = name === 'flights' ? (admin() ? 'Duyệt và thu hồi phép bay' : manager() ? 'Giám sát & Hậu kiểm kế hoạch bay' : 'Kế hoạch bay của tôi') : (name === 'logs' && operator() ? 'Lịch sử chuyến bay & thao tác của tôi' : titles[name]);
  $('#pageDescription').textContent = name === 'flights' && staff()
    ? (admin() ? 'Xét duyệt, từ chối hoặc thu hồi phép bay.' : 'Theo dõi toàn bộ kế hoạch bay để hậu kiểm và xuất báo cáo.')
    : name === 'drones' && staff() ? 'Tra cứu toàn bộ UAV trong hệ thống.' : descriptions[name];
  $('#listTitle').textContent = 'Danh sách ' + (name === 'logs' && operator() ? 'lịch sử của tôi' : titles[name].toLowerCase());
  $('#keyword').hidden = !['drones', 'crew', 'flights', 'geozones', 'safety', 'users', 'logs'].includes(name);
  $('#keyword').placeholder = {
    drones: 'Tìm số sê-ri',
    crew: 'Tìm tên phi công, email hoặc mã chứng chỉ',
    flights: 'Tìm số sê-ri UAV, điểm đi/đến hoặc Operator',
    geozones: 'Tìm mã vùng hoặc tên vùng',
    safety: 'Tìm mã hoặc tên cấu hình ngưỡng an toàn',
    users: 'Tên đăng nhập, họ tên hoặc email',
    logs: 'Tìm mã hành động, chi tiết hoặc username'
  }[name] || '';
  stopMonitoringFeedPolling();
  if (name === 'profile') {
    fillProfile();
    return;
  }
  if (name === 'monitoring') {
    const scopeEl = $('#monitoringScopeNote');
    if (scopeEl) {
      scopeEl.textContent = operator()
        ? 'Phạm vi quyền (Operator): chỉ hiển thị Telemetry & thông tin chuyến bay thuộc các UAV của chính bạn.'
        : 'Phạm vi quyền (Toàn hệ thống): hiển thị Telemetry trực tuyến của toàn bộ UAV đang hoạt động.';
    }
    await loadMonitoringFeed();
    monitoringFeedTimer = setInterval(() => {
      if (state.tab === 'monitoring' && state.me) loadMonitoringFeed().catch(() => {});
    }, 2000);
  } else {
    await load();
  }
}

async function loadMonitoringFeed() {
  const statusEl = $('#monitoringFeedStatus');
  const progEl = $('#monitoringProgressTable');
  const decEl = $('#monitoringDecisionsTable');
  if (!statusEl || !progEl || !decEl) return;
  try {
    const feed = await api('/integration/monitoring-feed');
    const active = Array.isArray(feed.activeUavs) ? feed.activeUavs : [];
    const decisions = Array.isArray(feed.recentDecisions) ? feed.recentDecisions : [];
    const totalProg = feed.totalProgressReceived || 0;
    const totalDec = feed.totalDecisionsReceived || 0;
    statusEl.textContent = active.length
      ? `● Đang nhận live · ${active.length} UAV · ${totalProg} gói tiến độ · ${totalDec} quyết định`
      : `● Sẵn sàng nhận từ Khối 4 (:3000) · ${totalProg} gói tiến độ`;

    progEl.innerHTML = active.length
      ? `<table><thead><tr><th>UAV / Mã kế hoạch</th><th>Vị trí hiện tại (AGL)</th><th>Dự đoán 12s tới</th><th>Tiến độ / Hành lang</th><th>Độ trễ / Cập nhật</th></tr></thead><tbody>${active.map(item => {
          const cur = item.currentPosition || {};
          const pred = item.predictedNextPosition || null;
          const rp = item.routeProgress || {};
          const lq = item.linkQuality || {};
          const corridorBadge = rp.withinCorridor === false
            ? '<span class="badge FAILED">Lệch hành lang</span>'
            : '<span class="badge APPROVED">Trong hành lang</span>';
          const predHtml = pred
            ? `${Number(pred.latitude).toFixed(5)}, ${Number(pred.longitude).toFixed(5)}<small>Độ cao: ${Math.round(Number(pred.altitudeM || 0))} m · +${pred.lookaheadSec || 12}s</small>`
            : '<small>Đang ổn định / chưa ngoại suy</small>';
          const isMine = state.myDroneSerials.has(item.droneId) || state.myDroneSerials.has(item.callsign);
          const ownerBadge = isMine ? ' <span class="badge APPROVED">UAV của bạn</span>' : '';
          return `<tr>
            <td><b>${escape(item.callsign || item.droneId)}</b>${ownerBadge}<small>${escape(item.droneId)}</small><small>KH: ${escape(item.flightId || 'UNLINKED')}</small></td>
            <td>${Number(cur.latitude || 0).toFixed(5)}, ${Number(cur.longitude || 0).toFixed(5)}<small>${Number(cur.altitudeM || 0).toFixed(1)} m ${escape(cur.altitudeReference || 'AGL')} · ${Number(cur.groundSpeedMps || 0).toFixed(1)} m/s · ${cur.headingDeg ?? 0}°</small></td>
            <td>${predHtml}</td>
            <td><b>${rp.progressPercent ?? 0}%</b> · ${escape(rp.currentLegLabel || '')}<br>${corridorBadge}<small>Lệch ngang: ${rp.horizontalDeviationM ?? 0} m · Cao: ${rp.verticalDeviationM ?? 0} m</small></td>
            <td>${lq.latencyMs ?? 0} ms (${escape(lq.freshness || 'FRESH')})<small>${item.receivedAtUtc ? escape(formatTime(item.receivedAtUtc)) : ''}</small></td>
          </tr>`;
        }).join('')}</tbody></table>`
      : '<p class="empty">Chưa nhận báo cáo giám sát nào từ Khối 4.</p>';

    decEl.innerHTML = decisions.length
      ? `<table><thead><tr><th>Thời gian</th><th>UAV / Mã kế hoạch</th><th>Loại lệnh</th><th>Nội dung điều phối</th><th>Lý do</th></tr></thead><tbody>${decisions.map(dec => `<tr>
          <td>${escape(formatTime(dec.timestampUtc || dec.receivedAtUtc || new Date().toISOString()))}</td>
          <td><b>${escape(dec.droneId)}</b><small>KH: ${escape(dec.flightId || 'UNLINKED')}</small></td>
          <td><span class="badge APPROVED">${escape(dec.actionType || 'DECISION')}</span><small>${escape(dec.decisionStatus || '')}</small></td>
          <td>${escape(dec.instructionSummary || '')}</td>
          <td>${escape(dec.reason || '')}</td>
        </tr>`).join('')}</tbody></table>`
      : '<p class="empty">Chưa có quyết định điều phối nào.</p>';
  } catch (err) {
    statusEl.textContent = '⚠ Không tải được phản hồi giám sát: ' + err.message;
  }
}

const actionButton = (action, id, label, extraAttr = '') => `<button type="button" data-action="${action}" data-id="${id}" ${extraAttr}>${label}</button>`;
const formatTime = time => new Date(time).toLocaleString('vi-VN', {timeZone: 'Asia/Ho_Chi_Minh'});
const toUtc = time => new Date(time.length === 16 ? time + ':00+07:00' : time + '+07:00').toISOString();
function prettyJson(json) { try { return JSON.stringify(JSON.parse(json), null, 2); } catch { return json; } }
const routeName = row => `${row.departureName || 'Điểm đi chưa đặt tên'} → ${row.destinationName || 'Điểm đến chưa đặt tên'}`;
function routePreview(row) {
  try {
    const points = JSON.parse(row.trajectoryJson);
    if (!Array.isArray(points)) return '';
    return `<ol class="route-points">${points.map((point, index) => `<li><b>${index === 0 ? 'Điểm đi' : index === points.length - 1 ? 'Điểm đến' : 'Điểm ' + (index + 1)}</b> ${escape(point.latitude)}, ${escape(point.longitude)} · ${escape(point.altitude)} m ${escape(row.altitudeReference || 'AMSL')}<small>${escape(formatTime(point.time))}</small></li>`).join('')}</ol>`;
  } catch { return '<p>Không đọc được lộ trình.</p>'; }
}
function deliveryDetails(row) {
  return `<article class="delivery-record"><h3>${escape(targetLabels[row.target] || row.target)} · ${escape(deliveryLabels[row.status] || row.status)}</h3><p>${escape(row.eventType)} · ${escape(row.attempts)} lần gửi</p><p>Mã bản tin: ${escape(row.id)}</p>${row.deliveredAt ? `<p>Tiếp nhận: ${escape(formatTime(row.deliveredAt))}</p>` : ''}${row.lastError ? `<p class="delivery-error">${escape(row.lastError)}</p>` : ''}${row.receipt ? `<p>Phản hồi: ${escape(row.receipt)}</p>` : ''}<details><summary>Dữ liệu chuyển đi</summary><pre>${escape(prettyJson(row.payloadJson))}</pre></details></article>`;
}

function renderCrewDirectory(items, subtitle, includeOperator = false, onVerify = null) {
  const certificateState = member => {
    if (!member.certificateCode && !member.certificateType) return {label: 'Chưa khai báo chứng chỉ', tone: 'missing'};
    if (!member.certificateExpiry) return {label: 'Chưa rõ hạn', tone: 'neutral'};
    const expiry = new Date(`${member.certificateExpiry}T00:00:00`);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const daysLeft = Math.round((expiry - today) / 86400000);
    if (daysLeft < 0) return {label: 'Đã hết hạn', tone: 'expired'};
    if (daysLeft <= 30) return {label: 'Sắp hết hạn', tone: 'soon'};
    return {label: 'Còn hiệu lực', tone: 'valid'};
  };
  const vMeta = {
    PENDING: {label: 'Chờ xác thực', tone: 'soon'},
    VERIFIED: {label: 'Đã xác thực', tone: 'valid'},
    REJECTED: {label: 'Từ chối', tone: 'expired'},
    REVOKED: {label: 'Đã thu hồi', tone: 'expired'}
  };
  const certificateStates = items.map(certificateState);
  const certifiedCount = items.filter(member => member.certificateCode || member.certificateType).length;
  const attentionCount = certificateStates.filter(status => ['missing', 'expired', 'soon'].includes(status.tone)).length;
  const showVerifyCol = manager() && typeof onVerify === 'function';
  const showAdminCol = admin() && typeof onVerify === 'function';
  const showActionCol = showVerifyCol || showAdminCol;
  $('#crewDialogSubtitle').textContent = subtitle;
  $('#crewDialogSummary').innerHTML = `
    <div class="crew-stat"><span>Tổng nhân sự</span><b>${items.length}</b></div>
    <div class="crew-stat"><span>Đã khai báo chứng chỉ</span><b>${certifiedCount}</b></div>
    <div class="crew-stat"><span>Cần rà soát</span><b>${attentionCount}</b></div>`;
  $('#crewDialogContent').innerHTML = items.length
    ? `<div class="crew-directory-table-wrap"><table class="crew-directory-table" aria-label="Danh sách nhân sự Crew"><thead><tr><th>Phi công</th><th>Liên hệ</th><th>Chứng chỉ</th><th>Tình trạng &amp; Xác thực</th>${showActionCol ? `<th>${showVerifyCol ? 'Thẩm định' : 'Xử lý yêu cầu'}</th>` : ''}</tr></thead><tbody>${items.map((member, index) => {
        const status = certificateStates[index];
        const vs = member.verificationStatus || 'PENDING';
        const vm = vMeta[vs] || vMeta.PENDING;
        const expiryLabel = member.certificateExpiry
          ? new Date(`${member.certificateExpiry}T00:00:00`).toLocaleDateString('vi-VN')
          : 'Chưa khai báo ngày hết hạn';
        const operator = includeOperator && member.operatorName ? `<small>Đơn vị · ${escape(member.operatorName)}</small>` : '';
        const deleteNote = member.deleteRequested
          ? `<small><b>Yêu cầu xóa</b>${member.deleteRequestReason ? ` · ${escape(member.deleteRequestReason)}` : ''}</small>`
          : '';
        const restoreNote = member.restoreRequested
          ? `<small><b>Yêu cầu khôi phục</b>${member.restoreRequestReason ? ` · ${escape(member.restoreRequestReason)}` : ''}</small>`
          : '';
        const isRowActive = member.isActive && !member.deletedAt;
        const actionCell = showVerifyCol
          ? `<td><div class="crew-verify-actions">${isRowActive && vs !== 'VERIFIED' ? `<button type="button" class="primary" data-crew-verify="VERIFIED" data-crew-id="${escape(member.id)}">✓ Xác thực</button>` : ''}${isRowActive && vs === 'PENDING' ? `<button type="button" data-crew-verify="REJECTED" data-crew-id="${escape(member.id)}">✕ Từ chối</button>` : ''}${isRowActive && vs === 'VERIFIED' ? `<button type="button" class="danger" data-crew-verify="REVOKED" data-crew-id="${escape(member.id)}">⛔ Thu hồi</button>` : ''}${!isRowActive ? '<small>Đã xóa mềm</small>' : ''}</div></td>`
          : showAdminCol
            ? `<td><div class="crew-verify-actions">${isRowActive
                ? (member.deleteRequested ? `<button type="button" class="danger" data-crew-admin="delete" data-crew-id="${escape(member.id)}">✓ Duyệt xóa</button><button type="button" data-crew-admin="reject-delete" data-crew-id="${escape(member.id)}">✕ Từ chối xóa</button>` : '<small>Chỉ xem (R)</small>')
                : (member.restoreRequested ? `<button type="button" class="primary" data-crew-admin="restore" data-crew-id="${escape(member.id)}">✓ Duyệt khôi phục</button><button type="button" data-crew-admin="reject-restore" data-crew-id="${escape(member.id)}">✕ Từ chối khôi phục</button>` : '<small>Đã xóa mềm</small>')}</div></td>`
            : '';
        return `<tr><td><b>${escape(member.fullName)}</b>${operator}${member.identityNumber ? `<small>CCCD/CMND · ${escape(member.identityNumber)}</small>` : '<small>Chưa khai báo số giấy tờ</small>'}</td><td>${escape(member.phone || 'Chưa có số điện thoại')}<small>${escape(member.email || 'Chưa có email')}</small></td><td>${member.certificateType ? `<span class="crew-cert-type">${escape(member.certificateType)}</span>` : ''}<b>${escape(member.certificateCode || 'Chưa có mã chứng chỉ')}</b><small>${member.certificateExpiry ? `Hết hạn · ${escape(expiryLabel)}` : expiryLabel}</small></td><td><div class="crew-status-stack"><span class="crew-cert-status ${status.tone}">${status.label}</span><span class="crew-cert-status ${vm.tone}">${vm.label}</span></div>${member.verificationNote ? `<small>Ghi chú · ${escape(member.verificationNote)}</small>` : ''}${deleteNote}${restoreNote}</td>${actionCell}</tr>`;
      }).join('')}</tbody></table></div>`
    : '<div class="crew-empty"><b>Chưa có nhân sự Crew</b><p>Chưa có phi công nào được khai báo trong phạm vi này.</p></div>';
  if (showVerifyCol) {
    $('#crewDialogContent').querySelectorAll('[data-crew-verify]').forEach(btn => {
      btn.onclick = () => onVerify(btn.dataset.crewId, btn.dataset.crewVerify, btn);
    });
  }
  if (showAdminCol) {
    $('#crewDialogContent').querySelectorAll('[data-crew-admin]').forEach(btn => {
      btn.onclick = () => onVerify(btn.dataset.crewId, btn.dataset.crewAdmin, btn);
    });
  }
}

function renderRow(row) {
  const id = row.id;
  const active = row.isActive && !row.deletedAt;
  const detail = `<small>${escape(id)}</small>`;
  if (state.tab === 'drones') {
    const reg = row.registrationStatus || 'PENDING';
    const regLabels = {PENDING: 'Chờ duyệt UVIN', APPROVED: 'Đã cấp UVIN', REJECTED: 'Từ chối', REVOKED: 'Đã thu hồi'};
    const regClass = reg === 'APPROVED' ? 'APPROVED' : reg === 'PENDING' ? 'PENDING' : 'REJECTED';
    const uvinStr = row.uvin ? `<b>UVIN: ${escape(row.uvin)}</b>` : '<small>Chưa cấp mã UVIN</small>';
    const noteStr = row.reviewNote ? `<small>Ghi chú: ${escape(row.reviewNote)}</small>` : '';
    const deleteReqStr = row.deleteRequested
      ? `<div style="margin-top:4px;"><span class="badge PENDING">Yêu cầu xóa</span>${row.deleteRequestReason ? `<small>Lý do xóa: ${escape(row.deleteRequestReason)}</small>` : ''}</div>`
      : '';
    const restoreReqStr = row.restoreRequested
      ? `<div style="margin-top:4px;"><span class="badge PENDING">Yêu cầu khôi phục</span>${row.restoreRequestReason ? `<small>Lý do khôi phục: ${escape(row.restoreRequestReason)}</small>` : ''}</div>`
      : '';
    const mgrActions = manager() && active
      ? (reg !== 'APPROVED' ? actionButton('drone-review:APPROVED', id, '✓ Duyệt & Cấp UVIN') : '')
        + (reg === 'PENDING' ? actionButton('drone-review:REJECTED', id, '✕ Từ chối') : '')
        + (reg === 'APPROVED' ? actionButton('drone-review:REVOKED', id, '⛔ Thu hồi mã') : '')
      : '';
    const opActions = operator() && row.owner?.id === state.me?.id
      ? (active
          ? actionButton('edit', id, 'Sửa') + (row.deleteRequested ? actionButton('cancel-delete-request', id, 'Hủy yêu cầu xóa') : actionButton('request-delete', id, 'Yêu cầu xóa'))
          : (row.restoreRequested ? actionButton('cancel-restore-request', id, 'Hủy yêu cầu khôi phục') : actionButton('request-restore', id, 'Yêu cầu khôi phục')))
      : '';
    const admActions = admin()
      ? (active
          ? (row.deleteRequested ? actionButton('delete', id, '✓ Duyệt xóa') + actionButton('reject-delete', id, '✕ Từ chối xóa') : '')
          : (row.restoreRequested ? actionButton('restore', id, '✓ Duyệt khôi phục') + actionButton('reject-restore', id, '✕ Từ chối khôi phục') : ''))
      : '';
    const actions = (opActions + admActions + mgrActions) || '<small>Chỉ xem (R)</small>';
    return `<td>${escape(row.serialNumber)}${detail}${uvinStr}<div><span class="badge ${regClass}">${regLabels[reg] || reg}</span></div>${noteStr}${deleteReqStr}${restoreReqStr}</td><td>${escape(row.model)}<small>${escape(droneTypes[row.droneType] || 'Chưa khai báo loại')}</small><small>${escape(row.owner.companyName || row.owner.fullName)}</small></td><td>${row.maxFlightTime} phút · ${row.maxSpeed} m/s</td><td>${actions}</td>`;
  }
  if (state.tab === 'flights') {
    let actions = '';
    if (active && admin()) {
      if (row.status === 'PENDING') {
        actions += actionButton('status:APPROVED', id, 'Duyệt') + actionButton('status:REJECTED', id, 'Từ chối');
      } else if (['APPROVED', 'ACTIVE'].includes(row.status)) {
        actions += actionButton('revoke', id, 'Thu hồi phép bay');
      }
    }
    if (active && operator() && row.operator.id === state.me.id) {
      if (row.status === 'APPROVED') {
        actions += actionButton('status:ACTIVE', id, '▶ Bắt đầu');
        if (new Date(row.startTime) > new Date()) {
          actions += actionButton('cancel', id, 'Hủy kế hoạch');
        }
      } else if (row.status === 'ACTIVE') {
        const isPaused = state.pausedFlights.has(id);
        const isCompleted = state.completedFlights.has(id);
        actions += actionButton('toggle-pause', id, isPaused ? '▶ Resume' : '⏸ Pause');
        actions += actionButton(
          'status:COMPLETED',
          id,
          '■ Kết thúc',
          isCompleted
            ? 'title="UAV đã hoàn thành lộ trình, bấm để kết thúc chuyến bay"'
            : 'disabled style="opacity:0.4;cursor:not-allowed;" title="Chỉ bấm được khi UAV đã hoàn thành bay"'
        );
        actions += actionButton('track-uav', id, '🗺️ Xem lộ trình bay');
      } else if (row.status === 'COMPLETED') {
        actions += actionButton('track-uav', id, '🗺️ Xem lộ trình bay');
      } else if (row.status === 'PENDING' && new Date(row.startTime) > new Date()) {
        actions += actionButton('cancel', id, 'Hủy kế hoạch');
      }
    }
    if (!active && admin()) actions += actionButton('restore', id, 'Khôi phục');
    if (staff()) {
      if (active && ['APPROVED', 'ACTIVE', 'COMPLETED'].includes(row.status)) {
        actions += actionButton('track-uav', id, '🗺️ Xem lộ trình & UAV');
        actions += actionButton('download-plan', id, 'Tải lộ trình đã duyệt');
      }
      actions += actionButton('integration', id, 'Xem chuyển dữ liệu');
    }
    const jsonBlock = staff()
      ? `<details><summary>JSON quỹ đạo 4D</summary><pre>${escape(prettyJson(row.trajectoryJson))}</pre></details>`
      : '';
    const crewNote = (row.crewMemberName || row.assignedCertificateCode)
      ? `<small>Phi công: ${escape(row.crewMemberName || '—')}${row.assignedCertificateCode ? ' · Chứng chỉ: ' + escape(row.assignedCertificateCode) + (row.assignedCertificateType ? ' (' + escape(row.assignedCertificateType) + ')' : '') : ''}</small>`
      : '';
    return `<td>${escape(row.drone.serialNumber)}${detail}<small>${escape(row.operator.companyName || row.operator.fullName)}</small>${crewNote}${row.submissionId ? `<small>Đợt gửi ${escape(row.submissionId)} · ${escape(row.uavCount)} UAV, duyệt riêng từng UAV</small>` : ''}</td><td><b>${escape(routeName(row))}</b><small>Cất cánh ${escape(formatTime(row.startTime))}</small><small>Hạ cánh ${escape(formatTime(row.endTime))}</small></td><td><span class="badge ${row.status}">${labels[row.status]}</span>${row.reviewedAt ? `<small>Xét duyệt ${escape(formatTime(row.reviewedAt))}</small>` : ''}${row.reviewedBy ? `<small>Người xét duyệt: ${escape(row.reviewedBy)}</small>` : ''}${row.reviewNote ? `<p class="review-note">${escape(row.reviewNote)}</p>` : ''}<details><summary>Xem lộ trình · ${escape(row.altitudeReference || 'AMSL')}</summary>${routePreview(row)}${jsonBlock}</details></td><td>${actions}</td>`;
  }
  if (state.tab === 'crew') {
    const vs = row.verificationStatus || 'PENDING';
    const mgrActions = manager() && active
      ? (vs !== 'VERIFIED' ? actionButton('crew-verify:VERIFIED', id, '✓ Xác thực') : '')
        + (vs === 'PENDING' ? actionButton('crew-verify:REJECTED', id, '✕ Từ chối') : '')
        + (vs === 'VERIFIED' ? actionButton('crew-verify:REVOKED', id, '⛔ Thu hồi') : '')
      : '';
    const opActions = businessOperator() && row.operatorId === state.me?.id
      ? (active
          ? actionButton('edit', id, 'Sửa') + (row.deleteRequested ? actionButton('cancel-delete-request', id, 'Hủy yêu cầu xóa') : actionButton('request-delete', id, 'Yêu cầu xóa'))
          : (row.restoreRequested ? actionButton('cancel-restore-request', id, 'Hủy yêu cầu khôi phục') : actionButton('request-restore', id, 'Yêu cầu khôi phục')))
      : '';
    const admActions = admin()
      ? (active
          ? (row.deleteRequested ? actionButton('delete', id, '✓ Duyệt xóa') + actionButton('reject-delete', id, '✕ Từ chối xóa') : '')
          : (row.restoreRequested ? actionButton('restore', id, '✓ Duyệt khôi phục') + actionButton('reject-restore', id, '✕ Từ chối khôi phục') : ''))
      : '';
    const actions = (opActions + admActions + mgrActions) || '<small>Chỉ xem (R)</small>';
    const certBadge = row.certificateType ? `<span class="badge APPROVED">${escape(row.certificateType)}</span> ` : '';
    const certInfo = row.certificateCode ? `<b>${escape(row.certificateCode)}</b>` : '<small>Chưa khai báo mã</small>';
    const expiryInfo = row.certificateExpiry ? `<small>Hết hạn: ${escape(row.certificateExpiry)}</small>` : '';
    const vsLabels = {PENDING: 'Chờ xác thực', VERIFIED: 'Đã xác thực', REJECTED: 'Từ chối', REVOKED: 'Đã thu hồi'};
    const vsClass = vs === 'VERIFIED' ? 'APPROVED' : vs === 'PENDING' ? 'PENDING' : 'REJECTED';
    const vsNote = row.verificationNote ? `<small>Lý do/Ghi chú: ${escape(row.verificationNote)}</small>` : '';
    const deleteReqStr = row.deleteRequested
      ? `<div style="margin-top:4px;"><span class="badge PENDING">Yêu cầu xóa</span>${row.deleteRequestReason ? `<small>Lý do xóa: ${escape(row.deleteRequestReason)}</small>` : ''}</div>`
      : '';
    const restoreReqStr = row.restoreRequested
      ? `<div style="margin-top:4px;"><span class="badge PENDING">Yêu cầu khôi phục</span>${row.restoreRequestReason ? `<small>Lý do khôi phục: ${escape(row.restoreRequestReason)}</small>` : ''}</div>`
      : '';
    return `<td><b>${escape(row.fullName)}</b>${detail}${row.identityNumber ? `<small>CCCD: ${escape(row.identityNumber)}</small>` : ''}${staff() && row.operatorName ? `<small>Doanh nghiệp: ${escape(row.operatorName)}</small>` : ''}</td><td>${escape(row.phone || '—')}<small>${escape(row.email || '')}</small></td><td>${certBadge}${certInfo}${expiryInfo}<div><span class="badge ${vsClass}">${vsLabels[vs] || vs}</span></div>${vsNote}${deleteReqStr}${restoreReqStr}</td><td>${actions}</td>`;
  }
  if (state.tab === 'safety') {
    const actions = manager()
      ? (active ? actionButton('edit', id, 'Sửa') + actionButton('delete', id, 'Xóa mềm') : actionButton('restore', id, 'Khôi phục'))
      : '<small>Chỉ xem (R)</small>';
    const autoBadge = row.allowAutoApproveGreenZone
      ? `<span class="badge APPROVED">Auto-approve ≤ ${row.autoApproveMaxAltitudeM}m</span>`
      : '<span class="badge PENDING">Duyệt thủ công toàn bộ</span>';
    const certRule = row.requireCertForRestricted ? 'Bắt buộc chứng chỉ vùng hạn chế' : 'Không ép chứng chỉ';
    return `<td><b>${escape(row.code)}</b>${detail}<b>${escape(row.name)}</b><small>${escape(row.description || '')}</small></td><td>Ngang: <b>${row.horizontalSeparationM} m</b><small>Dọc: ${row.verticalSeparationM} m · Đệm: ${row.timeBufferSec} s</small></td><td>Trần tối đa: <b>${row.maxAllowedAltitudeM} m AGL</b><div style="margin-top:6px;">${autoBadge}</div><small>${certRule}</small></td><td>${actions}</td>`;
  }
  if (state.tab === 'geozones') {
    const zoneClass = row.zoneType === 'NFZ' ? 'REJECTED' : row.zoneType === 'TFR_UVR' ? 'FAILED' : 'PENDING';
    const actions = manager()
      ? (active ? actionButton('edit', id, 'Sửa') + actionButton('delete', id, 'Xóa mềm') : actionButton('restore', id, 'Khôi phục'))
      : '<small>Chỉ xem (R)</small>';
    const windowStr = (row.effectiveFrom || row.effectiveTo)
      ? `<small>Hiệu lực: ${row.effectiveFrom ? escape(formatTime(row.effectiveFrom)) : '...'} → ${row.effectiveTo ? escape(formatTime(row.effectiveTo)) : '...'}</small>`
      : '<small>Hiệu lực thường xuyên</small>';
    return `<td><b>${escape(row.code)}</b>${detail}<span class="badge ${zoneClass}">${escape(row.zoneType)} · ${escape(row.category)}</span></td><td><b>${escape(row.name)}</b><small>${escape(row.description || '')}</small>${windowStr}</td><td>${row.centerLat}, ${row.centerLng}<small>Bán kính ${row.radiusMeters} m · Trần ${row.minAltitudeM}–${row.maxAltitudeM} m AGL</small></td><td>${actions}</td>`;
  }
  if (state.tab === 'users') {
    const crewBtn = row.accountType === 'BUSINESS' ? actionButton('view-crew', id, '👥 Xem Crew') : '';
    const isOperatorRow = row.role?.code === 'OPERATOR';
    const adminActions = admin() && active && id !== state.me.id
      ? actionButton(row.isLocked ? 'unlock' : 'lock', id, row.isLocked ? 'Mở khóa' : 'Khóa')
        + (isOperatorRow
            ? (row.deleteRequested ? actionButton('delete', id, '✓ Duyệt xóa') + actionButton('reject-delete', id, '✕ Từ chối xóa') : '')
            : actionButton('delete', id, 'Xóa mềm'))
      : '';
    const deleteReqStr = row.deleteRequested
      ? `<div style="margin-top:4px;"><span class="badge PENDING">Yêu cầu xóa</span>${row.deleteRequestReason ? `<small>Lý do: ${escape(row.deleteRequestReason)}</small>` : ''}</div>`
      : '';
    const actions = (crewBtn + adminActions) || '<small>Chỉ xem (R)</small>';
    return `<td><div class="user-cell">${avatarHtml(row.avatarUrl, row.companyName || row.fullName, 'avatar-sm')}<div><b>${escape(row.username)}</b>${detail}</div></div></td><td>${escape(row.companyName || row.fullName)}<small>${row.accountType === 'BUSINESS' ? 'Doanh nghiệp · ' + escape(row.taxCode) : 'Cá nhân'}</small><small>${escape(row.email)}</small>${deleteReqStr}</td><td>${escape(row.role.code)}<small>${row.isLocked ? 'Đang khóa' : 'Không khóa'}</small></td><td>${actions}</td>`;
  }
  if (state.tab === 'roles') {
    const actions = active ? actionButton('edit', id, 'Sửa') + (!row.isSystem ? actionButton('delete', id, 'Xóa mềm') : '') : actionButton('restore', id, 'Khôi phục');
    return `<td>${escape(row.code)}${detail}</td><td>${escape(row.name)}<small>${escape(row.description)}</small></td><td>${row.isSystem ? 'Vai trò hệ thống' : 'Vai trò tùy chỉnh'}</td><td>${actions}</td>`;
  }
  if (state.tab === 'integrations') {
    return `<td>${escape(formatTime(row.createdAt))}<small>${escape(row.id)}</small></td><td>${escape(targetLabels[row.target] || row.target)}<small>${escape(row.eventType)}</small><small>Kế hoạch ${escape(row.flightId)}</small></td><td><span class="badge ${escape(row.status)}">${escape(deliveryLabels[row.status] || row.status)}</span><small>${escape(row.attempts)} lần gửi</small>${row.lastError ? `<small>${escape(row.lastError)}</small>` : ''}</td><td>${actionButton('delivery-details', id, 'Xem bản tin')}${admin() && !['DELIVERED', 'SUPERSEDED'].includes(row.status) ? actionButton('retry', id, 'Gửi lại') : ''}</td>`;
  }
  return `<td>${escape(formatTime(row.createdAt))}</td><td>${escape(row.user?.username || 'Hệ thống')}</td><td>${escape(row.actionType)}</td><td>${escape(row.details)}</td>`;
}

async function load() {
  if (!state.me) return;
  if (state.tab === 'monitoring' || state.tab === 'profile') {
    if (state.tab === 'profile') fillProfile();
    return;
  }
  const generation = state.generation, loadId = ++state.loadId;
  const requestedTab = state.tab;
  const params = new URLSearchParams({page: state.page, size: $('#sizeFilter').value, sort: $('#sortFilter').value, isActive: $('#activeFilter').value});
  let path = '/' + (requestedTab === 'logs' && !staff() ? 'logs/my' : (requestedTab === 'safety' ? 'safety-configs' : requestedTab));
  const keyword = $('#keyword').value.trim();
  if (keyword && requestedTab === 'drones') { path += '/search'; params.set('serialNumber', keyword); }
  if (keyword && ['users', 'geozones', 'crew', 'safety', 'flights', 'logs'].includes(requestedTab)) params.set('keyword', keyword);
  if (requestedTab === 'drones' && $('#droneRegFilter')?.value) params.set('registrationStatus', $('#droneRegFilter').value);
  if (requestedTab === 'geozones') {
    if ($('#zoneTypeFilter')?.value) params.set('zoneType', $('#zoneTypeFilter').value);
    if ($('#zoneCategoryFilter')?.value) params.set('category', $('#zoneCategoryFilter').value);
  }
  if (requestedTab === 'users' && $('#lockedFilter').value) params.set('isLocked', $('#lockedFilter').value);
  if (requestedTab === 'flights' && $('#flightFilter').value) params.set('status', $('#flightFilter').value);
  if (requestedTab === 'logs' && staff() && $('#logActionFilter')?.value) params.set('type', $('#logActionFilter').value);
  let result;
  try {
    if (requestedTab === 'integrations') {
      const filter = $('#integrationFilter').value;
      const deliveries = await api('/integrations' + (filter ? '?status=' + encodeURIComponent(filter) : ''));
      if (state.tab !== requestedTab || generation !== state.generation || loadId !== state.loadId) return;
      const size = Number($('#sizeFilter').value);
      const totalPages = Math.ceil(deliveries.length / size);
      state.page = Math.min(state.page, Math.max(0, totalPages - 1));
      result = {content: deliveries.slice(state.page * size, (state.page + 1) * size), page: state.page, totalPages, totalElements: deliveries.length};
    } else result = await api(path + '?' + params);
  } catch (err) {
    if (state.tab === requestedTab && generation === state.generation && loadId === state.loadId) {
      $('#list').innerHTML = `<p class="empty">Không tải được dữ liệu: ${escape(err.message)}</p>`;
    }
    throw err;
  }
  if (state.tab !== requestedTab || generation !== state.generation || loadId !== state.loadId) return;
  state.rows = result.content;
  state.totalPages = result.totalPages;
  const headings = {
    drones: ['Số sê-ri', 'Phương tiện / Chủ sở hữu', 'Thông số', 'Thao tác'],
    crew: ['Họ tên / Doanh nghiệp', 'Liên hệ', 'Chứng chỉ cơ bản', 'Thao tác'],
    flights: ['Phương tiện / Người vận hành', 'Lộ trình / Thời gian', 'Trạng thái / Kết quả duyệt', 'Thao tác'],
    geozones: ['Mã vùng / Loại', 'Tên & Mô tả vùng', 'Tâm / Bán kính / Trần bay', 'Thao tác'],
    safety: ['Mã / Tên cấu hình', 'Tham số tách biệt', 'Trần bay & Quy tắc', 'Thao tác'],
    users: ['Tên đăng nhập', 'Người dùng', 'Vai trò / Trạng thái', 'Thao tác'],
    roles: ['Mã vai trò', 'Thông tin', 'Loại', 'Thao tác'],
    logs: ['Thời gian', 'Người thực hiện', 'Hành động', 'Chi tiết'],
    integrations: ['Thời gian / Bản tin', 'Đầu nhận / Kế hoạch', 'Trạng thái', 'Thao tác']
  }[state.tab];
  $('#list').innerHTML = result.content.length ? `<table><thead><tr>${headings.map(heading => `<th>${heading}</th>`).join('')}</tr></thead><tbody>${result.content.map(row => `<tr>${renderRow(row)}</tr>`).join('')}</tbody></table>` : '<p class="empty">Chưa có dữ liệu phù hợp.</p>';
  $('#pageInfo').textContent = `Trang ${result.totalPages ? result.page + 1 : 0}/${result.totalPages} · ${result.totalElements} bản ghi`;
  $('#previous').disabled = state.page === 0;
  $('#next').disabled = state.page + 1 >= result.totalPages;
  if (requestedTab === 'logs' && staff()) await loadLogSummary();
  await loadStaffSummary();
  ensureFlightLivePolling();
}

document.querySelectorAll('[data-auth]').forEach(button => button.addEventListener('click', () => {
  document.querySelectorAll('[data-auth]').forEach(element => element.classList.toggle('active', element.dataset.auth === button.dataset.auth));
  $('#loginForm').hidden = button.dataset.auth !== 'login';
  $('#registerForm').hidden = button.dataset.auth !== 'register';
  notice('');
}));

function updateRegistrationType() {
  const business = $('#registerForm [name="accountType"]:checked').value === 'BUSINESS';
  $('#individualFields').hidden = business;
  $('#individualFields').disabled = business;
  $('#businessFields').hidden = !business;
  $('#businessFields').disabled = !business;
  $('#registerForm [name="address"]').required = business;
}
document.querySelectorAll('#registerForm [name="accountType"]').forEach(input => input.addEventListener('change', updateRegistrationType));
updateRegistrationType();

for (const type of ['login', 'register']) $('#' + type + 'Form').addEventListener('submit', event => {
  event.preventDefault();
  const form = event.currentTarget;
  run(async () => {
    const data = formData(form);
    if (type === 'register' && data.password !== data.confirmPassword) throw new Error('Mật khẩu xác nhận không khớp');
    delete data.confirmPassword;
    const me = await api('/auth/' + type, 'POST', data);
    form.reset();
    if (type === 'register') updateRegistrationType();
    await enter(me);
  }, event.submitter);
});

$('#logout').onclick = () => run(async () => { await api('/auth/logout', 'POST'); showAuth(); });
document.querySelectorAll('[data-tab]').forEach(button => button.onclick = () => run(() => tab(button.dataset.tab), button));
document.querySelectorAll('[data-jump]').forEach(button => button.onclick = () => run(() => tab(button.dataset.jump), button));
document.querySelectorAll('[data-reset]').forEach(button => button.onclick = () => {
  const form = $('#' + button.dataset.reset); form.reset(); form.elements.id.value = '';
  if (button.dataset.reset === 'droneForm' && !operator()) $('#droneFormCard').hidden = true;
});

for (const [name, path] of [['drone', 'drones'], ['crew', 'crew'], ['user', 'users'], ['role', 'roles'], ['geozone', 'geozones'], ['safety', 'safety-configs']]) $('#' + name + 'Form').addEventListener('submit', event => {
  event.preventDefault();
  const form = event.currentTarget;
  run(async () => {
    const data = formData(form), id = data.id;
    delete data.id;
    if (name === 'crew') {
      if (!data.certificateExpiry) delete data.certificateExpiry;
      if (!data.certificateType) delete data.certificateType;
    }
    if (name === 'drone') {
      data.maxFlightTime = Number(data.maxFlightTime); data.maxSpeed = Number(data.maxSpeed);
      if (!droneTypes[data.droneType]) throw new Error('Vui lòng chọn loại UAV.');
      if (!Number.isSafeInteger(data.maxFlightTime) || data.maxFlightTime < 1) throw new Error('Thời gian bay phải là số phút nguyên lớn hơn 0.');
      if (!Number.isFinite(data.maxSpeed) || data.maxSpeed <= 0) throw new Error('Tốc độ tối đa phải lớn hơn 0 m/s.');
    }
    if (name === 'geozone') {
      data.centerLat = Number(data.centerLat); data.centerLng = Number(data.centerLng);
      data.radiusMeters = Number(data.radiusMeters);
      data.minAltitudeM = Number(data.minAltitudeM || 0); data.maxAltitudeM = Number(data.maxAltitudeM || 120);
      data.effectiveFrom = data.effectiveFrom ? parseLocalUtcIso(data.effectiveFrom) : null;
      data.effectiveTo = data.effectiveTo ? parseLocalUtcIso(data.effectiveTo) : null;
    }
    if (name === 'safety') {
      data.horizontalSeparationM = Number(data.horizontalSeparationM);
      data.verticalSeparationM = Number(data.verticalSeparationM);
      data.timeBufferSec = Number(data.timeBufferSec);
      data.maxAllowedAltitudeM = Number(data.maxAllowedAltitudeM);
      data.autoApproveMaxAltitudeM = Number(data.autoApproveMaxAltitudeM);
      data.allowAutoApproveGreenZone = String(data.allowAutoApproveGreenZone) === 'true';
      data.requireCertForRestricted = String(data.requireCertForRestricted) === 'true';
    }
    if (name === 'user' && !data.password) delete data.password;
    await api('/' + path + (id ? '/' + id : ''), id ? 'PUT' : 'POST', data);
    form.reset(); form.elements.id.value = '';
    if (name === 'drone' && !operator()) $('#droneFormCard').hidden = true;
    await choices(); await load(); notice('Đã lưu thông tin.');
  }, event.submitter);
});

if ($('#fillStaticNfz')) {
  $('#fillStaticNfz').onclick = () => {
    const f = $('#geozoneForm');
    f.elements.code.value = 'NFZ-GOV-' + String(Date.now()).slice(-4);
    f.elements.name.value = 'Vùng cấm bay bảo vệ cơ quan trọng yếu';
    f.elements.zoneType.value = 'NFZ';
    f.elements.category.value = 'STATIC';
    f.elements.centerLat.value = '16.0772';
    f.elements.centerLng.value = '108.2241';
    f.elements.radiusMeters.value = '400';
    f.elements.minAltitudeM.value = '0';
    f.elements.maxAltitudeM.value = '300';
    f.elements.effectiveFrom.value = '';
    f.elements.effectiveTo.value = '';
    f.elements.description.value = 'Vùng cấm bay tĩnh bảo vệ khu vực hành chính trung tâm.';
    notice('Đã điền mẫu NFZ tĩnh.');
  };
}
if ($('#fillDynamicTfr')) {
  $('#fillDynamicTfr').onclick = () => {
    const f = $('#geozoneForm');
    const now = Date.now();
    f.elements.code.value = 'UVR-EMG-' + String(now).slice(-4);
    f.elements.name.value = 'Vùng hạn chế khẩn cấp sự kiện / cứu hộ';
    f.elements.zoneType.value = 'TFR_UVR';
    f.elements.category.value = 'DYNAMIC';
    f.elements.centerLat.value = '16.0612';
    f.elements.centerLng.value = '108.2245';
    f.elements.radiusMeters.value = '600';
    f.elements.minAltitudeM.value = '0';
    f.elements.maxAltitudeM.value = '150';
    f.elements.effectiveFrom.value = formatLocalDateTime(new Date(now));
    f.elements.effectiveTo.value = formatLocalDateTime(new Date(now + 2 * 60 * 60 * 1000));
    f.elements.description.value = 'Hạn chế bay khẩn cấp 2 giờ theo chỉ đạo điều hành không phận.';
    notice('Đã điền nhanh mẫu UVR/TFR khẩn cấp (2 giờ).');
  };
}
if ($('#fillSafetyPreset')) {
  $('#fillSafetyPreset').onclick = () => {
    const f = $('#safetyForm');
    if (!f.elements.code.value) f.elements.code.value = 'URBAN-STD-' + String(Date.now()).slice(-4);
    if (!f.elements.name.value) f.elements.name.value = 'Ngưỡng an toàn tiêu chuẩn đô thị';
    f.elements.horizontalSeparationM.value = '50';
    f.elements.verticalSeparationM.value = '20';
    f.elements.timeBufferSec.value = '60';
    f.elements.maxAllowedAltitudeM.value = '120';
    f.elements.autoApproveMaxAltitudeM.value = '50';
    f.elements.allowAutoApproveGreenZone.value = 'true';
    f.elements.requireCertForRestricted.value = 'true';
    if (!f.elements.description.value) f.elements.description.value = 'Khoảng cách tách biệt tối thiểu 50m ngang / 20m dọc; trần bay tối đa 120m AGL; auto-approve vùng xanh <= 50m.';
    notice('Đã nạp thông số ngưỡng an toàn chuẩn.');
  };
}

$('#dronePreset').onclick = () => {
  const form = $('#droneForm');
  const profiles = {MULTIROTOR: {maxFlightTime: 25, maxSpeed: 20}, FIXED_WING: {maxFlightTime: 60, maxSpeed: 30}, HYBRID: {maxFlightTime: 45, maxSpeed: 26}};
  const profile = profiles[form.elements.droneType.value];
  if (!profile) { notice('Chọn loại UAV trước khi điền thông số mô phỏng.'); return; }
  for (const [key, value] of Object.entries(profile)) if (!form.elements[key].value) form.elements[key].value = value;
  notice('Đã điền các ô thông số còn trống bằng cấu hình mô phỏng của đề tài.');
};

function updateUavCount() {
  $('#uavCount').textContent = `Đã chọn ${$('#droneSelect').selectedOptions.length} UAV`;
}
$('#droneSelect').onchange = updateUavCount;
if ($('#crewSelect')) {
  $('#crewSelect').onchange = () => {
    const selected = state.myCrew.find(m => m.id === $('#crewSelect').value);
    if (selected && selected.certificateCode && $('#flightCertCode')) {
      $('#flightCertCode').value = selected.certificateCode;
    }
  };
}

function formatLocalDateTime(date) {
  const utc7 = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  return utc7.toISOString().slice(0, 16);
}

function parseLocalUtcIso(timeStr) {
  const raw = String(timeStr || '').trim();
  if (!raw) return null;
  const normalized = raw.length === 16 ? raw + ':00+07:00' : (raw.includes('+') || raw.endsWith('Z') ? raw : raw + '+07:00');
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function showFlightError(message, focusEl) {
  const errBox = $('#flightFormError');
  if (errBox) {
    errBox.textContent = message || '';
    errBox.hidden = !message;
  }
  if (message && focusEl && typeof focusEl.focus === 'function') focusEl.focus();
}

function syncEndpointWaypointTimes() {
  const form = $('#flightForm');
  const rows = Array.from(document.querySelectorAll('#waypoints .waypoint'));
  if (!form || rows.length < 2) return;
  const startVal = form.elements.startTime.value;
  const endVal = form.elements.endTime.value;
  const firstInput = rows[0].querySelector('input[data-field="time"]');
  const lastInput = rows[rows.length - 1].querySelector('input[data-field="time"]');
  if (startVal && firstInput) firstInput.value = startVal;
  if (endVal && lastInput) lastInput.value = endVal;
}

function addWaypoint() {
  const row = document.createElement('div');
  row.className = 'waypoint';
  row.innerHTML = '<label>Vĩ độ<input data-field="latitude" type="number" min="-90" max="90" step="any" required></label><label>Kinh độ<input data-field="longitude" type="number" min="-180" max="180" step="any" required></label><label>Độ cao (m AGL)<input data-field="altitude" type="number" min="0" max="120" step="any" required></label><label>Thời gian (UTC+7)<input data-field="time" type="datetime-local" required></label><button type="button" aria-label="Xóa waypoint">×</button>';
  row.querySelector('button').onclick = () => {
    if ($('#waypoints').children.length > 2) { row.remove(); syncEndpointWaypointTimes(); }
    else notice('Cần ít nhất 2 waypoint.', true);
  };
  $('#waypoints').append(row);
  syncEndpointWaypointTimes();
}
$('#addWaypoint').onclick = addWaypoint;
addWaypoint(); addWaypoint();

$('#flightForm').elements.startTime.addEventListener('change', syncEndpointWaypointTimes);
$('#flightForm').elements.endTime.addEventListener('change', syncEndpointWaypointTimes);

$('#fillSampleRoute').onclick = () => {
  const form = $('#flightForm');
  showFlightError('');
  if ($('#droneSelect').options.length > 0 && $('#droneSelect').selectedOptions.length === 0) {
    $('#droneSelect').options[0].selected = true;
    updateUavCount();
  }
  const now = Date.now();
  const startLocal = formatLocalDateTime(new Date(now + 5 * 60 * 1000));
  const midLocal = formatLocalDateTime(new Date(now + 12 * 60 * 1000));
  const endLocal = formatLocalDateTime(new Date(now + 20 * 60 * 1000));
  form.elements.departureName.value = 'Vertiport Cầu Rồng (Mặt đất), Đà Nẵng';
  form.elements.destinationName.value = 'Công viên Bờ Đông (Mặt đất), Đà Nẵng';
  form.elements.startTime.value = startLocal;
  form.elements.endTime.value = endLocal;

  const wpBox = $('#waypoints');
  while (wpBox.children.length > 3) wpBox.lastElementChild.remove();
  while (wpBox.children.length < 3) addWaypoint();
  const samplePts = [
    {latitude: '16.0612', longitude: '108.2245', altitude: '78', time: startLocal},
    {latitude: '16.0612', longitude: '108.2253', altitude: '82', time: midLocal},
    {latitude: '16.0646', longitude: '108.2278', altitude: '84', time: endLocal}
  ];
  Array.from(wpBox.querySelectorAll('.waypoint')).forEach((row, idx) => {
    const sample = samplePts[idx];
    for (const [k, v] of Object.entries(sample)) {
      const inp = row.querySelector(`input[data-field="${k}"]`);
      if (inp) inp.value = v;
    }
  });
  notice('Đã điền lộ trình mẫu Đà Nẵng (Vertiport Cầu Rồng → Trên vòm Cầu Rồng → Công viên Bờ Đông). Nhấn "Nộp kế hoạch chờ duyệt" để gửi.');
};

$('#flightForm').addEventListener('submit', event => {
  event.preventDefault();
  const form = event.currentTarget;
  showFlightError('');
  run(async () => {
    const data = formData(form);
    const select = $('#droneSelect');
    if (select.selectedOptions.length === 0 && select.options.length === 1) {
      select.options[0].selected = true;
      updateUavCount();
    }
    data.droneIds = Array.from(select.selectedOptions, option => option.value);
    if (!data.droneIds.length) {
      const msg = select.options.length
        ? 'Vui lòng chọn ít nhất một UAV tham gia trong danh sách.'
        : 'Tài khoản chưa có UAV nào. Hãy khai báo UAV ở tab Phương tiện trước.';
      showFlightError(msg, select);
      throw new Error(msg);
    }
    if (data.droneIds.length > 50) {
      const msg = 'Mỗi đợt gửi có tối đa 50 UAV.';
      showFlightError(msg, select);
      throw new Error(msg);
    }

    data.departureName = String(data.departureName || '').trim();
    data.destinationName = String(data.destinationName || '').trim();
    if (!data.departureName) {
      const msg = 'Vui lòng nhập Điểm đi.';
      showFlightError(msg, form.elements.departureName);
      throw new Error(msg);
    }
    if (!data.destinationName) {
      const msg = 'Vui lòng nhập Điểm đến.';
      showFlightError(msg, form.elements.destinationName);
      throw new Error(msg);
    }

    const startUtc = parseLocalUtcIso(data.startTime);
    const endUtc = parseLocalUtcIso(data.endTime);
    if (!startUtc) {
      const msg = 'Vui lòng chọn giờ Cất cánh dự kiến (UTC+7).';
      showFlightError(msg, form.elements.startTime);
      throw new Error(msg);
    }
    if (!endUtc) {
      const msg = 'Vui lòng chọn giờ Hạ cánh dự kiến (UTC+7).';
      showFlightError(msg, form.elements.endTime);
      throw new Error(msg);
    }
    const startMs = Date.parse(startUtc), endMs = Date.parse(endUtc);
    if (startMs <= Date.now()) {
      const msg = 'Giờ cất cánh dự kiến phải lớn hơn thời điểm hiện tại (ở tương lai).';
      showFlightError(msg, form.elements.startTime);
      throw new Error(msg);
    }
    if (endMs <= startMs) {
      const msg = 'Giờ hạ cánh phải sau giờ cất cánh.';
      showFlightError(msg, form.elements.endTime);
      throw new Error(msg);
    }

    const rows = Array.from(document.querySelectorAll('#waypoints .waypoint'));
    if (rows.length < 2) {
      const msg = 'Cần ít nhất 2 waypoint (điểm đi và điểm đến).';
      showFlightError(msg);
      throw new Error(msg);
    }
    // Auto-fill missing waypoint times cleanly
    rows.forEach((row, idx) => {
      const tInput = row.querySelector('input[data-field="time"]');
      if (tInput && !tInput.value) {
        if (idx === 0) tInput.value = data.startTime;
        else if (idx === rows.length - 1) tInput.value = data.endTime;
        else {
          const interpMs = startMs + ((endMs - startMs) * idx) / (rows.length - 1);
          tInput.value = formatLocalDateTime(new Date(interpMs));
        }
      }
    });

    const points = rows.map((row, idx) => {
      const latInput = row.querySelector('input[data-field="latitude"]');
      const lonInput = row.querySelector('input[data-field="longitude"]');
      const altInput = row.querySelector('input[data-field="altitude"]');
      const timeInput = row.querySelector('input[data-field="time"]');
      const parseNum = (inp, label) => {
        const raw = String(inp?.value ?? '').trim().replace(',', '.');
        if (!raw) {
          const msg = `Waypoint ${idx + 1}: Vui lòng nhập ${label}.`;
          showFlightError(msg, inp);
          throw new Error(msg);
        }
        const num = Number(raw);
        if (!Number.isFinite(num)) {
          const msg = `Waypoint ${idx + 1}: Giá trị ${label} không hợp lệ.`;
          showFlightError(msg, inp);
          throw new Error(msg);
        }
        return num;
      };
      const latitude = parseNum(latInput, 'Vĩ độ');
      const longitude = parseNum(lonInput, 'Kinh độ');
      const altitude = parseNum(altInput, 'Độ cao (m AGL)');
      if (Math.abs(latitude) > 90) {
        const msg = `Waypoint ${idx + 1}: Vĩ độ phải trong khoảng -90 đến 90.`;
        showFlightError(msg, latInput);
        throw new Error(msg);
      }
      if (Math.abs(longitude) > 180) {
        const msg = `Waypoint ${idx + 1}: Kinh độ phải trong khoảng -180 đến 180.`;
        showFlightError(msg, lonInput);
        throw new Error(msg);
      }
      if (altitude < 0 || altitude > 120) {
        const msg = `Waypoint ${idx + 1}: Độ cao mô phỏng phải từ 0 đến 120 m AGL.`;
        showFlightError(msg, altInput);
        throw new Error(msg);
      }
      const timeIso = parseLocalUtcIso(timeInput?.value);
      if (!timeIso) {
        const msg = `Waypoint ${idx + 1}: Vui lòng chọn Thời gian (UTC+7).`;
        showFlightError(msg, timeInput);
        throw new Error(msg);
      }
      return {latitude, longitude, altitude, time: timeIso, _ms: Date.parse(timeIso), _el: timeInput};
    });

    for (let i = 0; i < points.length; i++) {
      if (points[i]._ms < startMs || points[i]._ms > endMs) {
        const msg = `Waypoint ${i + 1}: Thời gian phải nằm trong khoảng từ giờ cất cánh đến hạ cánh.`;
        showFlightError(msg, points[i]._el);
        throw new Error(msg);
      }
      if (i > 0 && points[i]._ms <= points[i - 1]._ms) {
        const msg = `Waypoint ${i + 1}: Thời gian phải lớn hơn Waypoint ${i}.`;
        showFlightError(msg, points[i]._el);
        throw new Error(msg);
      }
    }
    if (points[0]._ms !== startMs || points[points.length - 1]._ms !== endMs) {
      const msg = 'Thời gian waypoint đầu/cuối phải khớp với giờ cất/hạ cánh.';
      showFlightError(msg, points[0]._el);
      throw new Error(msg);
    }

    const cleanPoints = points.map(({latitude, longitude, altitude, time}) => ({latitude, longitude, altitude, time}));
    data.startTime = startUtc;
    data.endTime = endUtc;
    data.trajectoryJson = JSON.stringify(cleanPoints);
    if (!data.crewMemberId) delete data.crewMemberId;
    if (!String(data.certificateCode || '').trim()) delete data.certificateCode;
    else data.certificateCode = String(data.certificateCode).trim();

    try {
      const flights = await api('/flights/batch', 'POST', data);
      form.reset();
      while ($('#waypoints').children.length > 2) $('#waypoints').lastElementChild.remove();
      while ($('#waypoints').children.length < 2) addWaypoint();
      await choices();
      state.page = 0;
      $('#flightFilter').value = 'PENDING,APPROVED';
      await load();
      notice(`Đã gửi ${flights.length} kế hoạch chờ duyệt thành công. ADMIN sẽ xét duyệt từng UAV.`);
    } catch (err) {
      showFlightError(err.message);
      throw err;
    }
  }, event.submitter);
});

$('#list').addEventListener('click', event => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  run(async () => {
    const generation = state.generation;
    const row = state.rows.find(item => item.id === button.dataset.id), action = button.dataset.action;
    if (!row) return;
    if (action && action.startsWith('drone-review:')) {
      const nextStatus = action.split(':')[1];
      const reviewNote = nextStatus === 'APPROVED'
        ? (prompt('Ghi chú duyệt định danh UAV (tùy chọn):', '') ?? null)
        : prompt(`Nhập lý do ${nextStatus === 'REJECTED' ? 'từ chối' : 'thu hồi mã UVIN'} (bắt buộc):`);
      if (reviewNote === null) return;
      if (nextStatus !== 'APPROVED' && !reviewNote.trim()) {
        throw new Error('Vui lòng nhập lý do khi từ chối hoặc thu hồi định danh UAV.');
      }
      await api('/drones/' + row.id + '/review', 'PUT', {status: nextStatus, reviewNote});
      await load();
      notice(`Đã cập nhật trạng thái UAV: ${nextStatus}.`);
      return;
    }
    if (action && action.startsWith('crew-verify:')) {
      const nextStatus = action.split(':')[1];
      const verificationNote = nextStatus === 'VERIFIED'
        ? (prompt('Ghi chú xác thực (tùy chọn):', '') ?? null)
        : prompt(`Nhập lý do ${nextStatus === 'REJECTED' ? 'từ chối' : 'thu hồi chứng chỉ'} (bắt buộc):`);
      if (verificationNote === null) return;
      if (nextStatus !== 'VERIFIED' && !verificationNote.trim()) {
        throw new Error('Vui lòng nhập lý do khi từ chối hoặc thu hồi chứng chỉ Crew.');
      }
      await api('/crew/' + row.id + '/verify', 'PUT', {status: nextStatus, verificationNote});
      await load();
      notice(`Đã cập nhật trạng thái chứng chỉ Crew: ${nextStatus}.`);
      return;
    }
    if (action === 'view-crew') {
      const subtitle = `Doanh nghiệp: ${row.companyName || row.fullName} (${row.taxCode || row.username})`;
      const filterEl = $('#crewDialogActiveFilter');
      if (filterEl) filterEl.value = 'true';
      setCrewDialogFullscreen(false);
      const loadAndRenderCrew = async () => {
        const isActive = filterEl ? filterEl.value : 'true';
        const items = await allPages('/crew?operatorId=' + encodeURIComponent(row.id) + '&isActive=' + encodeURIComponent(isActive));
        if (state.tab !== 'users' || generation !== state.generation) return;
        renderCrewDirectory(items, subtitle, false, (crewId, st, btn) => run(async () => {
          if (['delete', 'reject-delete', 'restore', 'reject-restore'].includes(st)) {
            const confirmMsg = {
              delete: 'Xác nhận duyệt xóa mềm nhân sự Crew này?',
              'reject-delete': 'Xác nhận từ chối yêu cầu xóa nhân sự Crew này?',
              restore: 'Xác nhận duyệt khôi phục nhân sự Crew này?',
              'reject-restore': 'Xác nhận từ chối yêu cầu khôi phục nhân sự Crew này?'
            }[st];
            if (!confirm(confirmMsg)) return;
            if (st === 'delete') await api('/crew/' + crewId, 'DELETE');
            else await api('/crew/' + crewId + '/' + st, 'PUT');
            await loadAndRenderCrew();
            notice({
              delete: 'Đã xóa mềm nhân sự Crew.',
              'reject-delete': 'Đã từ chối yêu cầu xóa nhân sự Crew.',
              restore: 'Đã khôi phục nhân sự Crew.',
              'reject-restore': 'Đã từ chối yêu cầu khôi phục nhân sự Crew.'
            }[st]);
            return;
          }
          const note = st === 'VERIFIED'
            ? (prompt('Ghi chú xác thực (tùy chọn):', '') ?? null)
            : prompt('Nhập lý do từ chối / thu hồi (bắt buộc):');
          if (note === null) return;
          if (st !== 'VERIFIED' && !note.trim()) {
            throw new Error('Vui lòng nhập lý do khi từ chối hoặc thu hồi chứng chỉ Crew.');
          }
          await api('/crew/' + crewId + '/verify', 'PUT', {status: st, verificationNote: note});
          await loadAndRenderCrew();
          notice('Đã cập nhật trạng thái xác thực chứng chỉ Crew.');
        }, btn));
      };
      if (filterEl) filterEl.onchange = () => run(loadAndRenderCrew);
      await loadAndRenderCrew();
      $('#crewDialog').showModal();
      return;
    }
    if (action === 'toggle-pause') {
      const wasPaused = state.pausedFlights.has(row.id);
      const commandType = wasPaused ? 'RESUME_MISSION' : 'HOLD_POSITION';
      const resp = await fetch('http://127.0.0.1:8001/api/commands', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          uav_id: row.drone?.serialNumber || 'uav-1',
          command_type: commandType,
          parameters: { flight_plan_id: row.id }
        })
      });
      if (!resp.ok) {
        throw new Error('Không gửi được lệnh ' + commandType + ' tới mô phỏng Khối 2 (:8001).');
      }
      if (wasPaused) state.pausedFlights.delete(row.id);
      else state.pausedFlights.add(row.id);
      renderFlightRowsOnly();
      notice(wasPaused ? 'Đã tiếp tục bay (Resume).' : 'Đã tạm dừng UAV tại chỗ (Pause).');
      return;
    }
    if (action === 'track-uav') {
      const opParam = state.me?.id ? `&operatorId=${encodeURIComponent(state.me.id)}` : '';
      const embedUrl = `http://localhost:3000/?mode=user&planId=${encodeURIComponent(row.id)}${opParam}&embed=1`;
      $('#trackerTitle').textContent = `Theo dõi lộ trình & UAV · ${row.drone.serialNumber} (${routeName(row)})`;
      setTrackerFullscreen(false);
      $('#trackerFrame').src = embedUrl;
      $('#trackerDialog').showModal();
      return;
    }
    if (action === 'download-plan') {
      const plan = await api('/flights/' + row.id + '/accepted-plan');
      if (generation !== state.generation) return;
      const url = URL.createObjectURL(new Blob([JSON.stringify(plan, null, 2)], {type: 'application/json;charset=utf-8'}));
      const link = document.createElement('a');
      link.href = url; link.download = 'flightplan-accepted-' + row.id + '.json';
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }
    if (action === 'integration' || action === 'delivery-details') {
      const rows = action === 'integration' ? await api('/flights/' + row.id + '/integration') : [row];
      if (generation !== state.generation) return;
      $('#deliveryContent').innerHTML = rows.length ? rows.map(deliveryDetails).join('') : '<p class="muted">Chưa có bản tin chuyển dữ liệu. Kế hoạch được chuyển sau khi ADMIN duyệt.</p>';
      $('#deliveryDialog').showModal(); return;
    }
    if (action === 'retry') {
      await api('/integrations/' + row.id + '/retry', 'POST');
      await load(); notice('Đã xử lý yêu cầu gửi lại. Xem trạng thái và phản hồi của đầu nhận.'); return;
    }
    if (['status:APPROVED', 'status:REJECTED', 'revoke'].includes(action)) {
      const isRevoke = action === 'revoke';
      state.review = {id: row.id, status: isRevoke ? 'REVOKE' : action.split(':')[1]};
      $('#reviewTitle').textContent = isRevoke ? 'Thu hồi phép bay khẩn cấp' : (action === 'status:APPROVED' ? 'Duyệt kế hoạch bay' : 'Từ chối kế hoạch bay');
      $('#reviewRoute').textContent = `${row.drone.serialNumber} · ${routeName(row)} · ${formatTime(row.startTime)}`;
      $('#reviewForm').reset(); $('#reviewDialog').showModal(); return;
    }
    if (action === 'edit') {
      const form = $('#' + {drones: 'drone', crew: 'crew', users: 'user', roles: 'role', geozones: 'geozone', safety: 'safety'}[state.tab] + 'Form');
      const values = {...row, roleId: row.role?.id};
      if (state.tab === 'geozones') {
        values.effectiveFrom = row.effectiveFrom ? formatLocalDateTime(new Date(row.effectiveFrom)) : '';
        values.effectiveTo = row.effectiveTo ? formatLocalDateTime(new Date(row.effectiveTo)) : '';
      }
      if (state.tab === 'safety') {
        values.allowAutoApproveGreenZone = String(Boolean(row.allowAutoApproveGreenZone));
        values.requireCertForRestricted = String(Boolean(row.requireCertForRestricted));
      }
      if (state.tab === 'drones') $('#droneFormCard').hidden = false;
      for (const input of form.elements) if (input.name && input.type !== 'password') input.value = values[input.name] ?? '';
      if (form.elements.password) form.elements.password.value = '';
      form.scrollIntoView({behavior: 'smooth'}); return;
    }
    if (['delete', 'cancel', 'lock', 'cancel-delete-request', 'reject-delete', 'cancel-restore-request', 'reject-restore'].includes(action) && !confirm('Xác nhận ' + button.textContent.toLowerCase() + '?')) return;
    const path = '/' + (state.tab === 'safety' ? 'safety-configs' : state.tab) + '/' + row.id;
    if (action === 'request-delete') {
      const reason = prompt('Nhập lý do yêu cầu xóa (tùy chọn):', '');
      if (reason === null) return;
      await api(path + '/request-delete', 'POST', {reason});
    } else if (action === 'cancel-delete-request') {
      await api(path + '/request-delete', 'DELETE');
    } else if (action === 'request-restore') {
      const reason = prompt('Nhập lý do yêu cầu khôi phục (tùy chọn):', '');
      if (reason === null) return;
      await api(path + '/request-restore', 'POST', {reason});
    } else if (action === 'cancel-restore-request') {
      await api(path + '/request-restore', 'DELETE');
    } else if (action === 'delete') await api(path, 'DELETE');
    else if (action.startsWith('status:')) {
      const nextStatus = action.split(':')[1];
      await api(path + '/status', 'PUT', {status: nextStatus});
      if (state.tab === 'flights' && nextStatus === 'ACTIVE') {
        let waypoints = [];
        try { waypoints = JSON.parse(row.trajectoryJson || '[]'); } catch {}
        void fetch('http://127.0.0.1:8001/api/integration/flight-plans', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            eventType: 'flightplan.accepted',
            flightPlan: {
              flightId: row.id,
              serialNumber: row.drone?.serialNumber,
              status: 'ACTIVE',
              waypoints,
              performanceProfile: { maxSpeedMps: row.drone?.maxSpeed || 14 }
            }
          })
        }).catch(() => {});
      }
    } else await api(path + '/' + action, 'PUT');
    await choices(); await load(); notice('Đã cập nhật.');
  }, button);
});

$('#reviewClose').onclick = () => { if (!state.review?.submitting) { state.review = null; $('#reviewDialog').close(); } };
$('#reviewDialog').addEventListener('cancel', event => {
  if (state.review?.submitting) event.preventDefault();
  else state.review = null;
});
$('#deliveryClose').onclick = () => $('#deliveryDialog').close();
if ($('#crewDialogClose')) $('#crewDialogClose').onclick = () => $('#crewDialog').close();
let crewDialogIsFullscreen = false;
function setCrewDialogFullscreen(expanded) {
  crewDialogIsFullscreen = Boolean(expanded);
  const dlg = $('#crewDialog');
  const btn = $('#crewDialogFullscreen');
  if (!dlg || !btn) return;
  if (crewDialogIsFullscreen) {
    dlg.style.width = '100vw';
    dlg.style.maxWidth = '100vw';
    dlg.style.height = '100vh';
    dlg.style.maxHeight = '100vh';
    dlg.style.margin = '0';
    dlg.style.borderRadius = '0';
    btn.textContent = '🗗 Thu nhỏ';
  } else {
    dlg.style.width = '';
    dlg.style.maxWidth = '';
    dlg.style.height = '';
    dlg.style.maxHeight = '';
    dlg.style.margin = '';
    dlg.style.borderRadius = '';
    btn.textContent = '⛶ Toàn màn hình';
  }
}
if ($('#crewDialogFullscreen')) $('#crewDialogFullscreen').onclick = () => setCrewDialogFullscreen(!crewDialogIsFullscreen);
if ($('#crewDialog')) $('#crewDialog').addEventListener('close', () => setCrewDialogFullscreen(false));

function fillProfile() {
  const form = $('#profileForm');
  const me = state.me;
  if (!form || !me) return;
  form.elements.username.value = me.username || '';
  form.elements.accountSummary.value = `${me.role} · ${me.accountType === 'BUSINESS' ? 'Doanh nghiệp' : 'Cá nhân'}`;
  form.elements.fullName.value = me.fullName || '';
  form.elements.email.value = me.email || '';
  form.elements.phone.value = me.phone || '';
  form.elements.address.value = me.address || '';
  form.elements.avatarUrl.value = me.avatarUrl || '';
  renderAvatar($('#profileAvatar'), me.avatarUrl, me.displayName || me.fullName);
  if ($('#profileHeroName')) $('#profileHeroName').textContent = me.displayName || me.fullName || me.username;
  if ($('#profileHeroMeta')) $('#profileHeroMeta').textContent = `@${me.username} · ${me.role} · ${me.accountType === 'BUSINESS' ? 'Doanh nghiệp' : 'Cá nhân'}`;
  form.elements.currentPassword.value = '';
  form.elements.newPassword.value = '';
  const isBiz = me.accountType === 'BUSINESS';
  if ($('#profileBusinessFields')) $('#profileBusinessFields').hidden = !isBiz;
  if (isBiz) {
    form.elements.companyName.value = me.companyName || '';
    form.elements.taxCode.value = me.taxCode || '';
    form.elements.representative.value = me.representative || '';
    form.elements.licenseNumber.value = me.licenseNumber || '';
  }
  if ($('#profileRequestDelete') && $('#profileCancelDelete') && $('#profileDeleteStatus')) {
    const requested = Boolean(me.deleteRequested);
    $('#profileRequestDelete').hidden = requested;
    $('#profileCancelDelete').hidden = !requested;
    $('#profileDeleteStatus').textContent = requested
      ? `Đã gửi yêu cầu xóa tài khoản${me.deleteRequestReason ? ` (Lý do: ${me.deleteRequestReason})` : ''}. Đang chờ Admin xử lý.`
      : 'Nếu doanh nghiệp giải thể hoặc cá nhân ngừng sử dụng, bạn có thể gửi yêu cầu xóa tài khoản để Admin xử lý (yêu cầu không còn kế hoạch bay đang mở).';
  }
}

if ($('#profileForm')) {
  $('#profileForm').addEventListener('submit', event => {
    event.preventDefault();
    run(async () => {
      const data = formData(event.currentTarget);
      if (!data.newPassword) {
        delete data.newPassword;
        delete data.currentPassword;
      } else if (!data.currentPassword) {
        throw new Error('Vui lòng nhập mật khẩu hiện tại để đổi mật khẩu.');
      }
      state.me = await api('/auth/me', 'PUT', data);
      $('#identity').textContent = state.me.displayName || state.me.fullName;
      renderAvatar($('#sidebarAvatar'), state.me.avatarUrl, state.me.displayName || state.me.fullName);
      fillProfile();
      notice('Đã cập nhật hồ sơ cá nhân.');
    }, event.submitter);
  });
  if ($('#profileForm').elements.avatarUrl) {
    $('#profileForm').elements.avatarUrl.addEventListener('input', event => {
      const me = state.me || {};
      renderAvatar($('#profileAvatar'), event.target.value, me.displayName || me.fullName);
    });
  }
}

if ($('#profileRequestDelete')) {
  $('#profileRequestDelete').onclick = () => run(async () => {
    const reason = prompt('Nhập lý do yêu cầu xóa tài khoản (tùy chọn):', '');
    if (reason === null) return;
    state.me = await api('/auth/me/request-delete', 'POST', {reason});
    fillProfile();
    notice('Đã gửi yêu cầu xóa tài khoản tới Admin.');
  }, $('#profileRequestDelete'));
}

if ($('#profileCancelDelete')) {
  $('#profileCancelDelete').onclick = () => run(async () => {
    if (!confirm('Xác nhận hủy yêu cầu xóa tài khoản?')) return;
    state.me = await api('/auth/me/request-delete', 'DELETE');
    fillProfile();
    notice('Đã hủy yêu cầu xóa tài khoản.');
  }, $('#profileCancelDelete'));
}
let trackerIsFullscreen = false;
function setTrackerFullscreen(expanded) {
  trackerIsFullscreen = Boolean(expanded);
  const dlg = $('#trackerDialog');
  const btn = $('#trackerFullscreen');
  if (!dlg || !btn) return;
  if (trackerIsFullscreen) {
    dlg.style.width = '100vw';
    dlg.style.maxWidth = '100vw';
    dlg.style.height = '100vh';
    dlg.style.maxHeight = '100vh';
    dlg.style.margin = '0';
    dlg.style.padding = '12px';
    dlg.style.borderRadius = '0';
    btn.textContent = '🗗 Thu nhỏ';
  } else {
    dlg.style.width = 'min(1180px,94vw)';
    dlg.style.maxWidth = '94vw';
    dlg.style.height = 'min(820px,88vh)';
    dlg.style.maxHeight = '';
    dlg.style.margin = '';
    dlg.style.padding = '16px';
    dlg.style.borderRadius = '';
    btn.textContent = '⛶ Toàn màn hình';
  }
}
$('#trackerFullscreen').onclick = () => setTrackerFullscreen(!trackerIsFullscreen);
$('#trackerClose').onclick = () => $('#trackerDialog').close();
$('#trackerDialog').addEventListener('close', () => {
  setTrackerFullscreen(false);
  $('#trackerFrame').src = 'about:blank';
});
$('#reviewForm').addEventListener('submit', event => {
  event.preventDefault();
  run(async () => {
    if (!state.review || state.review.submitting) return;
    const generation = state.generation, review = state.review;
    review.submitting = true;
    $('#reviewClose').disabled = true;
    try {
      const note = $('#reviewForm').elements.reviewNote.value.trim();
      if ((review.status === 'REJECTED' || review.status === 'REVOKE') && !note) {
        throw new Error(review.status === 'REVOKE' ? 'Vui lòng nhập lý do khi thu hồi phép bay.' : 'Vui lòng nhập lý do khi từ chối kế hoạch bay.');
      }
      if (review.status === 'REVOKE') {
        await api('/flights/' + review.id + '/revoke', 'PUT', {reviewNote: note});
      } else {
        await api('/flights/' + review.id + '/status', 'PUT', {status: review.status, reviewNote: note});
      }
      if (generation !== state.generation || state.review !== review) return;
      state.review = null; $('#reviewDialog').close();
      await load();
      notice(review.status === 'REVOKE'
        ? 'Đã thu hồi phép bay và phát bản tin hủy tới Mô phỏng & Giám sát.'
        : (review.status === 'APPROVED' ? 'Đã duyệt. User có thể tải lộ trình; xem chuyển dữ liệu để theo dõi hai đầu nhận.' : 'Đã từ chối và gửi kết quả cho người vận hành.'));
    } finally { review.submitting = false; $('#reviewClose').disabled = false; }
  }, event.submitter);
});

$('#exportFlightsCsv').onclick = () => run(async () => {
  const res = await fetch('/api/flights/export.csv', {credentials: 'same-origin'});
  if (!res.ok) throw new Error('Không xuất được báo cáo CSV');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'utm-flight-history.csv';
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

if ($('#exportLogsCsv')) {
  $('#exportLogsCsv').onclick = () => run(async () => {
    const params = new URLSearchParams({isActive: $('#activeFilter').value});
    const kw = $('#keyword').value.trim();
    if (kw) params.set('keyword', kw);
    if ($('#logActionFilter')?.value) params.set('type', $('#logActionFilter').value);
    const res = await fetch('/api/logs/export.csv?' + params, {credentials: 'same-origin'});
    if (!res.ok) throw new Error('Không xuất được báo cáo Nhật ký CSV');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'utm-system-logs.csv';
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}

$('#clearLogs').onclick = () => run(async () => {
  if (confirm('Xóa mềm nhật ký hiện tại?')) { await api('/logs/clear', 'DELETE'); await load(); }
});
$('#refresh').onclick = () => run(async () => { await choices(); await load(); });
$('#search').onclick = () => run(async () => { state.page = 0; await load(); });
$('#keyword').onkeydown = event => { if (event.key === 'Enter') $('#search').click(); };
for (const selector of ['#activeFilter', '#droneRegFilter', '#lockedFilter', '#flightFilter', '#integrationFilter', '#zoneTypeFilter', '#zoneCategoryFilter', '#logActionFilter', '#sortFilter', '#sizeFilter'])
  if ($(selector)) $(selector).onchange = () => $('#search').click();
$('#previous').onclick = () => run(async () => { state.page = Math.max(0, state.page - 1); await load(); });
$('#next').onclick = () => run(async () => { if (state.page + 1 < state.totalPages) state.page++; await load(); });

(async () => {
  try { await enter(await api('/auth/me')); }
  catch (error) { showAuth(); if (!error.message.includes('đăng nhập')) notice(error.message); }
})();
