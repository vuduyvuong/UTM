import type { LucideIcon } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'

export interface PageKpi {
  label: string
  value: string | number
  note: string
  icon: LucideIcon
  tone?: 'default' | 'warning' | 'danger' | 'success'
}

export function PageKpiCards({ items }: { items: PageKpi[] }) {
  return (
    <section aria-label="Chỉ số trang" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
      {items.map(({ label, value, note, icon: Icon, tone = 'default' }) => (
        <Card key={label} className="min-w-0">
          <CardContent className="flex items-start justify-between gap-3 p-4">
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground">{label}</p>
              <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{value}</p>
              <p className="mt-1 truncate text-xs text-muted-foreground">{note}</p>
            </div>
            <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${tone === 'danger' ? 'bg-destructive/10 text-destructive' : tone === 'warning' ? 'bg-amber-500/10 text-amber-600' : tone === 'success' ? 'bg-emerald-500/10 text-emerald-600' : 'bg-muted text-muted-foreground'}`}>
              <Icon className="size-4" aria-hidden="true" />
            </span>
          </CardContent>
        </Card>
      ))}
    </section>
  )
}
