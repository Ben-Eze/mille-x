import type { MillexApi } from '../shared/api'

declare global {
  interface Window {
    /** Present in the Electron app; undefined when the UI runs in a plain browser (npm run dev:web). */
    millex?: MillexApi
  }
}

export {}
