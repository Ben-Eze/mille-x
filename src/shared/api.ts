// Types shared by main, preload and renderer. The renderer sees the bridge as window.millex (optional: the UI also
// runs in a plain browser via `npm run dev:web`, where it falls back to local mocks).

export interface RootsConfig {
  /** Research root, normally in OneDrive: papers\, web\, inbox\, projects\ (PR, non-negotiable 4) */
  researchRoot: string
  /** Code root, local and under git, never in OneDrive */
  codeRoot: string
  configuredAt: string
}

/** DV.6 · a message from Claude Code (scripts/notify.mjs → <settings>/messages/<id>.json) */
export interface DevMessage {
  id: string
  at: string
  from?: string
  text: string
  branch?: string
  repo?: string
  /** DV.6 a button on the message: merge the branch into main (where `repo` has it checked out) and build, or
   *  restart into the update that's ready */
  action?: { kind: 'merge-build'; branch: string; repo: string } | { kind: 'restart' }
  /** while its action runs: what it's doing; when it failed: why */
  progress?: string
  error?: string
}

export interface AppConfig {
  version: 1
  roots?: RootsConfig
  /** True when the user chose "Explore with mock data" on first run */
  skippedRoots?: boolean
  /** True when the roots were picked automatically on first run */
  autoRoots?: boolean
  currentProject?: string
  /** P11.6 · how long before a deadline to remind, by how far away it is (Settings › Board) */
  reminders?: { tiers?: { within: number; lead: number }[]; workHours?: { start: number; end: number; days?: number[] } }
  /** DS.3 · which Tailscale gives the secure address: the installed app, or mille-X's own without admin (and the
   *  folder holding its tailscale + tailscaled, if you chose one) */
  tailscale?: { mode?: 'app' | 'userspace'; dir?: string }
  /** Settings › Research: session gap, clipboard history, quotes, Missing (ResearchSettings; defaults fill the rest) */
  research?: Partial<import('./types').ResearchSettings>
  /** links-v2 (5 Dec 2026): guessed links removed from this research root's trails and items (once; a backup is kept) */
  linksV2?: string
}

export interface RootSuggestions {
  research: string
  code: string
  oneDrive: string | null
}

export interface RootsCheck {
  ok: boolean
  errors: string[]
  warnings: string[]
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'action'

export interface LogEvent {
  t: number
  level: LogLevel
  /** Spec ID (e.g. "P4") or subsystem ("main", "IPC", "sync") */
  source: string
  msg: string
  stack?: string
  data?: unknown
}

export interface EnvInfo {
  build: 'Dev' | 'Stable' | 'Web'
  version: string
  commit: string
  os: string
  electron: string
  repoPath: string | null
  /** used only to shorten paths for display ("~\…") so screenshots and reports don't show the user folder */
  home: string
}

export interface ReportResult {
  path: string
  screenshotPath?: string
}

export interface MillexApi {
  /** Generic request to a main-process handler (see src/main/ipc-*.ts) */
  invoke<T = unknown>(channel: string, ...args: unknown[]): Promise<T>
  /** Fire-and-forget message to main (ipcRenderer.send) */
  send(channel: string, ...args: unknown[]): void
  /** Subscribe to a main-process event channel */
  on<T = unknown>(channel: string, cb: (v: T) => void): () => void
  /** Absolute path of a dropped File (Electron webUtils) */
  pathForFile(f: File): string
  getConfig(): Promise<AppConfig>
  suggestRoots(): Promise<RootSuggestions>
  checkRoots(research: string, code: string): Promise<RootsCheck>
  saveRoots(research: string, code: string): Promise<AppConfig>
  skipRoots(): Promise<AppConfig>
  pickFolder(defaultPath?: string): Promise<string | null>

  env(): Promise<EnvInfo>
  log(e: LogEvent): void
  mainLogs(): Promise<LogEvent[]>
  onMainLog(cb: (e: LogEvent) => void): () => void

  /** Commands triggered outside the renderer, e.g. the global Ctrl+Shift+Space capture shortcut */
  onCommand(cb: (id: string) => void): () => void

  setFullScreen(on: boolean): void
  captureScreenshot(): Promise<string>
  writeReport(slug: string, markdown: string, screenshotDataUrl?: string): Promise<ReportResult>
  openCompanionPreview(): void
  showInFolder(path: string): void

  /** Screenshot mode (npm run shots): main asks the UI to show a scene, UI replies when it has rendered */
  onShot(cb: (scene: string) => void): () => void
  shotReady(scene: string): void
  shotScenes(ids: string[]): void
}

export const IPC = {
  getConfig: 'config:get',
  suggestRoots: 'roots:suggest',
  checkRoots: 'roots:check',
  saveRoots: 'roots:save',
  skipRoots: 'roots:skip',
  pickFolder: 'dialog:pickFolder',
  env: 'env:get',
  log: 'log:write',
  mainLogs: 'log:main',
  mainLog: 'log:main:event',
  command: 'command:run',
  fullScreen: 'window:fullscreen',
  screenshot: 'window:screenshot',
  writeReport: 'dev:writeReport',
  companionPreview: 'window:companionPreview',
  showInFolder: 'shell:showInFolder',
  shot: 'shots:scene',
  shotReady: 'shots:ready',
  shotScenes: 'shots:scenes'
} as const
