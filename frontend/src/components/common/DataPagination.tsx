import { ChevronLeft, ChevronRight } from 'lucide-react'
import { IconAction } from './IconAction'

interface DataPaginationProps {
  page: number
  totalPages: number
  totalElements: number
  onPageChange: (nextPage: number) => void
}

export function DataPagination({
  page,
  totalPages,
  totalElements,
  onPageChange,
}: DataPaginationProps) {
  const current = totalPages > 0 ? page + 1 : 0
  return (
    <div className="flex items-center justify-between gap-4 border-t pt-4 text-xs text-muted-foreground">
      <span>
        Trang <strong className="font-medium text-foreground">{current}</strong> / {totalPages} ·{' '}
        {totalElements} bản ghi
      </span>
      <div className="flex items-center gap-1">
        <IconAction
          label="Trang trước"
          variant="outline"
          disabled={page <= 0}
          onClick={() => onPageChange(Math.max(0, page - 1))}
        >
          <ChevronLeft />
        </IconAction>
        <IconAction
          label="Trang sau"
          variant="outline"
          disabled={page + 1 >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          <ChevronRight />
        </IconAction>
      </div>
    </div>
  )
}
