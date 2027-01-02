import * as React from 'react'
import {
  ArrowLeftRight,
  Ban,
  Check,
  Download,
  FileDown,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  Pencil,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  X,
  XCircle,
} from 'lucide-react'
import {
  ACTIVE_FILTER_LABELS,
  allPages,
  api,
  DELIVERY_STATUS_LABELS,
  downloadFile,
  DRONE_TYPE_LABELS,
  FLIGHT_STATUS_LABELS,
  formatLocalDateTime,
  formatTime,
  parseLocalUtcIso,
  prettyJson,
  SORT_FILTER_LABELS,
  TARGET_LABELS,
  triggerBlobDownload,
} from '@/lib/api'
import type {
  CrewMember,
  Drone,
  FlightPlan,
  Geozone,
  IntegrationDelivery,
  PageResponse,
  UserAccount,
  VertiportRow,
  Waypoint,
} from '@/types/utm'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { toast } from '@/components/ui/toast'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { DataPagination } from '@/components/common/DataPagination'
import { EmptyState } from '@/components/common/EmptyState'
import { IconAction } from '@/components/common/IconAction'
import { StatusBadge } from '@/components/common/StatusBadge'
import { PageInspector } from '@/components/common/PageInspector'
import {
  detectGeozoneConflicts,
  EndpointPlaceField,
  FlightRouteMap2D,
  reverseGeocodeDaNang,
} from '@/components/flights/FlightRouteMap2D'

interface FlightsPageProps {
  me: UserAccount
  onDataChanged?: () => void
}

interface WaypointDraft {
  latitude: string
  longitude: string
  altitude: string
  time: string
}

const emptyWaypoint = (altitude = '60'): WaypointDraft => ({
  latitude: '',
  longitude: '',
  altitude,
  time: '',
})

export function FlightsPage({ me, onDataChanged }: FlightsPageProps) {
  const isManager = me.role === 'MANAGER'
  const isStaff = isManager
  const isOperator = me.role === 'OPERATOR'
  const isBusinessOperator = isOperator && me.accountType === 'BUSINESS'

  const [rows, setRows] = React.useState<FlightPlan[]>([])
  const [selectedFlightId, setSelectedFlightId] = React.useState<string | null>(null)
  const [page, setPage] = React.useState(0)
  const [size, setSize] = React.useState('10')
  const [sort, setSort] = React.useState('created_at,desc')
  const [isActive, setIsActive] = React.useState('true')
  const [statusFilter, setStatusFilter] = React.useState('ALL')
  const [keyword, setKeyword] = React.useState('')
  const [searchTerm, setSearchTerm] = React.useState('')
  const [totalPages, setTotalPages] = React.useState(0)
  const [totalElements, setTotalElements] = React.useState(0)
  const [loading, setLoading] = React.useState(true)

  // Live Khối 2 status for ACTIVE flights
  const [pausedFlights, setPausedFlights] = React.useState<Set<string>>(() => new Set())
  const [completedFlights, setCompletedFlights] = React.useState<Set<string>>(() => new Set())
  const [simControlError, setSimControlError] = React.useState<{
    title: string
    description: string
  } | null>(null)

  // Choices for Operator submission
  const [myDrones, setMyDrones] = React.useState<Drone[]>([])
  const [myCrew, setMyCrew] = React.useState<CrewMember[]>([])
  const [geozones, setGeozones] = React.useState<Geozone[]>([])
  const [approvedVertiports, setApprovedVertiports] = React.useState<VertiportRow[]>([])
  const [vertiportsLoading, setVertiportsLoading] = React.useState(false)

  // Create Flight Dialog
  const [createOpen, setCreateOpen] = React.useState(false)
  const [editingFlight, setEditingFlight] = React.useState<FlightPlan | null>(null)
  const [selectedDroneIds, setSelectedDroneIds] = React.useState<string[]>([])
  const [departureName, setDepartureName] = React.useState('')
  const [destinationName, setDestinationName] = React.useState('')
  const [departureVertiportId, setDepartureVertiportId] = React.useState('')
  const [destinationVertiportId, setDestinationVertiportId] = React.useState('')
  const [startTime, setStartTime] = React.useState('')
  const [endTime, setEndTime] = React.useState('')
  const [crewMemberId, setCrewMemberId] = React.useState('')
  const [certificateCode, setCertificateCode] = React.useState('')
  const [defaultAltitude, setDefaultAltitude] = React.useState(60)
  const [applyAllAltitude, setApplyAllAltitude] = React.useState(true)
  const [waypoints, setWaypoints] = React.useState<WaypointDraft[]>([emptyWaypoint(), emptyWaypoint()])
  const [mapFocusTarget, setMapFocusTarget] = React.useState<{ lat: number; lng: number; seq: number } | null>(null)
  const [formError, setFormError] = React.useState('')
  const [submitting, setSubmitting] = React.useState(false)

  // Review Dialog
  const [reviewTarget, setReviewTarget] = React.useState<{
    row: FlightPlan
    status: 'APPROVED' | 'REJECTED' | 'REVOKE'
  } | null>(null)
  const [reviewNote, setReviewNote] = React.useState('')
  const [reviewSubmitting, setReviewSubmitting] = React.useState(false)

  // Delivery Dialog
  const [deliveryRows, setDeliveryRows] = React.useState<IntegrationDelivery[] | null>(null)

  // Tracker Dialog
  const [trackerInfo, setTrackerInfo] = React.useState<{ title: string; url: string } | null>(null)
  const [trackerFullscreen, setTrackerFullscreen] = React.useState(false)

  // Trajectory preview Dialog
  const [routeDetailRow, setRouteDetailRow] = React.useState<FlightPlan | null>(null)

  // Strategic 4D check Dialog
  const [strategicTarget, setStrategicTarget] = React.useState<FlightPlan | null>(null)

  // Confirm Dialog
  const [confirmState, setConfirmState] = React.useState<{
    open: boolean
    title: string
    description: string
    destructive?: boolean
    action: () => Promise<void>
  }>({ open: false, title: '', description: '', action: async () => {} })

  const loadChoices = React.useCallback(async () => {
    if (!isOperator) return
    try {
      const drones = await allPages<Drone>(`/drones/owner/${me.id}`)
      setMyDrones(drones)
      if (drones.length === 1) {
        setSelectedDroneIds([drones[0].id])
      }
      if (isBusinessOperator) {
        const crewList = await allPages<CrewMember>('/crew')
        setMyCrew(crewList)
      }
      const zoneList = await allPages<Geozone>('/geozones')
      setGeozones(zoneList)
    } catch {
      // ignore
    }
  }, [isOperator, isBusinessOperator, me.id])

  const load = React.useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ page: String(page), size, sort, isActive })
      if (searchTerm.trim()) params.set('keyword', searchTerm.trim())
      if (statusFilter !== 'ALL') params.set('status', statusFilter)
      const res = await api<PageResponse<FlightPlan>>(`/flights?${params}`)
      setRows(res.content)
      setTotalPages(res.totalPages)
      setTotalElements(res.totalElements)
    } catch (err) {
      toast.add({
        title: 'Không tải được danh sách kế hoạch bay',
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      })
    } finally {
      setLoading(false)
    }
  }, [page, size, sort, isActive, statusFilter, searchTerm])

  React.useEffect(() => {
    void loadChoices()
  }, [loadChoices])

  React.useEffect(() => {
    if (!createOpen) return
    let cancelled = false
    setVertiportsLoading(true)
    void api<VertiportRow[]>('/vertiports/approved')
      .then((items) => {
        if (!cancelled) setApprovedVertiports(items)
      })
      .catch((err) => {
        if (!cancelled) {
          setApprovedVertiports([])
          setFormError(err instanceof Error ? err.message : 'Không tải được danh sách sân đáp đã duyệt.')
        }
      })
      .finally(() => {
        if (!cancelled) setVertiportsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [createOpen])

  React.useEffect(() => {
    if (!editingFlight || approvedVertiports.length === 0) return
    try {
      const points = JSON.parse(editingFlight.trajectoryJson) as Waypoint[]
      const findPad = (point: Waypoint | undefined) =>
        point && approvedVertiports.find((pad) =>
          Math.abs(pad.latitude - point.latitude) <= 0.00001 &&
          Math.abs(pad.longitude - point.longitude) <= 0.00001,
        )?.id || ''
      setDepartureVertiportId(findPad(points[0]))
      setDestinationVertiportId(findPad(points[points.length - 1]))
    } catch {
      setDepartureVertiportId('')
      setDestinationVertiportId('')
    }
  }, [editingFlight, approvedVertiports])

  React.useEffect(() => {
    void load()
  }, [load])

  // Poll Khối 2 (:8001) when any row is ACTIVE
  React.useEffect(() => {
    const activeRows = rows.filter((r) => r.status === 'ACTIVE')
    if (activeRows.length === 0) {
      setPausedFlights(new Set())
      setCompletedFlights(new Set())
      return
    }
    let cancelled = false
    async function poll() {
      try {
        const res = await fetch('http://127.0.0.1:8001/api/state')
        if (!res.ok || cancelled) return
        const data = await res.json()
        const liveUavs = Object.values(data?.live_uavs || {}) as Array<{
          flightPlanId?: string
          uav_id?: string
          status?: { flight_mode?: string; mission_completed?: boolean }
          mission_completed?: boolean
        }>
        const nextPaused = new Set<string>()
        const nextCompleted = new Set<string>()
        for (const row of activeRows) {
          const pkt =
            liveUavs.find((u) => u.flightPlanId === row.id) ||
            liveUavs.find((u) => !u.flightPlanId && u.uav_id === row.drone?.serialNumber)
          if (!pkt) continue
          if (pkt.status?.flight_mode === 'AUTO.LOITER') nextPaused.add(row.id)
          if (pkt.status?.mission_completed || pkt.mission_completed) nextCompleted.add(row.id)
        }
        if (!cancelled) {
          setPausedFlights(nextPaused)
          setCompletedFlights(nextCompleted)
        }
      } catch {
        // Khối 2 offline
      }
    }
    void poll()
    const timer = window.setInterval(() => void poll(), 2000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [rows])

  function syncEndpointTimes(nextStart: string, nextEnd: string, list: WaypointDraft[]) {
    if (list.length < 2) return list
    const copy = [...list]
    if (nextStart) copy[0] = { ...copy[0], time: nextStart }
    if (nextEnd) copy[copy.length - 1] = { ...copy[copy.length - 1], time: nextEnd }
    return copy
  }

  function fillSampleRoute() {
    setFormError('')
    if (myDrones.length > 0 && selectedDroneIds.length === 0) {
      setSelectedDroneIds([myDrones[0].id])
    }
    const now = Date.now()
    const s = formatLocalDateTime(new Date(now + 5 * 60 * 1000))
    const m = formatLocalDateTime(new Date(now + 12 * 60 * 1000))
    const e = formatLocalDateTime(new Date(now + 20 * 60 * 1000))
    setDepartureName('Vertiport Cầu Rồng (Mặt đất), Đà Nẵng')
    setDestinationName('Công viên Bờ Đông (Mặt đất), Đà Nẵng')
    setDepartureVertiportId('')
    setDestinationVertiportId('')
    setStartTime(s)
    setEndTime(e)
    setDefaultAltitude(80)
    setWaypoints([
      { latitude: '16.0612', longitude: '108.2245', altitude: '78', time: s },
      { latitude: '16.0612', longitude: '108.2253', altitude: '82', time: m },
      { latitude: '16.0646', longitude: '108.2278', altitude: '84', time: e },
    ])
    setMapFocusTarget({ lat: 16.0628, lng: 108.226, seq: Date.now() })
    toast.add({ title: 'Đã điền lộ trình mẫu Đà Nẵng.', type: 'info' })
  }

  function handleDefaultAltitudeChange(nextAlt: number) {
    const clamped = Math.max(0, Math.min(120, Math.round(nextAlt)))
    setDefaultAltitude(clamped)
    if (applyAllAltitude) {
      setWaypoints((prev) => prev.map((wp) => ({ ...wp, altitude: String(clamped) })))
    }
  }

  function updateEndpointLabelFromCoords(index: number, total: number, lat: number, lng: number, explicitLabel?: string) {
    const fallback = `${lat.toFixed(4)}, ${lng.toFixed(4)}`
    if (index === 0) {
      if (explicitLabel) {
        setDepartureName(explicitLabel)
      } else {
        setDepartureName(fallback)
        void reverseGeocodeDaNang(lat, lng).then((name) => {
          if (name) setDepartureName(name)
        })
      }
    } else if (index === total - 1 && total >= 2) {
      if (explicitLabel) {
        setDestinationName(explicitLabel)
      } else {
        setDestinationName(fallback)
        void reverseGeocodeDaNang(lat, lng).then((name) => {
          if (name) setDestinationName(name)
        })
      }
    }
  }

  function setEndpointFromInput(which: 'DEP' | 'DEST', lat: number, lng: number, explicitAltitude?: number) {
    setWaypoints((prev) => {
      const list = prev.length >= 2 ? [...prev] : [emptyWaypoint(String(defaultAltitude)), emptyWaypoint(String(defaultAltitude))]
      const targetIdx = which === 'DEP' ? 0 : list.length - 1
      list[targetIdx] = {
        ...list[targetIdx],
        latitude: String(lat),
        longitude: String(lng),
        altitude:
          explicitAltitude !== undefined
            ? String(explicitAltitude)
            : list[targetIdx].altitude.trim()
              ? list[targetIdx].altitude
              : String(defaultAltitude),
      }
      return syncEndpointTimes(startTime, endTime, list)
    })
    setMapFocusTarget({ lat, lng, seq: Date.now() })
  }

  function selectVertiport(which: 'DEP' | 'DEST', id: string) {
    const pad = approvedVertiports.find((item) => item.id === id)
    if (which === 'DEP') setDepartureVertiportId(pad?.id || '')
    else setDestinationVertiportId(pad?.id || '')
    if (!pad) return
    const label = `${pad.name} (${pad.code})`
    if (which === 'DEP') setDepartureName(label)
    else setDestinationName(label)
    const targetAlt = Math.min(120, Math.round((Math.max(0, pad.elevationM) + 5) * 10) / 10)
    setEndpointFromInput(which, pad.latitude, pad.longitude, targetAlt)
  }

  function openEditFlight(flight: FlightPlan) {
    try {
      const points = JSON.parse(flight.trajectoryJson) as Waypoint[]
      if (!Array.isArray(points) || points.length < 2) throw new Error('Lộ trình không hợp lệ.')
      setEditingFlight(flight)
      setSelectedDroneIds([flight.drone.id])
      setDepartureName(flight.departureName || '')
      setDestinationName(flight.destinationName || '')
      setDepartureVertiportId('')
      setDestinationVertiportId('')
      setStartTime(formatLocalDateTime(new Date(flight.startTime)))
      setEndTime(formatLocalDateTime(new Date(flight.endTime)))
      setCrewMemberId(flight.crewMemberId || '')
      setCertificateCode(flight.assignedCertificateCode || '')
      setWaypoints(points.map((point) => ({
        latitude: String(point.latitude),
        longitude: String(point.longitude),
        altitude: String(point.altitude),
        time: point.time ? formatLocalDateTime(new Date(point.time)) : '',
      })))
      setDefaultAltitude(Math.round(points[0].altitude || 60))
      setFormError('')
      setCreateOpen(true)
    } catch (err) {
      toast.add({ title: err instanceof Error ? err.message : 'Không đọc được kế hoạch bay.', type: 'error' })
    }
  }

  function handleAddOrPickMapPoint(lat: number, lng: number, label?: string) {
    const emptyIdx = waypoints.findIndex((w) => !w.latitude.trim() || !w.longitude.trim())
    const targetIndex = emptyIdx !== -1 ? emptyIdx : waypoints.length
    const nextTotal = emptyIdx !== -1 ? waypoints.length : waypoints.length + 1

    setWaypoints((prev) => {
      const idx = prev.findIndex((w) => !w.latitude.trim() || !w.longitude.trim())
      if (idx !== -1) {
        return syncEndpointTimes(
          startTime,
          endTime,
          prev.map((w, i) =>
            i === idx
              ? {
                  ...w,
                  latitude: String(lat),
                  longitude: String(lng),
                  altitude: w.altitude.trim() ? w.altitude : String(defaultAltitude),
                }
              : w,
          ),
        )
      }
      return syncEndpointTimes(startTime, endTime, [
        ...prev,
        {
          latitude: String(lat),
          longitude: String(lng),
          altitude: String(defaultAltitude),
          time: '',
        },
      ])
    })

    updateEndpointLabelFromCoords(targetIndex, nextTotal, lat, lng, label)
    if (targetIndex === 0) setDepartureVertiportId('')
    if (targetIndex === nextTotal - 1 && nextTotal >= 2) setDestinationVertiportId('')
  }

  function handleMoveMapPoint(index: number, lat: number, lng: number) {
    const total = waypoints.length
    setWaypoints((prev) =>
      prev.map((w, i) => (i === index ? { ...w, latitude: String(lat), longitude: String(lng) } : w)),
    )
    updateEndpointLabelFromCoords(index, total, lat, lng)
    if (index === 0) setDepartureVertiportId('')
    if (index === total - 1) setDestinationVertiportId('')
  }

  function handleResetMapRoute() {
    setWaypoints(
      syncEndpointTimes(startTime, endTime, [
        emptyWaypoint(String(defaultAltitude)),
        emptyWaypoint(String(defaultAltitude)),
      ]),
    )
    setDepartureName('')
    setDestinationName('')
    setDepartureVertiportId('')
    setDestinationVertiportId('')
  }

  const geozoneConflicts = React.useMemo(
    () => detectGeozoneConflicts(waypoints, geozones, defaultAltitude),
    [waypoints, geozones, defaultAltitude],
  )

  async function handleSubmitFlight(e: React.FormEvent) {
    e.preventDefault()
    setFormError('')

    if (selectedDroneIds.length === 0) {
      setFormError(
        myDrones.length
          ? 'Vui lòng chọn ít nhất một UAV tham gia.'
          : 'Tài khoản chưa có UAV nào. Hãy khai báo UAV ở mục Phương tiện trước.',
      )
      return
    }
    if (selectedDroneIds.length > 50) {
      setFormError('Mỗi đợt gửi có tối đa 50 UAV.')
      return
    }
    if (!departureName.trim()) {
      setFormError('Vui lòng nhập Điểm đi.')
      return
    }
    if (!destinationName.trim()) {
      setFormError('Vui lòng nhập Điểm đến.')
      return
    }

    const startUtc = parseLocalUtcIso(startTime)
    const endUtc = parseLocalUtcIso(endTime)
    if (!startUtc || !endUtc) {
      setFormError('Vui lòng chọn giờ Cất cánh và Hạ cánh dự kiến (UTC+7).')
      return
    }
    const startMs = Date.parse(startUtc)
    const endMs = Date.parse(endUtc)
    if (startMs <= Date.now()) {
      setFormError('Giờ cất cánh dự kiến phải lớn hơn thời điểm hiện tại.')
      return
    }
    if (endMs <= startMs) {
      setFormError('Giờ hạ cánh phải sau giờ cất cánh.')
      return
    }
    if (waypoints.length < 2) {
      setFormError('Cần ít nhất 2 waypoint (điểm đi và điểm đến).')
      return
    }

    const parsed: Array<Waypoint & { _ms: number }> = []
    for (let i = 0; i < waypoints.length; i++) {
      const wp = waypoints[i]
      const lat = Number(String(wp.latitude).trim().replace(',', '.'))
      const lng = Number(String(wp.longitude).trim().replace(',', '.'))
      const alt = Number(String(wp.altitude).trim().replace(',', '.'))
      if (!wp.latitude.trim() || !Number.isFinite(lat) || Math.abs(lat) > 90) {
        setFormError(`Waypoint ${i + 1}: Vui lòng chọn vị trí trên bản đồ 2D.`)
        return
      }
      if (!wp.longitude.trim() || !Number.isFinite(lng) || Math.abs(lng) > 180) {
        setFormError(`Waypoint ${i + 1}: Vui lòng chọn vị trí trên bản đồ 2D.`)
        return
      }
      if (!wp.altitude.trim() || !Number.isFinite(alt) || alt < 0 || alt > 120) {
        setFormError(`Waypoint ${i + 1}: Độ cao mô phỏng phải từ 0 đến 120 m AGL.`)
        return
      }
      let tStr = wp.time
      if (!tStr) {
        if (i === 0) tStr = startTime
        else if (i === waypoints.length - 1) tStr = endTime
        else {
          const interpMs = startMs + ((endMs - startMs) * i) / (waypoints.length - 1)
          tStr = formatLocalDateTime(new Date(interpMs))
        }
      }
      const timeIso = parseLocalUtcIso(tStr)
      if (!timeIso) {
        setFormError(`Waypoint ${i + 1}: Thời gian không hợp lệ.`)
        return
      }
      const ms = Date.parse(timeIso)
      if (ms < startMs || ms > endMs) {
        setFormError(`Waypoint ${i + 1}: Thời gian phải nằm trong khoảng cất/hạ cánh.`)
        return
      }
      if (i > 0 && ms <= parsed[i - 1]._ms) {
        setFormError(`Waypoint ${i + 1}: Thời gian phải lớn hơn Waypoint ${i}.`)
        return
      }
      parsed.push({ latitude: lat, longitude: lng, altitude: alt, time: timeIso, _ms: ms })
    }

    if (parsed[0]._ms !== startMs || parsed[parsed.length - 1]._ms !== endMs) {
      setFormError('Thời gian waypoint đầu/cuối phải khớp với giờ cất/hạ cánh.')
      return
    }

    if (departureVertiportId) {
      const depPad = approvedVertiports.find((pad) => pad.id === departureVertiportId)
      if (depPad && parsed[0].altitude + 1e-6 < depPad.elevationM) {
        setFormError(
          `Waypoint 1 (điểm đi): Độ cao ${parsed[0].altitude}m không được thấp hơn cao độ sân đáp ${depPad.code} (${depPad.elevationM}m).`,
        )
        return
      }
    }
    if (destinationVertiportId) {
      const destPad = approvedVertiports.find((pad) => pad.id === destinationVertiportId)
      const lastWp = parsed[parsed.length - 1]
      if (destPad && lastWp.altitude + 1e-6 < destPad.elevationM) {
        setFormError(
          `Waypoint ${parsed.length} (điểm đến): Độ cao ${lastWp.altitude}m không được thấp hơn cao độ sân đáp ${destPad.code} (${destPad.elevationM}m).`,
        )
        return
      }
    }

    const cleanPoints: Waypoint[] = parsed.map(({ latitude, longitude, altitude, time }) => ({
      latitude,
      longitude,
      altitude,
      time,
    }))

    setSubmitting(true)
    try {
      const payload: Record<string, unknown> = {
        departureName: departureName.trim(),
        destinationName: destinationName.trim(),
        startTime: startUtc,
        endTime: endUtc,
        trajectoryJson: JSON.stringify(cleanPoints),
      }
      if (departureVertiportId) payload.departureVertiportId = departureVertiportId
      if (destinationVertiportId) payload.destinationVertiportId = destinationVertiportId
      if (crewMemberId) payload.crewMemberId = crewMemberId
      if (certificateCode.trim()) payload.certificateCode = certificateCode.trim()

      const created = editingFlight
        ? [await api<FlightPlan>(`/flights/${editingFlight.id}`, 'PUT', { ...payload, droneId: selectedDroneIds[0] })]
        : await api<FlightPlan[]>('/flights/batch', 'POST', { ...payload, droneIds: selectedDroneIds })
      setCreateOpen(false)
      setEditingFlight(null)
      setDepartureName('')
      setDestinationName('')
      setDepartureVertiportId('')
      setDestinationVertiportId('')
      setStartTime('')
      setEndTime('')
      setCrewMemberId('')
      setCertificateCode('')
      setWaypoints([emptyWaypoint(String(defaultAltitude)), emptyWaypoint(String(defaultAltitude))])
      setMapFocusTarget(null)
      setPage(0)
      setStatusFilter('PENDING,APPROVED')
      if (editingFlight) {
        toast.add({ title: 'Đã lưu thay đổi. Kế hoạch đang chờ Manager duyệt lại.', type: 'success' })
      } else {
        const approvedCount = created.filter((f) => f.status === 'APPROVED').length
        toast.add({
          title: approvedCount > 0
            ? `Đã tự động duyệt ${approvedCount} kế hoạch (vùng xanh <= 50m).`
            : `Đã gửi ${created.length} kế hoạch chờ duyệt.`,
          type: 'success',
        })
      }
      await load()
      onDataChanged?.()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gửi kế hoạch thất bại.')
    } finally {
      setSubmitting(false)
    }
  }

  function formatKhoi2CommandError(
    commandType: string,
    statusCode: string | undefined,
    feedbackMsg: string | undefined,
    httpStatus?: number,
  ): { title: string; description: string } {
    const detail = feedbackMsg?.trim()
    switch (statusCode) {
      case 'REJECTED_PLAN_MISMATCH':
        return {
          title: 'Lệch kế hoạch bay trên mô phỏng Khối 2',
          description: `${detail ? `${detail}. ` : ''}Hãy kiểm tra lại chuyến đang ACTIVE hoặc đồng bộ lại dữ liệu Khối 2 rồi thử lại.`,
        }
      case 'REJECTED_UNKNOWN_UAV':
        return {
          title: 'Không tìm thấy UAV trên mô phỏng Khối 2',
          description: `${detail ? `${detail}. ` : ''}Hãy đảm bảo UAV đã được nạp vào phiên mô phỏng (:8001) rồi thử lại.`,
        }
      case 'REJECTED_OUT_OF_ENVELOPE':
      case 'REJECTED_INVALID_PARAMS':
        return {
          title: 'Lệnh điều khiển không hợp lệ',
          description: detail || `Khối 2 từ chối lệnh ${commandType}. Vui lòng kiểm tra lại trạng thái chuyến bay.`,
        }
      default:
        return {
          title: 'Lỗi điều khiển mô phỏng Khối 2',
          description:
            detail ||
            `Không gửi được lệnh ${commandType} tới mô phỏng Khối 2 (:8001)${httpStatus ? ` (HTTP ${httpStatus})` : ''}.`,
        }
    }
  }

  async function handleTogglePause(row: FlightPlan) {
    const wasPaused = pausedFlights.has(row.id)
    const commandType = wasPaused ? 'RESUME_MISSION' : 'HOLD_POSITION'
    setSimControlError(null)
    try {
      const resp = await fetch('http://127.0.0.1:8001/api/commands', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uav_id: row.drone?.serialNumber || 'uav-1',
          command_type: commandType,
          parameters: { flight_plan_id: row.id },
        }),
      })
      if (!resp.ok) {
        let statusCode: string | undefined
        let feedbackMsg: string | undefined
        try {
          const payload = (await resp.json()) as {
            detail?:
              | string
              | {
                  command?: { status?: string }
                  feedback?: { message?: string }
                }
          }
          if (typeof payload.detail === 'string') {
            feedbackMsg = payload.detail
          } else if (payload.detail && typeof payload.detail === 'object') {
            statusCode = payload.detail.command?.status
            feedbackMsg = payload.detail.feedback?.message
          }
        } catch {
          // ignore non-JSON error body
        }
        const formatted = formatKhoi2CommandError(commandType, statusCode, feedbackMsg, resp.status)
        setSimControlError(formatted)
        toast.add({
          title: formatted.title,
          description: formatted.description,
          type: 'error',
        })
        return
      }
      setPausedFlights((prev) => {
        const next = new Set(prev)
        if (wasPaused) next.delete(row.id)
        else next.add(row.id)
        return next
      })
      toast.add({
        title: wasPaused ? 'Đã tiếp tục bay (Resume).' : 'Đã tạm dừng UAV tại chỗ (Pause).',
        type: 'success',
      })
    } catch {
      const formatted = {
        title: 'Không kết nối được mô phỏng Khối 2 (:8001)',
        description:
          'Dịch vụ mô phỏng Khối 2 chưa chạy hoặc không phản hồi tại http://127.0.0.1:8001. Hãy kiểm tra và thử lại.',
      }
      setSimControlError(formatted)
      toast.add({
        title: formatted.title,
        description: formatted.description,
        type: 'error',
      })
    }
  }

  async function handleStatusChange(row: FlightPlan, nextStatus: 'ACTIVE' | 'COMPLETED') {
    try {
      await api(`/flights/${row.id}/status`, 'PUT', { status: nextStatus })
      if (nextStatus === 'ACTIVE') {
        let wp: Waypoint[] = []
        try {
          wp = JSON.parse(row.trajectoryJson || '[]')
        } catch {
          // ignore
        }
        void fetch('http://127.0.0.1:8001/api/integration/flight-plans', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            eventType: 'flightplan.accepted',
            flightPlan: {
              flightId: row.id,
              serialNumber: row.drone?.serialNumber,
              status: 'ACTIVE',
              waypoints: wp,
              performanceProfile: { maxSpeedMps: row.drone?.maxSpeed || 14 },
            },
          }),
        }).catch(() => {})
      }
      toast.add({ title: 'Đã cập nhật trạng thái chuyến bay.', type: 'success' })
      await load()
      onDataChanged?.()
    } catch (err) {
      toast.add({
        title: 'Cập nhật thất bại',
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      })
    }
  }

  async function handleReviewSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!reviewTarget) return
    const note = reviewNote.trim()
    if ((reviewTarget.status === 'REJECTED' || reviewTarget.status === 'REVOKE') && !note) {
      toast.add({
        title:
          reviewTarget.status === 'REVOKE'
            ? 'Vui lòng nhập lý do khi thu hồi phép bay.'
            : 'Vui lòng nhập lý do khi từ chối kế hoạch bay.',
        type: 'error',
      })
      return
    }
    setReviewSubmitting(true)
    try {
      if (reviewTarget.status === 'REVOKE') {
        await api(`/flights/${reviewTarget.row.id}/revoke`, 'PUT', { reviewNote: note })
      } else {
        await api(`/flights/${reviewTarget.row.id}/status`, 'PUT', {
          status: reviewTarget.status,
          reviewNote: note,
        })
      }
      toast.add({
        title:
          reviewTarget.status === 'REVOKE'
            ? 'Đã thu hồi phép bay.'
            : reviewTarget.status === 'APPROVED'
              ? 'Đã duyệt kế hoạch bay.'
              : 'Đã từ chối kế hoạch bay.',
        type: 'success',
      })
      setReviewTarget(null)
      setReviewNote('')
      await load()
      onDataChanged?.()
    } catch (err) {
      toast.add({
        title: 'Xét duyệt thất bại',
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      })
    } finally {
      setReviewSubmitting(false)
    }
  }

  async function openDeliveryDetails(row: FlightPlan) {
    try {
      const list = await api<IntegrationDelivery[]>(`/flights/${row.id}/integration`)
      setDeliveryRows(list)
    } catch (err) {
      toast.add({
        title: 'Không tải được dữ liệu tích hợp',
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      })
    }
  }

  async function downloadAcceptedPlan(row: FlightPlan) {
    try {
      const plan = await api<unknown>(`/flights/${row.id}/accepted-plan`)
      triggerBlobDownload(
        new Blob([JSON.stringify(plan, null, 2)], { type: 'application/json;charset=utf-8' }),
        `flightplan-accepted-${row.id}.json`,
      )
    } catch (err) {
      toast.add({
        title: 'Không tải được lộ trình đã duyệt',
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      })
    }
  }

  function openTracker(row: FlightPlan) {
    const opParam = me.id ? `&operatorId=${encodeURIComponent(me.id)}` : ''
    const url = `http://localhost:3000/?mode=user&planId=${encodeURIComponent(row.id)}${opParam}&embed=1`
    setTrackerFullscreen(false)
    setTrackerInfo({
      title: `Theo dõi lộ trình · ${row.drone.serialNumber} (${row.departureName || ''} → ${row.destinationName || ''})`,
      url,
    })
  }

  function parsePoints(row: FlightPlan): Waypoint[] {
    try {
      const arr = JSON.parse(row.trajectoryJson || '[]')
      return Array.isArray(arr) ? arr : []
    } catch {
      return []
    }
  }

  const selectedFlight = rows.find((row) => row.id === selectedFlightId) ?? rows[0]

  return (
    <div className="flex flex-col gap-4">
    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
    <Card>
      <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle className="text-base">Danh sách kế hoạch bay 4D</CardTitle>
        <div className="flex items-center gap-1.5">
          <IconAction
            label="Xuất báo cáo lịch sử bay (CSV)"
            variant="outline"
            onClick={() =>
              void downloadFile(
                '/api/flights/export.csv',
                'utm-flight-history.csv',
                'Không xuất được báo cáo CSV',
              ).catch((err) =>
                toast.add({
                  title: err instanceof Error ? err.message : 'Lỗi xuất CSV',
                  type: 'error',
                }),
              )
            }
          >
            <Download />
          </IconAction>
          <IconAction
            label="Làm mới"
            variant="outline"
            onClick={() => {
              void loadChoices()
              void load()
            }}
          >
            <RefreshCw />
          </IconAction>
          {isOperator && (
            <IconAction
              label="Tạo kế hoạch bay"
              variant="default"
              onClick={() => {
                setEditingFlight(null)
                setFormError('')
                setCreateOpen(true)
              }}
            >
              <Plus />
            </IconAction>
          )}
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-8"
              placeholder="Tìm số sê-ri UAV, điểm đi/đến hoặc Operator..."
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  setPage(0)
                  setSearchTerm(keyword)
                }
              }}
            />
          </div>

          <Select
            value={statusFilter}
            onValueChange={(v) => {
              if (v) {
                setStatusFilter(v)
                setPage(0)
              }
            }}
          >
            <SelectTrigger className="w-48">
              <SelectValue>
                {statusFilter === 'ALL'
                  ? 'Tất cả kế hoạch'
                  : statusFilter === 'PENDING,APPROVED'
                    ? 'Chờ / Đã duyệt'
                    : statusFilter === 'ACTIVE,COMPLETED'
                      ? 'Đang bay / Hoàn thành'
                      : statusFilter === 'REJECTED,CANCELLED'
                        ? 'Từ chối / Đã hủy'
                        : statusFilter}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="ALL">Tất cả kế hoạch</SelectItem>
                <SelectItem value="PENDING,APPROVED">Chờ / Đã duyệt</SelectItem>
                <SelectItem value="ACTIVE,COMPLETED">Đang bay / Hoàn thành</SelectItem>
                <SelectItem value="REJECTED,CANCELLED">Từ chối / Đã hủy</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>

          <Select
            value={isActive}
            onValueChange={(v) => {
              if (v) {
                setIsActive(v)
                setPage(0)
              }
            }}
          >
            <SelectTrigger className="w-40">
              <SelectValue>{ACTIVE_FILTER_LABELS[isActive] ?? isActive}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="true">Đang hiệu lực</SelectItem>
                <SelectItem value="false">Đã xóa mềm</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>

          <Select
            value={sort}
            onValueChange={(v) => {
              if (v) {
                setSort(v)
                setPage(0)
              }
            }}
          >
            <SelectTrigger className="w-40">
              <SelectValue>{SORT_FILTER_LABELS[sort] ?? sort}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="created_at,desc">Mới tạo trước</SelectItem>
                <SelectItem value="created_at,asc">Cũ tạo trước</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>

          <Select
            value={size}
            onValueChange={(v) => {
              if (v) {
                setSize(v)
                setPage(0)
              }
            }}
          >
            <SelectTrigger className="w-32">
              <SelectValue>{size} dòng</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="10">10 dòng</SelectItem>
                <SelectItem value="25">25 dòng</SelectItem>
                <SelectItem value="50">50 dòng</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>

          <IconAction
            label="Tìm kiếm"
            variant="secondary"
            onClick={() => {
              setPage(0)
              setSearchTerm(keyword)
            }}
          >
            <Search />
          </IconAction>
        </div>

        {simControlError && (
          <Alert variant="destructive" role="alert" className="mb-3 flex items-start justify-between gap-3">
            <AlertDescription className="text-sm">
              <span className="font-semibold">{simControlError.title}: </span>
              <span>{simControlError.description}</span>
            </AlertDescription>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-6 w-6 shrink-0 text-destructive hover:bg-destructive/10"
              aria-label="Đóng thông báo lỗi"
              onClick={() => setSimControlError(null)}
            >
              <X className="h-4 w-4" />
            </Button>
          </Alert>
        )}

        {/* Table */}
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Phương tiện</TableHead>
                <TableHead>Lộ trình</TableHead>
                <TableHead>Trạng thái</TableHead>
                <TableHead className="text-right">Thao tác</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={4}>
                      <Skeleton className="h-12 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              ) : rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4}>
                    <EmptyState
                      title="Chưa có kế hoạch bay phù hợp"
                      description="Nộp kế hoạch bay 4D mới hoặc thay đổi bộ lọc trạng thái."
                      actionLabel={isOperator ? 'Nộp kế hoạch bay' : undefined}
                      onAction={
                        isOperator
                          ? () => {
                              setEditingFlight(null)
                              setFormError('')
                              setCreateOpen(true)
                            }
                          : undefined
                      }
                    />
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((row) => {
                  const active = row.isActive && !row.deletedAt
                  const isOwner = isOperator && row.operator?.id === me.id
                  const isPaused = pausedFlights.has(row.id)
                  const isCompleted = completedFlights.has(row.id)
                  const canCancel = new Date(row.startTime) > new Date()

                  return (
                    <TableRow key={row.id} tabIndex={0} aria-selected={selectedFlight?.id === row.id} onClick={() => setSelectedFlightId(row.id)} onKeyDown={(event) => event.key === 'Enter' && setSelectedFlightId(row.id)} className="cursor-pointer">
                      <TableCell>
                        <span className="font-medium">{row.drone?.serialNumber || 'Chưa gán UAV'}</span>
                      </TableCell>
                      <TableCell>
                        <button
                          type="button"
                          onClick={() => setRouteDetailRow(row)}
                          className="cursor-pointer text-left font-medium hover:text-primary hover:underline"
                        >
                          {row.departureName || 'Điểm đi'} → {row.destinationName || 'Điểm đến'}
                        </button>
                      </TableCell>
                      <TableCell>
                        <StatusBadge
                          status={row.status}
                          label={FLIGHT_STATUS_LABELS[row.status] || row.status}
                          className="w-fit"
                        />
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center justify-end gap-1">
                          {/* Primary icon actions */}
                          {active && isManager && row.status === 'PENDING' && (
                            <>
                              <IconAction
                                label="Duyệt kế hoạch"
                                onClick={() => {
                                  setReviewNote('')
                                  setReviewTarget({ row, status: 'APPROVED' })
                                }}
                              >
                                <Check />
                              </IconAction>
                              <IconAction
                                label="Từ chối kế hoạch"
                                onClick={() => {
                                  setReviewNote('')
                                  setReviewTarget({ row, status: 'REJECTED' })
                                }}
                              >
                                <X />
                              </IconAction>
                            </>
                          )}
                          {active && isManager && ['APPROVED', 'ACTIVE'].includes(row.status) && (
                            <IconAction
                              label="Thu hồi phép bay"
                              onClick={() => {
                                setReviewNote('')
                                setReviewTarget({ row, status: 'REVOKE' })
                              }}
                            >
                              <Ban />
                            </IconAction>
                          )}

                          {active && isOwner && row.status === 'APPROVED' && (
                            <>
                              {canCancel && (
                                <IconAction label="Sửa kế hoạch" onClick={() => openEditFlight(row)}>
                                  <Pencil />
                                </IconAction>
                              )}
                              <IconAction
                                label="Bắt đầu bay"
                                onClick={() => void handleStatusChange(row, 'ACTIVE')}
                              >
                                <Play />
                              </IconAction>
                              {canCancel && (
                                <IconAction
                                  label="Hủy kế hoạch"
                                  onClick={() =>
                                    setConfirmState({
                                      open: true,
                                      title: 'Hủy kế hoạch bay',
                                      description: `Xác nhận hủy kế hoạch của UAV ${row.drone?.serialNumber}?`,
                                      destructive: true,
                                      action: async () => {
                                        await api(`/flights/${row.id}/cancel`, 'PUT')
                                        toast.add({ title: 'Đã hủy kế hoạch bay.', type: 'success' })
                                        await load()
                                        onDataChanged?.()
                                      },
                                    })
                                  }
                                >
                                  <XCircle />
                                </IconAction>
                              )}
                            </>
                          )}

                          {active && isOwner && row.status === 'ACTIVE' && (
                            <>
                              <IconAction
                                label={isPaused ? 'Tiếp tục bay (Resume)' : 'Tạm dừng (Pause)'}
                                onClick={() => void handleTogglePause(row)}
                              >
                                {isPaused ? <Play /> : <Pause />}
                              </IconAction>
                              <IconAction
                                label={
                                  isCompleted
                                    ? 'Kết thúc chuyến bay'
                                    : 'Chỉ kết thúc được khi UAV đã hoàn thành bay'
                                }
                                disabled={!isCompleted}
                                onClick={() => void handleStatusChange(row, 'COMPLETED')}
                              >
                                <Square />
                              </IconAction>
                              <IconAction label="Xem lộ trình bay" onClick={() => openTracker(row)}>
                                <MapIcon />
                              </IconAction>
                            </>
                          )}

                          {active && isOwner && row.status === 'COMPLETED' && (
                            <IconAction label="Xem lộ trình bay" onClick={() => openTracker(row)}>
                              <MapIcon />
                            </IconAction>
                          )}

                          {active && ['PENDING', 'APPROVED'].includes(row.status) && (
                            <IconAction
                              label="Kiểm tra xung đột 4D"
                              onClick={() => setStrategicTarget(row)}
                            >
                              <ShieldAlert />
                            </IconAction>
                          )}

                          {active && isOwner && row.status === 'PENDING' && canCancel && (
                            <>
                              <IconAction label="Sửa kế hoạch" onClick={() => openEditFlight(row)}>
                                <Pencil />
                              </IconAction>
                              <IconAction
                                label="Hủy kế hoạch"
                                onClick={() =>
                                  setConfirmState({
                                    open: true,
                                    title: 'Hủy kế hoạch bay',
                                    description: `Xác nhận hủy kế hoạch của UAV ${row.drone?.serialNumber}?`,
                                    destructive: true,
                                    action: async () => {
                                      await api(`/flights/${row.id}/cancel`, 'PUT')
                                      toast.add({ title: 'Đã hủy kế hoạch bay.', type: 'success' })
                                      await load()
                                      onDataChanged?.()
                                    },
                                  })
                                }
                              >
                                <XCircle />
                              </IconAction>
                            </>
                          )}

                          {!active && isManager && (
                            <IconAction
                              label="Khôi phục"
                              onClick={() =>
                                setConfirmState({
                                  open: true,
                                  title: 'Khôi phục kế hoạch bay',
                                  description: `Khôi phục kế hoạch ${row.drone?.serialNumber}?`,
                                  action: async () => {
                                    await api(`/flights/${row.id}/restore`, 'PUT')
                                    toast.add({ title: 'Đã khôi phục kế hoạch.', type: 'success' })
                                    await load()
                                    onDataChanged?.()
                                  },
                                })
                              }
                            >
                              <RotateCcw />
                            </IconAction>
                          )}

                          {/* Secondary actions in DropdownMenu for Staff */}
                          {isStaff && (
                            <DropdownMenu>
                              <DropdownMenuTrigger
                                render={
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-sm"
                                    aria-label="Thao tác khác"
                                  >
                                    <MoreHorizontal />
                                  </Button>
                                }
                              />
                              <DropdownMenuContent align="end">
                                <DropdownMenuGroup>
                                  {active && ['APPROVED', 'ACTIVE', 'COMPLETED'].includes(row.status) && (
                                    <>
                                      <DropdownMenuItem onClick={() => openTracker(row)}>
                                        <MapIcon />
                                        <span>Xem lộ trình &amp; UAV</span>
                                      </DropdownMenuItem>
                                      <DropdownMenuItem onClick={() => void downloadAcceptedPlan(row)}>
                                        <FileDown />
                                        <span>Tải lộ trình đã duyệt</span>
                                      </DropdownMenuItem>
                                    </>
                                  )}
                                  <DropdownMenuItem onClick={() => void openDeliveryDetails(row)}>
                                    <ArrowLeftRight />
                                    <span>Xem chuyển dữ liệu</span>
                                  </DropdownMenuItem>
                                </DropdownMenuGroup>
                              </DropdownMenuContent>
                            </DropdownMenu>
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

        <DataPagination
          page={page}
          totalPages={totalPages}
          totalElements={totalElements}
          onPageChange={setPage}
        />
      </CardContent>

      {/* Submit Flight Plan Dialog (Fullscreen) */}
      <Dialog open={createOpen} onOpenChange={(open) => {
        if (submitting) return
        setCreateOpen(open)
        if (!open) setEditingFlight(null)
      }}>
        <DialogContent className="inset-0 top-0 left-0 flex h-dvh w-screen max-w-none translate-x-0 translate-y-0 flex-col overflow-hidden rounded-none p-5 sm:max-w-none">
          <form onSubmit={handleSubmitFlight} className="flex min-h-0 flex-1 flex-col gap-4">
            <DialogHeader className="shrink-0">
              <DialogTitle>{editingFlight ? 'Sửa kế hoạch bay 4D' : 'Nộp kế hoạch bay 4D'}</DialogTitle>
              <DialogDescription>
                {editingFlight
                  ? 'Có thể sửa khi kế hoạch chưa bay. Kế hoạch đã duyệt sẽ quay về chờ duyệt sau khi lưu.'
                  : 'Chọn UAV, chọn Điểm đi / Điểm đến trực tiếp trên bản đồ 2D hoặc nhập tên địa danh để đồng bộ hai chiều.'}
              </DialogDescription>
            </DialogHeader>

            <div className="grid min-h-0 flex-1 grid-cols-1 gap-5 overflow-y-auto lg:grid-cols-12 lg:overflow-hidden">
              <div className="lg:col-span-5 lg:overflow-y-auto lg:pr-2">
                <FieldGroup>
                  <Field>
                    <div className="flex items-center justify-between">
                      <FieldLabel>Chọn UAV tham gia ({selectedDroneIds.length}/50)</FieldLabel>
                      <IconAction label="Điền nhanh lộ trình mẫu Đà Nẵng" variant="outline" onClick={fillSampleRoute}>
                        <Sparkles />
                      </IconAction>
                    </div>
                    {myDrones.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        Chưa có UAV nào. Hãy khai báo ở mục Phương tiện trước.
                      </p>
                    ) : (
                      <div className="grid max-h-32 grid-cols-1 gap-2 overflow-y-auto rounded-lg border p-2.5 sm:grid-cols-2">
                        {myDrones.map((d) => {
                          const checked = selectedDroneIds.includes(d.id)
                          return (
                            <label
                              key={d.id}
                              className="flex cursor-pointer items-center gap-2 rounded-md p-1.5 text-sm hover:bg-muted/60"
                            >
                              <Checkbox
                                checked={checked}
                                disabled={Boolean(editingFlight)}
                                onCheckedChange={(val: boolean) => {
                                  setSelectedDroneIds((prev) =>
                                    val ? [...prev, d.id] : prev.filter((id) => id !== d.id),
                                  )
                                }}
                              />
                              <div className="flex min-w-0 flex-col">
                                <span className="truncate font-medium">{d.serialNumber}</span>
                                <span className="truncate text-xs text-muted-foreground">
                                  {d.model} · {DRONE_TYPE_LABELS[d.droneType] || d.droneType}
                                </span>
                              </div>
                            </label>
                          )
                        })}
                      </div>
                    )}
                  </Field>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <EndpointPlaceField
                      id="fl-dep"
                      label="Điểm đi"
                      placeholder="Nhập địa danh hoặc chọn trên bản đồ"
                      value={departureName}
                      onValueChange={(value) => {
                        setDepartureName(value)
                        setDepartureVertiportId('')
                      }}
                      onSelectLocation={(lat, lng) => setEndpointFromInput('DEP', lat, lng)}
                    />
                    <EndpointPlaceField
                      id="fl-dest"
                      label="Điểm đến"
                      placeholder="Nhập địa danh hoặc chọn trên bản đồ"
                      value={destinationName}
                      onValueChange={(value) => {
                        setDestinationName(value)
                        setDestinationVertiportId('')
                      }}
                      onSelectLocation={(lat, lng) => setEndpointFromInput('DEST', lat, lng)}
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {([
                      ['DEP', 'Sân đáp điểm đi', departureVertiportId],
                      ['DEST', 'Sân đáp điểm đến', destinationVertiportId],
                    ] as const).map(([which, label, value]) => {
                      const selected = approvedVertiports.find((pad) => pad.id === value)
                      return (
                        <Field key={which}>
                          <FieldLabel>{label}</FieldLabel>
                          <Select value={value || 'NONE'} onValueChange={(id) => selectVertiport(which, id || 'NONE')}>
                            <SelectTrigger className="w-full">
                              <SelectValue>
                                {selected
                                  ? `${selected.name} (${selected.code} · ${selected.elevationM}m)`
                                  : 'Tự nhập hoặc chọn trên bản đồ'}
                              </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                              <SelectGroup>
                                <SelectItem value="NONE">Tự nhập hoặc chọn trên bản đồ</SelectItem>
                                {approvedVertiports.map((pad) => (
                                  <SelectItem key={pad.id} value={pad.id}>
                                    {pad.code} · {pad.name} ({pad.elevationM}m)
                                  </SelectItem>
                                ))}
                              </SelectGroup>
                            </SelectContent>
                          </Select>
                          <FieldDescription>
                            {vertiportsLoading
                              ? 'Đang tải sân đáp đã duyệt…'
                              : selected
                                ? `Cao độ mặt sân ${selected.elevationM}m → tự gán độ cao waypoint ${Math.min(120, Math.round((Math.max(0, selected.elevationM) + 5) * 10) / 10)}m (trần 120m).`
                                : approvedVertiports.length
                                  ? 'Chọn sân sẽ tự điền tên, tọa độ và độ cao = min(120m, cao độ sân + 5m).'
                                  : 'Chưa có sân đáp được duyệt; bạn vẫn có thể nhập địa điểm hoặc chọn trên bản đồ.'}
                          </FieldDescription>
                        </Field>
                      )
                    })}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field>
                      <FieldLabel htmlFor="fl-start">Cất cánh dự kiến (UTC+7)</FieldLabel>
                      <Input
                        id="fl-start"
                        type="datetime-local"
                        required
                        value={startTime}
                        onChange={(e) => {
                          const v = e.target.value
                          setStartTime(v)
                          setWaypoints((prev) => syncEndpointTimes(v, endTime, prev))
                        }}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="fl-end">Hạ cánh dự kiến (UTC+7)</FieldLabel>
                      <Input
                        id="fl-end"
                        type="datetime-local"
                        required
                        value={endTime}
                        onChange={(e) => {
                          const v = e.target.value
                          setEndTime(v)
                          setWaypoints((prev) => syncEndpointTimes(startTime, v, prev))
                        }}
                      />
                    </Field>
                  </div>

                  {isBusinessOperator && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Field>
                        <FieldLabel>Người điều khiển (Crew)</FieldLabel>
                        <Select
                          value={crewMemberId || 'NONE'}
                          onValueChange={(v) => {
                            const val = !v || v === 'NONE' ? '' : v
                            setCrewMemberId(val)
                            const found = myCrew.find((m) => m.id === val)
                            if (found?.certificateCode) setCertificateCode(found.certificateCode)
                          }}
                        >
                          <SelectTrigger className="w-full">
                            <SelectValue>
                              {(() => {
                                const selected = myCrew.find((m) => m.id === crewMemberId)
                                if (!selected) return 'Không chọn phi công'
                                return `${selected.fullName}${selected.certificateCode ? ` (${selected.certificateCode})` : ''}`
                              })()}
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            <SelectGroup>
                              <SelectItem value="NONE">Không chọn phi công</SelectItem>
                              {myCrew.map((m) => (
                                <SelectItem key={m.id} value={m.id}>
                                  {m.fullName}
                                  {m.certificateCode ? ` (${m.certificateCode})` : ''}
                                </SelectItem>
                              ))}
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="fl-cert">Mã chứng chỉ áp dụng</FieldLabel>
                        <Input
                          id="fl-cert"
                          maxLength={100}
                          placeholder="Tự điền theo Crew hoặc nhập mã"
                          value={certificateCode}
                          onChange={(e) => setCertificateCode(e.target.value)}
                        />
                      </Field>
                    </div>
                  )}

                  {/* Default AGL Control */}
                  <div className="flex flex-col gap-2.5 rounded-lg border p-3">
                    <div className="flex items-center justify-between gap-2">
                      <FieldLabel htmlFor="fl-agl-slider" className="text-xs">
                        Độ cao bay mặc định (0–120 m AGL)
                      </FieldLabel>
                      <Badge variant="secondary" className="font-mono">
                        {defaultAltitude} m AGL
                      </Badge>
                    </div>
                    <input
                      id="fl-agl-slider"
                      type="range"
                      min={0}
                      max={120}
                      value={defaultAltitude}
                      onChange={(e) => handleDefaultAltitudeChange(Number(e.target.value))}
                      className="w-full accent-primary"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {[30, 60, 90, 120].map((preset) => (
                          <Button
                            key={preset}
                            type="button"
                            size="xs"
                            variant={defaultAltitude === preset ? 'default' : 'outline'}
                            onClick={() => handleDefaultAltitudeChange(preset)}
                          >
                            {preset}m
                          </Button>
                        ))}
                      </div>
                      <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
                        <Checkbox
                          checked={applyAllAltitude}
                          onCheckedChange={(val: boolean) => {
                            setApplyAllAltitude(Boolean(val))
                            if (val) {
                              setWaypoints((prev) =>
                                prev.map((wp) => ({ ...wp, altitude: String(defaultAltitude) })),
                              )
                            }
                          }}
                        />
                        Áp dụng mọi điểm
                      </label>
                    </div>
                  </div>

                  {/* Auto-populated Waypoints List */}
                  {(() => {
                    const placedWaypoints = waypoints
                      .map((wp, idx) => ({ wp, idx }))
                      .filter(({ wp }) => Boolean(wp.latitude.trim() && wp.longitude.trim()))

                    return (
                      <div className="flex flex-col gap-2">
                        <div className="flex items-center justify-between">
                          <FieldLabel>Lộ trình 4D ({placedWaypoints.length} điểm)</FieldLabel>
                        </div>
                        <FieldDescription>
                          Tự động điền theo Điểm đi / Điểm đến bạn chọn. Điểm đầu khớp giờ cất cánh, điểm cuối khớp giờ hạ cánh.
                        </FieldDescription>
                        {placedWaypoints.length === 0 ? (
                          <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
                            Chưa có điểm nào — click trên bản đồ 2D hoặc nhập Điểm đi / Điểm đến ở trên, lộ trình 4D sẽ tự điền tại đây.
                          </p>
                        ) : (
                          <div className="flex flex-col gap-2">
                            {placedWaypoints.map(({ wp, idx }) => {
                              const isFirst = idx === 0
                              const isLast = idx === waypoints.length - 1
                              const roleLabel = isFirst ? 'Cất cánh' : isLast ? 'Hạ cánh' : `Trung gian ${idx}`
                              const endpointText = isFirst
                                ? departureName.trim()
                                : isLast
                                  ? destinationName.trim()
                                  : ''
                              return (
                                <div
                                  key={idx}
                                  className="grid grid-cols-2 items-end gap-2 rounded-lg border p-2.5 sm:grid-cols-[minmax(0,1fr)_88px_1fr_auto]"
                                >
                                  <div className="col-span-2 flex min-w-0 flex-col gap-1 sm:col-span-1">
                                    <Badge variant={isFirst ? 'default' : isLast ? 'secondary' : 'outline'}>
                                      WP{idx + 1} · {roleLabel}
                                    </Badge>
                                    {endpointText && (
                                      <span className="truncate text-xs text-muted-foreground">
                                        {endpointText}
                                      </span>
                                    )}
                                  </div>
                                  <Field>
                                    <FieldLabel className="text-xs">Cao (m)</FieldLabel>
                                    <Input
                                      type="number"
                                      step="any"
                                      min={0}
                                      max={120}
                                      required
                                      value={wp.altitude}
                                      onChange={(e) =>
                                        setWaypoints((prev) =>
                                          prev.map((item, i) =>
                                            i === idx ? { ...item, altitude: e.target.value } : item,
                                          ),
                                        )
                                      }
                                    />
                                  </Field>
                                  <Field>
                                    <FieldLabel className="text-xs">Thời gian (UTC+7)</FieldLabel>
                                    <Input
                                      type="datetime-local"
                                      required={isFirst || isLast}
                                      value={wp.time}
                                      onChange={(e) =>
                                        setWaypoints((prev) =>
                                          prev.map((item, i) =>
                                            i === idx ? { ...item, time: e.target.value } : item,
                                          ),
                                        )
                                      }
                                    />
                                  </Field>
                                  <IconAction
                                    label="Xóa waypoint"
                                    disabled={waypoints.length <= 2}
                                    onClick={() => {
                                      if (waypoints.length > 2) {
                                        setWaypoints((prev) =>
                                          syncEndpointTimes(
                                            startTime,
                                            endTime,
                                            prev.filter((_, i) => i !== idx),
                                          ),
                                        )
                                      }
                                    }}
                                  >
                                    <Trash2 />
                                  </IconAction>
                                </div>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    )
                  })()}
                </FieldGroup>
              </div>

              {/* Right Column: 2D MapLibre + Geozone Conflict Warning */}
              <div className="flex min-h-0 flex-col gap-3 lg:col-span-7">
                <FlightRouteMap2D
                  waypoints={waypoints}
                  geozones={geozones}
                  defaultAltitude={defaultAltitude}
                  focusTarget={mapFocusTarget}
                  onAddOrPickPoint={handleAddOrPickMapPoint}
                  onMovePoint={handleMoveMapPoint}
                  onResetRoute={handleResetMapRoute}
                  conflicts={geozoneConflicts}
                />

                {geozoneConflicts.length > 0 && (
                  <Alert variant="destructive" className="shrink-0">
                    <AlertDescription>
                      Cảnh báo Geozone: Lộ trình đang chạm{' '}
                      {Array.from(
                        new Set(geozoneConflicts.map((c) => `${c.zone.code} (${c.zone.zoneType})`)),
                      ).join(', ')}
                      . Bạn vẫn có thể nộp để hệ thống kiểm duyệt chính thức hoặc kéo marker để né vùng này.
                    </AlertDescription>
                  </Alert>
                )}
              </div>
            </div>

            {formError && (
              <Alert variant="destructive" className="shrink-0">
                <AlertDescription>{formError}</AlertDescription>
              </Alert>
            )}

            <DialogFooter className="shrink-0 border-t pt-3">
              <Button
                type="button"
                variant="outline"
                disabled={submitting}
                onClick={() => setCreateOpen(false)}
              >
                Hủy
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Đang lưu...' : editingFlight ? 'Lưu thay đổi' : 'Nộp kế hoạch chờ duyệt'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Review / Revoke Dialog */}
      <Dialog
        open={Boolean(reviewTarget)}
        onOpenChange={(open) => !open && !reviewSubmitting && setReviewTarget(null)}
      >
        <DialogContent>
          <form onSubmit={handleReviewSubmit} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>
                {reviewTarget?.status === 'REVOKE'
                  ? 'Thu hồi phép bay khẩn cấp'
                  : reviewTarget?.status === 'APPROVED'
                    ? 'Duyệt kế hoạch bay'
                    : 'Từ chối kế hoạch bay'}
              </DialogTitle>
              <DialogDescription>
                {reviewTarget &&
                  `${reviewTarget.row.drone?.serialNumber} · ${reviewTarget.row.departureName || ''} → ${reviewTarget.row.destinationName || ''} · ${formatTime(reviewTarget.row.startTime)}`}
              </DialogDescription>
            </DialogHeader>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="review-note">Ghi chú gửi người vận hành</FieldLabel>
                <Textarea
                  id="review-note"
                  rows={4}
                  maxLength={1000}
                  placeholder="Kết quả xem xét hoặc lý do từ chối"
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                />
              </Field>
            </FieldGroup>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={reviewSubmitting}
                onClick={() => setReviewTarget(null)}
              >
                Quay lại
              </Button>
              <Button
                type="submit"
                variant={reviewTarget?.status === 'APPROVED' ? 'default' : 'destructive'}
                disabled={reviewSubmitting}
              >
                {reviewSubmitting ? 'Đang xử lý...' : 'Xác nhận'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Route Preview Dialog */}
      <Dialog open={Boolean(routeDetailRow)} onOpenChange={(open) => !open && setRouteDetailRow(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>
              Lộ trình 4D · {routeDetailRow?.drone?.serialNumber}
            </DialogTitle>
            <DialogDescription>
              {routeDetailRow?.departureName} → {routeDetailRow?.destinationName} (
              {routeDetailRow?.altitudeReference || 'AMSL'})
            </DialogDescription>
          </DialogHeader>
          {routeDetailRow && (
            <div className="flex flex-col gap-3">
              <ol className="flex flex-col gap-2 text-sm">
                {parsePoints(routeDetailRow).map((pt, idx, arr) => (
                  <li key={idx} className="flex items-center justify-between rounded-lg border p-2.5">
                    <div className="flex flex-col">
                      <span className="font-medium">
                        {idx === 0
                          ? 'Điểm đi'
                          : idx === arr.length - 1
                            ? 'Điểm đến'
                            : `Waypoint ${idx + 1}`}
                      </span>
                      <span className="font-mono text-xs text-muted-foreground">
                        {pt.latitude}, {pt.longitude} · {pt.altitude} m
                      </span>
                    </div>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {formatTime(pt.time)}
                    </span>
                  </li>
                ))}
              </ol>
              {isStaff && (
                <details className="rounded-lg border p-2.5 text-xs">
                  <summary className="cursor-pointer font-medium">JSON quỹ đạo 4D</summary>
                  <pre className="mt-2 max-h-48 overflow-auto font-mono text-xs text-muted-foreground">
                    {prettyJson(routeDetailRow.trajectoryJson)}
                  </pre>
                </details>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Integration Delivery Dialog */}
      <Dialog open={Boolean(deliveryRows)} onOpenChange={(open) => !open && setDeliveryRows(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Trạng thái chuyển kế hoạch</DialogTitle>
            <DialogDescription>
              Phản hồi từ Khối 2 (Mô phỏng) và Khối 4 (Giám sát).
            </DialogDescription>
          </DialogHeader>
          {deliveryRows && deliveryRows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Chưa có bản tin chuyển dữ liệu. Kế hoạch được chuyển sau khi Manager duyệt.
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {deliveryRows?.map((d) => (
                <div key={d.id} className="flex flex-col gap-1.5 rounded-lg border p-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">
                      {TARGET_LABELS[d.target] || d.target} · {d.eventType}
                    </span>
                    <StatusBadge
                      status={d.status}
                      label={DELIVERY_STATUS_LABELS[d.status] || d.status}
                    />
                  </div>
                  <span className="text-xs text-muted-foreground">
                    Mã bản tin: {d.id} · {d.attempts} lần gửi
                    {d.deliveredAt ? ` · Tiếp nhận: ${formatTime(d.deliveredAt)}` : ''}
                  </span>
                  {d.lastError && <p className="text-xs text-destructive">{d.lastError}</p>}
                  {d.receipt && <p className="text-xs text-muted-foreground">Phản hồi: {d.receipt}</p>}
                  <details className="text-xs">
                    <summary className="cursor-pointer font-medium text-muted-foreground">
                      Dữ liệu chuyển đi
                    </summary>
                    <pre className="mt-2 max-h-48 overflow-auto rounded bg-muted p-2 font-mono text-xs">
                      {prettyJson(d.payloadJson)}
                    </pre>
                  </details>
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Tracker Iframe Dialog */}
      <Dialog open={Boolean(trackerInfo)} onOpenChange={(open) => !open && setTrackerInfo(null)}>
        <DialogContent
          className={
            trackerFullscreen
              ? 'flex h-svh w-svw max-w-none flex-col gap-3 rounded-none p-4 sm:max-w-none'
              : 'flex h-[85vh] max-w-[92vw] flex-col gap-3 p-4 sm:max-w-5xl'
          }
        >
          <DialogHeader className="flex shrink-0 flex-row items-center justify-between gap-2 pr-8">
            <DialogTitle className="truncate text-sm">{trackerInfo?.title}</DialogTitle>
            <IconAction
              label={trackerFullscreen ? 'Thu nhỏ' : 'Toàn màn hình'}
              variant="outline"
              onClick={() => setTrackerFullscreen((p) => !p)}
            >
              {trackerFullscreen ? <Minimize2 /> : <Maximize2 />}
            </IconAction>
          </DialogHeader>
          {trackerInfo && (
            <iframe
              title="Bản đồ lộ trình và UAV trực quan"
              src={trackerInfo.url}
              className="min-h-0 w-full flex-1 rounded-lg border bg-muted"
            />
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmState.open}
        onOpenChange={(open) => setConfirmState((p) => ({ ...p, open }))}
        title={confirmState.title}
        description={confirmState.description}
        destructive={confirmState.destructive}
        onConfirm={confirmState.action}
      />
    </Card>
    {selectedFlight && (() => {
      const flight = selectedFlight
      const points = parsePoints(flight)
      const ceiling = points.length ? `${Math.max(...points.map((point) => point.altitude))} m` : '—'
      const durationMinutes = Math.max(
        0,
        Math.round((new Date(flight.endTime).getTime() - new Date(flight.startTime).getTime()) / 60000),
      )
      const durationLabel =
        durationMinutes >= 60
          ? `${Math.floor(durationMinutes / 60)}g ${durationMinutes % 60}p`
          : `${durationMinutes} phút`
      return (
        <PageInspector
          title={`${flight.departureName || 'Điểm đi'} → ${flight.destinationName || 'Điểm đến'}`}
          identity={flight.drone?.serialNumber || 'Chưa gán UAV'}
          status={FLIGHT_STATUS_LABELS[flight.status] || flight.status}
          stats={[
            { label: 'Số UAV', value: flight.uavCount ?? 1 },
            { label: 'Điểm 4D', value: `${points.length} điểm` },
            { label: 'Trần bay max', value: ceiling },
            { label: 'Thời lượng', value: durationLabel },
          ]}
          fields={[
            { label: 'Cất cánh', value: flight.departureName || '' },
            { label: 'Điểm đến', value: flight.destinationName || '' },
            { label: 'Đơn vị', value: flight.operator?.companyName || flight.operator?.fullName || '' },
            { label: 'Phi công', value: flight.crewMemberName || flight.operator?.fullName || '' },
            { label: 'Chứng chỉ', value: flight.assignedCertificateCode || '' },
            { label: 'Thời gian bay', value: `${formatTime(flight.startTime)} – ${formatTime(flight.endTime)}` },
            { label: 'Người duyệt', value: flight.reviewedBy || flight.reviewedAt ? 'Quản lý không phận' : '' },
            { label: 'Thời gian duyệt', value: flight.reviewedAt ? formatTime(flight.reviewedAt) : '' },
            { label: 'Ghi chú duyệt', value: flight.reviewNote || '' },
          ]}
        />
      )
    })()}
    </div>

    {/* Strategic 4D Check Dialog */}
    <Dialog open={Boolean(strategicTarget)} onOpenChange={(open) => !open && setStrategicTarget(null)}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            Kiểm tra xung đột 4D · {strategicTarget?.drone?.serialNumber || 'UAV'}
          </DialogTitle>
          <DialogDescription>
            {strategicTarget?.departureName || 'Điểm đi'} → {strategicTarget?.destinationName || 'Điểm đến'}
          </DialogDescription>
        </DialogHeader>
        {strategicTarget && (
          <Strategic4DCheckCard
            flight={strategicTarget}
            onApplied={async () => {
              await load()
              onDataChanged?.()
            }}
          />
        )}
      </DialogContent>
    </Dialog>
    </div>
  )
}

interface StrategicCheckResult {
  available?: boolean
  hasConflict: boolean
  computeMs?: number
  checkedAgainstPlans?: number
  message?: string
  conflicts?: Array<{
    type: string
    withFlightId?: string
    withZoneCode?: string
    conflictTimeUtc?: string
    minHorizontalM?: number
    minVerticalM?: number
    message: string
  }>
  suggestions?: Array<{
    strategy: string
    label: string
    delaySec?: number
    altitudeDeltaM?: number
    resolvedPlan: Record<string, unknown>
  }>
}

function Strategic4DCheckCard({
  flight,
  onApplied,
}: {
  flight: FlightPlan
  onApplied: () => Promise<void>
}) {
  const [checking, setChecking] = React.useState(false)
  const [applying, setApplying] = React.useState(false)
  const [result, setResult] = React.useState<StrategicCheckResult | null>(null)

  React.useEffect(() => {
    setResult(null)
  }, [flight.id])

  async function runCheck() {
    setChecking(true)
    try {
      const data = await api<StrategicCheckResult>(`/flights/${flight.id}/strategic-check`, 'POST')
      setResult(data)
    } catch (err) {
      toast.add({
        title: 'Lỗi kiểm tra chiến lược 4D',
        description: err instanceof Error ? err.message : '',
        type: 'error',
      })
    } finally {
      setChecking(false)
    }
  }

  async function applySuggestion(resolvedPlan: Record<string, unknown>, label: string) {
    setApplying(true)
    try {
      await api(`/flights/${flight.id}/apply-strategic-suggestion`, 'POST', resolvedPlan)
      toast.add({ title: `Đã áp dụng gợi ý 4D: ${label}`, type: 'success' })
      await onApplied()
      const recheck = await api<StrategicCheckResult>(`/flights/${flight.id}/strategic-check`, 'POST')
      setResult(recheck)
    } catch (err) {
      toast.add({
        title: 'Không thể áp dụng gợi ý 4D',
        description: err instanceof Error ? err.message : '',
        type: 'error',
      })
    } finally {
      setApplying(false)
    }
  }

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center justify-between gap-2 text-sm">
          <span>Kiểm tra Chiến lược 4D (Khối 3)</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void runCheck()} disabled={checking}>
            {checking ? 'Đang kiểm...' : 'Kiểm tra 4D'}
          </Button>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-xs">
        {!result ? (
          <p className="text-muted-foreground">
            Bấm <strong>Kiểm tra 4D</strong> để đối chiếu trùng lặp không gian–thời gian với các kế hoạch đã duyệt và vùng cấm bay trước khi phê duyệt.
          </p>
        ) : result.available === false ? (
          <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-amber-700 dark:text-amber-300">
            {result.message || 'Dịch vụ Chiến lược 4D (:8003) chưa bật.'}
          </div>
        ) : !result.hasConflict ? (
          <div className="rounded-md border border-emerald-500/40 bg-emerald-500/10 p-2.5 text-emerald-700 dark:text-emerald-300">
            <strong>An toàn 4D (0 xung đột)</strong> — đã đối chiếu {result.checkedAgainstPlans ?? 0} chuyến đang hoạt động ({result.computeMs ?? 0} ms).
          </div>
        ) : (
          <div className="space-y-2">
            <div className="rounded-md border border-rose-500/40 bg-rose-500/10 p-2.5 text-rose-700 dark:text-rose-300">
              <strong>Phát hiện {result.conflicts?.length ?? 0} xung đột 4D:</strong>
              <ul className="mt-1 list-disc space-y-1 pl-4">
                {(result.conflicts || []).map((c, idx) => (
                  <li key={idx}>{c.message}</li>
                ))}
              </ul>
            </div>
            {(result.suggestions || []).length > 0 && (
              <div className="space-y-1.5">
                <div className="font-semibold text-foreground">Gợi ý điều phối 0 xung đột:</div>
                {(result.suggestions || []).map((s, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-2 rounded-md border bg-muted/40 p-2"
                  >
                    <span className="text-xs font-medium">{s.label}</span>
                    {flight.status === 'PENDING' && (
                      <Button
                        type="button"
                        size="sm"
                        disabled={applying}
                        onClick={() => void applySuggestion(s.resolvedPlan, s.label)}
                      >
                        Áp dụng
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
