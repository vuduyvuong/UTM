import * as React from 'react'
import { History, RefreshCw } from 'lucide-react'
import { api } from '@/lib/api'
import type {
  FlightPlan,
  PageResponse,
  RecallTrajectoryEvent,
  TrajectoryHistoryResponse,
} from '@/types/utm'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'

interface TrackPoint {
  latitude: number
  longitude: number
  eventType?: string
}

function drawTrack(
  canvas: HTMLCanvasElement | null,
  planned: TrackPoint[],
  actual: TrackPoint[],
) {
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  ctx.clearRect(0, 0, canvas.width, canvas.height)
  const all = [...planned, ...actual].filter(
    (p) => p.latitude != null && p.longitude != null,
  )
  if (!all.length) return

  const lats = all.map((p) => p.latitude)
  const lons = all.map((p) => p.longitude)
  const minLat = Math.min(...lats)
  const maxLat = Math.max(...lats)
  const minLon = Math.min(...lons)
  const maxLon = Math.max(...lons)
  const spanLat = Math.max(maxLat - minLat, 0.0005)
  const spanLon = Math.max(maxLon - minLon, 0.0005)
  const pad = 28

  const toX = (lon: number) => pad + ((lon - minLon) / spanLon) * (canvas.width - pad * 2)
  const toY = (lat: number) =>
    canvas.height - pad - ((lat - minLat) / spanLat) * (canvas.height - pad * 2)

  if (planned.length >= 2) {
    ctx.save()
    ctx.strokeStyle = '#38bdf8'
    ctx.lineWidth = 2
    ctx.setLineDash([6, 6])
    ctx.beginPath()
    planned.forEach((p, i) => {
      if (i === 0) ctx.moveTo(toX(p.longitude), toY(p.latitude))
      else ctx.lineTo(toX(p.longitude), toY(p.latitude))
    })
    ctx.stroke()
    ctx.restore()
  }

  if (actual.length >= 1) {
    ctx.strokeStyle = '#22c55e'
    ctx.lineWidth = 2.5
    ctx.beginPath()
    actual.forEach((p, i) => {
      if (i === 0) ctx.moveTo(toX(p.longitude), toY(p.latitude))
      else ctx.lineTo(toX(p.longitude), toY(p.latitude))
    })
    ctx.stroke()

    actual.forEach((p) => {
      ctx.fillStyle =
        p.eventType && p.eventType.includes('HEADING_CHANGE') ? '#f59e0b' : '#22c55e'
      ctx.beginPath()
      ctx.arc(toX(p.longitude), toY(p.latitude), 4, 0, Math.PI * 2)
      ctx.fill()
    })
  }
}

export function RecallPage() {
  const [flights, setFlights] = React.useState<FlightPlan[]>([])
  const [loadingFlights, setLoadingFlights] = React.useState(true)
  const [flightsError, setFlightsError] = React.useState<string | null>(null)
  const [query, setQuery] = React.useState('')

  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [history, setHistory] = React.useState<TrajectoryHistoryResponse | null>(null)
  const [loadingHistory, setLoadingHistory] = React.useState(false)
  const [historyError, setHistoryError] = React.useState<string | null>(null)

  const canvasRef = React.useRef<HTMLCanvasElement | null>(null)

  const loadFlights = React.useCallback(async () => {
    setLoadingFlights(true)
    setFlightsError(null)
    try {
      const page = await api<PageResponse<FlightPlan>>('/flights?size=30&sort=created_at,desc')
      const items = page.content ?? []
      setFlights(items)
      setSelectedId((prev) => {
        if (prev && items.some((f) => f.id === prev)) return prev
        return items[0]?.id ?? null
      })
    } catch (err) {
      setFlightsError(err instanceof Error ? err.message : 'Lỗi tải danh sách kế hoạch bay')
    } finally {
      setLoadingFlights(false)
    }
  }, [])

  const loadHistory = React.useCallback(async (flightId: string) => {
    setLoadingHistory(true)
    setHistoryError(null)
    try {
      const data = await api<TrajectoryHistoryResponse>(
        `/flights/${flightId}/trajectory-history`,
      )
      setHistory(data)
    } catch (err) {
      setHistory(null)
      setHistoryError(err instanceof Error ? err.message : 'Không thể tải lịch sử Recall')
    } finally {
      setLoadingHistory(false)
    }
  }, [])

  React.useEffect(() => {
    void loadFlights()
  }, [loadFlights])

  React.useEffect(() => {
    if (selectedId) {
      void loadHistory(selectedId)
    } else {
      setHistory(null)
    }
  }, [selectedId, loadHistory])

  const actualPoints = React.useMemo<RecallTrajectoryEvent[]>(() => {
    if (!history?.snapshots) return []
    const pts: RecallTrajectoryEvent[] = []
    for (const snap of history.snapshots) {
      for (const ev of snap.events ?? []) {
        pts.push(ev)
      }
    }
    return pts
  }, [history])

  React.useEffect(() => {
    if (!history) return
    drawTrack(canvasRef.current, history.plannedWaypoints ?? [], actualPoints)
  }, [history, actualPoints])

  const filteredFlights = React.useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return flights
    return flights.filter((f) => {
      const haystack = [
        f.departureName,
        f.destinationName,
        f.drone?.serialNumber,
        f.status,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return haystack.includes(q)
    })
  }, [flights, query])

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[340px_1fr]">
      {/* Left: Flight list */}
      <Card className="flex flex-col">
        <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <History className="size-4 text-primary" />
            <span>Danh sách kế hoạch bay</span>
          </CardTitle>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadFlights()}
            disabled={loadingFlights}
          >
            <RefreshCw className={`size-3.5 ${loadingFlights ? 'animate-spin' : ''}`} />
          </Button>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm theo UAV, điểm đi/đến, trạng thái..."
          />

          {loadingFlights && (
            <div className="flex flex-col gap-2">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          )}

          {flightsError && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
              {flightsError}
            </div>
          )}

          {!loadingFlights && !flightsError && filteredFlights.length === 0 && (
            <div className="py-6 text-center text-sm text-muted-foreground">
              Chưa có kế hoạch bay nào phù hợp.
            </div>
          )}

          <div className="flex max-h-[65vh] flex-col gap-2 overflow-y-auto pr-1">
            {filteredFlights.map((f) => {
              const active = f.id === selectedId
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setSelectedId(f.id)}
                  className={`w-full rounded-lg border p-3 text-left transition-colors ${
                    active
                      ? 'border-primary bg-primary/10'
                      : 'border-border bg-card hover:border-primary/50 hover:bg-muted/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold">
                      {f.departureName || 'A'} → {f.destinationName || 'B'}
                    </span>
                    <Badge variant="secondary" className="shrink-0 text-[11px]">
                      {f.status}
                    </Badge>
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    UAV: {f.drone?.serialNumber || f.drone?.id || '—'}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {f.startTime ? new Date(f.startTime).toLocaleString('vi-VN') : '—'}
                  </div>
                </button>
              )
            })}
          </div>
        </CardContent>
      </Card>

      {/* Right: Recall detail, RDP stats, 2D canvas, snapshot timeline */}
      <Card>
        <CardContent className="pt-6">
          {!selectedId && (
            <div className="py-12 text-center text-sm text-muted-foreground">
              Chọn một kế hoạch bay bên trái để xem lịch sử Recall và tỷ lệ nén RDP.
            </div>
          )}

          {selectedId && loadingHistory && (
            <div className="flex flex-col gap-3">
              <Skeleton className="h-8 w-64" />
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Skeleton className="h-20 w-full" />
                <Skeleton className="h-20 w-full" />
                <Skeleton className="h-20 w-full" />
                <Skeleton className="h-20 w-full" />
              </div>
              <Skeleton className="h-64 w-full" />
            </div>
          )}

          {historyError && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
              {historyError}
            </div>
          )}

          {!loadingHistory && !historyError && history && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold">
                    {history.departureName || 'A'} → {history.destinationName || 'B'}{' '}
                    {history.serialNumber ? `(${history.serialNumber})` : ''}
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Lưu trữ hành trình bay theo mô hình Recall (Thresholding + Ramer-Douglas-Peucker)
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {history.status && <Badge variant="secondary">{history.status}</Badge>}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => selectedId && void loadHistory(selectedId)}
                  >
                    <RefreshCw className="mr-1.5 size-3.5" />
                    Làm mới
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-lg border bg-muted/30 p-3">
                  <div className="text-xs text-muted-foreground">Số Snapshot</div>
                  <div className="mt-1 text-xl font-bold">{history.snapshotCount}</div>
                </div>
                <div className="rounded-lg border bg-muted/30 p-3">
                  <div className="text-xs text-muted-foreground">Điểm thô nhận được</div>
                  <div className="mt-1 text-xl font-bold">{history.totalRawPoints}</div>
                </div>
                <div className="rounded-lg border bg-muted/30 p-3">
                  <div className="text-xs text-muted-foreground">Điểm giữ lại (RDP)</div>
                  <div className="mt-1 text-xl font-bold">{history.totalRetainedPoints}</div>
                </div>
                <div className="rounded-lg border bg-muted/30 p-3">
                  <div className="text-xs text-muted-foreground">Tỷ lệ nén</div>
                  <div className="mt-1 text-xl font-bold text-emerald-500">
                    {history.compressionRatioPercent}%
                  </div>
                </div>
              </div>

              <div>
                <div className="mb-2 flex flex-wrap gap-4 text-xs text-muted-foreground">
                  <span className="text-sky-400">--- Đường dự kiến (trajectory_json)</span>
                  <span className="text-emerald-500">━━ Đường thực tế đã nén</span>
                  <span className="text-amber-500">● Điểm đổi hướng / sự kiện</span>
                </div>
                <canvas
                  ref={canvasRef}
                  width={840}
                  height={280}
                  className="h-[280px] w-full rounded-lg border bg-slate-950"
                />
              </div>

              <div>
                <h4 className="mb-2 text-sm font-semibold">Timeline các khung Snapshot</h4>
                {!history.snapshots?.length ? (
                  <div className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
                    Chưa có Snapshot thực tế nào được ghi nhận cho chuyến bay này.
                  </div>
                ) : (
                  <div className="flex flex-col gap-3">
                    {history.snapshots.map((snap) => (
                      <div
                        key={snap.windowIndex}
                        className="rounded-r-lg border border-l-4 border-l-sky-500 bg-muted/20 p-3"
                      >
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                          <span className="font-semibold">
                            Khung #{snap.windowIndex} ({snap.flushReason})
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {new Date(snap.windowStartUtc).toLocaleTimeString('vi-VN')} →{' '}
                            {new Date(snap.windowEndUtc).toLocaleTimeString('vi-VN')} · Nén{' '}
                            {snap.rawPointCount} → {snap.retainedPointCount} điểm
                          </span>
                        </div>
                        {(snap.events ?? []).map((ev, i) => (
                          <div
                            key={`${snap.windowIndex}-${i}`}
                            className="flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-border py-1 text-xs"
                          >
                            <span>
                              <strong>{ev.eventType}</strong> · ({Number(ev.latitude).toFixed(5)},{' '}
                              {Number(ev.longitude).toFixed(5)}) · {ev.altitude ?? '-'}m
                            </span>
                            <span className="text-muted-foreground">
                              {new Date(ev.timestampUtc).toLocaleTimeString('vi-VN')} ·{' '}
                              {ev.heading != null ? `${Math.round(ev.heading)}°` : '-'}
                            </span>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
