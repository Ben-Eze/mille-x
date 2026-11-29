// Copies PDF.js character maps and standard fonts into the renderer's public folder (needed for some PDFs).
const { cpSync, existsSync } = require('node:fs')
const { join } = require('node:path')
const src = join(__dirname, '..', 'node_modules', 'pdfjs-dist')
const dest = join(__dirname, '..', 'src', 'renderer', 'public', 'pdfjs')
if (existsSync(src)) {
  cpSync(join(src, 'cmaps'), join(dest, 'cmaps'), { recursive: true })
  cpSync(join(src, 'standard_fonts'), join(dest, 'standard_fonts'), { recursive: true })
}
