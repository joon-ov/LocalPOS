declare module '*?raw' {
  const content: string
  export default content
}

import type { PosApi } from './types'

declare global {
  interface Window {
    /** Present only in the Electron renderer, injected by the preload bridge. */
    pos: PosApi
  }
}

export {}
