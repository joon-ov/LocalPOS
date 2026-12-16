import { writeFile } from 'node:fs/promises'
import { AppError } from '../../shared/errors'
import { formatCentavos } from '../../shared/money'
import type { ReceiptExportResult } from '../../shared/receipt'
import type { ReportExportInput } from '../../shared/schemas'
import type { Logger } from '../logger'
import type { ReportService } from './report.service'

export type ChooseReportPath = (defaultName: string) => Promise<string | null>

export interface ReportExportDeps {
  reports: ReportService
  chooseSavePath: ChooseReportPath
  showItemInFolder: (path: string) => void
  logger: Logger
}

function esc(value: string | number | null): string {
  if (value === null) return ''
  const text = String(value)
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`
  return text
}

function line(values: (string | number | null)[]): string {
  return values.map(esc).join(',')
}

function pct(bp: number): string {
  return (bp / 100).toFixed(1) + '%'
}

export class ReportExportService {
  private readonly exportedPaths = new Set<string>()

  constructor(private readonly deps: ReportExportDeps) {}

  async export(input: ReportExportInput): Promise<ReceiptExportResult> {
    const { defaultName, content } = this.render(input)

    const chosen = await this.deps.chooseSavePath(defaultName)
    if (!chosen) return { cancelled: true }
    const targetPath = chosen.toLowerCase().endsWith('.csv') ? chosen : `${chosen}.csv`

    try {
      await writeFile(targetPath, '\ufeff' + content, 'utf8')
    } catch (error) {
      this.deps.logger.warn('reports.export_failed', {
        message: error instanceof Error ? error.message : String(error),
      })
      throw new AppError('IO_ERROR', 'Could not save the CSV. Choose another location.')
    }

    this.exportedPaths.add(targetPath)
    this.deps.logger.info('reports.exported_csv', { block: input.block, path: targetPath })
    return { cancelled: false, path: targetPath }
  }

  showInFolder(path: string): { ok: true } {
    if (!this.exportedPaths.has(path)) {
      throw new AppError('FORBIDDEN', 'That file was not exported by this app.')
    }
    this.deps.showItemInFolder(path)
    return { ok: true }
  }

  private render(input: ReportExportInput): { defaultName: string; content: string } {
    const range = { preset: input.preset, from: input.from, to: input.to }
    switch (input.block) {
      case 'summary': {
        const r = this.deps.reports.summary(range)
        const rows = [
          line(['Metric', 'Value']),
          line(['Range', r.range.label]),
          line(['Gross sales', formatCentavos(r.grossCentavos)]),
          line(['Sales excl. tax', formatCentavos(r.netCentavos)]),
          line(['Transactions', r.transactions]),
          line(['Average sale', formatCentavos(r.averageCentavos)]),
          line(['Items sold', r.itemsSold]),
          line(['Discounts given', formatCentavos(r.discountCentavos)]),
          line(['Tax collected', formatCentavos(r.taxCentavos)]),
          line(['Voids (count)', r.voidCount]),
          line(['Voids (value)', formatCentavos(r.voidValueCentavos)]),
        ]
        return { defaultName: `summary-${r.range.fromDay}-to-${r.range.toDay}.csv`, content: rows.join('\n') + '\n' }
      }
      case 'payments': {
        const r = this.deps.reports.payments(range)
        const rows = [
          line(['Payment method', 'Transactions', 'Total', 'Share']),
          ...r.rows.map((row) => line([row.label, row.count, formatCentavos(row.totalCentavos), pct(row.shareBp)])),
        ]
        return { defaultName: `payments-${r.range.fromDay}-to-${r.range.toDay}.csv`, content: rows.join('\n') + '\n' }
      }
      case 'products': {
        const r = this.deps.reports.topProducts({ ...range, limit: input.topLimit ?? 10 })
        const rows = [
          line(['Product', 'Quantity sold', 'Revenue', 'Share']),
          ...r.rows.map((row) => line([row.name, row.quantity, formatCentavos(row.revenueCentavos), pct(row.shareBp)])),
        ]
        return { defaultName: `top-products-${r.range.fromDay}-to-${r.range.toDay}.csv`, content: rows.join('\n') + '\n' }
      }
      case 'categories': {
        const r = this.deps.reports.categories(range)
        const rows = [
          line(['Category', 'Revenue', 'Share']),
          ...r.rows.map((row) => line([row.name, formatCentavos(row.revenueCentavos), pct(row.shareBp)])),
        ]
        return { defaultName: `categories-${r.range.fromDay}-to-${r.range.toDay}.csv`, content: rows.join('\n') + '\n' }
      }
      case 'timeseries': {
        const r = this.deps.reports.timeseries(range)
        const rows = [
          line(['Period', 'Sales', 'Transactions']),
          ...r.rows.map((row) => line([row.label, formatCentavos(row.totalCentavos), row.transactions])),
        ]
        return { defaultName: `sales-over-time-${r.range.fromDay}-to-${r.range.toDay}.csv`, content: rows.join('\n') + '\n' }
      }
      case 'cashiers': {
        const r = this.deps.reports.cashiers(range)
        const rows = [
          line(['Cashier', 'Transactions', 'Gross sales', 'Average sale', 'Items sold', 'Voids']),
          ...r.rows.map((row) =>
            line([row.name, row.count, formatCentavos(row.grossCentavos), formatCentavos(row.averageCentavos), row.itemsSold, row.voidCount]),
          ),
        ]
        return { defaultName: `cashiers-${r.range.fromDay}-to-${r.range.toDay}.csv`, content: rows.join('\n') + '\n' }
      }
      default: {
        const _exhaustive: never = input.block
        throw new AppError('VALIDATION_ERROR', `Unknown report export: ${String(_exhaustive)}`)
      }
    }
  }
}
