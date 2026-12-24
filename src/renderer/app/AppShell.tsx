import { useEffect, useState } from 'react'
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import type { MouseEvent, ReactNode } from 'react'
import { ROLE_LABELS } from '@shared/constants'
import type { Permission } from '@shared/permissions'
import type { UpdateState } from '@shared/types'
import { landingRoute, useSessionStore } from '../stores/session.store'
import { useAppStore } from '../stores/app.store'
import { useUpdateStore } from '../stores/update.store'
import { cartCount, useCartStore } from '../stores/cart.store'
import { api } from '../lib/api'
import { cn } from '../lib/cn'
import { SCREEN_TITLES, visibleNavItems } from './navigation'
import { Badge } from '../components/ui/Badge'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { LockIcon, LogoutIcon } from '../components/ui/icons'
import { StoreLogo } from '../components/ui/StoreLogo'
import { DashboardScreen } from '../screens/DashboardScreen'
import { SalesScreen } from '../screens/SalesScreen'
import { ProductsScreen } from '../screens/ProductsScreen'
import { InventoryScreen } from '../screens/InventoryScreen'
import { HistoryScreen } from '../screens/HistoryScreen'
import { ReportsScreen } from '../screens/ReportsScreen'
import { UsersScreen } from '../screens/UsersScreen'
import { SettingsScreen } from '../screens/SettingsScreen'
import { ChangePasswordScreen } from '../screens/ChangePasswordScreen'

type PendingAction = { kind: 'navigate'; to: string } | { kind: 'logout' } | { kind: 'lock' }

function updateBadgeLabel(state: UpdateState): string | null {
  if (state === 'available' || state === 'downloading' || state === 'downloaded') {
    return 'Update available'
  }
  if (state === 'manual') return 'Update available'
  if (state === 'error') return 'Update check failed'
  return null
}

function initials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
}

function Guarded({ permission, children }: { permission: Permission; children: ReactNode }) {
  const session = useSessionStore((state) => state.session)
  if (!session || !session.permissions.includes(permission)) {
    return <Navigate to={landingRoute(session)} replace />
  }
  return <>{children}</>
}

export function AppShell() {
  const session = useSessionStore((state) => state.session)
  const showLogin = useSessionStore((state) => state.showLogin)
  const info = useAppStore((state) => state.info)
  const updateStatus = useUpdateStore((state) => state.status)
  const [now, setNow] = useState(() => new Date())
  const location = useLocation()
  const navigate = useNavigate()
  const itemCount = useCartStore((state) => cartCount(state.lines))
  const clearCart = useCartStore((state) => state.clear)
  const [pending, setPending] = useState<PendingAction | null>(null)

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(id)
  }, [])

  const role = session?.user.role
  useEffect(() => {
    if (role !== 'ADMIN') {
      useUpdateStore.getState().clear()
      return
    }
    let cancelled = false
    void api
      .updatesStatus()
      .then((status) => {
        if (!cancelled) useUpdateStore.getState().setStatus(status)
      })
      .catch(() => {
        // Update failures are logged in main; the badge stays hidden.
      })
    return () => {
      cancelled = true
    }
  }, [role])

  if (!session) return null

  const landing = landingRoute(session)
  const navItems = visibleNavItems(session.permissions)
  const title = SCREEN_TITLES[location.pathname] ?? 'POS'
  const clock = now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  const unfinishedOnSales = location.pathname === '/sales' && itemCount > 0

  async function performLock(): Promise<void> {
    try {
      await api.lock()
    } finally {
      showLogin('Session locked.')
    }
  }

  async function performLogout(): Promise<void> {
    try {
      await api.logout()
    } finally {
      showLogin(null)
    }
  }

  /** FR-SALES-18: leaving Sales with items confirms before the cart is dropped. */
  function handleLock(): void {
    if (unfinishedOnSales) setPending({ kind: 'lock' })
    else void performLock()
  }

  function handleLogout(): void {
    if (unfinishedOnSales) setPending({ kind: 'logout' })
    else void performLogout()
  }

  function handleNavigate(event: MouseEvent<HTMLAnchorElement>, to: string): void {
    if (to === location.pathname) return
    if (!unfinishedOnSales) return
    event.preventDefault()
    setPending({ kind: 'navigate', to })
  }

  function confirmPending(): void {
    const action = pending
    setPending(null)
    clearCart()
    if (!action) return
    if (action.kind === 'navigate') navigate(action.to)
    else if (action.kind === 'logout') void performLogout()
    else void performLock()
  }

  return (
    <div className="flex h-full">
      <aside className="flex w-[88px] shrink-0 flex-col items-center bg-brand-900 py-4">
        <div
          className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-700 text-lg font-semibold text-white"
          title={info?.storeName ?? 'POS'}
        >
          ₱
        </div>

        <nav className="mt-5 flex w-full flex-1 flex-col gap-1 px-2" aria-label="Main navigation">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              title={item.label}
              onClick={(event) => handleNavigate(event, item.to)}
            >
              {({ isActive }) => (
                <span
                  className={cn(
                    'relative flex w-full flex-col items-center gap-1 rounded-xl px-1 py-2 transition-colors duration-150',
                    isActive
                      ? 'bg-brand-700 text-white'
                      : 'text-white/70 hover:bg-brand-800 hover:text-white',
                  )}
                >
                  {isActive && (
                    <span className="absolute left-0 top-1/2 h-6 w-[3px] -translate-y-1/2 rounded-r bg-brand-500" />
                  )}
                  <item.icon className="h-6 w-6" />
                  <span className="text-[11px] font-medium leading-none">{item.label}</span>
                </span>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="flex flex-col items-center gap-2">
          <div
            className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-800 text-xs font-semibold text-white"
            title={`${session.user.fullName} · ${ROLE_LABELS[session.user.role]}`}
          >
            {initials(session.user.fullName)}
          </div>
          <button
            type="button"
            onClick={handleLogout}
            aria-label="Log out"
            title="Log out"
            className="flex h-9 w-9 items-center justify-center rounded-md text-white/70 transition-colors hover:bg-brand-800 hover:text-white"
          >
            <LogoutIcon className="h-5 w-5" />
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center justify-between border-b border-line bg-surface px-5">
          <div className="flex min-w-0 items-center gap-3">
            <StoreLogo
              logoPath={info?.storeLogoPath}
              storeName={info?.storeName ?? 'POS System'}
              className="h-9 w-9 rounded-lg text-lg"
            />
            <span className="truncate text-sm font-medium text-ink-600">
              {info?.storeName ?? 'POS System'}
            </span>
            <span className="text-ink-400">·</span>
            <h2 className="truncate text-base font-semibold text-brand-900">{title}</h2>
          </div>

          <div className="flex items-center gap-4">
            {role === 'ADMIN' && updateStatus && updateBadgeLabel(updateStatus.state) && (
              <button
                type="button"
                onClick={() => navigate('/settings')}
                className="rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800 hover:border-amber-500"
                aria-label="Open application update settings"
              >
                {updateBadgeLabel(updateStatus.state)}
              </button>
            )}
            <time className="text-sm tabular-nums text-ink-600" dateTime={now.toISOString()}>
              {clock}
            </time>
            <Badge tone="info">{ROLE_LABELS[session.user.role]}</Badge>
            <NavLink
              to="/account/password"
              onClick={(event) => handleNavigate(event, '/account/password')}
              className="max-w-[12rem] truncate text-sm font-medium text-ink-900 hover:text-brand-700"
              title="Change password"
            >
              {session.user.fullName}
            </NavLink>
            <button
              type="button"
              onClick={handleLock}
              aria-label="Lock session"
              title="Lock"
              className="flex h-9 w-9 items-center justify-center rounded-md text-ink-600 transition-colors hover:bg-brand-50 hover:text-brand-700"
            >
              <LockIcon className="h-5 w-5" />
            </button>
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-auto p-5">
          <Routes>
            <Route
              path="/"
              element={
                <Guarded permission="dashboard.view">
                  <DashboardScreen />
                </Guarded>
              }
            />
            <Route
              path="/sales"
              element={
                <Guarded permission="sales.create">
                  <SalesScreen />
                </Guarded>
              }
            />
            <Route
              path="/products"
              element={
                <Guarded permission="products.manage">
                  <ProductsScreen />
                </Guarded>
              }
            />
            <Route
              path="/inventory"
              element={
                <Guarded permission="inventory.view">
                  <InventoryScreen />
                </Guarded>
              }
            />
            <Route
              path="/history"
              element={
                <Guarded permission="history.viewOwn">
                  <HistoryScreen />
                </Guarded>
              }
            />
            <Route
              path="/reports"
              element={
                <Guarded permission="reports.view">
                  <ReportsScreen />
                </Guarded>
              }
            />
            <Route
              path="/users"
              element={
                <Guarded permission="users.manage">
                  <UsersScreen />
                </Guarded>
              }
            />
            <Route
              path="/settings"
              element={
                <Guarded permission="settings.manage">
                  <SettingsScreen />
                </Guarded>
              }
            />
            <Route path="/account/password" element={<ChangePasswordScreen />} />
            <Route path="*" element={<Navigate to={landing} replace />} />
          </Routes>
        </main>
      </div>

      <ConfirmDialog
        open={pending !== null}
        title="Unfinished order"
        message="You have an unfinished order. Leaving will clear it."
        confirmLabel="Leave and clear"
        cancelLabel="Stay on Sales"
        tone="danger"
        onConfirm={confirmPending}
        onCancel={() => setPending(null)}
      />
    </div>
  )
}
