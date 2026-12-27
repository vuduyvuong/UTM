import { Crosshair, FileText, Plane, ShieldCheck, ShieldOff } from 'lucide-react'
import type { DashboardSummary, TabId } from '@/types/utm'
import { Card, CardContent } from '@/components/ui/card'

interface KpiBarProps {
  summary: DashboardSummary | null
  isStaff?: boolean
  onJump: (tab: TabId) => void
}

export function KpiBar({ summary, isStaff = true, onJump }: KpiBarProps) {
  const items: Array<{
    tab: TabId
    label: string
    value: number
    sub: string
    icon: typeof ShieldOff
  }> = [
    {
      tab: 'drones',
      label: isStaff ? 'Phương tiện UAV' : 'UAV của tôi',
      value: summary?.totalDrones ?? 0,
      sub: `${summary?.pendingDrones ?? 0} chờ duyệt UVIN`,
      icon: Crosshair,
    },
    {
      tab: 'geozones',
      label: 'Không phận (Geozones)',
      value: summary?.activeGeozones ?? 0,
      sub: `${summary?.dynamicGeozones ?? 0} UVR/TFR động`,
      icon: ShieldOff,
    },
    {
      tab: 'safety',
      label: 'Ngưỡng an toàn',
      value: summary?.activeSafetyConfigs ?? 0,
      sub: 'Quy tắc tách biệt',
      icon: ShieldCheck,
    },
    {
      tab: 'flights',
      label: isStaff ? 'Kế hoạch bay' : 'Kế hoạch bay của tôi',
      value: summary?.totalFlights ?? 0,
      sub: `${summary?.activeFlights ?? 0} đang bay · ${summary?.pendingFlights ?? 0} chờ duyệt`,
      icon: Plane,
    },
    {
      tab: 'logs',
      label: isStaff ? 'Nhật ký hệ thống' : 'Nhật ký của tôi',
      value: summary?.totalLogs ?? 0,
      sub: isStaff ? 'Xem & xuất báo cáo' : 'Lịch sử hoạt động',
      icon: FileText,
    },
  ]

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
      {items.map((item) => {
        const Icon = item.icon
        return (
          <button
            key={item.tab}
            type="button"
            onClick={() => onJump(item.tab)}
            className="block h-full w-full cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl"
          >
            <Card className="h-full w-full transition-colors hover:border-primary/40 hover:bg-accent/30">
              <CardContent className="flex h-full items-start justify-between gap-3 p-4">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="text-xs font-medium text-muted-foreground">{item.label}</span>
                  <span className="text-2xl font-semibold tracking-tight tabular-nums">
                    {item.value}
                  </span>
                  <span className="text-xs text-muted-foreground">{item.sub}</span>
                </div>
                <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                  <Icon className="size-4" />
                </div>
              </CardContent>
            </Card>
          </button>
        )
      })}
    </div>
  )
}
