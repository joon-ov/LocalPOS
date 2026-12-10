import { BrowserWindow } from 'electron'
import type { ImageInfo } from './image.validation'
import type { ImageTranscoder, TranscodedImage } from './image.service'
import { PRODUCT_IMAGE_STORED_SIDE, PRODUCT_THUMB_SIDE } from '../../shared/products'

/**
 * Chromium-backed image transcoder (ADR-010, architecture §11).
 *
 * Electron 45's `nativeImage` cannot decode WebP, and the project ships no
 * native image add-ons, so decoding/re-encoding happens in a hidden renderer
 * that Chromium already provides. The window is created lazily, is never shown,
 * and only receives already-validated image bytes.
 */
const PAGE = `<!doctype html><html><body><script>
async function __posToBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}
window.__posTranscode = async function (mime, b64, origW, origH, maxDim, thumbSide) {
  try {
    const binary = atob(b64)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
    const blob = new Blob([bytes], { type: mime })

    const scale = Math.min(1, maxDim / Math.max(origW, origH))
    const fullW = Math.max(1, Math.round(origW * scale))
    const fullH = Math.max(1, Math.round(origH * scale))
    const bitmap = await createImageBitmap(blob, {
      resizeWidth: fullW,
      resizeHeight: fullH,
      resizeQuality: 'high'
    })

    const fullCanvas = new OffscreenCanvas(fullW, fullH)
    const fullCtx = fullCanvas.getContext('2d')
    if (!fullCtx) throw new Error('canvas unavailable')
    fullCtx.imageSmoothingEnabled = true
    fullCtx.imageSmoothingQuality = 'high'
    fullCtx.drawImage(bitmap, 0, 0, fullW, fullH)
    const fullBlob = await fullCanvas.convertToBlob({ type: 'image/webp', quality: 0.9 })

    // 300x300 cover crop, centered (ui-design / architecture §11).
    const cover = Math.max(thumbSide / fullW, thumbSide / fullH)
    const sw = thumbSide / cover
    const sh = thumbSide / cover
    const sx = (fullW - sw) / 2
    const sy = (fullH - sh) / 2
    const thumbCanvas = new OffscreenCanvas(thumbSide, thumbSide)
    const thumbCtx = thumbCanvas.getContext('2d')
    if (!thumbCtx) throw new Error('canvas unavailable')
    thumbCtx.imageSmoothingEnabled = true
    thumbCtx.imageSmoothingQuality = 'high'
    thumbCtx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, thumbSide, thumbSide)
    const thumbBlob = await thumbCanvas.convertToBlob({ type: 'image/webp', quality: 0.85 })

    bitmap.close()
    return JSON.stringify({
      ok: true,
      width: fullW,
      height: fullH,
      full: await __posToBase64(fullBlob),
      thumb: await __posToBase64(thumbBlob)
    })
  } catch (error) {
    return JSON.stringify({ ok: false, message: String((error && error.message) || error) })
  }
}
</script></body></html>`

interface TranscoderResponse {
  ok: boolean
  width?: number
  height?: number
  full?: string
  thumb?: string
  message?: string
}

export class ChromiumImageTranscoder implements ImageTranscoder {
  private window: BrowserWindow | null = null
  private ready: Promise<BrowserWindow> | null = null
  private queue: Promise<unknown> = Promise.resolve()

  private ensureWindow(): Promise<BrowserWindow> {
    if (this.window && !this.window.isDestroyed()) return Promise.resolve(this.window)
    if (this.ready) return this.ready

    this.ready = new Promise<BrowserWindow>((resolve, reject) => {
      const win = new BrowserWindow({
        show: false,
        width: 1,
        height: 1,
        skipTaskbar: true,
        webPreferences: {
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          backgroundThrottling: false,
        },
      })
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      win.webContents.once('did-finish-load', () => {
        this.window = win
        resolve(win)
      })
      win.webContents.once('did-fail-load', (_event, code, description) => {
        this.ready = null
        win.destroy()
        reject(new Error(`Image transcoder failed to load (${code}: ${description})`))
      })
      void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(PAGE)}`)
    })

    return this.ready
  }

  transcode(input: Buffer, info: ImageInfo): Promise<TranscodedImage> {
    const run = this.queue.then(() => this.doTranscode(input, info))
    // A failed transcode must not poison the queue for the next import.
    this.queue = run.catch(() => undefined)
    return run
  }

  private async doTranscode(input: Buffer, info: ImageInfo): Promise<TranscodedImage> {
    const win = await this.ensureWindow()
    const source = input.toString('base64')
    // Dimensions were validated in main; pass them so Chromium can resize
    // during decode instead of allocating the full bitmap.
    const call = `window.__posTranscode(${JSON.stringify(info.mime)}, ${JSON.stringify(source)}, ${info.width}, ${info.height}, ${PRODUCT_IMAGE_STORED_SIDE}, ${PRODUCT_THUMB_SIDE})`
    const raw = (await win.webContents.executeJavaScript(call, true)) as string
    let parsed: TranscoderResponse
    try {
      parsed = JSON.parse(raw) as TranscoderResponse
    } catch {
      throw new Error('The image transcoder returned an unexpected result.')
    }
    if (!parsed.ok || !parsed.full || !parsed.thumb) {
      throw new Error(parsed.message ?? 'The image could not be processed.')
    }
    return {
      full: Buffer.from(parsed.full, 'base64'),
      thumb: Buffer.from(parsed.thumb, 'base64'),
      width: parsed.width ?? info.width,
      height: parsed.height ?? info.height,
    }
  }

  dispose(): void {
    if (this.window && !this.window.isDestroyed()) this.window.destroy()
    this.window = null
    this.ready = null
  }
}
