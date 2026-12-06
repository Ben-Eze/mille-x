# mille-X

A desktop research environment: papers, web pages, videos, notes, code, LaTeX and Claude in one keyboard-first
workspace, with a research map that builds itself from the rabbit holes you follow.

> **Status: early but working.** Your library, PDFs, browser, notes, map, Claude Code terminal, outputs and the
> phone/iPad companions all run on real files in your research folder. See *What works* and *Not yet* below.

## Run it

Requires Node 20+ on Windows (macOS should work but isn't tested yet).

```sh
npm install
node node_modules/electron/install.js   # gets Electron if npm skipped it (does nothing otherwise)
npm run dev          # desktop app (Electron) with hot reload
npm run dev:web      # the same UI in a browser at http://localhost:5174 (no Electron features)
npm run typecheck
npm run build        # production bundle into out/
npm test             # unit tests
npm run shots        # screenshot layout scenes into shots/1280x800/ (add --sandbox to use test data)
```

**Use a stable copy for research:** `npm run promote` builds this repo and installs it as **mille-X** (Start menu
and desktop shortcut, in `%LOCALAPPDATA%\Programs\mille-X`). Keep using that while `npm run dev` (marked DEV in the
top bar) changes; promote again to update, `npm run rollback` to undo. Both share your research and code folders but
keep separate settings. Ports: stable 4321 (phones, VS Code), Dev 4331.

**Try a feature branch on purpose:** `main` is the version you research with. New features arrive as branches; try
one with `npm run try -- feat/editors` (opens a separate window, “mille-X · trying feat/editors”, on throwaway data;
add `--real` to use your folders with separate settings). `npm run try` alone lists the branches. Your checkout and
your normal app aren't touched; merge a branch into main only when you're happy with it.

**Phone / iPad:** start the stable mille-X (or run `npm run build` once if you use Dev), then
Devices (top bar) › Pair new device and scan the QR code on the same Wi-Fi. Windows may ask to allow mille-X
through the firewall.

**Code pane = your VS Code, simplified.** If VS Code is installed, the Code pane runs it inside mille-X (`code
serve-web`, which every VS Code has): Explorer, editor, terminal and Jupyter notebooks, with its own settings separate
from your normal VS Code. The first start asks you to accept the VS Code Server licence and downloads its web server
and the Python/Jupyter extensions once (shared by every mille-X copy, in `%LOCALAPPDATA%\mille-x\`). It listens on
this computer only. **VS Code | Simple** in the pane header switches to the built-in lightweight editor.

**Your normal VS Code:** Ctrl+K › “Install the VS Code extension” (installs it properly, as a .vsix), then reload
VS Code. Select code and press Ctrl+Alt+Shift+C (or right-click › Clip selection) to put it in the mille-X clipboard history with
file:line; the Code pane shows your active file. It finds mille-X by itself (installed app or Dev).

**Try it without touching your real folders:** `npx electron . --sandbox` uses a throwaway research folder in your
temp directory; `npx electron . --selftest` ingests a few real papers into it and prints what happened.

## What works

- **Capture** (Ctrl+Shift+Space): arXiv, DOI, YouTube, GitHub, any web page, local files, text. Metadata from arXiv,
  Crossref, YouTube, GitHub or the page itself; open-access PDFs downloaded to `papers\<citekey>.pdf`.
- **Library and bibliography**: items as plain JSON, editable, filters, BibTeX import/export, APA/IEEE/Harvard.
- **Reader**: PDF.js with selectable text, highlights and notes saved as sidecar files, reference list parsing,
  hover a citation `[n]` to see and open it (the opened paper records why: `ref [n] · p. N`).
- **Browser**: real tabs with persistent sign-ins, tab groups by opener, Save / Clip on any page, download catch.
- **Journeys and map**: a link is made only when you follow one (a citation, a link, a search result, a quote), with
  why; ← → (Ctrl+← →) step back through what you read. Journeys shows your reading by session; the Web shows
  Around one paper (what it cites, what cites it, what's Missing; also live in a side column) or Everything as one
  zoomable graph you arrange and link yourself.
- **Clipboard history**: Ctrl+Shift+V pastes any recent copy, with where it came from; a passage copied from a paper
  pastes into a note as a reference card (or, from its hover buttons, just a link to the passage, or plain text);
  Ctrl+click opens the paper with the passage lit up. Citations and ticket keys show as Jira-style chips (click for
  a card, Ctrl+click to go there).
- **Right-click and Recently deleted**: right-click a ticket, a calendar event, a paper or a note for the few things
  that matter (copy, delete, duplicate, open beside); copied events paste into notes as their own chips. Every delete
  says so, with a link to Recently deleted (30 days; restore or delete for good).
- **Notes**: markdown files edited live in CodeMirror 6 (bullets, checklists, code blocks, KaTeX maths), `@cite`,
  `[[links]]`, clip embeds, backlinks, photos from the phone.
- **Claude**: Claude Code in a real terminal in the project's code folder (your plan, no API key), claude.ai
  embedded, Hand over context writes CONTEXT.md, Catch reply puts Claude's answer in the clipboard history.
- **Code**: VS Code inside the pane (Explorer, editor, terminal, notebooks; file:line clips open in
  it), or the simple editor: project code folders, CodeMirror 6 editor with save, clip lines, Open in VS Code at the line, run, clone repos.
- **Write**: Overleaf embedded, Insert cite, references.bib sync.
- **Outputs**: web pages and PDFs from notes, slide decks from a thread, present full screen.
- **Companions**: phone capture with an offline queue, voice notes and photos, shared clipboard history, iPad reading list with
  Pencil ink that appears in the laptop's Reader; secure address via Tailscale so they work offline and over HTTPS.
- **Search**: full-text index of papers, notes and clips (SQLite FTS5, a per-computer cache) in the palette.
- **Board** (Alt+0): Backlog / To do / Doing / Done tickets as `.md` files; Ctrl+Alt+N from anywhere quotes the
  selection with a link back to it; starred tickets stay in the top bar; commits mentioning the key are linked and
  "fixes KEY" closes it; tickets from the phone.
- **Calendar** (Alt+-): one for the whole account, on the laptop, phone and iPad. Type "Lunch with Sam fri 1pm" and
  it's in; 13 event types with icons, reminders, repeats; every project's ticket deadlines and reminders appear by
  themselves (drag to move them); H shows what got done as a ribbon of days in project colours. Events are
  `calendar\<id>.json` in the research folder.
- **Project colours**: each project tints the top bar and rail (Settings › Project › Colour), so you can see where
  you are; the same colour marks its things on the calendar.
- **Also**: YouTube transcripts beside videos, merging a small project into a big one (undoable), app icon.

## Not yet

Search doesn't index tickets or YouTube transcripts yet (the palette finds tickets by key and title).

## Getting around

| Key | What |
| --- | --- |
| Ctrl+K | Palette: items, notes, clips, outputs, every command |
| Ctrl+/ | Cheat sheet (generated from the command registry) |
| Ctrl+Space | Leader menu |
| Alt+0…9, Alt+- | Open a pane (0 Board, 1 Library, 2 Browser, 3 Reader, 4 Notes, 5 Code, 6 Write, 7 Bibliography, 8 Outputs, 9 Claude, - Calendar) · Alt+Shift+… beside |
| Ctrl+Alt+E | New calendar event from anywhere |
| Ctrl+Alt+N | New ticket from anywhere (quotes the selection, or what you copied in another app) |
| Ctrl+← / → | Cycle panes through the focus |
| Ctrl+Alt+L | Layout presets · drag a pane header or side card into the focus to snap it |
| F11 | Focus mode |
| Ctrl+\\ | Side columns: auto / full / chips / strip / hidden |
| Ctrl+Shift+D | Developer panel (logs, spec IDs, report to Claude) · Ctrl+Alt+R reports the current screen |

## Where things are

| Path | What |
| --- | --- |
| `docs/01-interface.md` | UI spec. Every region has a **spec ID** (T.1, P4.5, …) used in code as `data-spec-id` |
| `docs/02-features-and-integrations.md` | Architecture, data on disk, phases, acceptance criteria |
| `docs/03-brief-and-decisions.md` | Why: requirements, decisions D1–D26, open questions |
| `design/` | Mockup sources (`.dc.html`) and the HTML renderer the demo videos were made with |
| `src/main/` | Electron main process: storage (`data.ts`), ingest, web views, terminals, outputs, companion server |
| `src/preload/` | The typed bridge exposed to the UI as `window.millex` (types in `src/shared/api.ts`) |
| `src/renderer/src/shell/` | Top bar (T), rail (L), stage + layouts (ST, ST.4), clipboard history overlay is in `overlays/Clips.tsx` (SH) |
| `src/renderer/src/panes/` | P1–P10, one folder each |
| `src/renderer/src/overlays/` | O1–O8 and the panels (devices, settings, projects) |
| `src/renderer/src/commands/` | Command registry and default keys (K) |
| `src/renderer/src/state/` | Store and the pure layout model (`layout.ts`) |
| `src/renderer/src/mock/scenes.ts` | Layout scenes used by `npm run shots` |
| `src/renderer/src/dev/` | Developer panel (DV) |
| `src/renderer/src/companion/` | iPad (D1) and phone (D2) companion web app |

## Conventions

- **Spec IDs everywhere.** Components carry `data-spec-id="P4.5"`; a build-time map (`virtual:spec-map`) links
  IDs to source lines for developer-panel reports. Use IDs in commit messages (`P4.5: …`).
- **Keyboard first.** Every action is a command in `src/renderer/src/commands/`; the palette, leader menu and
  cheat sheet are generated from that registry, so add the command rather than a bare click handler.
- **Branches:** `feat/<phase-or-area>` off `main`; merge with `--no-ff` once usable.
- **No Anthropic API calls.** Claude is used through the `claude` CLI and claude.ai only.
