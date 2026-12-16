# 02 · Features and integrations

How each feature should work under the hood, what it depends on, and how to know it's done. Read with
`01-interface.md` (what it looks like) and `03-brief-and-decisions.md` (why). IDs match the interface spec.

Hard constraints for every feature:
- **Free on Windows.** Open-source dependencies only; no paid services. Claude only through the user's subscription.
- **No Anthropic API / Agent SDK calls.** Claude Code is the `claude` CLI in a terminal; claude.ai is a web view.
- **Files are the source of truth.** Never copy user files into an app cache. The SQLite index is a rebuildable cache.
- **Code never goes in OneDrive.** Research root (OneDrive) and code root (D:\mille-x) stay separate.
- **Every UI component carries its spec ID** (e.g. `data-spec-id="P4.5"`) and a component → file map is generated at
  build time (for DV).
- **Keyboard first:** every command registers in the command registry with a default key (K).

## 0. Architecture

```
Electron main (Node, TypeScript)
├─ storage      roots config, project files (JSON/MD), file watcher (chokidar), SQLite cache (better-sqlite3)
├─ ingest       URL/DOI/arXiv/YouTube/repo detection, metadata fetchers, PDF download + naming
├─ views        WebContentsView manager for Browser, Overleaf, claude.ai (one persistent session/partition)
├─ terminals    node-pty processes (Claude Code, Run ▸)
├─ companion    local HTTPS server (Fastify) for iPad/phone PWAs + sync API (REST + WebSocket)
├─ shelf/sync   change log, device registry, queue handling
├─ commands     registry (id, title, default key, handler), keymap.json loader
└─ logging      structured logger → DV (ring buffer + file)
Renderer (React or Solid + Vite)
├─ shell        T, L, ST (layout engine), SH, overlays O1–O8, FM
├─ panes        P1–P10 (native panes render in React; embedded panes host WebContentsView bounds)
└─ dev          DV drawer, element picker, report builder
Companion PWA   separate Vite app served by the laptop; service worker + IndexedDB
```

IPC: typed channels (e.g. `zod` schemas) between main and renderer. All file I/O in main.

### Data on disk (research root)
- `papers\<citekey>.pdf` · `web\<id>\snapshot.html|mhtml` · `web\<id>\transcript.json` · `inbox\*.json`
- `projects\<slug>\project.json`: `{ id, name, size, created, members: [itemId], codeFolders: [path], themes }`
  `codeFolders` are stored relative to the code root (`rom`, with `/`), so a project opens the same folder on every
  computer; a full path from another computer (`C:\Users\…\code\mille-x\rom`) is read as the same place in this
  computer's code root, and stored relative the next time the project is saved.
- `projects\<slug>\map.json` (node positions, groups/themes, manual links, accepted/dismissed suggestions)
- `projects\<slug>\trails.json` (every open, in order: `{t, item, how}`, plus `from` + `why` when it was a follow:
  `how` ∈ cited · link · search · quoted · picked; `why` = `{ref?, page?, url?, query?}`)
- `projects\<slug>\activity.json` (`[start, end]` spans when mille-X was in use: a focused window and someone at the
  computer; ticked each minute by main, kept 120 days; Journeys' session breaks)
- `projects\<slug>\shelf.json` + `clips\` (the clipboard history: copies with their source, pinned ones; payloads, images)
- `projects\<slug>\notes\**\*.md` (folders allowed, P5.1; a note's sub-notes in the folder of its name, `plan.md` + `plan\`; custom order in `notes\.order.json`; P5.17 dismissed to-dos in `notes\.todos.json`; P5.16 files beside
  notes: code, `.csv`, pictures, and `<file>.link` JSON pointers to files on disk, `shared/noteFiles.ts`), `ink\*.inklog` (change log), `outputs\…`
- Per computer, outside the research root: `<appData>/mille-x-models/pix2text-mfr/` (P5.7 maths model, downloaded
  on first use, shared by the stable and Dev builds)
- `macros.json` (research root, global) and `projects\<slug>\macros.json` (project): LaTeX macros for notes (P5.6), `{ "\\vec": "\\mathbf{#1}" }`
- `projects\<slug>\tickets\<KEY>.md` (P11): one file per ticket, YAML frontmatter (values written as JSON) + markdown
  description; deleted tickets go to `tickets\_trash\`. The key prefix is fixed in `project.json` (`ticketPrefix`).
- Item records: `items\<itemId>.json` at the research root (metadata, source URL/path, citekey, annotations path,
  `opened`: when it was last opened, P2.3 / P4.8).
  Annotations: `annotations\<itemId>.json` (sidecar, Q4).

Write JSON atomically (temp file + rename) to play well with OneDrive. Merge-friendly formats: one item per file,
append-style logs for trails and ink.

### Index (local cache)
`%LOCALAPPDATA%\mille-x\index.sqlite`: FTS5 over titles, abstracts, notes, clips, transcripts; tables for items,
links, memberships, trails. Rebuild command; incremental updates from the watcher. Schema migrations versioned;
the Dev build backs up before migrating.

## 1. Phased plan

| Phase | Scope | Done when |
| --- | --- | --- |
| **0 Skeleton** | Electron + Vite + TS, roots config dialog, logger, command registry, spec-ID convention | App opens full screen, asks for both roots, writes config; Ctrl+K opens an empty palette |
| **1 Shell (placeholders)** | T, L, ST with side columns, SH, PH, all 10 panes as placeholders with mock data, A1–A15 look | Every artboard reproducible with mock data; nothing overlaps; side columns shrink to chips |
| **2 Layout + keys** | ST.4 snap, fill-the-rest, presets, dividers, cutouts (native), saved layouts, FM, K (palette, leader, cheat sheet, hints, keymap.json) | Every ST.4/FM/K action works by mouse and key; layouts persist |
| **3 DV early** | Logs, report builder, element picker, Copy for Claude, Send to Claude Code, Dev/stable builds | Ctrl+Alt+R produces a complete report file for any screen |
| **4 Items + library** | Projects (PR), quick capture (O2), arXiv/DOI/web ingest, download catch, library (P2), bibliography (P9) | Paste an arXiv URL → PDF in papers\, item in project, entry in .bib |
| **5 Reader + browser** | PDF.js reader, highlights, references panel, opened-from trails (T.3, O3), browser views + mille-X bar, tab groups, YouTube video mode | F1 works end to end |
| **6 Map** | P1 views, zoom levels, auto layout, suggestions, themes | Map builds itself from trails; zoom keeps 100+ items readable |
| **7 Notes + shelf** | P5 editor, @cite, [[links]], clip embeds, backlinks; shelf with provenance hover | F1 step 5 works |
| **8 Claude + code + write** | P8 terminal + web view + CONTEXT.md + catch reply; P6 Monaco + Open in VS Code + extension; P7 Overleaf + .bib sync | F2 and F4 work |
| **9 Companions** | PWAs, pairing, sync, iPad reader + ink, phone capture, shared shelf, Shortcut | F3 works offline then syncs |
| **10 Outputs** | P10 web decks from threads, present on localhost, PDF build | Thread → 4-slide deck with references |

Easy wins may be pulled earlier (quick capture, download catch).

## 2. Features

### PR · Projects and roots
- First run: choose research root (suggest `%OneDrive%\mille-x` if OneDrive exists; the user uses
  `…\OneDrive\mille-x`) and code root (suggest `D:\mille-x`). Refuse a code root inside
  OneDrive (warn).
- Project = folder + `project.json`. Membership-based scoping: Library/Map/palette filter by `members` unless "All
  projects".
- Cross-project use: citing/linking/opening an item from another project adds it to `members` and records
  `homeProject` for the badge.
- Merge: union members; move `notes\`, `outputs\`, `ink\` under `<big>\notes\<small>\` etc.; append trails; add a
  theme in big `map.json` containing the small project's nodes; copy code links; move small folder to
  `projects\_archived\` with a manifest for undo.
- **Accept:** two projects share a paper with one file on disk; merge then undo restores both exactly.

### O2 · Quick capture and ingest
- Global shortcut (Electron `globalShortcut`) Ctrl+Shift+Space opens a small always-on-top window even when
  mille-X is in the background.
- Detection: arXiv id/URL → arXiv API (metadata + PDF); DOI → Crossref (metadata) + PDF via unpaywall-free
  heuristics or the browser session; YouTube → page metadata (oEmbed) + transcript where available; GitHub →
  repo metadata via public API (unauthenticated) or `gh` if present; other URLs → web snapshot (MHTML via
  WebContents.savePage) + readability text; local files → hash + metadata extraction (PDF.js / GROBID optional later).
- **The research root must be synced.** OneDrive is found from Windows' environment variables, and on macOS in
  `~/Library/CloudStorage/OneDrive-…` (work accounts first) or `~/OneDrive…`. A fresh start picks the OneDrive
  `mille-x` folder that already has data. If the folder in use isn't in OneDrive while a synced one exists, the app
  says so at start and Settings › Research › Directories offers *Use the synced folder* (a Mac used to default to `~/Documents`,
  so nothing synced). A running app watches the root and refreshes when OneDrive brings in changes (items,
  annotations, project files, notes, tickets).
- Local files from outside the research root (Downloads, Desktop…) are **copied into `papers/`**, never referenced
  in place: a path outside the root exists on one computer only. Items added before this are adopted on whichever
  computer has the file (at start and when opened); elsewhere the Reader says the file is on another computer and
  offers *Find the file…*. Stored paths inside the root
  are relative with `/` (P4.4, P5.1).
- **One work, one item (P2.5).** `url` and `file` live on the same item. Same work = same arXiv id or DOI, same
  link, a PDF whose file name is the link's (downloaded from it), or the same title (≥ 12 characters); never two
  items that each have a different PDF. A PDF of an item saved as a link becomes its PDF (also from the Browser's
  download catch); capturing a link whose PDF is already in the library adds the link to it. Older duplicates are
  listed in the Library (Duplicates) and merged on request: the kept item (better metadata, else older) takes the
  other's link/PDF and missing fields, highlights, members, trails, map positions/links/threads, shelf sources,
  ticket refs, and `@key` citations in notes; the other item's JSON goes to `items/.merged/`. *Get PDF* fetches a
  link-only item's PDF (the page's `citation_pdf_url`, the link itself, or arXiv).
- Citation key `authorYEARword`; collision suffix a/b; never changes once cited.
- Links are never guessed (D29, links-v2): a save is linked to `openedFrom` only when `how` is a follow (cited, search,
  quoted, picked, or link with a `why`); otherwise it's a capture of its own (`ingest.ts` `followedFrom`, `data.ts`
  `addTrail`). Quick capture links only a passage selected in a paper (quoted) or an item you pick.
- **Accept:** arXiv link → PDF at `papers\lam2023graphcast.pdf`, item JSON, member of current project, bib entry,
  map node, in < 5 s on a normal connection.

### P3 · Browser, download catch, tab groups, YouTube
- WebContentsView per tab in a shared persistent partition (`persist:mille-x`) so sign-ins persist.
- Followed from: a link that opens a new tab inherits its page's item (`from`, `fromUrl`) and its search; links
  followed in the same tab keep them; an address you type or a new tab starts afresh. A search page (Google, Scholar,
  Bing, DuckDuckGo, arXiv, Semantic Scholar) sets the tab's `search`, so saving the result you click records
  `search “…”`. P4.9 row shows what Save will link it to (× saves unlinked).
- mille-X bar: page classifier (arXiv/DOI meta tags, `citation_*` meta, YouTube, GitHub) → status chip.
- Download catch: `will-download` → if PDF, toast with [Add] / [Move to papers folder & add].
- Tab groups: group id stored per tab; "Trail" grouping = root of the tab opener chain.
- YouTube: player via the page itself; transcript panel from the page's caption track when available; clip =
  `{url, t, lines}`; notes anchored to `t`.
- **Accept:** following three links from a paper produces one tab group and, once saved, three steps under the paper
  in Journeys; closing the group keeps items.

### P4 · Reader
- PDF.js viewer; highlights stored as sidecar `{page, rects, text, colour}`; ink layer from D1.
- Reference parsing: start with PDF.js text + heuristics for the reference section; optional GROBID (local Docker)
  later. Inline citation hover maps `[n]` to the parsed list. Must handle papers without a "References" heading (the
  DV demo shows this exact bug).
- Status and progress per item.
- P4.8 paper switcher and P2.3 *Last opened*: every open goes through `openItem` → `trail:add`, which appends the
  trail event and stamps `opened` (ISO time) on the item's JSON, so it follows the item across projects and
  computers. Items opened before the stamp existed fall back to their latest trail event that was an open (`open`,
  `link`, `cited`, `search`, `start`; not `capture` or `phone`). Merging keeps the later stamp. Pure helpers:
  `src/shared/opened.ts`, `pastWhen` in `src/shared/when.ts`.
- P4.9: following a citation (hover card or References) records `how: 'cited'`, `why: {ref: '[31]', page}` (the page
  the citation was on, from the text layer). `components/FromChip.tsx` shows the latest follow to the item; × calls
  `trail:unlink` (the event keeps the open, loses `from`; the item's `openedFrom` is cleared if it matched).
- T.3 back / forward: `state/open.ts` keeps this session's opens (`useHistory`); a step reopens the item without
  adding to the history, and the Reader's resume (P4.4) puts you back on the page.
- **Accept:** hover [n] shows the right reference for arXiv-style papers; Open makes a step with `ref [n] · p. N`.

### P1 · Map, P1.7 Around, P1.8 Journeys
- Every edge has a reason: *cites* (a PDF's reference list matched to a library item, `inLibrary`), *followed*
  (trails.json follows, `isFollow`), notes that cite (`@key`), links you drew (map.json). Item.openedFrom is no
  longer drawn (it's set only by follows now, and trails carry the same with a reason).
- Reference index (`state/cites.ts`): the project's PDFs' reference lists, read in the background one at a time
  (8 s after the data settles, 250 ms between PDFs, up to Settings › Research › refsMax), cached per computer in
  localStorage keyed by item + file (rebuilt from the PDFs if lost). `useRefIndex()` gives `{refsOf, match, key}`.
- Around (`shared/around.ts`, pure, tests/around.unit.mts): cites, cited by, came from / went to (follows, with how
  and why), your links, Missing = this paper's references not in the library that ≥ missingMin of your papers cite.
  Drawn by `panes/map/Around.tsx`: full view (click = re-centre, double-click = open) and `AroundMini` for a side
  column (follows `useData.current`; click = open; + adds a Missing reference as cited from a paper that cites it).
- Everything: themes as regions, foldable (`library.closed`); Missing ghosts at the bottom; [Around] in a paper's card.
- Journeys (`shared/journeys.ts`, pure, tests/journeys.unit.mts): events sorted, split where the longest stretch
  between two opens not covered by activity spans ≥ the session gap; each session a forest (an item once, where it
  first came in; a follow hangs under its source when that's in the same session, else it's a root marked
  "continued"). Names are map.json threads with id `s:<first event time>`.
- links-v2 migration (`main/links.ts`, once per research root per computer, idempotent): trail events keep `from`
  only when they're follows (old captures were stored as `link` with no reason, so they go); items keep
  `openedFrom` only when a kept follow backs it; the old values go to `<research root>\.backups\links-v2-<time>.json`.
- **Accept:** a paper followed from another shows the reason on its chip, in Journeys and on Around; a capture or a
  Ctrl+K open links to nothing; Around of a paper with a PDF lists what it cites that you have.

### P1.2 · The Web (Everything) and P5.12 smart chips
- `shared/web.ts` (pure, tests/web.unit.mts): `buildWeb` → nodes (items, notes if shown, Missing) and one edge per pair
  (yours > followed > cites > note); the view maths (`zoomAt` keeps the point under the cursor, `fitView`, `centreOn`,
  `labelLevel`).
- `panes/map/WebGraph.tsx`: d3-force (link 150 / 90 for Missing, charge −420, collide by width, weak x/y centring);
  starts from `map.json` `web.at` (saved 1.5 s after it settles) and `web.pins` (fixed). The world is one transformed
  layer; nodes counter-scale (labels readable) and lines use non-scaling strokes. Drag = live simulation, pin on drop.
  The view is remembered per project on this computer (localStorage).
- Smart chips (`components/SmartChips.tsx`): `chipHTML()` builds the chip markup for both the note editor
  (CodeMirror replace widgets, redrawn when papers or tickets change) and Markdown (`setChipRenderer`, plugged in by
  the desktop only, so the phone keeps plain text); one `SmartCard` popover mounted in the app. Ticket copies are
  remembered (`rememberTicketCopy`) so pasting turns them into the key. A ticket card in the editor opens on release
  (`pressCard` in notesLive, for every card and chip); moved 5 px it drags instead, and the drop moves its lines
  with `moveLines` or, for an inline chip, its text with `moveSpan` (`components/noteMove.ts`, pure,
  tests/noteMove.unit.mts): two changes, so the cursor elsewhere stays put. The range moved is the atomic decoration
  starting at the widget (`widgetRange`), or the whole reference card for its citation chip.
- Dragging into a note: `text/millex-ticket`, `text/millex-note`, `text/millex-card` (lines of their own) and
  `text/millex-inline` (at the drop point). Calendar entries set them through `setEntryNoteDrag` (CalParts; plugged in
  by main.tsx only, so the phone and iPad calendars don't drag). A passage from the Reader is a hand-made drag
  (`components/passageDrag.ts`: a press inside the selection, dropped on a `.cm-editor` via `dropLines`), since a
  native drag of selected text isn't reliable there.

### D33 · Live side cards
- `panes/minis.tsx`: `MiniBody` per pane type; rows are `.mini-row` with their own click (stopPropagation), so the card
  (Stage `SideItem`) swaps into focus only from its header or empty space. `openHere(id, patch)` sets that copy's state
  (`setCopy`) and opens it.
- Reader: a picture of the page at the top of the view, taken in a layout-effect cleanup when the Reader leaves the
  focus area or switches paper (`useThumbs['reader:<item id>']`, 360 px JPEG); highlights from `ann:get`; a highlight
  opens with `gotoPage` + `gotoText` (P5.13's landing).
- Claude: `pty:tail` (main `terminalTail`, plain text) refreshed at most twice a second on `pty:data`; the box sends
  with `claude:ask` (types into Claude Code, or starts it with the request).
- Calendar: `quickAdd` (the pane's own). Code: `code:read`, first 200 lines.

### RC · Right-click menus and Recently deleted (D32)
- `components/ContextMenu.tsx`: one menu, mounted once (`onCtx(() => items, spec)` / `openCtxMenu`), items with an icon,
  an optional hint and `danger`. Board cards, calendar entries (replaces the old bin), library rows, notes rows; the
  Web's node menu adds Delete.
- `state/trash.ts`: `deletedToast(what, kind)` (toast with a "Recently deleted" action; toasts can carry one action now,
  shown 7 s), `openTrash(kind)` (notes → the Notes pane's list, else the panel `overlays/Trash.tsx`), `deleteItem`.
- `main/trash.ts`: `trash:list|restore|purge` for tickets (`tickets\_trash\<KEY>-<ms>.md`), events
  (`calendar\_trash\<id>-<ms>.json`) and items (`items\_trash\<ms>__<id>\` with item.json, meta.json (its projects and
  file), annotations.json and the file); `item:delete`. Expired ones (30 days) go when listed. Restoring a ticket whose
  key was taken meanwhile, or an item that's back, says so instead.
- Event chips: `copyEvent` (state/calendar) writes "Title · Mon 7 Dec, 14:00" and remembers the markdown
  (`rememberSmartCopy` / `smartFor` in clips.ts, like tickets); notesLive draws `event:` links as `EventWidget`, Markdown
  through `renderChip('event', …)`; `revealEvent(id, day)` opens the calendar there.

### SH · Clipboard history and O4 provenance
- Clip = `{id, tag, text, src, srcItem?, srcPane?, page?, url?, locator?, created, pinned?, device?}`.
- Catch: a capture-phase `copy` / `cut` listener (`state/clips.ts`) reads what went onto the clipboard and adds it with
  its source (the Reader's paper + page from the text layer, the note, the code file). Other apps: never (Q7).
  Same text again moves to the top; unpinned ones beyond Settings › Research › historySize are dropped (`addClip`).
- Ctrl+⇧+V (`overlays/Clips.tsx`): remembers what had focus; a pick writes the clipboard, gives focus back and asks
  main to paste (`clipboard:paste`: `webContents.paste()` into the page whose key opened it if it came from an
  embedded page, else into the window).
- P5.11: the last copy is remembered (the copy event, or `rememberCopy` for Ctrl+⇧+C / copy-and-pin, which write the
  clipboard themselves). A passage of a paper is remembered from the selection at the copy event, not read back from
  the clipboard 30 ms later: on Windows that read raced the copy, so a Ctrl+C sometimes didn't paste as a card. The
  paste matches it on letters and digits only (`sameWords`), and only text on the paper's pages counts (not the
  Reader's reference list); Notes' paste handler swaps a matching paste for `quoteMarkdown()` when it came from a paper
  with a citation key (not from the history, not in code/maths). The paper comes from the Reader's `data-item-id`,
  since its saved `doc` is empty while it shows the first paper.
- P5.13 (`shared/quote.ts`, tests/quote.unit.mts): `parseRefCard` / `quoteMarkdown`, `refLinkMarkdown` /
  `parseRefUrl` (`cite:key#page=7`) and `passageText` convert between the three forms. In the editor
  (`notesLive.ts`) a card's first line carries a `RefActions` widget, a reference link a `hoverTooltip`; both call
  `rewriteRef`. Going there sets the Reader's `gotoPage` + `gotoText`; the Reader finds the passage with
  `findPassage` (find.ts: the page text squashed to letters and digits; the whole passage, else its first 160 / 80 /
  40) and flashes its rectangles (`matchRects` → `.quote-flash`). A jump waits for the new paper's PDF (`docOf`) and
  is dropped only by a newer jump or closing the Reader.
- Hover → the source pane / passage / map node glows (O4).
- **Accept:** copies persist across restart; Ctrl+⇧+V then 3 pastes the third copy where the cursor was, also in the
  Claude terminal and in Overleaf.

### P5 · Notes
- CodeMirror 6 or Milkdown/TipTap with markdown source as truth; KaTeX for maths.
- `@` autocomplete over library → inserts `@citekey`; `[[` links to items/notes; clip embeds as fenced blocks with a
  source link.
- Backlinks from the index.
- Links (P5.9): `[name](url)` rendered as the name while editing (`components/noteLinks.ts`, decorations in
  `notesLive.ts`); the link box and the right-click menu (P5.10) are `panes/notes/NoteMenus.tsx`. Names come from the
  library, then a guess from the address, then `ingest:linkTitle` (main: arXiv / Crossref / YouTube / GitHub / the
  page's title, 8 s limit). Pasting a URL over selected text links it.
- Tables (P5.15, D35): `shared/tables.ts` (pure, tests/tables.unit.mts) finds, parses and writes GFM pipe tables and
  turns pasted TSV / CSV / markdown / LaTeX tabular into one (`components/tablePaste.ts` adds web-page tables). The
  editor draws each as one block widget (`components/noteTables.ts`, an atom like the cards); the cell being edited
  is a small CodeMirror of its own (the notes look, lite: chips, maths, links) whose every change rewrites the table
  in the note as one change, so the note's own Ctrl+Z undoes it. The preview draws the same table
  (`Markdown.tsx`). On disk:
  ```
  Table: Error and wall time per model. {#tab:sweep}        ← caption and label, pandoc's form (P5.15.8)

  | Model           |  RMSE | Notes                 |      ← pipes lined up whenever mille-X writes the table
  | :-------------- | ----: | :-------------------- |      ← alignment
  | Sparse, $k = 8$ | 0.097 | two lines<br>in a cell |
  <!-- table: header=off headcol=on style=paper widths=200,,210 colour=B2:green,C4:red best=B:min sig=3 total=mean -->
  ```
  The comment holds only what markdown can't (losing it loses the look, never the data); merged-away cells stay in
  the file, empty. Cells are named as in a spreadsheet (row 1 is the header row); `widths` in px, empty = fit;
  `best` bolds a column's `min` or `max`; `sig` rounds what is shown, never the file; `total` = sum / mean / min /
  max, a row computed when drawn (never written). Moving or deleting rows and columns rewrites the names.
  `looks()` in `shared/tables.ts` turns a table into what to draw (rounded text, padding to line up the points,
  colours, bold, the total row), so the editor and the preview draw the same; `toLatex()` writes it for the paper.
  The caption line (P5.15.8) belongs to the table under it (straight under it or after one blank line) and is written
  back with a blank line between; `findTables()` numbers the tables that have a caption or a label (`n`). A link to a
  table is an ordinary markdown link, `[Table 2](#tab:x)` or `[Table 2](other-note.md#tab:x)` (the note's file name,
  spaces as %20): `parseTableRef()` reads it; the editor (`noteLinks.ts`) and the preview draw its text with the
  number now (`refText()`), from this note's tables or, for another note, from the note index (`noteCards.tsx`:
  `tableNumbers()` of every note). The stored text keeps the number it was written with. Following a link to another
  note opens it in the pane and scrolls once its text has loaded (`goToTable()` in `noteTables.ts`). Drag the bar's
  LaTeX button onto Write, or the command: `view:insertText` into that Write's Overleaf view (the pages hide during
  the drag, as under a menu, so the drop lands on the pane). `|` in a cell is written `\|`. Live tables (P5.15.9) are fenced blocks holding the filter or the
  file, never the rows: ```` ```tickets #l96 status:open ```` or ```` ```csv outputs/l96/results.csv ```` (a path from
  the project folder, or a full one), then optional lines `columns: key title status` and `table: style=paper
  sort=C:desc align=l,,r` (the comment's settings), then ```` ``` ````. `findTables()` reads them with the pipe tables
  (so they're numbered and linked alike); `shared/liveTables.ts` fills in the rows (the ticket filter, CSV / TSV with
  the separator guessed); `components/liveData.ts` reads a CSV through `tables:csv` (main, `outputs.ts`: the text
  only when its time changed) every 2 s while a table shows it, `tables:csvList` lists Outputs' CSVs for `\tab_csv`, and `tables:csvPick` opens the file dialog for Other file….
  The editor draws a live table with the same widget in a read-only mode (its cells select, never type); Freeze
  writes the rows out as a pipe table. Status columns (`status=B`), merged cells (`merge=A2:B3`, D5: in the comment,
  so the rows stay plain GFM and losing the comment loses only the merge) and a live table's sort (`sort=C:desc`)
  are settings in the comment; an ordinary table's sort reorders its rows. Settings naming cells, rows or columns
  follow them through inserts, deletes, moves and sorts (`follow()` in `shared/tables.ts`).
- **Accept:** notes round-trip as plain .md readable in VS Code.

### ST.4 / FM / K · Layout and keyboard
- Layout tree model (split nodes with ratios; cutout = special node with corner + size). Native panes receive a
  `reservedRect` to lay out around; embedded panes convert cutout to split.
- Snap zones while dragging pane headers or side-column cards; fill-the-rest list = side-column panes + recent items.
- Saved layouts in `%APPDATA%\mille-x\layouts.json`, bound to Ctrl+1…9.
- FM toggles shell chrome; top-edge hover reveal.
- Command registry → palette, leader tree, cheat sheet and tooltips all generated from it; learning hints fire when a
  command with a key is triggered by mouse.
- **Accept:** every command reachable by key; cheat sheet is generated, never hand-written.

### P8 · Claude
- Claude Code: node-pty spawns the user's shell in the project's code folder; [New session] runs `claude`; user logs
  in once with their plan. Never set API keys.
- CONTEXT.md generator: selected checklist → markdown with how you got here (the follows), item metadata + PDF paths + highlights, clips,
  open note, last caught claude.ai reply. Written to the code folder (and gitignored by default).
- claude.ai: WebContentsView; [Catch reply] reads the clipboard after the user copies a reply (no scraping).
- **Accept:** hand-over + a one-line prompt is enough for Claude Code to know the context.

### P6 · Code
- Monaco for viewing/light editing; file tree of linked code folders; snippets folder in code root.
- Open in VS Code: `code -g path:line` (fallback: `code` on PATH check + message).
- VS Code extension (small, local VSIX): reports workspace → mille-X via localhost; command "Clip selection to
  mille-X shelf".
- Repo items: clone into code root on request.
- **Accept:** clip in VS Code appears in the clipboard history within a second.

### P7 / P9 · Write and bibliography
- Bibliography generated from items cited/used in the project; BibTeX writer + CSL (citeproc-js) for APA/IEEE/
  Harvard.
- Overleaf sync options (all free): Overleaf Git integration where available (premium) **or** Dropbox/OneDrive-synced
  `references.bib` uploaded manually, **or** [Copy .bib]. Detect what the user's account supports; default to writing
  `references.bib` in the project outputs and a one-click copy.
- Insert cite: copies `\cite{key}` and (if a web view is focused) pastes it.
- **Accept:** citing in Overleaf never requires leaving mille-X to find a key.

### P10 · Outputs
- Web decks: markdown → HTML slides (e.g. reveal.js or a small custom template) in `outputs\`; served by the local
  server on `localhost:4321`; [Present] opens full screen.
- From thread: one section per thread step with its clips and notes; references from P9.
- PDF: Electron `printToPDF` of the deck/note.
- **Accept:** the 4-slide deck from the long demo video can be produced from its thread.
- P10.7 presentations are shared between projects: `stage\<name>.deck\` in the research root (`data.ts`: `stageDir`,
  `listDecks`, `deckProjects` / `setDeckProjects` on `deck.json` `{ "projects": [slugs] }`, `freeDeckName`). A deck
  folder is self-contained (assets relative, live images under `/@live/code|research/`), so it moves as it is.
  `migrateDecks()` runs at every start and when the research folder changes: decks (and deleted decks) still in
  `projects\*\outputs\` move into `stage\` / `stage\.trash\`, linked to that project, logged in `stage\.moved.json`
  (idempotent, so a deck an older build made on another computer comes over at the next start). The local server
  serves `/d/<name>.deck/…` (the older `/d/<project>/<name>.deck/…` still works). `listOutputs` = the project's files +
  every deck; the create calls (`deck:new`, `deck:fromThread`, `deck:importPptx`, `stage:new`, `stage:libraryLoad`)
  take the projects to link; `deck:setProjects` changes them. The watcher refreshes on a `deck.json` change.
- P10.5 deck editor (plan and phases: `docs/06-slides.md`): `panes/outputs/deck/`: `model.ts` (pure geometry: rects,
  rotation, resize in the rotated frame, align / distribute, snapping with equal gaps, Alt measure, groups; unit tests
  in `tests/deck.unit.mts`), `dom.ts` (the deck document: ids, boxes, groups, locks), `SlideView.tsx` (a slide in a
  shadow root, redrawn only when its HTML changes; dragging moves the drawn element directly), `Overlay.tsx` (frame,
  handles, guides, gap labels, marquee, ⚠), `Thumbs.tsx`, `Versions.tsx`, `control.ts` (the actions behind the
  `deck.*` commands; `deckKeysOk` = focus in the editor and not typing). Clipboard: an internal clip plus a marker
  written to the system clipboard, so a later copy elsewhere wins; `deck:clipboardRead` reads text, HTML and PNG.
  Live images (P10.5.10): `deck:liveWatch` watches the linked files' folders (debounced 250 ms, re-checked every
  20 s) and sends `deck:live` `[deck, {ref: {exists, mtime}}]`; each good load is copied to `assets\live\<hash>`
  (`data-good`), which is served, exported and shown when the file is gone. Versions: `decks.ts` `snapshot()` (also
  used by Stage) after each write, forced for Restore and when an outside change meets unsaved edits.
- P10.5.5–6 markdown text boxes: `deck/mdBox.ts` (on disk: `<div class="box text" data-md="<source hash>-<HTML
  hash>" data-fit>`, the source in `<script type="text/x-mx-md">`, the rendering in `<div class="mx-md">` made by
  `components/Markdown.tsx` through `renderToStaticMarkup`, with `withPlainChips` so citations are plain "(Author
  Year, p. N)" and cards stay text). When the deck is read, `reconcile()` compares the hashes: the source changed (or a
  box written by hand with only a script) → rendered again; only the HTML changed → the box becomes a plain HTML box
  (script dropped, HTML kept) and it's logged. The deck's head gets `<style id="mx-md">` (MD_CSS, in em of the box's
  font and the theme's variables) and `<link id="mx-katex" href="assets/katex/katex.min.css">`; `deck:ensureKatex`
  copies KaTeX's CSS (woff2 only) and fonts into `assets\katex\` and teaches an older DECK.md about markdown boxes;
  the single-file export inlines that CSS with its fonts. Shrink to fit: after each redraw the drawn box is measured
  (`fitScale`, binary search 40–100 %) and the scale written to `.mx-md`'s font-size (not part of the hash), so the
  presented deck needs no script. Editing: `deck/TextEditor.tsx` = `CodeEditor` with `notesLive.ts` `slideText()`
  (the Notes extensions, transparent, inheriting the box's font) over the box, `NoteMenus` for its right-click; it's
  the active notes view, so the `notes.*` commands act on it, and `control.ts` `deckMdEditing` lets the size keys work
  while typing. Format commands: `deck.bigger … deck.toMd` in `commands/defaults.ts`.
- P10.5.14 history: `src/main/decks.ts` keeps `<deck>\.history\<ts>.html` and `log.json` (kind `auto | commit |
  outside | restore`, commit message; only autosaves are pruned, at 100); IPC `deck:history`, `deck:historyRead`
  (ts 0 = index.html), `deck:commit`. `deck/history/diff.ts` (pure, `tests/deckdiff.unit.mts`) compares two versions'
  `SlideInfo[]`: slides by id, kept order by LCS (the rest moved), objects by id (`what`: place, size, turn, look, text,
  content, picture; a live image's new good copy = updated), text word by word. `extract.ts` reads `SlideInfo` from a
  version's DOM, builds each side's slide (changed words wrapped in `del.mx-w` / `ins.mx-w` by walking the drawn
  text in step with the word diff; B also holds A's deleted objects hidden, for the animation) and reverts (by slide
  place, so ids copied by hand don't matter). `DeckHistory.tsx` covers the deck editor; animation is WAAPI on the
  shadow root's objects (FLIP from A's rect) and on the grid of thumbnails. Its keys are `deck.hist*` with `when:
  deckHistOk` (`control.ts` `deckHistOpen` turns the editor's own keys off while it's open; undo / redo stay).
- P10.10 feedback: `src/shared/feedback.ts` (pure: `Feedback` = texts, strokes, dividers, titles; `feedbackMd`, `inkSvg`,
  `feedbackTitle`, `picFolder`; `tests/feedback.unit.mts`), `present/Feedback.tsx` (the page), `present:feedback` (the
  presenter view sends it as it changes); `present.ts` `writeFeedback` (thumbnails from an offscreen window driven by
  `mxDeck.apply`, the note via `createNote`, `addDeckFeedback` in deck.json, `present:feedbackNote` opens it beside),
  `deck:feedback` lists them for the bar (`FeedbackLink`, `deck.feedback` Ctrl+Alt+F).
- P10.5.11 slides: the pure parts in `src/shared/deckWeekly.ts` (`slotsOf` / `relayoutPlan` for layouts, `footCss` /
  `readFoot` / `footAttrs`, `slideNumbers`, `setThemeVars`, `nextWeekly` / `shiftDates` / `dayIn`; `tests/weekly.unit.mts`);
  the document side in `deck/weekly.ts` (`applyLayout`, `numberSlides` writes `data-n`, `setFoot` keeps
  `<style id="mx-foot" data-show data-date data-text data-logo data-corner>` and its CSS, `themeSet`, speaker notes
  `notesMdOf` / `setNotesMd` as a markdown `aside.notes`). Parts: `Sorter.tsx`, `SpeakerNotes.tsx`, `ThemeMenu.tsx`,
  `weeklyParts.tsx` (`LayoutGlyph`, `SnapMenu`). Hidden slides: `data-hidden`, skipped by the runtime and by `stepFrom`
  (presenter view); sections: `data-section`. `deckCss` resolves relative `url()`s (the logo) against the deck.
  Next week's deck: `decks.ts` `copyForNextWeek` (`deck:fromLast`, `deck:last`; `state/tray.ts` `newDeckFromLast`):
  index.html (dates shifted except `data-snap-at`), assets, DECK.md, tray\ if a slide uses it, the projects; selftest
  line "deck: next week …".
- P10.5.15–16 snapshots and references: `deck/snapshots.ts` `snapMd(data-snap)` (tickets from `state/tickets`, the week
  and deadlines from `calEntries`, a note's section via `notes:read` + `sectionMd`, refs from `deckCitedKeys` +
  `Bibliography.format` in the Bibliography pane's style); the box keeps `data-snap` / `data-snap-at` (DECK.md says so).
- P10.5.18 cards: `deck/slideCards.tsx` (`slideCardHTML` for a card line's key, `droppedMd` / `clipMd` for what's
  dropped, `CARD_CSS` written to the deck as `<style id="mx-cards">` once it has one, kept up to date). `Markdown.tsx`
  `withPlainChips(cite, f, card)` takes the slide's card renderer; on a slide an event link alone on its line is a card
  too. The slide editor's popups (\ menu, @cites) are drawn in `body > .deck-tips` (CodeMirror `tooltips({ parent })`),
  not inside the clipped, scaled stage.
- P10.5.19 zoom: `DeckEditor.tsx` `zoom` (× the fitted scale, 1–10) and `pan` (px, a translate on `.deck-stage`,
  kept within reach by `panIn`); `zoomTo` keeps the slide point under the pointer still. Keys `deck.zoomIn / zoomOut /
  zoomFit / zoomSel`. Resize snapping with the shape kept: `model.ts` `snapResizeKeep`.
- P10.5.17 sources: `deck/sources.ts` (`sourceOf(el)` from `data-source*` / `data-live` / `data-origin`, `srcAttrs`,
  `goToSource`), `deck/SourcePreview.tsx` (the preview: a PDF page drawn with PDF.js and the region outlined, a note via
  `notes:read`, a ticket, a live file via `deck:liveFile` and `deck:madeBy`, which walks the code root for scripts
  naming the file, bounded, nearest first). Right-click previews are generic: `CtxItem.preview` in
  `components/ContextMenu.tsx`. Line ends pinned anywhere: `shapes.ts` `EndAt` = anchor | [fx, fy], `endPt` / `pinOf`
  / `fmtEnd`; the editor's `attachAt` snaps within `SNAP_PX` of an anchor only.
- P10.9 Present / Practice (`src/main/present.ts`; replaces `shell.openExternal`): `deck:present(name, {from,
  practice, audienceOnly})` opens the audience window (the deck from the local server with `?mode=audience`, full
  screen on a second display) and the presenter view (the renderer with `?presenter=<deck>&from=n[&practice=1]`;
  `main.tsx` renders only `deck/present/Presenter.tsx` there). The presenter view is in charge: `present:apply
  {i, step, veil, laser, ink}` → main → `window.mxDeck.apply()` in the audience page (re-applied after a reload).
  Keys on the audience window: `before-input-event` → `present:key`; the runtime also reports keys and clicks as console
  lines `mx:{…}` (`console-message`) → `present:audience`. Ink is svg paths in slide px per slide id (`present:ink`,
  kept in main). The runtime (`shared/deckRuntime.ts`, `<script id="mx-runtime">`) is swapped for the newest by
  `withRuntime()` whenever a deck is served or exported, so old decks get new features; it does builds
  (`data-build="n"`, `.mx-later` fades), `#slide-n` links, B / W, and in audience mode `mxDeck`. Pre-flight:
  `preflight(name)` lists live images whose file is gone (shown as their last good copy). A save during the talk
  (`deckEvents` 'saved') reloads the audience page and the presenter's slides. `endShow()` (Esc, End, a window closed):
  back from a detour, then (Present only) `savePresented`: `.presented\<YYYY-MM-DD_HHmm>\` = `index.html` (live
  images frozen into its `assets\` by `freezeLive`, the ink as `<svg class="mx-ink">` in each slide, `withInk`) +
  `presented.json` {at, ended, minutes, reached, slides}. IPC `deck:presented`, `deck:presentedView`,
  `deck:presentedPdf` (`exportPdf(name, dir)`), `deck:presentedNew` (a copy as a new deck, ink removed). Copies and
  exports leave out `.history` and `.presented` (`notCopied`). Unit tests: `tests/present.unit.mts`; `--selftest`
  presents a sample deck, inks it, ends, checks the copy, and that practice keeps nothing.
- P10.9.1 detours: `present:detour(href, label)`: main remembers the main window's bounds, hides the audience window,
  moves the main window onto its display (two screens) and sends `present:go` (the main window's `state/places.ts`
  `openPlace`) and `present:state` (the `shell/TalkPill.tsx` pill; command `present.back` Ctrl+Shift+F5 / Backspace,
  `when: inDetour`). `present:back` restores both.
- P10.5.13 jump links: `state/places.ts` (`placeKind`, `placeLabel`, `openPlace`, `findPlaces` for the link box in
  `NoteMenus.tsx`, with the open deck's slides via `setSlidePlaces`). Rendered slide text keeps each link's target as
  `data-go` (`Markdown.tsx` `withPlainChips` → `goLinks`: links, citations `cite:key#page=n`, `[[notes]]` →
  `note:Title`, tickets, events). Notes' Ctrl+click uses `openPlace` too, so `note:` links work there.
- P10.5.12 builds: `data-build` on objects; the editor's `toggleBuild` / `shiftBuild` renumber without gaps; badges in
  `Overlay.tsx` (`builds`). `buildSteps` / `stepFrom` (shared) give the step order for the presenter view.
- P10.7 rename: `deck:rename(name, title)` renames the folder (closing its watcher first; retries while OneDrive holds
  it) and the `<title>`; `deck:write` never recreates a folder that's gone. The editor writes unsaved edits first
  (`control.ts` `deckFlush`); `components/RenameItem.tsx` `renameDeck` shows the box.
- P10.5.7–9 shapes, lines, image tools: `deck/shapes.ts` (pure drawing and routing, `tests/shapes.unit.mts`). A shape
  is a markdown box with `class="shape" data-shape="rect|round|ellipse|tri|callout"` and an inline
  `<svg class="mx-shape">` drawn at the box's own px size (so corners, strokes and dashes never stretch) from the CSS
  variables on the box (`--fill`, `--stroke`, `--sw`) and `data-dash`; `mdBox.setMd` keeps the svg behind the text. A
  line is `<div class="box conn" data-p="x1,y1 x2,y2" data-from="<id>:<anchor>" data-to=… data-heads data-route>`:
  `layoutConn()` puts stuck ends on their object's anchor (rotation included; groups add their offset), routes it
  (straight, or an elbow leaving each end the way its anchor faces), sets the box to the bounds plus a pad and draws a
  wide transparent `.mx-hit` path (the box itself has `pointer-events: none`, so clicks go to the line) and the heads
  as polygons. The editor's `place()` / `turn()` redraw shapes and re-lay the lines stuck to what moved (and its
  children) every frame; moving a line alone or deleting its object unsticks that end; copies (Ctrl+D, Alt-drag, paste,
  duplicate slide) re-point their lines at the copies (`dom.ts` `freshIds` → map, `remapConns`). On load every shape is
  redrawn and every line re-laid, written back only if that changed something (Claude edits the variables or boxes).
  `<style id="mx-shape">` (SHAPE_CSS) goes in the head; `deck:guide` adds the shapes / crop parts to an older DECK.md.
  Crop: `object-view-box: inset(t r b l)` on the img (Chromium: editor, Present, PDF; other browsers show it uncropped);
  crop mode keeps the whole picture's rect and the kept part, the box becoming the kept part. Corners, border and
  shadow are inline `border-radius` / `border` / `box-shadow` (so Copy formatting carries them).
- P10.8 deck tray: `src/shared/tray.ts` (TrayItem / TrayDraft, labels, starting sizes; `tests/tray.unit.mts`),
  `src/main/deckTray.ts` (`stage\<deck>\tray.json` written atomically + `tray\` for copied files; `tray:decks`,
  `tray:add`, `tray:remove` / `tray:put` (undo), `tray:used`, `tray:clearUsed`, `tray:place` → an image (live ref or a
  copy into assets\) or a box's HTML: markdown through `outputs.ts` `mdToHtml` (which now renders pipe tables), a
  quote as the passage + "— Author Year, p. N" with `data-cite`, a CSV as a table of its first 40 rows; sends
  `tray:changed`). Renderer: `state/tray.ts` (addToDeck, drafts from a note / file / passage / page region /
  ticket, the providers behind leader o a, `openFrom`), `components/AddToDeck.tsx` (the picker; one input across its
  steps so the focus never falls back to the note under it), `panes/reader/RegionToDeck.tsx`, `deck/Tray.tsx`. A
  table from a live CSV block goes in as its rows at that moment (a live tray table is for later).

### P11 · Board
- `src/shared/tickets.ts` (format, keys, commit-message matching; unit tests in `tests/tickets.unit.mts`),
  `src/main/board.ts` (files, git, IPC), `src/renderer/src/panes/board/`, `shell/ActiveTickets.tsx` (T.7),
  `overlays/NewTicket.tsx` (O9), `state/tickets.ts` (context capture, open a reference, copy, Claude).
- Drag and drop: Atlassian's `@atlaskit/pragmatic-drag-and-drop` (Apache-2.0); ranks are numbers, a drop takes the
  midpoint of its neighbours.
- Commits: `git log --all --grep=<PREFIX>-[0-9]+` over the project's code folders when the board opens, every minute
  while it's open and every 3 minutes in the background. "fixes KEY" moves the ticket to Done once (the commit is
  recorded on the ticket, so moving it back sticks).
- Phone: capture with Attach to = Ticket → `POST /api/capture` creates a Backlog ticket, idempotent by capture id.
- Claude: Hand over context has "Working on" (starred tickets, with the commit-message convention); [→ Claude]
  pastes a one-line instruction pointing at the ticket file into Claude Code (not submitted).
- Reminders and deadlines (P11.6): `remind`, `remindSeen`, `deadline`, `deadlineSet`, `deadlineWarn` in the
  frontmatter (ISO times; hand-typed `2026-12-05 17:00` works). `deadlineWarn` is worked out in `board.ts` when the
  deadline is set, from the tiers (`DEFAULT_TIERS` in `shared/tickets.ts`, overridden per computer in
  `config.json › reminders.tiers`) and moved earlier into working hours (`reminders.workHours`: start/end in minutes after
  midnight and days 0–6, default Mon–Fri 9:00–17:00; `intoWorkHours`), so the iPad, phone and VS Code read the same time; saving the tiers retimes open
  deadlines. Words and typed times: `src/shared/when.ts` (tests `tests/when.unit.mts`); picker:
  `components/WhenPicker.tsx` (portal popover, so it works inside O9). `src/main/reminders.ts` checks every project every 30 s and notifies each reminder once per run
  (in-memory, so an unseen reminder notifies again after a restart; long-overdue deadlines don't).
- **Accept:** select text in a paper → Ctrl+Alt+N → title → Enter: Backlog ticket quoting it with a link back to the
  page; star it → T.7 shows it; commit "fixes KEY" in a linked repo → Done; phone Ticket capture lands in Backlog;
  a reminder 1 min away → a minute later the card is yellow (and a Windows notification shows if mille-X is behind
  another app), opening it clears the yellow; a deadline in 10 days → red from 9 days, overdue after, plain once Done;
  a deadline 10 min away → a joke.

### D1 / D2 / DS · Companions and sync
- Companion PWA (Vite) served by the laptop's Fastify server over HTTPS.
- Address: Tailscale (`tailscale serve` gives a valid cert on `*.ts.net`) by default; fallback: local CA (mkcert)
  installed once per device.
- Pairing: QR encodes URL + one-time token → device stores a device key.
- Offline: service worker caches the shell; IndexedDB stores queued changes, shelf, and pinned PDFs.
- Sync protocol: each device keeps a monotonically increasing change log; laptop merges and acknowledges; laptop
  is master. Ink = list of operations (draw, erase, move) per page, merged by operation id; notes/captures keep
  history (no silent overwrite).
- Shared shelf: shelf changes sync both ways; phone tap → `navigator.clipboard.writeText`; [Paste] →
  `navigator.clipboard.readText` (iOS permission prompt).
- Apple Shortcut "Send to mille-X": opens `https://<laptop>/capture?text=…` (the PWA handles it offline).
- iPad reader: PDF.js + pointer events for Pencil (pressure), tools: pen, highlighter, eraser, lasso → clip;
  Follow laptop via WebSocket. Its icons are data (`companion/readerIcons.ts`, SVG markup on a 24-unit grid) so a
  mockup page can draw the same set. Lasso Transform (`shared/graph.ts`: `Affine`, `scaleAbout`, `turnAbout`,
  `transformed`) works in square page units (y × the page's aspect) so a turn is a true turn on a non-square page;
  thickness scaling multiplies stroke `width`, node `r`, edge `width` and text `size` by √|det|; text is re-anchored
  on its box's middle (it isn't turned). Page drawings go through one queue (two at a time, nearest the middle of
  the screen first); a canvas already ≥ the needed resolution (and ≤ 2.6× it) is kept on zoom-out.
- iPad strips (split a page): an inserted page with `cut` (0–1 down the PDF page `floor(page)`), keyed between that
  page and the next so older builds and the laptop still show it as a thin page right after its page.
  `pageLayout` turns the order into pieces (page k [0, cut₁], strip, page k [cut₁, cut₂] …); each piece is a window
  (clip-path) onto the whole page, so ink keeps one coordinate space per page and a stroke drawn on any piece lands
  on its page; the live layer paints every piece of the page. A strip's height is its `aspect`; resizing it rescales
  the y of what's on it by old/new so nothing moves. "After this page" means after its strips (`newPageKey`).
- **Accept (D1.3 pages):** Pages › before/after adds a whole page beside the one in view; Split + a tap at 30% shows
  page [0, 0.3], the strip, page [0.3, 1] with no gap; dragging the arrows changes its height and leaves its ink in
  place; × removes it; undo restores it; the page counter ignores strips.
- **Accept (D1.3 tools):** a dashed pen stroke's `stroke-dasharray` is the same at every point while drawing; tapping
  the tool in hand leaves no tool on and the Pencil scrolls; a freeform lasso shows an open polyline until lift;
  Transform: corner drag scales evenly, side drag one axis, the turn handle snaps within 6° of each 45°, mirror
  flips about the selection's middle, all one undo step each.
- T.5 device registry: last seen, queue length, connection state.
- **Accept:** capture on phone in airplane mode, reconnect, item appears on laptop with no duplicates; erase on iPad
  removes the stroke on the laptop.

### DV · Developer panel
- Logger: structured events `{t, level, source(specId|subsystem), msg, stack?, data?}` from main, renderer (window
  error/unhandledrejection hooks) and companions (posted on sync). Ring buffer (e.g. 5k) + rolling file.
- Action recorder: last 50 commands/clicks/keys with spec IDs.
- Screenshot: `webContents.capturePage()` before opening the drawer.
- Element picker: overlay hit-testing `data-spec-id`; component → source file map generated at build time (Vite
  plugin) → `file:line`.
- Report markdown template: title, type, user text, environment, where (layout + spec IDs), picked elements, pane
  state (JSON), actions, errors, spec excerpts (from `docs/01-interface.md` by ID), screenshot path.
- Send to Claude Code: write report into `D:\mille-x\mille-x\.millex\dev\reports\`, open P8 in that repo, type the
  prompt.
- Builds: stable = packaged app (electron-builder, portable or NSIS); Dev = `npm run dev` from repo with HMR;
  `npm run promote` builds and replaces stable. Separate user-data dirs; shared research root; Dev backs up index.
- **Accept:** a report alone is enough for Claude Code to locate the component and reproduce the state.

## 3. Testing

- Unit tests for ingest detectors, citekey generation, merge/undo, sync merge (ink ops, queue replay).
- Playwright + Electron for shell flows: each artboard has a mock state fixture; screenshot tests catch layout
  regressions (no overlap, side-column sizes).
- The demo-video renderer (`demo-videos/renderer/`) contains ready-made state fixtures for every feature story.
