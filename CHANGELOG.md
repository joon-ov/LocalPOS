# Changelog

## 0.1.0 (2026-12-17)

Initial release candidate of the POS System (M0–M9).

### Added
- Electron + React + TypeScript desktop app with offline local SQLite (`node:sqlite`) storage.
- First-run setup wizard and local authentication (Admin/Manager/Cashier roles, lockout, idle lock, password change).
- Product and category management with image import and archive/restore.
- Inventory ledger, stock adjustments, movement history, and reconciliation.
- Sales POS with locked three-column layout, cart pricing, manual payment recording (Cash/GCash/Maya/Credit-Debit Card), and digital receipts.
- Receipt export to PDF/PNG via save dialog (no print dialog/printer integration).
- Sales history with filters, receipt view, role-scoped access, void (Manager/Admin), and CSV export.
- Dashboard and reports (summary, payments, top products, categories, time series, cashier performance, inventory snapshot) with CSV export.
- User management, system settings, manual backup/restore, diagnostics, and inventory reconcile.
- Automated tests: unit/integration (Vitest) and Playwright Electron E2E.

### Constraints
- GUI-only. No hardware integration. No external payment processing. Digital receipts only. Offline by default.
