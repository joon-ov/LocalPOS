import { z } from 'zod'
import { MAX_MONEY_CENTAVOS } from './money'
import {
  CATEGORY_NAME_MAX_LENGTH,
  MAX_STOCK_QUANTITY,
  PRODUCT_IMAGE_PATH_PATTERN,
  PRODUCT_NAME_MAX_LENGTH,
  PRODUCT_THUMB_PATH_PATTERN,
  SKU_MAX_LENGTH,
  categoryNameError,
  productNameError,
  skuError,
} from './products'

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

export const categoryUpdateInputSchema = z.object({
  id: z.string().uuid(),
  name: categoryNameSchema,
})

export const categorySetActiveInputSchema = z.object({
  id: z.string().uuid(),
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
  categoryId: z.string().uuid(),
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
  categoryId: z.string().uuid().optional(),
  active: z.boolean().optional(),
  includeArchived: z.boolean().optional(),
  lowStockOnly: z.boolean().optional(),
})

export const imagePickInputSchema = z
  .object({
    productId: z.string().uuid().optional(),
  })
  .optional()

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
