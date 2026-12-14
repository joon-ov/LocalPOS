import { AppError } from '../../shared/errors'
import { receiptFileName } from '../../shared/receipt'
import type {
  ReceiptDTO,
  ReceiptExportInput,
  ReceiptExportResult,
  ReceiptFormat,
} from '../../shared/receipt'
import type { Logger } from '../logger'
import type { SaleActor, SaleService } from './sale.service'

/**
 * Writes a receipt to a file chosen through the native save dialog.
 * The renderer can never supply a path (VR-RCPT-06); it only sends a sale id
 * and a format. No printer API is reachable from here (FR-RCPT-10).
 */
export interface ReceiptRendererPort {
  render(dto: ReceiptDTO, format: ReceiptFormat, targetPath: string): Promise<void>
}

export type ChooseReceiptPath = (
  defaultName: string,
  format: ReceiptFormat,
) => Promise<string | null>

export interface ReceiptExportServiceOptions {
  sales: SaleService
  renderer: ReceiptRendererPort
  chooseSavePath: ChooseReceiptPath
  showItemInFolder: (path: string) => void
  logger: Logger
}

function ensureExtension(path: string, format: ReceiptFormat): string {
  return path.toLowerCase().endsWith(`.${format}`) ? path : `${path}.${format}`
}

export class ReceiptExportService {
  private readonly exportedPaths = new Set<string>()

  constructor(private readonly options: ReceiptExportServiceOptions) {}

  async export(input: ReceiptExportInput, actor: SaleActor): Promise<ReceiptExportResult> {
    // Permission and snapshot checks happen before any dialog is shown.
    const receipt = this.options.sales.receipt(input.saleId, actor)
    const defaultName = receiptFileName(receipt.receiptNo, input.format)
    const chosen = await this.options.chooseSavePath(defaultName, input.format)
    if (chosen === null || chosen.trim() === '') return { cancelled: true }

    const path = ensureExtension(chosen, input.format)
    try {
      await this.options.renderer.render(receipt, input.format, path)
    } catch (error) {
      this.options.logger.warn('receipt.export_failed', {
        saleId: input.saleId,
        format: input.format,
        message: error instanceof Error ? error.message : String(error),
      })
      throw new AppError('IO_ERROR', 'Could not save the file. Choose another location.')
    }

    this.exportedPaths.add(path)
    this.options.logger.info('receipt.exported', { saleId: input.saleId, format: input.format })
    return { cancelled: false, path }
  }

  /** Opens the file manager only for a path this service wrote. */
  showInFolder(path: string): { ok: true } {
    if (!this.exportedPaths.has(path)) {
      throw new AppError('FORBIDDEN', 'That file was not created by this app.')
    }
    this.options.showItemInFolder(path)
    return { ok: true }
  }
}
