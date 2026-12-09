# 03 — Glossary

Terms used consistently across the specification set.

| Term | Meaning |
|---|---|
| **Sale** | A completed sales transaction. Immutable once recorded, except for a void. |
| **Cart** | The in-progress, unsaved list of items on the Sales screen. Lives only in the renderer. |
| **Line item** | One product in a cart or sale: product reference, name snapshot, unit price snapshot, quantity, line total. |
| **Subtotal** | Sum of line totals before discount and tax. |
| **Discount** | A manual reduction applied to the sale (percentage or fixed amount). Not per-line in v1. |
| **Tax** | Configurable tax (default 12% VAT) computed on the discounted subtotal. |
| **Grand total** | `subtotal - discount + tax`, in centavos. |
| **Centavos** | The smallest currency unit used internally. ₱1.00 = 100 centavos. All money fields are integers. |
| **Receipt number** | Human-facing transaction identifier, `INV-YYYYMMDD-NNNN`, sequential per calendar day. |
| **Snapshot** | A copy of product name/SKU/price stored on a sale line at the moment of sale. |
| **Void** | Cancelling a completed sale. Restores stock, marks the sale `VOIDED`, keeps it in history for audit. (No refund/money-return flow in v1.) |
| **Inventory movement** | One immutable ledger entry explaining a stock change. |
| **Adjustment** | A manual inventory change (receive, damage, count correction) performed by Manager/Admin with a reason. |
| **Payment method** | `CASH`, `GCASH`, `MAYA`, or `CARD`. Recorded manually. |
| **Payment status** | `PAID` or `VOIDED` in v1. |
| **Session** | The logged-in operator's in-memory session (user, role, login time). Never persisted. |
| **Idle lock** | Automatic return to the login screen after a configured period of no interaction. |
| **RBAC** | Role-based access control: `ADMIN`, `MANAGER`, `CASHIER`. |
| **Tracked product** | A product whose stock is decremented on sale (`track_inventory = true`). |
| **Low stock** | `stock_qty <= low_stock_threshold` for a tracked, active product. |
| **Store profile** | Name, address, contact, TIN and logo shown on the app and receipts. |
