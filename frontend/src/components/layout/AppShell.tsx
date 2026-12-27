import * as React from 'react'
import {
  ArrowLeftRight,
  Crosshair,
  FileText,
  History,
  KeyRound,
  LogOut,
  MapPin,
  Menu,
  Moon,
  Navigation,
  PanelLeftClose,
  PanelLeftOpen,
  Plane,
  Radar,
  ShieldCheck,
  ShieldOff,
  Sun,
  UserCircle,
  Users,
  UsersRound,
} from 'lucide-react'
import { api, avatarInitials, safeAvatarUrl } from '@/lib/api'
import { useTheme } from '@/lib/theme'
import type { DashboardSummary, MonitoringFeed, TabId, UserAccount } from '@/types/utm'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { IconAction } from '@/components/common/IconAction'
import { KpiBar } from './KpiBar'
import { cn } from 'cn'

interface NavItem {
  id: TabId
  label: string
  icon: typeof Crosshair
}

interface AppShellProps {
  me: UserAccount
  activeTab: TabId
  onTabChange: (tab: TabId) => void
  onLogout: () => void
  summary: DashboardSummary | null
  children: React.ReactNode
}

function StatusDot({
  online,
  label,
  detail,
}: {
  online: boolean | null
  label: string
  detail: string
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span className="inline-flex cursor-default items-center gap-1.5 text-xs text-muted-foreground">
            <span
              className={cn(
                'size-2 rounded-full transition-colors',
                online === true
                  ? 'bg-emerald-500'
                  : online === false
                    ? 'bg-muted-foreground/40'
                    : 'bg-amber-400',
              )}
            />
            <span>{label}</span>
          </span>
        }
      />
      <TooltipContent>{detail}</TooltipContent>
    </Tooltip>
  )
}

export function AppShell({
  me,
  activeTab,
  onTabChange,
  onLogout,
  summary,
  children,
}: AppShellProps) {
  const { theme, toggleTheme } = useTheme()
  const [collapsed, setCollapsed] = React.useState(false)
  const [mobileOpen, setMobileOpen] = React.useState(false)
  const [khoi2Online, setKhoi2Online] = React.useState<boolean | null>(null)
  const [khoi4Online, setKhoi4Online] = React.useState<boolean | null>(null)

  React.useEffect(() => {
    let cancelled = false
    async function checkHealth() {
      // Check Khối 2 (:8001)
      try {
        const res = await fetch('http://127.0.0.1:8001/api/state')
        if (!cancelled) setKhoi2Online(res.ok)
      } catch {
        if (!cancelled) setKhoi2Online(false)
      }
      // Check Khối 4 (:8000) via Khối 1 monitoring feed
      try {
        const feed = await api<MonitoringFeed>('/integration/monitoring-feed')
        if (!cancelled) {
          const hasSignal =
            (feed.totalProgressReceived ?? 0) > 0 || (feed.activeUavs?.length ?? 0) > 0
          setKhoi4Online(hasSignal)
        }
      } catch {
        if (!cancelled) setKhoi4Online(false)
      }
    }
    void checkHealth()
    const timer = window.setInterval(() => void checkHealth(), 15000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [])

  const isAdmin = me.role === 'ADMIN'
  const isManager = me.role === 'MANAGER'
  const isStaff = isAdmin || isManager
  const isOperator = me.role === 'OPERATOR'
  const isBusinessOperator = isOperator && me.accountType === 'BUSINESS'

  const navItems: NavItem[] = React.useMemo(() => {
    const map: Record<TabId, NavItem> = {
      drones: {
        id: 'drones',
        label: isStaff ? 'Quản lý phương tiện' : 'Phương tiện của tôi',
        icon: Crosshair,
      },
      crew: {
        id: 'crew',
        label: 'Nhân sự Crew',
        icon: UsersRound,
      },
      flights: {
        id: 'flights',
        label: isAdmin
          ? 'Duyệt kế hoạch bay'
          : isManager
            ? 'Giám sát kế hoạch bay'
            : 'Kế hoạch bay của tôi',
        icon: Plane,
      },
      vertiports: {
        id: 'vertiports',
        label: isStaff ? 'Quản lý sân đáp' : 'Đăng ký sân đáp',
        icon: MapPin,
      },
      geozones: {
        id: 'geozones',
        label: isManager ? 'Quản lý không phận' : 'Vùng cấm bay',
        icon: ShieldOff,
      },
      safety: {
        id: 'safety',
        label: 'Ngưỡng an toàn',
        icon: ShieldCheck,
      },
      monitoring: {
        id: 'monitoring',
        label: 'Giám sát bay',
        icon: Radar,
      },
      recall: {
        id: 'recall',
        label: 'Lịch sử lộ trình',
        icon: History,
      },
      users: {
        id: 'users',
        label: 'Người dùng',
        icon: Users,
      },
      roles: {
        id: 'roles',
        label: 'Vai trò',
        icon: KeyRound,
      },
      logs: {
        id: 'logs',
        label: isStaff ? 'Nhật ký & Báo cáo' : 'Lịch sử của tôi',
        icon: FileText,
      },
      integrations: {
        id: 'integrations',
        label: 'Tích hợp',
        icon: ArrowLeftRight,
      },
      profile: {
        id: 'profile',
        label: 'Hồ sơ cá nhân',
        icon: UserCircle,
      },
    }

    if (isManager) {
      return [
        'drones',
        'users',
        'vertiports',
        'geozones',
        'safety',
        'flights',
        'monitoring',
        'recall',
        'logs',
        'integrations',
        'profile',
      ].map((id) => map[id as TabId])
    }
    if (isAdmin) {
      return [
        'drones',
        'users',
        'roles',
        'vertiports',
        'geozones',
        'safety',
        'flights',
        'monitoring',
        'recall',
        'logs',
        'integrations',
        'profile',
      ].map((id) => map[id as TabId])
    }
    const opOrder: TabId[] = isBusinessOperator
      ? ['drones', 'crew', 'vertiports', 'flights', 'geozones', 'safety', 'monitoring', 'recall', 'logs', 'profile']
      : ['drones', 'vertiports', 'flights', 'geozones', 'safety', 'monitoring', 'recall', 'logs', 'profile']
    return opOrder.map((id) => map[id])
  }, [isAdmin, isManager, isStaff, isBusinessOperator])

  const pageMeta = React.useMemo(() => {
    const titles: Record<TabId, string> = {
      drones: isStaff ? 'Quản lý phương tiện' : 'Phương tiện',
      crew: 'Nhân sự Crew',
      flights: isAdmin
        ? 'Duyệt và thu hồi phép bay'
        : isManager
          ? 'Giám sát & Hậu kiểm kế hoạch bay'
          : 'Kế hoạch bay của tôi',
      vertiports: 'Sân đáp UAV (Vertiports)',
      geozones: 'Vùng cấm bay & Không phận',
      safety: 'Ngưỡng an toàn',
      monitoring: 'Giám sát chuyến bay',
      recall: 'Lịch sử lộ trình bay (Recall)',
      users: 'Người dùng',
      roles: 'Vai trò',
      logs: isOperator ? 'Lịch sử chuyến bay & thao tác' : 'Nhật ký hệ thống',
      integrations: 'Tích hợp',
      profile: 'Hồ sơ cá nhân',
    }
    const descriptions: Record<TabId, string> = {
      drones: isStaff
        ? 'Tra cứu toàn bộ UAV trong hệ thống.'
        : 'Khai báo hồ sơ UAV trước khi lập kế hoạch bay.',
      crew: 'Quản lý danh sách người điều khiển drone và chứng chỉ cơ bản của Doanh nghiệp.',
      flights: isAdmin
        ? 'Xét duyệt, từ chối hoặc thu hồi phép bay.'
        : isManager
          ? 'Theo dõi toàn bộ kế hoạch bay để hậu kiểm và xuất báo cáo.'
          : 'Nộp quỹ đạo 4D và theo dõi trạng thái phê duyệt.',
      vertiports: 'Đăng ký, thẩm định và quản lý bãi cất/hạ cánh UAV trên nóc tòa nhà hoặc mặt đất.',
      geozones: 'Tra cứu và quản lý vùng cấm bay (NFZ/Restricted) và hạn chế động (UVR/TFR).',
      safety: 'Cấu hình tham số tách biệt tối thiểu và ngưỡng tự động duyệt.',
      monitoring:
        'Theo dõi vị trí UAV trực tiếp, dự đoán 12s tới và hành lang bay nhận từ Khối 4.',
      recall:
        'Tra cứu lịch sử quỹ đạo thực tế so với kế hoạch, thống kê Snapshot và tỷ lệ nén RDP.',
      users: 'Tra cứu thông tin, khóa/mở khóa và xử lý yêu cầu xóa tài khoản.',
      roles: 'Quản lý danh mục vai trò của người dùng.',
      logs: 'Tra cứu lịch sử thao tác, chuyến bay và các thay đổi trong hệ thống.',
      integrations: 'Theo dõi kế hoạch đã gửi đến mô phỏng và giám sát.',
      profile: 'Cập nhật thông tin cá nhân, mật khẩu và yêu cầu xóa tài khoản.',
    }
    return { title: titles[activeTab], description: descriptions[activeTab] }
  }, [activeTab, isAdmin, isManager, isOperator, isStaff])

  const portalLabel = isAdmin
    ? 'Cổng điều phối (Admin)'
    : isManager
      ? 'Cổng quản lý nhà nước'
      : 'Cổng người vận hành'

  const displayName = me.displayName || me.fullName || me.username
  const avatarSrc = safeAvatarUrl(me.avatarUrl)

  function renderNavList(isCollapsed: boolean, onSelect?: () => void) {
    return (
      <nav
        className="flex flex-1 flex-col gap-1 overflow-y-auto px-2 py-2"
        aria-label="Điều hướng chính"
      >
        {navItems.map((item) => {
          const Icon = item.icon
          const active = activeTab === item.id
          const btn = (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onTabChange(item.id)
                onSelect?.()
              }}
              aria-label={item.label}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                active
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                isCollapsed && 'justify-center px-0',
              )}
            >
              <Icon className="size-4 shrink-0" />
              {!isCollapsed && <span className="truncate">{item.label}</span>}
            </button>
          )

          if (isCollapsed) {
            return (
              <Tooltip key={item.id}>
                <TooltipTrigger render={btn} />
                <TooltipContent side="right">{item.label}</TooltipContent>
              </Tooltip>
            )
          }
          return btn
        })}
      </nav>
    )
  }

  return (
    <div className="flex h-svh overflow-hidden bg-background text-foreground">
      {/* Fixed Desktop Sidebar */}
      <aside
        className={cn(
          'hidden h-full shrink-0 flex-col border-r border-sidebar-border bg-sidebar transition-[width] duration-200 lg:flex',
          collapsed ? 'w-16' : 'w-64',
        )}
      >
        <div
          className={cn(
            'flex h-14 shrink-0 items-center border-b border-sidebar-border px-3',
            collapsed ? 'justify-center' : 'justify-between',
          )}
        >
          {!collapsed && (
            <div className="flex items-center gap-2.5 px-1">
              <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <Navigation className="size-4" />
              </div>
              <div className="flex flex-col leading-none">
                <span className="text-sm font-semibold tracking-tight">SkyPermit</span>
                <span className="text-[10px] tracking-[0.14em] text-muted-foreground uppercase">
                  UTM System
                </span>
              </div>
            </div>
          )}
          <IconAction
            label={collapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
            onClick={() => setCollapsed((prev) => !prev)}
          >
            {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
          </IconAction>
        </div>

        {renderNavList(collapsed)}
      </aside>

      {/* Mobile Drawer */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-68 p-0">
          <SheetHeader className="border-b px-4 py-3 text-left">
            <SheetTitle className="flex items-center gap-2 text-sm font-semibold">
              <Navigation className="size-4 text-primary" />
              SkyPermit UTM
            </SheetTitle>
          </SheetHeader>
          <div className="flex h-[calc(100%-53px)] flex-col justify-between">
            {renderNavList(false, () => setMobileOpen(false))}
            <div className="border-t p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Avatar className="size-8">
                    {avatarSrc && <AvatarImage src={avatarSrc} alt={displayName} />}
                    <AvatarFallback className="text-xs">
                      {avatarInitials(displayName)}
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate text-sm font-medium">{displayName}</span>
                    <span className="text-xs text-muted-foreground">{me.role}</span>
                  </div>
                </div>
                <IconAction label="Đăng xuất" onClick={onLogout}>
                  <LogOut />
                </IconAction>
              </div>
            </div>
          </div>
        </SheetContent>
      </Sheet>

      {/* Right Column: Fixed Header + Scrollable Body + Fixed Footer */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b bg-background/90 px-4 backdrop-blur-md sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="lg:hidden"
              aria-label="Mở menu"
              onClick={() => setMobileOpen(true)}
            >
              <Menu />
            </Button>
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="truncate text-sm font-semibold">{pageMeta.title}</span>
              <Badge variant="secondary" className="hidden font-normal sm:inline-flex">
                {portalLabel}
              </Badge>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <IconAction
              label={theme === 'dark' ? 'Chuyển giao diện sáng' : 'Chuyển giao diện tối'}
              onClick={toggleTheme}
            >
              {theme === 'dark' ? <Sun /> : <Moon />}
            </IconAction>

            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <button
                    type="button"
                    aria-label="Tài khoản cá nhân"
                    className="flex cursor-pointer items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Avatar className="size-8 border border-border transition-opacity hover:opacity-85">
                      {avatarSrc && <AvatarImage src={avatarSrc} alt={displayName} />}
                      <AvatarFallback className="text-xs font-medium">
                        {avatarInitials(displayName)}
                      </AvatarFallback>
                    </Avatar>
                  </button>
                }
              />
              <DropdownMenuContent align="end" className="w-56">
                <div className="flex flex-col gap-0.5 px-2 py-1.5">
                  <span className="truncate text-sm font-medium">{displayName}</span>
                  <span className="truncate text-xs text-muted-foreground">{me.role}</span>
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuItem onClick={() => onTabChange('profile')}>
                    <UserCircle />
                    Thông tin cá nhân
                  </DropdownMenuItem>
                  <DropdownMenuItem variant="destructive" onClick={onLogout}>
                    <LogOut />
                    Đăng xuất
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {/* Scrollable Body Only */}
        <div className="flex-1 overflow-y-auto">
          <main className="mx-auto flex w-full min-w-0 max-w-[1720px] flex-col gap-5 p-4 sm:p-6">
            <div className="flex flex-col gap-1">
              <h1 className="text-2xl font-semibold tracking-tight">{pageMeta.title}</h1>
              <p className="text-sm text-muted-foreground">{pageMeta.description}</p>
            </div>

            <KpiBar summary={summary} isStaff={isStaff} onJump={onTabChange} />

            {children}
          </main>
        </div>

        {/* Fixed Footer */}
        <footer className="flex h-10 shrink-0 items-center justify-between gap-4 border-t bg-background/90 px-4 text-xs text-muted-foreground sm:px-6">
          <div className="flex items-center gap-4">
            <StatusDot online={true} label="Khối 1" detail="SkyPermit UTM (:8080) · Đang hoạt động" />
            <StatusDot
              online={khoi2Online}
              label="Khối 2"
              detail={
                khoi2Online
                  ? 'Bộ mô phỏng PX4 (:8001) · Trực tuyến'
                  : 'Bộ mô phỏng PX4 (:8001) · Chưa kết nối'
              }
            />
            <StatusDot
              online={khoi4Online}
              label="Khối 4"
              detail={
                khoi4Online
                  ? 'Giám sát 3D (:8000) · Đã nhận tín hiệu'
                  : 'Giám sát 3D (:8000) · Đang chờ tín hiệu'
              }
            />
          </div>
          <span className="hidden sm:inline">© 2026 SkyPermit UTM</span>
        </footer>
      </div>
    </div>
  )
}
