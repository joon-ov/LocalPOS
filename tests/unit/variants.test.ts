import { describe, expect, it } from 'vitest'
import {
  MAX_VARIANTS_PER_GROUP,
  gridVariantName,
  groupNameError,
  optionAxisError,
  variantDisplayName,
  variantLabelError,
} from '../../src/shared/variants'
import {
  groupCreateInputSchema,
  groupUpdateInputSchema,
  variantCreateInputSchema,
  variantUpdateInputSchema,
} from '../../src/shared/schemas'

const GROUP_ID = '11111111-1111-4111-8111-111111111111'
const CATEGORY_ID = '00000000-0000-0000-0000-000000000001'

function variantRow(overrides: Record<string, unknown> = {}) {
  return {
    variantLabel: 'Small',
    sku: 'COF-SM',
    priceCentavos: 10000,
    costCentavos: 3500,
    initialStock: 10,
    trackInventory: true,
    isActive: true,
    ...overrides,
  }
}

function groupInput(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Iced Latte',
    optionAxis: 'Size',
    categoryId: CATEGORY_ID,
    variants: [variantRow(), variantRow({ variantLabel: 'Large', sku: 'COF-LG', priceCentavos: 14000 })],
    ...overrides,
  }
}

describe('variant display helpers', () => {
  it('composes the stored display name and grid card label', () => {
    expect(variantDisplayName(' Iced Latte ', ' Small ')).toBe('Iced Latte (Small)')
    expect(gridVariantName('Iced Latte (Small)', 'Iced Latte', 'Small')).toBe('Iced Latte · Small')
    expect(gridVariantName('Plain Product')).toBe('Plain Product')
  })

  it('validates group name, option axis and variant label', () => {
    expect(groupNameError('')).toBe('Enter a group name.')
    expect(groupNameError('x'.repeat(101))).toBe('Use at most 100 characters.')
    expect(groupNameError('Ctrl\u0007')).toBe('That name contains unsupported characters.')
    expect(groupNameError('Iced Latte')).toBeNull()

    expect(optionAxisError('')).toBe('Enter the option name.')
    expect(optionAxisError('x'.repeat(31))).toBe('Use at most 30 characters.')
    expect(optionAxisError('Size')).toBeNull()

    expect(variantLabelError('')).toBe('Enter an option value.')
    expect(variantLabelError('x'.repeat(41))).toBe('Use at most 40 characters.')
    expect(variantLabelError('Large')).toBeNull()
  })
})

describe('variant IPC schemas', () => {
  it('requires at least two variants on group creation and at most twenty', () => {
    expect(groupCreateInputSchema.safeParse(groupInput({ variants: [variantRow()] })).success).toBe(
      false,
    )
    const tooMany = Array.from({ length: MAX_VARIANTS_PER_GROUP + 1 }, (_, index) =>
      variantRow({ variantLabel: `Opt ${index}`, sku: `SKU-${index}` }),
    )
    const parsed = groupCreateInputSchema.safeParse(groupInput({ variants: tooMany }))
    expect(parsed.success).toBe(false)
    if (!parsed.success) {
      expect(parsed.error.issues[0]?.message).toContain('at most 20')
    }
  })

  it('leaves uniqueness conflicts to the main-process service with contextual messages', () => {
    // Zod validates shape; unique labels and SKUs are enforced atomically in main
    // where the group's option-axis name and SKU owner are known (VR-VAR-01/02).
    expect(
      groupCreateInputSchema.safeParse(
        groupInput({
          variants: [variantRow(), variantRow({ variantLabel: 'small', sku: 'COF-SM' })],
        }),
      ).success,
    ).toBe(true)
  })

  it('rejects float centavos and negative stock', () => {
    expect(
      groupCreateInputSchema.safeParse(
        groupInput({ variants: [variantRow({ priceCentavos: 12.5 }), variantRow({ variantLabel: 'Large', sku: 'COF-LG' })] }),
      ).success,
    ).toBe(false)
    expect(
      variantCreateInputSchema.safeParse({ groupId: GROUP_ID, ...variantRow({ initialStock: -1 }) })
        .success,
    ).toBe(false)
  })

  it('accepts valid create/update inputs and forbids category overrides on variants', () => {
    expect(groupCreateInputSchema.safeParse(groupInput()).success).toBe(true)
    expect(
      groupUpdateInputSchema.safeParse({
        id: GROUP_ID,
        name: 'Iced Latte Supreme',
        optionAxis: 'Size',
        categoryId: CATEGORY_ID,
      }).success,
    ).toBe(true)
    expect(
      variantUpdateInputSchema.safeParse({
        id: GROUP_ID,
        variantLabel: 'Small',
        sku: 'COF-SM',
        priceCentavos: 10000,
        costCentavos: 3500,
        trackInventory: true,
        isActive: true,
      }).success,
    ).toBe(true)
    expect(
      variantUpdateInputSchema.safeParse({
        id: GROUP_ID,
        categoryId: CATEGORY_ID,
        variantLabel: 'Small',
        sku: 'COF-SM',
        priceCentavos: 10000,
        costCentavos: 3500,
        trackInventory: true,
        isActive: true,
      }).success,
    ).toBe(false)
  })
})
