import * as React from 'react'
import { Pencil, Plus, RefreshCw, RotateCcw, Trash2 } from 'lucide-react'
import { ACTIVE_FILTER_LABELS, api, SORT_FILTER_LABELS } from '@/lib/api'
import type { PageResponse, RoleSummary } from '@/types/utm'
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

const EMPTY_FORM = { id: '', code: '', name: '', description: '' }

export function RolesPage() {
  const [rows, setRows] = React.useState<RoleSummary[]>([])
  const [page, setPage] = React.useState(0)
  const [size, setSize] = React.useState('10')
  const [sort, setSort] = React.useState('created_at,desc')
  const [isActive, setIsActive] = React.useState('true')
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
      const res = await api<PageResponse<RoleSummary>>(`/roles?${params}`)
      setRows(res.content)
      setTotalPages(res.totalPages)
      setTotalElements(res.totalElements)
    } catch (err) {
      toast.add({
        title: 'Không tải được danh sách vai trò',
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      })
    } finally {
      setLoading(false)
    }
  }, [page, size, sort, isActive])

  React.useEffect(() => {
    void load()
  }, [load])

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      await api(form.id ? `/roles/${form.id}` : '/roles', form.id ? 'PUT' : 'POST', {
        code: form.code.trim(),
        name: form.name.trim(),
        description: form.description.trim(),
      })
      setFormOpen(false)
      toast.add({ title: 'Đã lưu vai trò.', type: 'success' })
      await load()
    } catch (err) {
      toast.add({
        title: 'Lưu vai trò thất bại',
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle className="text-base">Danh mục vai trò</CardTitle>
        <div className="flex items-center gap-1.5">
          <IconAction label="Làm mới" variant="outline" onClick={() => void load()}>
            <RefreshCw />
          </IconAction>
          <IconAction
            label="Thêm vai trò"
            variant="default"
            onClick={() => {
              setForm(EMPTY_FORM)
              setFormOpen(true)
            }}
          >
            <Plus />
          </IconAction>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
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
            <SelectTrigger className="w-36">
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
            <SelectTrigger className="w-28">
              <SelectValue>{size} dòng</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="10">10 dòng</SelectItem>
                <SelectItem value="25">25 dòng</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>

        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Mã vai trò</TableHead>
                <TableHead>Tên vai trò</TableHead>
                <TableHead>Mô tả</TableHead>
                <TableHead>Loại</TableHead>
                <TableHead className="text-right">Thao tác</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                Array.from({ length: 3 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={5}>
                      <Skeleton className="h-10 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              ) : rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5}>
                    <EmptyState title="Chưa có vai trò phù hợp" />
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((row) => {
                  const active = row.isActive && !row.deletedAt
                  return (
                    <TableRow key={row.id}>
                      <TableCell className="font-mono font-medium">{row.code}</TableCell>
                      <TableCell className="font-medium">{row.name}</TableCell>
                      <TableCell className="max-w-md text-sm text-muted-foreground">
                        {row.description || '—'}
                      </TableCell>
                      <TableCell>
                        <Badge variant={row.isSystem ? 'secondary' : 'outline'}>
                          {row.isSystem ? 'Hệ thống' : 'Tùy chỉnh'}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center justify-end gap-1">
                          {active ? (
                            <>
                              <IconAction
                                label="Chỉnh sửa"
                                onClick={() => {
                                  setForm({
                                    id: row.id,
                                    code: row.code,
                                    name: row.name,
                                    description: row.description || '',
                                  })
                                  setFormOpen(true)
                                }}
                              >
                                <Pencil />
                              </IconAction>
                              {!row.isSystem && (
                                <IconAction
                                  label="Xóa mềm"
                                  onClick={() =>
                                    setConfirmState({
                                      open: true,
                                      title: 'Xóa mềm vai trò',
                                      description: `Xác nhận xóa mềm vai trò ${row.code}?`,
                                      destructive: true,
                                      action: async () => {
                                        await api(`/roles/${row.id}`, 'DELETE')
                                        toast.add({ title: 'Đã xóa mềm vai trò.', type: 'success' })
                                        await load()
                                      },
                                    })
                                  }
                                >
                                  <Trash2 />
                                </IconAction>
                              )}
                            </>
                          ) : (
                            <IconAction
                              label="Khôi phục"
                              onClick={() =>
                                setConfirmState({
                                  open: true,
                                  title: 'Khôi phục vai trò',
                                  description: `Khôi phục vai trò ${row.code}?`,
                                  action: async () => {
                                    await api(`/roles/${row.id}/restore`, 'PUT')
                                    toast.add({ title: 'Đã khôi phục vai trò.', type: 'success' })
                                    await load()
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
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleSave} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>{form.id ? 'Cập nhật vai trò' : 'Thêm vai trò'}</DialogTitle>
              <DialogDescription>Khai báo mã vai trò viết hoa và tên hiển thị.</DialogDescription>
            </DialogHeader>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="rl-code">Mã vai trò</FieldLabel>
                <Input
                  id="rl-code"
                  pattern="[A-Z][A-Z0-9_]{0,49}"
                  required
                  placeholder="AUDITOR"
                  value={form.code}
                  onChange={(e) => setForm((p) => ({ ...p, code: e.target.value }))}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="rl-name">Tên hiển thị</FieldLabel>
                <Input
                  id="rl-name"
                  maxLength={100}
                  required
                  value={form.name}
                  onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="rl-desc">Mô tả</FieldLabel>
                <Input
                  id="rl-desc"
                  maxLength={255}
                  value={form.description}
                  onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                />
              </Field>
            </FieldGroup>
            <DialogFooter>
              <Button type="button" variant="outline" disabled={saving} onClick={() => setFormOpen(false)}>
                Hủy
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Đang lưu...' : 'Lưu vai trò'}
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
  )
}
