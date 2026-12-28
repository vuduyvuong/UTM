import React, { useState } from 'react';
import { useMonitoringStore } from '../../stores/useMonitoringStore';
import { useTacticalStore } from '../../stores/useTacticalStore';
import { Search, Plane, AlertTriangle, Eye, Activity, Signal, Route, ShieldAlert } from 'lucide-react';
import { computeFlightPlanSummary, formatDurationVietnamese } from '../../services/trajectory/FlightPlanTimeline';

export const FlightListPanel: React.FC = () => {
  const [sidebarTab, setSidebarTab] = useState<'UAVS' | 'PLANS'>('UAVS');
  const {
    uavStates,
    flightPlans,
    khoi1DronesBySerial,
    khoi1CrewById,
    selectedUavId,
    selectedPlanId,
    searchQuery,
    statusFilter,
    selectUav,
    selectPlan,
    focusUav,
    setSearchQuery,
    setStatusFilter,
  } = useMonitoringStore();

  const { conflicts, sessions, selectSession, setTacticalPanelOpen } = useTacticalStore();

  const conflictingUavIds = new Set<string>();
  conflicts.forEach((c) => {
    conflictingUavIds.add(c.uav_a_id);
    conflictingUavIds.add(c.uav_b_id);
  });
  Object.values(sessions).forEach((sess) => {
    if (
      sess.lifecycle_state === 'PENDING_APPROVAL' ||
      sess.lifecycle_state === 'EXECUTING' ||
      sess.lifecycle_state === 'APPROVED' ||
      sess.lifecycle_state === 'NO_FEASIBLE_SOLUTION'
    ) {
      conflictingUavIds.add(sess.conflict.uav_a_id);
      conflictingUavIds.add(sess.conflict.uav_b_id);
    }
  });

  const allUavs = Object.values(uavStates);
  const conflictCount = allUavs.filter((u) => conflictingUavIds.has(u.uav_id)).length;
  const allPlans = Object.values(flightPlans).sort((a, b) => {
    const rank = { ACTIVE: 0, SCHEDULED: 1, COMPLETED: 2, CANCELLED: 3 };
    return rank[a.status] - rank[b.status];
  });
  const planLabels = { SCHEDULED: 'Đã duyệt', ACTIVE: 'Đang bay', COMPLETED: 'Hoàn thành', CANCELLED: 'Đã hủy' };

  const filteredUavs = allUavs.filter((uav) => {
    const matchesSearch =
      uav.uav_id.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (uav.callsign ? uav.callsign.toLowerCase().includes(searchQuery.toLowerCase()) : false) ||
      (uav.flight_plan_id ? uav.flight_plan_id.toLowerCase().includes(searchQuery.toLowerCase()) : false);

    if (!matchesSearch) return false;

    if (statusFilter === 'FLYING') {
      return uav.status === 'FLYING';
    }
    if (statusFilter === 'CONFLICT') {
      return conflictingUavIds.has(uav.uav_id);
    }
    if (statusFilter === 'ALERT') {
      const hasDeviation = uav.plan_deviation && !uav.plan_deviation.within_corridor;
      return hasDeviation || conflictingUavIds.has(uav.uav_id) || uav.data_quality.freshness === 'STALE';
    }
    if (statusFilter === 'STALE') {
      return uav.data_quality.freshness === 'STALE' || uav.data_quality.freshness === 'LOST';
    }

    return true;
  });

  const filteredPlans = allPlans.filter((plan) => {
    const q = searchQuery.toLowerCase();
    if (!q) return true;
    return (
      plan.plan_id.toLowerCase().includes(q) ||
      plan.callsign.toLowerCase().includes(q) ||
      plan.uav_id.toLowerCase().includes(q) ||
      (plan.uvin || '').toLowerCase().includes(q) ||
      (plan.crew_member_name || '').toLowerCase().includes(q) ||
      (plan.departure_name || '').toLowerCase().includes(q) ||
      (plan.destination_name || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="w-64 xl:w-80 shrink-0 h-full bg-slate-950/95 border-r border-slate-800 flex flex-col z-10 backdrop-blur-md select-none">
      {/* Header + 2-Tab Switcher */}
      <div className="p-2.5 border-b border-slate-800 space-y-2">
        <div className="grid grid-cols-2 gap-1 bg-slate-900 p-1 rounded-lg border border-slate-800">
          <button
            type="button"
            onClick={() => setSidebarTab('UAVS')}
            className={`py-1.5 px-2 rounded text-[11px] font-bold font-mono flex items-center justify-center gap-1.5 transition-all ${
              sidebarTab === 'UAVS'
                ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/50'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Plane className="w-3.5 h-3.5" />
            <span>Đang bay ({allUavs.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSidebarTab('PLANS')}
            className={`py-1.5 px-2 rounded text-[11px] font-bold font-mono flex items-center justify-center gap-1.5 transition-all ${
              sidebarTab === 'PLANS'
                ? 'bg-fuchsia-500/20 text-fuchsia-300 border border-fuchsia-500/50'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Route className="w-3.5 h-3.5" />
            <span>Kế hoạch ({allPlans.length})</span>
          </button>
        </div>

        {/* Search input */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2.5" />
          <input
            type="text"
            placeholder={sidebarTab === 'UAVS' ? 'Tìm UAV / Mã chuyến bay...' : 'Tìm tuyến A→B / Callsign...'}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-8 pr-2 py-1.5 text-xs bg-slate-900 border border-slate-700/80 rounded text-slate-200 placeholder-slate-500 focus:outline-none focus:border-cyan-500 transition-all font-mono"
          />
        </div>

        {/* Status Filters (UAV tab) */}
        {sidebarTab === 'UAVS' && (
          <div className="grid grid-cols-5 gap-1 text-[10px]">
            {(['ALL', 'FLYING', 'CONFLICT', 'ALERT', 'STALE'] as const).map((filter) => {
              const isConflictTab = filter === 'CONFLICT';
              const active = statusFilter === filter;
              return (
                <button
                  key={filter}
                  onClick={() => setStatusFilter(filter)}
                  className={`py-1 px-0.5 rounded font-medium transition-all text-center truncate ${
                    active
                      ? isConflictTab
                        ? 'bg-rose-500/25 text-rose-200 border border-rose-500/70'
                        : 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/50'
                      : isConflictTab && conflictCount > 0
                      ? 'bg-rose-950/60 text-rose-300 border border-rose-700/70 animate-pulse'
                      : 'bg-slate-900/60 text-slate-400 hover:text-slate-200 border border-slate-800'
                  }`}
                >
                  {filter === 'ALL'
                    ? 'Tất cả'
                    : filter === 'FLYING'
                    ? 'Bay'
                    : filter === 'CONFLICT'
                    ? `XĐ (${conflictCount})`
                    : filter === 'ALERT'
                    ? 'C.Báo'
                    : 'Mất tín'}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto p-2 space-y-2">
        {sidebarTab === 'UAVS' ? (
          filteredUavs.length === 0 ? (
            <div className="p-4 text-center text-xs text-slate-500">
              Không tìm thấy phương tiện bay nào phù hợp
            </div>
          ) : (
            filteredUavs.map((uav) => {
              const isSelected = selectedUavId === uav.uav_id;
              const isConflicting = conflictingUavIds.has(uav.uav_id);
              const isEvading = Boolean(uav.flight_mode?.toUpperCase().includes('OFFBOARD'));
              const hasDeviation = uav.plan_deviation && !uav.plan_deviation.within_corridor;
              const freshness = uav.data_quality.freshness;
              const matchingSession = isConflicting
                ? Object.values(sessions).find(
                    (s) => s.conflict.uav_a_id === uav.uav_id || s.conflict.uav_b_id === uav.uav_id
                  )
                : undefined;

              return (
                <div
                  key={uav.uav_id}
                  onClick={() => {
                    selectPlan(null);
                    selectUav(uav.uav_id);
                  }}
                  className={`p-2.5 rounded-lg border transition-all cursor-pointer relative ${
                    isConflicting
                      ? 'bg-rose-950/30 border-rose-500/70 shadow-lg shadow-rose-950/40'
                      : isSelected
                      ? 'bg-cyan-950/40 border-cyan-500/70 shadow-lg shadow-cyan-950/50'
                      : 'bg-slate-900/70 border-slate-800/80 hover:border-slate-700 hover:bg-slate-900'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono font-bold text-xs text-white tracking-wide">
                        {uav.uav_id}
                      </span>
                      <span className="text-[10px] text-slate-400 font-mono">
                        {uav.flight_plan_id ? (
                          `(${uav.callsign || uav.uav_id})`
                        ) : (
                          <span className="text-amber-400/90 bg-amber-950/60 px-1 py-0.2 rounded border border-amber-800/60">
                            Chưa liên kết kế hoạch
                          </span>
                        )}
                      </span>
                    </div>

                    <div className="flex items-center gap-1">
                      {freshness === 'FRESH' && (
                        <span className="inline-flex items-center gap-1 text-[10px] text-emerald-400 bg-emerald-950/70 px-1.5 py-0.5 rounded border border-emerald-800 font-mono">
                          <Signal className="w-2.5 h-2.5" /> TỐT
                        </span>
                      )}
                      {freshness === 'DEGRADED' && (
                        <span className="inline-flex items-center gap-1 text-[10px] text-amber-400 bg-amber-950/70 px-1.5 py-0.5 rounded border border-amber-800 font-mono">
                          <Activity className="w-2.5 h-2.5" /> SUY GIẢM
                        </span>
                      )}
                      {(freshness === 'STALE' || freshness === 'LOST') && (
                        <span className="inline-flex items-center gap-1 text-[10px] text-rose-400 bg-rose-950/70 px-1.5 py-0.5 rounded border border-rose-800 font-mono animate-pulse">
                          <AlertTriangle className="w-2.5 h-2.5" /> MẤT TÍN HIỆU
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 text-[11px] font-mono text-slate-300 py-1 bg-slate-950/50 px-2 rounded mb-2 border border-slate-800/60">
                    <div>
                      <span className="text-slate-500 text-[10px] block">ĐỘ CAO</span>
                      <span className="font-semibold text-cyan-300">
                        {Math.round(uav.position.altitude_m)}m{' '}
                        <span className="text-[9px] text-slate-400">{uav.position.altitude_reference}</span>
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 text-[10px] block">TỐC ĐỘ</span>
                      <span className="font-semibold text-slate-200">
                        {Math.round(uav.velocity.ground_speed_mps)} m/s
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 text-[10px] block">HƯỚNG</span>
                      <span className="font-semibold text-slate-200">
                        {Math.round(uav.velocity.heading_deg)}°
                      </span>
                    </div>
                  </div>

                  {(isConflicting || isEvading) && (
                    <div className="flex items-center gap-1.5 flex-wrap mb-1.5">
                      {isConflicting && (
                        <span className="inline-flex items-center gap-1 text-[9px] font-bold text-rose-200 bg-rose-600/30 border border-rose-500/60 px-1.5 py-0.5 rounded">
                          <ShieldAlert className="w-2.5 h-2.5" /> XUNG ĐỘT
                        </span>
                      )}
                      {isEvading && (
                        <span className="inline-flex items-center gap-1 text-[9px] font-bold text-amber-200 bg-amber-600/30 border border-amber-500/60 px-1.5 py-0.5 rounded">
                          <Activity className="w-2.5 h-2.5" /> ĐANG NÉ (K5)
                        </span>
                      )}
                    </div>
                  )}

                  {hasDeviation && (
                    <div className="text-[10px] text-amber-300 bg-amber-950/50 border border-amber-800/80 px-2 py-1 rounded flex items-center gap-1 mb-2">
                      <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0" />
                      <span>Lệch hành lang: {uav.plan_deviation?.cross_track_error_m}m</span>
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-1 border-t border-slate-800/70 gap-1">
                    <span className="text-[10px] text-slate-500 font-mono">
                      Seq #{uav.data_quality.last_sequence}
                    </span>

                    <div className="flex items-center gap-1">
                      {matchingSession && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            selectPlan(null);
                            focusUav(uav.uav_id);
                            selectSession(matchingSession.session_id);
                            setTacticalPanelOpen(true);
                          }}
                          className="flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold bg-rose-600/25 hover:bg-rose-600 text-rose-200 hover:text-white rounded border border-rose-500/60 transition-all"
                        >
                          <ShieldAlert className="w-3 h-3" />
                          <span>Xem XĐ</span>
                        </button>
                      )}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          selectPlan(null);
                          focusUav(uav.uav_id);
                        }}
                        className="flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium bg-slate-800 hover:bg-cyan-600 hover:text-white text-slate-300 rounded border border-slate-700 transition-all"
                      >
                        <Eye className="w-3 h-3" />
                        <span>Theo dõi 3D</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )
        ) : filteredPlans.length === 0 ? (
          <div className="p-4 text-center text-xs text-slate-500">
            Chưa có kế hoạch bay nào được lưu
          </div>
        ) : (
          filteredPlans.map((plan) => {
            const summary = computeFlightPlanSummary(plan);
            const isSelected = selectedPlanId === plan.plan_id;
            const droneMeta = khoi1DronesBySerial[plan.uav_id] || khoi1DronesBySerial[plan.callsign];
            const crewMeta = plan.crew_member_id ? khoi1CrewById[plan.crew_member_id] : undefined;
            const uvinLabel = plan.uvin || droneMeta?.uvin;
            const crewLabel = plan.crew_member_name || crewMeta?.fullName;
            const certLabel = plan.assigned_certificate_code || crewMeta?.certificateCode;
            const hasLiveTelemetry = allUavs.some(
              (u) =>
                u.flight_plan_id === plan.plan_id ||
                u.uav_id === plan.uav_id ||
                (Boolean(plan.callsign) && (plan.callsign === u.uav_id || plan.callsign === u.callsign)) ||
                (Boolean(plan.uvin) && (plan.uvin === u.uav_id || plan.uvin === u.callsign))
            );
            return (
              <button
                key={plan.plan_id}
                type="button"
                onClick={() => selectPlan(isSelected ? null : plan.plan_id)}
                className={`w-full text-left p-2.5 rounded-lg border transition-all space-y-1 ${
                  isSelected
                    ? 'bg-fuchsia-950/35 border-fuchsia-500/70 shadow-lg shadow-fuchsia-950/30'
                    : 'bg-slate-900/70 border-slate-800/80 hover:border-slate-700 hover:bg-slate-900'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-bold text-xs text-cyan-300 truncate">
                    {plan.callsign || plan.uav_id}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold ${
                      plan.status === 'ACTIVE'
                        ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                        : plan.status === 'SCHEDULED'
                        ? 'bg-cyan-950 text-cyan-300 border border-cyan-800'
                        : plan.status === 'CANCELLED'
                        ? 'bg-rose-950 text-rose-300 border border-rose-800'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {planLabels[plan.status]}
                  </span>
                </div>
                <div className="text-[11px] text-slate-200 truncate">
                  {summary ? `${summary.departure_name} → ${summary.destination_name}` : 'Tuyến A → B'}
                </div>
                {(uvinLabel || crewLabel || certLabel) && (
                  <div className="flex flex-wrap items-center gap-1 pt-0.5 text-[9px] font-mono">
                    {uvinLabel && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-950/60 text-emerald-300 border border-emerald-800/70">
                        {uvinLabel}
                      </span>
                    )}
                    {crewLabel && (
                      <span className="px-1.5 py-0.5 rounded bg-indigo-950/60 text-indigo-300 border border-indigo-800/70 truncate max-w-[160px]">
                        {crewLabel}
                        {certLabel ? ` · ${certLabel}` : ''}
                      </span>
                    )}
                  </div>
                )}
                <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                  <span>
                    {summary ? formatDurationVietnamese(summary.duration_seconds) : '—'} •{' '}
                    {summary
                      ? summary.total_distance_m >= 1000
                        ? `${(summary.total_distance_m / 1000).toFixed(2)}km`
                        : `${Math.round(summary.total_distance_m)}m`
                      : ''}
                  </span>
                  <span className={hasLiveTelemetry ? 'text-emerald-400' : 'text-slate-500'}>
                    {hasLiveTelemetry ? '● Đang phát' : 'Lưu trữ DB'}
                  </span>
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};
