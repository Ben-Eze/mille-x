// D2.2 voice notes and D2.3 photos: captured on the phone, queued in IndexedDB (they can be MBs), uploaded on sync.
export interface Upload {
  id: string
  kind: 'photo' | 'voice'
  mime: string
  data: string // base64
  caption?: string
  transcript?: string
  seconds?: number
  thumb?: string
  time: string
}

const DB = 'millex-companion'
const STORE = 'uploads'

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' })
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db()
  return new Promise((resolve, reject) => {
    const r = fn(d.transaction(STORE, mode).objectStore(STORE))
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}

export const queueUpload = (u: Upload): Promise<IDBValidKey> => tx('readwrite', (s) => s.put(u))
export const pendingUploads = (): Promise<Upload[]> => tx('readonly', (s) => s.getAll() as IDBRequest<Upload[]>)
export const doneUpload = (id: string): Promise<undefined> => tx('readwrite', (s) => s.delete(id) as IDBRequest<undefined>)

const toBase64 = (blob: Blob): Promise<string> =>
  new Promise((resolve) => {
    const fr = new FileReader()
    fr.onload = () => resolve(String(fr.result).split(',')[1])
    fr.readAsDataURL(blob)
  })

/** Downscale a photo to ≤1600px JPEG so uploads stay small. Returns base64 + a small thumbnail data URL. */
export async function preparePhoto(file: File): Promise<{ data: string; thumb: string }> {
  const img = await createImageBitmap(file)
  const scale = Math.min(1, 1600 / Math.max(img.width, img.height))
  const c = document.createElement('canvas')
  c.width = Math.round(img.width * scale)
  c.height = Math.round(img.height * scale)
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.82))
  const t = document.createElement('canvas')
  const ts = 120 / Math.max(c.width, c.height)
  t.width = Math.round(c.width * ts)
  t.height = Math.round(c.height * ts)
  t.getContext('2d')!.drawImage(c, 0, 0, t.width, t.height)
  return { data: await toBase64(blob), thumb: t.toDataURL('image/jpeg', 0.7) }
}

export const canRecord = (): boolean => window.isSecureContext && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined'

interface SpeechRec {
  continuous: boolean
  interimResults: boolean
  lang: string
  onresult: ((e: { results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null
  start(): void
  stop(): void
}

/** Records audio; if the browser offers speech recognition, also returns a live transcript. */
export class VoiceRecorder {
  private rec: MediaRecorder | null = null
  private chunks: Blob[] = []
  private speech: SpeechRec | null = null
  private started = 0
  transcript = ''
  onTranscript: ((t: string) => void) | null = null

  async start(): Promise<void> {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    const mime = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find((m) => MediaRecorder.isTypeSupported(m)) ?? ''
    this.rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined)
    this.chunks = []
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data)
    this.rec.start(1000)
    this.started = Date.now()
    const SR = (window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec }).SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition?: new () => SpeechRec }).webkitSpeechRecognition
    if (SR) {
      try {
        this.speech = new SR()
        this.speech.continuous = true
        this.speech.interimResults = true
        this.speech.lang = navigator.language || 'en-GB'
        this.speech.onresult = (e) => {
          this.transcript = Array.from(e.results).map((r) => r[0].transcript).join(' ').trim()
          this.onTranscript?.(this.transcript)
        }
        this.speech.start()
      } catch {
        this.speech = null
      }
    }
  }

  async stop(): Promise<{ data: string; mime: string; seconds: number; transcript: string }> {
    const rec = this.rec!
    const done = new Promise<void>((r) => (rec.onstop = () => r()))
    rec.stop()
    rec.stream.getTracks().forEach((t) => t.stop())
    this.speech?.stop()
    await done
    const blob = new Blob(this.chunks, { type: rec.mimeType || 'audio/mp4' })
    return { data: await toBase64(blob), mime: blob.type, seconds: (Date.now() - this.started) / 1000, transcript: this.transcript }
  }
}
