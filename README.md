# POS System — GUI-Based Point of Sale

An offline, single-station, desktop Point-of-Sale application for retail use. Sales, products,
inventory, payments recording, digital receipts, history, reporting, authentication and user
management — all through the graphical interface, with **no hardware integration of any kind**.

> **Status: Phase 1–3 complete (specification). Application code not started.**
> Implementation begins only after the specification is reviewed and approved.
> See [`specs/review/phase-3-review.md`](specs/review/phase-3-review.md).

---

## 1. What this is

| | |
|---|---|
| Type | GUI desktop application (Electron window), offline, single workstation |
| Users | Admin, Manager, Cashier (role-based) |
| Data | Local SQLite database file on the workstation |
| Network | Not required at runtime. No cloud, no payment gateway, no telemetry |
| Hardware | None. No scanners, printers, drawers, or card terminals |

## 2. Hardware & integration constraints (non-negotiable)

The following are **explicitly out of scope** and must never be added without a written
specification change: barcode scanners, receipt printers, cash drawers, physical card terminals,
payment gateways, and any automatic hardware communication.

Payment methods (Cash, GCash, Maya, Credit/Debit Card) are **recorded manually** by the cashier.
Receipts are **rendered digitally** inside the application.

## 3. Documentation map

```
specs/
  constitution.md          Governing principles, non-negotiables, definition of done
  requirements.md          Product scope, module requirements, NFRs, open questions
  architecture.md          Stack, process model, IPC contracts, security, error strategy
  database-design.md       Full logical schema, DDL, indexes, integrity rules, migrations
  ui-design.md             Design tokens, shell, and the approved three-column Sales layout
  implementation-plan.md   Milestones, build order, test gates, risks
  features/                One specification per system module
  review/                  Phase 3 review report + requirement traceability matrix
docs/
  00-environment-report.md Verified toolchain on this machine
  01-technology-stack.md   Stack recommendation and rationale
  02-decisions.md          Architecture decision records (ADRs)
  03-glossary.md           Shared vocabulary
  reference/               Reference material (screenshots, notes)
```

## 4. Proposed stack (short form)

Electron 45 · React 19 · TypeScript 7 · Vite 8 (`electron-vite`) · Tailwind CSS 4 ·
SQLite (`better-sqlite3`) · Zustand · Zod · Recharts · Vitest · Playwright.
Full rationale and rejected alternatives: [`docs/01-technology-stack.md`](docs/01-technology-stack.md).

## 5. Planned repository layout

```
src/
  main/       Electron main process — windows, IPC handlers, services, database access
  preload/    contextBridge surface exposed to the renderer (the only IPC entry point)
  renderer/   React UI (screens, components, state, styling)
  shared/     Types, Zod schemas, constants, money helpers shared by all three
database/
  migrations/ Versioned SQL migrations
  seeds/      First-run and demo seed data
tests/
  unit/       Pure logic, money math, validation
  integration/ Services against a temporary SQLite database
  e2e/        Playwright driving the real Electron app
assets/       App icons, logo, placeholder product images
docs/         Engineering notes and decisions
specs/        Specifications (source of truth)
```

## 6. How to proceed

1. Read the Phase 3 review and answer the open questions (or accept the proposed defaults).
2. Approve the specification.
3. Implementation starts at Milestone M0 (scaffold) per `specs/implementation-plan.md`.
