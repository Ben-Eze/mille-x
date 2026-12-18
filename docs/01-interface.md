# 01 · Interface spec

The full UI: what you see, what you can click, and what each part connects to. This is the Markdown version of the
"mille-X — UI spec v0.1" doc (https://claude.ai/artifact/KZkqqsr7LxyAPrhVXUkS1w), kept in sync with the final design.
Visual reference: the mockup (https://claude.ai/artifact/Swku9FNPhqF3oQpwzGFodT), `design/mockup-canvas/`, and the
frames in `design/screens/`.

## 0. How to read this

Every region has an **ID** that also appears on the mockup as a pink tag. Use the IDs in component names, file
names and commit messages.

| ID | What |
| --- | --- |
| T, L, ST, SH | Shell: top bar, launcher rail, stage; clipboard history |
| PH | Pane header (shared by all panes) |
| ST.4 | Layouts: split screen, cutouts, saved layouts |
| ST.5 | Copies: several panes of the same type (two Readers, two Notes…) |
| ST.6 | Windows: undock panes onto other monitors |
| TG | Tab groups |
| FM | Focus mode |
| K | Keyboard layer |
| O1–O9 | Overlays: palette, quick capture, provenance, cheat sheet, leader, learning hints, keymap, new ticket (O3 trail: removed 5 Dec 2026, see P1.8) |
| P1–P12 | Panes: Map, Library, Browser, Reader, Notes, Code, Write, Claude, Bibliography, Outputs, Board, Calendar |
| D1, D2, DS | iPad, phone, sync |
| DV | Developer panel |
| PR | Projects and folders |

Notation: `[Button]`, `{segmented | control}`, `Ctrl+K` shortcut, `→` "opens / sends to".

### Artboards

| Artboard | Shows | Main IDs |
| --- | --- | --- |
| A1 | Shell: Map in focus with a Note cutout, stacked side columns | T, L, ST, SH, PH, P1, ST.4 |
| A2 | Reader in focus; hovering a clipboard-history row lights up its source | P4, O4 |
| A3 | Browser with tab groups and quick capture open | P3, TG, O2 |
| A4 | Split focus: Library + Bibliography | P2, P9 |
| A5 | Map zoom levels; Tree and List layouts | P1.1, P1.2 |
| A6 | Split focus: Code + Claude Code | P6, P8 |
| A7 | Split focus: Write (Overleaf) + Outputs | P7, P10 |
| A8 | Notes in focus with the palette | P5, O1 |
| A9 | iPad and phone | D1, D2 |
| A10 | Layouts: layout page, fill the rest, cutouts, saved layouts (A10d: drag-and-drop picker) | ST.4 |
| A11 | Focus mode with a Reader + Notes split | FM |
| A12 | Keyboard: cheat sheet, leader, hints, keymap | K, O5–O8 |
| A13 | Sync, offline and the shared shelf | DS, T.5 |
| A14 | Developer panel | DV |
| A15 | Projects and folders | PR, T.1 |
| Components | Top bar, Shelf, Rail | T, SH, L |

## 1. Principles

1. **Never make you leave.** Browsing, reading, notes, code, writing and Claude all open as panes inside one
   desktop. Tools that can't be embedded (real VS Code) are still tracked.
2. **Capture is one gesture.** Any URL, file, selection or clipboard item gets in with one key or one drag, from any
   pane or device.
3. **Provenance is automatic, never guessed.** Everything records where it came from. A link between two items is made
   only by a follow (a reference, a link, a search result, a quote): never from whatever happened to be in focus.
   The map and Journeys build themselves from that; you only tidy them.
4. **Your files stay yours.** Folders on disk are the single source of truth. mille-X stores paths and metadata,
   never copies.
5. **Focus in the middle, context at the edges.** One focus area; the rest sit smaller in side columns, stacked,
   never behind each other. Splitting the focus takes one gesture.
   Nothing floating is ever cut off: a bar, menu, popover or picker that would draw outside the window or the pane
   that scrolls it is nudged back into view (and stays where it was while it fits); a table's bar stays over its
   table (`components/keepInView.ts`; others opt in with `data-keep-in-view`). A note that starts with a table gets
   room above it, so the bar covers neither the caption nor the rows.
6. **Don't clutter.** Around one paper, or your topics folded to a line each. Tabs work the same way: grouped.
7. **Claude is a guest, not the engine.** Painless hand-off to and from Claude, on the subscription.
8. **Laptop is the hub.** iPad and phone are thin companions; everything lands on the laptop.
9. **Keyboard first.** Every action has a key; the app teaches the keys as you work.

## 2. Core model

| Object | What it is | Where it lives | Shown in |
| --- | --- | --- | --- |
| **Project** | A research question or workspace, Big or Small (see PR) | `projects\<slug>\` in the research root + linked code folders | T.1, every pane |
| **Item** | Anything you read or reference: paper PDF, arXiv URL, web page, LinkedIn post, YouTube video, local file, repo | Original file path or URL; PDFs in the shared `papers\` pool. Never copied. | P1, P2, P3, P4 |
| **Journey** | The rabbit hole: what you opened, split into sessions, with what you followed from what (and why: `ref [31] · p. 7`, `link`, `search “…”`, `quoted`) | project `trails.json` (opens) + `activity.json` (when you were in mille-X) | P1.8, P4.9, P1.7 |
| **Link** | Relation between two items: *followed* (from a journey), *cites* (from the PDFs' reference lists), *related* or custom (drawn by you) | `trails.json`, the reference lists, project `map.json` | P1 edges, P4.5, P4.9 |
| **Clip** | A copy made in mille-X (text, image, code, URL, video moment, Claude reply), with where it came from | project `shelf.json` + small files | SH, P5.11 |
| **Note** | Markdown with maths, or an ink page from the iPad. Attached to an item, a thread or nothing | project `notes\`, `ink\` | P5, P4.6 |
| **Output** | Something you make: markdown, PDF, LaTeX, web page, code. Knows what it cites | project `outputs\` | P10, P9 |
| **Presentation** | A talk (Stage) or slide deck, shared between projects: linked to one or more (e.g. the weekly meeting deck to both PhD projects) | `stage\<name>.deck\` (`deck.json`: its projects) | P10.7 |

**Rule:** opening anything from inside another item (a reference in a PDF, a link on a page, a search while a paper
is in focus) creates an *opened from* link automatically. That one rule makes the map build itself.

## 3. PR · Projects and folders

Projects are Big (PhD thesis, large repo) or Small (weekend topic). Each is self-contained in the UI; sources are
stored once and can be used by any project. Code and research material always live in separate places.

```
RESEARCH ROOT   OneDrive, e.g. …\OneDrive\mille-x\
├─ papers\        shared pool: one copy of every PDF, named by citation key (lam2023graphcast.pdf)
├─ web\           page snapshots, video transcripts
├─ inbox\         captures from phone/iPad not yet filed
├─ stage\         presentations (talks, slide decks), shared between projects: <name>.deck\ with deck.json naming
│                 the projects it's linked to (P10.7)
└─ projects\
   ├─ phd-thesis\
   │  ├─ project.json    name, size {Big | Small}, member items, linked code folders
   │  ├─ notes\  ink\  outputs\
   │  └─ map.json  trails.json  shelf.json   plain files: the project's own state
   ├─ weekend-koopman\
   └─ _archived\

CODE ROOT       D:\mille-x\   (local, never OneDrive; backed up with git)
├─ phd-thesis\l96-sparse\     new code for a project goes in a folder named after it
└─ mille-x\                   mille-X's own repo (Dev build, see DV)
   existing repos stay where they are; projects link to them
```

- First run asks for both roots; each new project can override.
- **Index:** SQLite is a local per-machine cache (e.g. `%LOCALAPPDATA%\mille-x\`), rebuilt from the plain files.
  OneDrive never syncs a live database. Cloud-only (online-only) files are shown and downloaded on open; pinning
  the research root as "Always keep on this device" keeps everything offline.

```
PR
├─ PR.1 Project switcher (T.1)  recent first, grouped {Big | Small}; [New project] [Merge into…] [All projects]
├─ PR.2 New project              name · size {Big | Small} · research folder (default under root)
│                                code folder {new in D:\mille-x\<name> | link existing repo | none} · [git init]
├─ PR.3 Scope                    every pane shows the current project only; Library lists only papers this
│                                project uses; Ctrl+K and Library have {This project | All projects}
├─ PR.4 Cross-project use        open/cite/link something from another project → it becomes a member here too
│                                (same file); badge of its home project; each item lists "Used in: …"
├─ PR.5 Merge into…              small → big: members join, notes/outputs move to <big>\notes\<small>\, trails
│                                and code links carry over, appears as one labelled theme on the big map;
│                                small project archived in projects\_archived\, undoable
├─ PR.6 Inbox                    phone/iPad captures land in inbox\ until filed; [File to …] picks a project
└─ PR.7 Colour                   each project has a colour (project.json › colour; none = picked from its slug, the
                                 same on every computer), like a browser profile's: its dark tint is the chrome's
                                 background (top bar, rail; the phone's tabs, the iPad's sidebar), its bright
                                 form a dot on T.1, in the switcher, and on the project's things in the calendar (P12);
                                 Settings › Research › Current project › Colour {Blue | Teal | Green | Olive | Amber | Rust | Rose |
                                 Violet | Indigo | Slate (no tint)} · [Automatic]
```

## 4. Shell

mille-X runs full screen as one Electron window.

```
SHELL
├─ T   Top bar (40px)
│   ├─ T.1 [Project ▾]            switch / new / merge (PR.1)
│   ├─ T.2 [Search or command  Ctrl K] → O1
│   ├─ T.3 [←] [→]                back / forward through what you opened (Ctrl+← →, also Ctrl+[ ]); the Reader
│   │                             reopens a paper where you left it; hover shows where it goes (5 Dec 2026: replaced the trail crumbs)
│   ├─ T.4 [+ Capture  Ctrl ⇧ Space] → O2
│   ├─ T.5 Devices                devices icon, then a dot per device: connected · syncing (n queued) · offline (last seen)
│   │                             click → panel: [Sync now], queue, [Pair new device] QR (DS)
│   ├─ T.6 [⚙]                    settings (Ctrl+,): sections on the left, collapsible subsections (which are open is
│   │                               remembered), choices shown as pictures where a picture helps:
│   │                               Research   Current project (name, colour, code folders) · Directories (research and
│   │                                          code folder, each [Open] [Change…]) · Journeys · Clipboard
│   │                               Windows    per pane: Library (the Web: suggestions, reference lists) · Board (working
│   │                                          hours, deadline reminders) · Claude · Notes (LaTeX macros); more to come
│   │                               Shortcuts  learning hints, Edit shortcuts… (the keymap)
│   │                               Look       Theme (dark / light, LK.2) · Button labels · Tooltips (LK.4: a slider, Immediate ·
│   │                                          Fast · Slow (default) · Off) · Rail (order, hidden panes) ·
│   │                                          Side columns (auto, previews, chips, strip, hidden)
│   │                               Tutorial   (empty for now)
│   └─ T.7 Working on             starred ticket(s), right side; hidden in focus mode (P11)
│                                 one → ★ KEY title ☑ 2/5 [→ next column] · click opens it on the board
│                                 several → stacked card with +N; click expands: per ticket [→ next] [☆] [Copy prefix] [→ Claude] [Open]
│
├─ L   Launcher rail (56px, left)
│   └─ 0 Board, 1 Library (with the Map), 2 Browser, 3 Reader, 4 Notes, 5 Code, 6 Write, 7 Bibliography, 8 Outputs,
│      9 Claude, - Calendar (Alt+0…9, Alt+-), by default. A pane's number is its place in the rail, the same everywhere:
│      rail, pane header, side columns, fill the rest, Alt notch (FM.4)
│      Settings › Look › Rail (T.6): drag to reorder (keys follow), eye to hide (out of the rail and side columns, no key;
│      the palette still opens it), live preview of the rail, [Reset]; per computer
│      click → open in focus · shift+click → open beside (halves) · badge → e.g. 3 new from phone
│      [</>] at the very bottom → DV (red badge = new errors)
│
├─ ST  Stage
│   ├─ ST.1 Focus area    takes all width the side columns don't; one layout: single, split or cutout (ST.4)
│   ├─ ST.2 Left column   240px
│   ├─ ST.3 Right column  240px
│   └─ side-column rules
│      no perspective: panes simply get smaller with distance from focus
│      stacked vertically, never full height:
│        most recent = tall live preview · older = short live preview · oldest = one-line chips, then "+N more"
│      nothing overlaps, nothing hides behind anything
│      side panes stay live: scroll, click, drop clips onto them (D33: what each card offers, below)
│      click a side pane (its header or empty space) → swaps into focus · a row in it does its own thing
│      drag into focus → layout tiles to drop into (ST.4)
│      Ctrl+Tab / Ctrl+⇧+Tab → cycle panes through focus · [Pin] keeps a slot at the top of its column
│      narrow screen (<1600px) → columns shrink to chip stacks
```

**D33 · Live side cards** (a card's rows act without swapping it into focus first; the header swaps it in):
```
Reader      the page you were on (a picture, taken when it left the focus area), title, how far through; your
            highlights in it (click: open the paper at that passage, lit up); your recent papers (click: open)
Library     List: your papers, most recently opened first (click: open) · Web: Around (P1.7) or the papers as chips
Notes       the open note's first lines; your other notes, newest first (click: open it)
Board       Doing, then To do (click: the ticket on the board)
Calendar    a box to add in words ("lunch fri 1pm", Enter: added there and then); what's coming up (click: show it)
Claude      Claude Code's terminal as it is now (live); a box to send it something (Enter; starts claude if needed)
Bibliography  keys, most recently opened first (click: copy \cite{key})
Outputs     your outputs (click: open it; a deck in its editor)
Browser     the page's last picture; your tabs (click: show it)
Code        the open file, to read (scroll)
Write       Overleaf's last picture
```

**PH · Pane header** (same everywhere):
```
[icon] Title · source chip (path / domain) or P4.9 "from" chip   [Add to map] [Cite] [Layout ▾] [Pin] [⋯] [×]
```

### IC · Icons and words

The default interface uses icons, with few words (`src/renderer/src/components/icons.tsx`; review sheet
`design/icons/review.html`). Every icon button has a tooltip with its name and key, shown
quickly on hover (a styled tip after ~0.3 s, at once when moving along a toolbar; the rail's to its right). **Settings › Look › Button
labels** switches between *Icons* (default) and *Icons and words*, which puts the words back beside the icons (rail
names, top-bar search placeholder, Capture keys, device names, pane and toolbar buttons).

- Each pane has a line icon on a 24-unit grid and a more detailed 48-unit drawing for roomy places (ST.4 Fill the
  rest tiles): Library graph, Browser computer, Reader page, Notes notepad, Code `</>`, Write Overleaf mark,
  Claude mark, Bibliography bookshelf, Outputs easel, Board kanban. Line icons use `currentColor`; the Claude
  and Overleaf marks keep their own colours.
- Words stay where they carry meaning an icon can't: titles, the Reader status (Unread · Reading · Read · Key), Save /
  Read PDF / Get PDF, the duplicates *Review* banner, menus, empty states, side-panel tabs.

### LK · Web links in text

A web link in mille-X text (ticket descriptions, note previews) opens in mille-X's Browser when clicked. Resting the
pointer on it (~0.35 s) shows a small menu: [Open in mille-X] [Open in default browser] [Copy link] and the full
address (`src/renderer/src/components/LinkOut.tsx`). Links to files still open with their app.

### SH · Clipboard history (Ctrl+⇧+V)

Replaces the shelf bar (5 Dec 2026): nothing stays on screen; the stage gets the 62 px back.

```
SH  Ctrl+⇧+V anywhere (a note, the Claude terminal, Overleaf, a web page) → a popover at the cursor
├─ SH.1 Popover     your last copies in mille-X (Settings › Research › Clipboard, 30) + anything pinned, newest first
├─ SH.2 Rows        number · type · text · where it came from (paper + page, note, file) · when
│   1–9 / Enter paste it as plain text into what had focus (embedded pages too) · ↑↓ move · drag a row into a pane
│   hover → its source glows (O4) · Del removes
├─ SH.3 Pin         never ages out · Ctrl+P in the popover · Ctrl+⇧+C (or the Reader's copy-and-pin button: the copy
│                   icon with a pushpin) copies the selection and pins it; that's all it adds to Ctrl+C
└─ SH.4 Filter      just type
```
Every Ctrl+C inside mille-X's own panes goes into the history with its source; copies in other apps are never caught
(Q7). Embedded pages (Browser, claude.ai) keep their own Ctrl+C; their [Clip] buttons pin to the history. The phone
and iPad see the same history (DS.5). A copy from the Reader (Ctrl+C, Ctrl+⇧+C or [Pin]) pasted into a note becomes
a reference card (P5.11, P5.13).

### RC · Right-click menus and Recently deleted (D32)
Right-click does something only where it matters, with as few choices as possible (one small menu at the pointer):
```
Board ticket card      Copy (Ctrl+C: the key, which pastes into a note as the ticket's card) · Delete
  ticket view          one Copy button (was a menu of five formats)
Calendar event         Copy · Delete (every repeat, for a repeating one)
  a ticket's date      Copy MX-12 · Remove the deadline / reminder
Library row, Web node  Copy (pastes in a note as its card, P5.18) · Rename (F2, P2.7) · Delete (the Web's own menu keeps Open, Around, status)
Notes list row         Copy ([[link]] to it) · Duplicate ("… (copy)") · Open beside (as Shift+click) · Delete
```
- **Copied things paste into a note as chips that look different at a glance:** a paper (blue, "Vlachas 2020 · p. 7"),
  a ticket (type icon, key, title, status lozenge; on a line of its own, a card), a calendar event (a date tab in the
  event type's colour, "7 DEC", then its time and title; the markdown is `[Title · Mon 7 Dec, 14:00](event:<id>#<day>)`).
  Click: a card · Ctrl+click: go there (an event: the calendar on that day, highlighted). A deleted event's chip is
  struck through.
- **Every delete says so:** a toast "Deleted “…”" with **Recently deleted** at its end, which opens where it went.
  Nothing is gone straight away: notes (P5.1) and outputs (P10) have their own lists; tickets (this project's), calendar
  events and papers share the **Recently deleted** panel (Tickets · Events · Papers; palette "Recently deleted",
  leader `o d`): Restore (then Show) or Delete forever; kept 30 days. A deleted paper leaves every project it was in, with
  its PDF and annotations; restoring puts all of it back.

### ST.4 · Layouts, split screen and cutouts

```
ST.4
├─ presets   Single · Halves · Thirds · 2×2 · Big + stack · Cutout corner (keys 1–6; uneven splits = halves + divider;
│            old 2/3 + 1/3 and cutout-strip layouts open as halves)
├─ ways in
│   main way: drag a pane (header, side card, launcher) → the focus area shows the six layouts as tiles, each with
│   its own drop rectangles; hover previews where every pane lands, drop to apply. Other panes keep their order
│   and fill the remaining rectangles; extras go to the right column. A cutout spot over a web page / terminal
│   shows a red no-sign and can't be dropped on (D5). Esc cancels; drop on a side column to park the pane
│   PH [Layout ▾] or Ctrl+Alt+L → layout page (six presets + saved layouts)
│   shift+click in L or a side column → open beside the focus (halves)
│   Ctrl+Alt+← → ↑ ↓ → snap focused pane
├─ fill the rest  after a snap, the empty zone lists side-column panes, recent items and [New pane]; each pane's own
│                 number (0–9, as in the rail) picks it
├─ dividers       drag to resize; double-click → even split
├─ cutout         small pane docks in a corner or along an edge of a big pane; the big pane lays out around it
│                 (text reflows, map nodes avoid it, toolbars shorten); clicking the big pane never hides it
│                 Ctrl+Alt+C docks / cycles corners · [Pop out]
│                 native panes only (Map, Reader, Notes, Library, Bibliography, Outputs);
│                 over Browser / Overleaf / VS Code / terminal it becomes an ordinary split
└─ saved layouts  name the arrangement (incl. cutouts, dividers, focus mode) → Ctrl+1…9; Ctrl+Alt+S saves
                  e.g. Reading (Reader | Notes), Coding (Code | Claude), Writing (Overleaf | Bib + Note cutout)
```

### ST.5 · Copies of a pane

```
ST.5
├─ which      every pane can have several copies except Map, Library, Bibliography and Board (one each)
├─ ids        the first copy is the type ('reader'); more are 'reader#2', 'reader#3'… shown as "Reader 2" (a small
│             number next to the pane key in the header, and in side cards)
├─ make one   ⋯ › New Reader beside · Alt+N (copy of the pane in focus, same paper / note / file, beside it)
│             palette: "New Reader", "New Notes", … · Shift+double-click or middle-click a Library item, or
│             Shift+click the Library [Open] button / a note in the Notes list → opens in a new copy beside
├─ reuse      opening a paper / note / link and every command addressed to a type go to the copy in focus, else
│             the one used last, else the first ("reuse, opt into new")
├─ own state  each copy has its own paper, note, file, tab, Claude terminal and claude.ai / Overleaf / VS Code view
├─ Browser    copies share one set of tabs; each shows its own tab (a new copy starts on the start page). A tab can
│             only show in one place: picking a tab another visible copy shows offers "Show it here instead"
├─ closing    × closes an extra copy for good; the first copy of each type always stays in a side column
└─ kept       extra copies and their state survive restarts with the layout (localStorage millex.copies)
```

### ST.6 · Windows on other monitors

```
ST.6
├─ window     an extra window is its own workspace: focus area with the six layouts, dividers and drag-and-drop;
│             a slim bar (window N · Layout ▾ · All back to main window). Side columns, rail and top bar stay
│             in the main window
├─ undock     drag a pane (header or side card) out of mille-X → a new window opens where you dropped it
│             or drop it on "⧉ New window" at the bottom of the layout picker → opens on your other screen
│             or ⋯ › Move to a new window · Alt+W · ⋯ › Move to window N
├─ between    drag a pane from one window into another's focus area: the picker appears there; drop into a layout
├─ in main    panes in other windows are listed at the bottom of the right column ("In other windows", ⧉ N);
│             click → that window comes forward with the pane active. Opening a paper / note in a copy that's in
│             another window changes it there
├─ back       ⋯ › Back to main window · × on a first copy · All back to main window · closing the window: its
│             panes return to the main window's right column, state kept. An emptied window closes itself
├─ follow     web pages move with their pane (no reload); terminals reattach with their output
└─ kept       quitting keeps the extra windows: they reopen where they were, with their layout and panes
              (userData\windows.json). Saved layouts (Ctrl+1…9) apply to the main window
```

### TG · Tab groups (Browser, Reader, Notes)

```
TG
├─ TG.1 Group row   one chip per group: name · count · colour; click shows that group
├─ TG.2 Tab row     active group's tabs only, wide enough to read
├─ TG.3 Group by    {Trail | Type | Site | Manual}, default Trail
├─ TG.4 [Tree]      side list of all tabs as an opened-from tree
└─ rules            >6 tabs in a group → oldest fold into "+N"; closing a group keeps its items in the library
```

### FM · Focus mode

```
FM  F11 (leader f)
├─ hides     rail, side columns; top bar collapses to a 6px edge (returns on hover at top)
├─ FM.5      each pane's header (and the Browser's group and tab rows; its address bar stays) folds away; a thin
│            strip at the pane's top brings it back while the mouse is up there (it folds again once the mouse
│            moves down the pane or leaves it; not while one of its menus is open)
├─ FM.1      pill for 3s: layout name · "F11 to exit"
├─ FM.2      split dividers stay; Ctrl+⇧+← → moves between zones
├─ FM.3      24px bottom strip: hidden panes; Ctrl+Tab and Ctrl+⇧+V (clipboard history) still work
├─ FM.4      hold Alt (~¼ s): a notch slides in from the left edge (black, a phone's notch on its side) with
│            each pane's key and icon, in rail order, the active one lit; click (shift+click: beside) or press
│            Alt+key; drag a pane out of it into the drop picker (ST.4) or onto another window (ST.6), as from the
│            rail; it slides back out when Alt is let go (a quick Alt+key doesn't flash it) and during a drag;
│            always on top: a web page under it steps aside, and a snapshot taken as Alt went down shows instead
└─ remembered per saved layout
```

### K · Keyboard first

```
K.1 Direct shortcuts (full list in O5; Mac swaps Ctrl for ⌘)
├─ panes     Alt+0…9 open pane · Alt+⇧+0…9 open beside · Ctrl+Tab / Ctrl+⇧+Tab cycle · Ctrl+⇧+← → move between zones
│            Ctrl+W send to side column · Ctrl+⇧+T reopen
├─ layout    Ctrl+Alt+arrows snap · Ctrl+Alt+L picker · Ctrl+Alt+C cutout · Ctrl+1…9 saved · Ctrl+Alt+S save · F11
├─ capture   Ctrl+⇧+Space quick capture (global, any app) · Ctrl+S save to library · Ctrl+⇧+C copy and pin
│            Ctrl+⇧+V clipboard history (1–9 paste) · Ctrl+I send to iPad
├─ research  Ctrl+K palette · Ctrl+O switch paper (P4.8) · Ctrl+← → (or Ctrl+[ ]) back / forward · Ctrl+M add to map · Ctrl+. copy \cite{key} · F2 rename (P2.7)
│            Ctrl+N note · Ctrl+⇧+N note on current item · Ctrl+T new tab · Ctrl+⇧+G next tab group
├─ claude    Ctrl+⇧+H hand over context · Ctrl+⇧+R catch reply
├─ dev       Ctrl+⇧+D developer panel · Ctrl+Alt+R report this now
└─ Library/Reader when not typing: L list · J journeys · W web · A around · E everything · H highlight · N note
             R references · S status · J/K page · video: J/K/L back/pause/forward
K.2 Leader   Ctrl+Space then: f focus · l layout… (h halves, t thirds, q 2×2, c cutout, s save) · p pane… ·
             c capture · s clipboard… (v history, p pin) · t journey… (b back, f forward, t journeys, m around) · g groups… · k Claude… (h, r) · r reader… (s switch paper) · ? help
K.3 Discoverability  O5 cheat sheet (Ctrl+/, searchable, [Edit keymap]) · every tooltip and palette row shows its key
                     O7 learning hints: used the mouse for something with a key → "Next time: Ctrl+S" [Hide for this]
K.4 Keymap   keymap.json, editable in-app or in VS Code; optional Vim keys in Map, Reader, Notes
```

## 5. Global overlays

```
O1  Command palette  Ctrl+K or T.2
    one box: items, notes, clips, code files, map nodes, commands; grouped {Items|Notes|Clips|Code|Commands}
    scope {This project | All projects}; Enter → focus; Shift+Enter → beside; rows show their shortcut
O2  Quick capture  Ctrl+Shift+Space from anywhere, even other apps
    field: URL / DOI / arXiv id / text / dropped file → detected type {Paper|Web page|Video|Local PDF|Repo|Snippet}
    metadata preview · "Opened from" (defaults to current focus item) [change ▾] [none] · tags · one-line note
    [Save] [Save & open  Ctrl+Enter]
O9  New ticket  Ctrl+Alt+N from anywhere (also other apps: then the copied text is quoted) · leader b n ·
    [→▦ Ticket] on a Reader selection (P4.2)
    selected text arrives as a quote, with a reference to its source: Reader → paper + page · Browser → page or
    library item · Code → file:line · Notes → note · else the current item
    nothing selected → an empty ticket: where you were is not added (a ticket is often about something else); the
    [🔗] button by the title adds it (Add context: <where>) · the clipboard is only used from another app
    Enter adds the ticket wherever you are in it (a field, a type or toggle just clicked), except in the
    description, where it starts a new line (Ctrl+Enter adds from there too). Same in O2 Quick capture and P12.4
    title (the only thing to type) · description · references (×) · {Backlog | To do | Doing} · {Task | Bug | Idea}
    · ★ Working on it · labels · [Add ↵] [Add & star Ctrl ↵]
    also from: O2 [→ Ticket] · drag a clipboard-history row onto the board · Ctrl+V on the board · phone D2.4
    draft: Esc / [Close · keep draft] / clicking outside keeps what you wrote as the one draft (per project); the
    next New ticket opens it with [Clear draft] (and [Use the new selection instead] when it came with a new quote)
O3  (removed 5 Dec 2026: the trail panel; what you followed is in Journeys, P1.8; back / forward are T.3)
O4  Provenance highlight  hover a clipboard-history row or a note citation
    source pane glows, passage outlined if open, map node pulses; click to jump
O5  Cheat sheet  Ctrl+/   ·   O6 Leader menu  Ctrl+Space   ·   O7 Learning hints   ·   O8 Keymap settings
```

## 6. Panes

### P1 · Web (the Library's graph view; called Map until 6 Dec 2026)
The Web is not a pane of its own: it is the **Web** view of the Library (P2), next to List and Journeys (Library keys
`L` `J` `W`, leader `p w`). Layouts saved with a Map pane show the Library there. It's where you look around: see where
you need more references, find papers you've read or saved for later, and decide what to do with them. Every line on it has a reason: a
PDF's reference list (*cites*), something you followed (*followed*, with why), or a link you drew; never a guess.
```
P1
├─ P1.1 View        Library {List | Journeys | Web}
├─ P1.2 Web views   {Around | Everything} (A / E)
│   Everything  one graph of the whole project (like BibWeb), no sections: every item is a node, its kind shown by
│               its icon (paper · video · web page · code · note · Missing), its status by the dot (hollow = unread,
│               saved for later), bigger when more of your papers cite it; lines: cites (grey arrow, from a
│               reference list) · you followed (amber) · your links (purple) · notes (blue, if shown): to what a
│               note links (@key and quotes' papers, web pages by address, [[notes]]) and, thicker, a page to its
│               sub-notes (P5.1)
│   layout      a force layout that starts where it last settled (map.json `web.at`), so things stay where you
│               remember them; a node you drag stays where you drop it (a pin, `web.pins`; right-click › let the
│               layout place it); [Re-arrange] forgets both
│   dragging    moves only what it comes too close to: nodes nearer than 14 px (as boxes) are pushed aside, the
│               rest stay where they are (no pull along links, to the centre or from afar while dragging or after
│               the drop; the full layout only runs again when something is added or a pin taken away)
│   zoom        wheel (or pinch) zooms around the cursor, 0.15–3×; drag the background to pan; double-click the
│               background zooms in; [+] [−] [◎ show everything]; labels stay readable: full, then short
│               (author year), then just the icon as you zoom out; hover or select brings a label back
│   hover       lights up the node and its neighbours, dims the rest
│   click       the details panel (P1.2): kind, title, authors, status (set it here), abstract, [Read] [Around],
│               and what it cites / is cited by / you followed / your links (click one to go to it)
│               a note: its text as the Notes preview shows it (maths, pictures, quotes), what it's part of, its
│               sub-notes and its links;
│               [Open] puts it in Notes beside the Web (the panel closes so it isn't covered)
│   Ctrl+click or double-click  open it · right-click  open, Around, rename (P2.7), status, let the layout place it
│   link        drag the knob on a node's right edge to another node: your own link (click it to remove)
│   find        the search box dims everything that doesn't match; Enter goes to the first match
├─ P1.3 Filter      kinds (notes off by default), status (e.g. only Unread)
├─ 💡 Suggestions   hide / show the Missing papers, in Around and Everything alike (remembered on this computer; D32)
├─ P1.4 [Re-arrange]
├─ P1.5 Missing     dashed nodes: references cited by ≥ 2 of your papers (Settings › Windows › Library), not in the
│                   library, joined to every paper that cites them · [Fetch and add] by arXiv id / DOI (linked as
│                   cited); when it has neither, or the fetch fails, Google Scholar opens in the Browser with the
│                   reference already searched · [Not interested] hides it. Also (P5.18) web pages your notes
│                   link to that you haven't saved, joined to those notes: [Add to library] [Open] [Not interested]
├─ P1.6 Zoom controls
├─ P1.7 Around      one paper (the one you're reading, or one picked from the toolbar) and what's next to it:
│   left   what it cites that you have, then what's Missing
│   right  your papers that cite it, then your own links
│   above  what you followed to get here · below  what you followed from it (with the reason on the line)
│   click a paper → Around it · double-click → open · empty state says why it's empty
│   side column  a Library card in Map view shows Around the paper you're on, live: click a paper to open it, + adds
│                a Missing one (D3: side panes are live)
│   reference lists are read from the project's PDFs in the background, one at a time, cached on this computer
├─ P1.8 Journeys    (the List's neighbour; replaced Tree and the trail panel O3)
│   by day ("Today", "Yesterday", "Friday 4 Dec"), split into sessions wherever you were away from mille-X for
│   Settings › Research › Journeys (45 min; reading counts as being there: a focused window and no idle)
│   each session: start – end · how many · [✎] name it (kept as a thread in map.json)
│   a tree of what you opened: something you opened yourself is a root; what you followed from it hangs under it
│   with the reason (`ref [31] · p. 7`, `link · p. 21`, `search “…”`, `quoted · p. 3`, `linked by you`);
│   followed from an earlier session → "from X, earlier" · hover a step: [unlink] removes that link · click opens
└─ node: click → details · double-click → open · right-click → link, group, mark key, cite, send to iPad,
   open code · drop a clip on a node → attach
```
List = the Library table (sort by *Opened from* to indent by depth). Status colours: unread grey, reading blue, read
green, key amber.

### P2 · Library
```
P2
├─ P1.1 Views       {List | Journeys | Web}: the table, what you followed by session (P1.8), the graph (P1)
├─ P2.1 [+ Add ▾]   paste URL / DOI / arXiv · add local file · import .bib/RIS · watch folder
├─ P2.2 Filters     type, status, from phone, with PDF, link only, Duplicates (shown when there are any)
├─ P2.3 Table       ● status · Title · Authors · Year · Last opened · Type · Has (PDF · link domain) · Opened from · Key
│                   sorted by Last opened (newest first) unless a header is clicked; drag a header's right border
│                   to resize (double-click: default width)
├─ P2.4 Drawer      metadata (editable) · Read as: Link [Open online] / PDF [Read] [Get PDF] [Attach…]
│                   · citation key · identifiers · [Open] [Show in folder] [\cite]
├─ P2.5 Duplicates  banner "N possible duplicates" [Review] → pairs: Keep · Merge in · why
│                   [Merge] [Keep the other] [Not the same] · [Merge all]; two ticked rows → [Merge into one]
├─ P2.6 New paper   [+ Add ▾] › New paper to write on: [Blank] [Lined] [Squared] → an A4 PDF of 5 pages in papers\
│                   ("Lined paper · 14 Dec, 15:38"), marked Reading, opened in the Reader: ink and highlights as on any
│                   PDF; on the iPad's reading list (pages added there, D1.3). iPad: sidebar › [Add iPad note]
├─ P2.7 Rename      a box over the title: right-click a row (or a Web node) › Rename · the Reader's title (P4.8):
│                   double-click or right-click · F2 for the one you're on (selected row, open paper). Enter or
│                   clicking away keeps it, Esc doesn't. Only the title changes; the citation key stays
├─ bulk             tag, status, merge, add/remove from project
└─ download catch   (P3.4) PDF of a page you saved: [Save as this item's PDF] [Add as a new item];
                    otherwise [Move to papers & add]
```
**P2.3 columns:** *Last opened* reads like the board's dates, for the past: `Today 14:02`, `Yesterday`, `Mon` (this
past week), `12 Nov`, `12 Nov 2025` (another year); the full time on hover; never-opened items show `—` and sort
last. Opening an item anywhere (Library, palette, Journeys, references, the Reader's switcher P4.8) stamps it. Column
widths are remembered per computer; Title fills the rest until you drag it.

Scope per PR.3. **One work, one item (P2.5):** a paper (book, page…) is a link, a PDF, or both. Link for light
reading in the Browser; PDF for offline reading and highlights. Both is one item: Open reads the PDF, *Open online*
the link.

### P3 · Browser
```
P3
├─ P3.1 Tabs      TG; each tab remembers what it was followed from, and the search it came through
├─ P3.2 Address bar + ← → ↻ · zoom: Ctrl+= / Ctrl+- / Ctrl+0, Ctrl+wheel (Chrome's steps, 33–300%); each site keeps
│                  its zoom on this computer; the bar shows it when not 100% [125%] (click: 100%)
├─ P3.3 mille-X bar  status chip {In library | Paper detected (arXiv/DOI) | Video detected | Repository detected |
│                    Not saved} · [Save] Ctrl+S · [Clip selection] Ctrl+⇧+C · [Highlight]
│                    P4.9 row: "← X · link" (a page followed from item X) or "← search “…”" (a result of a search):
│                    what Save will link it to · × saves it unlinked. An address you type, or a new tab, starts unlinked
├─ P3.4 Download catch (as P2)
├─ P3.5 Video mode (YouTube)
│   player + transcript (follows playback) · [Clip moment] → pinned clipboard-history row with timestamped link (&t=…s) + lines
│   [Note at time] N → note anchored to the time; clicking seeks · clips/chapters as marks on the progress bar
│   J/K/L, speed · cite as web/video entry (channel, year, title, URL)
└─ P3.6 Keep the centre: when a page changes size for any reason (zoom, window, layout, split, focus mode) the
                  point in the middle of what you were reading stays in the middle
```
Persistent browser profile keeps sign-ins (university SSO, Overleaf, LinkedIn) so paywalled PDFs download normally.

### P4 · Reader
```
P4
├─ P4.8 Switcher  the title in the header is a button [Lam 2023 · GraphCast ▾] → searchable list of this
│                 project's PDFs, most recently opened first (Ctrl+O from anywhere); double-click or right-click
│                 it to rename the paper (P2.7, F2)
├─ P4.1 Toolbar   [Highlight ▾ colours] [Note] [Ink] [Find] [Zoom] [Send to iPad] [Open externally]
├─ P4.2 Page view continuous scroll; highlights inline; citation hover [n] → preview card [Open in new tab] [Save]
│                 (only while the pointer rests on the [n] itself, ~0.25 s; closes ~0.3 s after leaving; ≤ 4 refs)
├─ P4.3 Left strip pages · outline (chapters: the PDF's bookmarks at every level, or the headings found in its
│                 text) · your highlights; a chapter opens with its heading near the top
├─ P4.4 Status    {Unread | Reading | Read | Key} + progress (p.3 / 9)
├─ P4.5 References panel  parsed references; [In library ✓] or [Open] [Save]; Open sets opened-from
├─ P4.6 Side notes notes for this item; new note anchored to selection; iPad ink appears here live
├─ P4.9 "from" chip  in the header when the paper was followed from another: "← Vlachas 2020 · ref [31] · p. 7"
│                   (replaces the path chip); click → that paper at that page · × removes the link (the opens stay).
│                   Following a citation (hover card or References) records the reference and the page it was on
├─ P4.7 Spring      [spring] / B: a point to come back to; B again springs back (and back again) · Shift+B removes
└─ D1.7 [On iPad]   [toipad] / I: the iPad opens this paper at the same page and height (see D1.7); hold it
                    (or Shift+I) for a live follow (D1.8)
```
**P4.8 switcher:** Ctrl+O (or the title) opens a list of this project's PDFs, always ordered by last opened, each
with authors, year, page and when you last opened it; the open one is marked. Type to filter (title, authors, key,
year, tags); ↑ ↓ move, Enter opens it in this Reader, Shift+Enter (or Shift+click, middle-click) in a new copy
beside, Esc closes. With nothing typed the paper you had open before is preselected, so Ctrl+O Enter flips between
the last two. Ctrl+O opens the Reader first if it isn't in focus.

**P4.1 find:** Ctrl+F (or the magnifier) opens a find bar in the toolbar: it searches the whole PDF as you type
(ignoring case, across line ends), marks every match and the current one more strongly, and shows `3 / 17`. Enter /
Shift+Enter (or ˄ ˅, or F3 / Shift+F3) step through them, wrapping at the ends; the view scrolls only when the
match is off screen. Esc closes it and clears the marks.

**P4.2 page scrubber:** a handle on the right edge of the pages (also on the iPad, D1.3) shows while you scroll and
when the mouse is at the edge. Drag it to run through the whole paper: a bubble beside it shows `p. 42 / 81` and the
chapter you're in. Chapters are marked on the track (sections fainter); let go near a mark and it settles on that
chapter's heading. Only the handle can be taken, and only while it shows: a click or touch on the track does
nothing (a hand resting on the iPad's edge must not move the paper).

**P4.7 spring:** B (or the spring button) plants a spring where you are reading: a dashed line across the page with a
spring tag in the margin, and the button shows its page. Scroll or search anywhere; while the spring is off screen a
chip at the top or bottom edge points to it (`↑ p.4 B ×`). B (or the chip) springs you back to exactly the same view,
with a brief flash where you land, and the spring moves to where you just were, so B bounces between the two places.
Shift+B, Shift+click on the button or × on the chip removes it. One spring per paper, kept for the session.
On the iPad (D1.3) the same spring is a button in the Reader's top bar: tap to set it or spring back (and back again),
the chip at the edge springs back too, hold the button (or × on the chip) to remove it; kept per paper on the iPad.

**P4.4 resume:** the Reader remembers where you were in each paper: the page at the top of the view and how far down
it. It saves this 0.8 s after you stop scrolling, and straight away when you switch paper or close the window. The
item's `resume: { page, at }` is used to scroll back there when the paper is reopened, at any zoom or pane width.
Resizing never moves you either: showing or hiding the side panel, dragging a divider, changing layout, zooming or
resizing the window keeps the same spot at the top of the view.

**P4.2 selection menu:** selecting text (a drag, or a double/triple click) opens a small menu where the selection
ends: highlight colours, [→▦ Ticket] (a new ticket quoting it, with the paper and page: O9; Ctrl+Alt+N does the same)
and copy-and-pin (SH.3; the copy icon with a pushpin). There's no [Note]: copy the passage and paste it into a note,
where it becomes a reference card (P5.13). It stays with its text: it moves as the Reader scrolls and hides while that
text is scrolled out of view. A plain click never moves it; clicking away, Esc, or a resize closes it.

**P4.1 zoom:** − / + in the toolbar, or Ctrl + wheel, Cmd + wheel (macOS) or a touchpad pinch (Windows and macOS)
over the pages: zooms around the pointer, so the point under it stays put (one wheel notch ≈ 20%; a pinch follows the
fingers). Pages go up to 4× their printed size. While zooming the pages stretch at once and are redrawn sharply a moment
after you stop; only pages near the view are drawn.

**P4.2 highlights:** drawn as one soft block per line (split only at a column gutter), at low opacity. Every block
has the height of the text and sits centred on its line; pieces of equations (sub/superscripts, tall brackets) are
folded into their line, so maths-heavy selections still give smooth, even bands. Click a
highlight for its menu: groups (`Important`, `??`, or type a new one; a highlight can be in several), colour, remove.
Right-click still removes. Grouped highlights show small coloured dots beside the line, with names on hover. The
"Yours" strip (P4.3) filters by group, and groups show as chips there, in the Notes panel and in Claude's CONTEXT.md.
Groups are stored on each highlight in the sidecar file (`groups: [...]`).

P4.5 and P4.6 share one right-hand panel. Hide or show it with the toolbar ◨ button, the panel's ×, or `P`; `R`, `N`
and [Note] reopen it on that tab. Whether it's hidden is remembered across restarts.
Also opens web snapshots, markdown, text, and saved videos (P3.5). Annotations in sidecar files
(`.millex/annotations/` per project or alongside the pool), flatten on export (Q4).

### P5 · Notes
```
P5
├─ P5.1 List     {Item | Thread | Free | Ink | Daily}
│   toolbar     [new note] [daily] [add file ▾ (P5.16)] [new folder] … [Sort by ▾]  above the filter
│   corner      ☰ in the pane's top-left corner shows / hides the list (Ctrl+Shift+L); it stays in that place either
│               way and is faint until pointed at
│   edge        drag the list's right edge to make it wider or narrower (remembered; double-click: back to 210 px);
│               let go thinner than 120 px and it hides. Hidden, the edge waits at the pane's left side: drag it out
│   rename      right-click a note › Rename: its title (first line) changes, and [[links]] to it in the other notes
│               follow; the file keeps its name
│   filter      [Filter …] [notes only] [types ▾: Notes · Code · CSV · Images] (P5.16; kept)
│   folders     real folders in notes\ (nested; fold/unfold, persisted); right-click › New note here · New folder here ·
│               Rename · Delete (its notes → Recently deleted, restored back into the folder). New note / folder go
│               into the folder last clicked (or the open note's); click the empty list → the top level
│   sub-notes   a note can hold notes, as a wiki page does: its sub-notes are in the folder of its name beside it
│               (plan.md + plan\), shown under it (fold ▾, "n sub-notes"), that folder not listed on its own (a
│               folder with no note of its name stays a plain folder). Right-click a note › New sub-note; drag a note
│               onto the middle of another: it becomes its sub-note (the edges: beside it). Moving a page takes its
│               sub-notes; deleting one leaves them (their folder, now plain). In the Web: page → sub-note lines
│   Sort by ▾   Name · Date created · Last edited (default) · Custom; Reverse order (not for Custom). Folders first,
│               except in Custom. Custom: drag notes and folders to reorder (notes\.order.json, per folder); in any
│               order, drag onto a folder to move into it, onto the empty list to move to the top
├─ P5.2 Editor   markdown + LaTeX maths, preview toggle, code blocks, images · preview: double-click edits there
│                (below the text: at its end)
│                [[ link item/note · @ cite (autocomplete from library → citation key) · drop clip → embed + backlink
├─ P5.3 Backlinks what links here; map location
├─ P5.4 Ink page  iPad pages (D1.3), searchable once handwriting OCR exists
├─ P5.5 [Export ▾] Copy as markdown · PDF → Outputs: the note as the preview draws it (cards, chips, tables, live
│                tables as they are now, pictures, maths), light theme, A4 · Markdown (.md) → Outputs: plain markdown
│                anyone can edit (*bold* → **bold**, citations → (Author 2020, p. 7) + References, ticket / note /
│                event chips → text, live tables → their rows, table settings dropped, LaTeX macros written out),
│                pictures copied into <name>-images\ beside it. Neither says "Made with mille-X"
├─ P5.6 LaTeX macros (Settings › Windows › Notes, or ⋯ › LaTeX macros…): global + per project
├─ P5.7 Image → LaTeX (toolbar ▣→∑, Ctrl+Alt+T, \imglatex): picture of maths → editable LaTeX + preview
│   └─ P5.7.1 Keep writing: while it reads, the panel shrinks into a chip at the cursor; the maths replaces it when done
├─ P5.8 Picture layout: resize (corner handle, Ctrl+Alt+= / -), side by side (drag the grip, Ctrl+Alt+J)
│   ├─ a click on a picture picks it (outlined; a hand over pictures): Delete / Backspace takes it out, Esc lets go
│   └─ caption: a picture on a line of only pictures shows its alt text under it as "Figure n. …" (pandoc's figure
│      caption, numbered down the note like tables; maths and links work in it). Hover › caption button adds one; click
│      a caption to change it (Enter / leave keeps, Esc doesn't, empty removes). Alt text that's only a stand-in
│      ("image", the file's own name) isn't a caption. Preview shows them the same way.
├─ P5.9 Links: [name](url) shown as the name; link box (toolbar 🔗, Ctrl+Alt+K, right-click › Link); paste URL on text
├─ P5.11 Quotes    Ctrl+V of a passage copied (Ctrl+C, every time; Ctrl+⇧+C also pins it) from a paper's pages → a reference
│                  card, `> passage [@key, p. 7]` on its own line (PDF line breaks and hyphens joined); the citation
│                  counts for the bibliography and backlinks. Plain text via Ctrl+⇧+V (the history) · off in Settings ›
│                  Research · or drag it: select a passage, press on it and drag it onto a note → its reference card,
│                  under the line you drop it on (a line shows where; Esc cancels; a click on it still just clears it)
├─ P5.13 Reference cards and links (what a pasted passage can be; switch any time, the text stays plain markdown)
│   card        the quote with its paper's chip (P5.12); hover → top right [🔗 Just link] [⛓ Remove context]
│   just link   `[passage](cite:key#page=7)`: the passage as a link, in the reference colour (lavender, not link
│               blue); hover → its paper's chip, [❝ Reference card] [⛓ Remove context]
│   remove context  just the passage, as if pasted without its source
│   go there    Ctrl+click the card (anywhere on it), its chip or the link, or [Read at p. 7] on the chip's card → the
│               Reader opens the paper, finds the passage on that page (letters and digits only, so line breaks and
│               hyphens don't matter; any page if it isn't there), scrolls to it and lights it up for 3 s. In the
│               preview a plain click on the link does the same
├─ P5.12 Smart chips (Confluence / Jira style; in notes, their preview and ticket descriptions)
│   quotes      `> …` lines show as a block with a bar; the `>` comes back on the line you're editing (not in a
│               reference card: its `>` never shows, P5.14)
│   citations   `[@key, p. 7]` / `@key` → the paper's chip: kind icon · "Vlachas 2020" · p. 7 (dashed red if it
│               isn't in the library)
│   tickets     a ticket is a link, [MX-12](ticket:MX-12), so typing a key (VM-1) never makes one; inside a line →
│               its chip: type icon · key (struck through when done) · title · status lozenge (BACKLOG / TO DO grey,
│               DOING blue, DONE green). Notes from before: palette › "Notes: turn old ticket keys … into ticket cards
│               and chips" (this note, tickets that exist, not in code; one Ctrl+Z)
│   click       a card: the paper (kind, status, title, authors, abstract; [Read at p. 7] [Around] [\cite]) or the
│               ticket (status, labels, due, description, checklist progress; [Open on the board] [Copy key])
│   Ctrl+click  go there: the paper at that page, the ticket on the board
│   paste       a passage from the Reader → reference card (P5.11, P5.13); a ticket copied on the board (Ctrl+C with
│               a ticket selected, Copy in its view or its right-click menu) or from a ticket card → its link on a
│               line of its own, i.e. its card. In a ticket's description and New ticket, its link (a chip). Anywhere
│               else it pastes as the key. The text stays plain markdown
│   ticket card a ticket's link alone on a line → a card: type icon · key · status · ★ · title · labels · due ·
│               checklist progress (editor and preview; always the card, never the key: P5.14).
│               Click: the card above · Ctrl+click: the board · right-click: [Copy] [Delete] (out of the note, not
│               off the board) · drag a card from the board into a note → a copy of it there, as a card · drag a
│               card up or down the note in the editor (not the reading view) → a line shows where it goes; release
│               moves its line there (one undo), Esc cancels; not into code or maths
│   beside      a click to the right of a card (ticket, note, reference) or of pictures isn't a click on it: the
│               cursor goes to the end of that line and blinks right beside the card; typing there starts a new line
│               under it (the card stays a card); in the preview, nothing opens
│   not chips   a key inside a path or file name (tickets/MX-12.md) or inside a link; a link to a ticket's file opens
│               the ticket (Ctrl+click; a click in the preview)
├─ P5.14 Note cards  a link to another note on a line of its own ([[Its title]]) → the note's card: page icon · title ·
│                  "edited 7 Dec" · its first lines (two, plain text); editor and preview. Put one in: right-click a note in the list › Copy (or ⋯ › Copy as a card)
│                  and paste it into another note, or drag the note from the list into the note: either way it goes
│                  on a line of its own. Click: open it here · Shift+click: in a new Notes beside · right-click: [Copy]
│                  [Delete] (out of this note, not the note) · a note that doesn't exist (yet): dashed card, click makes
│                  it. Plain markdown, so backlinks (P5.3) count it; [[links]] inside a line stay links
│   always cards  every card and chip that goes into a note (ticket and note cards, paper / ticket / event chips, a
│                  reference card's citation and `>`) always shows as itself, never as its markdown, wherever the
│                  cursor is: the cursor steps over it as one thing, Backspace / Delete take the whole of it, Backspace
│                  at the start of the line under a card (Delete at the end of the line over it) takes the card out
│                  (Ctrl+Z: back), and typing beside a card starts a line of its own. Change one by deleting it and
│                  pasting again
│   drag to move  in the editor (not the reading view) any card or chip drags (press and move; a press that doesn't
│                  move is its click): a ticket or note card, or a reference card by its citation, moves up or down
│                  between lines (a line shows where); a paper, ticket or event chip moves to another spot in the text
│                  (a caret shows where; a space beside it goes with it). One Ctrl+Z, Esc cancels; not into code or
│                  maths
│   drag text   select text and drag it (press on the selection and move; no need to hold first, unlike macOS's
│                  own text drag): another spot moves it, another note or text box gets it. The same in every text
│                  box in mille-X (components/textDrag.ts)
│   drag in     from the board (a ticket → its card), the notes list (a note → its card), the calendar (an event →
│                  its chip where you drop it; a ticket's date → the ticket's card) and the Reader (a passage → its
│                  reference card, P5.11)
├─ P5.15 Tables (D35; design: the tables canvas, boards 1–6)
│   P5.15.1 In the editor  always drawn as a table, never as its pipes (like the cards, P5.14), in the editor and the
│                  preview. Fits its content; a wide table scrolls sideways. Cells hold what a line can: inline maths,
│                  chips (papers, tickets, events), links, code, *bold*, ticked boxes; Shift+Enter makes a second line
│                  in a cell. While you edit a cell its markdown shows (maths as $…$, chips stay chips), the other
│                  cells stay drawn. Row numbers show only while the table is being edited
│   P5.15.2 Insert  \table → a size grid (arrows or mouse, Enter; header row on, Grid style); the toolbar's table
│                  button; Ctrl+Alt+Shift+T. Or paste one: cells from Excel / Sheets (TSV), a CSV, a web page's
│                  table, a markdown table or a LaTeX tabular all paste as a table (Ctrl+Z once: the plain text).
│                  No typing shortcut (| a | b | stays text)
│   P5.15.3 Keys    Tab / Shift+Tab next / previous cell, its text selected as in Word (Tab in the last cell adds a
│                  row) · Enter the cell below, the same way (in the last row, a new row) · Shift+Enter a new line in
│                  the cell · arrows cross cell edges and leave
│                  the table at its top or bottom · Esc leaves it (the cursor goes to the line under it) · Ctrl+Alt+↑↓
│                  move the row, Ctrl+Alt+←→ the column (elsewhere they still snap panes) · Ctrl+Alt+Shift+↑↓ insert a
│                  row above / below, Ctrl+Alt+Shift+←→ a column left / right · Ctrl+A: the cell, then the table, then
│                  the note · every change is one Ctrl+Z. From the text: ↓ on the line above (↑ on the line under it)
│                  goes into it
│   P5.15.4 Select  drag across cells, Shift+click, or Shift+arrows past a cell's edge → a block of cells (Excel).
│                  A grip (⠿) beside a row, above a column: click selects it, Shift+click extends to it, drag moves
│                  it (the selected rows / columns together; a line shows where; Esc cancels). Ctrl+Alt+arrows move
│                  a selected block of rows / columns. A block:
│                  Backspace / Delete empty them (not the table), Ctrl+C copies them (TSV, so Excel pastes cells; a
│                  web table for Word; a markdown table for notes), Ctrl+X cuts, Ctrl+V pastes a block from its top
│                  left (adding rows and columns as needed), typing replaces the first cell. A line under the table
│                  shows the count, Σ and mean of the numbers selected
│   P5.15.5 Cell menu right-click a cell or a selection (it stays selected): insert as many rows above / below,
│                  columns left / right as are selected (they come selected) · copy / clear the cells · delete the
│                  rows / columns / table · align the columns left / centre / right · header row ✓ · header column ·
│                  copy the table as LaTeX / Markdown / TSV. Whole rows selected: no column commands, and the other way
│                  round. Hover a border: a + inserts a row or a column there
│   P5.15.6 Bar     above the table while the cursor (or a block) is in it (D35), icons only, each a command
│                  with its key in the tooltip: caption | header row · header column | align left / centre / right | style ▾ ·
│                  cell colour ▾ · bold the best ▾ · significant figures ▾ · total row ▾ | copy as LaTeX · ⋯ (the
│                  cell menu). It shows the state where the cursor is (the column's alignment, the cell's colour)
│   P5.15.7 Looks   styles Grid (new tables), Paper (booktabs: three rules) and Plain (Ctrl+Alt+Shift+S cycles) ·
│                  header row (on for new tables) and header column · numbers right-aligned, mono, lined up on the
│                  point (figure spaces) · cell colours from a small palette (green, amber, red, blue, grey), on the
│                  cell or the block selected · drag a column border to resize (double-click fits; ⋯ fits them all) ·
│                  the header row stays in sight while a long table (10+ rows) scrolls past · bold the lowest or the
│                  highest number per column (Ctrl+Alt+Shift+B) · show numbers to N significant figures (the note
│                  keeps every digit; the cell being edited shows them all) · a total / mean / min / max row under
│                  the table, computed, off until switched on · copy as LaTeX: booktabs, numbers in siunitx S
│                  columns, the best \bfseries (Ctrl+Alt+Shift+L). Colours, widths and the best follow their row /
│                  column when it moves; Ctrl+Z undoes each change
│   P5.15.8 Paper   caption and label: "Table 2. Error per model" above the table; no caption, none shown.
│                  The box to type them (caption · #label) opens from the bar's first button, ↑ from the top row,
│                  Ctrl+Alt+Shift+C or the menu, and stays while the table is edited (Tab: caption → label → first
│                  cell; Enter: first cell; Esc leaves). Done typing a caption, the table gets a label from its first
│                  words (tab:error-model). Tables with a caption or label are numbered down the note (as in LaTeX).
│                  Links to a table: [Table 2](#tab:x) in the note, [Table 2](other-note.md#tab:x) from another
│                  (plain markdown links: VS Code opens the other note); they show the number the table has now
│                  (red, wavy, when there's no such table); Ctrl+click (or a click in the preview) goes there, the
│                  table glowing; Shift: the other note beside. Make one with \ref (this note's tables, then the
│                  other notes') or ⋯ › Copy a link to this table (Ctrl+Alt+Shift+K). Renaming a label rewrites this
│                  note's links to it (one Ctrl+Z). A pasted copy of a table already in the note comes without its
│                  label · Copy as LaTeX carries \caption and \label · put it into the paper: drag the bar's LaTeX
│                  button onto Write, or ⋯ › Put into the paper (Ctrl+Alt+Shift+W): the LaTeX goes in at Overleaf's
│                  cursor (and is copied) · the linked copy in the paper (T33): left out for now
│   P5.15.9 Live    a live table: its rows come from elsewhere and stay current. The bar's Table button opens a menu:
│                  Table (pick its size) · CSV · Tickets. \tab_tickets: the tickets matching a
│                  filter (the box at the bar's start: words, #label, status:todo,doing, status:open, -status:done,
│                  type:bug, *star, !high), Key · Title · Status · Labels by default (⋯: Type, Deadline, Updated,
│                  Created), in board order; its Status pills move the ticket (as on the board); a key opens its
│                  card. \tab_csv: a CSV or TSV in Notes (P5.16: copied or linked; or a path typed), then Paste
│                  (the CSV on the clipboard as an ordinary table, with a reminder that Ctrl+V in the note does the
│                  same) and Other file… (any file on the computer: linked into Notes first, then shown from there,
│                  ```csv notes/<file>.link; older tables of a CSV in Outputs keep working). Read again when
│                  the file changes (a long one:
│                  the first 300 rows, the line under it says how many); a missing file says so. A live table keeps
│                  its looks (style, alignment, widths, sig figs, best, total, caption, label) but its cells aren't
│                  typed in: they're selected and copied. Freeze (bar, ⋯): an ordinary table with the rows it shows
│                  (Ctrl+Z: live again)
│                  sort: the heading's arrow (on hover) or Ctrl+Alt+Shift+O: A → Z, then Z → A (statuses in board
│                  order, numbers as numbers, words 2 before 10). An ordinary table has its rows put in order (one
│                  Ctrl+Z); a live table keeps the sort as a setting (A → Z, Z → A, as it comes)
│                  status column (⋯ › Status column): its cells are pills, Backlog · To do · Doing · Done in the
│                  tickets' colours; click one to pick another. Written as the words, so the file still reads
│                  merge (a block selected, Ctrl+Alt+Shift+M or ⋯ › Merge cells): one cell, the texts kept a line each;
│                  on a merged cell the same key splits it. Tab and the arrows step past it; rows and columns
│                  inserted inside grow it; a row moved out of it, or a sort, splits it. LaTeX: \multicolumn and
│                  \multirow. Stored in the comment under the table (D5): `merge=A2:B3`
│                  tables in ticket descriptions (P11.3) as in notes; the phone shows tables read-only (later)
│   built: P5.15.1–5 (feat/p5-tables-core), P5.15.6–7 (feat/p5-tables-looks), P5.15.8 (feat/p5-tables-paper),
│                  P5.15.9 (feat/p5-tables-live). Not built: the linked copy in the paper (T33), the phone
├─ P5.16 Files beside notes  code (JSON · YAML · HTML · Python · C++ · JavaScript · Overleaf/LaTeX), CSV, images (PNG ·
│   SVG · JPG) in notes\ with the notes (and its folders), to show and reference them in notes. Notes stay the default.
│   add file ▾  Code ▾ (the languages: a new empty file, its name to type) · CSV · Paste from clipboard (a picture →
│               .png; text: its type recognised, else "Paste as" the languages) · Load from computer… (a copy:
│               frozen) · Link a file on computer… (follows the file as it changes) · ☐ edits change the file
│   linked      <file>.link in notes\ = { path, write } (relative to the research or code root when inside one, so it
│               works on the other computer). Read-only unless "edits change the file" (header 🔗 menu, or the row's
│               right-click); "Make it a copy here" unlinks. A missing file says so. Changes on disk show at once.
│   open        code: its highlighting, editable (line numbers); CSV: a live table (Edit: its text); image: shown.
│               Row: type icon, 🔗 when linked; right-click › Rename (keeps the type) · Copy · Open beside · Delete
│   in a note   drag a file from the list into a note: a picture → ![…](file), a CSV → a live table of it, code →
│               its card ([[file.py]]; opens it)
├─ P5.17 To-dos  "TODO:", "to do:", "todo:", "To-do:" (any case) start a to-do, to its full stop ("3.5", "l96.py",
│   "e.g." don't end it) or the line's end; not in code or maths. It has a faint dashed underline and now and then the
│   shine of a picture read as maths (P5.7). Hover › [Convert to ticket] makes a ticket in To do (its words the title,
│   this note in its references) and puts its link in place of the to-do (its chip; its card on a line of its own) ·
│   [×] dismisses it (remembered by its words in notes\.todos.json; it stops shining)
├─ P5.18 Reference cards  a reference on a line of its own ([@key]) → its card: kind icon · type · status · title ·
│   authors · year · venue or site (click: more · Ctrl+click: open · drag: move · right-click: Copy, Delete). Put one in:
│   right-click › Copy on a Library row (list, Journeys, the side card's list) or a Web node, then paste; or drag the
│   row into the note; or type \ref_card (\card): the library, this project's last opened first, type to filter,
│   Enter puts its card in. One without a citation key gets one first. A web address pasted in (it becomes its link)
│   shines like a to-do: hover › [Reference card] when it's in the library (the card takes the link's place), else
│   [Add to library] (then it offers the card) · [×] keeps it a plain link. A page a note links to that isn't in the
│   library is also a suggestion in the Web (P1.5)
└─ P5.10 Right-click menu: formatting (top bar's buttons + bold/italic, headings), link actions, cut/copy/paste
```
Notes are plain `.md` files in the project's `notes\` (open in VS Code/Obsidian too).

- **P5.1 list:** hide or show it with the corner ☰, by dragging its edge, or `Ctrl+Shift+L` (remembered across restarts). Delete a note with
  the × on its row (shown on hover) or ⋯ › Delete this note.
- **P5.1 Recently deleted** (bottom of the list, or ⋯): deleting moves a note to `notes\.trash\<ms>__<name>.md`. There
  you can preview it, **Restore** it (renamed `-restored` if the name is taken again) or **Delete forever**. Notes
  older than 30 days are removed automatically when the list is read.
- **P5.2 images:** paste or drop an image into the editor. It's saved to `notes\images\pasted-<time>.png` and embedded as
  `![](images/…)`, a path relative to the note. Root-relative paths (`inbox/…`) still work for phone photos.
- **P5.2 emphasis:** `*single asterisks*` are **bold** in mille-X (editor, preview, export) and `_underscores_` are
  italic. Other markdown apps will show `*x*` as italic.
- **P5.2 keys** (any text field): Ctrl(+Shift)+←/→ move/select by word, overriding pane cycling while you type. In notes:
  `Ctrl+L` selects the line, `Alt+←/→` go to the line start/end, `Alt+Shift+←/→` select to there.
  `Ctrl+B` / `Ctrl+I` bold / italic (again to remove; `Ctrl+I` is Send to iPad outside a note); typing `$` with text
  selected makes it maths the same way (`$…$` in a line, a `$$` block across lines; again to remove; not in code),
  `Ctrl+Alt+1/2/3` make
  the line a `#` / `##` / `###` heading (same again, or `Ctrl+Alt+0`, back to text); the cursor stays with the
  text, after the `# `.
- **P5.2 lists:** bullets `-`, tasks `- [ ]` (also `1. [ ]`, or a box at a line's start: `[ ] x`, `[] x`; a ticked one is struck through with a faint line, its text still clear), numbered `1.` (or `1)`), lettered `a)` and roman `i)`; letters and roman
  numerals take `)` only, so "A. Smith" stays text. `Enter` adds the next item (`2.`, `b)`, `iv)`; later items
  renumber); `Enter` on an empty item ends the list (a nested one steps out a level first). `Tab` nests an item into
  its content column, starting a sub-list `1.` → `a)` → `i)` → `1.`; `Shift+Tab` steps out a level, and at the top
  level removes the bullet or number. `Backspace` just after the marker does the same as `Shift+Tab`. Toggle the
  selected lines with `Ctrl+Shift+8` (bullets), `7` (numbered), `6` (lettered), `5` (roman), `9` (tasks).
- **P5.2 preview:** double-click anywhere in Preview to switch to Edit with the cursor on what you clicked (the word
  is selected). Lists show their markers as written (`1.`, `b)`, `iii)`); bullets show • ◦ ▪ by depth.
- **P5.2 `\` commands:** type `\` and a few letters, then Enter or Tab: `\codeblock`, `\code`, `\inline` (maths), `\maths`
  (block), `\h1`–`\h3`, `\bullet`, `\numbered`, `\lettered`, `\roman`, `\task`, `\quote`, `\bold`, `\italic`, `\divider`, `\today`, `\now`
  (date and time), `\ticket` (then pick one: its card alone on a line, else its chip), `\event` (pick one from today on:
  its chip), `\url` (the link box; `\link` becomes it), `\note` (`[[` and the notes), `\cite` (`@` and the library),
  `\newticket` (New ticket). Not offered inside code or maths, where `\` is LaTeX.
- **P5.2 maths in preview/export:** `$$` blocks end at the next `$$` (own line or same line). A TeX mistake shows its
  source and a one-line reason; a `$$` that's never closed shows "Line N: … never closed" and the rest still renders.
- **P5.7 Image → LaTeX:** toolbar ▣→∑ Image, `Ctrl+Alt+T`, leader `n i` or `\imglatex`. Drop, paste or choose a
  picture of maths. It's read on this computer by a maths model (Pix2Text-MFR) that's downloaded the first time you
  use it (118 MB, kept per computer, offline after that; the panel offers the download, or Ask Claude instead). The
  LaTeX is editable with a live preview (your macros apply). The panel says how sure it is: **✓ Read**, **Read, but
  not sure about** the named bits, or **Couldn't read this** (blurry, cut off, or text rather than maths). **Ask
  Claude** reads the same image with your Claude plan through Claude Code (a few seconds; it says plainly when it
  can't). **Insert $…$** or **Insert $$ block $$** (`Ctrl+Enter` block, `Ctrl+Shift+Enter` inline) puts it at the
  cursor: a block fills an empty line, or goes below the current one. Printed maths only for now.
  - **Clipboard:** if there's already an image on the clipboard when the panel opens, it's offered (**✓ Use
    clipboard**, `Enter`, or just paste) and read straight away in the background, so the answer is usually there
    the moment you confirm. A pasted image goes only to the panel, never into the note underneath.
  - **P5.7.1 Keep writing (background):** while it's reading (or Claude is), **Keep writing** (top right),
    `Ctrl+Alt+T` again, or clicking outside the panel sends it to the background: the panel shrinks into a small
    chip at the cursor in the note ("Converting to LaTeX…", with a moving sheen) and the note has the keyboard again.
    The chip stays where you took it as you keep writing (words typed at it go after it). When the reading is
    sure, the maths replaces the chip and glows for a moment: inline `$…$` if there's text after it, a `$$` block
    if it ends its line. Otherwise the chip says so (**Couldn't read the maths**, **That looks like text**,
    **Read, but not sure · check it**); click it and the panel grows back out of it with the result, to fix,
    Ask Claude or insert (at the chip's place). Hover × on a chip stops or dismisses it. Several can read at once.
    A chip whose note is swapped out of its editor waits in the bottom-right corner instead.
  - **Pictures already in a note:** once the model is downloaded, pictures in a note (Edit mode) are quietly checked,
    one at a time; any it reads confidently as maths shine now and then, like a sticker catching the light. Hover
    one for **LaTeX above**, **Convert to LaTeX** (replaces the picture: a `$$` block, or `$…$` inside a line) and
    **LaTeX below**. Undo with `Ctrl+Z`; the image file is kept. The answer is remembered per picture on this computer.
- **P5.9 Links:** stored as plain markdown `[name](url)`. In Edit mode a link shows as its name (blue, underlined);
  the markdown comes back when the cursor touches it. `Ctrl+click` opens it in mille-X's Browser; bare URLs are links
  too. **Make one** with the 🔗 button, `Ctrl+Alt+K` (leader `n l`) or right-click › Link: a small box under the text
  with the address and the name, filled in for you:
  - text selected → it becomes the name; a URL on the clipboard becomes the address (Enter accepts);
  - a URL selected → it becomes the address and gets a name: the library's title if it's saved there, a guess from the
    address straight away (`Lorenz 96 model`, `arXiv:2101.00001`, `owner/repo`), then the page's own title (arXiv,
    Crossref, YouTube, GitHub or the page); type to rename it;
  - cursor on a link → edit its address or name, open it, or remove it (keeps the text).
  Enter writes the link, Esc leaves the note as it was, a click outside keeps what's typed. A DOI or arXiv id typed as
  the address becomes its link. **Fastest:** select text and paste a URL over it: the text becomes the link. Paste a
  web address on its own and it names itself: it goes in as pasted (pulsing while the title is read), then becomes
  `[Page title](url)` (the library's title, or the page's own). `Ctrl+Z` gives back the bare address; if you edit it
  meanwhile, or the title can't be read, it's left as it is. Not inside code, maths or hand-written `(…` / `[…`.
- **P5.10 Right-click menu (Edit mode):** the top bar's formatting as icons (bold and italic too when text is selected:
  list, tasks, code, inline / block maths, image → LaTeX), headings H1 H2 H3 ¶, Link (or, on a link: open in mille-X /
  default browser, edit, copy address, remove), cut / copy / paste. Each entry is a registered command, so its key is
  in the tooltip. Right-click outside the selection moves the cursor there first; the menu key / Shift+F10 opens it at
  the cursor.
- **P5.8 Picture size and side by side:** stored as plain markdown, the pandoc way, so it exports as it looks:
  `![alt](images/a.png){width=40%}` sets a width (% of the text width); pictures on the **same line** sit side by
  side (`![](a.png){width=49%} ![](b.png){width=49%}`), in Edit and Preview. Hover a picture: drag the **amber corner**
  to resize (snaps to ¼ ⅓ ½ ⅔ ¾ and full; a badge shows the %; double-click it for the picture's own size); drag the
  **⠿ grip** onto the left or right half of another picture to put them side by side (the row is shrunk to fit, 1%
  apart), or between lines to move it onto a line of its own (an amber bar shows where; Esc cancels). Keys, with the
  cursor on the picture's line: `Ctrl+Alt+=` / `Ctrl+Alt+-` wider / narrower by 10%, `Ctrl+Alt+J` beside the row
  above, `Ctrl+Alt+Shift+J` back onto its own line. All of it is one Undo.
  The picture's markdown is never shown in the editor: the cursor steps over a picture, and Backspace / Delete next to
  one removes it whole (Undo brings it back). The markdown is still in the `.md` file.
  A picture keeps its shape before it has loaded (each picture's size is read once, a note's all when it opens), so
  scrolling through a note of figures never jumps when one comes into view.
- **P5.6 LaTeX macros:** Settings › Windows › Notes (or Notes ⋯ › LaTeX macros…, leader `n m`). Each macro is a name and what it
  expands to, with `#1`, `#2` … for arguments: `\vec` → `\mathbf{#1}` makes `$\vec{u}$` show as a bold u. **Global**
  macros are in `macros.json` in the research root (every project, every computer); **project** ones in
  `projects\<slug>\macros.json` and win over a global one with the same name. They apply in the editor, Preview and
  exported pages/PDFs, and open notes re-render as soon as a macro changes. Saved as you type; each row previews the
  macro in use.

### P6 · Code
```
P6
├─ P6.1 Sidebar  {Projects | Repos | Snippets}  (linked code folders, saved GitHub repos, snippets folder)
├─ P6.2 Editor   Monaco, read + light edit; select lines → [Clip] (pins to the clipboard history) [Annotate] [Link to paper]
├─ P6.3 [Open in VS Code]  real VS Code at folder/file:line
├─ P6.4 [+ Snippet] [Clone repo] [Run ▸] (runs in P8 terminal)
├─ P6.5 Linked items  "implements" paper / notes; VS Code extension status
└─ P6.6 {VS Code | Simple}  VS Code mode: your own VS Code inside the pane (code serve-web in a native view):
        Explorer · editor · terminal below · Jupyter notebooks; own simplified settings; file:line clips open in it
```
A small VS Code extension reports the active project and lets you clip to the clipboard history from VS Code; the same extension
runs inside the P6.6 VS Code (lays out Explorer + terminal, opens files mille-X asks for). In VS Code mode only Alt+number,
F11 and quick capture go to mille-X; every other key belongs to VS Code. Simple mode is P6.1–P6.4.
P11 in VS Code: a ★ KEY status-bar item for the starred ticket(s) → {Start the commit message with it | Copy commit
prefix | Move to next column | Show on the mille-X board}; "mille-X: New ticket from selection" (Ctrl+Alt+Shift+N,
editor menu) adds a Backlog ticket quoting the code with a file:line reference.

### P7 · Write
```
P7
├─ P7.1 Overleaf view (embedded, signed in)
├─ P7.2 mille-X strip  [Sync .bib] (git / Dropbox / upload) · status · [Insert cite ▾] search → \cite{key} + adds to
│                      .bib · [Drop clip as LaTeX]
└─ P7.3 Local LaTeX (later) same strip over a local .tex project + PDF preview
```

### P8 · Claude
```
P8
├─ P8.1 Tabs        {Claude Code | claude.ai}
├─ P8.2 Claude Code xterm.js + node-pty running `claude` in the project's code folder, logged in with the plan
│                   [New session] [Resume] · cwd chip
├─ P8.3 claude.ai   embedded web view · toolbar [← →] [Reload] [New chat] … [Sign out ▾] (leader k b / k l / k n)
│                   Sign out (k o) clears claude.ai's cookies and site data only, then opens the login page, to
│                   switch accounts; "…and of the Microsoft / Google sign-in" (k s) also clears those sign-in pages
│                   (the shared session: the Browser may ask you to sign in again)
├─ P8.4 Context bar [Hand over context ▾] → checklist (how you got here: the follows that led to the current item · selected items + PDF paths + highlights ·
│                   clips · open note · recent claude.ai reply) → [Write CONTEXT.md] in the code folder
│                   [Catch reply] Ctrl+⇧+R: last copied Claude output → clipboard history, tagged with the chat
├─ P8.6 Guard       every `claude` started in mille-X runs with `--settings <user data>\claude-guard\settings.json`:
│                   it may change your research root and code folders freely (no prompts), but never mille-X itself
│                   (app, dev repo, install folders, settings, index): deny rules on the file tools + a PreToolUse hook
│                   that also stops shell commands writing there. Reading is fine. 🛡 chip in the toolbar says so
└─ Ctrl+⇧+V in the terminal → the clipboard history; a row pastes its text (or drag a row onto the terminal)
```

### P9 · Bibliography
```
P9
├─ P9.1 Entries  key · authors · year · title · used in (outputs)
├─ P9.2 Style    {BibTeX | APA | IEEE | Harvard} live preview
├─ P9.3 Checks   duplicates · missing fields · web items without date → [Fix]
├─ P9.4 [Export .bib] [Copy formatted] [Sync to Overleaf]
└─ P9.5 Key rule authorYEARword, editable, never changes once cited
```

### P10 · Outputs
```
P10
├─ P10.1 List     Presentations (every one, whichever project: P10.7), then Files (this project's: Markdown, PDF,
│                 LaTeX, Web, Code) · [All projects ▾] shows one project's presentations · 🕑 newest first / A–Z ·
│                 a presentation's projects as colour dots
├─ P10.2 [+ New ▾] New talk (Stage) · Tutorials / Example talks / Load all (from the Stage library: the stage-library
│        branch of the repo, fetched on demand with git, not shipped with the app) · New slide deck (classic) · Import
│        PowerPoint (.pptx) · deck from a thread · web page from a note · .bib. At the top, For: the projects a new
│        presentation is linked to (ticked: the current one to start with; at least one stays ticked; remembered)
├─ P10.3 Preview  web pages; [Present] full screen, arrow keys
├─ P10.4 [Build PDF] [Open folder] [Delete] · × on a row (hover) · Recently deleted (bottom of the list): like Notes,
│        outputs\.trash\<ms>__<name> for 30 days; [Restore] (renamed -restored if taken) · ✕ delete for good · Empty
│        A deck in the list previews as it presents: [Edit] [Present ▸] [● ● ▾ its projects: tick / untick, at
│        least one]. A presentation goes to stage\.trash\ (Recently deleted lists it in every project)
└─ P10.5 Deck editor (a Deck opens in it; the whole plan, with phases, is docs/06-slides.md; looks and keys after Figma)
         row 1: [← Outputs] name (double-click or F2: rename, P10.7) · undo redo · [T text] [image] ········
         [🕑 versions] [→ Talk] [▶ Present] [Practice] [▾] [Export ▾] (P10.9)
         row 2 (fixed height, so selecting never moves the slide): the selection's tools, then [Ask Claude about this…]
         slide thumbnails (click, drag to reorder, right-click: cut / copy / paste / duplicate / delete slide, ⚠ when a
         slide has a deleted figure) [+] │ the slide; under 640 px wide the strip hides and ‹ n / N › shows instead.
         Every action is a registered command (Deck: …) with Figma's key where it has one; right-click lists them
   ├─ P10.5.1  Select   click · Shift+click adds/removes · drag on empty slide = marquee (touching selects; Shift adds)
   │                    · Ctrl+A · Tab / Shift+Tab next/previous · hover outline · Esc steps out (text → selection →
   │                    group). Group Ctrl+G / ungroup Ctrl+Shift+G (double-click enters a group) · lock Ctrl+Shift+L
   │                    (locked: not hit by clicks or marquee; right-click › Unlock) · rotate handle above the
   │                    frame (Shift 15° steps, settles on 90° multiples) · size label W × H under the frame
   ├─ P10.5.2  Arrange  align left Alt+A · centres Alt+H · right Alt+D · top Alt+W · middles Alt+V · bottom Alt+S
   │                    (one object: to the slide) · distribute Alt+Shift+H / V (3+) · order Ctrl+] [ (Shift: to
   │                    front / back) · arrows nudge 1 px (Shift 10) · multi-resize scales the selection as a whole
   ├─ P10.5.3  Guides   while dragging or resizing: red lines at slide edges/centres and other objects' edges/centres,
   │                    equal gaps shown with their size; Ctrl held = no snapping; Shift = one axis; Alt + hover =
   │                    distances from the selection to what's under the pointer. A resize snaps the moving edge
   │                    within 6 px of a line; a picture's or group's corner (shape kept) snaps its nearer edge and
   │                    the other side follows
   ├─ P10.5.4  Clipboard Ctrl+X/C/V objects (or slides when the strip has focus), across decks (files brought along);
   │                    paste again offsets 20 px; images and text from other apps paste as an image / a text box;
   │                    Ctrl+D duplicate · Alt-drag leaves a copy · Ctrl+Alt+C / V copy / paste formatting
   ├─ P10.5.5  Text     text boxes are markdown, typed in the Notes editor laid over the box (its font, size,
   │                    colour, alignment): lists, headings, $maths$, @citations (shown on the slide as (Author
   │                    Year, p. N)), tables, links, picture → LaTeX, the Notes keys (Ctrl+B …) and right-click menu.
   │                    T adds one with "Text" selected; double-click / Enter edits; Esc or a click elsewhere puts
   │                    it back (emptied: the box goes). Pasted text, new slides' titles and tray text / tables are
   │                    markdown boxes too. Older boxes keep in-place editing; Alt+Shift+M (or the bar's note button) makes
   │                    one markdown
   ├─ P10.5.6  Format   in the second row when text is selected (object alignment folds into one button there):
   │                    font Aa (Alt+Shift+F next) · A− size A+ (Ctrl+Shift+, / .; also while typing) · colour A
   │                    (theme, muted, accent, …; Alt+Shift+C next) · paragraph ≡: text left / centre / right /
   │                    justify (Ctrl+Alt+L / T / Shift+R / J), top / middle / bottom of the box (Alt+Shift+A),
   │                    line spacing 1 – 2 (Alt+Shift+L) · shrink to fit (Alt+Shift+S; on for new boxes, shows the
   │                    % when it shrinks). Highlight: later
   ├─ P10.5.7  Shapes   insert bar (row 1): Text · Image · Shapes ▾ · Arrow · Table (Ctrl+Alt+Shift+T) · Equation
   │                    (Ctrl+Shift+E: a centred $$ $$ box). Pick a shape (R rectangle · Shift+R rounded · O ellipse
   │                    · Shift+T triangle · Shift+C callout), then drag on the slide (Shift: square; a click: the
   │                    usual size; Enter: one in the middle; Esc puts the tool down). Shapes are markdown boxes
   │                    with their drawing behind: double-click types centred text in them. Row 2 with a shape:
   │                    fill (Alt+Shift+B next) · outline: colour, width, solid / dashed / dotted (Alt+Shift+O / W / D)
   ├─ P10.5.8  Lines    L line · Shift+L arrow: drag from end to end (Shift: 45° steps). An end dropped near an
   │                    anchor of an object (8: corners and edge middles, shown while over it; within 14 px) sticks
   │                    to it (filled end) and follows it; elsewhere it stays where it's dropped. Ctrl while
   │                    dropping (or Ctrl+click an end, or right-click it ▸ Pin here) pins it to that very point of
   │                    the object (ringed end), kept as the object moves, turns or grows; Ctrl+click / right-click
   │                    again lets go. A selected line shows its two ends to drag. Row 2:
   │                    outline · arrowheads none / end / start / both (Alt+Shift+E) · straight / elbow
   │                    (Alt+Shift+R). Moving a line alone, or deleting its shape, leaves that end loose where it is
   ├─ P10.5.9  Images   double-click (or Enter, Alt+Shift+X, right-click ▸ Crop) crops: the whole picture faded round the crop, 8 handles,
   │                    drag inside to move the picture under it, Enter / Esc / a click outside ends. Row 2: crop ·
   │                    corners 0 – 50% (Alt+Shift+U) · border width and colour (Alt+Shift+J) · shadow
   │                    (Alt+Shift+K) · replace… (Ctrl+Alt+Shift+I, keeps place and size) · Live / Frozen
   ├─ P10.5.10 Live     an image from the code or research folder follows its file; a copy of the last good version
   │                    is kept (assets\live\); file deleted → that copy shows, ⚠ on the image and its thumbnail;
   │                    the ⚠ opens: files of the same name found nearby · Relink… · Freeze as is · Remove
   ├─ P10.5.11 Slides   ▭ Layouts (Alt+Shift+P): this slide's layout or a new slide in one: Title · Title + content ·
   │                    Two columns · Section · Picture + caption · Blank (+ References, P10.5.16). Placeholders are
   │                    outlined while empty (editor only); a picture's place takes the image picked (double-click),
   │                    dropped or pasted, fitted. Changing the layout moves only placeholders still where it put
   │                    them; empty ones it has no room for go. Ctrl+M: a slide in this one's layout (after a title:
   │                    title + content). 🎨 Theme (Alt+Shift+T): colours (6 palettes, accent), fonts (titles / text),
   │                    footer (# number, 📅 the deck's date, text; not on title slides; hidden slides aren't
   │                    numbered), logo in a corner. 👁 Hide slide (Ctrl+Alt+Shift+H): faint in the strip with 👁̸,
   │                    skipped when presenting. Sections (Ctrl+Alt+Shift+N, or right-click a slide ▸ Start a section
   │                    here): a named divider in the strip (double-click renames, right-click removes). ▦ Slide sorter
   │                    (Ctrl+Alt+G): every slide in a grid under its sections; click / Shift / Ctrl select, drag
   │                    moves, Delete, Ctrl+D, Ctrl+C / X / V, hide act on the selection; Enter or double-click opens
   │                    one, Esc goes back. Speaker notes under the slide (Alt+Shift+Z opens and types there, again
   │                    closes): the Notes editor, collapsible, its height dragged; the presenter view shows them.
   │                    Outputs + New ▾ › New deck from “…” (and right-click a deck ▸ Next week's deck from this,
   │                    leader o w): a copy of the last deck changed with its date moved on a week (name, title,
   │                    footer, slides), the tray, history and feedback left behind
   ├─ P10.5.15 Snapshot 📷 (Alt+Shift+I): tickets (in progress · starred · to do · done this week · high · all open),
   │                    this week's calendar, coming up (deadlines), a note or one of its sections; into the slide's
   │                    empty body, or (▭ beside it, Shift+click) on a new slide titled after it. Frozen: "as of
   │                    16 Dec ↻" under it in the editor; ↻ (Ctrl+Alt+Shift+F) makes it again from the source, one
   │                    undo step. A table / text box like any other (its keys link back)
   ├─ P10.5.16 Refs     References slide (Ctrl+Alt+Shift+Y, or ▭ Layouts › 📖): the papers cited on the shown slides
   │                    (citations, cite: links, reference cards), first cited first (IEEE) or alphabetical, in the
   │                    Bibliography pane's style (BibTeX there: APA). Again: refreshes it
   ├─ P10.5.12 Builds   right-click ▸ Appears on click (Alt+Shift+N; several selected appear together): a number badge
   │                    on its corner (1, 2, 3…, kept without gaps); ▸ Appears a click earlier / later; Appears on
   │                    click n · remove. While presenting → fades them in, in order, before the next slide
   ├─ P10.5.13 Links    jump links in text: the link box (Ctrl+Alt+K, as P5.9) suggests places as you type words in
   │                    its address (↓ ↑ Enter): papers ("vlachas p7": at page 7), notes, tickets, events, this
   │                    deck's slides; stored as cite:key#page=7 · note:… · ticket:… · event:… · #slide-5. On the
   │                    slide: Ctrl+click (or right-click ▸ Go to …) goes there; while presenting: P10.9.1
   ├─ P10.5.17 Source   where an object came from, kept on it: a paper's page (or the region cut from it), a note,
   │                    a ticket, a file (live, frozen or copied in), a web address. Right-click ▸ Source: … (first
   │                    item) and ↗ in row 2: hover shows a preview (the page with the region outlined; the note's
   │                    first lines; the ticket; the picture as the file is now and the script that names it, "Made
   │                    by plot.py:42", which opens it at that line); a click (or Alt+Shift+G) goes there: the
   │                    Reader at the page, the note, the ticket, the file in Code, a web page in Browser; a file
   │                    from outside the folders shows in Explorer
   ├─ P10.5.18 Cards    a ticket (Board), note (notes list), reference (Library), event (Calendar) dragged onto a slide
   │                    is a text box showing its card: kind, key / status / date, title, a line under it; a clip
   │                    from the shelf is its quote with its reference (from a paper) or a link back (a page). The
   │                    box's markdown is the card's line ([MX-12](ticket:MX-12), [[Note]], [@key], an event link),
   │                    as in a note, so typing one makes a card too; Ctrl+click (presenting: a click) goes there.
   │                    Selected or under the pointer, a strip beside it: ↗ goes there (any box with one link) and the
   │                    card's look: as the slide · light · dark · see-through, and black & white (also right-click;
   │                    Alt+Shift+Y cycles, Alt+Shift+Q B&W; kept as data-card on the box). A plain click on a slide's
   │                    link selects; links never go to Windows
   ├─ P10.5.19 Zoom     Ctrl+wheel or a pinch zooms where the pointer is; Ctrl+= / Ctrl+- step, Ctrl+0 (Shift+1)
   │                    fits, Shift+2 zooms to the selection. Zoomed in, the wheel moves the slide (Shift: across),
   │                    as does dragging with Space held or the middle button; the % in the corner fits it again
   └─ P10.5.14 History  🕑 / Ctrl+Alt+H: compare two versions of the deck, as git / VS Code / Office compare do
                        ├─ versions list (left): Now, then the commits with their messages (Ctrl+Shift+S: message,
                        │  Enter; kept for ever) and Changed outside (theirs, when it met edits not saved yet).
                        │  Autosaves (when the deck is closed, and once a day while it's edited, each only if it
                        │  changed; last 100) and Before restore are hidden: 🕑 n (or S) shows them, in grey. Radio
                        │  columns A (old) and B (new); B is Now unless picked; A starts at the newest commit that
                        │  differs (else the newest version that does)
                        ├─ status colours: deleted red · added green · modified yellow · moved blue (with 3 → 5 or an
                        │  arrow) · updated purple (a live image whose picture changed: compared by its pixels, so a
                        │  re-run that writes the same figure isn't a change) · same grey
                        ├─ Deck view (V): one row per slide, A | status | B, outlined in its colour; counts as chips;
                        │  only changed slides (C); a row opens it in Slide view
                        ├─ Slide view (V): A and B large (side by side, or A above B when narrow); each object
                        │  outlined by its status, a moved one's old place dashed with an arrow; changed text shows
                        │  its changed words inside the box (struck red in A, green in B; T on / off); the list of
                        │  changes below; next / previous change F7 / Shift+F7
                        ├─ Animate (A): Slide view: the objects change from A to B (move and turn to their new
                        │  places, deleted fade out, added fade in, changed words come in); click an object or a
                        │  change to play just it. Deck view: the slides move from their old places to their new ones
                        └─ take back (B = Now; each an edit, Ctrl+Z goes back): revert an object or the slide (R:
                           the object picked, else the slide; Remove / Bring back for added / deleted slides) ·
                           Restore A (Ctrl+Alt+Shift+Z; what it replaces is kept as Before restore) · Esc back
├─ P10.7 Shared   presentations live in stage\, not in a project: linked to the projects ticked (deck.json), listed
│                 in Outputs from every project. Rename: ✎ on a row (hover), right-click ▸ Rename, or in the editor
│                 double-click the name / F2 (the folder is renamed, its history and copies go with it). Exports (PDF, web page, video, handout) go to the current project's
│                 outputs\. Older versions kept them in projects\<slug>\outputs\: at every start they move into
│                 stage\, linked to that project (a name taken gets -2; deleted ones go to stage\.trash\); what moved
│                 where is in stage\.moved.json
├─ P10.9 Present  [▶ Present] F5 (Shift+F5: from this slide) · [Practice] Ctrl+F5 · ▾: from this slide · slides only
│                 (Ctrl+Alt+F5, no presenter view) · Presented. Two mille-X windows: the slides full screen on the
│                 second display (else a window) and the presenter view on the laptop:
│                 ┌ PRESENTING 12:04 10:31 3 / 12 [build 1/2] ⚠ 1 figure's file was deleted … ◎ ✎ ⌫ ■ □ ? End ┐
│                 │ this slide (large; still to appear faint)       │ Next · 4 (or: appears on click 2 of 2)     │
│                 │ ink drawn here shows on the projector           │ Notes                         A− A+        │
│                 │                                                 │ Feedback (P10.10)             ✎ ⌫ ↶        │
│                 └ slide strip ─────────────────────────────────────────────────────────────────────────────┘
│                 Keys: → Space PgDn next · ← PgUp back · 12 Enter · Home End · B / W black / white · L laser ·
│                 D draw (X clears) · + − notes · ? keys · Esc end. Keys pressed on the audience window work too.
│                 Elapsed: click pauses, double-click restarts. Pre-flight ⚠ (deleted live figures) never blocks
├─ P10.9.1 Detour a jump link clicked (in the presenter view or on the projector) shows that place in mille-X on the
│                 projector (the main window moves there; on one screen it comes to the front), with
│                 [◀ Back to presentation · slide 7] at the top centre (drag it sideways) · Ctrl+Shift+F5 / ⌫;
│                 the presenter view says "Detour: Reader · Vlachas 2020 p. 7" [Back]. Back: the window returns
│                 where it was and the slides come back at the same slide
├─ P10.9.2 Presented  Present (not Practice) keeps what was shown when it ends: .presented\<date_time>\ (live figures
│                 frozen, the ink on its slides). ▾ › Presented: each one (when, minutes, slides reached): click to
│                 view · ⤴ PDF · + New deck from this
├─ P10.10 Feedback a page in the presenter view for typed lines and handwriting together (Present and Practice).
│                 Click on it: a line of text there (or just type while it has the keys; "TODO:" lines show amber);
│                 P or ✎ (a stylus always): write and draw · E: erase strokes · Ctrl+Z: undo. Each line or stroke is
│                 filed by the slide shown when it was started; "Slide n" dividers mark where each slide's part
│                 starts. While it has the keys (amber ring) arrows don't change slides; Esc gives them back. When the
│                 talk ends and something was written: a note "Feedback · <deck> · 15 Dec" ("Practice feedback · …")
│                 in the deck's project, a ## Slide n · <title> section per slide (its thumbnail and the ink side by
│                 side, then the lines; to-dos as P5.17), opened beside the deck. The deck bar then shows ☰ Feedback
│                 15 Dec (Ctrl+Alt+F) to open the latest
├─ P10.8 Tray     things gathered for a deck, each with a note. Add to deck… (leader o a, or right-click) on: a
│                 note's selection, table or picture; a picture or CSV in the notes list; a passage in the Reader
│                 (and the selection bar's Deck button: a quote with its citation and page); a region of a page
│                 (leader r d: drag a box; the picture with paper and page as its source); a ticket on the Board.
│                 Picker: slide decks last edited first, the last one used first and pre-selected (Enter), type to
│                 narrow, + New deck… (linked to this project); then the note (Enter adds, Esc adds without one);
│                 toast "Added to …" [Open deck]. In the editor: the tray button (Alt+T, a count on it) shows a
│                 column beside the thumbnails (open by itself when it has things and the editor is ≥ 1000 px
│                 wide): rows with a picture or the kind's icon, the note in bold, where it came from (click: go
│                 there), when. Drag a row onto the slide (put where it's released; the note goes into the slide's
│                 speaker notes, <aside class="notes">); ▸ makes a slide after this one (title = the note, the item
│                 fitted below); × removes (Ctrl+Z puts it back). Used rows fade; 🗑 n clears them
└─ P10.6 Stage: a talk = one world + a path of beats + a script (design and rationale: docs/04-stage.md)
   ├─ P10.6.1 Bar      [←] name {Canvas | Script} [↶ ↷] [+ Insert ▾] [● Rec] [✦ Director ▾] [Ask Claude…]
   │                   [⟲ Versions] [Export ▾ single HTML · handout PDF · video (.webm, paced by the last rehearsal
   │                   or the script) · Read mode · folder] [▶ Present ▾ from this beat ·
   │                   audience only · Read]
   ├─ P10.6.2 Outline  (left, ☰) beats in number order (scenes bold, builds indented, beats outside the cut faded;
   │                   right-click: renumber, cuts, delete) · frames (click flies there)
   ├─ P10.6.3 Canvas   the talk itself, live (stage.js ?mode=edit). Wheel pans, Ctrl+wheel zooms at the pointer,
   │                   Space/middle-drag pans; click selects (frame: its label, or click again), Shift adds, drag on empty
   │                   space = marquee, drag moves (snaps to siblings and the frame: edges + centres; Ctrl = no snap),
   │                   Alt-drag copies, 8 handles resize (Shift keeps shape), double-click edits text / zooms into a
   │                   frame, Enter edits, Del, arrows nudge, Ctrl+D, Ctrl+A. Path overlay (P): each beat's camera as a
   │                   numbered rectangle, joined by the route; click one to go. G ghosts (hidden elements at 16%),
   │                   I interact (clicks go to live elements), Shift+1 fit, 0 100%. Tools row: ☰ ☝ ◌ ⌁ ⤢ zoom% · beat
   │                   chip · ‹ › · [◎ Camera here] (C) [+ Build] (Ctrl+Enter) [+ Scene] (Ctrl+Shift+Enter) ⚙
   │                   Drops: images from Explorer / VS Code / the clipboard history (live if in your folders), text, links → iframe
   ├─ P10.6.4 Inspector {Element | Beat | Talk}. Element: L T W H, on screen from/until (+ Appear at / Leave at this
   │                   beat / Always), effect chips (fade rise drop left right scale pop blur wipe reveal draw type count
   │                   stagger), classes, base style, Camera → this, order, duplicate, edit text, delete, Make it live…,
   │                   Polish… Frame: label, background, tilt. Beat: name, script, camera (Set to view / selection · Keep
   │                   previous · Look), transition chips (fly glide cut dip whip), ms, pad, tilt, seconds, auto-next,
   │                   spotlight on/off, set / css JSON, delete. Talk: title, subtitle, target minutes, theme variables
   │                   (colour pickers), cuts (rename, delete)
   │                   ● Rec (R): moves, resizes, nudges and inspector geometry go into the current beat's css (held from
   │                   it on), not the base layout: animate by posing, like auto-keying
   ├─ P10.6.5 Timeline cut chips with their lengths [+ cut] · rehearsed m:ss · planned m:ss / target + budget bar · − +
   │                   (time zoom, Ctrl+wheel) [+ beat]. Ruler (drag = scrub the camera through the talk) · scene bands
   │                   (whole numbers) · beat blocks to time scale with thumbnails, transition glyph, seconds (planned →
   │                   rehearsed, coloured bar), drag to reorder (renumbers by midpoint: 2 → 2.5), right-click menu ·
   │                   lifetime bars (dope sheet) for elements with data-in / data-out: drag either end to retime
   ├─ P10.6.6 Script   the whole talk as text: scene headings, a thumbnail + number per beat, the script (Georgia,
   │                   auto-height), seconds, drop from / add to the cut, "+ 2.5" between beats; Draft N missing / Tighten
   │                   with Claude
   ├─ P10.6.7 Keys     every action is a command (palette, cheat sheet): Stage: … (see docs/04-stage.md); keys work
   │                   while focus is in the editor, the canvas forwards the keys it doesn't use
   ├─ P10.6.8 Present  audience window (full screen on the second display, if any) + presenter window (NOW / NEXT live,
   │                   script teleprompter, elapsed · this beat · vs plan, cut, Reset clock, Save rehearsal → the
   │                   timeline, Audience window, beat strip sized by time). Keys: → Space PgDn next · ← back · O
   │                   overview · / G go to · 2.5 Enter · ⌫ return from a detour · C cut · P presenter · D ink · X clear
   │                   · L laser (mirrored to the audience) · B . black · W white · F full screen · R read · ? help
   ├─ P10.6.9 Read     the talk as an article: script on the left, the live world on the right following the scroll
   ├─ P10.6.10 Versions .history\ (one per editing burst, last 100): list → live preview → Restore (undoable)
   └─ P10.6.11 Director recipes (draft the script, 5-minute cut, notes → talk, tighten the visuals, make it live, prepare
                       for questions, find the story) prefill Ask Claude, which goes to the talk's own Claude Code session
```
**Decks (P10.5)** are plain HTML so both you and Claude Code can work on them: `stage\<name>.deck\` holds
`index.html` (one `<section class="slide">` per 1920 × 1080 slide, the presenter script inline), `assets\` (frozen
images) and `DECK.md` (the few conventions, for Claude). The editor changes only what you touch; a change made outside
(Claude, VS Code) reloads it. **Images**: drop files (Explorer, VS Code), photos from the clipboard history, note images or paste a
screenshot. A file in your code or research folder is linked **live** (`data-live="code:…"`): the deck shows it as it
is now, in the editor and while presenting, so a regenerated figure updates; **❄ Freeze** copies it into `assets\`
(and **↻ Live** links it again). Pasted images and files elsewhere are frozen. **Present** serves the deck on
`http://127.0.0.1:4880/…` (← → Space, F full screen, O overview, number + Enter). **Export**: one self-contained HTML
(every image inside, live ones as they are now), a folder copy to work on elsewhere (live images frozen, the link kept
as `data-origin`), or a PDF (one slide per page). **Import PowerPoint** recreates text boxes (size, bold / italic,
colour, alignment, bullets), pictures, positions and slide backgrounds; ask Claude to polish the rest. **Ask Claude**
sends the request, with the deck's path, the slide and the selected element, to the deck's own Claude Code session: a
new Claude pane (ST.5 copy) the first time, so other chats are never touched, with `claude` started automatically;
follow-ups go to the same session while it is open. **Undo / redo** (↶ ↷, Ctrl+Z / Ctrl+Y) covers every edit,
including adding, duplicating and deleting slides.

### P11 · Board
Jira-like, far shallower: four fixed columns, no assignees, sprints, points, epics or workflows.
```
P11
├─ P11.1 Columns  {Backlog | To do | Doing | Done}; drag cards between and within columns
│                 Done keeps the last two weeks, older fold into "+N done earlier"
├─ P11.2 Card     KEY (e.g. MX-12) · ▲ high · [→ promote] · ☆/★ star · title · type tag · #labels · ☑ 2/5 · ⎇ commits
│                 · ↗ references · 📱 made on the phone; drag a clipboard-history row onto it → reference + quote
├─ P11.3 Detail   beside the columns (wide pane) or instead of them (narrow): title · column · ★ · {Task|Bug|Idea}
│                 · ▲ High · labels · description · References (click → back
│                 to the source) · Commits · Activity · [Copy] (its key: a card in a note; D32) ·
│                 [→ Claude] · Delete (to Recently deleted, D32) · right-click a card: Copy · Delete
│   description   written as it shows, like a note with fewer features: - bullets, - [ ] checkboxes (click to
│                 tick), 1. lists (Tab / Shift+Tab indent), $inline maths$, [links](url), `inline code`, paper /
│                 ticket chips, tables (P5.15, live ones too); no pictures, maths blocks or whole-line cards. Saved as you go and when you leave it.
│                 Esc leaves the box (Ctrl+Enter too); the next Esc closes the ticket. Same box in O9 New ticket
├─ P11.4 Filter   words, #label, *star, !high
├─ P11.5 Commits  any commit in the project's code folders mentioning KEY is listed; "fixes KEY" (closes, resolves)
│                 moves it to Done once; [+ Link commit] picks from recent commits
└─ P11.6 When     optional ⏰ Remind and ⚑ Deadline, set in the detail or already in O9 New ticket
                  pill in words: "Today, 17:00" · "Tomorrow, 9:00" · "This Friday (5th Dec), 17:00" ·
                  "Next Monday (8th Dec), 9:00" · "Mon 12th Jan, 17:00" (year only when far off) + "in 2 days" · ×
                  presets below it (In 1 h, This evening, Tomorrow 9:00, Monday 9:00 · Today / Tomorrow / Friday
                  17:00, In a week); click the pill → picker: type ("fri 5pm", "next mon", "in 2h", "12 jan",
                  "end of week") with a live preview · presets · three weeks of days from this week (‹ › later) ·
                  times (working start, 12:00, 14:00, working end / start, 12:00, end, 23:59, or hh:mm) · [Set ↵];
                  a day alone gets the working day's start (reminder) or end (deadline); presets follow them too
                  (End of day, Tomorrow 9:00 … with the settings' times; "Tomorrow" is the next working day, so
                  Monday on a Friday, also for Snooze); days off are dimmed in the picker
                  Remind: at that time a notification (Windows when mille-X is behind, a toast inside it); the card
                  turns yellow until it's seen (card opened, notification clicked, [Seen]); [Snooze 1 h] [Tomorrow]
                  Deadline: reminded before it, by how far away it was when set (Settings › Windows › Board, ~10% left):
                  ≤ 4 h → 15 min · ≤ 1 day → 1 h · ≤ 1 month → 1 day · ≤ 2 months → 3 days · further → 1 week;
                  and inside working time (Settings › Windows › Board, default Mon–Fri 9:00–17:00): one that would fall
                  outside comes earlier, at the end of that working day or the working day before (Saturday →
                  Friday 17:00; never before it was set);
                  the card is red from that reminder until it's done ("overdue" after the deadline);
                  a reminder can't be after the deadline (refused; later days greyed in its picker); moving the
                  deadline before an existing reminder deletes the reminder and says so
                  a deadline under 15 min away gets a rotating joke ("That's now!! Less kanbanning, more doing!")
                  card foot: within 3 h a countdown (⏰ in 40 min), otherwise the day (⚑ due Fri 17:00,
                  ⚑ due Next Mon 9:00, ⚑ due 12th Jan) · ⏰ reminder when it's up · ⚑ overdue
keys (board active, not typing): arrows select · Enter open · [ ] previous / next column · Shift+↑↓ reorder ·
S star · C copy commit prefix · K send to Claude Code · R remind · D deadline · / filter · Esc close detail ·
Ctrl+V new ticket from clipboard
leader b: b board · n new ticket · w open starred · p promote starred · c copy starred commit prefix
```
Tickets are plain `.md` files (`projects\<slug>\tickets\MX-12.md`, YAML frontmatter + markdown), editable in VS Code.

### P12 · Calendar
One calendar for the whole account (not a project's), on the laptop (Alt+-), the phone and the iPad. Made for the
next week or few weeks; months ahead work, years ahead are rare.
```
P12
├─ P12.1 Entry    icon of its type · time (or none: all day) · title; the project's colour down its left edge and as a
│                 faint tint (none: account-wide); ticket deadlines ⚑ (red when overdue), ticket reminders 🔔 (yellow
│                 while ringing), done tickets ✓ (history); an all-day span shows on each of its days (↳ carries on);
│                 right-click (laptop): an event → Copy (a chip in a note) · Delete (to Recently deleted); a ticket's
│                 date → Copy the ticket · Remove the deadline / reminder (D32)
├─ P12.2 Week     the next seven days from today (default), a double line where a new week starts (before Monday);
│                 wide → seven columns, tall (portrait, phone) → seven bars; what each entry shows follows the room:
│                 icon, time, title → the title under its time → a card (time range, two-line title, project, ticket,
│                 notes), chosen by the column width and the busiest day · Month · [‹ Today ›] by seven days (a
│                 month); the wheel / trackpad scrolls through time (week: a day per notch; month: a month per flick);
│                 today marked, past days dimmed; click a day → new event on it; click an entry → P12.4 / P12.6
│                 (selecting an event only highlights it); drag an entry to another day → moved, keeping its time
│                 · drag any entry (agenda too) onto a note → an event's chip / a ticket's card there (P5.14; laptop)
├─ P12.3 Agenda   day by day from today ("Today", "Tomorrow", "This Sunday", "Next Monday" + date), empty days folded
│                 into "3 days with nothing on"; the phone's main view
├─ P12.4 Event    Enter saves from anywhere in the form (a time or length field first takes what you typed), not in
│                 its notes; a picker's own Enter stays in the picker
│                 title box that reads times ("Lunch with Sam fri 1pm", "Paper due 12 jan", "Group meeting tue 10 for
│                 2h": day, time, length and type follow, with a live preview) · type {Meeting | Call | Social |
│                 Deadline | Exam | Talk | Teaching | Focus time | Travel | Admin | Sport | Health | Music | Art |
│                 Birthday | Reminder | Other}, each with its icon, colour and defaults (length, reminder, all day) ·
│                 three weeks of days (‹ ›), a bar under busy days · {All day | Morning 8–12 | Afternoon 12–17 |
│                 Evening 17–21 | Night 21–24 | 9:00 | 12:00 | 14:00 | 17:00 | 20:00} · Length (or Days for all day) ·
│                 exact: date · start time · length ("45", "1h30", "2.5h") → end shown · Remind {None | At
│                 the time (On the day: the working day's start) | 10 / 30 min | 1 h | 1 day | 1 week before} ·
│                 Repeat {Once | day | weekday | week | two weeks | month} until … · Skip this one · Project {None |
│                 each, in its colour} · notes · [bin] (to calendar\_trash\) [Cancel] [Add ↵ / Save Ctrl+↵]
├─ P12.5 Done     (H, the ribbon button) a passing look, not remembered: it opens over the top and pushes the
│                 week / month / agenda down whole (dimmed, partly out of sight, never squashed); a click on it, Esc,
│                 back (phone / iPad) or Done again closes it. What got done, as a density graph: x = time up to now (today at the right),
│                 y = tickets done per day, smoothed (Gaussian, ~½ / 1½ / 7 days wide); each project a stacked band in
│                 its colour, so the top edge is the total; a tick along the bottom per ticket; weekends shaded ·
│                 {Week | Month | Year} (remembered, Month by default) · "54 done +21 vs prev. month" · project key
│                 with counts (hover one → the others dim) · hover / tap → crosshair: the day's count, total and per
│                 project (a year: that week's); click / tap again → that day. In the grid, each day gets a tally
│                 of ticks in project colours; done tickets list on their day
├─ P12.6 Ticket   a ticket's deadline / reminder from any project: when, project, [+1 day] [+1 week] [Tomorrow]
│                 [−1 day] [Remove] · [Open the ticket] (switches project on the laptop)
└─ P12.7 Toolbar  quick add box (Enter adds it straight away when it has a time and stays put, highlighted; otherwise
                  opens P12.4); while a new event's form is open the box isn't shown, and + Event carries what's
                  typed into the form's box (one box) · ‹ Today › · range · {Week | Month | Agenda} · Done · project
                  filter chips (hide / show each). Phone: {Week | List} (the week as seven bars, or two weeks over
                  the day-by-day list)
keys (calendar active, not typing): N type an event · T today · [ ] earlier / later · W week · M month · A agenda ·
H done history · Esc close the panel; anywhere: Ctrl+Alt+E new event · leader a: a open · n new · h history
```
Events are one JSON file each in `<research root>\calendar\<id>.json` (OneDrive syncs them; phone edits never clash
with the laptop's). Event reminders notify like ticket reminders (a system notification when mille-X is behind, a
toast inside it; clicking opens the event), once each (remembered per computer).

## 7. Companion devices

Offline-first web apps (PWAs) served by the laptop. Open the address once in Safari, Share › Add to Home Screen;
they run full screen. No Xcode needed.

What each app is for, and so what it shows first, is in `docs/05-companion.md`.

### D1 · iPad (read and annotate)
```
D1  sidebar {Read · Board · Notes · Library · Claude} · [Add iPad note] · Follow laptop · [Capture] · ⋯ (folds away
    while reading). Add iPad note: [Blank] [Lined] [Squared] → new paper (P2.6) made on the laptop, opened here
├─ D1.1 Pairing       QR from T.5 (or ⋯ › Scan QR code)
├─ D1.2 Reading list  "open on laptop" + items sent with Ctrl+I + items marked Reading; every PDF is in Library
├─ D1.3 Reader        laid out like a notes app, fewer buttons, icons not words. Top: sidebar · title · search · undo ·
│                     redo · spring (P4.7) · Pages (icon menu: a blank or lined page before / after the one in view, or Split: tap
│                     a PDF page where it should open and a strip of blank or lined paper is set in there, the page
│                     carrying on below it; drag the strip's ↕ arrows for its height (what's written on it stays
│                     put), × asks "Remove strip and contents?" [bin] [×] (a tap elsewhere is no; Undo also brings it back); strips aren't counted as pages) · page n/N (the paper's chapters, tap to go there; insert blank / lined /
│                     squared pages after any page; remove inserted ones) · Open the PDF (share icon: save or share it from iOS). Tool row: pen · highlighter (drawn as a chisel-tip marker in the colour in use) · eraser · lasso · laser · text · picture (a photo, a file or the camera, placed in the middle of the page in view, selected so it can be moved or resized) · Maths ▾ (calculator,
│                     compasses, π), then the tool's settings. Tap the tool in hand again to put it down: nothing
│                     in hand, the Pencil scrolls and pinches like a finger (the lasso no longer switches kind on a
│                     second tap). Settings: colours (tap to use; tap the one in use to change it), three sizes
│                     (tap to use; tap the one in use for a slider showing the size in mm on the paper's page; no
│                     Done button, tap anywhere to close), and for the pen solid/dashed and plain/arrow/double
│                     arrow (each shows every option, the one in use in orange; a tap moves on; hold the arrow
│                     button for the arrowhead length, in mm, ↺ back to 40% of the first heads). Pen dashes run
│                     from the start of the line with a fixed dash and gap, so the dashes already drawn never
│                     change while drawing (the last may be cut short); graph edges fit theirs to the length.
│                     Arrowheads are open (two strokes from the tip). Highlighter: freehand (ink) or on the text
│                     (one button showing both, the one in use in orange): on the text, a Pencil drag marks whole words
│                     from where it lands, as the laptop's selection does, and lifting saves a real highlight (the
│                     laptop's kind: in Yours, groups, Claude's context; a tap alone doesn't highlight; pages without
│                     text get ink). Eraser: three sizes, a dotted ring shows its
│                     area while erasing; it also removes text highlights (the laptop's too). Hold still at the end of a stroke → straight line (within 10° of a multiple of 45°, it snaps to it). Lasso: freeform or
│                     rectangle (two icons beside it); a freeform lasso stays open (no line back to the start)
│                     until the pen lifts; what it takes: {Whole items only (default) | Anything touched} (two icons
│                     beside the kinds). Laser (after the lasso): {dot | line}; a small glowing dot under the Pencil
│                     (white-hot centre, soft halo), or a smoothed line behind it shading from rose to red-orange at
│                     the nib, the glow breathing slowly; whole until the Pencil lifts, then it fades (going down again before it's
│                     gone brings the line back and carries on); nothing kept. Pages menu › Fine Pencil (test, off by default; the page
│                     reloads): while the Reader is open (only there), the page laid out at half scale and the app zoomed ×2 (CSS
│                     zoom: drawn at full resolution), so Safari's whole-pixel Pencil positions are twice as fine (the raw ink logs carry `fine`; icon line widths are
│                     kept as they are, Safari otherwise draws them twice as thick under zoom; a page left narrower than the
│                     window after a turn is given its width outright and noted in the laptop's log). The selection's bar (icons, act on lift, Pencil or finger): Cut · Copy ·
│                     Duplicate · Colour (the pen colour in use) · Transform · (Tidy, with graph points) · Delete;
│                     drag inside to move (smooth: follows the Pencil exactly); Paste (icon beside the lasso's kinds).
│                     Transform: handles on the selection: corners scale evenly (from the opposite corner), the
│                     side handles in one direction, the round handle below turns it (snaps to each 45°, the angle
│                     shown); the selection is drawn as it will be while dragging, saved on lift (one undo). Its
│                     bar adds: line thickness scales too (on by default; off keeps line widths, point sizes and
│                     text size) · mirror left–right · mirror top–bottom. Text boxes ($maths$). Search: every
│                     match marked, ‹ ›. Hold a finger still on a page (½ s; not a palm, nor while the Pencil is
│                     writing) → a menu there: Paste (what was copied last, where you held: a picture from another app →
│                     a picture on the page, text → a text box, ink copied with the lasso → that ink; iOS asks with its
│                     own Paste button first) · Text (a text box here) · Split (a blank strip here). Pictures are kept
│                     small (≤1400 px) inside the annotations, so they sync with the ink and show on the laptop too;
│                     the lasso moves, scales and deletes them.
│                     Pencil draws: its samples are cleaned as they come (repeats dropped, Safari's whole-pixel
│                     steps smoothed, faster when the pen moves fast; pressure smoothed), the stroke is painted
│                     straight into its own layer in the same frame (no app redraw while drawing), drawn on a
│                     little to where the nib is going (along the curve it's on; less on small, squiggly writing,
│                     where a guess would stray), and smoothed both ways when the pen lifts (perfect-freehand
│                     draws it); one finger scrolls, two pinch and pan together (the page holds still under the pinch and
│                     stays where it lands, however quick: Safari's own scrolling is held while pinching). After a zoom, pages are drawn
│                     again one or two at a time, the one in view first; zooming out keeps a drawing that's
│                     already sharp enough. The laptop draws all of it the same. Only the Pencil draws; a finger
│                     never does (buttons take either). With a tool in hand the reader scrolls the page for a
│                     finger itself (with a glide), so a finger resting on the page never stops the Pencil.
│                     Page scrubber on the right edge (as P4.2): drag it with a finger or the Pencil to run through
│                     the paper, page and chapter shown beside it.
│                     What's in hand is remembered (tool, colour and size of each, dashed, arrows, text size).
│                     With a paper open the sidebar slides over it (tap the paper to close) rather than narrowing
│                     it; a real change of width (turning the iPad) keeps the same place in view.
├─ D1.6 Graph mode    Maths ▾ › Graph: Point · Edge (tap two points, or drag between them; empty space makes a
│                     point, as Fusion's lines) · Move (edges follow) · Label ($maths$, beside the point) · Paint ·
│                     Delete (a point takes its edges) · → (directed) · size slider (five stops: points and edges
│                     together, and it resizes the cluster in hand) · Tidy (the points glide into place), all as
│                     icons. Points are solid dots. A hint for the tool shows for a moment when it's picked. Tap
│                     Maths again (or a tool) to leave.
├─ D1.4 (removed 4 Dec 2026) GoodNotes round trip: not needed; a PDF can be opened, shared or imported instead
├─ D1.5 [Follow laptop] what the laptop's Reader opens, opens here
├─ D1.7 Same place   [tolaptop] in the Reader's top bar: the laptop's Reader opens this paper at the same page and
│                     height (flash where it lands). Mirrored by [On iPad] / I in the laptop Reader (P4): the iPad goes
│                     there within a sync (≈4 s). The place = page + how far down it, at the reading line (35% down the
│                     view, as the spring); an added page counts as the end of the page before it, a split page as one.
│                     Icons: laptop and iPad on a diagonal, the arrow pointing at the one that will move.
├─ D1.8 Live follow  Hold that button (or Shift+I on the laptop): the other device keeps following this one. It
│                     zooms out when it starts; the leader sends its view when its scrolling stops; the follower
│                     moves only when that view is off its screen: a glide, or a jump when it's more than three
│                     screens away; a new paper on the leader opens on the follower. Ends when you scroll or pan
│                     the follower yourself (zooming doesn't), or press either button again. The button pulses
│                     green while it's on. Passed on at once (laptop: IPC; iPad: /api/track long poll).
└─ (later) ink notebooks: blank/grid pages attached to an item or thread → P5 Ink
```

### D2 · Phone
```
D2  tabs {Board · Calendar · ＋ · Notes · Claude · Library} · ⋯ {sync, shelf, scan QR to pair again}
├─ D2.6 Board        one column at a time {To do · Doing · Done · Backlog} (all four on the iPad) · tap a card:
│                    [Start] [Done ✓] [Back], ☆ star, description; ⋯ edit, priority, type, move · ＋ new ticket
├─ D2.10 Calendar    P12 on a touch screen: quick add box · two weeks of days (dots in project colours, red dot:
│                    overdue; ‹ › by a week; tap → that day in the list) · agenda from today · ribbon button → P12.5
│                    · tap a day / ＋ → P12.4 in a sheet · tap a ticket's date → P12.6; the iPad shows the laptop's
│                    weeks grid with {Weeks | Month | Agenda}; changes queue offline (DS.2)
├─ D2.7 Notes        find · read (markdown, maths, pictures) · ＋ quick note · [+] add to the end · ⋯ edit the
│                    whole note (a clash with the laptop keeps both)
├─ D2.1 ＋ Capture    text → {Note | Ticket | Inbox} (links default to Inbox) · D2.2 Voice · D2.3 Photo
├─ D2.9 Claude       paste a reply / conversation / share link → a claude-… note in the project, [ ] + ticket,
│                    [ ] then ask Claude Code on the laptop · Ask Claude Code + its last lines · saved chats ·
│                    "Send to mille-X" Shortcut (share sheet → POST /api/share)
└─ D2.8 Library      {Papers | Recent (the laptop's trail) | Bibliography} · status · Read PDF / Open link ·
                     \cite · BibTeX · on the iPad's list
```
Not on the phone: code, Overleaf, presentations, the map, layouts.

### DS · Sync, offline and the shared shelf
```
DS
├─ DS.1 Offline   app shell cached by a service worker; data in IndexedDB
│   works offline: reading sent/pinned PDFs, Pencil ink, ink pages, captures, the shelf
│   needs the laptop: opening anything not yet on the device
├─ DS.2 Sync      automatic when the laptop is reachable; laptop is the master copy
│                   outbox: tickets, notes, Claude chats, status changes queue as operations, each applied once
│                   (by id) when they arrive; /api/state is one snapshot (unchanged → 204)
│   ink is saved as a list of changes (draw, erase, move); erase and undo work as normal, devices never
│   overwrite each other (the laptop's Reader saves highlights only and keeps the ink on disk as it is). The
│   iPad reads the open paper's ink (and the laptop's highlights) again every few seconds and when it comes back (unchanged → 204), with its
│   own unsent changes laid over, so nothing can be on the laptop but not on the iPad; reading never deletes · notes and captures keep history · status in T.5 · [Sync now]
├─ DS.3 Connection  default: Tailscale (HTTPS ….ts.net, no certificates, works away from home)
│                   Devices › Secure address › [Tailscale app | Without admin]: the installed app (installing it
│                   needs admin), or mille-X's own tailscaled run as you in userspace mode (no admin, driver or
│                   network extension; built with Go into mille-X's settings folder, or from a folder you choose;
│                   starts and stops with mille-X; [Sign in] opens Tailscale's login) · `tailscale serve` works the same
│                   without it: plain HTTP by name, http://mille-x-<computer>.local:4321 (multicast DNS answered
│                   by mille-X): the same address, so the same Home Screen app and pairing, on every shared Wi-Fi;
│                   Devices › [By name | By number] (number = this Wi-Fi only, for networks that block names)
│                   one responder per network interface (Windows otherwise answers out of a virtual adapter);
│                   the QR code opens the number with ?name=…: the page moves to the name if the device reaches
│                   it (GET /ping), else stays on the number (⋯ says which); lookups show in Devices › Recent
│                   fallback: same Wi-Fi + local certificate installed once per device
│                   (an HTTPS-hosted app, e.g. GitHub Pages, still can't sync with an HTTP laptop)
├─ DS.4 Pairing   T.5 › [Pair new device] → QR → open on device → Add to Home Screen
│                   The Home Screen app has its own storage on iOS (not Safari's), so the manifest's start_url
│                   carries the pairing code (served only to a page that already has it); an unpaired Home Screen
│                   app says to delete the icon and add it again from the QR code · [Scan QR code] in the app
│                   pairs again from a photo of the code (a live camera needs HTTPS)
├─ DS.6 Diagnostics  Devices › Recent: page opened (with / without / with an old code), unpaired calls,
│                   device connected (also in the log, [DS]) · ▸ Can't connect? checklist: same Wi-Fi (uni
│                   Wi-Fi blocks device-to-device), test in Safari, old Home Screen icon, changed address,
│                   university-managed iPad, laptop awake
├─ DS.7 Updates    the laptop serves the app; the page carries its build, sync reports the laptop's, and the app
│                   reloads itself when they differ (not while typing or drawing: when it's next opened)
├─ DS.8 Computers  Devices › Computers sharing the research folder: each computer running mille-X notes itself
│                   in .millex/computers/ (every 5 min); "last here hours ago" while it's on = OneDrive isn't
│                   syncing the two (its additions, merges and deletions won't arrive)
├─ DS.9 Widget     ⋯ › Home Screen widget: what's pressing at a glance, on the Home Screen or Lock Screen of the
│                   iPad / iPhone. Web apps can't have iOS widgets, so the free Scriptable app draws it: one [Copy script]
│                   button (GET /api/widget.js: address and pairing code filled in; the sheet stays open, nothing leaves the app) → paste into Scriptable →
│                   add a Scriptable widget. It reads GET /api/widget every ~15 min (iOS decides) and keeps the last
│                   copy when the laptop is away ("laptop away · 3 h ago")
│                   Now        every project's board: overdue › reminder ringing › inside a deadline's warning ›
│                              Doing (★ first) › high priority › the top 3 of To do; a deadline still to come
│                              shows beside it
│                   Coming up  deadlines and reminders in the next 14 days not already in Now, soonest first
│                   Runway     the board widget at every size (Home Screen): a "late" column (overdue deadlines),
│                              then today and the next 6 days, every project and the calendar together. Ticket
│                              deadlines = squares, reminders = rings (the project's colour; ringing = filled yellow,
│                              overdue = red), events = bars (the event type's colour); what's over today left out;
│                              a ringing reminder from an earlier day sits on today; too many for a column: "+N"
│                   sizes: small = the most pressing line (late / ringing / due › the next timed thing › what
│                   you're doing) + the runway + "Nothing late · 2 ROM reminders Mon" · medium = the top ticket
│                   of Now large (label, title up to 3 lines, project) and "Next" on the left, the runway with
│                   dates on the right · large = header "This week", the runway with day names, what you're doing,
│                   then the days listed (Late, Today, Sun 6…) · extra large (iPad) = the runway across, the days
│                   on the left, Now on the right · small and medium leave out the header (room) · Lock Screen:
│                   inline = the total ("3 reminders · 1 doing") · rectangular = "Project: counts" per project ·
│                   circular = count of Now. Tap a row = that ticket (in Safari: ?section=board&ticket=KEY; iOS
│                   can't open a Home Screen web app from a link), an event = the calendar
│                   Summaries  every project with something on it, most pressing first, in its colour ("1 overdue ·
│                              3 reminders · 1 deadline · 1 doing"; reminders and deadlines = the next 14 days):
│                              used by the Lock Screen
│                   Calendar   the same script with Parameter "calendar": the calendar's next 14 days (P12.3 agenda:
│                              "Today", "Tomorrow", "This Sunday (6th Dec)"…, days with nothing left out, what's over
│                              today left out): time · type mark (👥 📞 ⚑ 🔔…) · title, the project's colour as a bar;
│                              overdue deadlines red, ringing reminders yellow · small = what's next + the next 2 days
│                              counted ("Tomorrow · 2 events · 1 deadline") · medium = 3 days counted beside the next 4 ·
│                              large = 11 · extra large = two columns · Lock Screen = the next 1–3 ("Tomorrow 10:00 …") /
│                              how many today. Tap = the calendar (a deadline or reminder: its ticket)
│                   run in Scriptable: a sheet asks which to preview (Board | Calendar)
│                   the script updates itself: /api/widget says the script's version (a hash of its code); an older
│                   script fetches /api/widget.js and writes it over its own file (used from the next refresh, asked
│                   for a minute later) · Parameter: anything with "cal" in it, quotes or not
└─ DS.5 Shared clipboard history (instead of a shared clipboard)
    laptop → phone  the history syncs; tap a card = copied to the phone's clipboard
    phone → laptop  [Paste from clipboard] → the history (iOS asks "Allow Paste"); on the laptop, Ctrl+⇧+V
    other apps      optional Apple Shortcut "Send to mille-X" in the share sheet / on Back Tap: opens the app
                    with the content, which files it (queued if offline). PWAs can't be iOS share targets.
```

## 8. DV · Developer panel

```
DV  [</>] bottom-left under the rail · Ctrl+Shift+D · bottom drawer (~470px)
├─ header  build name · version · commit · OS · screen · [Show spec IDs] (DV.4) · [Reload Dev build]
├─ DV.0 Button       red badge = errors since last look
├─ DV.1 Logs         main process, every pane, companions; {All | Errors | Warnings | Actions} · search
│                    line: time · level · source (e.g. P4 Reader, IPC, sync) · message; errors expand to stack
│                    [Copy errors] → markdown
├─ DV.2 Report to Claude {Bug | Feature | Tweak} + free text, context auto-attached (checkboxes):
│     screenshot taken before the panel opened · where I am (layout, focus panes, spec IDs on screen) ·
│     picked elements (spec ID, component, source file:line, props/state) · pane state (item, page, selection,
│     scroll) · last 50 actions · recent errors + stacks · spec sections for the IDs · version/commit/OS/screen
│   [Pick element] hover shows spec IDs (pink tags), click to add (several allowed)
│   [Copy for Claude] markdown + screenshot · [Send to Claude Code] writes .millex/dev/reports/<date>-<slug>.md
│   + .png into the mille-X repo and opens a Claude Code pane there with "Read that report and fix/build it"
│   [Save for later] report list; optional GitHub issue
├─ DV.3 Report this now  Ctrl+Alt+R anywhere: freeze screenshot + state, then open DV.2
├─ DV.4 Dev view    spec-ID tags over the real app
├─ DV.5 Safe self-editing  stable build (research) + Dev build (repo, hot reload); promote with one command;
│                          Dev backs up the index before schema changes · while stable is open, promote builds into
│                          mille-X.next and stable shows "Update ready" [Restart]; Restart (or just closing it) swaps
│                          the new version in, a few seconds (the old one kept for rollback)
└─ DV.6 Messages from Claude Code  a card at the top right (Claude mark · from · time · branch · text
                           · [Merge & build] · [Open VS Code] · ×), kept until dismissed; a system notification too when mille-X
                           isn't in front. Claude runs `node scripts/notify.mjs "…"` (e.g. "Feature implemented,
                           ready to merge/build"), which drops <settings>/messages/<id>.json; dismissed → seen/.
                           Several stack in one card's space: newest on top, older ones peek out under it;
                           [2/4] steps to the next older one, the bin clears them all.
                           So VS Code can stay closed while Claude works. [Merge & build] (Claude sends it with
                           notify.mjs --merge when that's the next step): mille-X merges the branch into main where
                           main is checked out, typechecks and builds while you keep working (progress on the card),
                           then [Restart]; a conflict or type errors undo the merge and say why [Try again].
```

## 9. Integration matrix

| Tool | Level | How | UI |
| --- | --- | --- | --- |
| Web, blogs, LinkedIn | Inside | Chromium view + mille-X bar | P3 |
| arXiv / DOI | Inside | Detect, fetch PDF + metadata | P3.3, O2 |
| YouTube | Inside | Video items, transcript, timestamp clips, notes at time | P3.5 |
| Local PDFs, .md, .txt | Inside | By path, opened in Reader | P2, P4 |
| Paywalled papers | Inside | University sign-in in browser profile; download caught | P3.4 |
| Overleaf | Inside | Embedded + .bib sync | P7 |
| Claude Code | Inside | Terminal pane, subscription | P8.2 |
| claude.ai | Inside | Embedded web view + context hand-off | P8.3–4 |
| Claude on phone | Import | Paste into phone capture / shelf | D2, DS.5 |
| VS Code | Bridged | Open at file:line + small extension | P6.3 |
| GitHub repos | Inside | Items; browse or clone | P6.1 |
| Snippets | Inside | Snippets folder | P6.1 |
| iPad | Inside | Companion PWA | D1 |
| Clipboard | Inside | Clipboard history (Ctrl+⇧+V), persistent, with source, synced | SH, DS.5 |
| Zotero / Research Rabbit | Import | .bib / RIS import | P2.1 |

## 10. Key flows (the design test)

If any step forces the user out of mille-X or into copy-paste, the design is wrong.

- **F1 Rabbit hole:** Reader (A) → hover [n] → Open (B, opened from A; T.3 shows A › B) → link to blog → Browser
  "Opened from: B" → Save → Clip selection → Ctrl+← to Notes → drag clip in (backlink) → Map Threads: A → B → blog
  → Name this thread.
- **F2 Paper → code → Claude:** right-click paper → Open code (repo in P6) → clip lines → P8 Hand over context →
  ask Claude Code for a minimal reimplementation → Open in VS Code.
- **F3 Phone → laptop:** ask Claude on phone → copy → D2 paste, attach to trail → laptop L badge + shelf "From
  phone" → drag into the thread's note.
- **F4 Writing up:** P10 New from thread → P7 Insert cite → .bib syncs via P9 → present the same outline as web
  slides on localhost.
- **F5 Fix mille-X:** something breaks → Ctrl+Alt+R → type one line → Send to Claude Code → Dev build hot-reloads
  → promote to stable.
