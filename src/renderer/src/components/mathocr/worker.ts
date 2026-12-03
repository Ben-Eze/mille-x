// P5.7 · Runs Pix2Text-MFR (a TrOCR model for maths) in a worker with ONNX Runtime (WebAssembly), so the app never
// stalls while it reads. In: a 384×384 image already normalised (see ocr.ts). Out: the LaTeX and, for every token, how
// sure the model was, so the panel can say when it isn't.
import * as ort from 'onnxruntime-web/wasm'
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'

ort.env.wasm.wasmPaths = { wasm: wasmUrl }
ort.env.wasm.numThreads = 1 // threads need cross-origin isolation, which the app window doesn't have

const START = 2 // decoder_start_token_id
const END = 2 // eos_token_id
const MAX_TOKENS = 400

let encoder: ort.InferenceSession | null = null
let decoder: ort.InferenceSession | null = null
let vocab: string[] = []

// GPT-2 byte-level BPE: each byte is shown as a printable character; map them back.
const byteOf = (() => {
  const bs: number[] = []
  for (let i = 33; i <= 126; i++) bs.push(i)
  for (let i = 161; i <= 172; i++) bs.push(i)
  for (let i = 174; i <= 255; i++) bs.push(i)
  const cs = [...bs]
  let n = 0
  for (let b = 0; b < 256; b++) if (!bs.includes(b)) bs.push(b), cs.push(256 + n++)
  const m = new Map<string, number>()
  bs.forEach((b, i) => m.set(String.fromCharCode(cs[i]), b))
  return m
})()
const decodeBytes = (s: string): string => new TextDecoder().decode(new Uint8Array([...s].map((c) => byteOf.get(c) ?? 63)))

async function load(base: string): Promise<void> {
  if (encoder && decoder) return
  const get = async (f: string): Promise<ArrayBuffer> => {
    const r = await fetch(base + f)
    if (!r.ok) throw new Error(`Couldn't load ${f} (${r.status})`)
    return r.arrayBuffer()
  }
  const tok = JSON.parse(new TextDecoder().decode(await get('tokenizer.json'))) as { model: { vocab: Record<string, number> } }
  vocab = []
  for (const [t, i] of Object.entries(tok.model.vocab)) vocab[i] = t
  const opts: ort.InferenceSession.SessionOptions = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }
  encoder = await ort.InferenceSession.create(new Uint8Array(await get('encoder_model.onnx')), opts)
  decoder = await ort.InferenceSession.create(new Uint8Array(await get('decoder_model.onnx')), opts)
}

export interface Token {
  text: string
  p: number
}

async function read(pixels: Float32Array, quick: boolean): Promise<{ tokens: Token[]; ms: number }> {
  const t0 = performance.now()
  const enc = await encoder!.run({ [encoder!.inputNames[0]]: new ort.Tensor('float32', pixels, [1, 3, 384, 384]) })
  const hidden = enc[encoder!.outputNames[0]]
  const ids: number[] = [START]
  const tokens: Token[] = []
  for (let step = 0; step < MAX_TOKENS; step++) {
    const feeds: Record<string, ort.Tensor> = {}
    for (const name of decoder!.inputNames) {
      if (name.includes('input_ids')) feeds[name] = new ort.Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [1, ids.length])
      else if (name.includes('encoder_hidden_states')) feeds[name] = hidden
      else if (name.includes('attention_mask')) feeds[name] = new ort.Tensor('int64', new BigInt64Array(hidden.dims[1]).fill(1n), [1, hidden.dims[1]])
    }
    const out = await decoder!.run(feeds)
    const logits = out[decoder!.outputNames[0]]
    const V = logits.dims[2]
    const data = logits.data as Float32Array
    const row = data.subarray((ids.length - 1) * V, ids.length * V)
    let best = 0
    let max = -Infinity
    for (let i = 0; i < V; i++) if (row[i] > max) (max = row[i]), (best = i)
    let sum = 0
    for (let i = 0; i < V; i++) sum += Math.exp(row[i] - max)
    const p = 1 / sum
    if (best === END) break
    ids.push(best)
    tokens.push({ text: vocab[best] ?? '', p })
    // Background scans (is this picture maths?): give up early on what clearly isn't, so photos and figures cost little.
    if (quick && tokens.length === 16 && tokens.reduce((a, t) => a + t.p, 0) / 16 < 0.85) break
  }
  // Byte-level tokens → text, token by token (so each keeps its probability).
  return { tokens: tokens.map((t) => ({ text: decodeBytes(t.text), p: t.p })), ms: Math.round(performance.now() - t0) }
}

self.onmessage = async (e: MessageEvent<{ id: number; base: string; pixels: Float32Array; quick?: boolean }>) => {
  const { id, base, pixels, quick } = e.data
  try {
    await load(base)
    const r = await read(pixels, !!quick)
    ;(self as unknown as Worker).postMessage({ id, ok: true, ...r })
  } catch (err) {
    ;(self as unknown as Worker).postMessage({ id, ok: false, error: String((err as Error).message ?? err) })
  }
}
