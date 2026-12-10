import type { Role } from './constants'

/**
 * UI-facing capability list derived from the constitution Art. 4 matrix.
 * It hides/disables UI only; the main process re-checks the role.
 */
export const PERMISSIONS = [
  'dashboard.view',
  'sales.create',
  'sales.void',
  'discount.aboveCap',
  'receipt.viewOwn',
  'receipt.viewAll',
  'history.viewOwn',
  'history.viewAll',
  'reports.view',
  'products.manage',
  'products.delete',
  'inventory.view',
  'inventory.adjust',
  'users.manage',
  'settings.manage',
  'backup.manage'
] as const

export type Permission = (typeof PERMISSIONS)[number]

const CASHIER: Permission[] = [
  'dashboard.view',
  'sales.create',
  'receipt.viewOwn',
  'history.viewOwn'
]

const MANAGER: Permission[] = [
  ...CASHIER,
  'sales.void',
  'discount.aboveCap',
  'receipt.viewAll',
  'history.viewAll',
  'reports.view',
  'products.manage',
  'inventory.view',
  'inventory.adjust'
]

const ADMIN: Permission[] = [...MANAGER, 'products.delete', 'users.manage', 'settings.manage', 'backup.manage']

const MATRIX: Record<Role, Permission[]> = {
  CASHIER,
  MANAGER,
  ADMIN
}

export function permissionsForRole(role: Role): Permission[] {
  return [...MATRIX[role]]
}

export function roleHasPermission(role: Role, permission: Permission): boolean {
  return MATRIX[role].includes(permission)
}
