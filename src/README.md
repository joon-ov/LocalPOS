# Source (planned — no code yet)

Application code starts at **M0** after specification approval. This tree documents the approved
module boundaries from `specs/architecture.md §3`.

```
src/
  main/       Electron main process
    index.ts        app lifecycle, single-instance lock, window, menu
    ipc/            one handler file per domain: parse → service → envelope
    services/       business rules (auth, user, product, image, inventory, sale,
                    receipt, report, settings, backup, audit)
    repositories/   prepared SQL only
    db/             connection, pragmas, migration runner, transactions
  preload/    contextBridge: exposes the frozen `window.pos` API
  renderer/   React UI
    app/            layout, router, providers
    screens/        login, dashboard, sales, products, inventory, history,
                    reports, users, settings
    components/     ui primitives + sales-specific components
    stores/         cart, session, toast
    lib/            typed api client, formatters
  shared/     types, Zod schemas, pricing, money, constants, errors
```

## Non-negotiables

- Renderer: no Node, no filesystem, no database, no direct `ipcRenderer`.
- Main: every handler is guarded (session, role, Zod) and returns the `Result` envelope.
- `shared/pricing.ts` is the only pricing implementation.
- Money is integer centavos, always.
