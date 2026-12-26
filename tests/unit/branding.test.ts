import { describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  STORE_LOGO_ERROR,
  STORE_LOGO_MAX_BYTES,
  STORE_LOGO_PATH,
  isStoreLogoPath,
  storeLogoUrl,
} from '../../src/shared/branding'
import { ImageService } from '../../src/main/services/image.service'
import type { ImageTranscoder } from '../../src/main/services/image.service'
import { AppError } from '../../src/shared/errors'

/** Minimal structurally valid VP8X WebP header (magic bytes + dimensions). */
function webpBuffer(width = 512, height = 512, padding = 0): Buffer {
  const buf = Buffer.alloc(30 + padding)
  buf.write('RIFF', 0, 'ascii')
  buf.writeUInt32LE(buf.length - 8, 4)
  buf.write('WEBP', 8, 'ascii')
  buf.write('VP8X', 12, 'ascii')
  buf.writeUInt32LE(10, 16)
  const w = width - 1
  const h = height - 1
  buf[24] = w & 0xff
  buf[25] = (w >> 8) & 0xff
  buf[26] = (w >> 16) & 0xff
  buf[27] = h & 0xff
  buf[28] = (h >> 8) & 0xff
  buf[29] = (h >> 16) & 0xff
  return buf
}

function fakeTranscoder(output = webpBuffer()): ImageTranscoder {
  return {
    async transcode() {
      return { full: output, thumb: output, width: 512, height: 512 }
    },
  }
}

describe('branding path helpers', () => {
  it('accepts only the managed branding logo path', () => {
    expect(isStoreLogoPath(STORE_LOGO_PATH)).toBe(true)
    expect(isStoreLogoPath('')).toBe(false)
    expect(isStoreLogoPath(null)).toBe(false)
    expect(isStoreLogoPath('images/products/00000000-0000-0000-0000-000000000001.webp')).toBe(false)
    expect(isStoreLogoPath('../images/branding/logo.webp')).toBe(false)
    expect(isStoreLogoPath('/tmp/logo.webp')).toBe(false)
    expect(storeLogoUrl(STORE_LOGO_PATH)).toBe('pos-image://branding/logo.webp')
    expect(storeLogoUrl('')).toBeNull()
  })
})

describe('ImageService logo management', () => {
  it.each([
    ['an SVG polyglot', Buffer.from('<svg onload="alert(1)"></svg>')],
    ['an oversized file', Buffer.alloc(STORE_LOGO_MAX_BYTES + 1, 0)],
    ['an empty file', Buffer.alloc(0)],
    ['a logo wider than 4000 px', webpBuffer(4001, 512)],
  ])('rejects %s with the documented logo error', async (_label, bytes) => {
    const dir = mkdtempSync(join(tmpdir(), 'pos-logo-'))
    const source = join(dir, 'source.png')
    writeFileSync(source, bytes)
    const service = new ImageService(join(dir, 'user-data'), fakeTranscoder())

    await expect(service.importLogoFromFile(source)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      message: STORE_LOGO_ERROR,
      fields: { 'store.logoPath': STORE_LOGO_ERROR },
    })
  })

  it('imports into the branding folder, resolves the protocol URL and removes it on cleanup', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pos-logo-'))
    const source = join(dir, 'source.png')
    const expected = webpBuffer(512, 512)
    writeFileSync(source, webpBuffer(640, 480))
    const service = new ImageService(join(dir, 'user-data'), fakeTranscoder(expected))

    const imported = await service.importLogoFromFile(source)
    expect(imported).toEqual({ imagePath: STORE_LOGO_PATH })
    const stored = join(dir, 'user-data', STORE_LOGO_PATH)
    expect(readFileSync(stored).equals(expected)).toBe(true)
    expect(service.resolveForProtocol('branding', 'logo.webp')).toBe(stored)
    expect(service.resolveForProtocol('branding', '../products/x.webp')).toBeNull()
    expect(() => service.assertLogoReferenceExists(STORE_LOGO_PATH)).not.toThrow()
    expect(() =>
      service.assertLogoReferenceExists('images/products/00000000-0000-0000-0000-000000000001.webp'),
    ).toThrow(AppError)

    service.deleteLogoFile()
    expect(service.resolveForProtocol('branding', 'logo.webp')).toBeNull()
    expect(() => service.assertLogoReferenceExists(STORE_LOGO_PATH)).toThrow(AppError)
    expect(() => service.assertLogoReferenceExists('')).not.toThrow()
  })
})
