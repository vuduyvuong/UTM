import * as React from 'react'
import { api, setUnauthorizedHandler } from '@/lib/api'
import { ThemeProvider } from '@/lib/theme'
import type { DashboardSummary, Drone, PageResponse, TabId, UserAccount } from '@/types/utm'
import { Skeleton } from '@/components/ui/skeleton'
import { Toaster, toast } from '@/components/ui/toast'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AuthView } from '@/components/auth/AuthView'
import { AppShell } from '@/components/layout/AppShell'
import { CrewPage } from '@/pages/CrewPage'
import { DronesPage } from '@/pages/DronesPage'
import { FlightsPage } from '@/pages/FlightsPage'
import { GeozonesPage } from '@/pages/GeozonesPage'
import { IntegrationsPage } from '@/pages/IntegrationsPage'
import { LogsPage } from '@/pages/LogsPage'
import { MonitoringPage } from '@/pages/MonitoringPage'
import { ProfilePage } from '@/pages/ProfilePage'
import { RecallPage } from '@/pages/RecallPage'
import { RolesPage } from '@/pages/RolesPage'
import { SafetyPage } from '@/pages/SafetyPage'
import { UsersPage } from '@/pages/UsersPage'
import { VertiportsPage } from '@/pages/VertiportsPage'

function defaultTabFor(user: UserAccount): TabId {
  if (user.role === 'MANAGER') return 'geozones'
  if (user.role === 'ADMIN') return 'flights'
  return 'drones'
}

function AppContent() {
  const [me, setMe] = React.useState<UserAccount | null>(null)
  const [booting, setBooting] = React.useState(true)
  const [activeTab, setActiveTab] = React.useState<TabId>('drones')
  const [summary, setSummary] = React.useState<DashboardSummary | null>(null)

  const isStaff = me?.role === 'ADMIN' || me?.role === 'MANAGER'

  const loadSummary = React.useCallback(async () => {
    if (!me) {
      setSummary(null)
      return
    }
    if (!isStaff) {
      try {
        const [
          myDrones,
          myPendingDrones,
          activeZones,
          dynamicZones,
          safetyConfigs,
          myFlights,
          myApprovedFlights,
          myPendingFlights,
          myLogs,
        ] = await Promise.all([
          api<PageResponse<unknown>>(`/drones/owner/${me.id}?page=0&size=1&isActive=true`).catch(() => null),
          api<PageResponse<unknown>>(
            `/drones/owner/${me.id}?page=0&size=1&isActive=true&registrationStatus=PENDING`,
          ).catch(() => null),
          api<PageResponse<unknown>>('/geozones?page=0&size=1&isActive=true').catch(() => null),
          api<PageResponse<unknown>>('/geozones?page=0&size=1&isActive=true&category=DYNAMIC').catch(
            () => null,
          ),
          api<PageResponse<unknown>>('/safety-configs?page=0&size=1&isActive=true').catch(() => null),
          api<PageResponse<unknown>>(`/flights/operator/${me.id}?page=0&size=1&isActive=true`).catch(
            () => null,
          ),
          api<PageResponse<unknown>>(
            `/flights/operator/${me.id}?page=0&size=1&isActive=true&status=APPROVED`,
          ).catch(() => null),
          api<PageResponse<unknown>>(
            `/flights/operator/${me.id}?page=0&size=1&isActive=true&status=PENDING`,
          ).catch(() => null),
          api<PageResponse<unknown>>('/logs/my?page=0&size=1&isActive=true').catch(() => null),
        ])
        setSummary({
          totalDrones: myDrones?.totalElements ?? 0,
          pendingDrones: myPendingDrones?.totalElements ?? 0,
          activeGeozones: activeZones?.totalElements ?? 0,
          dynamicGeozones: dynamicZones?.totalElements ?? 0,
          activeSafetyConfigs: safetyConfigs?.totalElements ?? 0,
          totalFlights: myFlights?.totalElements ?? 0,
          approvedFlights: myApprovedFlights?.totalElements ?? 0,
          pendingFlights: myPendingFlights?.totalElements ?? 0,
          totalLogs: myLogs?.totalElements ?? 0,
        })
      } catch {
        // ignore
      }
      return
    }
    try {
      const isAdmin = me.role === 'ADMIN'
      const [s, allDrones, pendingDrones, allRoles] = await Promise.all([
        api<DashboardSummary>('/dashboard/summary'),
        !isAdmin
          ? api<PageResponse<Drone>>('/drones?page=0&size=1&isActive=true').catch(() => null)
          : Promise.resolve(null),
        !isAdmin
          ? api<PageResponse<Drone>>(
              '/drones?page=0&size=1&isActive=true&registrationStatus=PENDING',
            ).catch(() => null)
          : Promise.resolve(null),
        isAdmin
          ? api<PageResponse<unknown>>('/roles?page=0&size=1&isActive=true').catch(() => null)
          : Promise.resolve(null),
      ])
      setSummary({
        ...s,
        totalDrones: allDrones?.totalElements ?? s.totalDrones,
        pendingDrones: pendingDrones?.totalElements ?? s.pendingDrones,
        totalRoles: allRoles?.totalElements ?? s.totalRoles,
      })
    } catch {
      // ignore
    }
  }, [me, isStaff])

  React.useEffect(() => {
    setUnauthorizedHandler(() => {
      setMe(null)
      setSummary(null)
    })
    return () => setUnauthorizedHandler(null)
  }, [])

  React.useEffect(() => {
    api<UserAccount>('/auth/me')
      .then((user) => {
        setMe(user)
        setActiveTab(defaultTabFor(user))
      })
      .catch(() => {
        setMe(null)
      })
      .finally(() => setBooting(false))
  }, [])

  React.useEffect(() => {
    void loadSummary()
  }, [loadSummary])

  async function handleAuthSuccess(user: UserAccount) {
    setMe(user)
    setActiveTab(defaultTabFor(user))
  }

  async function handleLogout() {
    try {
      await api('/auth/logout', 'POST')
    } catch {
      // ignore
    }
    setMe(null)
    setSummary(null)
    toast.add({ title: 'Đã đăng xuất.', type: 'info' })
  }

  if (booting) {
    return (
      <div className="flex min-h-svh items-center justify-center bg-background p-6">
        <div className="flex w-full max-w-sm flex-col gap-3">
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-32 w-full" />
        </div>
      </div>
    )
  }

  if (!me) {
    return <AuthView onSuccess={handleAuthSuccess} />
  }

  return (
    <AppShell
      me={me}
      activeTab={activeTab}
      onTabChange={setActiveTab}
      onLogout={() => void handleLogout()}
      summary={summary}
    >
      {activeTab === 'drones' && <DronesPage me={me} onDataChanged={() => void loadSummary()} />}
      {activeTab === 'crew' && <CrewPage me={me} onDataChanged={() => void loadSummary()} />}
      {activeTab === 'flights' && <FlightsPage me={me} onDataChanged={() => void loadSummary()} />}
      {activeTab === 'vertiports' && <VertiportsPage me={me} onDataChanged={() => void loadSummary()} />}
      {activeTab === 'geozones' && <GeozonesPage me={me} onDataChanged={() => void loadSummary()} />}
      {activeTab === 'safety' && <SafetyPage me={me} onDataChanged={() => void loadSummary()} />}
      {activeTab === 'monitoring' && <MonitoringPage me={me} />}
      {activeTab === 'recall' && <RecallPage />}
      {activeTab === 'users' && <UsersPage me={me} />}
      {activeTab === 'roles' && <RolesPage />}
      {activeTab === 'logs' && <LogsPage me={me} onDataChanged={() => void loadSummary()} />}
      {activeTab === 'integrations' && <IntegrationsPage me={me} />}
      {activeTab === 'profile' && <ProfilePage me={me} onUpdated={setMe} />}
    </AppShell>
  )
}

export function App() {
  return (
    <ThemeProvider>
      <TooltipProvider>
        <Toaster>
          <AppContent />
        </Toaster>
      </TooltipProvider>
    </ThemeProvider>
  )
}

export default App
