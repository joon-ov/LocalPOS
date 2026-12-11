import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  MAX_STOCK_QUANTITY,
  UNCATEGORIZED_CATEGORY_ID,
  computeStockState,
  categoryNameError,
  imageFileName,
  imageUrl,
  isProductImagePath,
  isProductThumbPath,
  normalizeSku,
  productNameError,
  skuError,
} from '../../src/shared/products'
import {
  categoryCreateInputSchema,
  categoryUpdateInputSchema,
  productCreateInputSchema,
  productUpdateInputSchema,
} from '../../src/shared/schemas'
import { inspectImage } from '../../src/main/services/image.validation'

const FIXTURES = join(__dirname, '..', 'fixtures')

describe('computeStockState', () => {
  it('never reports an untracked product as low or out', () => {
    expect(computeStockState(false, 0, 5)).toBe('UNTRACKED')
    expect(computeStockState(false, 100, 5)).toBe('UNTRACKED')
  })

  it('treats zero as out of stock even with a zero threshold', () => {
    expect(computeStockState(true, 0, 0)).toBe('OUT')
    expect(computeStockState(true, 0, 5)).toBe('OUT')
  })

  it('is LOW at or below the threshold and IN_STOCK above it', () => {
    expect(computeStockState(true, 5, 5)).toBe('LOW')
    expect(computeStockState(true, 1, 5)).toBe('LOW')
    expect(computeStockState(true, 6, 5)).toBe('IN_STOCK')
  })
})

describe('SKU and name rules', () => {
  it('trims SKUs and rejects bad characters, empties and overlong values', () => {
    expect(normalizeSku('  COF-001 ')).toBe('COF-001')
    expect(skuError('COF-001')).toBeNull()
    expect(skuError('abc_1.2-3')).toBeNull()
    expect(skuError('   ')).toMatch(/SKU/)
    expect(skuError('has space')).toMatch(/letters, numbers/)
    expect(skuError('a'.repeat(41))).toMatch(/40/)
  })

  it('rejects blank, overlong and control-character names', () => {
    expect(productNameError('Iced Latte')).toBeNull()
    expect(productNameError('   ')).toMatch(/name/)
    expect(productNameError('a'.repeat(101))).toMatch(/100/)
    expect(productNameError('Bad\u0007name')).toMatch(/unsupported/)
  })

  it('applies the same control-character rules to categories', () => {
    expect(categoryNameError('Coffee')).toBeNull()
    expect(categoryNameError('')).toMatch(/name/)
    expect(categoryNameError('a'.repeat(61))).toMatch(/60/)
    expect(categoryNameError('Bad\u0000')).toMatch(/unsupported/)
  })
})

describe('image path helpers', () => {
  const imagePath = 'images/products/11111111-1111-1111-1111-111111111111.webp'
  const thumbPath = 'images/products/thumbs/22222222-2222-2222-2222-222222222222.webp'

  it('recognises only generated product and thumbnail paths', () => {
    expect(isProductImagePath(imagePath)).toBe(true)
    expect(isProductImagePath(thumbPath)).toBe(false)
    expect(isProductThumbPath(thumbPath)).toBe(true)
    expect(isProductImagePath('images/products/../secret.webp')).toBe(false)
    expect(isProductImagePath('/etc/passwd')).toBe(false)
  })

  it('maps stored paths to the privileged protocol', () => {
    expect(imageUrl(imagePath)).toBe(
      'pos-image://product/11111111-1111-1111-1111-111111111111.webp',
    )
    expect(imageUrl(thumbPath)).toBe(
      'pos-image://thumb/22222222-2222-2222-2222-222222222222.webp',
    )
    expect(imageUrl(null)).toBeNull()
    expect(imageUrl('images/products/not-a-uuid.webp')).toBeNull()
  })

  it('extracts the generated file name', () => {
    expect(imageFileName(imagePath)).toBe('11111111-1111-1111-1111-111111111111.webp')
    expect(imageFileName('nope.png')).toBeNull()
  })
})

describe('product schemas', () => {
  const valid = {
    name: 'Iced Latte',
    sku: 'COF-001',
    categoryId: '11111111-1111-4111-8111-111111111111',
    priceCentavos: 12000,
    costCentavos: 4500,
    initialStock: 20,
  }

  it('accepts a valid create input and trims text', () => {
    const parsed = productCreateInputSchema.parse({ ...valid, name: '  Iced Latte  ' })
    expect(parsed.name).toBe('Iced Latte')
    expect(parsed.trackInventory).toBe(true)
    expect(parsed.isActive).toBe(true)
  })

  it('defaults cost, stock, tracking and active flags', () => {
    const parsed = productCreateInputSchema.parse({
      name: 'Water',
      sku: 'W-1',
      categoryId: valid.categoryId,
      priceCentavos: 0,
    })
    expect(parsed.costCentavos).toBe(0)
    expect(parsed.initialStock).toBe(0)
    expect(parsed.trackInventory).toBe(true)
    expect(parsed.isActive).toBe(true)
  })

  it('rejects negatives, floats and out-of-range money', () => {
    const base = { ...valid }
    expect(productCreateInputSchema.safeParse({ ...base, priceCentavos: -1 }).success).toBe(false)
    expect(productCreateInputSchema.safeParse({ ...base, priceCentavos: 12.5 }).success).toBe(false)
    expect(productCreateInputSchema.safeParse({ ...base, priceCentavos: 100_000_001 }).success).toBe(
      false,
    )
    expect(productCreateInputSchema.safeParse({ ...base, initialStock: -5 }).success).toBe(false)
    expect(
      productCreateInputSchema.safeParse({ ...base, initialStock: MAX_STOCK_QUANTITY + 1 }).success,
    ).toBe(false)
  })

  it('requires image and thumbnail to be supplied together', () => {
    const withImageOnly = productCreateInputSchema.safeParse({
      ...valid,
      imagePath: 'images/products/11111111-1111-1111-1111-111111111111.webp',
    })
    expect(withImageOnly.success).toBe(false)
    if (!withImageOnly.success) {
      expect(withImageOnly.error.issues[0]?.path).toEqual(['imagePath'])
    }

    const both = productCreateInputSchema.safeParse({
      ...valid,
      imagePath: 'images/products/11111111-1111-1111-1111-111111111111.webp',
      thumbPath: 'images/products/thumbs/22222222-2222-2222-2222-222222222222.webp',
    })
    expect(both.success).toBe(true)
  })

  it('requires a UUID when updating', () => {
    expect(productUpdateInputSchema.safeParse(valid).success).toBe(false)
    expect(
      productUpdateInputSchema.safeParse({
        ...valid,
        id: '33333333-3333-4333-8333-333333333333',
      }).success,
    ).toBe(true)
  })

  it('trims category names', () => {
    expect(categoryCreateInputSchema.parse({ name: '  Coffee ' }).name).toBe('Coffee')
  })

  it('accepts the fixed Uncategorized id even though it is not RFC 4122', () => {
    expect(
      productCreateInputSchema.safeParse({ ...valid, categoryId: UNCATEGORIZED_CATEGORY_ID }).success,
    ).toBe(true)
    expect(
      productCreateInputSchema.safeParse({ ...valid, categoryId: 'not-a-category' }).success,
    ).toBe(false)
    expect(
      categoryUpdateInputSchema.safeParse({ id: UNCATEGORIZED_CATEGORY_ID, name: 'Other' }).success,
    ).toBe(true)
  })
})

describe('inspectImage', () => {
  it('detects PNG, JPEG and WebP from content', () => {
    const png = inspectImage(readFileSync(join(FIXTURES, 'sample.png')))
    expect(png).toMatchObject({ type: 'png', mime: 'image/png', width: 640, height: 480 })

    const jpeg = inspectImage(readFileSync(join(FIXTURES, 'sample.jpg')))
    expect(jpeg).toMatchObject({ type: 'jpeg', mime: 'image/jpeg', width: 640, height: 480 })

    const webp = inspectImage(readFileSync(join(FIXTURES, 'sample.webp')))
    expect(webp).toMatchObject({ type: 'webp', mime: 'image/webp', width: 640, height: 480 })
  })

  it('rejects non-image content regardless of the file name', () => {
    expect(() => inspectImage(Buffer.from('this is not an image'))).toThrowError(
      expect.objectContaining({ code: 'VALIDATION_ERROR' }),
    )
  })

  it('rejects an image whose side exceeds the limit', () => {
    const buffer = Buffer.alloc(24)
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buffer, 0)
    buffer.writeUInt32BE(13, 8)
    buffer.write('IHDR', 12, 'ascii')
    buffer.writeUInt32BE(7000, 16)
    buffer.writeUInt32BE(7000, 20)

    expect(() => inspectImage(buffer)).toThrowError(
      expect.objectContaining({ code: 'VALIDATION_ERROR' }),
    )
  })
})
