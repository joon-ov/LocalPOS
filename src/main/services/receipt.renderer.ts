import { BrowserWindow } from 'electron'
import type { Session } from 'electron'
import { writeFile } from 'node:fs/promises'
import type { ReceiptDTO, ReceiptFormat } from '../../shared/receipt'
import type { ReceiptRendererPort } from './receipt.service'

export interface ReceiptExportEntry {
  /** Vite dev server base URL, or null in a packaged build. */
  devUrl: string | null
  /** Built `out/renderer/export.html`. */
  filePath: string
  /** Isolated in-memory session so 2× PNG zoom never affects the main window. */
  session?: Session
}

const RECEIPT_WIDTH_PX = 380
const PNG_SCALE = 2
const MAX_CAPTURE_HEIGHT_PX = 16_000

const MEASURE_SCRIPT = `Math.ceil(Math.max(
  document.querySelector('article')?.getBoundingClientRect().height ?? 0,
  document.body.scrollHeight,
  1
))`

const AFTER_PAINT_SCRIPT =
  'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))'

/**
 * Renders the receipt in a hidden Chromium window and writes PDF or PNG.
 * `printToPDF` is a document converter here; no printer is enumerated or
 * invoked and the OS print dialog is never shown (FR-RCPT-10/11).
 */
export class ChromiumReceiptRenderer implements ReceiptRendererPort {
  constructor(private readonly entry: ReceiptExportEntry) {}

  async render(dto: ReceiptDTO, format: ReceiptFormat, targetPath: string): Promise<void> {
    const payload = Buffer.from(JSON.stringify(dto), 'utf8').toString('base64url')
    const window = new BrowserWindow({
      width: RECEIPT_WIDTH_PX,
      height: 900,
      useContentSize: true,
      show: false,
      enableLargerThanScreen: true,
      backgroundColor: '#ffffff',
      webPreferences: {
        session: this.entry.session,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        spellcheck: false,
        backgroundThrottling: false,
      },
    })

    try {
      window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      window.webContents.on('will-navigate', (event) => event.preventDefault())

      if (this.entry.devUrl) {
        const url = new URL('/export.html', this.entry.devUrl)
        url.hash = payload
        await window.loadURL(url.toString())
      } else {
        await window.loadFile(this.entry.filePath, { hash: payload })
      }

      // The export entry resolves this promise after React has painted.
      await window.webContents.executeJavaScript('window.__receiptReady')

      const cssHeight = await this.measureCssHeight(window)
      const contentHeight = Math.min(Math.max(cssHeight, 1), MAX_CAPTURE_HEIGHT_PX)
      window.setContentSize(RECEIPT_WIDTH_PX, contentHeight)

      if (format === 'pdf') {
        // Zoom 1: 96 CSS px per inch, so the page is exactly 380 px wide.
        window.webContents.setZoomFactor(1)
        const pdf = await window.webContents.printToPDF({
          printBackground: true,
          pageSize: {
            width: RECEIPT_WIDTH_PX / 96,
            height: contentHeight / 96,
          },
          margins: { top: 0, bottom: 0, left: 0, right: 0 },
        })
        await writeFile(targetPath, pdf)
        return
      }

      // 2× capture: at zoom 2 the CSS viewport stays 380 px wide when the
      // window is 760 DIP wide, so the layout is identical and pixels double.
      window.webContents.setZoomFactor(PNG_SCALE)
      window.setContentSize(RECEIPT_WIDTH_PX * PNG_SCALE, contentHeight * PNG_SCALE)
      await window.webContents.executeJavaScript(AFTER_PAINT_SCRIPT)

      // Re-measure after the resize; a late font swap can change the height.
      const scaledCssHeight = Math.min(
        Math.max(await this.measureCssHeight(window), 1),
        MAX_CAPTURE_HEIGHT_PX,
      )
      const captureHeight = scaledCssHeight * PNG_SCALE
      if (captureHeight !== contentHeight * PNG_SCALE) {
        window.setContentSize(RECEIPT_WIDTH_PX * PNG_SCALE, captureHeight)
        await window.webContents.executeJavaScript(AFTER_PAINT_SCRIPT)
      }

      const image = await window.webContents.capturePage({
        x: 0,
        y: 0,
        width: RECEIPT_WIDTH_PX * PNG_SCALE,
        height: captureHeight,
      })
      if (image.isEmpty()) throw new Error('Receipt capture was empty')
      const scaled = image.resize({ width: RECEIPT_WIDTH_PX * PNG_SCALE, quality: 'best' })
      await writeFile(targetPath, scaled.toPNG())
    } finally {
      if (!window.isDestroyed()) window.destroy()
    }
  }

  private async measureCssHeight(window: BrowserWindow): Promise<number> {
    const measured = await window.webContents.executeJavaScript(MEASURE_SCRIPT)
    const value = Number(measured)
    return Number.isFinite(value) && value > 0 ? value : 900
  }
}
