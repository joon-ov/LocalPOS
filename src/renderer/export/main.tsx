import { createRoot } from 'react-dom/client'
import type { ReceiptDTO } from '@shared/receipt'
import { ReceiptDocument } from '../components/receipt/ReceiptDocument'
import '../app/index.css'

declare global {
  interface Window {
    __receiptReady?: Promise<void>
  }
}

function decodePayload(encoded: string): ReceiptDTO | null {
  try {
    const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/')
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
    const binary = atob(padded)
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes))
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      !('store' in parsed) ||
      !('items' in parsed) ||
      !Array.isArray((parsed as ReceiptDTO).items)
    ) {
      return null
    }
    return parsed as ReceiptDTO
  } catch {
    return null
  }
}

const dto = decodePayload(window.location.hash.replace(/^#/, ''))
const container = document.getElementById('root')
if (!container) throw new Error('Missing #root container')

const root = createRoot(container)
root.render(
  dto ? (
    <ReceiptDocument dto={dto} variant="export" />
  ) : (
    <p style={{ padding: 16, fontFamily: 'sans-serif' }}>Receipt data is unavailable.</p>
  ),
)

// The main process awaits this before measuring and capturing the document.
// Wait for images (including the store logo) so exports never capture a blank mark.
window.__receiptReady = new Promise<void>((resolve, reject) => {
  requestAnimationFrame(() => {
    requestAnimationFrame(async () => {
      if (!dto) {
        reject(new Error('Receipt payload could not be decoded'))
        return
      }
      try {
        const images = [...document.querySelectorAll('img')]
        await Promise.all(
          images.map(async (img) => {
            if (!img.complete) {
              await new Promise<void>((done) => {
                img.addEventListener('load', () => done(), { once: true })
                img.addEventListener('error', () => done(), { once: true })
              })
            }
            if (img.decode) await img.decode().catch(() => {})
          }),
        )
      } finally {
        resolve()
      }
    })
  })
})
