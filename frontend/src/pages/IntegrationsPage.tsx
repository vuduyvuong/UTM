import * as React from 'react'
import { Eye, RefreshCw, RotateCw } from 'lucide-react'
import {
  api,
  DELIVERY_STATUS_LABELS,
  formatTime,
  prettyJson,
  TARGET_LABELS,
} from '@/lib/api'
import type { IntegrationDelivery, UserAccount } from '@/types/utm'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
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
import { DataPagination } from '@/components/common/DataPagination'
import { EmptyState } from '@/components/common/EmptyState'
import { IconAction } from '@/components/common/IconAction'
import { StatusBadge } from '@/components/common/StatusBadge'

interface IntegrationsPageProps {
  me: UserAccount
}

export function IntegrationsPage({ me }: IntegrationsPageProps) {
  const isAdmin = me.role === 'ADMIN'
  const [allRows, setAllRows] = React.useState<IntegrationDelivery[]>([])
  const [statusFilter, setStatusFilter] = React.useState('ALL')
  const [page, setPage] = React.useState(0)
  const [size, setSize] = React.useState('10')
  const [loading, setLoading] = React.useState(true)
  const [selected, setSelected] = React.useState<IntegrationDelivery | null>(null)

  const load = React.useCallback(async () => {
    setLoading(true)
    try {
      const qs = statusFilter !== 'ALL' ? `?status=${encodeURIComponent(statusFilter)}` : ''
      const list = await api<IntegrationDelivery[]>(`/integrations${qs}`)
      setAllRows(list)
    } catch (err) {
      toast.add({
        title: 'Không tải được dữ liệu tích hợp',
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      })
    } finally {
      setLoading(false)
    }
  }, [statusFilter])

  React.useEffect(() => {
    void load()
  }, [load])

  const pageSize = Number(size)
  const totalPages = Math.ceil(allRows.length / pageSize)
  const safePage = Math.min(page, Math.max(0, totalPages - 1))
  const visibleRows = allRows.slice(safePage * pageSize, (safePage + 1) * pageSize)

  async function handleRetry(row: IntegrationDelivery) {
    try {
      await api(`/integrations/${row.id}/retry`, 'POST')
      toast.add({ title: 'Đã xử lý yêu cầu gửi lại.', type: 'success' })
      await load()
    } catch (err) {
      toast.add({
        title: 'Gửi lại thất bại',
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      })
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-1">
          <CardTitle className="text-base">Chuyển kế hoạch sang mô phỏng &amp; giám sát</CardTitle>
          <CardDescription>
            Theo dõi tối đa 100 bản tin mới nhất gửi tới Khối 4 (:8000) và Khối 2 (:8001).
          </CardDescription>
        </div>
        <IconAction label="Làm mới" variant="outline" onClick={() => void load()}>
          <RefreshCw />
        </IconAction>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={statusFilter}
            onValueChange={(v) => {
              if (v) {
                setStatusFilter(v)
                setPage(0)
              }
            }}
          >
            <SelectTrigger className="w-52">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="ALL">Tất cả bản tin</SelectItem>
                <SelectItem value="PENDING">Đang chờ</SelectItem>
                <SelectItem value="MOCK_DELIVERED">Mock đã nhận</SelectItem>
                <SelectItem value="DELIVERED">Đã chuyển thành công</SelectItem>
                <SelectItem value="SUPERSEDED">Đã có bản tin mới hơn</SelectItem>
                <SelectItem value="FAILED">Lỗi chuyển dữ liệu</SelectItem>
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
        </div>

        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Thời gian / Bản tin</TableHead>
                <TableHead>Đầu nhận / Kế hoạch</TableHead>
                <TableHead>Trạng thái</TableHead>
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
              ) : visibleRows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4}>
                    <EmptyState
                      title="Chưa có bản tin phù hợp"
                      description="Bản tin chuyển dữ liệu sẽ xuất hiện sau khi kế hoạch bay được duyệt."
                    />
                  </TableCell>
                </TableRow>
              ) : (
                visibleRows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>
                      <div className="flex flex-col gap-0.5">
                        <span className="text-sm tabular-nums">{formatTime(row.createdAt)}</span>
                        <span className="font-mono text-xs text-muted-foreground">{row.id}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col gap-0.5">
                        <span className="font-medium">
                          {TARGET_LABELS[row.target] || row.target} · {row.eventType}
                        </span>
                        <span className="font-mono text-xs text-muted-foreground">
                          KH: {row.flightId}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col gap-1">
                        <StatusBadge
                          status={row.status}
                          label={DELIVERY_STATUS_LABELS[row.status] || row.status}
                          className="w-fit"
                        />
                        <span className="text-xs text-muted-foreground">
                          {row.attempts} lần gửi
                        </span>
                        {row.lastError && (
                          <span className="text-xs text-destructive">{row.lastError}</span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center justify-end gap-1">
                        <IconAction label="Xem bản tin" onClick={() => setSelected(row)}>
                          <Eye />
                        </IconAction>
                        {isAdmin && !['DELIVERED', 'SUPERSEDED'].includes(row.status) && (
                          <IconAction label="Gửi lại" onClick={() => void handleRetry(row)}>
                            <RotateCw />
                          </IconAction>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>

        <DataPagination
          page={safePage}
          totalPages={totalPages}
          totalElements={allRows.length}
          onPageChange={setPage}
        />
      </CardContent>

      <Dialog open={Boolean(selected)} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Chi tiết bản tin tích hợp</DialogTitle>
            <DialogDescription>
              {selected && `${TARGET_LABELS[selected.target] || selected.target} · ${selected.eventType}`}
            </DialogDescription>
          </DialogHeader>
          {selected && (
            <div className="flex flex-col gap-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Mã bản tin</span>
                <span className="font-mono text-xs">{selected.id}</span>
              </div>
              {selected.deliveredAt && (
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Tiếp nhận</span>
                  <span>{formatTime(selected.deliveredAt)}</span>
                </div>
              )}
              {selected.receipt && (
                <div className="flex items-center justify-between gap-4">
                  <span className="text-muted-foreground">Phản hồi</span>
                  <span className="text-right text-xs">{selected.receipt}</span>
                </div>
              )}
              {selected.lastError && (
                <p className="text-xs text-destructive">{selected.lastError}</p>
              )}
              <pre className="max-h-72 overflow-auto rounded-lg border bg-muted p-3 font-mono text-xs">
                {prettyJson(selected.payloadJson)}
              </pre>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  )
}
