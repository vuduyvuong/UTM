import * as React from 'react'
import {
  Ban,
  Check,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { api, CREW_VERIFY_LABELS } from '@/lib/api'
import type { CrewMember, PageResponse, UserAccount } from '@/types/utm'
import { Badge } from '@/components/ui/badge'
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
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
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

interface CrewPageProps {
  me: UserAccount
  onDataChanged?: () => void
}

const EMPTY_FORM = {
  id: '',
  fullName: '',
  phone: '',
  email: '',
  identityNumber: '',
  certificateCode: '',
  certificateType: '',
  certificateExpiry: '',
}

export function CrewPage({ me, onDataChanged }: CrewPageProps) {
  const isAdmin = me.role === 'ADMIN'
  const isManager = me.role === 'MANAGER'
  const isStaff = isAdmin || isManager
  const isBusinessOperator = me.role === 'OPERATOR' && me.accountType === 'BUSINESS'

  const [rows, setRows] = React.useState<CrewMember[]>([])
  const [page, setPage] = React.useState(0)
  const [size, setSize] = React.useState('10')
  const [sort, setSort] = React.useState('created_at,desc')
  const [isActive, setIsActive] = React.useState('true')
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
    fieldLabel: string
    placeholder?: string
    required?: boolean
    destructive?: boolean
    onSubmit: (val: string) => Promise<void>
  }>({ open: false, title: '', fieldLabel: '', onSubmit: async () => {} })

  const load = React.useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({
        page: String(page),
        size,
        sort,
        isActive,
      })
      if (searchTerm.trim()) params.set('keyword', searchTerm.trim())
      const res = await api<PageResponse<CrewMember>>(`/crew?${params}`)
      setRows(res.content)
      setTotalPages(res.totalPages)
      setTotalElements(res.totalElements)
    } catch (err) {
      toast.add({
        title: 'Không tải được danh sách Crew',
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      })
    } finally {
      setLoading(false)
    }
  }, [page, size, sort, isActive, searchTerm])

  React.useEffect(() => {
    void load()
  }, [load])

  function openCreate() {
    setForm(EMPTY_FORM)
    setFormOpen(true)
  }

  function openEdit(row: CrewMember) {
    setForm({
      id: row.id,
      fullName: row.fullName || '',
      phone: row.phone || '',
      email: row.email || '',
      identityNumber: row.identityNumber || '',
      certificateCode: row.certificateCode || '',
      certificateType: row.certificateType || '',
      certificateExpiry: row.certificateExpiry || '',
    })
    setFormOpen(true)
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      const payload: Record<string, string> = {
        fullName: form.fullName.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        identityNumber: form.identityNumber.trim(),
        certificateCode: form.certificateCode.trim(),
      }
      if (form.certificateType) payload.certificateType = form.certificateType
      if (form.certificateExpiry) payload.certificateExpiry = form.certificateExpiry
      await api(form.id ? `/crew/${form.id}` : '/crew', form.id ? 'PUT' : 'POST', payload)
      setFormOpen(false)
      toast.add({ title: 'Đã lưu nhân sự Crew.', type: 'success' })
      await load()
      onDataChanged?.()
    } catch (err) {
      toast.add({
        title: 'Lưu nhân sự thất bại',
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      })
    } finally {
      setSaving(false)
    }
  }

  function handleVerify(row: CrewMember, nextStatus: 'VERIFIED' | 'REJECTED' | 'REVOKED') {
    const titleMap = {
      VERIFIED: `Xác thực chứng chỉ · ${row.fullName}`,
      REJECTED: `Từ chối chứng chỉ · ${row.fullName}`,
      REVOKED: `Thu hồi chứng chỉ · ${row.fullName}`,
    }
    setPromptState({
      open: true,
      title: titleMap[nextStatus],
      fieldLabel: nextStatus === 'VERIFIED' ? 'Ghi chú xác thực (tùy chọn)' : 'Lý do từ chối / thu hồi',
      placeholder: nextStatus === 'VERIFIED' ? 'Ghi chú...' : 'Nhập lý do bắt buộc...',
      required: nextStatus !== 'VERIFIED',
      destructive: nextStatus !== 'VERIFIED',
      onSubmit: async (verificationNote) => {
        try {
          await api(`/crew/${row.id}/verify`, 'PUT', { status: nextStatus, verificationNote })
          toast.add({ title: `Đã cập nhật trạng thái chứng chỉ: ${nextStatus}.`, type: 'success' })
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

  return (
    <Card>
      <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle className="text-base">Danh sách nhân sự điều khiển (Crew)</CardTitle>
        <div className="flex items-center gap-1.5">
          <IconAction label="Làm mới" variant="outline" onClick={() => void load()}>
            <RefreshCw />
          </IconAction>
          {isBusinessOperator && (
            <IconAction label="Thêm nhân sự Crew" variant="default" onClick={openCreate}>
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
              placeholder="Tìm tên phi công, email hoặc mã chứng chỉ..."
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
            value={isActive}
            onValueChange={(v) => {
              if (v) {
                setIsActive(v)
                setPage(0)
              }
            }}
          >
            <SelectTrigger className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="true">Đang hiệu lực</SelectItem>
                <SelectItem value="false">Đã xóa mềm</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>

          <FilterPopover
            activeCount={(sort !== 'created_at,desc' ? 1 : 0) + (size !== '10' ? 1 : 0)}
            onReset={() => {
              setSort('created_at,desc')
              setSize('10')
              setPage(0)
            }}
          >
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

        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Họ tên / Doanh nghiệp</TableHead>
                <TableHead>Liên hệ</TableHead>
                <TableHead>Chứng chỉ cơ bản</TableHead>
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
                      title="Chưa có nhân sự Crew phù hợp"
                      description="Thêm phi công điều khiển UAV hoặc thử điều chỉnh bộ lọc."
                      actionLabel={isBusinessOperator ? 'Thêm nhân sự Crew' : undefined}
                      onAction={isBusinessOperator ? openCreate : undefined}
                    />
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((row) => {
                  const active = row.isActive && !row.deletedAt
                  const vs = row.verificationStatus || 'PENDING'
                  const isOwner = isBusinessOperator && row.operatorId === me.id

                  return (
                    <TableRow key={row.id}>
                      <TableCell>
                        <div className="flex flex-col gap-0.5">
                          <span className="font-medium">{row.fullName}</span>
                          {row.identityNumber && (
                            <span className="text-xs text-muted-foreground">
                              CCCD: {row.identityNumber}
                            </span>
                          )}
                          {isStaff && row.operatorName && (
                            <span className="text-xs text-muted-foreground">
                              Doanh nghiệp: {row.operatorName}
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-0.5 text-sm">
                          <span>{row.phone || '—'}</span>
                          {row.email && (
                            <span className="text-xs text-muted-foreground">{row.email}</span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {row.certificateType && (
                              <Badge variant="secondary">{row.certificateType}</Badge>
                            )}
                            <span className="text-sm font-medium">
                              {row.certificateCode || 'Chưa khai báo mã'}
                            </span>
                            <StatusBadge status={vs} label={CREW_VERIFY_LABELS[vs] || vs} />
                          </div>
                          {row.certificateExpiry && (
                            <span className="text-xs text-muted-foreground">
                              Hết hạn: {row.certificateExpiry}
                            </span>
                          )}
                          {row.verificationNote && (
                            <span className="text-xs text-muted-foreground">
                              Ghi chú: {row.verificationNote}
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
                                    setConfirmState({
                                      open: true,
                                      title: 'Hủy yêu cầu xóa',
                                      description: `Hủy yêu cầu xóa nhân sự ${row.fullName}?`,
                                      action: async () => {
                                        await api(`/crew/${row.id}/request-delete`, 'DELETE')
                                        toast.add({ title: 'Đã hủy yêu cầu xóa.', type: 'success' })
                                        await load()
                                        onDataChanged?.()
                                      },
                                    })
                                  }
                                >
                                  <X />
                                </IconAction>
                              ) : (
                                <IconAction
                                  label="Yêu cầu xóa"
                                  onClick={() =>
                                    setPromptState({
                                      open: true,
                                      title: `Yêu cầu xóa nhân sự ${row.fullName}`,
                                      fieldLabel: 'Lý do (tùy chọn)',
                                      destructive: true,
                                      onSubmit: async (reason) => {
                                        await api(`/crew/${row.id}/request-delete`, 'POST', { reason })
                                        toast.add({ title: 'Đã gửi yêu cầu xóa.', type: 'success' })
                                        await load()
                                        onDataChanged?.()
                                      },
                                    })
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
                                  setConfirmState({
                                    open: true,
                                    title: 'Hủy yêu cầu khôi phục',
                                    description: `Hủy yêu cầu khôi phục ${row.fullName}?`,
                                    action: async () => {
                                      await api(`/crew/${row.id}/request-restore`, 'DELETE')
                                      toast.add({ title: 'Đã hủy yêu cầu khôi phục.', type: 'success' })
                                      await load()
                                      onDataChanged?.()
                                    },
                                  })
                                }
                              >
                                <X />
                              </IconAction>
                            ) : (
                              <IconAction
                                label="Yêu cầu khôi phục"
                                onClick={() =>
                                  setPromptState({
                                    open: true,
                                    title: `Yêu cầu khôi phục ${row.fullName}`,
                                    fieldLabel: 'Lý do (tùy chọn)',
                                    onSubmit: async (reason) => {
                                      await api(`/crew/${row.id}/request-restore`, 'POST', { reason })
                                      toast.add({ title: 'Đã gửi yêu cầu khôi phục.', type: 'success' })
                                      await load()
                                      onDataChanged?.()
                                    },
                                  })
                                }
                              >
                                <RotateCcw />
                              </IconAction>
                            )
                          )}

                          {isManager && active && (
                            <>
                              {vs !== 'VERIFIED' && (
                                <IconAction
                                  label="Xác thực chứng chỉ"
                                  onClick={() => handleVerify(row, 'VERIFIED')}
                                >
                                  <Check />
                                </IconAction>
                              )}
                              {vs === 'PENDING' && (
                                <IconAction
                                  label="Từ chối chứng chỉ"
                                  onClick={() => handleVerify(row, 'REJECTED')}
                                >
                                  <X />
                                </IconAction>
                              )}
                              {vs === 'VERIFIED' && (
                                <IconAction
                                  label="Thu hồi chứng chỉ"
                                  onClick={() => handleVerify(row, 'REVOKED')}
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
                                  setConfirmState({
                                    open: true,
                                    title: 'Duyệt xóa nhân sự Crew',
                                    description: `Xác nhận xóa mềm ${row.fullName}?`,
                                    destructive: true,
                                    action: async () => {
                                      await api(`/crew/${row.id}`, 'DELETE')
                                      toast.add({ title: 'Đã xóa mềm nhân sự Crew.', type: 'success' })
                                      await load()
                                      onDataChanged?.()
                                    },
                                  })
                                }
                              >
                                <Check />
                              </IconAction>
                              <IconAction
                                label="Từ chối xóa"
                                onClick={() =>
                                  setConfirmState({
                                    open: true,
                                    title: 'Từ chối yêu cầu xóa',
                                    description: `Từ chối yêu cầu xóa ${row.fullName}?`,
                                    action: async () => {
                                      await api(`/crew/${row.id}/reject-delete`, 'PUT')
                                      toast.add({ title: 'Đã từ chối yêu cầu xóa.', type: 'success' })
                                      await load()
                                      onDataChanged?.()
                                    },
                                  })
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
                                  setConfirmState({
                                    open: true,
                                    title: 'Duyệt khôi phục Crew',
                                    description: `Khôi phục nhân sự ${row.fullName}?`,
                                    action: async () => {
                                      await api(`/crew/${row.id}/restore`, 'PUT')
                                      toast.add({ title: 'Đã khôi phục nhân sự Crew.', type: 'success' })
                                      await load()
                                      onDataChanged?.()
                                    },
                                  })
                                }
                              >
                                <Check />
                              </IconAction>
                              <IconAction
                                label="Từ chối khôi phục"
                                onClick={() =>
                                  setConfirmState({
                                    open: true,
                                    title: 'Từ chối khôi phục',
                                    description: `Từ chối yêu cầu khôi phục ${row.fullName}?`,
                                    action: async () => {
                                      await api(`/crew/${row.id}/reject-restore`, 'PUT')
                                      toast.add({ title: 'Đã từ chối yêu cầu khôi phục.', type: 'success' })
                                      await load()
                                      onDataChanged?.()
                                    },
                                  })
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

      <Dialog open={formOpen} onOpenChange={(open) => !saving && setFormOpen(open)}>
        <DialogContent className="sm:max-w-lg">
          <form onSubmit={handleSave} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>
                {form.id ? 'Cập nhật nhân sự Crew' : 'Thêm nhân sự Crew'}
              </DialogTitle>
              <DialogDescription>
                Thông tin phi công điều khiển UAV trực thuộc doanh nghiệp.
              </DialogDescription>
            </DialogHeader>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="crew-name">Họ và tên phi công</FieldLabel>
                <Input
                  id="crew-name"
                  maxLength={100}
                  required
                  placeholder="Nguyễn Văn A"
                  value={form.fullName}
                  onChange={(e) => setForm((p) => ({ ...p, fullName: e.target.value }))}
                />
              </Field>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="crew-phone">Số điện thoại</FieldLabel>
                  <Input
                    id="crew-phone"
                    maxLength={20}
                    placeholder="0901234567"
                    value={form.phone}
                    onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="crew-email">Email</FieldLabel>
                  <Input
                    id="crew-email"
                    type="email"
                    maxLength={100}
                    placeholder="pilot@company.vn"
                    value={form.email}
                    onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="crew-cccd">Số CCCD/CMND</FieldLabel>
                  <Input
                    id="crew-cccd"
                    maxLength={50}
                    value={form.identityNumber}
                    onChange={(e) => setForm((p) => ({ ...p, identityNumber: e.target.value }))}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="crew-cert-code">Mã chứng chỉ</FieldLabel>
                  <Input
                    id="crew-cert-code"
                    maxLength={100}
                    placeholder="CERT-BVLOS-2026"
                    value={form.certificateCode}
                    onChange={(e) => setForm((p) => ({ ...p, certificateCode: e.target.value }))}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel>Loại chứng chỉ</FieldLabel>
                  <Select
                    value={form.certificateType || 'NONE'}
                    onValueChange={(v) =>
                      setForm((p) => ({ ...p, certificateType: v === 'NONE' || !v ? '' : v }))
                    }
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="NONE">Không chọn</SelectItem>
                        <SelectItem value="RPIC">RPIC · Bằng lái cơ bản</SelectItem>
                        <SelectItem value="VLOS">VLOS · Trong tầm nhìn</SelectItem>
                        <SelectItem value="BVLOS">BVLOS · Ngoài tầm nhìn</SelectItem>
                        <SelectItem value="NIGHT_OPS">NIGHT_OPS · Bay ban đêm</SelectItem>
                        <SelectItem value="HEAVY_UAV">HEAVY_UAV · Tải trọng lớn</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel htmlFor="crew-expiry">Ngày hết hạn chứng chỉ</FieldLabel>
                  <Input
                    id="crew-expiry"
                    type="date"
                    value={form.certificateExpiry}
                    onChange={(e) => setForm((p) => ({ ...p, certificateExpiry: e.target.value }))}
                  />
                </Field>
              </div>
            </FieldGroup>
            <DialogFooter>
              <Button type="button" variant="outline" disabled={saving} onClick={() => setFormOpen(false)}>
                Hủy
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Đang lưu...' : 'Lưu nhân sự'}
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
        fieldLabel={promptState.fieldLabel}
        placeholder={promptState.placeholder}
        required={promptState.required}
        destructive={promptState.destructive}
        onSubmit={promptState.onSubmit}
      />
    </Card>
  )
}
