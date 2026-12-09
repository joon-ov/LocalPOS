# Phase 3 — Specification Review

**Review date:** 2026-12-09 · **Reviewer:** AI development agent · **Approver:** Project owner
**Subject:** `specs/constitution.md`, `specs/requirements.md`, `specs/architecture.md`,
`specs/database-design.md`, `specs/ui-design.md`, `specs/implementation-plan.md`,
`specs/features/01…11`, `docs/*`

---

## 1. How this review was performed

Every module in the brief was mapped to a feature specification and checked against four lenses:

1. **Coverage** — is every required module and every bullet in the brief represented by a testable
   requirement?
2. **Consistency** — do the documents agree on money, tax, discount order, stock, receipts, roles and
   dates? Conflicts are recorded in §4 with their resolution.
3. **Compliance** — is the hardware limitation respected everywhere, and is the approved Sales layout
   preserved?
4. **Completeness** — what is missing, ambiguous, or silently assumed? Recorded in §6 and §7.

Totals: **11 modules, 197 functional requirements, 144 acceptance criteria, 40 open questions
(consolidated into 12 decisions for approval).**

## 2. Coverage verification

| Brief requirement | Covered by | Verdict |
|---|---|---|
| Sales transaction processing | R-03, feature 03, architecture §7 | ✅ |
| Product management | R-04, feature 04 | ✅ |
| Shopping cart management | R-03, feature 03 §4.3 | ✅ |
| Manual payment recording | R-06, feature 06 | ✅ |
| Digital receipt generation | R-07, feature 07 | ✅ |
| Inventory management | R-05, feature 05 | ✅ |
| Sales history | R-08, feature 08 | ✅ |
| Sales reports and analytics | R-09, feature 09 | ✅ |
| User authentication and management | R-01 + R-10, features 01 + 10 | ✅ |
| Login and Authentication module | feature 01 | ✅ |
| Dashboard module | feature 02 | ✅ |
| Sales/POS interface module | feature 03 | ✅ |
| Product Management module | feature 04 | ✅ |
| Inventory Management module | feature 05 | ✅ |
| Payment Management module | feature 06 | ✅ |
| Digital Receipt module | feature 07 | ✅ |
| Sales History module | feature 08 | ✅ |
| Reports and Analytics module | feature 09 | ✅ |
| User Management module | feature 10 | ✅ |
| System Settings module | feature 11 | ✅ |
| Three-column Sales layout | `ui-design.md §6` (locked) | ✅ (image missing — G-01) |
| Payment options below cart | `ui-design.md §6.4`, FR-SALES-02 | ✅ |
| Teal-green/white theme | `ui-design.md §2` | ✅ |
| No scanners/printers/drawers/terminals/gateways | §5 below | ✅ |

Cross-cutting requirements (X-01…X-10) are implemented by `architecture.md` (§6 money, §7
transactions, §9 auth, §8 errors) and `ui-design.md` (§8–9 states, keyboard, accessibility). NFRs are
mapped in `traceability.md §3`.

## 3. Review findings — summary

| Category | Result |
|---|---|
| Conflicting requirements | **6 real conflicts found, all resolved** (CR-01…CR-06); **4 ambiguities resolved by decision** (CR-07…CR-10) |
| Missing modules | None |
| Hardware limitation violations | None |
| Layout deviations from the brief | None in the written layout; reference image unavailable (G-01) |
| Missing requirements | 3 product gaps (G-01…G-03) and 4 deliberate exclusions requiring confirmation (G-04…G-07) |
| Decisions needing owner input | 12 (D-01…D-12); sensible defaults proposed |

## 4. Conflicts and ambiguities — resolutions

| ID | Tension | Resolution (in the specs) |
|---|---|---|
| CR-01 | The brief demands a fixed three-column layout; screens vary in size | Layout is fixed at ≥ 1180×720; below that a blocking overlay asks the user to enlarge the window. **No reflow into a different design.** (`ui-design.md §3, §6.1`) |
| CR-02 | Receipt must show a "payment status", but payment is only recorded | Status is **derived**: `COMPLETED → PAID`, `VOIDED → VOIDED`. No unpaid/partial state exists in v1. Explicitly recorded in `06-payment §4` and `database-design §4`. |
| CR-03 | Receipts must be immutable, but the store profile is editable | **Letterhead rule:** line items, prices, payment data and totals are immutable snapshots; the store header (name/address/TIN/logo) always reflects the current profile. Documented in `11-settings §1`; OQ-37 offers the alternative. |
| CR-04 | Discount and tax order is not stated in the brief | Fixed order: subtotal → discount → taxable base → tax → total. Encoded once in `architecture §6` and enforced by a DB CHECK. |
| CR-05 | The discount cap is simple for percentages, ambiguous for fixed amounts | The cap is evaluated as the *effective* percentage (`discount ÷ subtotal`). At subtotal 0 the only permitted discount is 0. (`03-sales VR-SALES-09`) |
| CR-06 | Voiding restores stock — including archived or untracked products? | Tracked products are restocked even if archived (movement recorded on the archived product). Untracked lines restore nothing. (`08-history FR-HIST-12`, VR-HIST-06/07) |
| CR-07 | "Inventory is managed by adjustments" vs. entering stock when creating a product | Initial stock is allowed at creation and is recorded as an `INITIAL` movement, so the ledger remains complete. (`04-products FR-PROD-07`, `05-inventory`) |
| CR-08 | Idle lock vs. unsaved form data | Security wins: the idle timer is not suppressed. Unsaved dialogs are discarded on lock; the login screen explains the lock. Users are warned before opening destructive/long forms? No — instead, forms are short and save explicitly. Documented risk; see R-05-adjacent note in §8. |
| CR-09 | Receipt numbering gaps | Allocation is inside the sale transaction, so a failed sale consumes no number. Voids keep their number permanently. Unique index prevents duplicates. (`database-design §4`) |
| CR-10 | Parsing cashier money input with commas | Comma is always a thousands separator; period is always the decimal separator. `12,5` is rejected as ambiguous rather than guessed. (`architecture §6`) |
| CR-11 | "Gross" vs "Net" sales is ambiguous without refunds | "Net Sales" is relabeled **Sales excl. tax** in the UI to avoid implying returns. (`09-reports FR-REP-04`, OQ-32) |
| CR-12 | Privacy of other cashiers' sales vs. receipt access | Cashiers see only their own sales for the current local day; Managers/Admins see all. Enforced in main, not in the UI. (`constitution §4`, `08-history §3`) |

## 5. Hardware and integration compliance audit

| Module | Scanner | Printer | Cash drawer | Card terminal | Gateway | Network | Verdict |
|---|:--:|:--:|:--:|:--:|:--:|:--:|---|
| Login/Auth | — | — | — | — | — | none | ✅ |
| Dashboard | — | — | — | — | — | none | ✅ |
| Sales/POS | no input beyond keyboard/mouse | no | no | no | no | none | ✅ |
| Products | image file import only | no | — | — | — | none | ✅ |
| Inventory | manual counts | no labels | no | — | — | none | ✅ |
| Payments | no QR/camera/NFC | no | no | **no** | **no** | none | ✅ |
| Receipt | — | **no print API, no print dialog**; PDF/PNG file export only | — | — | — | none | ✅ |
| History | — | no | — | — | — | none | ✅ |
| Reports | — | no | — | — | — | none | ✅ |
| Users | — | — | — | — | — | none | ✅ |
| Settings | logo file import only | **no printer settings exist** | — | — | — | none | ✅ |

Enforcement beyond prose: `constitution.md` Article 2 and 8, `AGENTS.md` hard rules, ADR-012
(no network), a dependency allow-list, a bundle scan test for network APIs, and a test-spy assertion
that no print API is called during export.

**Deliberate omissions that could be mistaken for gaps:** no barcode field is treated as a scanner
integration (SKU is typed); no receipt "reprint" exists (view/export only); no drawer-kick, cash
count, or terminal handshake exists anywhere.

## 6. Missing requirements and gaps

| ID | Gap | Severity | Recommendation |
|---|---|---|---|
| G-01 | The **reference image** for the Sales interface is not in the repository or conversation | Medium | **Resolved for now:** use placeholders (owner decision 2026-12-09). The written layout already satisfies every listed element; if a reference image is supplied later, reconcile spacing/proportions only (structure locked). |
| G-02 | The **audit log is written but has no viewer screen** | Low | Accept for v1 (forensics via SQLite/support). Add a read-only Audit screen in a later version if desired. |
| G-03 | No **bulk product import** (CSV) | Low | Out of scope; catalog entry is manual in v1. |
| G-04 | No **end-of-shift cash count / Z-report** | Medium | Not requested explicitly. Reports cover sales totals; a cash-drawer count is a hardware-adjacent workflow and is excluded. Confirm this is acceptable (D-07). |
| G-05 | No **refund with money returned** — voids only | Medium | Confirm the void-only policy (D-05). A refund flow needs a separate spec. |
| G-06 | No **unpaid/credit ("utang") sales** | Medium | Confirm out of scope (D-06). |
| G-07 | **Windows packaging** is configured but cannot be tested on this macOS host | Medium | Accept macOS as the v1 acceptance platform; Windows is a release blocker only if Windows delivery is required now (D-11). |
| G-08 | **Data retention/purge** is indefinite; no archive/export-all | Low | Intentional for a POS ledger. Backups are the operator's responsibility. |
| G-09 | **Concurrency** is single-session by design | Low | Matches the workstation constraint (C-06). |
| G-10 | **Cash-denomination rounding** (e.g. 25-centavo coins) is not modeled | Low | PHP has 1-centavo units; no rounding rule is needed. Revisit only if the store rounds cash. |

## 7. Decisions requiring your approval

Defaults are proposed so implementation can proceed immediately if you approve them. Answer only the
ones you want to change.

| ID | Decision | Proposed default | Blocks | Impact if changed |
|---|---|---|---|---|
| D-01 | Reference image for the Sales layout | **Placeholders for now** (owner decision 2026-12-09). Proceed from the written three-column spec; reconcile when/if image is supplied | M4 UI polish | Cosmetic only; structure stays |
| D-02 | Tax model | 12% VAT, **exclusive**, configurable 0–50%, toggle for inclusive | M4 | Pricing math and receipt labels |
| D-03 | Split payments | Out of scope in v1 | M5 | New payment data model + UI |
| D-04 | Discount approval above the cashier cap | Hard block; no manager-override PIN | M4 | Adds an override flow and audit |
| D-05 | Refunds | Out of scope; void only, stock restored, no money movement recorded | M6 | Requires a refund spec and money-out records |
| D-06 | Unpaid/credit sales | Out of scope; every sale is PAID or VOIDED | M5 | Adds PENDING state, receivable tracking |
| D-07 | End-of-shift cash count / Z-report | Out of scope; Reports cover totals | M7 | New cash-count module |
| D-08 | Initial stock at product creation | Allowed, recorded as `INITIAL` movement | M2 | Forces a separate adjustment step |
| D-09 | Login lockout + idle lock | 5 attempts / 60 s; idle lock 15 min (5–120, cannot disable) | M1 | Security policy + settings ranges |
| D-10 | Audit log viewer | Not in v1 (log written, no screen) | M8 | Adds a read-only screen |
| D-11 | Windows delivery | macOS acceptance first; Windows package built but untested until a host is available | M9 | Blocks release if Windows is required now |
| D-12 | Multiple Admins allowed | Yes, with a last-active-Admin guard | M8 | Single-admin constraint |

All 40 granular open questions remain in their feature specs with proposed defaults; the table above
groups the ones that change visible behavior.

## 8. Residual risks carried into implementation

| Risk | Note |
|---|---|
| Native SQLite module rebuild (R-01) | Verified first in M0 before any feature work; adapter fallback documented |
| Reference image mismatch (R-02) | Structure is locked; only visual proportions could differ |
| Scope pressure for refunds/credit sales (R-03) | Constitution requires an amendment, not an improvised feature |
| Idle lock discarding unsaved edits (CR-08) | Accepted; forms are short and explicitly saved. Can be revisited after approval |
| Timezone errors (R-05) | Single range helper + midnight tests, applied everywhere |
| Windows packaging untested (R-09) | Tracked as a release blocker only if required |

## 9. What is intentionally **not** in the specification

Restated so approval is unambiguous: no barcode scanning, no receipt printer, no cash drawer, no card
terminal, no payment gateway, no QR/payment API, no network or cloud, no telemetry, no auto-update, no
multi-terminal sync, no customer/loyalty, no supplier/purchase orders, no refunds, no split tender, no
unpaid sales, no multi-currency, no printing of any kind.

## 10. Approval

Reply with either:

**A. Approve as proposed**
> "Approved. Proceed with all proposed defaults (D-01…D-12)."

**B. Approve with changes**
> List the decision IDs you want changed and the value you want. Example:
> "D-02 inclusive tax; D-05 refunds needed later; everything else as proposed."

**C. Request revisions**
> Name the document/section and what must change. Implementation will not start until re-reviewed.

On approval, the specs move to **Approved**, `implementation-plan.md` M0 begins, and no application
code is written before that point.

### Sign-off

| Document | Version | Approved? |
|---|---|---|
| constitution.md | 1.0 | ☐ |
| requirements.md | 1.0 | ☐ |
| architecture.md | 1.0 | ☐ |
| database-design.md | 1.0 | ☐ |
| ui-design.md | 1.0 | ☐ |
| implementation-plan.md | 1.0 | ☐ |
| features/01–11 | 1.0 | ☐ |
| Decisions D-01…D-12 | — | ☐ |

**Reviewer signature:** ____________________  **Date:** ____________
