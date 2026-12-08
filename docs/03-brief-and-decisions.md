# 03 · Brief and decisions

This is everything the user asked for while the design was made, organised and de-duplicated, plus every decision taken in
the design conversation (29 Nov 2026). Where a later decision changed an earlier idea, only the final version is
listed, with the reason.

## 1. Who and why

- **User:** the author, a PhD researcher working on interpretable scientific ML for
  real-time prediction of chaotic systems. Interests include making ML less data-hungry (e.g. weather prediction in
  sensor-sparse regions). Works across papers, code, notes, LaTeX and Claude every day.
- **Predecessor:** BibWeb , built ~14 months earlier with an agentic coding tool. It had
  the right idea (a library of sources plus a web/tree map that reflects rabbit holes) but was buggy and poorly
  integrated. The user drifted into VS Code, GoodNotes and a normal browser and stopped coming back.
- **North star:** *I actually use this while researching. Whatever tool I'm in, it integrates (fully or partly, but
  always seamlessly) into one holistic research experience.*
- **Name:** mille-X, "a 1000x researcher".
- **Not an AI tool.** Claude is used alongside research. mille-X makes moving context between the user, their sources and
  Claude painless, but its value does not depend on AI.

## 2. Requirements (from the brief)

### 2.1 The core idea
- A research environment that reflects how research actually happens: you read a paper, follow a reference, follow
  that reference's reference, detour to a blog, and so on. Pure lists or rigid grids don't capture that.
- A **research map** showing those rabbit holes, built **automatically**, then adjustable **manually**.
- The map must switch between **web/graph, tree (hierarchical) and list** views quickly.
- The map must **not get cluttered**: BibWeb became unreadable past ~20 items. Fix: **multiple zoom levels**,
  zooming in and out of regions hierarchically.
- A **bibliography** that builds itself as sources are added (inspiration: Zotero, Research Rabbit).

### 2.2 Integrated workflow (the whole point)
- Everything happens inside mille-X, or is tracked by it, so nothing needs copying between tools or remembering
  where something was.
- **Claude and Claude Code:** brainstorming in Claude then copying chats into Claude Code is jarring. Make it
  seamless. Must use the user's **Claude subscription, not the API**.
- **Web search and browsing inside the tool**: a Chromium-based browser with minimal changes that help track papers.
- **Sources:** arXiv/PDF URLs, blogs and arbitrary web pages, LinkedIn posts, **YouTube videos** (used for research
  too), local files (downloaded PDFs, e.g. via university access instead of building SSO into the tool), markdown
  and text documents.
- **GoodNotes:** integrate if possible; more ambitious, a simplified GoodNotes-like experience where the iPad
  connects and notes appear instantly in the tool. *(4 Dec 2026: the iPad reader is that experience; the GoodNotes
  round trip (watched export folder, annotated copies) was removed as not needed: PDFs can be imported/exported.)*
- **Overleaf/LaTeX:** papers are written in Overleaf, so it must connect.
- **Code:** look at other people's code (and highlight parts), and keep own projects, from large repos to random
  snippets, easily.
- **Clipboard:** a better clipboard (see 2.4).

### 2.3 Desktop interface (inspired by a talk on rethinking desktop interfaces)
- Desktop UIs haven't changed in decades despite better hardware and big screens. mille-X should be a **virtual
  desktop** that rethinks window management for a wide monitor.
- One main window in focus in the middle; other windows at the sides, **smaller** (the user rejected the
  tilted/perspective look: just smaller), **stacked vertically** rather than full height.
- **Avoid overlapping windows.** Overlap is a hangover from small screens; use the side space so nothing is hidden
  behind anything and you never search for a window.
- **Split screen must be easy and better than Windows snapping** (which is a good baseline but clunky). Drag to an
  edge, then pick what fills the rest.
- **Window-on-window cutouts:** a small window in a corner of a big one; the big one lays out around it instead of
  covering it. Only for mille-X's own panes (map, reader, notes…), not embedded apps like VS Code.
- **No long rows of narrow tabs.** Use tab groups/hierarchy, user-defined or automatic (e.g. by type).
- **Full-screen focus mode:** only the focused window, or the windows of the current split.
- **Keyboard shortcuts for everything** ("I want to become the 100x researcher").
- **Clipboard** (from the talk): more than one item, items saved like files, persists across restarts, visible,
  and hovering an item highlights where it was copied from.

### 2.4 Devices
- Laptop is the hub; everything centralises there.
- **iPad:** only the features that make sense: reading PDFs and annotating.
- **Phone:** talking to Claude and quick notes; easy input/output with the laptop.
- No native apps yet: web apps saved to the home screen, **working offline** and **syncing when on the same
  network**. A small icon showing which devices are visible.
- Seamless copy and paste between phone and laptop. The user accepted **a shared shelf instead of a true shared
  clipboard**.

### 2.5 Outputs
- Markdown, PDF, code (snippets and file structures), **web pages** (instead of PowerPoint/Word: visual explainers,
  notes and presentations as web pages, shown on localhost or a personal portfolio site), LaTeX.
- Research map (hierarchical/tree and list), bibliography.

### 2.6 Files and storage
- Files must live **locally, with one source of truth**, referenced by the tool. Never stored in the tool's cache:
  BibWeb duplicated files and large PDFs filled up Chrome storage.
- Still viewable inside the app.

### 2.7 Projects
- Work divides into **projects**: big (PhD thesis, big repos) and small (weekend topics), kept separate to avoid
  clutter, but able to **reference across projects** and **merge a small project into a big one**. Least complexity
  possible.
- Define storage folders once so everything goes to the right place automatically.

### 2.8 Developing mille-X while using it
- A **developer button** (bottom-left) with visible logs.
- Very easy to copy (i) logs with errors and (ii) **all relevant context** for Claude, for bugs **and** new features,
  without manually explaining "I'm on this page, here's a screenshot".

### 2.9 Constraints
- **Windows first** (Mac nice to have, easy switching if cheap).
- **Free to build and run** on a Windows laptop (only the existing Claude plan).
- **UI first:** build the interface with placeholders, hone it, then implement features. Do easy things straight away.
- The integrated workflow / UX matters most; each individual part already exists elsewhere.

## 3. Decisions (final)

| # | Topic | Decision | Why / note |
| --- | --- | --- | --- |
| D1 | App type | Electron desktop app, full screen, Windows first | Chromium built in (browser panes for free), runs on Win/Mac, can host terminals and local servers |
| D2 | Name | mille-X | Settled by the user |
| D3 | Shell layout | Focus area in the centre; 240px side columns either side with panes stacked, smaller with age (tall preview → short preview → one-line chip → "+N more"); no overlap, no perspective | The user's feedback on v1 (perspective wings) |
| D4 | Split screen | Snap zones on drag, "fill the rest" picker with number keys, 8 presets, dividers, saved layouts (Ctrl+1…9) | Better than Windows snap |
| D5 | Cutouts | Native panes only (Map, Reader, Notes, Library, Bibliography, Outputs); over embedded panes they become a split | Embedded web pages can't reflow |
| D6 | Tabs | Tab groups; only the active group's tabs shown at readable width; group by Trail (default), Type, Site or Manual; Tree view | The user hates long tab rows |
| D7 | Focus mode | F11 hides rail, side columns, top bar; split panes stay | The user's request |
| D8 | Keyboard | Every action has a key; Ctrl+K palette; Ctrl+Space leader menu; Ctrl+/ cheat sheet; learning hints; keymap.json; optional Vim keys | "1000x researcher" |
| D9 | Claude | Claude Code = the `claude` CLI in an embedded terminal, logged in with the user's plan. claude.ai = embedded web view. Hand-off via generated CONTEXT.md and the clipboard history (SH). **No API / Agent SDK calls.** | Subscription only |
| D10 | Phone Claude | Claude app on phone → copy → mille-X phone capture/shelf | Claude Code on phone runs in the cloud, not on local files |
| D11 | Sources | arXiv/DOI, local PDFs, web pages (incl. LinkedIn), YouTube (transcript, timestamped clips, notes at time), GitHub repos, local code, markdown/text | The user added YouTube later |
| D12 | Storage | Two roots chosen once: research root in OneDrive (papers pool, web, inbox, projects) and code root D:\mille-x (git). Existing repos are linked, not moved. Code never in OneDrive | The user's answer; OneDrive is slow and conflict-prone for code |
| D13 | Index | SQLite index is a **local per-machine cache** rebuilt from plain files (project.json, map.json, trails.json, shelf.json, sidecar annotations) | A live DB inside OneDrive corrupts |
| D14 | Projects | Big/Small; UI scoped to current project; Library shows only papers this project uses; "This project / All projects" toggle; cross-project use adds membership (no copy) with a home-project badge and "Used in"; Merge → small project becomes a theme on the big map, archived and undoable | Least complexity |
| D15 | Papers | One shared pool on disk, named by citation key | The user: shared pool, but never one long list in the UI |
| D16 | Annotations | Sidecar files; original PDF untouched; flatten on export (still an open question, see Q4) | Default |
| D17 | iPad/phone | Offline-first PWAs (service worker + IndexedDB) served by the laptop; queue changes; sync when the laptop is reachable; laptop = master copy | No Xcode needed |
| D18 | Secure address | Tailscale on laptop and devices (HTTPS ….ts.net, no certificates, works away from home); fallback same-Wi-Fi + local certificate installed once | Safari needs HTTPS for offline web apps; an HTTPS page (e.g. GitHub Pages) still can't sync with an HTTP laptop |
| D19 | Ink sync | Ink stored as a list of changes (draw, erase, move); erase and undo are normal; devices never overwrite each other | The user asked whether they could delete |
| D20 | Phone ↔ laptop copy | Shared shelf (tap card = copy on phone; Paste button sends to laptop); optional Apple Shortcut "Send to mille-X" (share sheet + Back Tap) | iOS PWAs can't be share targets |
| D21 | Device status | T.5 icons per device: connected / syncing (n queued) / offline (last seen); panel with Sync now, queue, pair via QR | The user's request |
| D22 | Developer panel | Bottom-left `</>` (Ctrl+Shift+D): logs; Report to Claude {Bug, Feature, Tweak} with auto context; Pick element; Copy for Claude / Send to Claude Code; Ctrl+Alt+R; spec-ID overlay | The user's request |
| D23 | Safe self-editing | Two builds: stable (research) and Dev (from repo, hot reload); promote with one command; Dev backs up the index before schema changes | Editing the tool while using it |
| D24 | Spec IDs | Every component carries its spec ID (T.1, P4.5…) in code; used by Dev overlay and reports | Makes reports point at the right file |
| D25 | Look | Dark, calm, dense, IDE-like (open: Q8) | Default |
| D26 | Cost | Everything free on Windows (Electron, Node, SQLite, PDF.js, Monaco, xterm.js, Tailscale personal, PWAs, Shortcuts); only Claude plan | The user's constraint |
| D28 | Image → LaTeX (P5.7) | Read locally first with Pix2Text-MFR (MIT, ONNX in a WebAssembly worker), downloaded on first use (118 MB, per computer, pinned revision + SHA-256, not in the install or OneDrive); it says when it isn't sure. **Ask Claude** runs the `claude` CLI in print mode (`claude -p`, Read tool only, throwaway folder, no API key) with the user's Claude plan | The user's choice (3 Dec 2026): free and offline by default, Claude as the backup; printed maths first (handwriting later; TexTeller is the stronger model to switch to) |
| D27 | Board (P11) | Jira-lite board in mille-X: 4 fixed columns, one .md per ticket in the project, keys linked to commits, starred tickets in the top bar (T.7), new ticket from anywhere (O9) and from the phone; no assignees, sprints, points or epics | The user's request (30 Nov 2026): a research-to-code todo flow, not a team tracker |
| D28 | Library and Map | One pane: the Map (P1) is the Library's Map view beside List and Journeys (D29); one item per work, with a link, a PDF or both (P2.5), duplicates merged on request | The user's request (3 Dec 2026): the Map's list duplicated the Library, and the same paper turned up twice (online PDF + download) |
| D29 | Links by following, not guessing (T.3, SH, P1.7, P1.8, P4.9, P5.11) | A link between two items is made only by a follow (a citation, a link in a PDF or on a page, a search result, a quote, or an item you pick), with its reason shown (`ref [31] · p. 7`); never from what happened to be in focus. The trail crumbs and panel became back / forward (Ctrl+← →; pane cycling moved to Ctrl+Tab) and **Journeys** (sessions split after 45 min away from mille-X, changeable in Settings › Research). The shelf bar became a **clipboard history** on Ctrl+⇧+V; a Reader copy pasted into a note is a quote with `[@key, p. n]`. The Map became **Around** (one paper: cites, cited by, follows, Missing; also a live side pane following the Reader) and **Everything** (foldable topics) instead of four zoom levels. Guessed links already stored were removed once (backup in `.backups\`) | The user's request (5 Dec 2026): "I don't use the clipboard and trail; they get in the way, linking stuff that shouldn't be"; the web view could be useful, especially in a side pane that depends on the current paper. Designed from six user stories (artifact: https://claude.ai/artifact/MeRixiUmPuEnUdCH93UwJx) |
| D30 | The Web and smart chips (P1.2, P5.12) | The Map is renamed **Web**; Everything is one zoomable force-directed graph like BibWeb (no sections; kind by icon, status by dot; zoom around the cursor; drag to arrange, knob-drag to link; details panel to decide what to do). Citations and ticket keys show as Confluence/Jira-style chips in notes and tickets: click for a card, Ctrl+click to go there; pasting a passage or a copied ticket makes one. A Missing reference that can't be fetched opens Google Scholar with it searched. d3-force (ISC) added | The user's request (6 Dec 2026): "somewhere I can have a look around and see where I need more references, look for papers I've read/saved for later and decide what to do, like List mode, but arranged in a graph"; "look-wise like Confluence/Jira" |
| D31 | Reference cards (P5.11, P5.13) | The Reader's [Note] ("quote in a new note") is gone: copying a passage (Ctrl+C, Ctrl+⇧+C or [Pin]) and pasting it into a note makes a reference card. On hover it offers **Just link** (the passage as a lavender `[passage](cite:key#page=7)` link, whose hover offers **Reference card** / **Remove context**) and **Remove context** (plain text). Ctrl+click on the card, link or chip opens the paper and lights up the passage itself, not just its page. Fixed: a copy from the Reader lost its paper when the Reader showed its default paper, and Ctrl+⇧+C never remembered its source; a ticket's Markdown link (path with spaces) showed ticket chips inside it | The user's request (6 Dec 2026): "implement it if you copy text from reader to notes"; "when you click on the card … the correct page/place"; "'remove context' … OR 'just link' … in a different colour to show it's a reference" |
| D32 | Right-click menus and Recently deleted (RC) | Right-click only where it matters, with few choices: a ticket (Copy, Delete), a calendar event (Copy, Delete), a paper (Delete), a note (Copy, Duplicate, Open beside, Delete); the ticket view's Copy is one button. A copied event pastes into a note as its own kind of chip (a coloured date tab). Every delete shows a toast with a link to Recently deleted; tickets, events and papers (new: papers can be deleted) get a shared Recently deleted panel, notes and outputs keep theirs; 30 days. The Web gets a Hide suggestions switch | The user's request (6 Dec 2026): "Don't give the user an unnecessary amount of choice"; "each of these have a slightly diff appearance so you can see at a glance"; "Deleting should always create a pop-up … quick link to find the relevant recently deleted" |
| D33 | Live side cards (D3) | Every side card shows what matters about its pane and its rows act on their own: the Reader card shows the page you were on, your highlights (open at the passage) and recent papers; Notes, Board, Library, Outputs, Browser open what you click; Calendar adds in words; Claude shows its terminal live and takes a message; Bibliography copies \cite{}; Code scrolls. The card's header still swaps it into focus | The user's request (6 Dec 2026): "make the other side panes interactive" (earlier: "host meaningful content, even if heavily simplified") |
| D34 | Settings regrouped; light mode (T.6, LK.2) | Settings has five sections (Research: current project, directories, journeys, clipboard · Windows: each pane's settings, Library holding the Web's · Shortcuts (was Keys) · Look (Layout and Look merged: theme, button labels, rail, side columns) · Tutorial, empty for now), collapsible subsections, pictures for the choices that are visual, and Open / Change… beside each folder. A light theme joins the dark one (answers Q8: dark stays the default), per computer | The user's request (6 Dec 2026): "subsections should be collapsible so I don't have to scroll super far down"; "give 'button labels' and 'side columns' some graphics"; "add a light mode" |
| D35 | Tables in notes (P5.15) | A table is always drawn as a table (pipes never show, as with cards); stored as GFM pipe tables with the pipes lined up, the caption in pandoc's form, and one HTML comment under the table for what markdown can't hold (style, widths, colours, merged cells: D5 → the comment, because the rows stay ordinary pipe rows every tool reads and losing the comment loses only the look). Enter goes to the cell below and Shift+Enter makes a new line in the cell (D1); new tables are Grid style (D2) with a header row (D3); the table bar sits above the table while the cursor is in it (D4). No typing shortcut: pasting a markdown / CSV / Excel / LaTeX table makes one (T3); Esc leaves the table (T5); row numbers only while editing (T25); tables fit their content, can be made wider, and scroll (T26); total row optional per table (T38); no filter box (T35); the linked copy in the paper only if cheap (T33). References to a table work across notes | The user's checklist answers and chat (8 Dec 2026): "don't type it, but be able to paste in md table/csv/excel/latex"; "Esc to leave the table"; "enter - next line. shift enter: new line in cell"; styles "I love it", live ticket table "I love it even more", live CSV table "yesssss" |

## 4. Open questions (still the user's call)

- **Q2 Screen:** target monitor at work; how often laptop-screen only? Default: live side columns at ≥1600px,
  chip stacks below.
- **Q4 Annotations:** sidecar (default) or written into the PDF?
- **Q5 Code pane:** light embedded editor + Open in VS Code (default) or full embedded VS Code (code-server)?
- **Q6 Map default view:** ~~Web at Threads zoom~~ answered by D29: Around the paper you're reading (Everything one key away).
- **Q7 Clipboard capture:** answered by D29: copies inside mille-X go into the clipboard history with their source; other apps are never caught.
- **Q8 Look:** dark IDE-like (default) or light paper-like?
- **Q9 Video:** any other ideas from the desktop-interfaces talk (Claude couldn't watch it).
- **Q10 Cutouts:** is "native panes only" the right line?
- **Q11 Tab grouping default:** by the page a tab was opened from ("Trail" in the menu; default), type or site?

When a question is unanswered, build the default and keep it easy to change.

## 5. History of the design (for context)

1. Voice brief → first plan (Electron, reuse tools, UI first).
2. Claude Code via subscription confirmed; Claude stays a guest, not the engine.
3. UI spec doc + 12-artboard mockup.
4. Feedback: flat stacked side columns, no overlap, easy split + cutouts, tab groups, full-screen mode, keyboard
   for everything, renamed to mille-X.
5. YouTube added; demo videos made (21 feature stories + 1 long story with real sources and a real Lorenz-96
   experiment).
6. Devices: offline PWAs, Tailscale, shared shelf, device icons.
7. Developer panel for self-improvement via Claude Code.
8. Projects and two storage roots.
9. Ink-sync wording clarified (erase works).
