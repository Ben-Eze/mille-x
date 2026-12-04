// D1.8 · Live follow between the laptop's Reader and the iPad's. Hold "show this place on the …" on one device and the
// other keeps following it: the leading device sends its view when its scrolling stops; the follower moves only when
// that view is off its screen. Kept here (in memory: a follow ends with the app), and passed on at once: to the laptop's
// windows by IPC, to the iPad by a long poll (GET /api/track?v=… answers when the version changes, or after 20 s).
import { BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Track, TrackState, TrackView } from '@shared/companion'
import { log } from './logger'

let state: TrackState = { v: 0, track: null }
const waiters = new Set<(s: TrackState) => void>()

type Action = 'start' | 'update' | 'stop'
function apply(by: 'laptop' | 'ipad', action: Action, view?: TrackView): TrackState {
  const cur = state.track
  let next: Track | null = cur
  if (action === 'start' && view) {
    next = { ...view, id: `${Date.now().toString(36)}`, primary: by }
    log('info', 'D1.8', `live follow: the ${by === 'laptop' ? 'iPad' : 'laptop'} follows the ${by}`)
  } else if (action === 'update' && view && cur && cur.primary === by) next = { ...cur, ...view }
  else if (action === 'stop' && cur) {
    next = null
    log('info', 'D1.8', `live follow stopped (from the ${by})`)
  }
  if (next === cur) return state
  state = { v: state.v + 1, track: next }
  BrowserWindow.getAllWindows().forEach((w) => w.webContents.send('companion:track', state))
  for (const w of [...waiters]) w(state)
  return state
}

export function registerTrack(): void {
  ipcMain.handle('companion:track', (_e: IpcMainInvokeEvent, action?: Action, view?: TrackView) => (action ? apply('laptop', action, view) : state))
}

/** The iPad's side: GET waits for a change (long poll); POST {action, view} starts, updates or stops. */
export async function trackRoute(req: IncomingMessage, res: ServerResponse, url: URL, body: () => Promise<{ action?: Action; view?: TrackView }>, json: (res: ServerResponse, code: number, o: unknown) => void): Promise<void> {
  if (req.method === 'POST') {
    const b = await body()
    if (b.action !== 'start' && b.action !== 'update' && b.action !== 'stop') return json(res, 400, { error: 'Bad action' })
    return json(res, 200, apply('ipad', b.action, b.view))
  }
  const have = Number(url.searchParams.get('v') ?? -1)
  if (have !== state.v) return json(res, 200, state)
  const done = (s: TrackState): void => {
    clearTimeout(timer)
    waiters.delete(done)
    json(res, 200, s)
  }
  const timer = setTimeout(() => done(state), 20_000)
  waiters.add(done)
  res.on('close', () => {
    clearTimeout(timer)
    waiters.delete(done)
  })
}
