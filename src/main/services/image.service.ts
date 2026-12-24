import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import {
  BRANDING_DIR as BRANDING_DIR_NAME,
  STORE_LOGO_ERROR,
  STORE_LOGO_FILE,
  STORE_LOGO_MAX_BYTES,
  STORE_LOGO_MAX_SIDE,
  STORE_LOGO_PATH,
  isStoreLogoPath,
} from '../../shared/branding'
import { AppError } from '../../shared/errors'
import {
  PRODUCT_IMAGE_MAX_BYTES,
  PRODUCT_IMAGE_PATH_PATTERN,
  PRODUCT_THUMB_PATH_PATTERN,
  isProductImagePath,
  isProductThumbPath,
} from '../../shared/products'
import type { ImportedImage } from '../../shared/types'
import { inspectImage, inspectTranscoded } from './image.validation'
import type { ImageInfo, ImageLimits } from './image.validation'

/** Implemented by the hidden-Chromium transcoder (and by fakes in tests). */
export interface TranscodedImage {
  full: Buffer
  thumb: Buffer
  width: number
  height: number
}

export interface ImageTranscoder {
  transcode(input: Buffer, info: ImageInfo): Promise<TranscodedImage>
  dispose?(): void
}

const PRODUCTS_DIR = 'images/products'
const THUMBS_DIR = 'images/products/thumbs'

function validationError(message: string, field = 'image'): AppError {
  return new AppError('VALIDATION_ERROR', message, { [field]: message })
}

function logoError(): AppError {
  return validationError(STORE_LOGO_ERROR, 'store.logoPath')
}

const LOGO_IMAGE_LIMITS: ImageLimits = {
  unsupportedMessage: STORE_LOGO_ERROR,
  maxSide: STORE_LOGO_MAX_SIDE,
  tooLargeMessage: STORE_LOGO_ERROR,
}

/**
 * Product image import and cleanup (FR-PROD-09, architecture §11).
 *
 * The source file is validated by content (magic bytes + headers), decoded and
 * re-encoded to WebP, then written under `{userData}/images/products`. The
 * database only ever stores the relative paths returned here.
 */
export class ImageService {
  constructor(
    private readonly userData: string,
    private readonly transcoder: ImageTranscoder,
  ) {}

  private absolute(relativePath: string): string {
    return join(this.userData, relativePath)
  }

  private ensureDirs(): void {
    mkdirSync(this.absolute(PRODUCTS_DIR), { recursive: true })
    mkdirSync(this.absolute(THUMBS_DIR), { recursive: true })
  }

  /**
   * Copies and re-encodes an image. Returns the paths stored on the product.
   * The original file is never modified or moved.
   */
  async importFromFile(sourcePath: string): Promise<ImportedImage> {
    let size: number
    try {
      const stats = statSync(sourcePath)
      if (!stats.isFile()) throw new Error('not a file')
      size = stats.size
    } catch {
      throw new AppError('IO_ERROR', 'That image file could not be read.')
    }

    if (size > PRODUCT_IMAGE_MAX_BYTES) {
      throw validationError('Use a PNG, JPG or WebP under 5 MB.')
    }
    if (size === 0) throw validationError('That image file is empty.')

    let buffer: Buffer
    try {
      buffer = readFileSync(sourcePath)
    } catch {
      throw new AppError('IO_ERROR', 'That image file could not be read.')
    }

    // Content validation happens before any decode (VR-PROD-04).
    const info = inspectImage(buffer)

    let encoded: TranscodedImage
    try {
      encoded = await this.transcoder.transcode(buffer, info)
    } catch (error) {
      if (error instanceof AppError) throw error
      throw validationError('That image could not be processed.')
    }

    inspectTranscoded(encoded.full, false)
    inspectTranscoded(encoded.thumb, true)
    if (encoded.full.length > PRODUCT_IMAGE_MAX_BYTES) {
      throw validationError('Use a PNG, JPG or WebP under 5 MB.')
    }

    this.ensureDirs()
    const id = randomUUID()
    const imagePath = `${PRODUCTS_DIR}/${id}.webp`
    const thumbPath = `${THUMBS_DIR}/${id}.webp`
    const fullFile = this.absolute(imagePath)
    const thumbFile = this.absolute(thumbPath)

    try {
      writeFileSync(fullFile, encoded.full)
      writeFileSync(thumbFile, encoded.thumb)
    } catch {
      this.deleteFiles(imagePath, thumbPath)
      throw new AppError('IO_ERROR', 'The image could not be saved.')
    }

    return { imagePath, thumbPath }
  }

  /**
   * Validates and re-encodes a store logo into `images/branding/logo.webp`
   * (FR-SET-02, feature 11 §6). Written atomically so a failed import never
   * corrupts an existing logo.
   */
  async importLogoFromFile(sourcePath: string): Promise<{ imagePath: string }> {
    let size: number
    try {
      const stats = statSync(sourcePath)
      if (!stats.isFile()) throw new Error('not a file')
      size = stats.size
    } catch {
      throw new AppError('IO_ERROR', 'That image file could not be read.')
    }
    if (size === 0 || size > STORE_LOGO_MAX_BYTES) throw logoError()

    let buffer: Buffer
    try {
      buffer = readFileSync(sourcePath)
    } catch {
      throw new AppError('IO_ERROR', 'That image file could not be read.')
    }

    // Content validation happens before decode; SVG and polyglots are rejected.
    let info: ImageInfo
    try {
      info = inspectImage(buffer, LOGO_IMAGE_LIMITS)
    } catch (error) {
      if (error instanceof AppError && error.code === 'VALIDATION_ERROR') throw logoError()
      throw error
    }

    let encoded: TranscodedImage
    try {
      encoded = await this.transcoder.transcode(buffer, info)
    } catch (error) {
      if (error instanceof AppError) throw error
      throw logoError()
    }
    try {
      inspectTranscoded(encoded.full, false, LOGO_IMAGE_LIMITS)
    } catch (error) {
      if (error instanceof AppError && error.code === 'VALIDATION_ERROR') throw logoError()
      throw error
    }
    if (encoded.full.length > STORE_LOGO_MAX_BYTES) throw logoError()

    const dir = this.absolute(BRANDING_DIR_NAME)
    mkdirSync(dir, { recursive: true })
    const temp = join(dir, `.${STORE_LOGO_FILE}.${randomUUID()}.tmp`)
    try {
      writeFileSync(temp, encoded.full)
      renameSync(temp, this.absolute(STORE_LOGO_PATH))
    } catch {
      try {
        unlinkSync(temp)
      } catch {
        // Already removed.
      }
      throw new AppError('IO_ERROR', 'The logo could not be saved.')
    }
    return { imagePath: STORE_LOGO_PATH }
  }

  /** Rejects arbitrary or missing renderer-supplied logo paths (VR-SET-05). */
  assertLogoReferenceExists(logoPath: string | null | undefined): void {
    if (!logoPath) return
    if (!isStoreLogoPath(logoPath) || !existsSync(this.absolute(logoPath))) throw logoError()
  }

  /** Removes the managed logo file after settings are saved without one. */
  deleteLogoFile(): void {
    try {
      unlinkSync(this.absolute(STORE_LOGO_PATH))
    } catch {
      // Already gone, or the workspace is read-only during shutdown.
    }
  }

  /**
   * Confirms a product's stored image references are ours and the files exist.
   * Rejects arbitrary renderer-supplied paths.
   */
  assertReferenceExists(imagePath: string | null | undefined, thumbPath: string | null | undefined): void {
    const hasImage = Boolean(imagePath)
    const hasThumb = Boolean(thumbPath)
    if (!hasImage && !hasThumb) return

    if (!imagePath || !isProductImagePath(imagePath)) {
      throw validationError('Choose the image again.', 'imagePath')
    }
    if (!thumbPath || !isProductThumbPath(thumbPath)) {
      throw validationError('Choose the image again.', 'thumbPath')
    }
    if (!existsSync(this.absolute(imagePath)) || !existsSync(this.absolute(thumbPath))) {
      throw validationError('That image is no longer available. Choose it again.', 'imagePath')
    }
  }

  /** Removes imported files; invalid or already-missing paths are ignored. */
  deleteFiles(imagePath: string | null | undefined, thumbPath: string | null | undefined): void {
    for (const [relativePath, pattern] of [
      [imagePath, PRODUCT_IMAGE_PATH_PATTERN],
      [thumbPath, PRODUCT_THUMB_PATH_PATTERN],
    ] as const) {
      if (!relativePath || !pattern.test(relativePath)) continue
      try {
        unlinkSync(this.absolute(relativePath))
      } catch {
        // Already gone, or the workspace is read-only during shutdown.
      }
    }
  }

  /** Absolute path for the privileged protocol handler, or null when invalid. */
  resolveForProtocol(variant: string, fileName: string): string | null {
    if (variant === 'branding') return this.resolveLogoForProtocol(fileName)
    const target = variant === 'thumb' ? `${THUMBS_DIR}/${fileName}` : `${PRODUCTS_DIR}/${fileName}`
    const allowed = variant === 'thumb' ? isProductThumbPath(target) : isProductImagePath(target)
    if (!allowed) return null
    const file = this.absolute(target)
    return existsSync(file) ? file : null
  }

  /** Absolute path for `pos-image://branding/logo.webp`, or null when absent. */
  resolveLogoForProtocol(fileName: string): string | null {
    if (fileName !== STORE_LOGO_FILE) return null
    const file = this.absolute(STORE_LOGO_PATH)
    return existsSync(file) ? file : null
  }
}
