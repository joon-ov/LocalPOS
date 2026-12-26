# Source

Application code. **M0 (scaffold) is implemented**; product features land milestone by milestone.
Module boundaries follow `specs/architecture.md §3`.

```
src/
  main/       Electron main process
    index.ts      app lifecycle, single-instance lock, window, menu, CSP/network guards
    logger.ts     rotating `app.log` writer
    db/           connection + pragmas, migration runner, transactions, DatabasePort
    ipc/          trusted-sender guard, Result envelope, channel registration
    services/     business rules (settings.service.ts in M0)
    repositories/ prepared SQL only (added per domain)
  preload/    contextBridge: exposes the frozen `window.pos` API
  renderer/
    app/            entry, root component, Tailwind tokens (M0 placeholder)
    screens/        login, dashboard, sales, products, inventory, history,
                    reports, users, settings (per milestone)
    components/     ui primitives + sales-specific components
    stores/         cart, session, toast
    lib/            typed api client, formatters
  shared/     types, constants, money helpers, errors (Zod schemas and pricing next)
```

## Non-negotiables

- Renderer: no Node, no filesystem, no database, no direct `ipcRenderer`.
- Main: every handler is guarded (trusted sender → session/role → Zod) and returns the `Result`
  envelope. M0 wires the sender guard for the two public channels; session/role arrive in M1.
- `shared/pricing.ts` is the only pricing implementation (M4).
- Money is integer centavos, always.

## M0 public IPC surface

| Channel | Purpose |
|---|---|
| `app.info` | App version, schema version, SQLite version, DB path, store name, `storeLogoPath` |
| `onboarding.status` | `{ needsSetup }` based on active Admin count |
