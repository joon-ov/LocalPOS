# Reference Materials

Place approved reference material here (screenshots of the target sales interface, brand guidance,
store logo, sample receipts).

## Current reference set

| File | What it is | Status |
|---|---|---|
| *(none yet)* | The brief refers to "my provided reference image" for the three-column Sales layout. That image was **not attached to the conversation** and is not present in the project directory. | ⚠️ Missing |

## How the layout is currently specified

Because the image is unavailable, `specs/ui-design.md` specifies the Sales screen from the **written
description** in the brief, which is explicit about all three columns and the payment section. The
result is a faithful three-column teal/white layout, but exact spacing and card proportions cannot be
verified against the image.

**Action for the reviewer (OQ-01):** attach or drop the reference image into this folder before the
UI implementation milestone. The layout spec will then be reconciled against it; the three-column
structure itself will not change.

## Rules for this folder

- Screenshots are evidence, not specification. Any behavior derived from them must be written into
  a spec before it is implemented.
- Do not place customer data, full receipt images, or personal information here.
