import * as React from 'react'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { CheckCircle2, LocateFixed, MapPin, Plus, RefreshCw, Search, Trash2, XCircle } from 'lucide-react'
import { api } from '@/lib/api'
import type { UserAccount, VertiportRow } from '@/types/utm'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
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
    <div className="space-y-2">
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
        className="h-64 w-full overflow-hidden rounded-lg border"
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
  const isStaff = me.role === 'ADMIN' || me.role === 'MANAGER'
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
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <MapPin className="size-4 text-primary" />
              Danh mục & Đăng ký Sân đáp UAV (Vertiports)
            </CardTitle>
            <CardDescription>
              Chọn vị trí trực tiếp trên bản đồ để đăng ký bãi cất/hạ cánh trên nóc nhà, mặt đất hoặc đường băng cánh bằng ({approvedCount} đã duyệt · {pendingCount} chờ duyệt).
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => void loadData()} disabled={loading}>
              <RefreshCw className="mr-1.5 size-3.5" />
              Làm mới
            </Button>
            <Button size="sm" onClick={() => setShowForm((v) => !v)}>
              <Plus className="mr-1.5 size-3.5" />
              {showForm ? 'Đóng form' : 'Đăng ký sân đáp mới'}
            </Button>
          </div>
        </CardHeader>

        {showForm && (
          <CardContent className="border-t pt-4">
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              {/* Interactive 2D Map Location Picker */}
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

              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium">Tên sân đáp *</label>
                  <Input
                    placeholder="Vd: Sân đáp Hòa Xuân / Nóc tòa nhà FPT"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Địa chỉ / Khu vực (tự điền từ bản đồ)</label>
                  <Input
                    placeholder="Chọn trên bản đồ hoặc nhập địa chỉ..."
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Loại sân đáp *</label>
                  <select
                    className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                    value={padType}
                    onChange={(e) => handlePadTypeChange(e.target.value)}
                  >
                    <option value="ROOFTOP_MULTIROTOR">Nóc tòa nhà (Đa cánh quạt)</option>
                    <option value="GROUND_FIXED_WING">Mặt đất / Đường băng (UAV cánh bằng)</option>
                    <option value="VTOL_HYBRID">Sân đáp VTOL / Lai</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium">Mã sân đáp (để trống tự sinh)</label>
                  <Input placeholder="Vd: VP-HX-01" value={code} onChange={(e) => setCode(e.target.value)} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Chiều rộng × Chiều dài (m)</label>
                  <div className="grid grid-cols-2 gap-2">
                    <Input type="number" step="0.5" min="4" value={widthM} onChange={(e) => setWidthM(e.target.value)} title="Chiều rộng (m)" />
                    <Input type="number" step="0.5" min="4" value={lengthM} onChange={(e) => setLengthM(e.target.value)} title="Chiều dài (m)" />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Cao độ sân (m) · Sức chứa (UAV)</label>
                  <div className="grid grid-cols-2 gap-2">
                    <Input type="number" step="0.5" value={elevationM} onChange={(e) => setElevationM(e.target.value)} title="Cao độ mặt sân (m)" />
                    <Input type="number" step="1" min="1" max="50" value={capacity} onChange={(e) => setCapacity(e.target.value)} title="Sức chứa UAV" />
                  </div>
                </div>

                {padType !== 'ROOFTOP_MULTIROTOR' && (
                  <div>
                    <label className="mb-1 block text-xs font-medium">Hướng đường băng chạy đà</label>
                    <select
                      className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                      value={yawDeg}
                      onChange={(e) => setYawDeg(e.target.value)}
                    >
                      {RUNWAY_DIR_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <label className="mb-1 block text-xs font-medium">Tải trọng UAV tối đa (kg)</label>
                  <Input type="number" step="1" min="1" value={maxUavWeightKg} onChange={(e) => setMaxUavWeightKg(e.target.value)} />
                </div>
                <div className={padType === 'ROOFTOP_MULTIROTOR' ? 'md:col-span-2' : ''}>
                  <label className="mb-1 block text-xs font-medium">Mô tả kỹ thuật / ghi chú an toàn</label>
                  <Input
                    placeholder="Hướng tiếp cận, chướng ngại vật, đèn báo..."
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setShowForm(false)}>
                  Hủy
                </Button>
                <Button type="submit" size="sm" disabled={submitting}>
                  {submitting ? 'Đang gửi...' : isStaff ? 'Tạo & Phê duyệt ngay' : 'Gửi hồ sơ đăng ký sân đáp'}
                </Button>
              </div>
            </form>
          </CardContent>
        )}

        <CardContent className="border-t pt-4">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Input
              className="max-w-xs"
              placeholder="Tìm theo mã, tên, địa chỉ..."
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
            <select
              className="h-9 rounded-md border bg-background px-3 text-sm"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
            >
              <option value="ALL">Mọi loại sân đáp</option>
              <option value="ROOFTOP_MULTIROTOR">Nóc tòa nhà (Đa cánh quạt)</option>
              <option value="GROUND_FIXED_WING">Đường băng (Cánh bằng)</option>
              <option value="VTOL_HYBRID">VTOL / Lai</option>
            </select>
            <select
              className="h-9 rounded-md border bg-background px-3 text-sm"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="ALL">Mọi trạng thái</option>
              <option value="APPROVED">Đã duyệt</option>
              <option value="PENDING">Chờ duyệt</option>
              <option value="REJECTED">Từ chối</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b text-left text-xs uppercase text-muted-foreground">
                  <th className="py-2 pr-3">Mã / Tên sân đáp</th>
                  <th className="py-2 pr-3">Loại</th>
                  <th className="py-2 pr-3">Vị trí & Cao độ</th>
                  <th className="py-2 pr-3">Kích thước / Hướng</th>
                  <th className="py-2 pr-3">Trạng thái</th>
                  <th className="py-2 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-muted-foreground">
                      Đang tải danh sách sân đáp...
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-muted-foreground">
                      Chưa có sân đáp nào phù hợp bộ lọc.
                    </td>
                  </tr>
                ) : (
                  rows.map((r) => {
                    const st = STATUS_BADGE[r.approvalStatus] || {
                      label: r.approvalStatus,
                      className: 'bg-muted text-muted-foreground',
                    }
                    const canDelete = isStaff || r.ownerUsername === me.username
                    return (
                      <tr key={r.id} className="border-b last:border-0 hover:bg-muted/30">
                        <td className="py-2.5 pr-3">
                          <div className="font-semibold">{r.name}</div>
                          <div className="text-xs text-muted-foreground">
                            <span className="font-mono">{r.code}</span>
                            {r.address ? ` · ${r.address}` : ''}
                            {r.ownerUsername ? ` · Chủ hồ sơ: ${r.ownerUsername}` : ''}
                          </div>
                        </td>
                        <td className="py-2.5 pr-3 text-xs">
                          {PAD_TYPE_LABELS[r.padType] || r.padType}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-xs">
                          <div>
                            {r.latitude.toFixed(5)}, {r.longitude.toFixed(5)}
                          </div>
                          <div className="text-muted-foreground">Cao độ: {r.elevationM} m</div>
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-xs">
                          <div>
                            {r.widthM} × {r.lengthM} m
                          </div>
                          <div className="font-sans text-muted-foreground">
                            {r.padType === 'ROOFTOP_MULTIROTOR'
                              ? `Sức chứa ${r.capacity} UAV`
                              : `Hướng ${formatDirectionLabel(r.yawDeg)} · ${r.capacity} UAV`}
                          </div>
                        </td>
                        <td className="py-2.5 pr-3">
                          <Badge variant="outline" className={st.className}>
                            {st.label}
                          </Badge>
                          {r.approvalNote && (
                            <div className="mt-0.5 max-w-[200px] truncate text-[11px] text-muted-foreground" title={r.approvalNote}>
                              {r.approvalNote}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 text-right">
                          <div className="flex items-center justify-end gap-1">
                            {isStaff && r.approvalStatus === 'PENDING' && (
                              <>
                                <Button size="sm" variant="outline" onClick={() => void handleApprove(r)}>
                                  <CheckCircle2 className="mr-1 size-3.5 text-emerald-600" />
                                  Duyệt
                                </Button>
                                <Button size="sm" variant="outline" onClick={() => void handleReject(r)}>
                                  <XCircle className="mr-1 size-3.5 text-rose-600" />
                                  Từ chối
                                </Button>
                              </>
                            )}
                            {canDelete && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => void handleDelete(r)}
                                title="Xóa sân đáp"
                              >
                                <Trash2 className="size-3.5 text-rose-500" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
