import * as React from 'react'
import { CheckCircle2, MapPin, Plus, RefreshCw, Trash2, XCircle } from 'lucide-react'
import { api } from '@/lib/api'
import type { UserAccount, VertiportRow } from '@/types/utm'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'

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
  const [latitude, setLatitude] = React.useState('16.0612')
  const [longitude, setLongitude] = React.useState('108.2245')
  const [elevationM, setElevationM] = React.useState('18')
  const [widthM, setWidthM] = React.useState('14')
  const [lengthM, setLengthM] = React.useState('14')
  const [yawDeg, setYawDeg] = React.useState('0')
  const [maxUavWeightKg, setMaxUavWeightKg] = React.useState('25')
  const [capacity, setCapacity] = React.useState('2')
  const [address, setAddress] = React.useState('')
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
        latitude: Number(latitude),
        longitude: Number(longitude),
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
      setAddress('')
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
      {/* Top Action & Filter Bar */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <MapPin className="size-4 text-primary" />
              Danh mục & Đăng ký Sân đáp UAV (Vertiports)
            </CardTitle>
            <CardDescription>
              Quản lý bãi cất/hạ cánh trên nóc tòa nhà, bãi đáp mặt đất và đường băng cho UAV cánh bằng ({approvedCount} đã duyệt · {pendingCount} chờ duyệt).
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
            <form onSubmit={(e) => void handleSubmit(e)} className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium">Tên sân đáp *</label>
                <Input
                  placeholder="Vd: Bãi đáp nóc Tòa nhà FPT / Đường băng Hòa Xuân"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Mã sân đáp (để trống tự sinh)</label>
                <Input placeholder="Vd: VP-DN-NEW01" value={code} onChange={(e) => setCode(e.target.value)} />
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
                <label className="mb-1 block text-xs font-medium">Vĩ độ (Latitude WGS84) *</label>
                <Input type="number" step="0.000001" value={latitude} onChange={(e) => setLatitude(e.target.value)} required />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Kinh độ (Longitude WGS84) *</label>
                <Input type="number" step="0.000001" value={longitude} onChange={(e) => setLongitude(e.target.value)} required />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Cao độ mặt sân (m AGL)</label>
                <Input type="number" step="0.1" value={elevationM} onChange={(e) => setElevationM(e.target.value)} />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium">Chiều rộng (m)</label>
                <Input type="number" step="0.5" min="4" value={widthM} onChange={(e) => setWidthM(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Chiều dài (m)</label>
                <Input type="number" step="0.5" min="4" value={lengthM} onChange={(e) => setLengthM(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Góc hướng sân / đường băng (°)</label>
                <Input type="number" step="1" value={yawDeg} onChange={(e) => setYawDeg(e.target.value)} />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium">Tải trọng UAV tối đa (kg)</label>
                <Input type="number" step="1" min="1" value={maxUavWeightKg} onChange={(e) => setMaxUavWeightKg(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Sức chứa (số UAV đỗ)</label>
                <Input type="number" step="1" min="1" max="50" value={capacity} onChange={(e) => setCapacity(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Địa chỉ / Khu vực</label>
                <Input placeholder="Vd: Hải Châu, Đà Nẵng" value={address} onChange={(e) => setAddress(e.target.value)} />
              </div>

              <div className="md:col-span-3">
                <label className="mb-1 block text-xs font-medium">Mô tả kỹ thuật / ghi chú an toàn</label>
                <Input
                  placeholder="Thông tin tiếp cận, chướng ngại vật lân cận, đèn dẫn đường..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>

              <div className="flex items-center justify-end gap-2 md:col-span-3">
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
                  <th className="py-2 pr-3">Tọa độ & Cao độ</th>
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
                          <div className="text-muted-foreground">
                            Yaw {r.yawDeg}° · {r.capacity} UAV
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
