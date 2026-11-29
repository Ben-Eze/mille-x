// Runs the renderer on its own in a browser (no Electron). Useful for quick UI work and for opening the
// companion app on a phone/iPad on the same Wi-Fi: http://<laptop-ip>:5173/companion.html
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { specMapPlugin } from './build/spec-map-plugin'

export default defineConfig({
  root: resolve(__dirname, 'src/renderer'),
  resolve: {
    alias: { '@shared': resolve(__dirname, 'src/shared'), '@': resolve(__dirname, 'src/renderer/src') }
  },
  plugins: [react(), specMapPlugin(resolve(__dirname, 'src/renderer/src'))],
  server: { port: 5173 }
})
