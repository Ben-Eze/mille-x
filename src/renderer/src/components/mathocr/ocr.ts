// P5.7 · Image → LaTeX, the local reader (see worker.ts and src/main/mathocr.ts). Prepares the image the way the
// model was trained (dark text on white, cropped to the maths, 384×384), runs it in the worker, tidies the LaTeX and
// says how sure it is: 'ok', 'unsure' (with the doubtful bits) or 'fail' (it can't read this).
import katex from 'katex'
import { texMacros } from '../texMacros'

export type Verdict = 'ok' | 'unsure' | 'fail'
export interface LocalRead {
  latex: string
  verdict: Verdict
  reason?: FailReason
  /** the bits the model was least sure of (for "Not sure about: …") */
  unsure: string[]
  /** average and lowest token probability (0–1) */
  mean: number
  min: number
  ms: number
}

const SIZE = 384

/** Image → the model's input: RGB in [-1, 1], channels first. */
export async function prepare(blob: Blob): Promise<Float32Array> {
  const bmp = await createImageBitmap(blob)
  const src = new OffscreenCanvas(bmp.width, bmp.height)
  const g = src.getContext('2d')!
  g.fillStyle = '#fff' // transparent PNGs: white paper
  g.fillRect(0, 0, bmp.width, bmp.height)
  g.drawImage(bmp, 0, 0)
  const img = g.getImageData(0, 0, bmp.width, bmp.height)
  const px = img.data
  const lum = (i: number): number => 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]
  // Dark-mode screenshots (light maths on a dark page): invert, so it looks like the printed maths it learnt from.
  let total = 0
  for (let i = 0; i < px.length; i += 4) total += lum(i)
  if (total / (px.length / 4) < 128) for (let i = 0; i < px.length; i += 4) (px[i] = 255 - px[i]), (px[i + 1] = 255 - px[i + 1]), (px[i + 2] = 255 - px[i + 2])
  g.putImageData(img, 0, 0)
  // Crop to the ink, with a small margin.
  let x0 = bmp.width, y0 = bmp.height, x1 = -1, y1 = -1
  for (let y = 0; y < bmp.height; y++)
    for (let x = 0; x < bmp.width; x++) {
      if (lum((y * bmp.width + x) * 4) < 200) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
    }
  if (x1 < 0) (x0 = 0), (y0 = 0), (x1 = bmp.width - 1), (y1 = bmp.height - 1)
  const pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.04) + 4
  const cw = x1 - x0 + 1 + 2 * pad
  const ch = y1 - y0 + 1 + 2 * pad
  const out = new OffscreenCanvas(SIZE, SIZE)
  const o = out.getContext('2d')!
  o.fillStyle = '#fff'
  o.fillRect(0, 0, SIZE, SIZE)
  o.imageSmoothingQuality = 'high'
  o.drawImage(src, x0 - pad, y0 - pad, cw, ch, 0, 0, SIZE, SIZE)
  const d = o.getImageData(0, 0, SIZE, SIZE).data
  const t = new Float32Array(3 * SIZE * SIZE)
  for (let i = 0; i < SIZE * SIZE; i++) for (let c = 0; c < 3; c++) t[c * SIZE * SIZE + i] = d[i * 4 + c] / 127.5 - 1
  return t
}

/** "\frac { a } { b }" → "\frac{a}{b}": spaces only where LaTeX needs them (after a command name, before a letter). */
export function tidy(s: string): string {
  const t = s.replace(/\s+/g, ' ').trim()
  let out = ''
  for (let i = 0; i < t.length; i++) {
    if (t[i] !== ' ') {
      out += t[i]
      continue
    }
    const next = t[i + 1] ?? ''
    const cmd = /\\[a-zA-Z]+$/.test(out)
    if (cmd && /[a-zA-Z0-9]/.test(next)) out += ' '
  }
  return out
}

/** Does KaTeX accept it (with the user's macros)? */
export function renders(latex: string): boolean {
  try {
    katex.renderToString(latex, { throwOnError: true, strict: 'ignore', displayMode: true, macros: texMacros() })
    return true
  } catch {
    return false
  }
}

/** Why a read failed, for the panel's message. */
export type FailReason = 'unreadable' | 'invalid' | 'text' | 'empty'

/** How sure the model was. Measured on real screenshots: maths it reads right averages ≥ 0.99 per token with no token
 *  under ~0.75; misreads (blurry, cut off, not maths) average ≤ 0.85. So: average under 0.9, LaTeX that doesn't
 *  render, or mostly words (it reads prose as \mathrm{a~sentence}) → it can't read this; a single token under 0.5 →
 *  it's unsure about that bit. */
export function judge(tokens: { text: string; p: number }[], latex: string): { verdict: Verdict; reason?: FailReason; unsure: string[]; mean: number; min: number } {
  if (!latex.trim() || !tokens.length) return { verdict: 'fail', reason: 'empty', unsure: [], mean: 0, min: 0 }
  const mean = tokens.reduce((a, t) => a + t.p, 0) / tokens.length
  const min = Math.min(...tokens.map((t) => t.p))
  const unsure = [...new Set(tokens.filter((t) => t.p < 0.5).map((t) => t.text.trim()).filter(Boolean))].slice(0, 6)
  const words = [...latex.matchAll(/\\(?:mathrm|text|textrm|mbox)\s*\{([^{}]*)\}/g)].filter((m) => (m[1].match(/~|\s/g) ?? []).length >= 2)
  const wordChars = words.reduce((a, m) => a + m[0].length, 0)
  if (wordChars > latex.length * 0.5) return { verdict: 'fail', reason: 'text', unsure: [], mean, min }
  if (!renders(latex)) return { verdict: 'fail', reason: 'invalid', unsure, mean, min }
  if (mean < 0.9) return { verdict: 'fail', reason: 'unreadable', unsure, mean, min }
  return { verdict: min < 0.5 ? 'unsure' : 'ok', unsure: min < 0.5 ? unsure : [], mean, min }
}

let worker: Worker | null = null
let seq = 0
const waiting = new Map<number, (r: { ok: boolean; tokens?: { text: string; p: number }[]; ms?: number; error?: string }) => void>()

/** Read the maths in an image with the downloaded model (in `dir`). */
export async function readLocally(blob: Blob, dir: string): Promise<LocalRead> {
  const pixels = await prepare(blob)
  if (!worker) {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e) => {
      waiting.get(e.data.id)?.(e.data)
      waiting.delete(e.data.id)
    }
  }
  const id = ++seq
  const base = `millex-file://local/${encodeURIComponent(dir.replace(/[\\/]+$/, '') + (dir.includes('\\') ? '\\' : '/'))}`
  const r = await new Promise<{ ok: boolean; tokens?: { text: string; p: number }[]; ms?: number; error?: string }>((resolve) => {
    waiting.set(id, resolve)
    worker!.postMessage({ id, base, pixels }, [pixels.buffer])
  })
  if (!r.ok) throw new Error(r.error)
  const tokens = r.tokens ?? []
  const latex = tidy(tokens.map((t) => t.text).join(''))
  return { latex, ...judge(tokens, latex), ms: r.ms ?? 0 }
}
