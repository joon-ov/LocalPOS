import { describe, expect, it } from 'vitest'
import {
  PERMISSIONS,
  permissionsForRole,
  roleHasPermission,
} from '../../src/shared/permissions'
import { visibleNavEntries } from '../../src/renderer/app/nav-config'

describe('permission matrix (constitution Art. 4)', () => {
  it('keeps every permission for Admin', () => {
    expect(new Set(permissionsForRole('ADMIN'))).toEqual(new Set(PERMISSIONS))
  })

  it('gives Cashier only the selling capabilities', () => {
    const cashier = permissionsForRole('CASHIER')
    expect(cashier).toEqual(
      expect.arrayContaining(['dashboard.view', 'sales.create', 'receipt.viewOwn', 'history.viewOwn']),
    )
    expect(roleHasPermission('CASHIER', 'sales.void')).toBe(false)
    expect(roleHasPermission('CASHIER', 'products.manage')).toBe(false)
    expect(roleHasPermission('CASHIER', 'reports.view')).toBe(false)
    expect(roleHasPermission('CASHIER', 'users.manage')).toBe(false)
    expect(roleHasPermission('CASHIER', 'settings.manage')).toBe(false)
  })

  it('gives Manager operations but no user or system administration', () => {
    expect(roleHasPermission('MANAGER', 'sales.void')).toBe(true)
    expect(roleHasPermission('MANAGER', 'products.manage')).toBe(true)
    expect(roleHasPermission('MANAGER', 'inventory.adjust')).toBe(true)
    expect(roleHasPermission('MANAGER', 'reports.view')).toBe(true)
    expect(roleHasPermission('MANAGER', 'users.manage')).toBe(false)
    expect(roleHasPermission('MANAGER', 'settings.manage')).toBe(false)
    expect(roleHasPermission('MANAGER', 'backup.manage')).toBe(false)
  })

  it('returns a copy that cannot mutate the matrix', () => {
    const copy = permissionsForRole('CASHIER')
    copy.push('users.manage')
    expect(roleHasPermission('CASHIER', 'users.manage')).toBe(false)
  })
})

describe('sidebar visibility', () => {
  it('renders only permitted nav items, in order', () => {
    expect(visibleNavEntries(permissionsForRole('CASHIER')).map((item) => item.label)).toEqual([
      'Dashboard',
      'Sales',
      'History',
    ])
    expect(visibleNavEntries(permissionsForRole('MANAGER')).map((item) => item.label)).toEqual([
      'Dashboard',
      'Sales',
      'Products',
      'Inventory',
      'History',
      'Reports',
    ])
    expect(visibleNavEntries(permissionsForRole('ADMIN')).map((item) => item.label)).toEqual([
      'Dashboard',
      'Sales',
      'Products',
      'Inventory',
      'History',
      'Reports',
      'Users',
      'Settings',
    ])
  })

  it('renders nothing for a session with no permissions', () => {
    expect(visibleNavEntries([])).toEqual([])
  })
})
