import { AppError } from '../../shared/errors'
import { PRODUCT_IMAGE_MAX_SIDE, PRODUCT_THUMB_SIDE } from '../../shared/products'

/**
 * Image content validation (FR-PROD-09, VR-PROD-04, architecture §11).
 * Detection is by magic bytes and structural headers — never by extension or
 * a client-supplied MIME type. The renderer cannot call this directly.
 */
export type ImageType = 'png' | 'jpeg' | 'webp'

export interface ImageInfo {
  type: ImageType
  mime: string
  width: number
  height: number
}

const UNSUPPORTED = 'Use a PNG, JPG or WebP under 5 MB.'
const TOO_LARGE = `Use an image up to ${PRODUCT_IMAGE_MAX_SIDE} px per side.`

export interface ImageLimits {
  unsupportedMessage: string
  maxSide: number
  tooLargeMessage: string
}

const PRODUCT_IMAGE_LIMITS: ImageLimits = {
  unsupportedMessage: UNSUPPORTED,
  maxSide: PRODUCT_IMAGE_MAX_SIDE,
  tooLargeMessage: TOO_LARGE,
}

function invalid(message = UNSUPPORTED): AppError {
  return new AppError('VALIDATION_ERROR', message, { image: message })
}

function isPng(buffer: Buffer): boolean {
  return (
    buffer.length >= 24 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  )
}

function isJpeg(buffer: Buffer): boolean {
  return buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8
}

function isWebp(buffer: Buffer): boolean {
  return (
    buffer.length >= 30 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  )
}

function pngSize(buffer: Buffer): { width: number; height: number } | null {
  if (buffer.toString('ascii', 12, 16) !== 'IHDR') return null
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) }
}

const SOF_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
])

function jpegSize(buffer: Buffer): { width: number; height: number } | null {
  let offset = 2
  while (offset + 4 <= buffer.length) {
    if (buffer[offset] !== 0xff) return null
    let marker = buffer[offset + 1] ?? 0
    // Skip fill bytes.
    while (marker === 0xff) {
      offset += 1
      marker = buffer[offset + 1] ?? 0
    }
    // Standalone markers carry no length.
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      offset += 2
      continue
    }
    if (offset + 4 > buffer.length) return null
    const size = buffer.readUInt16BE(offset + 2)
    if (size < 2) return null
    if (SOF_MARKERS.has(marker)) {
      if (offset + 9 > buffer.length) return null
      return {
        height: buffer.readUInt16BE(offset + 5),
        width: buffer.readUInt16BE(offset + 7),
      }
    }
    offset += 2 + size
  }
  return null
}

function webpSize(buffer: Buffer): { width: number; height: number } | null {
  const chunk = buffer.toString('ascii', 12, 16)
  const data = 20
  if (chunk === 'VP8X') {
    if (buffer.length < 30) return null
    return {
      width: 1 + (buffer[data + 4]! | (buffer[data + 5]! << 8) | (buffer[data + 6]! << 16)),
      height: 1 + (buffer[data + 7]! | (buffer[data + 8]! << 8) | (buffer[data + 9]! << 16)),
    }
  }
  if (chunk === 'VP8 ') {
    if (buffer.length < 30) return null
    if (buffer[data + 3] !== 0x9d || buffer[data + 4] !== 0x01 || buffer[data + 5] !== 0x2a) {
      return null
    }
    return {
      width: buffer.readUInt16LE(data + 6) & 0x3fff,
      height: buffer.readUInt16LE(data + 8) & 0x3fff,
    }
  }
  if (chunk === 'VP8L') {
    if (buffer.length < 25 || buffer[data] !== 0x2f) return null
    const b1 = buffer[data + 1]!
    const b2 = buffer[data + 2]!
    const b3 = buffer[data + 3]!
    const b4 = buffer[data + 4]!
    return {
      width: 1 + (b1 | ((b2 & 0x3f) << 8)),
      height: 1 + ((b2 >> 6) | (b3 << 2) | ((b4 & 0x0f) << 10)),
    }
  }
  return null
}

/**
 * Validates an image buffer and returns its real type and dimensions.
 * Throws `VALIDATION_ERROR` for anything that is not a supported raster image.
 */
export function inspectImage(buffer: Buffer, limits: ImageLimits = PRODUCT_IMAGE_LIMITS): ImageInfo {
  let info: ImageInfo
  if (isPng(buffer)) {
    const size = pngSize(buffer)
    if (!size) throw invalid(limits.unsupportedMessage)
    info = { type: 'png', mime: 'image/png', ...size }
  } else if (isJpeg(buffer)) {
    const size = jpegSize(buffer)
    if (!size) throw invalid(limits.unsupportedMessage)
    info = { type: 'jpeg', mime: 'image/jpeg', ...size }
  } else if (isWebp(buffer)) {
    const size = webpSize(buffer)
    if (!size) throw invalid(limits.unsupportedMessage)
    info = { type: 'webp', mime: 'image/webp', ...size }
  } else {
    throw invalid(limits.unsupportedMessage)
  }

  if (!Number.isFinite(info.width) || !Number.isFinite(info.height) || info.width < 1 || info.height < 1) {
    throw invalid(limits.unsupportedMessage)
  }
  if (info.width > limits.maxSide || info.height > limits.maxSide) {
    throw invalid(limits.tooLargeMessage)
  }
  return info
}

/** Confirms the transcoder actually produced a WebP with the expected shape. */
export function inspectTranscoded(
  buffer: Buffer,
  thumbnail: boolean,
  limits: ImageLimits = PRODUCT_IMAGE_LIMITS,
): ImageInfo {
  const info = inspectImage(buffer, limits)
  if (info.type !== 'webp') throw invalid(limits.unsupportedMessage)
  if (thumbnail && (info.width !== PRODUCT_THUMB_SIDE || info.height !== PRODUCT_THUMB_SIDE)) {
    throw new AppError('INTERNAL_ERROR', 'The image thumbnail could not be generated.')
  }
  return info
}
