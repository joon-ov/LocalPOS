# Reference Materials

Place approved reference material here (screenshots of the target sales interface, brand guidance,
store logo, sample receipts).

## Current reference set

| File | What it is | Status |
|---|---|---|
| *(none yet)* | The brief refers to "my provided reference image" for the three-column Sales layout. That image was **not attached to the conversation** and is not present in the project directory. | ⚠️ Missing — **using placeholders for now** (owner decision, 2026-12-09) |

## Placeholder policy (active)

Until the reference image is supplied:

- **Sales layout reference:** no screenshot. The implementation will follow the written three-column
  specification in `specs/ui-design.md §6` (locked). Spacing/proportions will use the token defaults
  in that spec and can be reconciled when the image is provided.
- **Product images:** use a local branded placeholder asset (`assets/images/product-placeholder.*`,
  created at M0/M2) showing a neutral product silhouette on a teal-tinted background. Missing or
  unreadable product images also fall back to this same placeholder.
- **Store logo:** no default logo file is bundled. The built-in `₱` POS brand tile is the default
  mark in the app top bar, Settings preview and receipt header (OQ-41, `11-system-settings` 1.2).
  An uploaded logo replaces it at `userData/images/branding/logo.webp`; removing the logo deletes
  that file and restores the `₱` mark.
- **Demo/training images:** if demo seed data is loaded, it uses the same local placeholder (no
  remote images, no stock-photo downloads).

When the real reference image is provided, drop it here and the layout will be reconciled against it
without changing the three-column structure or the payment-below-cart rule.

## Rules for this folder

- Screenshots are evidence, not specification. Any behavior derived from them must be written into
  a spec before it is implemented.
- Do not place customer data, full receipt images, or personal information here.
