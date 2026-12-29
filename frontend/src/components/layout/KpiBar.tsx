import { Crosshair, FileText, KeyRound, Plane, Radar, ShieldCheck, ShieldOff, Users } from 'lucide-react'
import type { DashboardSummary, TabId, UserRole } from '@/types/utm'
import { Card, CardContent } from '@/components/ui/card'

interface KpiBarProps {
  summary: DashboardSummary | null
  isStaff?: boolean
  role?: UserRole
  onJump: (tab: TabId) => void
}

export function KpiBar({ summary, isStaff = true, role, onJump }: KpiBarProps) {
  const isAdmin = role === 'ADMIN'
  const items: Array<{
    tab: TabId
    label: string
    value: number
    sub: string
    icon: typeof ShieldOff
  }> = isAdmin
    ? [
        {
          tab: 'users',
          label: 'Số người dùng',
          value: summary?.activeUsers ?? 0,
          sub: 'Tài khoản đang hoạt động',
          icon: Users,
        },
        {
          tab: 'roles',
          label: 'Vai trò',
          value: summary?.totalRoles ?? 0,
          sub: 'Phân quyền hệ thống',
          icon: KeyRound,
        },
        {
          tab: 'monitoring',
          label: 'Giám sát bay',
          value: summary?.activeFlights ?? 0,
          sub: `${summary?.totalFlights ?? 0} tổng kế hoạch bay`,
          icon: Radar,
        },
        {
          tab: 'logs',
          label: 'Nhật ký hệ thống',
          value: summary?.totalLogs ?? 0,
          sub: 'Xem & xuất báo cáo',
          icon: FileText,
        },
      ]
    : [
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
          sub: `${summary?.pendingFlights ?? 0} chờ duyệt · ${summary?.approvedFlights ?? 0} đã duyệt`,
          icon: Plane,
        },
      ]

  return (
    <div
      className={
        items.length === 4
          ? 'grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4'
          : 'grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5'
      }
    >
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
