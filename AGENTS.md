# Agent Instructions — POS System

This repository follows **Spec-Driven Development**. Specifications are the source of truth.

## Hard rules

1. **Read before writing.** Before changing behavior, read `specs/constitution.md`, the relevant
   feature spec in `specs/features/`, and `specs/architecture.md`.
2. **No hardware.** Never add barcode scanners, receipt printers, cash drawers, card terminals,
   payment gateways, serial/USB/HID device access, or any automatic hardware communication.
   Payment is recorded manually; receipts are digital only.
3. **Do not change the approved Sales layout.** The three-column layout in `specs/ui-design.md`
   (product grid / cart / receipt preview) is locked. Changes require an approved spec change.
4. **No invented requirements.** If something is unspecified, add it to the Open Questions section
   of the relevant spec and ask. Do not silently implement it.
5. **Spec ↔ code must stay in sync.** If approved behavior changes, update the spec in the same
   change set and bump the spec version + changelog.
6. **Money is integer centavos.** Never use floats for money. See `specs/architecture.md §6`.
7. **All database access happens in the main process**, behind services and Zod-validated IPC
   handlers. The renderer never touches Node APIs or the filesystem.

## Workflow

- One module at a time, in the order defined in `specs/implementation-plan.md`.
- Definition of Done: acceptance criteria pass, validation and error paths tested, no hardware
  integration introduced, docs updated. Never mark a feature complete while any AC fails.
- Verification commands (once scaffolded): `npm run typecheck`, `npm run lint`, `npm test`,
  `npm run test:e2e`, `npm run build`.

## Key documents

| Document | Purpose |
|---|---|
| `specs/constitution.md` | Principles, permissions matrix, definition of done |
| `specs/requirements.md` | Scope, module requirements, NFRs, open questions |
| `specs/architecture.md` | Stack, process model, IPC contracts, money, errors |
| `specs/database-design.md` | Schema, DDL, indexes, migrations |
| `specs/ui-design.md` | Tokens, app shell, locked three-column Sales screen |
| `specs/implementation-plan.md` | Build order, milestones, gates |
| `specs/review/phase-3-review.md` | Conflicts, coverage, approval questions |
