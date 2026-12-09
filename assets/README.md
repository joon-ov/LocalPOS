# Assets

| Folder | Contents | Rules |
|---|---|---|
| `fonts/` | Bundled **Inter** variable `.woff2` (added in M0) | No remote font CDNs; the app is offline |
| `images/` | App icon, placeholder product image, empty-state illustrations | Local files only |

- No copyrighted brand assets are committed without permission.
- Product photos are **not** stored here at runtime; they are imported into the app's `userData`
  directory (see `specs/architecture.md §11`).
- Keep files small; the installer ships everything in this folder.
