import * as React from 'react'
import {
  Ban,
  Check,
  Lock,
  Maximize2,
  Minimize2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Unlock,
  UsersRound,
  X,
} from 'lucide-react'
import { ACTIVE_FILTER_LABELS, allPages, api, avatarInitials, CREW_VERIFY_LABELS, safeAvatarUrl, SORT_FILTER_LABELS } from '@/lib/api'
import type { CrewMember, PageResponse, RoleSummary, UserAccount, UserRow } from '@/types/utm'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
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
import { IconAction } from '@/components/common/IconAction'
import { PromptDialog } from '@/components/common/PromptDialog'
import { StatusBadge } from '@/components/common/StatusBadge'
import { PageInspector } from '@/components/common/PageInspector'

interface UsersPageProps {
  me: UserAccount
}

const EMPTY_FORM = {
  username: '',
  fullName: '',
  email: '',
  phone: '',
  roleId: '',
  password: '',
}

export function UsersPage({ me }: UsersPageProps) {
  const isAdmin = me.role === 'ADMIN'
  const isManager = me.role === 'MANAGER'

  const [rows, setRows] = React.useState<UserRow[]>([])
  const [selectedUserId, setSelectedUserId] = React.useState<string | null>(null)
  const [roles, setRoles] = React.useState<RoleSummary[]>([])
  const [page, setPage] = React.useState(0)
  const size = '10'
  const [sort, setSort] = React.useState('created_at,desc')
  const [isActive, setIsActive] = React.useState('true')
  const [lockedFilter, setLockedFilter] = React.useState('ALL')
  const [keyword, setKeyword] = React.useState('')
  const [searchTerm, setSearchTerm] = React.useState('')
  const [totalPages, setTotalPages] = React.useState(0)
  const [totalElements, setTotalElements] = React.useState(0)
  const [loading, setLoading] = React.useState(true)

  const [formOpen, setFormOpen] = React.useState(false)
  const [form, setForm] = React.useState(EMPTY_FORM)
  const [saving, setSaving] = React.useState(false)

  // Crew Directory Modal
  const [crewOwner, setCrewOwner] = React.useState<UserRow | null>(null)
  const [crewActiveFilter, setCrewActiveFilter] = React.useState('true')
  const [crewItems, setCrewItems] = React.useState<CrewMember[]>([])
  const [crewLoading, setCrewLoading] = React.useState(false)
  const [crewFullscreen, setCrewFullscreen] = React.useState(false)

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
    required?: boolean
    destructive?: boolean
    onSubmit: (val: string) => Promise<void>
  }>({ open: false, title: '', fieldLabel: '', onSubmit: async () => {} })

  React.useEffect(() => {
    if (!isAdmin) return
    allPages<RoleSummary>('/roles')
      .then((list) => {
        setRoles(list)
        if (list.length > 0) {
          setForm((p) => (p.roleId ? p : { ...p, roleId: list[0].id }))
        }
      })
      .catch(() => {})
  }, [isAdmin])

  const load = React.useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ page: String(page), size, sort, isActive })
      if (searchTerm.trim()) params.set('keyword', searchTerm.trim())
      if (lockedFilter !== 'ALL') params.set('isLocked', lockedFilter)
      const res = await api<PageResponse<UserRow>>(`/users?${params}`)
      setRows(res.content)
      setTotalPages(res.totalPages)
      setTotalElements(res.totalElements)
    } catch (err) {
      toast.add({
        title: 'Không tải được danh sách người dùng',
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      })
    } finally {
      setLoading(false)
    }
  }, [page, size, sort, isActive, lockedFilter, searchTerm])

  React.useEffect(() => {
    void load()
  }, [load])

  const loadCrewForUser = React.useCallback(async (ownerId: string, activeVal: string) => {
    setCrewLoading(true)
    try {
      const list = await allPages<CrewMember>(
        `/crew?operatorId=${encodeURIComponent(ownerId)}&isActive=${encodeURIComponent(activeVal)}`,
      )
      setCrewItems(list)
    } catch (err) {
      toast.add({
        title: 'Không tải được danh sách Crew',
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      })
    } finally {
      setCrewLoading(false)
    }
  }, [])

  React.useEffect(() => {
    if (crewOwner) {
      void loadCrewForUser(crewOwner.id, crewActiveFilter)
    }
  }, [crewOwner, crewActiveFilter, loadCrewForUser])

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      await api('/users', 'POST', {
        username: form.username.trim(),
        fullName: form.fullName.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        roleId: form.roleId,
        password: form.password,
      })
      setFormOpen(false)
      setForm({ ...EMPTY_FORM, roleId: roles[0]?.id || '' })
      toast.add({ title: 'Đã tạo người dùng mới.', type: 'success' })
      await load()
    } catch (err) {
      toast.add({
        title: 'Tạo người dùng thất bại',
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      })
    } finally {
      setSaving(false)
    }
  }

  function certificateStatus(member: CrewMember) {
    if (!member.certificateCode && !member.certificateType) {
      return { label: 'Chưa khai báo', tone: 'neutral' as const }
    }
    if (!member.certificateExpiry) return { label: 'Chưa rõ hạn', tone: 'neutral' as const }
    const expiry = new Date(`${member.certificateExpiry}T00:00:00`)
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const daysLeft = Math.round((expiry.getTime() - today.getTime()) / 86400000)
    if (daysLeft < 0) return { label: 'Đã hết hạn', tone: 'danger' as const }
    if (daysLeft <= 30) return { label: 'Sắp hết hạn', tone: 'warning' as const }
    return { label: 'Còn hiệu lực', tone: 'success' as const }
  }

  const selectedUser = rows.find((row) => row.id === selectedUserId) ?? rows[0]

  return (
    <div className="flex flex-col gap-4">
    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
    <Card>
      <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle className="text-base">Danh sách người dùng</CardTitle>
        <div className="flex items-center gap-1.5">
          <IconAction label="Làm mới" variant="outline" onClick={() => void load()}>
            <RefreshCw />
          </IconAction>
          {isAdmin && (
            <IconAction label="Thêm người dùng / Cấp phép" variant="default" onClick={() => setFormOpen(true)}>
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
              placeholder="Tên đăng nhập, họ tên hoặc email..."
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
            value={lockedFilter}
            onValueChange={(v) => {
              if (v) {
                setLockedFilter(v)
                setPage(0)
              }
            }}
          >
            <SelectTrigger className="w-36">
              <SelectValue>
                {lockedFilter === 'ALL'
                  ? 'Tất cả khóa'
                  : lockedFilter === 'true'
                    ? 'Đang khóa'
                    : 'Không khóa'}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="ALL">Tất cả khóa</SelectItem>
                <SelectItem value="true">Đang khóa</SelectItem>
                <SelectItem value="false">Không khóa</SelectItem>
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
                <TableHead>Họ tên / Tổ chức</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Vai trò</TableHead>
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
                      title="Chưa có người dùng phù hợp"
                      description="Thay đổi từ khóa tìm kiếm hoặc bộ lọc."
                    />
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((row) => {
                  const active = row.isActive && !row.deletedAt
                  const isOp = row.role?.code === 'OPERATOR'
                  const avatarSrc = safeAvatarUrl(row.avatarUrl)
                  const name = row.companyName || row.fullName

                  return (
                    <TableRow key={row.id} tabIndex={0} aria-selected={selectedUser?.id === row.id} onClick={() => setSelectedUserId(row.id)} onKeyDown={(event) => event.key === 'Enter' && setSelectedUserId(row.id)} className="cursor-pointer">
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Avatar className="size-8">
                            {avatarSrc && <AvatarImage src={avatarSrc} alt={name} />}
                            <AvatarFallback className="text-xs">{avatarInitials(name)}</AvatarFallback>
                          </Avatar>
                          <span className="font-medium">{name}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <span className="text-sm text-muted-foreground">{row.email}</span>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="w-fit">
                          {row.role?.code}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center justify-end gap-1">
                          {row.accountType === 'BUSINESS' && (
                            <IconAction
                              label="Xem nhân sự Crew"
                              onClick={() => {
                                setCrewActiveFilter('true')
                                setCrewFullscreen(false)
                                setCrewOwner(row)
                              }}
                            >
                              <UsersRound />
                            </IconAction>
                          )}
                          {isAdmin && active && row.id !== me.id && (
                            <>
                              <IconAction
                                label={row.isLocked ? 'Mở khóa tài khoản' : 'Khóa tài khoản'}
                                onClick={() =>
                                  setConfirmState({
                                    open: true,
                                    title: row.isLocked ? 'Mở khóa tài khoản' : 'Khóa tài khoản',
                                    description: `${row.isLocked ? 'Mở khóa' : 'Khóa'} tài khoản ${row.username}?`,
                                    destructive: !row.isLocked,
                                    action: async () => {
                                      await api(
                                        `/users/${row.id}/${row.isLocked ? 'unlock' : 'lock'}`,
                                        'PUT',
                                      )
                                      toast.add({ title: 'Đã cập nhật trạng thái khóa.', type: 'success' })
                                      await load()
                                    },
                                  })
                                }
                              >
                                {row.isLocked ? <Unlock /> : <Lock />}
                              </IconAction>

                              {isOp ? (
                                row.deleteRequested && (
                                  <>
                                    <IconAction
                                      label="Duyệt xóa tài khoản"
                                      onClick={() =>
                                        setConfirmState({
                                          open: true,
                                          title: 'Duyệt xóa tài khoản',
                                          description: `Xác nhận xóa mềm tài khoản ${row.username}?`,
                                          destructive: true,
                                          action: async () => {
                                            await api(`/users/${row.id}`, 'DELETE')
                                            toast.add({ title: 'Đã xóa mềm tài khoản.', type: 'success' })
                                            await load()
                                          },
                                        })
                                      }
                                    >
                                      <Check />
                                    </IconAction>
                                    <IconAction
                                      label="Từ chối yêu cầu xóa"
                                      onClick={() =>
                                        setConfirmState({
                                          open: true,
                                          title: 'Từ chối yêu cầu xóa',
                                          description: `Từ chối yêu cầu xóa của ${row.username}?`,
                                          action: async () => {
                                            await api(`/users/${row.id}/reject-delete`, 'PUT')
                                            toast.add({ title: 'Đã từ chối yêu cầu xóa.', type: 'success' })
                                            await load()
                                          },
                                        })
                                      }
                                    >
                                      <X />
                                    </IconAction>
                                  </>
                                )
                              ) : (
                                <IconAction
                                  label="Xóa mềm tài khoản"
                                  onClick={() =>
                                    setConfirmState({
                                      open: true,
                                      title: 'Xóa mềm tài khoản',
                                      description: `Xác nhận xóa mềm tài khoản ${row.username}?`,
                                      destructive: true,
                                      action: async () => {
                                        await api(`/users/${row.id}`, 'DELETE')
                                        toast.add({ title: 'Đã xóa mềm tài khoản.', type: 'success' })
                                        await load()
                                      },
                                    })
                                  }
                                >
                                  <Trash2 />
                                </IconAction>
                              )}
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

      {/* Create User Dialog */}
      <Dialog open={formOpen} onOpenChange={(open) => !saving && setFormOpen(open)}>
        <DialogContent className="sm:max-w-lg">
          <form onSubmit={handleCreateUser} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Tạo người dùng mới</DialogTitle>
              <DialogDescription>Cấp tài khoản nội bộ hoặc người vận hành.</DialogDescription>
            </DialogHeader>
            <FieldGroup>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="usr-username">Tên đăng nhập</FieldLabel>
                  <Input
                    id="usr-username"
                    pattern="[a-zA-Z0-9_.-]{3,50}"
                    required
                    value={form.username}
                    onChange={(e) => setForm((p) => ({ ...p, username: e.target.value }))}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="usr-fullname">Họ và tên</FieldLabel>
                  <Input
                    id="usr-fullname"
                    maxLength={100}
                    required
                    value={form.fullName}
                    onChange={(e) => setForm((p) => ({ ...p, fullName: e.target.value }))}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="usr-email">Email</FieldLabel>
                  <Input
                    id="usr-email"
                    type="email"
                    maxLength={100}
                    required
                    value={form.email}
                    onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="usr-phone">Điện thoại</FieldLabel>
                  <Input
                    id="usr-phone"
                    pattern="[0-9+ .-]{8,20}"
                    required
                    value={form.phone}
                    onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel>Vai trò</FieldLabel>
                  <Select
                    value={form.roleId}
                    onValueChange={(v) => v && setForm((p) => ({ ...p, roleId: v }))}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue>
                        {roles.find((r) => r.id === form.roleId)?.name ||
                          roles.find((r) => r.id === form.roleId)?.code ||
                          'Chọn vai trò'}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {roles.map((r) => (
                          <SelectItem key={r.id} value={r.id}>
                            {r.name} ({r.code})
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel htmlFor="usr-pass">Mật khẩu</FieldLabel>
                  <Input
                    id="usr-pass"
                    type="password"
                    minLength={8}
                    maxLength={72}
                    required
                    autoComplete="new-password"
                    value={form.password}
                    onChange={(e) => setForm((p) => ({ ...p, password: e.target.value }))}
                  />
                </Field>
              </div>
            </FieldGroup>
            <DialogFooter>
              <Button type="button" variant="outline" disabled={saving} onClick={() => setFormOpen(false)}>
                Hủy
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Đang tạo...' : 'Tạo người dùng'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Crew Directory Modal */}
      <Dialog open={Boolean(crewOwner)} onOpenChange={(open) => !open && setCrewOwner(null)}>
        <DialogContent
          className={
            crewFullscreen
              ? 'h-[96vh] max-w-[96vw] content-start overflow-y-auto sm:max-w-[96vw]'
              : 'max-h-[88vh] max-w-[92vw] content-start overflow-y-auto sm:max-w-4xl'
          }
        >
          <DialogHeader className="flex flex-row items-start justify-between gap-3 pr-8">
            <div className="flex flex-col gap-1">
              <DialogTitle>Nhân sự điều khiển (Crew)</DialogTitle>
              <DialogDescription>
                {crewOwner &&
                  `Doanh nghiệp: ${crewOwner.companyName || crewOwner.fullName} (${crewOwner.taxCode || crewOwner.username})`}
              </DialogDescription>
            </div>
            <div className="flex items-center gap-2">
              <Select
                value={crewActiveFilter}
                onValueChange={(v) => v && setCrewActiveFilter(v)}
              >
                <SelectTrigger className="w-40">
                  <SelectValue>
                    {crewActiveFilter === 'true' ? 'Đang hoạt động' : 'Đã xóa mềm'}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="true">Đang hoạt động</SelectItem>
                    <SelectItem value="false">Đã xóa mềm</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
              <IconAction
                label={crewFullscreen ? 'Thu nhỏ' : 'Toàn màn hình'}
                variant="outline"
                onClick={() => setCrewFullscreen((p) => !p)}
              >
                {crewFullscreen ? <Minimize2 /> : <Maximize2 />}
              </IconAction>
            </div>
          </DialogHeader>

          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-lg border p-3">
              <div className="text-xs text-muted-foreground">Tổng nhân sự</div>
              <div className="text-xl font-semibold tabular-nums">{crewItems.length}</div>
            </div>
            <div className="rounded-lg border p-3">
              <div className="text-xs text-muted-foreground">Đã khai báo chứng chỉ</div>
              <div className="text-xl font-semibold tabular-nums">
                {crewItems.filter((m) => m.certificateCode || m.certificateType).length}
              </div>
            </div>
            <div className="rounded-lg border p-3">
              <div className="text-xs text-muted-foreground">Cần rà soát</div>
              <div className="text-xl font-semibold tabular-nums">
                {
                  crewItems.filter((m) =>
                    ['neutral', 'danger', 'warning'].includes(certificateStatus(m).tone) &&
                    certificateStatus(m).label !== 'Chưa rõ hạn',
                  ).length
                }
              </div>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Phi công</TableHead>
                  <TableHead>Liên hệ</TableHead>
                  <TableHead>Chứng chỉ</TableHead>
                  <TableHead>Tình trạng &amp; Xác thực</TableHead>
                  {(isManager || isAdmin) && <TableHead className="text-right">Thao tác</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {crewLoading ? (
                  <TableRow>
                    <TableCell colSpan={5}>
                      <Skeleton className="h-12 w-full" />
                    </TableCell>
                  </TableRow>
                ) : crewItems.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="h-20 text-center text-muted-foreground">
                      Chưa có nhân sự Crew trong phạm vi này.
                    </TableCell>
                  </TableRow>
                ) : (
                  crewItems.map((m) => {
                    const cs = certificateStatus(m)
                    const vs = m.verificationStatus || 'PENDING'
                    const active = m.isActive && !m.deletedAt

                    return (
                      <TableRow key={m.id}>
                        <TableCell>
                          <div className="flex flex-col">
                            <span className="font-medium">{m.fullName}</span>
                            <span className="text-xs text-muted-foreground">
                              {m.identityNumber ? `CCCD: ${m.identityNumber}` : 'Chưa khai báo số giấy tờ'}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="text-xs">
                          <div>{m.phone || '—'}</div>
                          <div className="text-muted-foreground">{m.email || '—'}</div>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col gap-0.5 text-xs">
                            <div className="flex items-center gap-1">
                              {m.certificateType && <Badge variant="secondary">{m.certificateType}</Badge>}
                              <span className="font-medium">{m.certificateCode || 'Chưa có mã'}</span>
                            </div>
                            <span className="text-muted-foreground">
                              {m.certificateExpiry ? `Hết hạn: ${m.certificateExpiry}` : 'Chưa khai báo hạn'}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col gap-1">
                            <div className="flex flex-wrap gap-1">
                              <StatusBadge tone={cs.tone} label={cs.label} />
                              <StatusBadge status={vs} label={CREW_VERIFY_LABELS[vs] || vs} />
                            </div>
                            {m.verificationNote && (
                              <span className="text-xs text-muted-foreground">
                                Ghi chú: {m.verificationNote}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        {(isManager || isAdmin) && (
                          <TableCell>
                            <div className="flex items-center justify-end gap-1">
                              {isManager && active && (
                                <>
                                  {vs !== 'VERIFIED' && (
                                    <IconAction
                                      label="Xác thực"
                                      onClick={() =>
                                        setPromptState({
                                          open: true,
                                          title: `Xác thực · ${m.fullName}`,
                                          fieldLabel: 'Ghi chú xác thực (tùy chọn)',
                                          onSubmit: async (note) => {
                                            await api(`/crew/${m.id}/verify`, 'PUT', {
                                              status: 'VERIFIED',
                                              verificationNote: note,
                                            })
                                            toast.add({ title: 'Đã xác thực chứng chỉ.', type: 'success' })
                                            if (crewOwner) await loadCrewForUser(crewOwner.id, crewActiveFilter)
                                          },
                                        })
                                      }
                                    >
                                      <Check />
                                    </IconAction>
                                  )}
                                  {vs === 'PENDING' && (
                                    <IconAction
                                      label="Từ chối"
                                      onClick={() =>
                                        setPromptState({
                                          open: true,
                                          title: `Từ chối · ${m.fullName}`,
                                          fieldLabel: 'Lý do từ chối',
                                          required: true,
                                          destructive: true,
                                          onSubmit: async (note) => {
                                            await api(`/crew/${m.id}/verify`, 'PUT', {
                                              status: 'REJECTED',
                                              verificationNote: note,
                                            })
                                            toast.add({ title: 'Đã từ chối chứng chỉ.', type: 'success' })
                                            if (crewOwner) await loadCrewForUser(crewOwner.id, crewActiveFilter)
                                          },
                                        })
                                      }
                                    >
                                      <X />
                                    </IconAction>
                                  )}
                                  {vs === 'VERIFIED' && (
                                    <IconAction
                                      label="Thu hồi"
                                      onClick={() =>
                                        setPromptState({
                                          open: true,
                                          title: `Thu hồi · ${m.fullName}`,
                                          fieldLabel: 'Lý do thu hồi',
                                          required: true,
                                          destructive: true,
                                          onSubmit: async (note) => {
                                            await api(`/crew/${m.id}/verify`, 'PUT', {
                                              status: 'REVOKED',
                                              verificationNote: note,
                                            })
                                            toast.add({ title: 'Đã thu hồi chứng chỉ.', type: 'success' })
                                            if (crewOwner) await loadCrewForUser(crewOwner.id, crewActiveFilter)
                                          },
                                        })
                                      }
                                    >
                                      <Ban />
                                    </IconAction>
                                  )}
                                </>
                              )}
                              {isAdmin && active && m.deleteRequested && (
                                <>
                                  <IconAction
                                    label="Duyệt xóa"
                                    onClick={() =>
                                      setConfirmState({
                                        open: true,
                                        title: 'Duyệt xóa Crew',
                                        description: `Xóa mềm nhân sự ${m.fullName}?`,
                                        destructive: true,
                                        action: async () => {
                                          await api(`/crew/${m.id}`, 'DELETE')
                                          toast.add({ title: 'Đã xóa mềm nhân sự.', type: 'success' })
                                          if (crewOwner) await loadCrewForUser(crewOwner.id, crewActiveFilter)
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
                                        title: 'Từ chối xóa Crew',
                                        description: `Từ chối yêu cầu xóa ${m.fullName}?`,
                                        action: async () => {
                                          await api(`/crew/${m.id}/reject-delete`, 'PUT')
                                          toast.add({ title: 'Đã từ chối yêu cầu xóa.', type: 'success' })
                                          if (crewOwner) await loadCrewForUser(crewOwner.id, crewActiveFilter)
                                        },
                                      })
                                    }
                                  >
                                    <X />
                                  </IconAction>
                                </>
                              )}
                              {isAdmin && !active && m.restoreRequested && (
                                <>
                                  <IconAction
                                    label="Duyệt khôi phục"
                                    onClick={() =>
                                      setConfirmState({
                                        open: true,
                                        title: 'Duyệt khôi phục Crew',
                                        description: `Khôi phục nhân sự ${m.fullName}?`,
                                        action: async () => {
                                          await api(`/crew/${m.id}/restore`, 'PUT')
                                          toast.add({ title: 'Đã khôi phục nhân sự.', type: 'success' })
                                          if (crewOwner) await loadCrewForUser(crewOwner.id, crewActiveFilter)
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
                                        description: `Từ chối khôi phục ${m.fullName}?`,
                                        action: async () => {
                                          await api(`/crew/${m.id}/reject-restore`, 'PUT')
                                          toast.add({ title: 'Đã từ chối khôi phục.', type: 'success' })
                                          if (crewOwner) await loadCrewForUser(crewOwner.id, crewActiveFilter)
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
                        )}
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </div>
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
        required={promptState.required}
        destructive={promptState.destructive}
        onSubmit={promptState.onSubmit}
      />
    </Card>
    {selectedUser && <PageInspector
      title={selectedUser.companyName || selectedUser.fullName}
      identity={selectedUser.username}
      status={selectedUser.isLocked ? 'Tạm khóa' : selectedUser.isActive ? 'Đang hoạt động' : 'Ngừng hiệu lực'}
      stats={[
        { label: 'Loại tài khoản', value: selectedUser.accountType === 'BUSINESS' ? 'Tổ chức' : 'Cá nhân' },
        { label: 'Vai trò', value: selectedUser.role?.code || '—' },
        { label: 'Bảo mật', value: selectedUser.isLocked ? 'Đang khóa' : 'Bình thường' },
        { label: 'Yêu cầu xóa', value: selectedUser.deleteRequested ? 'Đang chờ' : 'Không' },
      ]}
      fields={[
        { label: 'Tên đăng nhập', value: selectedUser.username },
        { label: 'Loại tài khoản', value: selectedUser.accountType === 'BUSINESS' ? 'Tổ chức' : 'Cá nhân' },
        { label: 'Vai trò', value: selectedUser.role?.name || selectedUser.role?.code || '' },
        { label: 'Mã số thuế', value: selectedUser.taxCode || '' },
        { label: 'Điện thoại', value: selectedUser.phone || '' },
        { label: 'Email', value: selectedUser.email },
        { label: 'Địa chỉ', value: selectedUser.address || '' },
        { label: 'Lý do yêu cầu xóa', value: selectedUser.deleteRequested ? (selectedUser.deleteRequestReason || 'Đã gửi yêu cầu xóa') : '' },
      ]}
    />}
    </div>
    </div>
  )
}
