import * as React from 'react'
import {
  AlertTriangle,
  Ban,
  Check,
  Eye,
  MoreHorizontal,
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
import { cn } from '@/lib/utils'
import type { Drone, PageResponse, UserAccount } from '@/types/utm'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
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
  DropdownMenuLabel,
  DropdownMenuSeparator,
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
import { Separator } from '@/components/ui/separator'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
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

const REG_FILTER_LABELS: Record<string, string> = {
  ALL: 'Tất cả trạng thái UVIN',
  PENDING: 'Chờ duyệt UVIN',
  APPROVED: 'Đã cấp UVIN',
  REJECTED: 'Từ chối',
  REVOKED: 'Đã thu hồi',
}

const ACTIVE_FILTER_LABELS: Record<string, string> = {
  true: 'Đang hiệu lực',
  false: 'Đã xóa mềm',
}

const SORT_LABELS: Record<string, string> = {
  'created_at,desc': 'Mới tạo trước',
  'created_at,asc': 'Cũ tạo trước',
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

  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [inspectorDismissed, setInspectorDismissed] = React.useState(false)
  const [mobileSheetOpen, setMobileSheetOpen] = React.useState(false)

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

  const selectedDrone = React.useMemo(() => {
    if (inspectorDismissed || rows.length === 0) return null
    if (selectedId) {
      return rows.find((r) => r.id === selectedId) ?? rows[0]
    }
    return rows[0]
  }, [rows, selectedId, inspectorDismissed])

  function handleSelectRow(row: Drone, openMobile = false) {
    setSelectedId(row.id)
    setInspectorDismissed(false)
    if (openMobile) {
      setMobileSheetOpen(true)
    }
  }

  function resetFilters() {
    setKeyword('')
    setSearchTerm('')
    setRegFilter('ALL')
    setIsActive('true')
    setSort('created_at,desc')
    setSize('10')
    setPage(0)
  }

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

  function getRowActions(row: Drone) {
    const active = row.isActive && !row.deletedAt
    const reg = row.registrationStatus || 'PENDING'
    const isOwner = isOperator && row.owner?.id === me.id

    return {
      active,
      reg,
      isOwner,
      canEdit: isOwner && active,
      canRequestDelete: isOwner && active && !row.deleteRequested,
      canCancelDelete: isOwner && active && !!row.deleteRequested,
      canRequestRestore: isOwner && !active && !row.restoreRequested,
      canCancelRestore: isOwner && !active && !!row.restoreRequested,
      canApproveUvin: isManager && active && reg !== 'APPROVED',
      canRejectUvin: isManager && active && reg === 'PENDING',
      canRevokeUvin: isManager && active && reg === 'APPROVED',
      canApproveDelete: isAdmin && active && !!row.deleteRequested,
      canRejectDelete: isAdmin && active && !!row.deleteRequested,
      canApproveRestore: isAdmin && !active && !!row.restoreRequested,
      canRejectRestore: isAdmin && !active && !!row.restoreRequested,
    }
  }

  function renderInspectorBody(drone: Drone) {
    const actions = getRowActions(drone)
    const ownerName = drone.owner?.companyName || drone.owner?.fullName || 'Chưa rõ chủ sở hữu'
    const estimatedMah = Math.max(2200, Math.round((drone.maxFlightTime * 85) / 100) * 100)

    return (
      <div className="flex flex-col gap-5">
        {/* 4-stat spec grid */}
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-lg border bg-muted/30 p-3.5">
            <span className="text-sm text-muted-foreground">Thời gian bay tối đa</span>
            <p className="mt-1.5 text-lg font-semibold tabular-nums">
              {drone.maxFlightTime} phút
            </p>
          </div>
          <div className="rounded-lg border bg-muted/30 p-3.5">
            <span className="text-sm text-muted-foreground">Tốc độ tối đa</span>
            <p className="mt-1.5 text-lg font-semibold tabular-nums">
              {drone.maxSpeed} m/s
            </p>
          </div>
          <div className="rounded-lg border bg-muted/30 p-3.5">
            <span className="text-sm text-muted-foreground">Thông số pin</span>
            <p className="mt-1.5 text-lg font-semibold tabular-nums">
              ~{estimatedMah.toLocaleString('en-US')} mAh
            </p>
          </div>
          <div className="rounded-lg border bg-muted/30 p-3.5">
            <span className="text-sm text-muted-foreground">Tình trạng</span>
            <p className="mt-1.5 flex items-center gap-2 text-base font-semibold">
              <span
                className={cn(
                  'size-2.5 shrink-0 rounded-full',
                  actions.active ? 'bg-emerald-500' : 'bg-muted-foreground/50',
                )}
              />
              <span>{actions.active ? 'Đang hoạt động' : 'Đã xóa mềm'}</span>
            </p>
          </div>
        </div>

        {/* Context alerts for pending requests or rejected/revoked */}
        {drone.deleteRequested && (
          <Alert variant="destructive">
            <AlertTriangle />
            <AlertTitle>Đang yêu cầu xóa phương tiện</AlertTitle>
            <AlertDescription>
              {drone.deleteRequestReason || 'Chờ quản trị viên xác nhận xóa mềm.'}
            </AlertDescription>
          </Alert>
        )}

        {drone.restoreRequested && (
          <Alert>
            <RotateCcw />
            <AlertTitle>Đang yêu cầu khôi phục</AlertTitle>
            <AlertDescription>
              {drone.restoreRequestReason || 'Chờ quản trị viên xác nhận khôi phục.'}
            </AlertDescription>
          </Alert>
        )}

        {(actions.reg === 'REJECTED' || actions.reg === 'REVOKED') && (
          <Alert variant="destructive">
            <Ban />
            <AlertTitle>
              {actions.reg === 'REJECTED' ? 'Định danh bị từ chối' : 'Mã UVIN đã bị thu hồi'}
            </AlertTitle>
            <AlertDescription>
              {drone.reviewNote || 'Liên hệ cơ quan quản lý để biết thêm chi tiết.'}
            </AlertDescription>
          </Alert>
        )}

        <Separator />

        {/* Structured key-value metadata */}
        <div className="flex flex-col gap-3.5 text-sm">
          <div className="flex items-start justify-between gap-3">
            <span className="text-sm text-muted-foreground">Thiết bị</span>
            <div className="text-right">
              <p className="text-base font-medium">{drone.model}</p>
              <p className="text-sm text-muted-foreground">
                {DRONE_TYPE_LABELS[drone.droneType] || 'Chưa khai báo loại'}
              </p>
            </div>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm text-muted-foreground">Chủ sở hữu</span>
            <span className="text-right text-base font-medium">{ownerName}</span>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm text-muted-foreground">Ghi chú xét duyệt</span>
            <span className="rounded-md bg-muted/30 px-3 py-2.5 text-sm text-foreground">
              {drone.reviewNote || 'Chưa có ghi chú xét duyệt.'}
            </span>
          </div>
        </div>
      </div>
    )
  }

  function renderInspectorActions(drone: Drone) {
    const a = getRowActions(drone)
    const hasAny =
      a.canApproveUvin ||
      a.canRejectUvin ||
      a.canRevokeUvin ||
      a.canApproveDelete ||
      a.canRejectDelete ||
      a.canApproveRestore ||
      a.canRejectRestore ||
      a.canEdit ||
      a.canRequestDelete ||
      a.canCancelDelete ||
      a.canRequestRestore ||
      a.canCancelRestore

    if (!hasAny) return null

    return (
      <div className="flex flex-wrap gap-2">
        {a.canApproveUvin && (
          <Button size="sm" onClick={() => handleReview(drone, 'APPROVED')}>
            <Check data-icon="inline-start" />
            Duyệt & cấp UVIN
          </Button>
        )}
        {a.canRejectUvin && (
          <Button
            size="sm"
            variant="destructive"
            onClick={() => handleReview(drone, 'REJECTED')}
          >
            <X data-icon="inline-start" />
            Từ chối
          </Button>
        )}
        {a.canRevokeUvin && (
          <Button
            size="sm"
            variant="destructive"
            onClick={() => handleReview(drone, 'REVOKED')}
          >
            <Ban data-icon="inline-start" />
            Thu hồi UVIN
          </Button>
        )}
        {a.canApproveDelete && (
          <Button
            size="sm"
            variant="destructive"
            onClick={() =>
              confirmAction(
                'Duyệt xóa UAV',
                `Xác nhận xóa mềm UAV ${drone.serialNumber}?`,
                'DELETE',
                `/drones/${drone.id}`,
                'Đã xóa mềm phương tiện.',
                true,
              )
            }
          >
            <Check data-icon="inline-start" />
            Duyệt xóa
          </Button>
        )}
        {a.canRejectDelete && (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              confirmAction(
                'Từ chối yêu cầu xóa',
                `Từ chối yêu cầu xóa UAV ${drone.serialNumber}?`,
                'PUT',
                `/drones/${drone.id}/reject-delete`,
                'Đã từ chối yêu cầu xóa.',
              )
            }
          >
            <X data-icon="inline-start" />
            Từ chối xóa
          </Button>
        )}
        {a.canApproveRestore && (
          <Button
            size="sm"
            onClick={() =>
              confirmAction(
                'Duyệt khôi phục UAV',
                `Khôi phục UAV ${drone.serialNumber}?`,
                'PUT',
                `/drones/${drone.id}/restore`,
                'Đã khôi phục phương tiện.',
              )
            }
          >
            <Check data-icon="inline-start" />
            Duyệt khôi phục
          </Button>
        )}
        {a.canRejectRestore && (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              confirmAction(
                'Từ chối khôi phục',
                `Từ chối yêu cầu khôi phục UAV ${drone.serialNumber}?`,
                'PUT',
                `/drones/${drone.id}/reject-restore`,
                'Đã từ chối yêu cầu khôi phục.',
              )
            }
          >
            <X data-icon="inline-start" />
            Từ chối khôi phục
          </Button>
        )}
        {a.canEdit && (
          <Button size="sm" variant="outline" onClick={() => openEdit(drone)}>
            <Pencil data-icon="inline-start" />
            Chỉnh sửa
          </Button>
        )}
        {a.canRequestDelete && (
          <Button
            size="sm"
            variant="destructive"
            onClick={() =>
              promptReason(
                `Yêu cầu xóa UAV ${drone.serialNumber}`,
                `/drones/${drone.id}/request-delete`,
                'Đã gửi yêu cầu xóa tới Admin.',
                true,
              )
            }
          >
            <Trash2 data-icon="inline-start" />
            Yêu cầu xóa
          </Button>
        )}
        {a.canCancelDelete && (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              confirmAction(
                'Hủy yêu cầu xóa',
                `Hủy yêu cầu xóa UAV ${drone.serialNumber}?`,
                'DELETE',
                `/drones/${drone.id}/request-delete`,
                'Đã hủy yêu cầu xóa.',
              )
            }
          >
            <X data-icon="inline-start" />
            Hủy yêu cầu xóa
          </Button>
        )}
        {a.canRequestRestore && (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              promptReason(
                `Yêu cầu khôi phục UAV ${drone.serialNumber}`,
                `/drones/${drone.id}/request-restore`,
                'Đã gửi yêu cầu khôi phục tới Admin.',
              )
            }
          >
            <RotateCcw data-icon="inline-start" />
            Yêu cầu khôi phục
          </Button>
        )}
        {a.canCancelRestore && (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              confirmAction(
                'Hủy yêu cầu khôi phục',
                `Hủy yêu cầu khôi phục UAV ${drone.serialNumber}?`,
                'DELETE',
                `/drones/${drone.id}/request-restore`,
                'Đã hủy yêu cầu khôi phục.',
              )
            }
          >
            <X data-icon="inline-start" />
            Hủy yêu cầu khôi phục
          </Button>
        )}
      </div>
    )
  }

  const hasActiveFilters =
    regFilter !== 'ALL' || isActive !== 'true' || sort !== 'created_at,desc' || size !== '10' || searchTerm !== ''

  const showDesktopInspector = selectedDrone !== null && !inspectorDismissed

  return (
    <div
      className={cn(
        'grid min-w-0 grid-cols-1 items-stretch gap-4',
        showDesktopInspector && 'xl:grid-cols-[minmax(0,1fr)_360px] 2xl:grid-cols-[minmax(0,1fr)_400px]',
      )}
    >
      {/* Left Master Table Card */}
      <Card className="flex h-full min-w-0 flex-col">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-1">
            <CardTitle className="text-base">Danh sách phương tiện UAV</CardTitle>
            <CardDescription className="tabular-nums">
              {loading ? 'Đang tải...' : `${totalElements} phương tiện được tìm thấy`}
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <IconAction label="Làm mới" variant="outline" onClick={() => void load()}>
              <RefreshCw />
            </IconAction>
            {isOperator && (
              <IconAction label="Đăng ký phương tiện" variant="default" onClick={openCreate}>
                <Plus />
              </IconAction>
            )}
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          {/* Inline Toolbar */}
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
              <SelectTrigger className="w-full sm:w-44">
                <SelectValue>{REG_FILTER_LABELS[regFilter] ?? regFilter}</SelectValue>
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

            <Select
              value={isActive}
              onValueChange={(v) => {
                if (v) {
                  setIsActive(v)
                  setPage(0)
                }
              }}
            >
              <SelectTrigger className="w-full sm:w-36">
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
              <SelectTrigger className="w-full sm:w-36">
                <SelectValue>{SORT_LABELS[sort] ?? sort}</SelectValue>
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
              <SelectTrigger className="w-24">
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

            <Button
              type="button"
              variant="secondary"
              size="icon"
              aria-label="Tìm kiếm"
              onClick={() => {
                setPage(0)
                setSearchTerm(keyword)
              }}
            >
              <Search />
            </Button>

            {hasActiveFilters && (
              <Button type="button" variant="ghost" size="sm" onClick={resetFilters}>
                Đặt lại
              </Button>
            )}
          </div>

          {/* Table */}
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Số sê-ri</TableHead>
                  <TableHead>Phương tiện</TableHead>
                  <TableHead className="hidden md:table-cell">Chủ sở hữu</TableHead>
                  <TableHead className="hidden sm:table-cell">Thông số</TableHead>
                  <TableHead className="text-right">Thao tác</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  Array.from({ length: 4 }).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell colSpan={5}>
                        <Skeleton className="h-10 w-full" />
                      </TableCell>
                    </TableRow>
                  ))
                ) : rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5}>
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
                    const a = getRowActions(row)
                    const isSelected = selectedDrone?.id === row.id && !inspectorDismissed
                    const hasDropdownActions =
                      a.canApproveUvin ||
                      a.canRejectUvin ||
                      a.canRevokeUvin ||
                      a.canApproveDelete ||
                      a.canRejectDelete ||
                      a.canApproveRestore ||
                      a.canRejectRestore ||
                      a.canRequestDelete ||
                      a.canCancelDelete ||
                      a.canRequestRestore ||
                      a.canCancelRestore

                    return (
                      <TableRow
                        key={row.id}
                        data-state={isSelected ? 'selected' : undefined}
                        className={cn(
                          'cursor-pointer transition-colors',
                          isSelected && 'bg-accent/50',
                        )}
                        onClick={() => {
                          const isNarrow = window.innerWidth < 1280
                          handleSelectRow(row, isNarrow)
                        }}
                      >
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">{row.serialNumber}</span>
                            <StatusBadge
                              status={a.reg}
                              label={DRONE_REG_LABELS[a.reg] || a.reg}
                            />
                            {row.deleteRequested && (
                              <Badge variant="outline" className="w-fit border-amber-500/30 text-amber-600 dark:text-amber-400">
                                Yêu cầu xóa
                              </Badge>
                            )}
                            {row.restoreRequested && (
                              <Badge variant="outline" className="w-fit border-amber-500/30 text-amber-600 dark:text-amber-400">
                                Yêu cầu khôi phục
                              </Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          <span className="font-medium">{row.model}</span>
                        </TableCell>
                        <TableCell className="hidden md:table-cell">
                          <span className="text-sm">
                            {row.owner?.companyName || row.owner?.fullName || '—'}
                          </span>
                        </TableCell>
                        <TableCell className="hidden tabular-nums text-sm sm:table-cell">
                          {row.maxFlightTime} phút · {row.maxSpeed} m/s
                        </TableCell>
                        <TableCell onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-1">
                            <IconAction
                              label="Xem chi tiết"
                              onClick={() => {
                                const isNarrow = window.innerWidth < 1280
                                handleSelectRow(row, isNarrow)
                              }}
                            >
                              <Eye />
                            </IconAction>
                            {a.canEdit && (
                              <IconAction label="Chỉnh sửa" onClick={() => openEdit(row)}>
                                <Pencil />
                              </IconAction>
                            )}
                            {hasDropdownActions && (
                              <DropdownMenu>
                                <DropdownMenuTrigger
                                  render={
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon-sm"
                                      aria-label="Thao tác khác"
                                    />
                                  }
                                >
                                  <MoreHorizontal />
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuLabel>Nghiệp vụ UAV</DropdownMenuLabel>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuGroup>
                                    {a.canApproveUvin && (
                                      <DropdownMenuItem
                                        onClick={() => handleReview(row, 'APPROVED')}
                                      >
                                        <Check />
                                        Duyệt & cấp UVIN
                                      </DropdownMenuItem>
                                    )}
                                    {a.canRejectUvin && (
                                      <DropdownMenuItem
                                        variant="destructive"
                                        onClick={() => handleReview(row, 'REJECTED')}
                                      >
                                        <X />
                                        Từ chối định danh
                                      </DropdownMenuItem>
                                    )}
                                    {a.canRevokeUvin && (
                                      <DropdownMenuItem
                                        variant="destructive"
                                        onClick={() => handleReview(row, 'REVOKED')}
                                      >
                                        <Ban />
                                        Thu hồi mã UVIN
                                      </DropdownMenuItem>
                                    )}
                                    {a.canApproveDelete && (
                                      <DropdownMenuItem
                                        variant="destructive"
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
                                        Duyệt xóa
                                      </DropdownMenuItem>
                                    )}
                                    {a.canRejectDelete && (
                                      <DropdownMenuItem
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
                                        Từ chối xóa
                                      </DropdownMenuItem>
                                    )}
                                    {a.canApproveRestore && (
                                      <DropdownMenuItem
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
                                        Duyệt khôi phục
                                      </DropdownMenuItem>
                                    )}
                                    {a.canRejectRestore && (
                                      <DropdownMenuItem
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
                                        Từ chối khôi phục
                                      </DropdownMenuItem>
                                    )}
                                    {a.canRequestDelete && (
                                      <DropdownMenuItem
                                        variant="destructive"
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
                                        Yêu cầu xóa
                                      </DropdownMenuItem>
                                    )}
                                    {a.canCancelDelete && (
                                      <DropdownMenuItem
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
                                        Hủy yêu cầu xóa
                                      </DropdownMenuItem>
                                    )}
                                    {a.canRequestRestore && (
                                      <DropdownMenuItem
                                        onClick={() =>
                                          promptReason(
                                            `Yêu cầu khôi phục UAV ${row.serialNumber}`,
                                            `/drones/${row.id}/request-restore`,
                                            'Đã gửi yêu cầu khôi phục tới Admin.',
                                          )
                                        }
                                      >
                                        <RotateCcw />
                                        Yêu cầu khôi phục
                                      </DropdownMenuItem>
                                    )}
                                    {a.canCancelRestore && (
                                      <DropdownMenuItem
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
                                        Hủy yêu cầu khôi phục
                                      </DropdownMenuItem>
                                    )}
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
      </Card>

      {/* Desktop Right Inspector Panel */}
      {showDesktopInspector && selectedDrone && (
        <Card className="hidden h-full xl:flex xl:flex-col">
          <CardHeader className="flex flex-row items-start justify-between gap-2">
            <div className="flex min-w-0 flex-col gap-1.5">
              <span className="text-sm font-medium text-muted-foreground">
                Chi tiết phương tiện
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="truncate text-xl">{selectedDrone.serialNumber}</CardTitle>
                <StatusBadge
                  status={selectedDrone.registrationStatus || 'PENDING'}
                  label={
                    DRONE_REG_LABELS[selectedDrone.registrationStatus || 'PENDING'] ||
                    selectedDrone.registrationStatus ||
                    'PENDING'
                  }
                />
              </div>
              <span className="font-mono text-sm text-muted-foreground">
                {selectedDrone.uvin || 'Chưa cấp mã UVIN'}
              </span>
            </div>
            <IconAction
              label="Đóng chi tiết"
              onClick={() => setInspectorDismissed(true)}
            >
              <X />
            </IconAction>
          </CardHeader>

          <CardContent className="flex-1">{renderInspectorBody(selectedDrone)}</CardContent>

          {renderInspectorActions(selectedDrone) && (
            <CardFooter className="border-t pt-4">
              {renderInspectorActions(selectedDrone)}
            </CardFooter>
          )}
        </Card>
      )}

      {/* Mobile / Narrow-Desktop Inspector Sheet */}
      <Sheet open={mobileSheetOpen} onOpenChange={setMobileSheetOpen}>
        <SheetContent side="right" className="w-full sm:max-w-md overflow-y-auto">
          {selectedDrone && (
            <div className="flex flex-col gap-5">
              <SheetHeader className="text-left">
                <SheetDescription>Chi tiết phương tiện</SheetDescription>
                <div className="flex flex-wrap items-center gap-2">
                  <SheetTitle>{selectedDrone.serialNumber}</SheetTitle>
                  <StatusBadge
                    status={selectedDrone.registrationStatus || 'PENDING'}
                    label={
                      DRONE_REG_LABELS[selectedDrone.registrationStatus || 'PENDING'] ||
                      selectedDrone.registrationStatus ||
                      'PENDING'
                    }
                  />
                </div>
              </SheetHeader>
              {renderInspectorBody(selectedDrone)}
              {renderInspectorActions(selectedDrone) && (
                <>
                  <Separator />
                  {renderInspectorActions(selectedDrone)}
                </>
              )}
            </div>
          )}
        </SheetContent>
      </Sheet>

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
    </div>
  )
}
