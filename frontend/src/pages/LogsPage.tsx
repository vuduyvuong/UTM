import * as React from 'react'
import { Download, RefreshCw, Search, Trash2 } from 'lucide-react'
import { api, downloadFile, formatTime } from '@/lib/api'
import type { AuditLog, LogSummary, PageResponse, UserAccount } from '@/types/utm'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldLabel } from '@/components/ui/field'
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

interface LogsPageProps {
  me: UserAccount
  onDataChanged?: () => void
}

export function LogsPage({ me, onDataChanged }: LogsPageProps) {
  const isAdmin = me.role === 'ADMIN'
  const isStaff = isAdmin || me.role === 'MANAGER'

  const [rows, setRows] = React.useState<AuditLog[]>([])
  const [summary, setSummary] = React.useState<LogSummary | null>(null)
  const [page, setPage] = React.useState(0)
  const [size, setSize] = React.useState('10')
  const [sort, setSort] = React.useState('created_at,desc')
  const [isActive, setIsActive] = React.useState('true')
  const [actionType, setActionType] = React.useState('ALL')
  const [keyword, setKeyword] = React.useState('')
  const [searchTerm, setSearchTerm] = React.useState('')
  const [totalPages, setTotalPages] = React.useState(0)
  const [totalElements, setTotalElements] = React.useState(0)
  const [loading, setLoading] = React.useState(true)
  const [clearOpen, setClearOpen] = React.useState(false)

  const load = React.useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ page: String(page), size, sort, isActive })
      if (searchTerm.trim()) params.set('keyword', searchTerm.trim())
      if (isStaff && actionType !== 'ALL') params.set('type', actionType)
      const path = isStaff ? '/logs' : '/logs/my'
      const [res, sum] = await Promise.all([
        api<PageResponse<AuditLog>>(`${path}?${params}`),
        isStaff ? api<LogSummary>('/logs/summary').catch(() => null) : Promise.resolve(null),
      ])
      setRows(res.content)
      setTotalPages(res.totalPages)
      setTotalElements(res.totalElements)
      if (sum) setSummary(sum)
    } catch (err) {
      toast.add({
        title: 'Không tải được nhật ký hệ thống',
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      })
    } finally {
      setLoading(false)
    }
  }, [page, size, sort, isActive, actionType, searchTerm, isStaff])

  React.useEffect(() => {
    void load()
  }, [load])

  function handleExportCsv() {
    const params = new URLSearchParams({ isActive })
    if (searchTerm.trim()) params.set('keyword', searchTerm.trim())
    if (actionType !== 'ALL') params.set('type', actionType)
    void downloadFile(
      `/api/logs/export.csv?${params}`,
      'utm-system-logs.csv',
      'Không xuất được báo cáo Nhật ký CSV',
    ).catch((err) =>
      toast.add({
        title: err instanceof Error ? err.message : 'Lỗi xuất CSV',
        type: 'error',
      }),
    )
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle className="text-base">
          {isStaff ? 'Nhật ký hệ thống & Báo cáo hậu kiểm' : 'Lịch sử hoạt động của tôi'}
        </CardTitle>
        <div className="flex items-center gap-1.5">
          {isStaff && (
            <IconAction label="Xuất báo cáo Nhật ký (CSV)" variant="outline" onClick={handleExportCsv}>
              <Download />
            </IconAction>
          )}
          <IconAction label="Làm mới" variant="outline" onClick={() => void load()}>
            <RefreshCw />
          </IconAction>
          {isAdmin && (
            <IconAction
              label="Xóa mềm nhật ký"
              variant="destructive"
              onClick={() => setClearOpen(true)}
            >
              <Trash2 />
            </IconAction>
          )}
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {isStaff && summary && (
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">Tổng nhật ký: {summary.totalLogs ?? 0}</Badge>
            {Object.entries(summary.byAction || {})
              .slice(0, 8)
              .map(([k, v]) => (
                <Badge key={k} variant="outline" className="font-normal">
                  {k}: {v}
                </Badge>
              ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-8"
              placeholder="Tìm mã hành động, chi tiết hoặc username..."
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

          {isStaff && (
            <Select
              value={actionType}
              onValueChange={(v) => {
                if (v) {
                  setActionType(v)
                  setPage(0)
                }
              }}
            >
              <SelectTrigger className="w-52">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="ALL">Tất cả hành động</SelectItem>
                  <SelectItem value="FLIGHT_SUBMIT">FLIGHT_SUBMIT · Nộp kế hoạch</SelectItem>
                  <SelectItem value="FLIGHT_STATUS">FLIGHT_STATUS · Đổi trạng thái</SelectItem>
                  <SelectItem value="FLIGHT_REVOKE">FLIGHT_REVOKE · Thu hồi phép bay</SelectItem>
                  <SelectItem value="GEOZONE_SAVE">GEOZONE_SAVE · Lưu không phận</SelectItem>
                  <SelectItem value="GEOZONE_DELETE">GEOZONE_DELETE · Xóa không phận</SelectItem>
                  <SelectItem value="SAFETY_CONFIG_SAVE">SAFETY_CONFIG_SAVE · Ngưỡng an toàn</SelectItem>
                  <SelectItem value="DRONE_SAVE">DRONE_SAVE · Lưu UAV</SelectItem>
                  <SelectItem value="CREW_CREATE">CREW_CREATE · Thêm Crew</SelectItem>
                  <SelectItem value="USER_LOCK">USER_LOCK · Khóa tài khoản</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          )}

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
                    <SelectItem value="100">100 dòng</SelectItem>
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
                <TableHead>Thời gian</TableHead>
                <TableHead>Người thực hiện</TableHead>
                <TableHead>Hành động</TableHead>
                <TableHead>Chi tiết</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={4}>
                      <Skeleton className="h-9 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              ) : rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4}>
                    <EmptyState
                      title="Chưa có nhật ký phù hợp"
                      description="Thay đổi từ khóa tìm kiếm hoặc bộ lọc hành động."
                    />
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="whitespace-nowrap text-xs tabular-nums">
                      {formatTime(row.createdAt)}
                    </TableCell>
                    <TableCell className="text-sm font-medium">
                      {row.user?.username || 'Hệ thống'}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="font-mono text-xs">
                        {row.actionType}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">{row.details}</TableCell>
                  </TableRow>
                ))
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

      <ConfirmDialog
        open={clearOpen}
        onOpenChange={setClearOpen}
        title="Xóa mềm nhật ký"
        description="Xác nhận xóa mềm toàn bộ nhật ký hệ thống hiện tại?"
        destructive
        onConfirm={async () => {
          await api('/logs/clear', 'DELETE')
          toast.add({ title: 'Đã xóa mềm nhật ký.', type: 'success' })
          await load()
          onDataChanged?.()
        }}
      />
    </Card>
  )
}
