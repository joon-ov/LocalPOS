import { writeFile } from 'node:fs/promises'
import { AppError } from '../../shared/errors'
import { formatCentavos } from '../../shared/money'
import type { ReceiptExportResult } from '../../shared/receipt'
import type { SaleExportCsvInput } from '../../shared/schemas'
import type { SaleSummary } from '../../shared/types'
import type { Logger } from '../logger'
import type { SaleActor, SaleService } from './sale.service'

export type ChooseCsvPath = (defaultName: string) => Promise<string | null>

export interface SalesCsvExportDeps {
  sales: SaleService
  chooseSavePath: ChooseCsvPath
  showItemInFolder: (path: string) => void
  logger: Logger
}

function csvEscape(value: string | number | null): string {
  if (value === null) return ''
  const text = String(value)
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`
  return text
}

function formatLocalIso(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function rowToCsv(row: SaleSummary): string {
  return [
    row.receiptNo,
    formatLocalIso(row.createdAt),
    row.cashierName,
    row.itemCount,
    formatCentavos(row.subtotalCentavos),
    formatCentavos(row.discountCentavos),
    formatCentavos(row.taxCentavos),
    formatCentavos(row.totalCentavos),
    row.paymentMethod,
    row.status,
    row.voidReason,
    row.voidedByName,
    row.voidedAt ? formatLocalIso(row.voidedAt) : null,
  ]
    .map(csvEscape)
    .join(',')
}

const HEADER = [
  'Receipt No',
  'Date/Time',
  'Cashier',
  'Item Count',
  'Subtotal',
  'Discount',
  'Tax',
  'Total',
  'Payment Method',
  'Status',
  'Void Reason',
  'Voided By',
  'Voided At',
].join(',')

export class SalesCsvExportService {
  private readonly exportedPaths = new Set<string>()

  constructor(private readonly deps: SalesCsvExportDeps) {}

  async export(input: SaleExportCsvInput, actor: SaleActor): Promise<ReceiptExportResult> {
    // Permission is enforced by the same scoped list query.
    const rows = this.deps.sales.listForExport(input, actor)

    const today = new Date()
    const pad = (n: number) => String(n).padStart(2, '0')
    const defaultName = `sales-${today.getFullYear()}${pad(today.getMonth() + 1)}${pad(today.getDate())}.csv`
    const chosen = await this.deps.chooseSavePath(defaultName)
    if (!chosen) return { cancelled: true }

    const targetPath = chosen.toLowerCase().endsWith('.csv') ? chosen : `${chosen}.csv`
    const body = '\ufeff' + HEADER + '\n' + rows.map(rowToCsv).join('\n') + (rows.length > 0 ? '\n' : '')
    try {
      await writeFile(targetPath, body, 'utf8')
    } catch (error) {
      this.deps.logger.warn('sales.export_failed', {
        message: error instanceof Error ? error.message : String(error),
      })
      throw new AppError('IO_ERROR', 'Could not save the CSV. Choose another location.')
    }

    this.exportedPaths.add(targetPath)
    this.deps.logger.info('sales.exported_csv', { count: rows.length })
    return { cancelled: false, path: targetPath }
  }

  showInFolder(path: string): { ok: true } {
    if (!this.exportedPaths.has(path)) {
      throw new AppError('FORBIDDEN', 'That file was not exported by this app.')
    }
    this.deps.showItemInFolder(path)
    return { ok: true }
  }
}
