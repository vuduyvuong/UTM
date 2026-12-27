import * as React from 'react'
import {
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { ACTIVE_FILTER_LABELS, api, formatLocalDateTime, formatTime, parseLocalUtcIso, SORT_FILTER_LABELS } from '@/lib/api'
import type { Geozone, PageResponse, UserAccount } from '@/types/utm'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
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
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { toast } from '@/components/ui/toast'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { DataPagination } from '@/components/common/DataPagination'
import { EmptyState } from '@/components/common/EmptyState'
import { IconAction } from '@/components/common/IconAction'
import { StatusBadge } from '@/components/common/StatusBadge'
import { PageInspector } from '@/components/common/PageInspector'

interface GeozonesPageProps {
  me: UserAccount
  onDataChanged?: () => void
}

const EMPTY_FORM = {
  id: '',
  code: '',
  name: '',
  zoneType: 'NFZ',
  category: 'STATIC',
  centerLat: '',
  centerLng: '',
  radiusMeters: '',
  minAltitudeM: '0',
  maxAltitudeM: '120',
  description: '',
  effectiveFrom: '',
  effectiveTo: '',
}

export function GeozonesPage({ me, onDataChanged }: GeozonesPageProps) {
  const isManager = me.role === 'MANAGER'

  const [rows, setRows] = React.useState<Geozone[]>([])
  const [selectedZoneId, setSelectedZoneId] = React.useState<string | null>(null)
  const [page, setPage] = React.useState(0)
  const size = '10'
  const [sort, setSort] = React.useState('created_at,desc')
  const [isActive, setIsActive] = React.useState('true')
  const [zoneTypeFilter, setZoneTypeFilter] = React.useState('ALL')
  const [categoryFilter, setCategoryFilter] = React.useState('ALL')
  const [keyword, setKeyword] = React.useState('')
  const [searchTerm, setSearchTerm] = React.useState('')
  const [totalPages, setTotalPages] = React.useState(0)
  const [totalElements, setTotalElements] = React.useState(0)
  const [loading, setLoading] = React.useState(true)

  const [formOpen, setFormOpen] = React.useState(false)
  const [form, setForm] = React.useState(EMPTY_FORM)
  const [saving, setSaving] = React.useState(false)

  const [confirmState, setConfirmState] = React.useState<{
    open: boolean
    title: string
    description: string
    destructive?: boolean
    action: () => Promise<void>
  }>({ open: false, title: '', description: '', action: async () => {} })

  const load = React.useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ page: String(page), size, sort, isActive })
      if (searchTerm.trim()) params.set('keyword', searchTerm.trim())
      if (zoneTypeFilter !== 'ALL') params.set('zoneType', zoneTypeFilter)
      if (categoryFilter !== 'ALL') params.set('category', categoryFilter)
      const res = await api<PageResponse<Geozone>>(`/geozones?${params}`)
      setRows(res.content)
      setTotalPages(res.totalPages)
      setTotalElements(res.totalElements)
    } catch (err) {
      toast.add({
        title: 'Không tải được danh sách vùng cấm bay',
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      })
    } finally {
      setLoading(false)
    }
  }, [page, size, sort, isActive, zoneTypeFilter, categoryFilter, searchTerm])

  React.useEffect(() => {
    void load()
  }, [load])

  function openCreate() {
    setForm(EMPTY_FORM)
    setFormOpen(true)
  }

  function openEdit(row: Geozone) {
    setForm({
      id: row.id,
      code: row.code || '',
      name: row.name || '',
      zoneType: row.zoneType || 'NFZ',
      category: row.category || 'STATIC',
      centerLat: String(row.centerLat ?? ''),
      centerLng: String(row.centerLng ?? ''),
      radiusMeters: String(row.radiusMeters ?? ''),
      minAltitudeM: String(row.minAltitudeM ?? 0),
      maxAltitudeM: String(row.maxAltitudeM ?? 120),
      description: row.description || '',
      effectiveFrom: row.effectiveFrom ? formatLocalDateTime(new Date(row.effectiveFrom)) : '',
      effectiveTo: row.effectiveTo ? formatLocalDateTime(new Date(row.effectiveTo)) : '',
    })
    setFormOpen(true)
  }

  function fillStaticNfz() {
    setForm((p) => ({
      ...p,
      code: 'NFZ-GOV-' + String(Date.now()).slice(-4),
      name: 'Vùng cấm bay bảo vệ cơ quan trọng yếu',
      zoneType: 'NFZ',
      category: 'STATIC',
      centerLat: '16.0772',
      centerLng: '108.2241',
      radiusMeters: '400',
      minAltitudeM: '0',
      maxAltitudeM: '300',
      effectiveFrom: '',
      effectiveTo: '',
      description: 'Vùng cấm bay tĩnh bảo vệ khu vực hành chính trung tâm.',
    }))
    toast.add({ title: 'Đã điền mẫu NFZ tĩnh.', type: 'info' })
  }

  function fillDynamicTfr() {
    const now = Date.now()
    setForm((p) => ({
      ...p,
      code: 'UVR-EMG-' + String(now).slice(-4),
      name: 'Vùng hạn chế khẩn cấp sự kiện / cứu hộ',
      zoneType: 'TFR_UVR',
      category: 'DYNAMIC',
      centerLat: '16.0612',
      centerLng: '108.2245',
      radiusMeters: '600',
      minAltitudeM: '0',
      maxAltitudeM: '150',
      effectiveFrom: formatLocalDateTime(new Date(now)),
      effectiveTo: formatLocalDateTime(new Date(now + 2 * 60 * 60 * 1000)),
      description: 'Hạn chế bay khẩn cấp 2 giờ theo chỉ đạo điều hành không phận.',
    }))
    toast.add({ title: 'Đã điền nhanh mẫu UVR/TFR khẩn cấp (2 giờ).', type: 'info' })
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      await api(form.id ? `/geozones/${form.id}` : '/geozones', form.id ? 'PUT' : 'POST', {
        code: form.code.trim(),
        name: form.name.trim(),
        zoneType: form.zoneType,
        category: form.category,
        centerLat: Number(form.centerLat),
        centerLng: Number(form.centerLng),
        radiusMeters: Number(form.radiusMeters),
        minAltitudeM: Number(form.minAltitudeM || 0),
        maxAltitudeM: Number(form.maxAltitudeM || 120),
        description: form.description.trim(),
        effectiveFrom: form.effectiveFrom ? parseLocalUtcIso(form.effectiveFrom) : null,
        effectiveTo: form.effectiveTo ? parseLocalUtcIso(form.effectiveTo) : null,
      })
      setFormOpen(false)
      toast.add({ title: 'Đã lưu vùng cấm / hạn chế bay.', type: 'success' })
      await load()
      onDataChanged?.()
    } catch (err) {
      toast.add({
        title: 'Lưu vùng cấm bay thất bại',
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      })
    } finally {
      setSaving(false)
    }
  }

  const selectedZone = rows.find((row) => row.id === selectedZoneId) ?? rows[0]

  return (
    <div className="flex flex-col gap-4">
    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
    <Card>
      <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle className="text-base">Không phận &amp; Vùng cấm / hạn chế bay</CardTitle>
        <div className="flex items-center gap-1.5">
          <IconAction label="Làm mới" variant="outline" onClick={() => void load()}>
            <RefreshCw />
          </IconAction>
          {isManager && (
            <IconAction label="Tạo vùng không phận" variant="default" onClick={openCreate}>
              <Plus />
            </IconAction>
          )}
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-8"
              placeholder="Tìm mã vùng hoặc tên vùng..."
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
            value={zoneTypeFilter}
            onValueChange={(v) => {
              if (v) {
                setZoneTypeFilter(v)
                setPage(0)
              }
            }}
          >
            <SelectTrigger className="w-40">
              <SelectValue>
                {zoneTypeFilter === 'ALL'
                  ? 'Tất cả loại vùng'
                  : zoneTypeFilter === 'NFZ'
                    ? 'NFZ · Cấm bay'
                    : zoneTypeFilter === 'RESTRICTED'
                      ? 'RESTRICTED · Hạn chế'
                      : zoneTypeFilter === 'TFR_UVR'
                        ? 'TFR_UVR · Khẩn cấp'
                        : zoneTypeFilter}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="ALL">Tất cả loại vùng</SelectItem>
                <SelectItem value="NFZ">NFZ · Cấm bay</SelectItem>
                <SelectItem value="RESTRICTED">RESTRICTED · Hạn chế</SelectItem>
                <SelectItem value="TFR_UVR">TFR_UVR · Khẩn cấp</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>

          <Select
            value={categoryFilter}
            onValueChange={(v) => {
              if (v) {
                setCategoryFilter(v)
                setPage(0)
              }
            }}
          >
            <SelectTrigger className="w-40">
              <SelectValue>
                {categoryFilter === 'ALL'
                  ? 'Tất cả tính chất'
                  : categoryFilter === 'STATIC'
                    ? 'STATIC · Tĩnh'
                    : categoryFilter === 'DYNAMIC'
                      ? 'DYNAMIC · Động'
                      : categoryFilter}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="ALL">Tất cả tính chất</SelectItem>
                <SelectItem value="STATIC">STATIC · Tĩnh</SelectItem>
                <SelectItem value="DYNAMIC">DYNAMIC · Động</SelectItem>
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

        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Mã vùng / Loại</TableHead>
                <TableHead>Tên vùng</TableHead>
                <TableHead>Phạm vi bay</TableHead>
                <TableHead className="text-right">Thao tác</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={4}>
                      <Skeleton className="h-10 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              ) : rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4}>
                    <EmptyState
                      title="Chưa có vùng cấm bay phù hợp"
                      description="Thiết lập vùng cấm bay mới hoặc điều chỉnh bộ lọc."
                      actionLabel={isManager ? 'Thiết lập vùng mới' : undefined}
                      onAction={isManager ? openCreate : undefined}
                    />
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((row) => {
                  const active = row.isActive && !row.deletedAt
                  return (
                    <TableRow key={row.id} tabIndex={0} aria-selected={selectedZone?.id === row.id} onClick={() => setSelectedZoneId(row.id)} onKeyDown={(event) => event.key === 'Enter' && setSelectedZoneId(row.id)} className="cursor-pointer">
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-sm font-medium">{row.code}</span>
                          <StatusBadge status={row.zoneType} label={row.zoneType} />
                        </div>
                      </TableCell>
                      <TableCell>
                        <span className="font-medium">{row.name}</span>
                      </TableCell>
                      <TableCell>
                        <span className="text-sm tabular-nums text-muted-foreground">
                          Bán kính {row.radiusMeters} m · {row.minAltitudeM}–{row.maxAltitudeM} m
                        </span>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center justify-end gap-1">
                          {isManager && active && (
                            <>
                              <IconAction label="Chỉnh sửa" onClick={() => openEdit(row)}>
                                <Pencil />
                              </IconAction>
                              <IconAction
                                label="Xóa mềm"
                                onClick={() =>
                                  setConfirmState({
                                    open: true,
                                    title: 'Xóa mềm vùng cấm bay',
                                    description: `Xác nhận xóa mềm vùng ${row.code}?`,
                                    destructive: true,
                                    action: async () => {
                                      await api(`/geozones/${row.id}`, 'DELETE')
                                      toast.add({ title: 'Đã xóa mềm vùng cấm bay.', type: 'success' })
                                      await load()
                                      onDataChanged?.()
                                    },
                                  })
                                }
                              >
                                <Trash2 />
                              </IconAction>
                            </>
                          )}
                          {isManager && !active && (
                            <IconAction
                              label="Khôi phục"
                              onClick={() =>
                                setConfirmState({
                                  open: true,
                                  title: 'Khôi phục vùng cấm bay',
                                  description: `Khôi phục vùng ${row.code}?`,
                                  action: async () => {
                                    await api(`/geozones/${row.id}/restore`, 'PUT')
                                    toast.add({ title: 'Đã khôi phục vùng cấm bay.', type: 'success' })
                                    await load()
                                    onDataChanged?.()
                                  },
                                })
                              }
                            >
                              <RotateCcw />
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

        <DataPagination
          page={page}
          totalPages={totalPages}
          totalElements={totalElements}
          onPageChange={setPage}
        />
      </CardContent>

      <Dialog open={formOpen} onOpenChange={(open) => !saving && setFormOpen(open)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <form onSubmit={handleSave} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>
                {form.id ? 'Cập nhật vùng cấm / hạn chế bay' : 'Thiết lập vùng cấm / hạn chế bay'}
              </DialogTitle>
              <DialogDescription>
                Cấu hình vùng cấm bay tĩnh (NFZ/Restricted) hoặc hạn chế động khẩn cấp (UVR/TFR).
              </DialogDescription>
            </DialogHeader>
            <FieldGroup>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="gz-code">Mã vùng</FieldLabel>
                  <Input
                    id="gz-code"
                    maxLength={50}
                    required
                    placeholder="TFR-VIP-01"
                    value={form.code}
                    onChange={(e) => setForm((p) => ({ ...p, code: e.target.value }))}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="gz-name">Tên vùng</FieldLabel>
                  <Input
                    id="gz-name"
                    maxLength={150}
                    required
                    placeholder="Vùng hạn chế sự kiện Cầu Rồng"
                    value={form.name}
                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel>Loại vùng</FieldLabel>
                  <Select
                    value={form.zoneType}
                    onValueChange={(v) => v && setForm((p) => ({ ...p, zoneType: v }))}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="NFZ">NFZ · Cấm bay tuyệt đối</SelectItem>
                        <SelectItem value="RESTRICTED">RESTRICTED · Hạn chế độ cao/giờ</SelectItem>
                        <SelectItem value="TFR_UVR">TFR / UVR · Hạn chế động tạm thời</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>Tính chất</FieldLabel>
                  <Select
                    value={form.category}
                    onValueChange={(v) => v && setForm((p) => ({ ...p, category: v }))}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="STATIC">STATIC · Tĩnh (cố định)</SelectItem>
                        <SelectItem value="DYNAMIC">DYNAMIC · Động (khẩn cấp)</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field>
                  <FieldLabel htmlFor="gz-lat">Vĩ độ tâm</FieldLabel>
                  <Input
                    id="gz-lat"
                    type="number"
                    step="any"
                    min={-90}
                    max={90}
                    required
                    placeholder="16.0612"
                    value={form.centerLat}
                    onChange={(e) => setForm((p) => ({ ...p, centerLat: e.target.value }))}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="gz-lng">Kinh độ tâm</FieldLabel>
                  <Input
                    id="gz-lng"
                    type="number"
                    step="any"
                    min={-180}
                    max={180}
                    required
                    placeholder="108.2245"
                    value={form.centerLng}
                    onChange={(e) => setForm((p) => ({ ...p, centerLng: e.target.value }))}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="gz-rad">Bán kính (m)</FieldLabel>
                  <Input
                    id="gz-rad"
                    type="number"
                    step="any"
                    min={1}
                    max={50000}
                    required
                    placeholder="500"
                    value={form.radiusMeters}
                    onChange={(e) => setForm((p) => ({ ...p, radiusMeters: e.target.value }))}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="gz-min-alt">Độ cao tối thiểu (m AGL)</FieldLabel>
                  <Input
                    id="gz-min-alt"
                    type="number"
                    step="any"
                    min={0}
                    required
                    value={form.minAltitudeM}
                    onChange={(e) => setForm((p) => ({ ...p, minAltitudeM: e.target.value }))}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="gz-max-alt">Độ cao tối đa (m AGL)</FieldLabel>
                  <Input
                    id="gz-max-alt"
                    type="number"
                    step="any"
                    min={0}
                    required
                    value={form.maxAltitudeM}
                    onChange={(e) => setForm((p) => ({ ...p, maxAltitudeM: e.target.value }))}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="gz-from">Hiệu lực từ (UTC+7, tùy chọn)</FieldLabel>
                  <Input
                    id="gz-from"
                    type="datetime-local"
                    value={form.effectiveFrom}
                    onChange={(e) => setForm((p) => ({ ...p, effectiveFrom: e.target.value }))}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="gz-to">Hiệu lực đến (UTC+7, tùy chọn)</FieldLabel>
                  <Input
                    id="gz-to"
                    type="datetime-local"
                    value={form.effectiveTo}
                    onChange={(e) => setForm((p) => ({ ...p, effectiveTo: e.target.value }))}
                  />
                </Field>
              </div>
              <Field>
                <FieldLabel htmlFor="gz-desc">Mô tả</FieldLabel>
                <Input
                  id="gz-desc"
                  maxLength={500}
                  placeholder="Lý do thiết lập vùng cấm/hạn chế"
                  value={form.description}
                  onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                />
              </Field>
              <div className="flex items-center justify-between gap-2">
                <FieldDescription>Nạp nhanh dữ liệu mẫu (NFZ tĩnh hoặc UVR/TFR 2 giờ).</FieldDescription>
                <div className="flex items-center gap-1.5">
                  <IconAction label="Điền mẫu NFZ tĩnh" variant="outline" onClick={fillStaticNfz}>
                    <Sparkles />
                  </IconAction>
                  <IconAction
                    label="Điền nhanh UVR/TFR khẩn cấp (2 giờ)"
                    variant="outline"
                    onClick={fillDynamicTfr}
                  >
                    <ShieldAlert />
                  </IconAction>
                </div>
              </div>
            </FieldGroup>
            <DialogFooter>
              <Button type="button" variant="outline" disabled={saving} onClick={() => setFormOpen(false)}>
                Hủy
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Đang lưu...' : 'Lưu vùng'}
              </Button>
            </DialogFooter>
          </form>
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
    {selectedZone && <PageInspector
      title={selectedZone.name}
      identity={selectedZone.code}
      status={selectedZone.isActive ? 'Đang kích hoạt' : 'Tạm tắt'}
      stats={[
        { label: 'Loại vùng', value: selectedZone.zoneType },
        { label: 'Bán kính', value: `${selectedZone.radiusMeters} m` },
        { label: 'Độ cao min', value: `${selectedZone.minAltitudeM} m` },
        { label: 'Độ cao max', value: `${selectedZone.maxAltitudeM} m` },
      ]}
      fields={[
        { label: 'Tọa độ tâm', value: `${selectedZone.centerLat}, ${selectedZone.centerLng}` },
        { label: 'Phân loại', value: selectedZone.category === 'DYNAMIC' ? 'Tạm thời / động' : 'Cố định' },
        { label: 'Hiệu lực từ', value: selectedZone.effectiveFrom ? formatTime(selectedZone.effectiveFrom) : 'Vĩnh viễn' },
        { label: 'Hiệu lực đến', value: selectedZone.effectiveTo ? formatTime(selectedZone.effectiveTo) : 'Không đặt thời hạn' },
        { label: 'Lý do / mô tả', value: selectedZone.description || '' },
      ]}
    />}
    </div>
    </div>
  )
}
