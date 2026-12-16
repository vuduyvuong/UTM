import * as React from 'react'
import { Radio, RefreshCw } from 'lucide-react'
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
import { StatusBadge } from '@/components/common/StatusBadge'

interface MonitoringPageProps {
  me: UserAccount
}

export function MonitoringPage({ me }: MonitoringPageProps) {
  const isOperator = me.role === 'OPERATOR'
  const [feed, setFeed] = React.useState<MonitoringFeed | null>(null)
  const [statusError, setStatusError] = React.useState('')
  const [mySerials, setMySerials] = React.useState<Set<string>>(() => new Set())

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
          <div className="flex items-center gap-2">
            <StatusBadge
              status={statusError ? 'FAILED' : active.length > 0 ? 'ACTIVE' : 'PENDING'}
              label={
                statusError
                  ? `Lỗi: ${statusError}`
                  : active.length > 0
                    ? `Live · ${active.length} UAV · ${totalProg} gói · ${totalDec} quyết định`
                    : `Sẵn sàng nhận từ Khối 4 · ${totalProg} gói`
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
            <h3 className="text-sm font-semibold">Quyết định điều phối nhận từ Khối 4</h3>
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Thời gian</TableHead>
                    <TableHead>UAV / Mã kế hoạch</TableHead>
                    <TableHead>Loại lệnh</TableHead>
                    <TableHead>Nội dung điều phối</TableHead>
                    <TableHead>Lý do</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {decisions.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="h-20 text-center text-muted-foreground">
                        Chưa có quyết định điều phối nào.
                      </TableCell>
                    </TableRow>
                  ) : (
                    decisions.map((dec, idx) => (
                      <TableRow key={idx}>
                        <TableCell className="text-xs tabular-nums">
                          {formatTime(dec.timestampUtc || dec.receivedAtUtc || new Date().toISOString())}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col gap-0.5">
                            <span className="font-medium">{dec.droneId}</span>
                            <span className="text-xs text-muted-foreground">
                              KH: {dec.flightId || 'UNLINKED'}
                            </span>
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
                              <span className="text-xs text-muted-foreground">
                                {dec.decisionStatus}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-sm">{dec.instructionSummary || '—'}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {dec.reason || '—'}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
