import type { Permission } from '@shared/permissions'

/**
 * Pure navigation metadata (no React) so it can be unit-tested and reused
 * without pulling in the renderer bundle. Icons live in `navigation.ts`.
 */
export interface NavEntry {
  to: string
  label: string
  permission: Permission
  end?: boolean
}

/** Sidebar order and role visibility from ui-design §3 and §5. */
export const NAV_ENTRIES: NavEntry[] = [
  { to: '/', label: 'Dashboard', permission: 'dashboard.view', end: true },
  { to: '/sales', label: 'Sales', permission: 'sales.create' },
  { to: '/products', label: 'Products', permission: 'products.manage' },
  { to: '/inventory', label: 'Inventory', permission: 'inventory.view' },
  { to: '/history', label: 'History', permission: 'history.viewOwn' },
  { to: '/reports', label: 'Reports', permission: 'reports.view' },
  { to: '/users', label: 'Users', permission: 'users.manage' },
  { to: '/settings', label: 'Settings', permission: 'settings.manage' },
]

/** Screen titles for the top bar (ui-design §3). */
export const SCREEN_TITLES: Record<string, string> = {
  '/': 'Dashboard',
  '/sales': 'Sales',
  '/products': 'Products',
  '/inventory': 'Inventory',
  '/history': 'Sales History',
  '/reports': 'Reports',
  '/users': 'User Management',
  '/settings': 'System Settings',
  '/account/password': 'Change Password',
}

export function visibleNavEntries(permissions: readonly string[]): NavEntry[] {
  return NAV_ENTRIES.filter((entry) => permissions.includes(entry.permission))
}
