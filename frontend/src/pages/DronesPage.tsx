import * as React from 'react'
import {
  Ban,
  Check,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { api, DRONE_REG_LABELS, DRONE_TYPE_LABELS } from '@/lib/api'
import type { Drone, PageResponse, UserAccount } from '@/types/utm'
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
import { FilterPopover } from '@/components/common/FilterPopover'
import { IconAction } from '@/components/common/IconAction'
import { PromptDialog } from '@/components/common/PromptDialog'
import { StatusBadge } from '@/components/common/StatusBadge'

interface DronesPageProps {
  me: UserAccount
  onDataChanged?: () => void
}

const EMPTY_FORM = {
  id: '',
  serialNumber: '',
  droneType: '',
  model: '',
  maxFlightTime: '',
  maxSpeed: '',
}

export function DronesPage({ me, onDataChanged }: DronesPageProps) {
  const isAdmin = me.role === 'ADMIN'
  const isManager = me.role === 'MANAGER'
  const isOperator = me.role === 'OPERATOR'

  const [rows, setRows] = React.useState<Drone[]>([])
  const [page, setPage] = React.useState(0)
  const [size, setSize] = React.useState('10')
  const [sort, setSort] = React.useState('created_at,desc')
  const [isActive, setIsActive] = React.useState('true')
  const [regFilter, setRegFilter] = React.useState('ALL')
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

  const [promptState, setPromptState] = React.useState<{
    open: boolean
    title: string
    description?: string
    fieldLabel: string
    placeholder?: string
    required?: boolean
    destructive?: boolean
    onSubmit: (val: string) => Promise<void>
  }>({
    open: false,
    title: '',
    fieldLabel: '',
    onSubmit: async () => {},
  })

  const load = React.useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({
        page: String(page),
        size,
        sort,
        isActive,
      })
      let path = '/drones'
      if (searchTerm.trim()) {
        path = '/drones/search'
        params.set('serialNumber', searchTerm.trim())
      }
      if (regFilter !== 'ALL') {
        params.set('registrationStatus', regFilter)
      }
      const res = await api<PageResponse<Drone>>(`${path}?${params}`)
      setRows(res.content)
      setTotalPages(res.totalPages)
      setTotalElements(res.totalElements)
    } catch (err) {
      toast.add({
        title: 'Không tải được danh sách UAV',
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      })
    } finally {
      setLoading(false)
    }
  }, [page, size, sort, isActive, regFilter, searchTerm])

  React.useEffect(() => {
    void load()
  }, [load])

  function openCreate() {
    setForm(EMPTY_FORM)
    setFormOpen(true)
  }

  function openEdit(row: Drone) {
    setForm({
      id: row.id,
      serialNumber: row.serialNumber || '',
      droneType: row.droneType || '',
      model: row.model || '',
      maxFlightTime: String(row.maxFlightTime ?? ''),
      maxSpeed: String(row.maxSpeed ?? ''),
    })
    setFormOpen(true)
  }

  function applyPreset() {
    const profiles: Record<string, { maxFlightTime: string; maxSpeed: string }> = {
      MULTIROTOR: { maxFlightTime: '25', maxSpeed: '20' },
      FIXED_WING: { maxFlightTime: '60', maxSpeed: '30' },
      HYBRID: { maxFlightTime: '45', maxSpeed: '26' },
    }
    const profile = profiles[form.droneType]
    if (!profile) {
      toast.add({ title: 'Chọn loại UAV trước khi điền thông số mô phỏng.', type: 'warning' })
      return
    }
    setForm((prev) => ({
      ...prev,
      maxFlightTime: prev.maxFlightTime || profile.maxFlightTime,
      maxSpeed: prev.maxSpeed || profile.maxSpeed,
    }))
    toast.add({ title: 'Đã điền các ô còn trống bằng cấu hình mô phỏng.', type: 'info' })
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    const maxFlightTime = Number(form.maxFlightTime)
    const maxSpeed = Number(form.maxSpeed)
    if (!DRONE_TYPE_LABELS[form.droneType]) {
      toast.add({ title: 'Vui lòng chọn loại UAV.', type: 'error' })
      return
    }
    if (!Number.isSafeInteger(maxFlightTime) || maxFlightTime < 1) {
      toast.add({ title: 'Thời gian bay phải là số phút nguyên lớn hơn 0.', type: 'error' })
      return
    }
    if (!Number.isFinite(maxSpeed) || maxSpeed <= 0) {
      toast.add({ title: 'Tốc độ tối đa phải lớn hơn 0 m/s.', type: 'error' })
      return
    }
    setSaving(true)
    try {
      await api(form.id ? `/drones/${form.id}` : '/drones', form.id ? 'PUT' : 'POST', {
        serialNumber: form.serialNumber.trim(),
        droneType: form.droneType,
        model: form.model.trim(),
        maxFlightTime,
        maxSpeed,
      })
      setFormOpen(false)
      toast.add({ title: 'Đã lưu thông tin phương tiện.', type: 'success' })
      await load()
      onDataChanged?.()
    } catch (err) {
      toast.add({
        title: 'Lưu phương tiện thất bại',
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      })
    } finally {
      setSaving(false)
    }
  }

  function handleReview(row: Drone, nextStatus: 'APPROVED' | 'REJECTED' | 'REVOKED') {
    const titleMap = {
      APPROVED: `Duyệt & cấp mã UVIN · ${row.serialNumber}`,
      REJECTED: `Từ chối định danh · ${row.serialNumber}`,
      REVOKED: `Thu hồi mã UVIN · ${row.serialNumber}`,
    }
    setPromptState({
      open: true,
      title: titleMap[nextStatus],
      fieldLabel:
        nextStatus === 'APPROVED' ? 'Ghi chú duyệt (tùy chọn)' : 'Lý do từ chối / thu hồi',
      placeholder: nextStatus === 'APPROVED' ? 'Ghi chú cho người vận hành...' : 'Nhập lý do bắt buộc...',
      required: nextStatus !== 'APPROVED',
      destructive: nextStatus !== 'APPROVED',
      onSubmit: async (reviewNote) => {
        try {
          await api(`/drones/${row.id}/review`, 'PUT', { status: nextStatus, reviewNote })
          toast.add({ title: `Đã cập nhật trạng thái UAV: ${nextStatus}.`, type: 'success' })
          await load()
          onDataChanged?.()
        } catch (err) {
          toast.add({
            title: 'Cập nhật thất bại',
            description: err instanceof Error ? err.message : undefined,
            type: 'error',
          })
          throw err
        }
      },
    })
  }

  function promptReason(
    title: string,
    endpoint: string,
    successMsg: string,
    destructive = false,
  ) {
    setPromptState({
      open: true,
      title,
      fieldLabel: 'Lý do (tùy chọn)',
      placeholder: 'Nhập lý do gửi Admin...',
      required: false,
      destructive,
      onSubmit: async (reason) => {
        try {
          await api(endpoint, 'POST', { reason })
          toast.add({ title: successMsg, type: 'success' })
          await load()
          onDataChanged?.()
        } catch (err) {
          toast.add({
            title: 'Thao tác thất bại',
            description: err instanceof Error ? err.message : undefined,
            type: 'error',
          })
          throw err
        }
      },
    })
  }

  function confirmAction(
    title: string,
    description: string,
    method: 'PUT' | 'DELETE',
    endpoint: string,
    successMsg: string,
    destructive = false,
  ) {
    setConfirmState({
      open: true,
      title,
      description,
      destructive,
      action: async () => {
        try {
          await api(endpoint, method)
          toast.add({ title: successMsg, type: 'success' })
          await load()
          onDataChanged?.()
        } catch (err) {
          toast.add({
            title: 'Thao tác thất bại',
            description: err instanceof Error ? err.message : undefined,
            type: 'error',
          })
        }
      },
    })
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle className="text-base">Danh sách phương tiện UAV</CardTitle>
        <div className="flex items-center gap-1.5">
          <IconAction label="Làm mới" variant="outline" onClick={() => void load()}>
            <RefreshCw />
          </IconAction>
          {isOperator && (
            <IconAction label="Khai báo phương tiện mới" variant="default" onClick={openCreate}>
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
              placeholder="Tìm số sê-ri UAV..."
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
            value={regFilter}
            onValueChange={(v) => {
              if (v) {
                setRegFilter(v)
                setPage(0)
              }
            }}
          >
            <SelectTrigger className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="ALL">Tất cả trạng thái UVIN</SelectItem>
                <SelectItem value="PENDING">Chờ duyệt UVIN</SelectItem>
                <SelectItem value="APPROVED">Đã cấp UVIN</SelectItem>
                <SelectItem value="REJECTED">Từ chối</SelectItem>
                <SelectItem value="REVOKED">Đã thu hồi</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>

          <FilterPopover
            activeCount={(isActive !== 'true' ? 1 : 0) + (sort !== 'created_at,desc' ? 1 : 0) + (size !== '10' ? 1 : 0)}
            onReset={() => {
              setIsActive('true')
              setSort('created_at,desc')
              setSize('10')
              setPage(0)
            }}
          >
            <Field>
              <FieldLabel className="text-xs">Hiệu lực bản ghi</FieldLabel>
              <Select
                value={isActive}
                onValueChange={(v) => {
                  if (v) {
                    setIsActive(v)
                    setPage(0)
                  }
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="true">Đang hiệu lực</SelectItem>
                    <SelectItem value="false">Đã xóa mềm</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel className="text-xs">Sắp xếp</FieldLabel>
              <Select
                value={sort}
                onValueChange={(v) => {
                  if (v) {
                    setSort(v)
                    setPage(0)
                  }
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="created_at,desc">Mới tạo trước</SelectItem>
                    <SelectItem value="created_at,asc">Cũ tạo trước</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel className="text-xs">Số dòng mỗi trang</FieldLabel>
              <Select
                value={size}
                onValueChange={(v) => {
                  if (v) {
                    setSize(v)
                    setPage(0)
                  }
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="10">10 dòng</SelectItem>
                    <SelectItem value="25">25 dòng</SelectItem>
                    <SelectItem value="50">50 dòng</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
          </FilterPopover>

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

        {/* Table */}
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Số sê-ri / Định danh UVIN</TableHead>
                <TableHead>Phương tiện / Chủ sở hữu</TableHead>
                <TableHead>Thông số kỹ thuật</TableHead>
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
                      title="Chưa có phương tiện phù hợp"
                      description="Khai báo UAV mới hoặc thay đổi bộ lọc tìm kiếm."
                      actionLabel={isOperator ? 'Khai báo UAV' : undefined}
                      onAction={isOperator ? openCreate : undefined}
                    />
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((row) => {
                  const active = row.isActive && !row.deletedAt
                  const reg = row.registrationStatus || 'PENDING'
                  const isOwner = isOperator && row.owner?.id === me.id

                  return (
                    <TableRow key={row.id}>
                      <TableCell>
                        <div className="flex flex-col gap-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">{row.serialNumber}</span>
                            <StatusBadge
                              status={reg}
                              label={DRONE_REG_LABELS[reg] || reg}
                            />
                          </div>
                          <span className="text-xs text-muted-foreground">
                            {row.uvin ? `UVIN: ${row.uvin}` : 'Chưa cấp mã UVIN'}
                          </span>
                          {row.reviewNote && (
                            <span className="text-xs text-muted-foreground">
                              Ghi chú: {row.reviewNote}
                            </span>
                          )}
                          {row.deleteRequested && (
                            <span className="text-xs text-amber-600 dark:text-amber-400">
                              Yêu cầu xóa{row.deleteRequestReason ? `: ${row.deleteRequestReason}` : ''}
                            </span>
                          )}
                          {row.restoreRequested && (
                            <span className="text-xs text-amber-600 dark:text-amber-400">
                              Yêu cầu khôi phục{row.restoreRequestReason ? `: ${row.restoreRequestReason}` : ''}
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-0.5">
                          <span className="font-medium">{row.model}</span>
                          <span className="text-xs text-muted-foreground">
                            {DRONE_TYPE_LABELS[row.droneType] || 'Chưa khai báo loại'}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {row.owner?.companyName || row.owner?.fullName}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="tabular-nums text-sm">
                        {row.maxFlightTime} phút · {row.maxSpeed} m/s
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center justify-end gap-1">
                          {isOwner && active && (
                            <>
                              <IconAction label="Chỉnh sửa" onClick={() => openEdit(row)}>
                                <Pencil />
                              </IconAction>
                              {row.deleteRequested ? (
                                <IconAction
                                  label="Hủy yêu cầu xóa"
                                  onClick={() =>
                                    confirmAction(
                                      'Hủy yêu cầu xóa',
                                      `Hủy yêu cầu xóa UAV ${row.serialNumber}?`,
                                      'DELETE',
                                      `/drones/${row.id}/request-delete`,
                                      'Đã hủy yêu cầu xóa.',
                                    )
                                  }
                                >
                                  <X />
                                </IconAction>
                              ) : (
                                <IconAction
                                  label="Yêu cầu xóa"
                                  onClick={() =>
                                    promptReason(
                                      `Yêu cầu xóa UAV ${row.serialNumber}`,
                                      `/drones/${row.id}/request-delete`,
                                      'Đã gửi yêu cầu xóa tới Admin.',
                                      true,
                                    )
                                  }
                                >
                                  <Trash2 />
                                </IconAction>
                              )}
                            </>
                          )}
                          {isOwner && !active && (
                            row.restoreRequested ? (
                              <IconAction
                                label="Hủy yêu cầu khôi phục"
                                onClick={() =>
                                  confirmAction(
                                    'Hủy yêu cầu khôi phục',
                                    `Hủy yêu cầu khôi phục UAV ${row.serialNumber}?`,
                                    'DELETE',
                                    `/drones/${row.id}/request-restore`,
                                    'Đã hủy yêu cầu khôi phục.',
                                  )
                                }
                              >
                                <X />
                              </IconAction>
                            ) : (
                              <IconAction
                                label="Yêu cầu khôi phục"
                                onClick={() =>
                                  promptReason(
                                    `Yêu cầu khôi phục UAV ${row.serialNumber}`,
                                    `/drones/${row.id}/request-restore`,
                                    'Đã gửi yêu cầu khôi phục tới Admin.',
                                  )
                                }
                              >
                                <RotateCcw />
                              </IconAction>
                            )
                          )}

                          {isManager && active && (
                            <>
                              {reg !== 'APPROVED' && (
                                <IconAction
                                  label="Duyệt & cấp UVIN"
                                  onClick={() => handleReview(row, 'APPROVED')}
                                >
                                  <Check />
                                </IconAction>
                              )}
                              {reg === 'PENDING' && (
                                <IconAction
                                  label="Từ chối định danh"
                                  onClick={() => handleReview(row, 'REJECTED')}
                                >
                                  <X />
                                </IconAction>
                              )}
                              {reg === 'APPROVED' && (
                                <IconAction
                                  label="Thu hồi mã UVIN"
                                  onClick={() => handleReview(row, 'REVOKED')}
                                >
                                  <Ban />
                                </IconAction>
                              )}
                            </>
                          )}

                          {isAdmin && active && row.deleteRequested && (
                            <>
                              <IconAction
                                label="Duyệt xóa"
                                onClick={() =>
                                  confirmAction(
                                    'Duyệt xóa UAV',
                                    `Xác nhận xóa mềm UAV ${row.serialNumber}?`,
                                    'DELETE',
                                    `/drones/${row.id}`,
                                    'Đã xóa mềm phương tiện.',
                                    true,
                                  )
                                }
                              >
                                <Check />
                              </IconAction>
                              <IconAction
                                label="Từ chối xóa"
                                onClick={() =>
                                  confirmAction(
                                    'Từ chối yêu cầu xóa',
                                    `Từ chối yêu cầu xóa UAV ${row.serialNumber}?`,
                                    'PUT',
                                    `/drones/${row.id}/reject-delete`,
                                    'Đã từ chối yêu cầu xóa.',
                                  )
                                }
                              >
                                <X />
                              </IconAction>
                            </>
                          )}

                          {isAdmin && !active && row.restoreRequested && (
                            <>
                              <IconAction
                                label="Duyệt khôi phục"
                                onClick={() =>
                                  confirmAction(
                                    'Duyệt khôi phục UAV',
                                    `Khôi phục UAV ${row.serialNumber}?`,
                                    'PUT',
                                    `/drones/${row.id}/restore`,
                                    'Đã khôi phục phương tiện.',
                                  )
                                }
                              >
                                <Check />
                              </IconAction>
                              <IconAction
                                label="Từ chối khôi phục"
                                onClick={() =>
                                  confirmAction(
                                    'Từ chối khôi phục',
                                    `Từ chối yêu cầu khôi phục UAV ${row.serialNumber}?`,
                                    'PUT',
                                    `/drones/${row.id}/reject-restore`,
                                    'Đã từ chối yêu cầu khôi phục.',
                                  )
                                }
                              >
                                <X />
                              </IconAction>
                            </>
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

      {/* Create / Edit Drone Dialog */}
      <Dialog open={formOpen} onOpenChange={(open) => !saving && setFormOpen(open)}>
        <DialogContent className="sm:max-w-lg">
          <form onSubmit={handleSave} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>{form.id ? 'Cập nhật phương tiện' : 'Khai báo phương tiện'}</DialogTitle>
              <DialogDescription>
                Điền thông số kỹ thuật UAV theo hồ sơ nhà sản xuất.
              </DialogDescription>
            </DialogHeader>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="drone-serial">Số sê-ri UAV</FieldLabel>
                <Input
                  id="drone-serial"
                  maxLength={100}
                  required
                  placeholder="Nhập số trên thiết bị / hồ sơ nhà sản xuất"
                  value={form.serialNumber}
                  onChange={(e) => setForm((p) => ({ ...p, serialNumber: e.target.value }))}
                />
              </Field>
              <Field>
                <FieldLabel>Loại UAV</FieldLabel>
                <Select
                  value={form.droneType || undefined}
                  onValueChange={(v) => v && setForm((p) => ({ ...p, droneType: v }))}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Chọn loại UAV" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="MULTIROTOR">Multirotor · Đa cánh quạt</SelectItem>
                      <SelectItem value="FIXED_WING">Fixed-wing · Cánh bằng</SelectItem>
                      <SelectItem value="HYBRID">Hybrid VTOL · Lai VTOL</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="drone-model">Model / tên mẫu UAV</FieldLabel>
                <Input
                  id="drone-model"
                  maxLength={100}
                  required
                  placeholder="Ví dụ: DJI Matrice 350 RTK"
                  value={form.model}
                  onChange={(e) => setForm((p) => ({ ...p, model: e.target.value }))}
                />
              </Field>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="drone-time">Thời gian bay tối đa (phút)</FieldLabel>
                  <Input
                    id="drone-time"
                    type="number"
                    min={1}
                    step={1}
                    required
                    placeholder="45"
                    value={form.maxFlightTime}
                    onChange={(e) => setForm((p) => ({ ...p, maxFlightTime: e.target.value }))}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="drone-speed">Tốc độ tối đa (m/s)</FieldLabel>
                  <Input
                    id="drone-speed"
                    type="number"
                    min={0.1}
                    step="any"
                    required
                    placeholder="15.5"
                    value={form.maxSpeed}
                    onChange={(e) => setForm((p) => ({ ...p, maxSpeed: e.target.value }))}
                  />
                </Field>
              </div>
              <div className="flex items-center justify-between gap-2">
                <FieldDescription>Có thể nạp nhanh thông số mô phỏng theo loại UAV.</FieldDescription>
                <IconAction label="Điền thông số mô phỏng" variant="outline" onClick={applyPreset}>
                  <Sparkles />
                </IconAction>
              </div>
            </FieldGroup>
            <DialogFooter>
              <Button type="button" variant="outline" disabled={saving} onClick={() => setFormOpen(false)}>
                Hủy
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Đang lưu...' : 'Lưu phương tiện'}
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

      <PromptDialog
        open={promptState.open}
        onOpenChange={(open) => setPromptState((p) => ({ ...p, open }))}
        title={promptState.title}
        description={promptState.description}
        fieldLabel={promptState.fieldLabel}
        placeholder={promptState.placeholder}
        required={promptState.required}
        destructive={promptState.destructive}
        onSubmit={promptState.onSubmit}
      />
    </Card>
  )
}
