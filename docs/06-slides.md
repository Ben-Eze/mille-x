# 06 · Slides: weekly decks in Outputs (plan, approved for building)

Status: **being built** (15 Dec 2026), phase by phase (§ Order of work). The user approved the direction and answered
the open questions below. Read `CLAUDE.md`, then this file, then `docs/01-interface.md` § P10 and § P5 (Notes) before
writing code.

This extends the **classic slide deck** (P10.5, `panes/outputs/deck/`). It does **not** touch Stage talks (P10.6),
except to reuse Stage's presenter windows. A deck stays a plain HTML folder that Claude Code and VS Code can edit
(`stage\<name>.deck\index.html`, `assets\`, `DECK.md`; see `src/main/decks.ts`).

## Goal

The user makes a short presentation every week (supervisor or group meeting). They want the core of PowerPoint, as
smooth and reliable as PowerPoint, plus what only mille-X can do. The four points below come from the user:

- They gather material while they research: right-click a figure, table or passage, add a one-line note ("show this
  key result"), and it waits in the deck's tray until they build the slides.
- Figures stay linked to their image files and update when a plot is regenerated.
- During the talk, a slide can link to a place in mille-X (a paper at a page, a note…). A **Back to presentation**
  button stays visible until they return.
- During the talk, they take feedback in one box, typing and handwriting mixed.

**The bar is "SUPER SMOOTH and reliable"** (the user's words). Prefer fewer features that never glitch to many that
sometimes do. Every phase below must meet the requirements in § Quality before it's called done.

**Take inspiration from Figma** (the user, 15 Dec 2026) for how the canvas feels: hover outlines, smart guides with
measured equal gaps (red), the size label under the selection, Alt to measure distances to another object, Ctrl to
stop snapping, and Figma's keys (Alt+A / D / H left · right · centre, Alt+W / S / V top · bottom · middle,
Alt+Shift+H / V distribute, Ctrl+G / Ctrl+Shift+G, Ctrl+] / Ctrl+[ order, Ctrl+Shift+L lock).

## Decisions already made by the user

| # | Question | Answer |
| --- | --- | --- |
| U1 | One deck per week, or one long deck? | **The user chooses.** "Add to deck" lists the most recent decks first; scroll or filter to pick any other one; "+ New deck…" at the end |
| U2 | Present vs practice | **Both, and easy to choose between** (two buttons side by side). Only **Present** saves a frozen copy of the deck as presented. Practice saves nothing |
| U3 | Feedback box on laptop or iPad first? | **Laptop first.** iPad remote + Pencil come later |
| U4 | Export to PowerPoint? | **No: PDF only for now** (exists) |
| U5 | Live links to code (snippets kept in sync with source files) | **Dropped as too complex.** The live link that matters is **image files** (see P10.5.10). Code can still be pasted as a frozen code block |
| U6 | When does a live image warn? | **Only when its file is deleted** (no "out of date" checks). Checked in the background on load; must not add lag |
| U7 | Files on remote computers over SSH | **Future work** (§ Future work), not in the phases |

## User stories

**Gathering, while researching**
1. Reading a note, I right-click a figure › **Add to deck ▸** and pick "Group meeting 15 Dec" (top of the list, the
   most recent). A box asks for an optional note; I type "show this key result" and press Enter. It's in that deck's
   tray. I didn't leave the note.
2. The same for a table in a note, a CSV, a passage selected in a note or in the Reader, a picture in the Reader
   (a region of the page), a ticket on the board, a plot file in the Notes file list.
3. When I open the deck, the tray shows everything I collected, with my notes and where each came from. I drag one
   onto a slide, or click **Make a slide** (a new slide with the item placed and my note as the speaker note), or
   remove it.

**Building**
4. I type on a slide as in Notes: bullets (Tab indents), numbered lists, bold, italic, `$maths$` and `$$…$$`,
   picture → LaTeX, my LaTeX macros, paper / ticket / event chips, small tables, inline code.
5. I add a regenerated plot as a **live** image. I re-run my script: the slide shows the new plot. If the file is
   deleted (or moved), the slide keeps the last good version and shows a warning arrow until I fix the link
   or freeze it.
6. I draw two boxes and an arrow between them; moving a box, the arrow follows.
7. I select three pictures, **Align top**, **Distribute horizontally**. While dragging, guides snap to other objects'
   edges and centres and to equal gaps.
8. I copy a slide (or a group of objects) from last week's deck and paste it into this week's: same place, same look.
   Text pasted from another app comes in clean.
9. Slide numbers, date and footer come from the deck's theme; I don't place them by hand.
10. I add a link on a slide to a paper at page 7 (or a note, ticket, event, another slide).

**Presenting**
11. I click **Present**: the slides go full screen on the projector (the second display, if any) and my laptop shows
    the presenter view: this slide, next slide, speaker notes, timer, feedback box. **Practice** opens the same but
    keeps nothing.
12. I click the paper link on a slide: mille-X shows the paper at page 7 on the audience screen, and a **◀ Back to
    presentation (slide 7)** button floats on top. I can wander (open a note, scroll) and the button stays. Clicking it
    (or the key) returns to slide 7.
13. While someone comments, I type in the feedback box and sketch with the mouse in the same box. Each entry is filed
    under the slide showing at that moment. Arrow keys typed in the box don't change slides.
14. When I end the talk, the feedback becomes a note, "Feedback · Group meeting · 15 Dec", one section per slide
    with a thumbnail. A "TODO:" in it can become a ticket (P5.17), as in any note.
15. Next week, the copy saved when I presented still shows exactly what I showed, even though the live plots have
    changed since.

## Spec IDs (new)

Add these to `docs/01-interface.md` § P10 as each is built (they're the contract between docs and code):

```
P10.5   Deck editor (exists)
├─ P10.5.1  Selection     several objects: Shift+click, marquee, Ctrl+A; group / ungroup; lock; rotate
├─ P10.5.2  Arrange       align (left · centre · right · top · middle · bottom; to each other, or to the slide when one
│                         is selected), distribute (horizontal · vertical), order (front · forward · backward · back)
├─ P10.5.3  Guides        snapping while dragging/resizing: slide edges and centres, other objects' edges and centres,
│                         equal gaps (shown as measured gaps, as in PowerPoint/Figma); Ctrl = no snap
├─ P10.5.4  Clipboard     cut · copy · paste objects and slides (within and across decks), duplicate (Ctrl+D, Alt-drag),
│                         paste formatting (Ctrl+Alt+C / Ctrl+Alt+V), clean paste from other apps, images from clipboard
├─ P10.5.5  Text          text boxes run the Notes editor (markdown source); format bar
├─ P10.5.6  Format bar    floats beside the selection: the controls that apply to what's selected
├─ P10.5.7  Shapes        rectangle, rounded rectangle, ellipse, triangle, line, arrow, callout; text inside; fill,
│                         outline colour, width, dash, arrowheads
├─ P10.5.8  Connectors    lines/arrows whose ends stick to shapes (8 anchor points), straight or elbow; follow on move
├─ P10.5.9  Images        PNG, JPG, GIF (animated), SVG, WebP; crop, rounded corners, border, shadow, replace
├─ P10.5.10 Live images   linked files: update when the file changes; deleted → last good copy + ⚠
├─ P10.5.11 Slides        layouts, theme (fonts, colours, logo, footer: number · date · text), hide slide, sections,
│                         slide sorter (grid), speaker notes
├─ P10.5.12 Builds        "appears on click" per object (fade), in order; nothing fancier
├─ P10.5.13 Jump links    links to places in mille-X (and to other slides)
├─ P10.5.14 History       versions (autosaves, commits with a message) compared A → B per deck and per slide
├─ P10.5.15 Snapshots     tickets / calendar / note section blocks, frozen when inserted, ↻ Refresh from source
├─ P10.5.16 References    a references slide made from the papers cited in the deck (the Bibliography pane's style)
├─ P10.5.17 Sources       where each object came from (paper page / region, note, ticket, file, web), previewed
│                         on hover and gone back to in one click
├─ P10.5.18 Cards         tickets, notes, references, events and clips dragged in show as cards that link back
└─ P10.5.19 Zoom          Ctrl+wheel / pinch / Ctrl+= − 0, Shift+2 to the selection; pan with the wheel or Space-drag
P10.8   Deck tray        things collected for a deck, with a note each; Add to deck ▸ (everywhere)
P10.9   Present / Practice  in mille-X: audience window + presenter view; presented copies
├─ P10.9.1 Detour        a jump link opens the place in mille-X; ◀ Back to presentation floats until you return
└─ P10.9.2 Presented     .presented\<date-time>\ copies (Present only): list, view, PDF, "New deck from this"
P10.10  Feedback box    typed + handwritten notes during the talk, filed by slide → a note afterwards
```

## Features in detail

### P10.8 · Deck tray (gathering)

**Add to deck ▸** is a right-click submenu (and a command with a key, e.g. leader `o d`) on:

| Where | What goes in |
| --- | --- |
| Notes: an image in a note (P5.8), a file in the list (image, CSV) | the image (live link if it's a file in the research/code root), the CSV as a table |
| Notes: a table (P5.15) | the table as markdown (a live table stays live if it's a CSV table; ticket tables become a snapshot, P10.5.15) |
| Notes: selected text | the markdown of the selection (maths, chips kept) |
| Reader: a selected passage | a reference card (quote + citation, as P5.11) |
| Reader: a region of a page | the picture (PNG) + the citation and page as its source |
| Board: a ticket | a snapshot of the ticket card (P10.5.15) |
| Code / Explorer: an image file | the image as a live link |

The submenu: decks newest first (last edited), about 8 visible, scrolls; a filter box at the top (type to narrow);
**+ New deck…** at the bottom (asks a name; linked to the current project, P10.7). The last deck used is first and
pre-selected so "right-click › Add to deck › Enter" is the fast path.

After choosing the deck, a small popover at the pointer: **Note for the deck (optional)** `[ show this key result ]`
· Enter adds · Esc adds without a note · a toast "Added to Group meeting 15 Dec" with [Open deck].

**Storage:** `stage\<name>.deck\tray.json` (atomic write) + `tray\` for copied files:
```json
{ "items": [ { "id": "t1a2", "added": "2026-12-15T09:12:00Z", "note": "show this key result",
  "kind": "image|table|text|quote|ticket|csv", "src": { "live": "code:figs/err.png" } | { "file": "tray/t1a2.png" },
  "md": "…", "from": { "label": "Lorenz-96 sparse.md", "open": "note:projects/l96/notes/l96-sparse.md#h2" } } ] }
```

**In the deck editor:** a **Tray** panel (a column beside the thumbnails; collapsible; badge with the count). Each row:
a thumbnail, the note in bold, where it came from (click: go there), when. Actions:
- drag onto the slide (dropped where released; the note goes into the slide's speaker notes, appended)
- **Make a slide** (new slide after the current one: layout "title + content", title = the note, the item placed and
  fitted)
- **Remove** (× on hover; Ctrl+Z restores)

A tray item used on a slide stays in the tray, marked "used" (faded), until removed; **Clear used** empties those.

### P10.5.5 · Text with the Notes editor

Every text box (and the text in a shape) edits with the **same CodeMirror editor and extensions as Notes**
(`src/renderer/src/components/notesLive.ts`: `notesLive()`, toggles `toggleBold`, `toggleBullet`, `toggleNumbered`,
`insertInlineMath`, `insertMathBlock`, `setHeading`, …), so it gets, for free and identical to Notes:
- bullets, numbered/lettered/roman lists, Tab / Shift+Tab indent, headings
- bold, italic, underline, strike, inline code, links (P5.9)
- inline and display maths (KaTeX), LaTeX macros (P5.6), **picture → LaTeX** (P5.7, `state/imgLatexJobs.ts`)
- paper / ticket / event chips (P5.12), reference cards (P5.11/P5.18), small tables (P5.15)
- text drag (`components/textDrag.ts`), the right-click format menu (P5.10)

Slide-only additions, in the format bar (P10.5.6) and as commands: font size (A− A+ and a number), font, text colour,
highlight, alignment (left · centre · right · justify), vertical anchor (top · middle · bottom), line spacing,
**shrink text to fit** (on by default for content boxes: the font scales down so text never overflows; the bar shows
the scale, e.g. "92%").

**Format on disk.** The box keeps its markdown source **and** the rendered HTML, so the deck presents and exports
without the editor and Claude can read it:
```html
<div class="box text" data-id="b12" data-md style="left:…">
  <script type="text/x-mx-md">- Error drops **4×** with $\lambda = 0.1$</script>
  <ul><li>Error drops <strong>4×</strong> with <span class="katex">…</span></li></ul>
</div>
```
Rendering uses the same code as the Notes preview (`components/Markdown.tsx`) so maths, chips and tables look the same.
KaTeX CSS and fonts must be available offline to the deck (served by the deck server; copied into the deck on folder
export; inlined in the single-HTML export). Update `DECK.md` (written by `decks.ts`) so Claude edits the markdown
script, not the rendered HTML. If a change made outside changes the rendered HTML but not the script, keep the HTML
(the box becomes a plain HTML box, editable as today) and log it; never lose the outside edit.

Older boxes (no `data-md`) keep today's contenteditable editing; a command converts one to markdown.

*As built (phase 3):* the format bar is the editor's second row, not floating (selecting never moves the slide, as
in phase 1); with text selected, object alignment folds into one button and text alignment, vertical anchor and line
spacing share a paragraph menu, so the row fits a 700 px editor. Citations render as "(Author Year, p. N)". The
source hash and the rendering hash are kept in `data-md` to tell which one was changed outside. Highlight is left for
later.

*As built (phase 4):* shapes are drawn with a tool, as in Figma: pick it (R, O, L, Shift+L… or Shapes ▾ / Arrow in
the insert bar), drag on the slide; a click gives the usual size, Enter puts one in the middle. Shapes are markdown
boxes (text in them is P10.5.5), the svg redrawn at the box's size from `--fill` / `--stroke` / `--sw` / `data-dash`.
Lines and arrows are the connectors (one kind of object): ends in `data-p`, stuck ends in `data-from` / `data-to`; a
line not stuck anywhere is just a free line. Crop uses `object-view-box` (exports to PDF correctly; only Chromium
browsers show it cropped outside mille-X). Image corners / border / shadow and shape fill / outline are menus in row
2. The thumbnail strip now scales its slides to fit when the tray narrows it (a phase 2 bug).

### P10.5.10 · Live images (the main live link)

Today: `data-live="code:…"` / `"research:…"`, served from `/@live/…`, ❄ Freeze copies it into `assets\`
(`decks.ts`). Make it robust:

- **Always a last good copy.** Whenever a live image loads successfully, the deck keeps a copy in
  `assets\live\<hash>.<ext>` and records it on the element: `data-good="assets/live/…" data-good-mtime="…"`.
- **States.** The only warning case is a **deleted** file (the user's decision: nothing about "out of date"):

  | State | When | Shows |
  | --- | --- | --- |
  | live | the file exists | the file as it is now |
  | missing | the file is gone (deleted, moved, renamed) | last good copy + ⚠ |
  | frozen | ❄ by the user | the copy, no link checks |

- **Checking in the background, never in the way.** The deck opens and draws at once, every live image showing its
  last good copy (or the file, served lazily). Then, off the render path, one batched async check of all linked files
  in the main process (`fs.promises.stat`, a few at a time) reports the missing ones; their ⚠ appears when the answer
  arrives. After that, the linked files are watched (the deck server's watcher, one per folder, not per file) so a
  deletion or a regenerated plot shows within a second. Opening a 50-slide deck must not get slower; no check runs on
  the UI thread, none blocks typing or dragging. The same check runs (already done, so instant) before Present.
- **A plot being rewritten** by a script (the file briefly empty or half-written) isn't an error: keep showing the
  previous version until the new one has loaded completely, then swap. No ⚠ for this.
- **⚠ warning arrow**: a small amber badge at the image's top-right corner, **in the editor only** (never on the
  audience screen, never in exports). Also on its slide's thumbnail and in the pre-flight check before Present.
  Hover says "File deleted: figs/err.png"; click opens: **Relink…** (pick the file; also suggests files with the same
  name in the roots) · **Freeze as is** · **Remove**. If the file comes back, it goes live again by itself.
- Supported: PNG, JPG, GIF (animated: plays), SVG (rendered as an image, stays sharp), WebP.
- Exports and **Present** copies use the shown version (live or last good), never a missing image.

### P10.5.1–4 · Selecting, arranging, clipboard

As PowerPoint/Keynote/Figma users expect:
- **Select:** click; Shift+click adds/removes; drag on empty slide = marquee; Ctrl+A all on the slide; Esc clears;
  Tab / Shift+Tab cycles objects. Double-click a group enters it.
- **Move / resize / rotate:** drag; 8 handles (Shift keeps the shape; images keep their shape unless Shift); a rotate
  handle (Shift snaps to 15°); arrows nudge 1 px (Shift: 10). Multi-selection moves and resizes as one.
- **Guides (P10.5.3):** as described in the spec list; red lines + gap labels (Figma's); under 1 frame of lag.
- **Arrange (P10.5.2):** align, distribute, order, group (Ctrl+G) / ungroup (Ctrl+Shift+G), lock (locked: can't be
  selected by click; unlock from the right-click menu or the slide's object list).
- **Clipboard (P10.5.4):** Ctrl+X/C/V for objects and for slides (in the thumbnail strip). Paste on the same slide
  offsets by 20 px; on another slide or deck, same place. Copy across decks carries frozen images and live links.
  Pasting from other apps: images → image; HTML/text → a clean text box (markdown via the same conversion Notes uses
  for paste). Paste formatting: copy one object's style, apply to others.
- **Right-click menu** on objects and slides with all of the above (registered commands, so keys/palette/cheat sheet
  come from the registry, `src/renderer/src/commands/defaults.ts`).

### P10.5.7–9 · Shapes, connectors, images

- Shapes are **inline SVG** inside a `.box` (crisp at any size, editable by Claude): `<div class="box shape"
  data-shape="rect|round|ellipse|tri|line|arrow|callout">` with fill/stroke/width/dash as CSS variables on the box.
  Text inside a shape uses P10.5.5.
- **Connectors:** `data-from="b12:e" data-to="b14:w"` (object id + anchor). Rerouted whenever either end moves
  (straight, or elbow with one or two bends). Dragging an end over a shape shows its anchors; release attaches.
  Deleting an attached shape leaves the connector's end where it was.
- **Insert bar:** + Text · + Image · + Shape ▾ · + Arrow · + Table · + Equation (a text box with `$$ $$`).
- **Image tools:** crop (handles on the image; stored as `object-view-box` or a wrapper with overflow hidden: pick
  what exports to PDF correctly), round corners, border, shadow, **Replace image…** (keeps place and size).

### P10.5.11–12 · Slides, theme, builds

- **Layouts:** Title · Title + content · Two columns · Section · Picture + caption · Blank. A layout places
  placeholder boxes; it's not a binding master (changing the layout later re-places only untouched placeholders).
- **Theme** (deck-wide, in `<style id="theme">`, which exists): fonts, colours (bg, text, muted, accent), logo
  (corner), **footer**: slide number, date (the deck's date, or today), free text. Hidden on the title slide.
- **Hide slide** (skipped when presenting, faded in the strip), **sections** (named dividers in the strip),
  **slide sorter** (a grid of all slides, drag to reorder, multi-select).
- **Speaker notes** under the slide (they exist as the inline presenter script; give them a proper editor using the
  Notes editor, collapsible).
- **Builds:** right-click › Appears on click (1, 2, 3…): fades in on the next → while presenting. A number badge in
  the editor. Nothing else (no motion paths, no transitions besides a short fade between slides).

### P10.5.13 · Jump links

Any text can link (the link box, Ctrl+Alt+K, as P5.9: Ctrl+K stays the palette; type words in its address and it
suggests places) to a place in mille-X as well as a URL. Picker: papers (+ page), notes (+ heading),
tickets, calendar events, files in Notes, another slide of this deck. Stored as normal links with mille-X schemes,
reusing what notes already understand: `cite:key#page=7`, `ticket:MX-12`, `[[Note title]]` → `note:…`, `event:…`,
`#slide-5`. In the editor: Ctrl+click goes there (as in notes). While presenting: see P10.9.1.
Reuse the openers: `openSmart` (`components/SmartChips.tsx`), `openItem` (`state/open.ts`), `openRef`
(`state/tickets.ts`), `revealEvent` (`state/calendar.ts`).

### P10.5.15–16 · Snapshots and references

Because live code/data blocks were dropped (U5), tickets, calendar ranges and note sections go in as **snapshots**:
rendered HTML frozen at insertion ("as of 15 Dec" in small type under it, editor only), with **↻ Refresh** in the format
bar that re-renders from the source (one undo step). Insert from + Insert ▾ (Tickets matching a filter · This week's
calendar · Upcoming deadlines · A note / section) or from the tray. Don't build automatic updating for these.

**References slide:** + Slide ▾ › References: the papers cited on the slides (chips, reference cards), formatted with
the project's citation style (the Bibliography pane's `format`). It's a snapshot too, with ↻ Refresh.

### P10.9 · Present and Practice, inside mille-X

Today a classic deck presents in the system browser (`deck:present` → `shell.openExternal`, `decks.ts`). That breaks
the north star; replace it with mille-X windows, reusing Stage's (`present()` in `src/main/stage.ts`: an audience
`BrowserWindow`, full screen on the second display if there is one, and a presenter window on the laptop).

- **Bar:** `[▶ Present] [Practice]` side by side (+ ▾: from this slide · audience only). F5 Present, Shift+F5 from
  this slide, a separate key for Practice. Both run the same windows.
- **Pre-flight** (both): live images checked (P10.5.10); if any ⚠, a short line in the presenter view "2 figures' files
  were deleted: showing their last good copy" with [Show]. Never blocks.
- **Presenter view:** current slide (large), next slide, speaker notes (scrollable, font size ±), elapsed / clock,
  slide n of N, the feedback box (P10.10), slide strip. Keys as Stage (P10.6.8): → Space PgDn next, ← back, number
  + Enter go to, B black, W white, L laser, D ink (draw on the slide, mirrored to the audience), X clear ink, Esc end.
- **Present only:** when the talk ends (Esc, or closing the windows), save **P10.9.2 Presented**: a frozen copy in
  `stage\<name>.deck\.presented\2026-12-15_1002\` (index.html + every live image frozen + the ink drawn, as a layer
  per slide). The editor's Present ▾ › Presented lists them: view, export PDF, **New deck from this** (built: next to
  the ways to present, rather than a separate ⋯). A practice run saves nothing (feedback: see P10.10).
- Built (phase 5): the presenter view is a mille-X window (React), so P10.10's feedback box can use the Notes editor;
  keys pressed on the audience window drive it; a save during the talk shows at once on both screens.

### P10.9.1 · Detours (Back to presentation)

Clicking a jump link while presenting:
1. The audience screen shows **mille-X itself** at that place: move the main mille-X window to the audience display
   (or, on one screen, hide the audience window); the place opens in the focus area (the Reader at the page, the
   note at the heading…).
2. A **◀ Back to presentation · slide 7** pill floats at the top centre of mille-X (always on top of the panes,
   never covering the pane headers' buttons; draggable sideways). It stays while the presentation runs, whatever
   the user opens.
3. Clicking it, or the key (Ctrl+Shift+F5, and Backspace when focus isn't in a text field, like Stage's ⌫ "return
   from a detour"), brings the audience window back at the same slide and the mille-X window back where it was
   (bounds, layout).
4. The presenter view meanwhile shows "Detour: Reader · Vlachas 2020 p. 7" and its own [Back] button; the timer runs.
5. Ending the presentation removes the pill.

### P10.10 · Feedback box

In the presenter view (Present and Practice), a panel: one page where **typed text and handwriting live together**.

- **Type:** click anywhere on the page (or just start typing when the box has focus) → a text line at that spot.
  Plain text with the Notes editor's basics (bullets, bold, "TODO:").
- **Write / draw:** press the pen toggle (P) or hold the pen/stylus: strokes with mouse, trackpad or pen. Reuse the
  stroke smoothing from the iPad ink (`src/renderer/src/companion/penTrace.ts`, `fine.ts`). Eraser (E), undo (Ctrl+Z).
- **Filed by slide:** every entry (text line or a burst of strokes) records the slide number shown when it started.
  A thin divider with the slide number appears on the page when the slide changes.
- **Keys:** while the box has focus, keys go to it (arrows don't change slides); Esc leaves the box (then keys drive
  the slides again). A visible focus ring shows which one has the keys.
- **Afterwards:** when the talk ends, if anything was written, a note is created in the deck's current project:
  `notes\Feedback · <deck title> · 15 Dec.md`, one `## Slide n · <slide title>` section per slide with feedback,
  the slide's thumbnail, the typed lines, and the ink of that section as an SVG image beside the note
  (`notes\Feedback · … \ink-n.svg`). It opens beside the deck editor. To-dos in it behave as P5.17 (Convert to
  ticket). Practice runs: the note is titled "Practice feedback · …"; nothing is saved if the box was left empty.
- **Next week:** the deck editor shows the deck's latest feedback note as a link in its bar ("Feedback 15 Dec"), so
  the user can address it.
- *As built (phase 6):* the box is a free page (`present/Feedback.tsx`) under the speaker notes; a slide's part starts
  below everything written so far (its divider is drawn when the first thing is written there; a click above it puts
  the line just below). Typed lines are plain text (markdown in the note). The note's pictures are in
  `notes\images\feedback-<deck>-<date_time>\` (slide-n.png, drawn in a hidden window with every build shown;
  ink-n.svg), so the notes list stays clean; deck.json keeps the list of feedback notes (`feedback`), which the deck
  bar's button and Ctrl+Alt+F open.
- **Later (U3):** the iPad companion as a remote (current/next slide, next/back) with the same feedback box for the
  Pencil, synced to the presenter view.

### P10.5.17 · Sources

*As built:* an object keeps where it came from: `data-source` (`paper:<id>#<page>`, `note:<name>`, `ticket:<key>`,
`file:<path>`, `url:<address>`), `data-source-label`, and for a region cut from a page `data-source-region` (x, y, w, h
as fractions of the page). Set when something is placed from the tray (its `from`) or a file is dropped or copied in
from outside the folders; a live image's `data-live` (or a frozen one's `data-origin`) is its source already. DECK.md
tells Claude to keep and add them. Right-click ▸ Source (with a preview beside the menu: `CtxItem.preview`), the ↗
button in row 2 (preview on hover) and Alt+Shift+G go there. For a figure from the code folder the preview also names
the script that writes it (the code folder searched for the file's name, nearest first): one click opens it at that
line. The code viewer (P6.2) shows pictures.

*Lines (P10.5.8, revised):* an end snaps to an anchor only within 14 px of it; elsewhere it's free. Ctrl pins it to the
exact point of the object under it (`data-from="<id>:@fx,fy"`, fractions of the unturned box; it leaves by the
nearest edge for elbows); Ctrl+click or right-click on an end pins it where it is, or lets go.

### P10.5.18 · Cards on slides

*As built:* what's dragged in from mille-X keeps what it is. A ticket, note, reference or event becomes a text box
whose markdown is its card line (as in a note: `[MX-12](ticket:MX-12)`, `[[Title]]`, `[@key]`, `[Title · when](event:…)`)
and which renders as a card in plain HTML (kind and colour, key / status / date, title, one line under it), with
`data-go` to where it came from: Ctrl+click in the editor, a click while presenting. A clip from the shelf is a quote
with its reference (from a paper; the quote links to the passage) or with a link back (a page); a link clip is the
reference's card when the library has it. The card shows things as they were when drawn; editing the box draws it
again. A strip beside a selected (or hovered) card: ↗ to where it came from, its look (as the slide, light, dark,
see-through) and black & white (right-click too; `data-card="dark mono"` on the box, styled by `<style id="mx-cards">`).
Fixed: a plain click on a card followed its `ticket:` / `cite:` link in the window, which Windows offered to open with
an app; links on drawn slides are never followed by the window now, and main hands Windows only web, mail and a few
app links (`openExternal` permission, window-open handler).

### P10.5.19 · Zoom

*As built:* Ctrl+wheel / pinch zooms around the pointer (up to 10× the fitted size); Ctrl+= / Ctrl+- step through
150, 200, 300… %; Ctrl+0 or Shift+1 fits; Shift+2 fits the selection. Zoomed in, the wheel moves the slide, as does
Space-drag or the middle button; a % button in the corner fits it again. Everything (handles, guides, typing, crop)
works at any zoom.

### P10.5.14 · Versions

As Stage (P10.6.10): an `.history\` snapshot per editing burst (last 100), list → preview → Restore (undoable).
Every write atomic (write temp, rename); a change made outside (Claude, VS Code, OneDrive sync from the other
computer) reloads without losing local unsaved edits (merge by object id, or keep the local version and save the
outside one as a version, saying so).

*As built (history):* the versions list is a timeline as in VS Code's: Now, then commits (Ctrl+Shift+S, a message;
never pruned) and versions changed outside; autosaves (on close, and once a day while edited, only if changed) and the
state before a restore are hidden unless asked for (S), in grey. A live image's `data-good-hash` (its decoded pixels,
hashed when its good copy is kept) decides "updated" (`.history\log.json` says which;
`<ts>.html` each, written atomically). Any two are compared (A old, B new, B = Now by default) as git compares files
and Office compares documents: per deck (slides matched by `data-id`, order by longest common subsequence, so a move
is one slide moved; deleted / added / modified / moved / updated / same) and per slide (objects matched by id: where,
turn, size, look, text, picture). Text is compared word by word on the text as drawn, and the changed words marked
inside the box as it's drawn (tables, maths and formatting kept). Animate plays A → B (objects and slides moving to
their new places). Changes are taken back per object, per slide or whole (Restore A), each an ordinary undoable
edit. Code: `deck/history/` (`diff.ts` pure and unit tested, `extract.ts` the DOM side, `DeckHistory.tsx`). Loading
a deck gives a slide copied with its ids (Claude duplicating one) ids of its own.

## Quality: what "super smooth and reliable" means here

Check these in every phase:
- Dragging, resizing, rotating and snapping at full frame rate (render the selection overlay outside the slide's
  shadow root; don't re-serialise the document during a drag; write once on release).
- Typing in a text box never lags, and never moves the box or reflows other slides.
- Every action undoable (Ctrl+Z / Ctrl+Y), including tray, theme, layout and connectors, in one step each.
- Nothing is lost: autosave after each change, atomic writes, versions; a crash mid-edit loses at most the last
  keystroke batch.
- No modal dialogs for editing; popovers and the format bar instead. Every action is a registered command with a key
  (non-negotiable 6), shows in the palette and cheat sheet, and carries its spec ID (`data-spec-id`).
- Works at the user's laptop size (1280 × 800 CSS px) and with the editor in a side column (narrow): the tray and
  thumbnails collapse.
- Presenting shows exactly what the editor shows (same CSS, fonts, maths, images).

## Order of work (one branch per phase; each one usable when merged)

1. **`feat/p10-deck-foundation`**: split `DeckEditor.tsx` (762 lines) into `panes/outputs/deck/*` (model, selection,
   overlay, toolbar, thumbnails); P10.5.1–4 (multi-select, align, distribute, guides, group, rotate, lock, clipboard
   incl. across decks); P10.5.10 (last good copy, ⚠ for deleted files, background check); P10.5.14 (versions).
2. **`feat/p10-deck-tray`**: P10.8 (Add to deck ▸ in Notes, Reader, Board, file lists; note popover; tray panel;
   Make a slide).
3. **`feat/p10-deck-text`**: P10.5.5–6 (Notes editor in text boxes, format bar, maths, picture → LaTeX, chips;
   on-disk format; DECK.md updated).
4. **`feat/p10-deck-shapes`**: P10.5.7–9 (shapes, connectors, image tools, GIF/SVG).
5. **`feat/p10-present`** (done): P10.9 (Present / Practice in mille-X windows, presenter view, pre-flight, presented
   copies), P10.5.13 + P10.9.1 (jump links, detours with Back to presentation), P10.5.12 (builds).
6. **`feat/p10-feedback`**: P10.10 on the laptop.
7. **`feat/p10-weekly`** (done): P10.5.11 (layouts, theme, footer, hide, sections, sorter, speaker notes), P10.5.15
   (snapshots), P10.5.16 (references slide), "New deck from last" (+ New ▾ › New deck from… the most recent deck:
   copies it, date moved on, tray empty).
8. Later: see § Future work (iPad remote and Pencil feedback, SSH links, .pptx).

For each phase: update `docs/01-interface.md` (P10) and `docs/02-features-and-integrations.md`; add unit tests for the
pure parts (the deck model: parse/serialise round trip, align/distribute maths, connector routing, live image states,
tray.json); extend `--selftest` with a sample deck (make it, add text / shape / image / tray item, copy-paste,
freeze, present and end, feedback note written). Test quietly: `npx electron . --sandbox --hidden` (never steal
focus, never the real clipboard or browser); screenshots with `npm run shots`. Follow `CLAUDE.md` for branches,
commits (spec IDs in messages) and `node scripts/notify.mjs` when a phase is ready.

## Still open (build the default, list it when done)

| # | Question | Default to build |
| --- | --- | --- |
| O1 | Where does a tray item's note go when used? | Appended to that slide's speaker notes |
| O2 | Practice feedback | Saved as "Practice feedback · …" only if something was written |
| O3 | Detour on one screen | Hide the audience window, bring mille-X to the front as it was, pill on top (built) |
| O4 | Footer numbers with hidden slides | Hidden slides aren't numbered: the audience sees 1, 2, 3… (the strip keeps every slide's place) |
| O5 | "Date moved on" | The next meeting on the same weekday, on or after today (15 Dec → 22 Dec; weeks missed are skipped); the deck's date is the footer's, else one in its title or name, else when it was saved |
| O6 | Snapshot "Tickets matching a filter" | Six sets to pick from (in progress · starred · to do · done this week · high priority · all open) rather than a typed filter |
| O7 | References order | IEEE: first cited first; other styles: alphabetical |

## Future work (not in the phases above)

### Links to files on remote computers (SSH)

The user does most of their computing over SSH on remote machines (e.g. a cluster or a lab workstation), so the
plots they want on slides are often **there**, not on this computer. Later, a deck should be able to link to a file on
a remote computer the same way it links to a local one:

- **A remote root.** Settings › Storage › Remote computers: a host as in `~/.ssh/config` (alias, or user@host), using
  the system `ssh` / `sftp` with the user's own keys and agent (mille-X stores no passwords; open-source only; works
  with Windows' built-in OpenSSH). Each remote computer gets a name and one or more folders.
- **The link:** `data-live="ssh:<name>:/home/user/l96/figs/err.png"`, alongside `code:` and `research:`. Picked with
  Relink… or + Image › From a remote computer (a small file browser over SFTP).
- **Fetching:** the main process copies the file over SFTP into a local cache (`.millex/remote-cache\`, per machine,
  never in OneDrive) and the deck shows the cache. The last good copy rule (P10.5.10) applies, so a slide always shows
  something, even when the remote can't be reached.
- **Background, never laggy:** one persistent SSH connection per host (multiplexed), opened after the deck has
  drawn; files checked by modification time in one batched command over that connection, fetched only when changed;
  polled every 30–60 s while the deck is open (no remote file watching needed), and once before Present.
- **States:** as P10.5.10 (amber ⚠ when the remote file is deleted), plus **unreachable** (no network, VPN down,
  host asleep): the last good copy with a grey ⚠, "can't reach <name>: showing the copy from 14 Dec".
- **Beyond decks:** the same remote roots could later serve Add to deck ▸ (an image file on the remote, through a
  remote file list or VS Code's remote session, P6.6) and note images (P5.8), so the whole of mille-X can point at
  files that live on the SSH machines.

### Other later items

- The iPad companion as a remote with Pencil feedback (U3).
- Export to PowerPoint (.pptx) (U4).

## Code map (where to start)

| What | Where |
| --- | --- |
| Deck editor (select, move, resize, text, images, undo, slides) | `src/renderer/src/panes/outputs/deck/` (`DeckEditor.tsx`, `model.ts`, `dom.ts`, `Overlay.tsx`, `Thumbs.tsx`, `deck.css`) |
| Outputs pane, + New menu | `src/renderer/src/panes/outputs/Outputs.tsx` |
| Deck format, server, live images, export, PDF, pptx import, present | `src/main/decks.ts`; runtime in `src/shared/deckRuntime.ts` |
| Stage presenter windows to reuse | `present()` in `src/main/stage.ts`; Stage keys in `docs/04-stage.md` |
| Notes editor and its extensions | `src/renderer/src/components/notesLive.ts`, `Markdown.tsx`, `noteTables.ts`, `noteImages.ts`, `noteCards.tsx`, `SmartChips.tsx`, `textDrag.ts`; menus `panes/notes/NoteMenus.tsx` |
| Picture → LaTeX | `src/renderer/src/state/imgLatexJobs.ts`, `components/mathocr/`, `src/main/mathocr.ts` |
| Right-click menus | `src/renderer/src/components/ContextMenu.tsx` (`openCtxMenu`); Reader, Board, Notes, Calendar panes use it |
| Openers for jump links | `components/SmartChips.tsx` (`openSmart`), `state/open.ts` (`openItem`), `state/tickets.ts` (`openRef`), `state/calendar.ts` (`revealEvent`), `components/noteTables.ts` (`goToTable`) |
| Commands, keys | `src/renderer/src/commands/defaults.ts` |
| Ink (strokes) | `src/renderer/src/companion/penTrace.ts`, `fine.ts` |
| Citations / bibliography | `src/main/bib.ts` |
