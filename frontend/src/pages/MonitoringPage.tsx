import * as React from 'react'
import { Ban, CheckCircle2, Loader2, Radio, RefreshCw } from 'lucide-react'
import { allPages, api, formatTime } from '@/lib/api'
import type { Drone, MonitoringFeed, UserAccount } from '@/types/utm'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { IconAction } from '@/components/common/IconAction'
import { PromptDialog } from '@/components/common/PromptDialog'
import { StatusBadge } from '@/components/common/StatusBadge'
import { toast } from '@/components/ui/toast'

interface MonitoringPageProps {
  me: UserAccount
}

const HANDLING_LABELS: Record<string, { status: string; label: string }> = {
  PENDING_ACTION: { status: 'PENDING', label: 'Chờ xử lý' },
  OPERATOR_ACCEPTED: { status: 'APPROVED', label: 'Operator đã chấp nhận' },
  ADMIN_INTERVENED: { status: 'COMPLETED', label: 'Manager đã can thiệp' },
  MANAGER_INTERVENED: { status: 'COMPLETED', label: 'Manager đã can thiệp' },
}

export function MonitoringPage({ me }: MonitoringPageProps) {
  const isOperator = me.role === 'OPERATOR'
  const isManager = me.role === 'MANAGER'
  const [feed, setFeed] = React.useState<MonitoringFeed | null>(null)
  const [statusError, setStatusError] = React.useState('')
  const [mySerials, setMySerials] = React.useState<Set<string>>(() => new Set())
  const [busyDecisionId, setBusyDecisionId] = React.useState<string | null>(null)
  const [revokeTarget, setRevokeTarget] = React.useState<{ decisionId: string; label: string } | null>(null)

  React.useEffect(() => {
    if (!isOperator) return
    allPages<Drone>(`/drones/owner/${me.id}`)
      .then((list) => setMySerials(new Set(list.map((d) => d.serialNumber))))
      .catch(() => {})
  }, [isOperator, me.id])

  const loadFeed = React.useCallback(async () => {
    try {
      const data = await api<MonitoringFeed>('/integration/monitoring-feed')
      setFeed(data)
      setStatusError('')
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Không tải được phản hồi giám sát')
    }
  }, [])

  React.useEffect(() => {
    void loadFeed()
    const timer = window.setInterval(() => void loadFeed(), 2000)
    return () => window.clearInterval(timer)
  }, [loadFeed])

  const active = Array.isArray(feed?.activeUavs) ? feed.activeUavs : []
  const decisions = Array.isArray(feed?.recentDecisions) ? feed.recentDecisions : []
  const totalProg = feed?.totalProgressReceived ?? 0
  const totalDec = feed?.totalDecisionsReceived ?? 0

  async function handleDecisionAction(
    decisionId: string,
    action: 'ACCEPT' | 'REVOKE',
    note?: string,
  ) {
    setBusyDecisionId(decisionId)
    try {
      await api(`/integration/monitoring-decisions/${encodeURIComponent(decisionId)}/action`, 'POST', {
        action,
        note: note || '',
      })
      toast.add({
        title:
          action === 'ACCEPT'
            ? 'Đã chấp nhận lệnh điều phối.'
            : 'Đã thu hồi phép bay & gửi lệnh hủy sang Khối 2/Khối 4.',
        type: 'success',
      })
      await loadFeed()
    } catch (err) {
      toast.add({
        title: 'Không thực hiện được thao tác',
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      })
    } finally {
      setBusyDecisionId(null)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-1">
            <CardTitle className="flex items-center gap-2 text-base">
              <Radio className="size-4 text-primary" />
              Giám sát thời gian thực từ Khối 4
            </CardTitle>
            <CardDescription>
              {isOperator
                ? 'Phạm vi quyền (Operator): chỉ hiển thị Telemetry & thông tin chuyến bay thuộc các UAV của chính bạn.'
                : 'Phạm vi quyền (Toàn hệ thống): hiển thị Telemetry trực tuyến của toàn bộ UAV đang hoạt động.'}
            </CardDescription>
          </div>
          <div className="flex items-center gap-2" role="status" aria-atomic="true">
            <StatusBadge
              status={statusError ? 'FAILED' : active.length > 0 ? 'ACTIVE' : 'PENDING'}
              label={
                statusError
                  ? `Lỗi: ${statusError}`
                  : active.length > 0
                    ? `Live · ${active.length} UAV · ${totalProg} gói · ${totalDec} quyết định`
                    : `Sẵn sàng nhận từ Khối 4 · ${totalProg} gói · ${totalDec} quyết định`
              }
            />
            <IconAction label="Làm mới ngay" variant="outline" onClick={() => void loadFeed()}>
              <RefreshCw />
            </IconAction>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-6">
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>UAV / Mã kế hoạch</TableHead>
                  <TableHead>Vị trí hiện tại (AGL)</TableHead>
                  <TableHead>Dự đoán 12s tới</TableHead>
                  <TableHead>Tiến độ / Hành lang</TableHead>
                  <TableHead>Độ trễ / Cập nhật</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {active.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                      Chưa nhận báo cáo giám sát nào từ Khối 4.
                    </TableCell>
                  </TableRow>
                ) : (
                  active.map((item) => {
                    const cur = item.currentPosition || {}
                    const pred = item.predictedNextPosition
                    const rp = item.routeProgress || {}
                    const lq = item.linkQuality || {}
                    const isMine =
                      mySerials.has(item.droneId) || (item.callsign ? mySerials.has(item.callsign) : false)

                    return (
                      <TableRow key={`${item.droneId}-${item.flightId || ''}`}>
                        <TableCell>
                          <div className="flex flex-col gap-1">
                            <div className="flex items-center gap-1.5">
                              <span className="font-medium">{item.callsign || item.droneId}</span>
                              {isMine && <Badge variant="secondary">UAV của bạn</Badge>}
                            </div>
                            <span className="text-xs text-muted-foreground">{item.droneId}</span>
                            <span className="text-xs text-muted-foreground">
                              KH: {item.flightId || 'UNLINKED'}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="tabular-nums text-sm">
                          <div className="flex flex-col gap-0.5">
                            <span>
                              {Number(cur.latitude || 0).toFixed(5)},{' '}
                              {Number(cur.longitude || 0).toFixed(5)}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {Number(cur.altitudeM || 0).toFixed(1)} m {cur.altitudeReference || 'AGL'} ·{' '}
                              {Number(cur.groundSpeedMps || 0).toFixed(1)} m/s · {cur.headingDeg ?? 0}°
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="tabular-nums text-sm">
                          {pred ? (
                            <div className="flex flex-col gap-0.5">
                              <span>
                                {Number(pred.latitude).toFixed(5)},{' '}
                                {Number(pred.longitude).toFixed(5)}
                              </span>
                              <span className="text-xs text-muted-foreground">
                                Độ cao: {Math.round(Number(pred.altitudeM || 0))} m · +
                                {pred.lookaheadSec || 12}s
                              </span>
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">
                              Đang ổn định / chưa ngoại suy
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col gap-1">
                            <span className="text-sm font-medium tabular-nums">
                              {rp.progressPercent ?? 0}%
                              {rp.currentLegLabel ? ` · ${rp.currentLegLabel}` : ''}
                            </span>
                            <StatusBadge
                              status={rp.withinCorridor === false ? 'FAILED' : 'APPROVED'}
                              label={rp.withinCorridor === false ? 'Lệch hành lang' : 'Trong hành lang'}
                              className="w-fit"
                            />
                            <span className="text-xs text-muted-foreground tabular-nums">
                              Lệch ngang: {rp.horizontalDeviationM ?? 0} m · Cao:{' '}
                              {rp.verticalDeviationM ?? 0} m
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="tabular-nums text-sm">
                          <div className="flex flex-col gap-0.5">
                            <span>
                              {lq.latencyMs ?? 0} ms ({lq.freshness || 'FRESH'})
                            </span>
                            {item.receivedAtUtc && (
                              <span className="text-xs text-muted-foreground">
                                {formatTime(item.receivedAtUtc)}
                              </span>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </div>

          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Quyết định điều phối nhận từ Khối 4</h3>
              <span className="text-xs text-muted-foreground">
                Hiển thị tối đa 50 quyết định mới nhất · Tổng đã lưu: {totalDec}
              </span>
            </div>
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Thời gian</TableHead>
                    <TableHead>UAV / Mã kế hoạch</TableHead>
                    <TableHead>Loại lệnh</TableHead>
                    <TableHead>Nội dung &amp; Lý do</TableHead>
                    <TableHead>Xử lý trên Khối 1</TableHead>
                    <TableHead className="text-right">Thao tác</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {decisions.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="h-20 text-center text-muted-foreground">
                        Chưa có quyết định điều phối nào.
                      </TableCell>
                    </TableRow>
                  ) : (
                    decisions.map((dec, idx) => {
                      const handling = HANDLING_LABELS[dec.handlingStatus || 'PENDING_ACTION'] || {
                        status: 'PENDING',
                        label: dec.handlingStatus || 'Chờ xử lý',
                      }
                      const linked = Boolean(dec.flightId && dec.flightId !== 'UNLINKED' && dec.flightStatus)
                      const isMutableFlight = dec.flightStatus === 'APPROVED' || dec.flightStatus === 'ACTIVE'
                      const isPendingAction = (dec.handlingStatus || 'PENDING_ACTION') === 'PENDING_ACTION'
                      const canAccept = Boolean(
                        dec.decisionId &&
                          linked &&
                          isOperator &&
                          isMutableFlight &&
                          isPendingAction,
                      )
                      const canAdminRevoke = Boolean(
                        dec.decisionId && linked && isManager && isMutableFlight && isPendingAction,
                      )
                      const busy = busyDecisionId === dec.decisionId

                      return (
                        <TableRow key={dec.decisionId || idx}>
                          <TableCell className="text-xs tabular-nums">
                            {formatTime(dec.timestampUtc || dec.receivedAtUtc || new Date().toISOString())}
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-col gap-1">
                              <span className="font-medium">{dec.droneId}</span>
                              <span className="text-xs text-muted-foreground">
                                KH: {dec.flightId || 'UNLINKED'}
                              </span>
                              {dec.flightStatus && (
                                <StatusBadge status={dec.flightStatus} label={dec.flightStatus} className="w-fit" />
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-col gap-0.5">
                              <StatusBadge
                                status="APPROVED"
                                label={dec.actionType || 'DECISION'}
                                className="w-fit"
                              />
                              {dec.decisionStatus && (
                                <span className="text-xs text-muted-foreground">{dec.decisionStatus}</span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-sm">
                            <div className="flex flex-col gap-0.5">
                              <span>{dec.instructionSummary || '—'}</span>
                              {dec.reason && (
                                <span className="text-xs text-muted-foreground">{dec.reason}</span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-col gap-0.5">
                              <StatusBadge status={handling.status} label={handling.label} className="w-fit" />
                              {dec.handledBy && (
                                <span className="text-xs text-muted-foreground">
                                  Bởi: {dec.handledBy}
                                </span>
                              )}
                              {dec.handlingNote && (
                                <span className="text-xs text-muted-foreground">{dec.handlingNote}</span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1">
                              {canAccept && dec.decisionId && (
                                <IconAction
                                  label="Chấp nhận điều phối"
                                  variant="outline"
                                  disabled={busy}
                                  onClick={() => void handleDecisionAction(dec.decisionId!, 'ACCEPT')}
                                >
                                  {busy ? (
                                    <Loader2 className="animate-spin text-emerald-600" />
                                  ) : (
                                    <CheckCircle2 className="text-emerald-600" />
                                  )}
                                </IconAction>
                              )}
                              {canAdminRevoke && dec.decisionId && (
                                <IconAction
                                  label="Thu hồi phép bay khẩn cấp"
                                  variant="outline"
                                  disabled={busy}
                                  onClick={() =>
                                    setRevokeTarget({
                                      decisionId: dec.decisionId!,
                                      label: `${dec.droneId} (${dec.actionType || 'DECISION'})`,
                                    })
                                  }
                                >
                                  {busy ? (
                                    <Loader2 className="animate-spin text-destructive" />
                                  ) : (
                                    <Ban className="text-destructive" />
                                  )}
                                </IconAction>
                              )}
                              {!canAccept && !canAdminRevoke && (
                                <span className="text-xs text-muted-foreground">—</span>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      )
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        </CardContent>
      </Card>

      <PromptDialog
        open={Boolean(revokeTarget)}
        onOpenChange={(open) => !open && setRevokeTarget(null)}
        title="Thu hồi phép bay theo điều phối Khối 4"
        description={
          revokeTarget
            ? `Nhập lý do thu hồi phép bay cho ${revokeTarget.label}. Hệ thống sẽ hủy kế hoạch và gửi lệnh sang Khối 2 & Khối 4.`
            : ''
        }
        fieldLabel="Lý do thu hồi phép bay"
        placeholder="Ví dụ: Vi phạm hành lang bay / Yêu cầu hạ cánh khẩn cấp từ Khối 4"
        required
        destructive
        confirmLabel="Xác nhận thu hồi"
        onSubmit={async (reason) => {
          if (!revokeTarget) return
          const targetId = revokeTarget.decisionId
          setRevokeTarget(null)
          await handleDecisionAction(targetId, 'REVOKE', reason)
        }}
      />
    </div>
  )
}
