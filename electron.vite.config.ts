import { resolve } from 'node:path'
import { execSync } from 'node:child_process'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { specMapPlugin } from './build/spec-map-plugin'

const shared = { '@shared': resolve(__dirname, 'src/shared') }
const commit = (() => {
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
})()

export default defineConfig({
  main: {
    resolve: { alias: shared },
    define: { __COMMIT__: JSON.stringify(commit) },
    build: { externalizeDeps: true }
  },
  preload: {
    resolve: { alias: shared },
    build: { externalizeDeps: true }
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    resolve: { alias: { ...shared, '@': resolve(__dirname, 'src/renderer/src') } },
    plugins: [react(), specMapPlugin(resolve(__dirname, 'src/renderer/src'))],
    server: { port: 5173 },
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/renderer/index.html'),
          companion: resolve(__dirname, 'src/renderer/companion.html')
        }
      }
    }
  }
})
