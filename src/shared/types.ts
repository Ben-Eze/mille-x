import type { Macros } from './macros'
import type { PaperStyle } from './blankPdf'
// Data model shared by main and renderer (docs/02 §0 "Data on disk"). Everything here is stored as plain JSON / MD
// files in the research root; nothing lives only in an app cache.
import type { Ticket } from './tickets'
import type { NoteKind } from './noteFiles'

export type ItemType = 'paper' | 'web' | 'video' | 'repo' | 'pdf' | 'snippet'
export type Status = 'unread' | 'reading' | 'read' | 'key'

/** items/<id>.json at the research root */
export interface Item {
  id: string
  type: ItemType
  title: string
  authors: string[]
  year?: number
  venue?: string
  url?: string
  doi?: string
  arxiv?: string
  /** citation key, authorYEARword; never changes once cited (P9.5) */
  key?: string
  /** PDF or local file: relative to the research root when inside it, otherwise absolute */
  file?: string
  abstract?: string
  status: Status
  added: string
  /** the item this one was opened from (the rule that builds the map) */
  openedFrom?: string
  tags: string[]
  note?: string
  /** project slug the item was first added to (badge when used elsewhere, PR.4) */
  home?: string
  /** web/video extras */
  site?: string
  /** map theme id (P1.2 Themes) */
  theme?: string
  /** pages read, for progress */
  page?: number
  pages?: number
  /** P4.4 · where the Reader was: the page at the top of the view and how far down it (0–1), restored on reopen */
  resume?: { page: number; at: number }
  /** P2.3 / P4.8 · when it was last opened (any pane, any project, any computer): the Library's Last opened column
   *  and the Reader's paper switcher sort by it */
  opened?: string
  /** P2.6 · blank paper made here (to write on): its ruling and how many pages it was made with */
  paper?: { style: PaperStyle; pages: number }
}

export interface Theme {
  id: string
  name: string
  colour: string
}

/** projects/<slug>/project.json */
export interface Project {
  slug: string
  name: string
  size: 'Big' | 'Small'
  created: string
  members: string[]
  codeFolders: string[]
  themes: Theme[]
  archived?: boolean
  /** P11 ticket key prefix ("MX" → MX-12), fixed on first use */
  ticketPrefix?: string
  /** PR.7 colour id (shared/projectColours.ts); none = one picked from the slug */
  colour?: string
}

/** How an item was opened. A link (`from`) is only made by a follow: cited (a reference in a paper), link (a link in a
 *  PDF or on a page), search (a result of a search in the Browser), quoted (captured with text selected in the source)
 *  or picked (you chose it in Quick capture). `open`, `capture`, `phone` and `start` never carry a `from` any more
 *  (they used to, guessed from what was in focus: removed by the links-v2 migration). */
export type TrailHow = 'start' | 'cited' | 'link' | 'search' | 'quoted' | 'picked' | 'capture' | 'open' | 'phone'

/** P4.9 · why a link exists, shown on its "from" chip and in Journeys */
export interface TrailWhy {
  /** the citation as it appears in the source, "[31]" */
  ref?: string
  /** page of the source where the citation, link or quote was */
  page?: number
  /** the page it was followed from (Browser) */
  url?: string
  /** the search it was a result of */
  query?: string
}

/** projects/<slug>/trails.json: append-style log of opens; `from` + `why` when the open was a follow */
export interface TrailEvent {
  t: string
  item: string
  from?: string
  how: TrailHow
  why?: TrailWhy
}

/** projects/<slug>/activity.json: spans of time mille-X was in use (a focused window and someone at the computer),
 *  [startISO, endISO]. Journeys (P1.8) start a new session only after a long enough stretch outside these. */
export type ActivitySpan = [string, string]

/** Settings › Research (per computer, AppConfig.research) */
export interface ResearchSettings {
  /** P1.8 · minutes away from mille-X that end a reading session */
  sessionGap: number
  /** SH · how many recent copies the clipboard history keeps (pinned ones are kept as well) */
  historySize: number
  /** P5.11 · Ctrl+V of a copy from the Reader into a note pastes a quote with its citation */
  quotePaste: boolean
  /** P1.7 · a reference counts as "Missing" when at least this many of your papers cite it */
  missingMin: number
  /** P1.7 · how many of the project's PDFs to read reference lists from (in the background, cached per computer) */
  refsMax: number
}

export const DEFAULT_RESEARCH: ResearchSettings = { sessionGap: 45, historySize: 30, quotePaste: true, missingMin: 2, refsMax: 80 }

export type ClipTag = 'TEXT' | 'LINK' | 'VIDEO' | 'CODE' | 'PHONE' | 'CLAUDE' | 'IMG' | 'MATH'

/** projects/<slug>/shelf.json */
export interface Clip {
  id: string
  tag: ClipTag
  text: string
  src: string
  srcItem?: string
  srcPane?: string
  url?: string
  /** e.g. page number, file:line, video seconds */
  locator?: string
  /** the page of srcItem it was copied from (Reader) */
  page?: number
  created: string
  pinned?: boolean
  device?: 'laptop' | 'phone' | 'ipad'
}

/** annotations/<itemId>.json (sidecar, the PDF is never modified) */
export interface Highlight {
  id: string
  page: number
  /** rectangles as fractions of the page: [x, y, w, h] */
  rects: [number, number, number, number][]
  text: string
  colour: string
  note?: string
  /** P4.2 · labels such as "Important", "??" or your own; set by clicking the highlight */
  groups?: string[]
  created: string
}

export type InkPoint = [number, number] | [number, number, number]

export interface InkStroke {
  id: string
  page: number
  tool: 'pen' | 'highlighter'
  colour: string
  /** points as fractions of the page, with the Pencil's pressure (0–1) when there was some */
  points: InkPoint[]
  created: string
  device: string
  /** thickness, relative to the tool's normal width (1) */
  width?: number
  dash?: boolean
  /** a straight line (its two points: start, end); 'arrow' is an older straight line with an arrowhead */
  shape?: 'line' | 'arrow'
  /** arrowheads: at the end, or at both ends */
  arrow?: 'end' | 'both'
  /** arrowheads' length, as a share of the first heads' (shared/ink.ts ARROW_HEAD when absent) */
  head?: number
  /** 2: the points were cleaned as they were drawn (shared/penInput.ts), so they're drawn as they are, with light
   *  smoothing (none of the lag heavy smoothing brings); older strokes keep the heavier smoothing they had */
  v?: 2
}

/** D1.3 · Things on a page besides strokes: a graph's nodes and edges, text boxes, and pages inserted between the
 *  PDF's own. Positions are fractions of the page (a node's r of its width). `page` is a page key: the PDF's pages
 *  are 1, 2, 3…; an inserted page gets a key between its neighbours (3.5 sits between 3 and 4). */
export type AnnObject =
  | { id: string; kind: 'node'; page: number; x: number; y: number; r: number; colour: string; fill?: string; label?: string }
  | { id: string; kind: 'edge'; page: number; from: string; to: string; colour: string; arrow?: boolean; dash?: boolean; label?: string; width?: number }
  | { id: string; kind: 'text'; page: number; x: number; y: number; text: string; size: number; colour: string }
  /** D1.3 a picture on the page (pasted or inserted on the iPad): x, w are shares of the page's width, y, h of its
   *  height; `src` is the picture itself, made small (a data: URL), so it travels with the ink */
  | { id: string; kind: 'image'; page: number; x: number; y: number; w: number; h: number; src: string }
  /** an inserted page (D1.3); `cut`: a strip set into the PDF page before it (Math.floor(page)) at that height
   *  (a fraction of it), splitting it there; `aspect` is its height / width */
  | { id: string; kind: 'page'; page: number; paper: 'blank' | 'lined' | 'grid'; aspect: number; cut?: number }

export interface Annotations {
  highlights: Highlight[]
  ink: InkStroke[]
  /** D1.3 nodes, edges, text boxes, inserted pages */
  objects?: AnnObject[]
  notes: { id: string; text: string; page?: number; created: string }[]
}

/** projects/<slug>/map.json */
export interface MapState {
  positions: Record<string, { x: number; y: number }>
  accepted: string[]
  dismissed: string[]
  threads: { id: string; name: string; items: string[] }[]
  /** manual links (P1.4 + Link): [from, to, label] */
  links: [string, string, string][]
  /** per-project theme assignments (e.g. a merged project's items), overriding item.theme */
  themeOf?: Record<string, string>
  /** P1.2 · the Web: `pins` are nodes you placed by hand (they stay put); `at` is where the layout last settled
   *  (the next layout starts there, so things stay where you remember them) */
  web?: { pins: Record<string, { x: number; y: number }>; at: Record<string, { x: number; y: number }> }
}

export interface NoteMeta {
  /** path inside the project's notes\ folder, '/'-separated: "sparse.md", "methods/sparse.md" (P5.1 folders) */
  name: string
  title: string
  updated: string
  /** when the file was made (P5.1 Sort by › Date created) */
  created: string
  size: number
  /** P5.16 · a note (.md), or a file beside notes: code (lang: json, yaml, html, python, cpp, javascript, latex), a CSV or
   *  an image. The title of a file is its file name. */
  kind: NoteKind
  lang?: string
  /** P5.16 · linked (name ends .link): the file on disk (on this computer), whether edits go to it, and if it's gone */
  link?: { path: string; write: boolean; missing?: boolean }
}

/** P10 · a deleted output (file or .deck folder), kept in outputs\.trash\ for 30 days */
export interface TrashedOutput {
  /** name in the trash folder: <deleted ms>__<name> */
  id: string
  name: string
  kind: OutputMeta['kind']
  deleted: string
  expires: string
}

/** P5.1 · a deleted note, kept in notes\.trash\ for 30 days */
/** D32 · Recently deleted for tickets, calendar events and library items (kept 30 days, like notes: TrashedNote). */
export type TrashKind = 'ticket' | 'event' | 'item'
export interface Trashed {
  kind: TrashKind
  /** its file or folder name in the trash */
  id: string
  /** what it was: the ticket's key, the event's id, the item's id */
  ref: string
  title: string
  /** "MX-12", "Vaswani 2017", or an event's start (ISO, see `at`) */
  sub?: string
  /** an event's start (ISO) */
  at?: string
  allDay?: boolean
  deleted: string
  /** ISO time it will be removed for good */
  expires: string
}

export interface TrashedNote {
  /** file name in the trash folder: <deleted ms>__<name> */
  id: string
  name: string
  title: string
  deleted: string
  /** ISO time it will be removed for good */
  expires: string
  size: number
}

export interface OutputMeta {
  name: string
  kind: 'Deck' | 'Web' | 'PDF' | 'LaTeX' | 'Markdown' | 'Code' | 'Other'
  updated: string
  size: number
  /** P10.7 · a presentation (stage\<name>.deck): the projects it's linked to */
  projects?: string[]
}

export interface ProjectData {
  project: Project
  items: Item[]
  trails: TrailEvent[]
  /** when mille-X was in use (Journeys' session breaks) */
  activity: ActivitySpan[]
  shelf: Clip[]
  map: MapState
  notes: NoteMeta[]
  /** P5.1 · folders in notes\ (empty ones too), '/'-separated */
  noteFolders: string[]
  /** P5.1 · Sort by › Custom: per folder ('' = the top), note file names and folder names + '/' in the order dragged */
  noteOrder: Record<string, string[]>
  /** P5.17 · to-dos dismissed in notes (todoKey of their words) */
  todosDismissed: string[]
  outputs: OutputMeta[]
  /** P11 board tickets, one .md each in projects\<slug>\tickets\ */
  tickets: Ticket[]
  /** every item in the pool (for "All projects" scope) */
  allItems: Item[]
  researchRoot: string
  codeRoot: string
  /** P5.6 LaTeX macros for notes: global (research root) and this project's own */
  macros: { global: Macros; project: Macros }
}

export interface DetectResult {
  type: 'Paper' | 'Web page' | 'Video' | 'Local PDF' | 'Repo' | 'Snippet'
  title: string
  sub: string
  /** canonical form passed to save */
  input: string
}

export interface SaveOptions {
  openedFrom?: string
  tags?: string[]
  note?: string
  how?: TrailHow
  /** P4.9 · why the link to openedFrom exists */
  why?: TrailWhy
  /** for local files: move into papers\ instead of copying */
  move?: boolean
  /** P2.5 for a PDF: make it this item's PDF (the item it was downloaded from) instead of a new item */
  attachTo?: string
  /** P2.5: always a new item, even if it looks like the PDF of an item saved as a link */
  separate?: boolean
  /** extra metadata scraped from an open browser page */
  meta?: Record<string, string | string[]>
}

export interface ViewState {
  id: string
  url: string
  title: string
  loading: boolean
  canBack: boolean
  canForward: boolean
  /** P3.2 · the page's zoom (1 = 100%) */
  zoom?: number
  /** page classification for the mille-X bar (P3.3) */
  detected?: { kind: 'paper' | 'video' | 'repo' | 'web'; doi?: string; arxiv?: string; title?: string; pdf?: string }
}

export interface DownloadEvent {
  path: string
  name: string
  url: string
  pdf: boolean
}

export interface DeviceInfo {
  id: string
  name: string
  kind: 'ipad' | 'phone' | 'other'
  lastSeen: string
  queued: number
}
