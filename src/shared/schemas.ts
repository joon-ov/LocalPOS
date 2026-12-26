import { z } from 'zod'
import { MAX_MONEY_CENTAVOS } from './money'
import { DATE_RANGE_PRESETS } from './date-range'
import {
  ADJUSTMENT_TYPES,
  DISCOUNT_TYPES,
  INVENTORY_MOVEMENT_TYPES,
  PAYMENT_METHODS,
} from './constants'
import {
  CASH_MISSING_MESSAGE,
  CASH_TOO_LARGE_MESSAGE,
  MAX_CART_LINES,
  MAX_LINE_QUANTITY,
  MAX_PAYMENT_REFERENCE_LENGTH,
  paymentReferenceError,
} from './sales'
import { RECEIPT_FORMATS } from './receipt'
import {
  MOVEMENT_PAGE_SIZE,
  MOVEMENT_REASON_MAX_LENGTH,
  MOVEMENT_REASON_MIN_LENGTH,
  isValidDayKey,
} from './inventory'
import {
  CATEGORY_NAME_MAX_LENGTH,
  MAX_STOCK_QUANTITY,
  PRODUCT_IMAGE_PATH_PATTERN,
  PRODUCT_NAME_MAX_LENGTH,
  PRODUCT_THUMB_PATH_PATTERN,
  SKU_MAX_LENGTH,
  UNCATEGORIZED_CATEGORY_ID,
  categoryNameError,
  productNameError,
  skuError,
} from './products'
import {
  MAX_VARIANTS_PER_GROUP,
  MIN_VARIANTS_ON_CREATE,
  OPTION_AXIS_MAX_LENGTH,
  VARIANT_GROUP_NAME_MAX_LENGTH,
  VARIANT_LABEL_MAX_LENGTH,
  groupNameError,
  optionAxisError,
  variantLabelError,
} from './variants'

/**
 * Zod schemas for IPC inputs (architecture §4.2).
 * The same schemas validate in the renderer (early feedback) and in main
 * (authoritative). Field paths are stable so forms can map errors.
 */

export const USERNAME_MIN_LENGTH = 3
export const USERNAME_MAX_LENGTH = 32
export const PASSWORD_MAX_LENGTH = 128
export const STORE_NAME_MAX_LENGTH = 80

const passwordField = z
  .string()
  .min(1, 'Enter a password.')
  .max(PASSWORD_MAX_LENGTH, 'Use at most 128 characters.')

export const usernameSchema = z
  .string()
  .trim()
  .min(USERNAME_MIN_LENGTH, 'Use at least 3 characters.')
  .max(USERNAME_MAX_LENGTH, 'Use at most 32 characters.')
  .regex(/^[A-Za-z0-9._-]+$/, 'Use letters, numbers, dots, underscores or hyphens.')

export const loginInputSchema = z.object({
  username: z.string().min(1, 'Enter your username.').max(64, 'That username is too long.'),
  password: z.string().min(1, 'Enter your password.').max(PASSWORD_MAX_LENGTH)
})

export const storeProfileInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Store name is required.')
    .max(STORE_NAME_MAX_LENGTH, 'Use at most 80 characters.'),
  address: z.string().trim().max(200, 'Use at most 200 characters.').default(''),
  contact: z.string().trim().max(80, 'Use at most 80 characters.').default(''),
  tin: z.string().trim().max(40, 'Use at most 40 characters.').default('')
})

export const setupInputSchema = z.object({
  store: storeProfileInputSchema,
  admin: z
    .object({
      fullName: z
        .string()
        .trim()
        .min(2, 'Use at least 2 characters.')
        .max(80, 'Use at most 80 characters.'),
      username: usernameSchema,
      password: passwordField,
      confirmPassword: passwordField
    })
    .refine((value) => value.password === value.confirmPassword, {
      message: 'Passwords do not match.',
      path: ['confirmPassword']
    })
})

export const changePasswordInputSchema = z
  .object({
    currentPassword: z.string().max(PASSWORD_MAX_LENGTH).optional(),
    newPassword: passwordField,
    confirmPassword: passwordField
  })
  .refine((value) => value.newPassword === value.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword']
  })

export type LoginInput = z.infer<typeof loginInputSchema>
export type StoreProfileInput = z.infer<typeof storeProfileInputSchema>
export type SetupInput = z.infer<typeof setupInputSchema>
export type ChangePasswordInput = z.infer<typeof changePasswordInputSchema>

// ------------------------------------------------------------
// M2 — categories, products and images
// ------------------------------------------------------------

/** Turns a domain rule into a single Zod string issue. */
function ruleString(label: string, max: number, check: (value: string) => string | null) {
  return z
    .string()
    .max(max, `Use at most ${max} characters.`)
    .superRefine((value, ctx) => {
      const message = check(value)
      if (message) ctx.addIssue({ code: 'custom', message })
    })
    .transform((value) => value.trim())
    .refine((value) => value.length > 0, `${label} is required.`)
}

export const categoryNameSchema = ruleString(
  'Category name',
  CATEGORY_NAME_MAX_LENGTH,
  categoryNameError,
)

export const categoryCreateInputSchema = z.object({
  name: categoryNameSchema,
})

/**
 * Category ids include the fixed seeded Uncategorized bucket, whose id is
 * deliberately all zeros and therefore not a valid RFC 4122 UUID.
 */
const categoryIdSchema = z
  .string()
  .refine(
    (value) =>
      value === UNCATEGORIZED_CATEGORY_ID || z.string().uuid().safeParse(value).success,
    'Choose a valid category.',
  )

export const categoryUpdateInputSchema = z.object({
  id: categoryIdSchema,
  name: categoryNameSchema,
})

export const categorySetActiveInputSchema = z.object({
  id: categoryIdSchema,
  active: z.boolean(),
})

export const categoriesListInputSchema = z.object({
  includeArchived: z.boolean().optional(),
})

const productNameSchema = ruleString('Product name', PRODUCT_NAME_MAX_LENGTH, productNameError)
const skuSchema = ruleString('SKU', SKU_MAX_LENGTH, skuError)

const imagePathSchema = z
  .string()
  .regex(PRODUCT_IMAGE_PATH_PATTERN, 'Use an imported product image.')
  .nullable()
  .optional()
const thumbPathSchema = z
  .string()
  .regex(PRODUCT_THUMB_PATH_PATTERN, 'Use an imported product image.')
  .nullable()
  .optional()

function validateImagePair(
  value: { imagePath?: string | null; thumbPath?: string | null },
  ctx: z.RefinementCtx,
): void {
  const hasImage = Boolean(value.imagePath)
  const hasThumb = Boolean(value.thumbPath)
  if (hasImage !== hasThumb) {
    ctx.addIssue({
      code: 'custom',
      path: ['imagePath'],
      message: 'Choose the image again.',
    })
  }
}

const productFields = {
  name: productNameSchema,
  sku: skuSchema,
  categoryId: categoryIdSchema,
  priceCentavos: z
    .number()
    .int('Enter a price like 120.00.')
    .min(0, 'Enter a price like 120.00.')
    .max(MAX_MONEY_CENTAVOS, 'That price is too high.'),
  costCentavos: z
    .number()
    .int('Enter a cost like 45.00.')
    .min(0, 'Enter a cost like 45.00.')
    .max(MAX_MONEY_CENTAVOS, 'That cost is too high.')
    .default(0),
  lowStockThreshold: z
    .number()
    .int('Enter a whole number.')
    .min(0, 'The threshold cannot be negative.')
    .max(MAX_STOCK_QUANTITY, 'That threshold is too high.')
    .optional(),
  trackInventory: z.boolean().default(true),
  isActive: z.boolean().default(true),
  imagePath: imagePathSchema,
  thumbPath: thumbPathSchema,
}

export const productCreateInputSchema = z
  .object({
    ...productFields,
    initialStock: z
      .number()
      .int('Enter a whole number.')
      .min(0, 'Initial stock cannot be negative.')
      .max(MAX_STOCK_QUANTITY, 'That stock quantity is too high.')
      .default(0),
  })
  .superRefine(validateImagePair)

export const productUpdateInputSchema = z
  .object({
    id: z.string().uuid(),
    ...productFields,
  })
  .superRefine(validateImagePair)

export const productIdInputSchema = z.object({
  id: z.string().uuid(),
})

export const productSetActiveInputSchema = z.object({
  id: z.string().uuid(),
  active: z.boolean(),
})

export const productsListInputSchema = z.object({
  query: z.string().max(100).optional(),
  categoryId: categoryIdSchema.optional(),
  active: z.boolean().optional(),
  includeArchived: z.boolean().optional(),
  lowStockOnly: z.boolean().optional(),
})

export const imagePickInputSchema = z
  .object({
    productId: z.string().uuid().optional(),
  })
  .optional()

// ------------------------------------------------------------
// M11 — product variant groups (feature 13)
// ------------------------------------------------------------

const groupIdSchema = z.string().uuid('Choose a valid product group.')

const groupNameSchema = ruleString(
  'Group name',
  VARIANT_GROUP_NAME_MAX_LENGTH,
  groupNameError,
)
const optionAxisSchema = ruleString('Option name', OPTION_AXIS_MAX_LENGTH, optionAxisError)
const variantLabelSchema = ruleString('Option value', VARIANT_LABEL_MAX_LENGTH, variantLabelError)

const variantFields = {
  variantLabel: variantLabelSchema,
  sku: skuSchema,
  priceCentavos: productFields.priceCentavos,
  costCentavos: productFields.costCentavos,
  lowStockThreshold: productFields.lowStockThreshold,
  trackInventory: productFields.trackInventory,
  isActive: productFields.isActive,
  imagePath: imagePathSchema,
  thumbPath: thumbPathSchema,
}

const initialStockField = z
  .number()
  .int('Enter a whole number.')
  .min(0, 'Initial stock cannot be negative.')
  .max(MAX_STOCK_QUANTITY, 'That stock quantity is too high.')
  .default(0)

const variantCreateFields = {
  ...variantFields,
  initialStock: initialStockField,
}

export const groupCreateInputSchema = z
  .object({
    name: groupNameSchema,
    optionAxis: optionAxisSchema,
    categoryId: categoryIdSchema,
    imagePath: imagePathSchema,
    thumbPath: thumbPathSchema,
    variants: z
      .array(z.object(variantCreateFields).superRefine(validateImagePair))
      .min(MIN_VARIANTS_ON_CREATE, 'Add at least two variants.')
      .max(MAX_VARIANTS_PER_GROUP, `A group can have at most ${MAX_VARIANTS_PER_GROUP} variants.`),
  })
  .superRefine(validateImagePair)

export const groupUpdateInputSchema = z
  .object({
    id: groupIdSchema,
    name: groupNameSchema,
    optionAxis: optionAxisSchema,
    categoryId: categoryIdSchema,
    imagePath: imagePathSchema,
    thumbPath: thumbPathSchema,
  })
  .superRefine(validateImagePair)

export const groupIdInputSchema = z.object({
  id: groupIdSchema,
})

export const groupsListInputSchema = z.object({
  query: z.string().max(100).optional(),
  categoryId: categoryIdSchema.optional(),
  active: z.boolean().optional(),
  includeArchived: z.boolean().optional(),
})

export const variantCreateInputSchema = z
  .object({
    groupId: groupIdSchema,
    ...variantCreateFields,
  })
  .superRefine(validateImagePair)
  .strict()

/** Variants inherit their category from the group; direct category edits are rejected. */
export const variantUpdateInputSchema = z
  .object({
    id: z.string().uuid(),
    ...variantFields,
  })
  .superRefine(validateImagePair)
  .strict()

export const variantSetActiveInputSchema = z
  .object({
    id: z.string().uuid(),
    active: z.boolean(),
  })
  .strict()

// ------------------------------------------------------------
// M3 — inventory
// ------------------------------------------------------------

const dayKeySchema = z
  .string()
  .refine(isValidDayKey, 'Choose a valid date.')
  .optional()

export const inventoryListInputSchema = z.object({
  query: z.string().max(100).optional(),
  categoryId: categoryIdSchema.optional(),
  lowStockOnly: z.boolean().optional(),
  outOfStockOnly: z.boolean().optional(),
})

export const inventoryMovementsInputSchema = z.object({
  productId: z.string().uuid().optional(),
  type: z.enum(INVENTORY_MOVEMENT_TYPES).optional(),
  from: dayKeySchema,
  to: dayKeySchema,
  limit: z
    .number()
    .int('Enter a whole number.')
    .min(1, 'Choose at least one row.')
    .max(100, 'Show at most 100 rows.')
    .default(MOVEMENT_PAGE_SIZE),
  offset: z.number().int().min(0, 'That page does not exist.').default(0),
})

export const inventoryAdjustInputSchema = z
  .object({
    productId: z.string().uuid(),
    type: z.enum(ADJUSTMENT_TYPES),
    quantity: z
      .number()
      .int('Enter a whole number.')
      .min(0, 'Quantity cannot be negative.')
      .max(MAX_STOCK_QUANTITY, 'That quantity is too high.'),
    reason: z
      .string()
      .trim()
      .min(MOVEMENT_REASON_MIN_LENGTH, 'Enter a reason (at least 3 characters).')
      .max(MOVEMENT_REASON_MAX_LENGTH, 'Use at most 200 characters.'),
    /** Optimistic token: the on-hand quantity the manager saw when opening the modal. */
    expectedStock: z.number().int().min(0).max(MAX_STOCK_QUANTITY).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.type !== 'CORRECTION' && value.quantity < 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['quantity'],
        message: 'Enter a quantity of at least 1.',
      })
    }
  })

// ------------------------------------------------------------
// M4 — sales
// ------------------------------------------------------------

const saleLineInputSchema = z.object({
  productId: z.string().uuid(),
  quantity: z
    .number()
    .int('Enter a whole number.')
    .min(1, 'Enter a quantity of at least 1.')
    .max(MAX_LINE_QUANTITY, `Sell at most ${MAX_LINE_QUANTITY} units per line.`),
})

/** Unique product lines only; duplicates mean the client built the cart wrong. */
const saleItemsInputSchema = z
  .array(saleLineInputSchema)
  .min(1, 'Add at least one product.')
  .max(MAX_CART_LINES, `An order can hold at most ${MAX_CART_LINES} products.`)
  .superRefine((items, ctx) => {
    const seen = new Set<string>()
    items.forEach((item, index) => {
      if (seen.has(item.productId)) {
        ctx.addIssue({
          code: 'custom',
          path: [index, 'productId'],
          message: 'This product is already in the cart.',
        })
      }
      seen.add(item.productId)
    })
  })

export const saleDiscountInputSchema = z
  .object({
    type: z.enum(DISCOUNT_TYPES),
    value: z
      .number()
      .int('Enter a whole discount.')
      .min(0, 'The discount cannot be negative.')
      .max(MAX_MONEY_CENTAVOS, 'That discount is too high.'),
  })
  .superRefine((discount, ctx) => {
    if (discount.type === 'NONE' && discount.value !== 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['value'],
        message: 'Choose a discount type.',
      })
    }
    if (discount.type === 'PERCENT' && discount.value > 10_000) {
      ctx.addIssue({
        code: 'custom',
        path: ['value'],
        message: 'Enter a percentage between 0 and 100.',
      })
    }
  })

export const saleExpectedTotalsSchema = z.object({
  subtotalCentavos: z.number().int().min(0),
  discountCentavos: z.number().int().min(0),
  taxCentavos: z.number().int().min(0),
  totalCentavos: z.number().int().min(0),
})

export const salePaymentInputSchema = z
  .object({
    method: z.enum(PAYMENT_METHODS),
    amountTenderedCentavos: z
      .number()
      .int('Enter a whole amount.')
      .min(0, 'The amount cannot be negative.')
      .max(MAX_MONEY_CENTAVOS, CASH_TOO_LARGE_MESSAGE)
      .optional(),
    reference: z
      .string()
      .trim()
      .max(
        MAX_PAYMENT_REFERENCE_LENGTH,
        `Reference must be ${MAX_PAYMENT_REFERENCE_LENGTH} characters or fewer.`,
      )
      .optional(),
  })
  .superRefine((payment, ctx) => {
    if (payment.method === 'CASH' && payment.amountTenderedCentavos === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['amountTenderedCentavos'],
        message: CASH_MISSING_MESSAGE,
      })
    }
    if (payment.reference) {
      const issue = paymentReferenceError(payment.reference)
      if (issue) {
        ctx.addIssue({ code: 'custom', path: ['reference'], message: issue })
      }
    }
  })

/** Finalize sends identifiers and expectations only; main recomputes prices. */
export const saleFinalizeInputSchema = z.object({
  items: saleItemsInputSchema,
  discount: saleDiscountInputSchema.default({ type: 'NONE', value: 0 }),
  expected: saleExpectedTotalsSchema,
  payment: salePaymentInputSchema,
})

export type SaleLineInput = z.infer<typeof saleLineInputSchema>
export type SaleDiscountInput = z.infer<typeof saleDiscountInputSchema>
export type SaleExpectedTotals = z.infer<typeof saleExpectedTotalsSchema>
export type SalePaymentInput = z.infer<typeof salePaymentInputSchema>
export type SaleFinalizeInput = z.infer<typeof saleFinalizeInputSchema>

// ------------------------------------------------------------
// M6 — sales history and void (feature 08)
// ------------------------------------------------------------

export const SALES_HISTORY_PAGE_SIZE = 25
export const VOID_REASON_MIN = 5
export const VOID_REASON_MAX = 200

const saleDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a YYYY-MM-DD date.')

const saleStatusFilterSchema = z.enum(['ALL', 'COMPLETED', 'VOIDED'])

export const saleListInputSchema = z
  .object({
    from: saleDateSchema.optional(),
    to: saleDateSchema.optional(),
    cashierId: z.string().uuid().optional(),
    method: z.enum(PAYMENT_METHODS).optional(),
    status: saleStatusFilterSchema.default('ALL'),
    receiptQuery: z.preprocess((value) => {
      if (typeof value !== 'string') return value
      const trimmed = value.trim()
      return trimmed === '' ? undefined : trimmed
    }, z.string().min(1).max(30, 'Receipt search is too long.').optional()),
    page: z.number().int().min(1).default(1),
  })
  .strict()

export const saleVoidInputSchema = z
  .object({
    saleId: z.string().uuid(),
    reason: z.string().trim().min(VOID_REASON_MIN, 'Enter a reason (at least 5 characters).').max(VOID_REASON_MAX, 'Reason must be 200 characters or fewer.'),
    confirmWord: z.string().trim(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.confirmWord.toUpperCase() !== 'VOID') {
      ctx.addIssue({
        code: 'custom',
        path: ['confirmWord'],
        message: 'Type VOID to confirm.',
      })
    }
  })

export const saleExportCsvInputSchema = saleListInputSchema

export type SaleListInput = z.infer<typeof saleListInputSchema>
export type SaleVoidInput = z.infer<typeof saleVoidInputSchema>
export type SaleExportCsvInput = z.infer<typeof saleExportCsvInputSchema>

// ------------------------------------------------------------
// M7 — dashboard and reports (features 02, 09)
// ------------------------------------------------------------

export const reportRangeInputSchema = z
  .object({
    preset: z.enum(DATE_RANGE_PRESETS),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a YYYY-MM-DD date.').optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a YYYY-MM-DD date.').optional(),
  })
  .strict()

export const reportTopProductsInputSchema = reportRangeInputSchema.extend({
  limit: z.number().int().min(1).max(50).default(10),
}).strict()

export const reportTimeseriesInputSchema = reportRangeInputSchema.extend({
  // Accepted for contract compatibility; the bucket is derived from the range.
  bucket: z.enum(['hour', 'day']).optional(),
}).strict()

export const REPORT_EXPORT_BLOCKS = [
  'summary',
  'payments',
  'products',
  'categories',
  'timeseries',
  'cashiers',
] as const
export type ReportExportBlock = (typeof REPORT_EXPORT_BLOCKS)[number]

export const reportExportInputSchema = reportRangeInputSchema.extend({
  block: z.enum(REPORT_EXPORT_BLOCKS),
  topLimit: z.number().int().min(1).max(50).default(10),
}).strict()

export type ReportRangeInput = z.infer<typeof reportRangeInputSchema>
export type ReportTopProductsInput = z.infer<typeof reportTopProductsInputSchema>
export type ReportTimeseriesInput = z.infer<typeof reportTimeseriesInputSchema>
export type ReportExportInput = z.infer<typeof reportExportInputSchema>

// ------------------------------------------------------------
// M8 — user management (feature 10)
// ------------------------------------------------------------

export const USER_ROLES = ['ADMIN', 'MANAGER', 'CASHIER'] as const
export const USER_STATUS_FILTERS = ['ALL', 'ACTIVE', 'INACTIVE'] as const

export const userListInputSchema = z.object({
  query: z.string().trim().max(80).default(''),
  role: z.enum(['ALL', ...USER_ROLES]).default('ALL'),
  status: z.enum(USER_STATUS_FILTERS).default('ALL'),
}).strict()

const fullNameSchema = z.string().trim().min(2, 'Enter a full name.').max(80, 'Use 80 characters or fewer.')
  // eslint-disable-next-line no-control-regex -- reject control chars in names
  .refine((v) => !/[\x00-\x1f\x7f]/.test(v), 'Name contains invalid characters.')

const passwordSchema = z.string().min(1, 'Enter a password.').max(128, 'Use 128 characters or fewer.')

export const userCreateInputSchema = z.object({
  fullName: fullNameSchema,
  username: usernameSchema,
  role: z.enum(USER_ROLES),
  password: passwordSchema,
  confirmPassword: z.string(),
}).strict().superRefine((v, ctx) => {
  if (v.password !== v.confirmPassword) {
    ctx.addIssue({ code: 'custom', path: ['confirmPassword'], message: 'Passwords do not match.' })
  }
})

export const userUpdateInputSchema = z.object({
  userId: z.string().uuid(),
  fullName: fullNameSchema,
  role: z.enum(USER_ROLES),
}).strict()

export const userResetPasswordInputSchema = z.object({
  userId: z.string().uuid(),
  password: passwordSchema,
  confirmPassword: z.string(),
}).strict().superRefine((v, ctx) => {
  if (v.password !== v.confirmPassword) {
    ctx.addIssue({ code: 'custom', path: ['confirmPassword'], message: 'Passwords do not match.' })
  }
})

export const userSetActiveInputSchema = z.object({
  userId: z.string().uuid(),
  isActive: z.boolean(),
}).strict()

export type UserListInput = z.infer<typeof userListInputSchema>
export type UserCreateInput = z.infer<typeof userCreateInputSchema>
export type UserUpdateInput = z.infer<typeof userUpdateInputSchema>
export type UserResetPasswordInput = z.infer<typeof userResetPasswordInputSchema>
export type UserSetActiveInput = z.infer<typeof userSetActiveInputSchema>

// ------------------------------------------------------------
// M8 — settings (feature 11)
// ------------------------------------------------------------

const taxRateStringSchema = z
  .string()
  .trim()
  .regex(/^\d{1,2}(\.\d{1,2})?$/, 'Enter a rate between 0 and 50.')
  .refine((v) => {
    const n = Number(v)
    return Number.isFinite(n) && n >= 0 && n <= 50
  }, 'Enter a rate between 0 and 50.')

export const settingsUpdateInputSchema = z.object({
  store: z.object({
    name: z.string().trim().min(1, 'Store name is required.').max(80, 'Use 80 characters or fewer.'),
    address: z.string().trim().max(200, 'Use 200 characters or fewer.').default(''),
    contact: z.string().trim().max(60, 'Use 60 characters or fewer.').default(''),
    tin: z.string().trim().max(30, 'Use 30 characters or fewer.').default(''),
    logoPath: z.string().max(300).nullable().default(null),
    receiptFooter: z.string().trim().max(200, 'Use 200 characters or fewer.').refine((v) => v.split(/\r?\n/).length <= 3, 'Use 3 lines or fewer.').default(''),
  }).strict(),
  tax: z.object({
    enabled: z.boolean(),
    ratePercent: taxRateStringSchema, // "12" / "12.5" / "12.50"
    inclusive: z.boolean(),
  }).strict(),
  pos: z.object({
    maxCashierDiscountPercent: z.number().int().min(0, 'Enter a value between 0 and 100.').max(100, 'Enter a value between 0 and 100.'),
    lowStockThresholdDefault: z.number().int().min(0, 'Enter a value between 0 and 1,000,000.').max(1_000_000, 'Enter a value between 0 and 1,000,000.'),
  }).strict(),
  security: z.object({
    lockoutAttempts: z.number().int().min(3, 'Enter a value between 3 and 10.').max(10, 'Enter a value between 3 and 10.'),
    lockoutSeconds: z.number().int().min(30, 'Enter a value between 30 and 600.').max(600, 'Enter a value between 30 and 600.'),
    minPasswordLength: z.number().int().min(8, 'Enter a value between 8 and 32.').max(32, 'Enter a value between 8 and 32.'),
    idleLockMinutes: z.number().int().min(5, 'Enter a value between 5 and 120.').max(120, 'Enter a value between 5 and 120.'),
  }).strict(),
}).strict()

export type SettingsUpdateInput = z.infer<typeof settingsUpdateInputSchema>

/** Receipt retrieval and export (feature 07 §6). */
export const saleGetInputSchema = z.object({
  saleId: z.string().uuid(),
})

/**
 * Export accepts only a sale id and a format. `strict()` rejects any renderer
 * supplied path; the file location always comes from the native save dialog
 * (VR-RCPT-06).
 */
export const receiptExportInputSchema = z
  .object({
    saleId: z.string().uuid(),
    format: z.enum(RECEIPT_FORMATS),
  })
  .strict()

/** "Show in folder" only accepts a path the export service created. */
export const receiptShowInFolderInputSchema = z
  .object({
    path: z.string().min(1),
  })
  .strict()

export type SaleGetInput = z.infer<typeof saleGetInputSchema>
export type ReceiptExportInput = z.infer<typeof receiptExportInputSchema>
export type ReceiptShowInFolderInput = z.infer<typeof receiptShowInFolderInputSchema>

export type CategoryCreateInput = z.infer<typeof categoryCreateInputSchema>
export type CategoryUpdateInput = z.infer<typeof categoryUpdateInputSchema>
export type CategorySetActiveInput = z.infer<typeof categorySetActiveInputSchema>
export type CategoriesListInput = z.infer<typeof categoriesListInputSchema>
export type ProductCreateInput = z.infer<typeof productCreateInputSchema>
export type ProductUpdateInput = z.infer<typeof productUpdateInputSchema>
export type ProductIdInput = z.infer<typeof productIdInputSchema>
export type ProductSetActiveInput = z.infer<typeof productSetActiveInputSchema>
export type ProductsListInput = z.infer<typeof productsListInputSchema>
export type ImagePickInput = z.infer<typeof imagePickInputSchema>
export type InventoryListInput = z.infer<typeof inventoryListInputSchema>
export type InventoryMovementsInput = z.infer<typeof inventoryMovementsInputSchema>
export type InventoryAdjustInput = z.infer<typeof inventoryAdjustInputSchema>
export type GroupCreateInput = z.infer<typeof groupCreateInputSchema>
export type GroupUpdateInput = z.infer<typeof groupUpdateInputSchema>
export type GroupIdInput = z.infer<typeof groupIdInputSchema>
export type GroupsListInput = z.infer<typeof groupsListInputSchema>
export type VariantCreateInput = z.infer<typeof variantCreateInputSchema>
export type VariantUpdateInput = z.infer<typeof variantUpdateInputSchema>
export type VariantSetActiveInput = z.infer<typeof variantSetActiveInputSchema>
