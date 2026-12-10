import { ModulePlaceholder } from '../components/ModulePlaceholder'
import {
  HistoryIcon,
  InventoryIcon,
  ProductsIcon,
  ReportsIcon,
  SalesIcon,
  SettingsIcon,
  UsersIcon,
} from '../components/ui/icons'

export function SalesScreen() {
  return (
    <ModulePlaceholder
      title="Sales"
      milestone="M4"
      description="The locked three-column POS screen: products, cart, and receipt."
      icon={<SalesIcon className="h-7 w-7" />}
    />
  )
}

export function ProductsScreen() {
  return (
    <ModulePlaceholder
      title="Products"
      milestone="M2"
      description="Product and category management."
      icon={<ProductsIcon className="h-7 w-7" />}
    />
  )
}

export function InventoryScreen() {
  return (
    <ModulePlaceholder
      title="Inventory"
      milestone="M3"
      description="Stock levels and the append-only movement ledger."
      icon={<InventoryIcon className="h-7 w-7" />}
    />
  )
}

export function HistoryScreen() {
  return (
    <ModulePlaceholder
      title="Sales History"
      milestone="M6"
      description="Search completed sales, view receipts and void with a reason."
      icon={<HistoryIcon className="h-7 w-7" />}
    />
  )
}

export function ReportsScreen() {
  return (
    <ModulePlaceholder
      title="Reports"
      milestone="M7"
      description="Sales, payment and product analytics."
      icon={<ReportsIcon className="h-7 w-7" />}
    />
  )
}

export function UsersScreen() {
  return (
    <ModulePlaceholder
      title="User Management"
      milestone="M8"
      description="Create users, reset passwords and deactivate accounts."
      icon={<UsersIcon className="h-7 w-7" />}
    />
  )
}

export function SettingsScreen() {
  return (
    <ModulePlaceholder
      title="System Settings"
      milestone="M8"
      description="Store profile, tax, security, backups and diagnostics."
      icon={<SettingsIcon className="h-7 w-7" />}
    />
  )
}
