import type { ComponentType, SVGProps } from 'react'
import { NAV_ENTRIES, visibleNavEntries } from './nav-config'
import type { NavEntry } from './nav-config'
import {
  DashboardIcon,
  HistoryIcon,
  InventoryIcon,
  ProductsIcon,
  ReportsIcon,
  SalesIcon,
  SettingsIcon,
  UsersIcon,
} from '../components/ui/icons'

export { SCREEN_TITLES } from './nav-config'

export interface NavItem extends NavEntry {
  icon: ComponentType<SVGProps<SVGSVGElement>>
}

const ICONS: Record<string, ComponentType<SVGProps<SVGSVGElement>>> = {
  '/': DashboardIcon,
  '/sales': SalesIcon,
  '/products': ProductsIcon,
  '/inventory': InventoryIcon,
  '/history': HistoryIcon,
  '/reports': ReportsIcon,
  '/users': UsersIcon,
  '/settings': SettingsIcon,
}

/** Sidebar order and role visibility from ui-design §3 and §5. */
export const NAV_ITEMS: NavItem[] = NAV_ENTRIES.map((entry) => {
  const icon = ICONS[entry.to]
  if (!icon) throw new Error(`Missing navigation icon for ${entry.to}`)
  return { ...entry, icon }
})

export function visibleNavItems(permissions: readonly string[]): NavItem[] {
  return visibleNavEntries(permissions).map((entry) => {
    const icon = ICONS[entry.to]
    if (!icon) throw new Error(`Missing navigation icon for ${entry.to}`)
    return { ...entry, icon }
  })
}
