import * as React from 'react'
import { Pencil, Plus, RefreshCw, RotateCcw, Search, Sparkles, Trash2 } from 'lucide-react'
import { ACTIVE_FILTER_LABELS, api, SORT_FILTER_LABELS } from '@/lib/api'
import type { PageResponse, SafetyConfig, UserAccount } from '@/types/utm'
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

interface SafetyPageProps {
  me: UserAccount
  onDataChanged?: () => void
}

const EMPTY_FORM = {
  id: '',
  code: '',
  name: '',
  horizontalSeparationM: '',
  verticalSeparationM: '',
  timeBufferSec: '',
  maxAllowedAltitudeM: '',
  autoApproveMaxAltitudeM: '',
  allowAutoApproveGreenZone: 'true',
  requireCertForRestricted: 'true',
  description: '',
}

export function SafetyPage({ me, onDataChanged }: SafetyPageProps) {
  const isManager = me.role === 'MANAGER'

  const [rows, setRows] = React.useState<SafetyConfig[]>([])
  const [selectedRuleId, setSelectedRuleId] = React.useState<string | null>(null)
  const [page, setPage] = React.useState(0)
  const size = '10'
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

  const load = React.useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ page: String(page), size, sort, isActive })
      if (searchTerm.trim()) params.set('keyword', searchTerm.trim())
      const res = await api<PageResponse<SafetyConfig>>(`/safety-configs?${params}`)
      setRows(res.content)
      setTotalPages(res.totalPages)
      setTotalElements(res.totalElements)
    } catch (err) {
      toast.add({
        title: 'Không tải được cấu hình ngưỡng an toàn',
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

  function openEdit(row: SafetyConfig) {
    setForm({
      id: row.id,
      code: row.code || '',
      name: row.name || '',
      horizontalSeparationM: String(row.horizontalSeparationM ?? ''),
      verticalSeparationM: String(row.verticalSeparationM ?? ''),
      timeBufferSec: String(row.timeBufferSec ?? ''),
      maxAllowedAltitudeM: String(row.maxAllowedAltitudeM ?? ''),
      autoApproveMaxAltitudeM: String(row.autoApproveMaxAltitudeM ?? ''),
      allowAutoApproveGreenZone: String(Boolean(row.allowAutoApproveGreenZone)),
      requireCertForRestricted: String(Boolean(row.requireCertForRestricted)),
      description: row.description || '',
    })
    setFormOpen(true)
  }

  function fillPreset() {
    setForm((p) => ({
      ...p,
      code: p.code || 'URBAN-STD-' + String(Date.now()).slice(-4),
      name: p.name || 'Ngưỡng an toàn tiêu chuẩn đô thị',
      horizontalSeparationM: '50',
      verticalSeparationM: '20',
      timeBufferSec: '60',
      maxAllowedAltitudeM: '120',
      autoApproveMaxAltitudeM: '50',
      allowAutoApproveGreenZone: 'true',
      requireCertForRestricted: 'true',
      description:
        p.description ||
        'Khoảng cách tách biệt tối thiểu 50m ngang / 20m dọc; trần bay tối đa 120m AGL; auto-approve vùng xanh <= 50m.',
    }))
    toast.add({ title: 'Đã nạp thông số ngưỡng an toàn chuẩn.', type: 'info' })
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      await api(form.id ? `/safety-configs/${form.id}` : '/safety-configs', form.id ? 'PUT' : 'POST', {
        code: form.code.trim(),
        name: form.name.trim(),
        horizontalSeparationM: Number(form.horizontalSeparationM),
        verticalSeparationM: Number(form.verticalSeparationM),
        timeBufferSec: Number(form.timeBufferSec),
        maxAllowedAltitudeM: Number(form.maxAllowedAltitudeM),
        autoApproveMaxAltitudeM: Number(form.autoApproveMaxAltitudeM),
        allowAutoApproveGreenZone: form.allowAutoApproveGreenZone === 'true',
        requireCertForRestricted: form.requireCertForRestricted === 'true',
        description: form.description.trim(),
      })
      setFormOpen(false)
      toast.add({ title: 'Đã lưu cấu hình ngưỡng an toàn.', type: 'success' })
      await load()
      onDataChanged?.()
    } catch (err) {
      toast.add({
        title: 'Lưu ngưỡng an toàn thất bại',
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      })
    } finally {
      setSaving(false)
    }
  }

  const selectedRule = rows.find((row) => row.id === selectedRuleId) ?? rows[0]

  return (
    <div className="flex flex-col gap-4">
    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
    <Card>
      <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle className="text-base">Tham số tách biệt &amp; Ngưỡng an toàn</CardTitle>
        <div className="flex items-center gap-1.5">
          <IconAction label="Làm mới" variant="outline" onClick={() => void load()}>
            <RefreshCw />
          </IconAction>
          {isManager && (
            <IconAction label="Thêm quy tắc an toàn" variant="default" onClick={openCreate}>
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
              placeholder="Tìm mã hoặc tên cấu hình..."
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
                <TableHead>Mã / Tên cấu hình</TableHead>
                <TableHead>Tham số tách biệt</TableHead>
                <TableHead>Trần bay &amp; Quy tắc</TableHead>
                <TableHead className="text-right">Thao tác</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                Array.from({ length: 3 }).map((_, i) => (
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
                      title="Chưa có cấu hình ngưỡng an toàn"
                      description="Thêm bộ ngưỡng an toàn mới hoặc điều chỉnh bộ lọc."
                      actionLabel={isManager ? 'Thêm bộ ngưỡng' : undefined}
                      onAction={isManager ? openCreate : undefined}
                    />
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((row) => {
                  const active = row.isActive && !row.deletedAt
                  return (
                    <TableRow key={row.id} tabIndex={0} aria-selected={selectedRule?.id === row.id} onClick={() => setSelectedRuleId(row.id)} onKeyDown={(event) => event.key === 'Enter' && setSelectedRuleId(row.id)} className="cursor-pointer">
                      <TableCell>
                        <span className="font-medium">{row.name}</span>
                      </TableCell>
                      <TableCell className="tabular-nums text-sm">
                        <div className="flex flex-col gap-0.5">
                          <span>Ngang: {row.horizontalSeparationM} m</span>
                          <span className="text-xs text-muted-foreground">
                            Dọc: {row.verticalSeparationM} m · Đệm: {row.timeBufferSec} s
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-1">
                          <span className="text-sm font-medium tabular-nums">
                            Trần tối đa: {row.maxAllowedAltitudeM} m AGL
                          </span>
                          <StatusBadge
                            status={row.allowAutoApproveGreenZone ? 'APPROVED' : 'PENDING'}
                            label={
                              row.allowAutoApproveGreenZone
                                ? `Tự động duyệt ≤ ${row.autoApproveMaxAltitudeM} m`
                                : 'Duyệt thủ công toàn bộ'
                            }
                            className="w-fit"
                          />
                        </div>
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
                                    title: 'Xóa mềm cấu hình',
                                    description: `Xác nhận xóa mềm cấu hình ${row.code}?`,
                                    destructive: true,
                                    action: async () => {
                                      await api(`/safety-configs/${row.id}`, 'DELETE')
                                      toast.add({ title: 'Đã xóa mềm cấu hình.', type: 'success' })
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
                                  title: 'Khôi phục cấu hình',
                                  description: `Khôi phục cấu hình ${row.code}?`,
                                  action: async () => {
                                    await api(`/safety-configs/${row.id}/restore`, 'PUT')
                                    toast.add({ title: 'Đã khôi phục cấu hình.', type: 'success' })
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
                {form.id ? 'Cập nhật ngưỡng an toàn' : 'Cấu hình ngưỡng an toàn mới'}
              </DialogTitle>
              <DialogDescription>
                Thiết lập tham số tách biệt và quy tắc tự động duyệt cho hệ thống.
              </DialogDescription>
            </DialogHeader>
            <FieldGroup>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="sf-code">Mã bộ cấu hình</FieldLabel>
                  <Input
                    id="sf-code"
                    maxLength={50}
                    required
                    placeholder="DEFAULT-UTM-STD"
                    value={form.code}
                    onChange={(e) => setForm((p) => ({ ...p, code: e.target.value }))}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="sf-name">Tên bộ ngưỡng an toàn</FieldLabel>
                  <Input
                    id="sf-name"
                    maxLength={150}
                    required
                    placeholder="Ngưỡng tách biệt đô thị Đà Nẵng"
                    value={form.name}
                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field>
                  <FieldLabel htmlFor="sf-h">Tách biệt ngang (m)</FieldLabel>
                  <Input
                    id="sf-h"
                    type="number"
                    step="any"
                    min={1}
                    max={10000}
                    required
                    value={form.horizontalSeparationM}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, horizontalSeparationM: e.target.value }))
                    }
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="sf-v">Tách biệt dọc (m)</FieldLabel>
                  <Input
                    id="sf-v"
                    type="number"
                    step="any"
                    min={1}
                    max={1000}
                    required
                    value={form.verticalSeparationM}
                    onChange={(e) => setForm((p) => ({ ...p, verticalSeparationM: e.target.value }))}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="sf-buf">Thời gian đệm (giây)</FieldLabel>
                  <Input
                    id="sf-buf"
                    type="number"
                    step={1}
                    min={0}
                    max={3600}
                    required
                    value={form.timeBufferSec}
                    onChange={(e) => setForm((p) => ({ ...p, timeBufferSec: e.target.value }))}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="sf-max-alt">Trần độ cao tối đa (m AGL)</FieldLabel>
                  <Input
                    id="sf-max-alt"
                    type="number"
                    step="any"
                    min={1}
                    max={500}
                    required
                    value={form.maxAllowedAltitudeM}
                    onChange={(e) => setForm((p) => ({ ...p, maxAllowedAltitudeM: e.target.value }))}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="sf-auto-alt">Ngưỡng tự động duyệt vùng xanh (m AGL)</FieldLabel>
                  <Input
                    id="sf-auto-alt"
                    type="number"
                    step="any"
                    min={0}
                    max={500}
                    required
                    value={form.autoApproveMaxAltitudeM}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, autoApproveMaxAltitudeM: e.target.value }))
                    }
                  />
                </Field>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel>Tự động duyệt vùng xanh</FieldLabel>
                  <Select
                    value={form.allowAutoApproveGreenZone}
                    onValueChange={(v) =>
                      v && setForm((p) => ({ ...p, allowAutoApproveGreenZone: v }))
                    }
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="true">Bật (Tự động duyệt vùng xanh)</SelectItem>
                        <SelectItem value="false">Tắt (Đẩy toàn bộ về Admin)</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>Chứng chỉ khi bay vùng hạn chế</FieldLabel>
                  <Select
                    value={form.requireCertForRestricted}
                    onValueChange={(v) =>
                      v && setForm((p) => ({ ...p, requireCertForRestricted: v }))
                    }
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="true">Bắt buộc có chứng chỉ hợp lệ</SelectItem>
                        <SelectItem value="false">Không bắt buộc</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
              </div>
              <Field>
                <FieldLabel htmlFor="sf-desc">Mô tả tiêu chuẩn áp dụng</FieldLabel>
                <Input
                  id="sf-desc"
                  maxLength={500}
                  value={form.description}
                  onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                />
              </Field>
              <div className="flex items-center justify-between gap-2">
                <FieldDescription>Nạp ngưỡng chuẩn (50m / 20m / 120m AGL).</FieldDescription>
                <IconAction label="Nạp ngưỡng chuẩn" variant="outline" onClick={fillPreset}>
                  <Sparkles />
                </IconAction>
              </div>
            </FieldGroup>
            <DialogFooter>
              <Button type="button" variant="outline" disabled={saving} onClick={() => setFormOpen(false)}>
                Hủy
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Đang lưu...' : 'Lưu ngưỡng an toàn'}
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
    {selectedRule && <PageInspector
      title={selectedRule.name}
      identity={selectedRule.code}
      status={selectedRule.isActive ? 'Đang bật' : 'Đang tắt'}
      stats={[
        { label: 'Khoảng cách ngang', value: `${selectedRule.horizontalSeparationM} m` },
        { label: 'Khoảng cách dọc', value: `${selectedRule.verticalSeparationM} m` },
        { label: 'Đệm thời gian', value: `${selectedRule.timeBufferSec} s` },
        { label: 'Trần bay', value: `${selectedRule.maxAllowedAltitudeM} m` },
      ]}
      fields={[
        { label: 'Tự động duyệt vùng xanh', value: selectedRule.allowAutoApproveGreenZone ? `Có · ≤ ${selectedRule.autoApproveMaxAltitudeM} m` : 'Không' },
        { label: 'Chứng chỉ vùng hạn chế', value: selectedRule.requireCertForRestricted ? 'Bắt buộc' : 'Không bắt buộc' },
        { label: 'Phạm vi áp dụng', value: 'Theo cấu hình hệ thống' },
        { label: 'Số lần kích hoạt tuần này', value: 'Chưa có dữ liệu' },
        { label: 'Mô tả', value: selectedRule.description || '' },
      ]}
    />}
    </div>
    </div>
  )
}
