import * as React from 'react'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { CheckCircle2, LocateFixed, Plus, RefreshCw, Search, Trash2, XCircle } from 'lucide-react'
import { api } from '@/lib/api'
import type { UserAccount, VertiportRow } from '@/types/utm'
import { IconAction } from '@/components/common/IconAction'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { toast } from '@/components/ui/toast'

const RUNWAY_DIR_OPTIONS = [
  { value: '0', label: 'Bắc – Nam (0°)' },
  { value: '45', label: 'Đông Bắc – Tây Nam (45°)' },
  { value: '90', label: 'Đông – Tây (90°)' },
  { value: '135', label: 'Đông Nam – Tây Bắc (135°)' },
]

function formatDirectionLabel(deg: number): string {
  const norm = ((Math.round(deg) % 180) + 180) % 180
  if (norm < 23 || norm >= 158) return 'Bắc – Nam'
  if (norm < 68) return 'Đông Bắc – Tây Nam'
  if (norm < 113) return 'Đông – Tây'
  return 'Đông Nam – Tây Bắc'
}

const PAD_TYPE_LABELS: Record<string, string> = {
  ROOFTOP_MULTIROTOR: 'Nóc tòa nhà (Đa cánh quạt)',
  GROUND_FIXED_WING: 'Mặt đất / Đường băng (Cánh bằng)',
  VTOL_HYBRID: 'VTOL / Lai',
}

const STATUS_BADGE: Record<string, { label: string; className: string }> = {
  APPROVED: { label: 'Đã duyệt', className: 'bg-emerald-500/15 text-emerald-600 border-emerald-500/30' },
  PENDING: { label: 'Chờ duyệt', className: 'bg-amber-500/15 text-amber-600 border-amber-500/30' },
  REJECTED: { label: 'Từ chối', className: 'bg-rose-500/15 text-rose-600 border-rose-500/30' },
}

const OSM_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '© OpenStreetMap',
    },
  },
  layers: [{ id: 'osm-tiles', type: 'raster', source: 'osm' }],
}

function VertiportMapPicker({
  lat,
  lng,
  existingPads,
  onPick,
}: {
  lat: number
  lng: number
  existingPads: VertiportRow[]
  onPick: (nextLat: number, nextLng: number, resolvedAddress?: string) => void
}) {
  const containerRef = React.useRef<HTMLDivElement | null>(null)
  const mapRef = React.useRef<maplibregl.Map | null>(null)
  const markerRef = React.useRef<maplibregl.Marker | null>(null)
  const existingMarkersRef = React.useRef<maplibregl.Marker[]>([])
  const [searchText, setSearchText] = React.useState('')
  const [searching, setSearching] = React.useState(false)

  const reverseGeocode = React.useCallback(async (la: number, lo: number): Promise<string | undefined> => {
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${la}&lon=${lo}&zoom=17&addressdetails=1`,
        { headers: { 'Accept-Language': 'vi' } },
      )
      if (!res.ok) return undefined
      const data = await res.json()
      if (data?.display_name) {
        return String(data.display_name).split(',').slice(0, 3).join(', ').trim()
      }
    } catch {
      // ignore offline reverse geocode failure
    }
    return undefined
  }, [])

  React.useEffect(() => {
    if (!containerRef.current || mapRef.current) return
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: OSM_STYLE,
      center: [lng, lat],
      zoom: 13.5,
      maxBounds: [
        [107.88, 15.90],
        [108.38, 16.24],
      ],
    })
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right')

    const marker = new maplibregl.Marker({ color: '#e11d48', draggable: true })
      .setLngLat([lng, lat])
      .addTo(map)

    marker.on('dragend', async () => {
      const pos = marker.getLngLat()
      const addr = await reverseGeocode(pos.lat, pos.lng)
      onPick(Number(pos.lat.toFixed(6)), Number(pos.lng.toFixed(6)), addr)
    })

    map.on('click', async (e) => {
      const { lat: clat, lng: clng } = e.lngLat
      marker.setLngLat([clng, clat])
      const addr = await reverseGeocode(clat, clng)
      onPick(Number(clat.toFixed(6)), Number(clng.toFixed(6)), addr)
    })

    mapRef.current = map
    markerRef.current = marker

    return () => {
      existingMarkersRef.current.forEach((m) => m.remove())
      existingMarkersRef.current = []
      map.remove()
      mapRef.current = null
      markerRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  React.useEffect(() => {
    if (markerRef.current) {
      markerRef.current.setLngLat([lng, lat])
    }
  }, [lat, lng])

  React.useEffect(() => {
    const map = mapRef.current
    if (!map) return
    existingMarkersRef.current.forEach((m) => m.remove())
    existingMarkersRef.current = existingPads
      .filter((p) => p.approvalStatus === 'APPROVED')
      .map((p) => {
        const el = document.createElement('div')
        el.title = `${p.name} (${p.code})`
        el.style.width = '12px'
        el.style.height = '12px'
        el.style.borderRadius = '9999px'
        el.style.background = '#0284c7'
        el.style.border = '2px solid #ffffff'
        el.style.boxShadow = '0 1px 4px rgba(0,0,0,0.4)'
        return new maplibregl.Marker({ element: el }).setLngLat([p.longitude, p.latitude]).addTo(map)
      })
  }, [existingPads])

  async function handleSearch() {
    const q = searchText.trim()
    if (!q) return
    setSearching(true)
    try {
      const query = q.toLowerCase().includes('đà nẵng') || q.toLowerCase().includes('da nang') ? q : `${q}, Đà Nẵng`
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`,
        { headers: { 'Accept-Language': 'vi' } },
      )
      const list = await res.json()
      if (!Array.isArray(list) || list.length === 0) {
        toast.add({ title: 'Không tìm thấy địa điểm này tại Đà Nẵng', type: 'info' })
        return
      }
      const hit = list[0]
      const nLat = Number(Number(hit.lat).toFixed(6))
      const nLng = Number(Number(hit.lon).toFixed(6))
      const shortAddr = String(hit.display_name || q).split(',').slice(0, 3).join(', ').trim()
      mapRef.current?.flyTo({ center: [nLng, nLat], zoom: 16 })
      markerRef.current?.setLngLat([nLng, nLat])
      onPick(nLat, nLng, shortAddr)
    } catch {
      toast.add({ title: 'Không tìm được địa chỉ (kiểm tra kết nối mạng)', type: 'error' })
    } finally {
      setSearching(false)
    }
  }

  function handleUseGps() {
    if (!navigator.geolocation) {
      toast.add({ title: 'Trình duyệt không hỗ trợ GPS', type: 'error' })
      return
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const nLat = Number(pos.coords.latitude.toFixed(6))
        const nLng = Number(pos.coords.longitude.toFixed(6))
        mapRef.current?.flyTo({ center: [nLng, nLat], zoom: 16 })
        markerRef.current?.setLngLat([nLng, nLat])
        const addr = await reverseGeocode(nLat, nLng)
        onPick(nLat, nLng, addr)
        toast.add({ title: 'Đã lấy vị trí GPS hiện tại', type: 'success' })
      },
      () => toast.add({ title: 'Không lấy được vị trí GPS (hãy cấp quyền vị trí)', type: 'error' }),
    )
  }

  return (
    <div className="flex h-full flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Input
            placeholder="Tìm địa chỉ, tên đường, khu vực Đà Nẵng (vd: Hòa Xuân, Cầu Rồng)..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void handleSearch()
              }
            }}
          />
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => void handleSearch()} disabled={searching}>
          <Search className="mr-1.5 size-3.5" />
          {searching ? 'Đang tìm...' : 'Tìm địa điểm'}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={handleUseGps}>
          <LocateFixed className="mr-1.5 size-3.5" />
          Vị trí của tôi (GPS)
        </Button>
      </div>
      <div
        ref={containerRef}
        className="min-h-[340px] w-full flex-1 overflow-hidden rounded-lg border"
      />
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>Click trực tiếp lên bản đồ hoặc kéo ghim đỏ để chọn đúng vị trí nhà/tòa nhà làm sân đáp.</span>
        <span className="font-mono text-foreground">
          Tọa độ đã chọn: {lat.toFixed(5)}, {lng.toFixed(5)}
        </span>
      </div>
    </div>
  )
}

export function VertiportsPage({
  me,
  onDataChanged,
}: {
  me: UserAccount
  onDataChanged?: () => void
}) {
  const isStaff = me.role === 'MANAGER'
  const [rows, setRows] = React.useState<VertiportRow[]>([])
  const [loading, setLoading] = React.useState(true)
  const [keyword, setKeyword] = React.useState('')
  const [statusFilter, setStatusFilter] = React.useState('ALL')
  const [typeFilter, setTypeFilter] = React.useState('ALL')
  const [showForm, setShowForm] = React.useState(false)
  const [submitting, setSubmitting] = React.useState(false)

  // Registration form state
  const [code, setCode] = React.useState('')
  const [name, setName] = React.useState('')
  const [padType, setPadType] = React.useState('ROOFTOP_MULTIROTOR')
  const [latitude, setLatitude] = React.useState(16.0612)
  const [longitude, setLongitude] = React.useState(108.2245)
  const [elevationM, setElevationM] = React.useState('18')
  const [widthM, setWidthM] = React.useState('14')
  const [lengthM, setLengthM] = React.useState('14')
  const [yawDeg, setYawDeg] = React.useState('0')
  const [maxUavWeightKg, setMaxUavWeightKg] = React.useState('25')
  const [capacity, setCapacity] = React.useState('2')
  const [address, setAddress] = React.useState('Khu vực Cầu Rồng, Đà Nẵng')
  const [description, setDescription] = React.useState('')

  const loadData = React.useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (statusFilter !== 'ALL') params.set('status', statusFilter)
      if (typeFilter !== 'ALL') params.set('padType', typeFilter)
      if (keyword.trim()) params.set('keyword', keyword.trim())
      const qs = params.toString() ? `?${params.toString()}` : ''
      const data = await api<VertiportRow[]>(`/vertiports${qs}`)
      setRows(data)
    } catch (err) {
      toast.add({
        title: 'Không tải được danh sách sân đáp',
        description: err instanceof Error ? err.message : 'Lỗi không xác định',
        type: 'error',
      })
    } finally {
      setLoading(false)
    }
  }, [statusFilter, typeFilter, keyword])

  React.useEffect(() => {
    void loadData()
  }, [loadData])

  function handlePadTypeChange(nextType: string) {
    setPadType(nextType)
    if (nextType === 'GROUND_FIXED_WING') {
      setElevationM('2')
      setWidthM('22')
      setLengthM('200')
    } else if (nextType === 'ROOFTOP_MULTIROTOR') {
      setElevationM('18')
      setWidthM('14')
      setLengthM('14')
    } else {
      setElevationM('5')
      setWidthM('20')
      setLengthM('30')
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) {
      toast.add({ title: 'Vui lòng nhập tên sân đáp UAV', type: 'error' })
      return
    }
    const elevVal = Number(elevationM)
    if (!Number.isFinite(elevVal) || elevVal < 0 || elevVal > 115) {
      toast.add({
        title: 'Cao độ sân đáp không hợp lệ',
        description: 'Cao độ phải nằm trong khoảng 0–115 m để đảm bảo khoảng bay dưới trần tối đa 120 m.',
        type: 'error',
      })
      return
    }
    setSubmitting(true)
    try {
      await api<VertiportRow>('/vertiports', 'POST', {
        code: code.trim() || undefined,
        name: name.trim(),
        padType,
        latitude,
        longitude,
        elevationM: Number(elevationM),
        widthM: Number(widthM),
        lengthM: Number(lengthM),
        yawDeg: Number(yawDeg),
        maxUavWeightKg: Number(maxUavWeightKg),
        capacity: Number(capacity),
        address: address.trim(),
        description: description.trim(),
      })
      toast.add({
        title: isStaff ? 'Đã đăng ký & phê duyệt sân đáp mới' : 'Đã gửi hồ sơ đăng ký sân đáp (chờ duyệt)',
        type: 'success',
      })
      setCode('')
      setName('')
      setDescription('')
      setShowForm(false)
      await loadData()
      onDataChanged?.()
    } catch (err) {
      toast.add({
        title: 'Đăng ký sân đáp thất bại',
        description: err instanceof Error ? err.message : 'Kiểm tra lại thông tin nhập',
        type: 'error',
      })
    } finally {
      setSubmitting(false)
    }
  }

  async function handleApprove(row: VertiportRow) {
    try {
      await api(`/vertiports/${row.id}/approve`, 'PUT', {
        note: 'Đạt tiêu chuẩn an toàn cất/hạ cánh UAV',
      })
      toast.add({ title: `Đã duyệt sân đáp ${row.code}`, type: 'success' })
      await loadData()
      onDataChanged?.()
    } catch (err) {
      toast.add({
        title: 'Lỗi phê duyệt',
        description: err instanceof Error ? err.message : '',
        type: 'error',
      })
    }
  }

  async function handleReject(row: VertiportRow) {
    const reason = window.prompt(`Nhập lý do từ chối sân đáp ${row.code}:`, 'Vị trí không đảm bảo hành lang an toàn')
    if (reason === null) return
    try {
      await api(`/vertiports/${row.id}/reject`, 'PUT', { note: reason })
      toast.add({ title: `Đã từ chối sân đáp ${row.code}`, type: 'info' })
      await loadData()
      onDataChanged?.()
    } catch (err) {
      toast.add({
        title: 'Lỗi từ chối',
        description: err instanceof Error ? err.message : '',
        type: 'error',
      })
    }
  }

  async function handleDelete(row: VertiportRow) {
    if (!window.confirm(`Xác nhận xóa sân đáp "${row.name}" (${row.code})?`)) return
    try {
      await api(`/vertiports/${row.id}`, 'DELETE')
      toast.add({ title: `Đã xóa sân đáp ${row.code}`, type: 'info' })
      await loadData()
      onDataChanged?.()
    } catch (err) {
      toast.add({
        title: 'Không thể xóa',
        description: err instanceof Error ? err.message : '',
        type: 'error',
      })
    }
  }

  const approvedCount = rows.filter((r) => r.approvalStatus === 'APPROVED').length
  const pendingCount = rows.filter((r) => r.approvalStatus === 'PENDING').length

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-1">
            <CardTitle className="text-base">Danh sách sân đáp UAV (Vertiports)</CardTitle>
            <CardDescription className="tabular-nums">
              {loading
                ? 'Đang tải...'
                : `${rows.length} sân đáp (${approvedCount} đã duyệt · ${pendingCount} chờ duyệt)`}
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <IconAction label="Làm mới" variant="outline" onClick={() => void loadData()}>
              <RefreshCw />
            </IconAction>
            <IconAction label="Đăng ký sân đáp" variant="default" onClick={() => setShowForm(true)}>
              <Plus />
            </IconAction>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="pl-8"
                placeholder="Tìm theo mã, tên, địa chỉ..."
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
              />
            </div>
            <Select value={typeFilter} onValueChange={(v) => v && setTypeFilter(v)}>
              <SelectTrigger className="w-56">
                <SelectValue>
                  {typeFilter === 'ALL' ? 'Mọi loại sân đáp' : PAD_TYPE_LABELS[typeFilter] || typeFilter}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="ALL">Mọi loại sân đáp</SelectItem>
                  <SelectItem value="ROOFTOP_MULTIROTOR">Nóc tòa nhà (Đa cánh quạt)</SelectItem>
                  <SelectItem value="GROUND_FIXED_WING">Đường băng (Cánh bằng)</SelectItem>
                  <SelectItem value="VTOL_HYBRID">VTOL / Lai</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
            <Select value={statusFilter} onValueChange={(v) => v && setStatusFilter(v)}>
              <SelectTrigger className="w-44">
                <SelectValue>
                  {statusFilter === 'ALL'
                    ? 'Mọi trạng thái'
                    : STATUS_BADGE[statusFilter]?.label || statusFilter}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="ALL">Mọi trạng thái</SelectItem>
                  <SelectItem value="APPROVED">Đã duyệt</SelectItem>
                  <SelectItem value="PENDING">Chờ duyệt</SelectItem>
                  <SelectItem value="REJECTED">Từ chối</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>

          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Mã / Tên sân đáp</TableHead>
                  <TableHead>Loại</TableHead>
                  <TableHead>Vị trí & Cao độ</TableHead>
                  <TableHead>Kích thước / Hướng</TableHead>
                  <TableHead>Trạng thái</TableHead>
                  <TableHead className="text-right">Thao tác</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                      Đang tải danh sách sân đáp...
                    </TableCell>
                  </TableRow>
                ) : rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                      Chưa có sân đáp nào phù hợp bộ lọc.
                    </TableCell>
                  </TableRow>
                ) : (
                  rows.map((r) => {
                    const st = STATUS_BADGE[r.approvalStatus] || {
                      label: r.approvalStatus,
                      className: 'bg-muted text-muted-foreground',
                    }
                    const canDelete = isStaff || r.ownerUsername === me.username
                    return (
                      <TableRow key={r.id}>
                        <TableCell>
                          <div className="font-medium">{r.name}</div>
                          <div className="text-xs text-muted-foreground">
                            <span className="font-mono">{r.code}</span>
                            {r.address ? ` · ${r.address}` : ''}
                            {r.ownerUsername ? ` · Chủ hồ sơ: ${r.ownerUsername}` : ''}
                          </div>
                        </TableCell>
                        <TableCell className="text-sm">
                          {PAD_TYPE_LABELS[r.padType] || r.padType}
                        </TableCell>
                        <TableCell className="font-mono text-xs tabular-nums">
                          <div>
                            {r.latitude.toFixed(5)}, {r.longitude.toFixed(5)}
                          </div>
                          <div className="text-muted-foreground">Cao độ: {r.elevationM} m</div>
                        </TableCell>
                        <TableCell className="font-mono text-xs tabular-nums">
                          <div>
                            {r.widthM} × {r.lengthM} m
                          </div>
                          <div className="font-sans text-muted-foreground">
                            {r.padType === 'ROOFTOP_MULTIROTOR'
                              ? `Sức chứa ${r.capacity} UAV`
                              : `Hướng ${formatDirectionLabel(r.yawDeg)} · ${r.capacity} UAV`}
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className={st.className}>
                            {st.label}
                          </Badge>
                          {r.approvalNote && (
                            <div className="mt-0.5 max-w-[200px] truncate text-xs text-muted-foreground" title={r.approvalNote}>
                              {r.approvalNote}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            {isStaff && r.approvalStatus === 'PENDING' && (
                              <>
                                <IconAction label="Duyệt sân đáp" onClick={() => void handleApprove(r)}>
                                  <CheckCircle2 />
                                </IconAction>
                                <IconAction label="Từ chối sân đáp" onClick={() => void handleReject(r)}>
                                  <XCircle />
                                </IconAction>
                              </>
                            )}
                            {canDelete && (
                              <IconAction label="Xóa sân đáp" onClick={() => void handleDelete(r)}>
                                <Trash2 />
                              </IconAction>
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
        </CardContent>
      </Card>

      {/* Register Vertiport Dialog (Fullscreen giống form Đăng ký kế hoạch bay 4D) */}
      <Dialog open={showForm} onOpenChange={(open) => !submitting && setShowForm(open)}>
        <DialogContent className="inset-0 top-0 left-0 flex h-dvh w-screen max-w-none translate-x-0 translate-y-0 flex-col overflow-hidden rounded-none p-5 sm:max-w-none">
          <form onSubmit={(e) => void handleSubmit(e)} className="flex min-h-0 flex-1 flex-col gap-4">
            <DialogHeader className="shrink-0">
              <DialogTitle>Đăng ký sân đáp UAV mới</DialogTitle>
              <DialogDescription>
                Chọn vị trí trực tiếp trên bản đồ 2D bên phải và điền thông số kỹ thuật sân đáp bên trái.
              </DialogDescription>
            </DialogHeader>

            <div className="grid min-h-0 flex-1 grid-cols-1 gap-5 overflow-y-auto lg:grid-cols-12 lg:overflow-hidden">
              <div className="lg:col-span-5 lg:overflow-y-auto lg:pr-2">
                <FieldGroup>
                  <Field>
                    <FieldLabel htmlFor="vp-name">Tên sân đáp *</FieldLabel>
                    <Input
                      id="vp-name"
                      placeholder="Vd: Sân đáp Hòa Xuân / Nóc tòa nhà FPT"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      required
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="vp-address">Địa chỉ / Khu vực</FieldLabel>
                    <Input
                      id="vp-address"
                      placeholder="Chọn trên bản đồ hoặc nhập địa chỉ..."
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                    />
                  </Field>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field>
                      <FieldLabel>Loại sân đáp *</FieldLabel>
                      <Select value={padType} onValueChange={(v) => v && handlePadTypeChange(v)}>
                        <SelectTrigger>
                          <SelectValue>{PAD_TYPE_LABELS[padType] || padType}</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            <SelectItem value="ROOFTOP_MULTIROTOR">Nóc tòa nhà (Đa cánh quạt)</SelectItem>
                            <SelectItem value="GROUND_FIXED_WING">Mặt đất / Đường băng (UAV cánh bằng)</SelectItem>
                            <SelectItem value="VTOL_HYBRID">Sân đáp VTOL / Lai</SelectItem>
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="vp-code">Mã sân đáp (để trống tự sinh)</FieldLabel>
                      <Input id="vp-code" placeholder="Vd: VP-HX-01" value={code} onChange={(e) => setCode(e.target.value)} />
                    </Field>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field>
                      <FieldLabel>Chiều rộng × Chiều dài (m)</FieldLabel>
                      <div className="grid grid-cols-2 gap-2">
                        <Input type="number" step="0.5" min="4" value={widthM} onChange={(e) => setWidthM(e.target.value)} title="Chiều rộng (m)" />
                        <Input type="number" step="0.5" min="4" value={lengthM} onChange={(e) => setLengthM(e.target.value)} title="Chiều dài (m)" />
                      </div>
                    </Field>
                    <Field data-invalid={!Number.isFinite(Number(elevationM)) || Number(elevationM) < 0 || Number(elevationM) > 115 || undefined}>
                      <FieldLabel>Cao độ 0–115m · Sức chứa (UAV)</FieldLabel>
                      <div className="grid grid-cols-2 gap-2">
                        <Input
                          type="number"
                          step="0.5"
                          min="0"
                          max="115"
                          aria-invalid={!Number.isFinite(Number(elevationM)) || Number(elevationM) < 0 || Number(elevationM) > 115}
                          value={elevationM}
                          onChange={(e) => setElevationM(e.target.value)}
                          title="Cao độ mặt sân (0–115m, trần bay 120m)"
                        />
                        <Input type="number" step="1" min="1" max="50" value={capacity} onChange={(e) => setCapacity(e.target.value)} title="Sức chứa UAV" />
                      </div>
                      <FieldDescription>Giới hạn 0–115 m để phù hợp trần bay tối đa 120 m.</FieldDescription>
                    </Field>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {padType !== 'ROOFTOP_MULTIROTOR' && (
                      <Field>
                        <FieldLabel>Hướng đường băng chạy đà</FieldLabel>
                        <Select value={yawDeg} onValueChange={(v) => v && setYawDeg(v)}>
                          <SelectTrigger>
                            <SelectValue>
                              {RUNWAY_DIR_OPTIONS.find((o) => o.value === yawDeg)?.label || yawDeg}
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            <SelectGroup>
                              {RUNWAY_DIR_OPTIONS.map((opt) => (
                                <SelectItem key={opt.value} value={opt.value}>
                                  {opt.label}
                                </SelectItem>
                              ))}
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                      </Field>
                    )}
                    <Field>
                      <FieldLabel htmlFor="vp-weight">Tải trọng UAV tối đa (kg)</FieldLabel>
                      <Input id="vp-weight" type="number" step="1" min="1" value={maxUavWeightKg} onChange={(e) => setMaxUavWeightKg(e.target.value)} />
                    </Field>
                  </div>

                  <Field>
                    <FieldLabel htmlFor="vp-desc">Mô tả kỹ thuật / ghi chú an toàn</FieldLabel>
                    <Input
                      id="vp-desc"
                      placeholder="Hướng tiếp cận, chướng ngại vật, đèn báo..."
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                    />
                  </Field>
                </FieldGroup>
              </div>

              <div className="flex min-h-[360px] flex-col lg:col-span-7">
                <VertiportMapPicker
                  lat={latitude}
                  lng={longitude}
                  existingPads={rows}
                  onPick={(nextLat, nextLng, resolvedAddress) => {
                    setLatitude(nextLat)
                    setLongitude(nextLng)
                    if (resolvedAddress) setAddress(resolvedAddress)
                  }}
                />
              </div>
            </div>

            <DialogFooter className="shrink-0">
              <Button type="button" variant="outline" onClick={() => setShowForm(false)} disabled={submitting}>
                Hủy
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Đang gửi...' : isStaff ? 'Tạo & Phê duyệt ngay' : 'Gửi hồ sơ đăng ký sân đáp'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
