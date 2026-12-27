import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'

export interface InspectorStat {
  label: string
  value: string | number
}

export interface InspectorField {
  label: string
  value: string
}

export function PageInspector({
  title,
  identity,
  status,
  stats,
  fields,
  empty = 'Chọn một dòng để xem thông tin chi tiết.',
  children,
}: {
  title: string
  identity?: string
  status?: string
  stats: InspectorStat[]
  fields: InspectorField[]
  empty?: string
  children?: React.ReactNode
}) {
  return (
    <Card className="h-fit xl:sticky xl:top-4">
      <CardHeader className="gap-2 border-b">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Chi tiết</p>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="truncate text-lg">{title}</CardTitle>
            {identity && <p className="mt-1 truncate font-mono text-xs text-muted-foreground">{identity}</p>}
          </div>
          {status && <Badge variant="outline" className="shrink-0">{status}</Badge>}
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 pt-4">
        {stats.length > 0 && (
          <div className="grid grid-cols-2 gap-2">
            {stats.slice(0, 4).map((stat) => (
              <div key={stat.label} className="rounded-lg border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">{stat.label}</p>
                <p className="mt-1 font-semibold tabular-nums">{stat.value}</p>
              </div>
            ))}
          </div>
        )}
        {fields.length ? (
          <dl className="flex flex-col gap-3">
            {fields.map((field) => (
              <div key={field.label} className="flex items-start justify-between gap-4 text-sm">
                <dt className="shrink-0 text-muted-foreground">{field.label}</dt>
                <dd className="min-w-0 text-right font-medium break-words">{field.value || 'Chưa khai báo'}</dd>
              </div>
            ))}
          </dl>
        ) : <p className="text-sm text-muted-foreground">{empty}</p>}
        {children}
      </CardContent>
    </Card>
  )
}
