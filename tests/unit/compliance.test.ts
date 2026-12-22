import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = join(process.cwd(), 'src')

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(full)
    return /\.(ts|tsx)$/.test(entry.name) ? [full] : []
  })
}

const FILES = sourceFiles(SRC).map((path) => ({
  path: relative(SRC, path).replaceAll('\\', '/'),
  text: readFileSync(path, 'utf8'),
}))

function matches(pattern: RegExp): string[] {
  return FILES.filter((file) => pattern.test(file.text)).map((file) => file.path)
}

/**
 * Constitution Art. 2.3/2.4 and AC-PAY-10 / AC-RCPT-08: the shipped source
 * must contain no device, printer, or payment-network API. `printToPDF` is the
 * only allowed Chromium print entry point and it is a document converter in
 * the receipt renderer.
 */
describe('hardware and network prohibition', () => {
  it('never references a scanner, cash drawer, card terminal or printer device', () => {
    expect(
      matches(
        /serialport|node-hid|usb-detection|escpos|navigator\.serial|navigator\.usb|getPrinters|getDefaultPrinter/i,
      ),
    ).toEqual([])
  })

  it('never opens the OS print dialog or calls the synchronous print API', () => {
    expect(matches(/window\.print\s*\(/)).toEqual([])
    expect(matches(/webContents\s*\.\s*print\s*\(/)).toEqual([])
  })

  it('uses printToPDF only as the isolated receipt document converter', () => {
    expect(matches(/printToPDF/)).toEqual(['main/services/receipt.renderer.ts'])
  })

  it('makes no POS network request and confines the updater to its adapter', () => {
    expect(
      matches(
        /(?<![.\w])fetch\s*\(|XMLHttpRequest|from ['"]node:(http|https|net|dgram|tls)['"]|require\(['"](http|https|net|dgram|tls)['"]\)/,
      ),
    ).toEqual([])
    expect(matches(/from ['"]electron-updater['"]/)).toEqual(['main/updater/electron.backend.ts'])
  })

  it('does not depend on a payment gateway or HTTP client package', () => {
    const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>
      devDependencies?: Record<string, string>
    }
    const names = [
      ...Object.keys(pkg.dependencies ?? {}),
      ...Object.keys(pkg.devDependencies ?? {}),
    ]
    expect(
      names.filter((name) =>
        /stripe|paypal|square|adyen|braintree|paymongo|axios|node-fetch|got|superagent/i.test(name),
      ),
    ).toEqual([])
  })
})
