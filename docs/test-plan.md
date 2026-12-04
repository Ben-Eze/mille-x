# Test plan · branch merges

A checklist for testing features after they were merged into `main` without being tried first. Tick the boxes in
VS Code or in mille-X Notes (it renders `- [ ]` as checkboxes). Newest merge round first.

---

## Round 2 · 30 Nov 2026 (later) · `feat/code-vscode` merged; `feat/board` waiting

### Branch record

| Branch | Spec | Branch tip | State |
| --- | --- | --- | --- |
| `feat/code-vscode` | P6.6 | `75f3d6b` | **Merged** into `main` as `7788dd7`. Conflicts: `src/main/index.ts` (kept GoodNotes, merge and search registrations, took the branch's `startServer` host argument), `server.ts` imports, README. |
| `feat/board` | P11, T.7, O9 | `5a3ad88` | **Not merged** (has `main` merged in, so it merges cleanly). Try it: `npm run try -- feat/board`. |

Checked before merging `feat/code-vscode`: typecheck clean · `npm test` passes · `--selftest` passes.
Checked on `feat/board`: typecheck · `npm test` (incl. the ticket format tests) · `--selftest` (ticket files, phone
replays, commit linking, "fixes KEY", moving back) · a scripted run with real mouse drags and key presses (15/15) ·
phone capture → ticket over HTTP · the VS Code routes over HTTP · screenshots at 1280×800.

### 13 · VS Code inside the Code pane (P6.6, `feat/code-vscode`)
- [ ] Code pane header has a **VS Code | Simple** switch; first time shows a licence consent card
- [ ] First start downloads the VS Code server once (uses your installed VS Code); later starts are quick
- [ ] Workspace = the project's code folders + snippets; switching project switches the folders
- [ ] Simplified layout: Explorer + editor + a terminal; no activity bar, minimap, menus or Copilot chat
- [ ] Python and Jupyter notebooks (`.ipynb`) open and run
- [ ] A `file:line` shelf card (Send to ▾ › open) opens that line in the embedded VS Code
- [ ] Keys: inside VS Code only Alt+number, F11 and Ctrl+Shift+Space reach mille-X; Ctrl+P, Ctrl+S etc. are VS Code's
- [ ] Quit mille-X → no VS Code server process left behind (Task Manager); your normal VS Code is untouched
- [ ] **Install the VS Code extension** (palette) works for desktop VS Code; clipping (Ctrl+Alt+Shift+C) still works
- [ ] Simple mode still works as before (section 2)

### 14 · Board (P11, T.7, O9, `feat/board`) · try with `npm run try -- feat/board`
**Board pane**
- [ ] Alt+0 (or the rail's Board, or leader b b) opens it: Backlog · To do · Doing · Done
- [ ] Drag a card to another column; drag it above/below another card (an orange line shows where it lands)
- [ ] Keys with the board active: arrows select · Enter opens · `[` `]` move column · Shift+↑↓ reorder · S star ·
      C copy commit prefix · K send to Claude Code · / filter · Esc closes the detail
- [ ] Filter: words, `#label`, `*star`, `!high`
- [ ] Done shows the last two weeks; older fold into "+N done earlier"
- [ ] Card shows key, ▲ high, ☆/★, type, labels, ☑ checklist progress, ⎇ commits, ↗ references, 📱 if from the phone
- [ ] Side column mini shows Doing + To do
**Detail**
- [ ] Click a card: detail beside the columns on a wide pane, instead of them on your laptop (← Board returns)
- [ ] Edit the title, column, star, type, ▲ High, labels; description (double-click, markdown, maths); tick a
      checklist box in place
- [ ] Click a reference → the paper opens **at that page** / the web page / the note / the code line
- [ ] Copy ▾: key, commit prefix, branch name, markdown link, whole ticket; **Show the .md file**
- [ ] → Claude: pastes "Work on ticket …" into Claude Code without sending it
- [ ] Delete twice → gone; the file is in `tickets\_trash\`
**New ticket from anywhere (O9)**
- [ ] Reader: select a sentence → Ctrl+Alt+N → quote + "Lam 2023 p.4" reference; type a title, Enter → Backlog
- [ ] Browser page selection, Code lines, a note: each gives its own reference
- [ ] Nothing selected → the clipboard is quoted ("from the clipboard · clear")
- [ ] From another app (e.g. a PDF in Edge): copy text, Ctrl+Alt+N → mille-X comes forward with it quoted
- [ ] Ctrl+Enter = Add & star; Esc cancels
- [ ] Also: shelf card → ▸ Ticket · Quick capture → Ticket · drop a shelf card on the board · Ctrl+V on the board
- [ ] Drop a shelf card **on a card** → it becomes a reference and is quoted in the description
**Working on (T.7)**
- [ ] Star one ticket → top bar shows ★ KEY title ☑ n/m and a promote button (→ Doing / ✓ Done)
- [ ] Star a second → it becomes a stack with +1; click → both as cards with → next, ☆, Copy prefix, → Claude, Open
- [ ] Promoting to Done removes it from the top bar
- [ ] F11 focus mode hides it
- [ ] Leader b w opens the starred ticket, b p promotes it, b c copies its commit prefix
**Commits**
- [ ] Link a code folder (with git) to the project; commit "MX-1: …" (your prefix is in the board header) → it
      appears under Commits within a minute while the board is open
- [ ] Commit "fixes MX-1" → MX-1 moves to Done (also when committed from VS Code or Claude Code); move it back → stays
- [ ] + Link commit lists recent commits; linking by hand works; × unlinks
**Phone**
- [ ] Phone capture → Attach to **Ticket** → Backlog ticket, first line = title; offline → it queues and arrives once
**VS Code (extension 0.3.0: run "Install the VS Code extension" again)**
- [ ] ★ KEY in VS Code's status bar for the starred ticket (+N when several)
- [ ] Click → Start the commit message with it (fills the Source Control box) / Copy prefix / Move to next column /
      Show on the mille-X board
- [ ] Select code → Ctrl+Alt+Shift+N (or right-click › New ticket from selection) → Backlog ticket with the code and
      file:line; clicking that reference opens the line in the Code pane
**Claude**
- [ ] Hand over context has "Working on · KEY" ticked when a ticket is starred; CONTEXT.md lists it with the commit
      convention
**Files**
- [ ] `projects\<project>\tickets\MX-1.md` opens in VS Code; editing the title or description there shows on the board
- [ ] Palette (Ctrl+K) finds tickets by key, title or label

---

## Round 1 · 30 Nov 2026 · nine branches merged into `main`

### Branch record

Merged into `main` in this order (`main` was `8498358`, now `5f04026`; pushed to origin). Each merge is a `--no-ff`
merge commit, so any one can be reverted on its own with `git revert -m 1 <merge>`.

| # | Branch | Spec | Branch tip | Merge commit | Conflicts resolved |
| --- | --- | --- | --- | --- | --- |
| 0 | `tools/try-branches` | Tools | `f7d8535` | (already on local `main`, now pushed) | none |
| 1 | `feat/browser-google-default` | P3.2 | `eb8fba6` | `25543c9` | none |
| 2 | `feat/editors` | P5.2, P6.2 | `1f93a20` | `3cbdd2a` | none |
| 3 | `feat/goodnotes` | P5.4, D1 | `9bfd9b6` | `04a0684` | none |
| 4 | `feat/https-companions` | DS.1, DS.3 | `e948ddf` | `d6cf204` | none |
| 5 | `feat/merge-projects` | PR.5 | `bb69117` | `80b4903` | `src/main/index.ts` (kept both registrations), README |
| 6 | `feat/phone-media` | D2.2, D2.3 | `2e53ff9` | `fd6fe5d` | **`Markdown.tsx`**: image syntax from phone-media combined with the new `$`/`$$` maths rules from editors; README |
| 7 | `feat/search` | D13 | `de5f15e` | `99dc88d` | `src/main/index.ts` (registrations + both selftest blocks), README |
| 8 | `feat/youtube-transcripts` | P3.5 | `fb1aaab` | `b914f29` | `ipc-data.ts` imports, `mock/scenes.ts` (kept B2 and E1/E2), README |
| 9 | `feat/app-icon` | T.0 | `b1f5fb2` | `30320c2` | `package.json` scripts (`icons` + `try`), window title keeps the "trying" label and gets the icon |

**Not merged:**
- `feat/code-vscode` (P6, VS Code in the Code pane): another agent is working on it in `c:\dev\mille-x-work` and has
  uncommitted work there. It branched from the old `main` (`8498358`), so it should merge `main` in before it is
  merged back. Expect small conflicts in `src/main/index.ts`, `server.ts`, `views.ts` and `Code.tsx` (the editors
  branch rewrote the Code pane).
- `feat/board` (P11 Board): next, not started.

**Older branches** (`feat/phase0-skeleton` … `feat/stable-build`, `chore/oss-prep`, `docs/status`, `feat/browser`,
`feat/claude-code`, `feat/companions-*`, `feat/data-ingest`, `feat/map-notes`, `feat/reader`, `feat/vscode`) were
already in `main` before this round. They and the nine above can be deleted whenever you like.

**Checked before merging into `main`:** `npm run typecheck` clean · `npm test` (refs, goodnotes) passes ·
`npx electron . --selftest` passes (ingest, outputs, project merge + undo restores every file exactly, full-text
search) · screenshots of the notes editor and palette search look right at 1280×800.

### How to test

Restart mille-X from `c:\dev\mille-x` (`npm run dev`); new packages are already installed. For anything risky to
your real data (project merge, GoodNotes), use `npx electron . --sandbox` first.

### 1 · Notes editor (P5.2, `feat/editors`)
- [ ] Open a note: it edits in place (CodeMirror), prose in a proportional font, headings bigger
- [ ] Type `- ` → bullet shows as •; indent with Tab → ◦, then ▪
- [ ] `- [ ] task` shows a checkbox; clicking it toggles `[x]` and strikes the text through
- [ ] Enter at the end of a list item continues the list; Enter on an empty item ends it
- [ ] Toolbar and keys: bullet Ctrl+Shift+8 · numbered Ctrl+Shift+7 · checklist Ctrl+Shift+9 · inline code Ctrl+E ·
      code block Ctrl+Shift+K · inline maths Ctrl+Shift+M · maths block Ctrl+Alt+M
- [ ] `$x^2$` renders with KaTeX; moving the cursor inside shows the source again
- [ ] `$$ \frac{a}{b} $$` on its own lines renders as a block; while editing it, a live preview shows underneath
- [ ] `costs $5 and $10` stays plain text (not maths)
- [ ] Fenced ```` ```python ```` block gets a code background and syntax colours (also js/ts/json)
- [ ] `@` → citation autocomplete from the library; `[[` → completes notes and items
- [ ] Ctrl+F searches inside the note; Ctrl+Z / Ctrl+Y undo/redo
- [ ] Preview toggle: same maths rules, nested lists, code fences with a language label, `+` bullets
- [ ] Notes still save (switch note and back, or check the `.md` file on disk)
- [ ] Shortcuts appear in tooltips and the cheat sheet (Ctrl+/)

### 2 · Code editor (P6.2, `feat/editors`)
- [ ] Code pane opens a file from the project's code folder with highlighting (Python, JS/TS, JSON)
- [ ] Always editable; Ctrl+S saves (check on disk)
- [ ] Select lines → **Clip lines** puts them on the shelf with file:line source
- [ ] Select lines → **VS Code at line** opens VS Code at that line
- [ ] Folding, bracket matching, Ctrl+F work

### 3 · Browser default search (P3.2, `feat/browser-google-default`)
- [ ] Typing words (not a URL) in the address bar searches Google web, not Scholar
- [ ] Start-page search box → Google
- [ ] Ctrl+T new tab opens google.com
- [ ] Scholar / Semantic Scholar shortcuts on the start page still go where they did

### 4 · YouTube transcripts (P3.5, `feat/youtube-transcripts`)
- [ ] Open a YouTube video with captions in the Browser: a transcript panel appears beside it
- [ ] The highlighted line follows playback
- [ ] Search box filters/jumps within the transcript
- [ ] Click a line → video seeks to that time
- [ ] **Clip moment** → shelf card with a timestamped link (`&t=…s`); clicking it opens the video at that second
- [ ] **Note at time** → appends to a note called `Video notes · <title>` with a link that opens the video at that time
- [ ] After saving the video to the library, `web\<item>\transcript.json` exists; reopening works offline
- [ ] A video without captions shows a sensible "no transcript" state (no error)

### 5 · Full-text search (D13, `feat/search`)
- [ ] First start builds the index in the background (it may take a minute with many PDFs); the app stays responsive
- [ ] Ctrl+K, type a word that's only inside a PDF's body → **Full text** group with highlighted snippets and page numbers
- [ ] Enter on a PDF hit → Reader opens at that page
- [ ] Hits also come from notes, clips, and your own highlights/annotations
- [ ] **This project / All projects** scope changes the results
- [ ] Add a new note with an unusual word → searchable within a few seconds
- [ ] Index file is in `%LOCALAPPDATA%\…\index.sqlite`, **not** in OneDrive
- [ ] Delete the index file, restart → it rebuilds

### 6 · Project merge (PR.5, `feat/merge-projects`) · try in `--sandbox` first
- [ ] Project switcher → on a Small project, **Merge into…** shows a preview of what moves
- [ ] After merging: the small project's items appear as one labelled theme on the big project's map
- [ ] Its notes and outputs are in the big project, prefixed `<small>--`
- [ ] Trails, clips, links and code folders carried over
- [ ] The small project is gone from the switcher and sits in `projects\_archived\`
- [ ] Switcher shows a **Merged** section with **Undo**; Undo restores both projects as they were
- [ ] Map **Move to theme** works per project (moving in one project doesn't move it in another)

### 7 · GoodNotes (P5.4, D1, `feat/goodnotes`) · *removed 4 Dec 2026 (`chore/remove-goodnotes`): skip*
- [ ] Settings › Storage → choose the GoodNotes export folder
- [ ] Export an annotated paper from GoodNotes whose file name contains its citation key or title → it attaches
      to that paper; Reader shows an **Original / GoodNotes** toggle
- [ ] Export something unrelated → appears in the Library inbox, tagged `goodnotes`
- [ ] Files stay where they are (not copied/moved)
- [ ] A file added while mille-X is closed is picked up on next start

### 8 · Phone photos and voice notes (D2.2, D2.3, `feat/phone-media`)
- [ ] Phone companion → **Photo** (camera or library) → shelf card on the laptop with a **thumbnail**
      (in a sandbox run one card showed a broken image: check it with a real photo)
- [ ] Photo file is in `<research root>\inbox\`, downscaled JPEG (≤1600 px)
- [ ] Shelf card ⋯ → **Open photo** opens it
- [ ] Drag the photo card onto a note → "Photo embedded" toast; the image shows in **Preview**
      (it probably shows as `![…](inbox/…)` text in the live editor; say if you want it rendered there too)
- [ ] Voice note (needs the HTTPS address, see 9): records, shows a live transcript when the phone supports it,
      lands as a shelf card with the transcript; **Play voice note** plays it
- [ ] Phone offline: take a photo → it queues; back online → it uploads once (no duplicates)
- [ ] Shelf filter **From phone** and **Images** include the photo card

### 9 · Secure address and offline companions (DS.1, DS.3, `feat/https-companions`) · needs Tailscale
- [ ] Without Tailscale: T.5 Devices panel shows setup steps (install, MagicDNS + HTTPS certificates, Check again)
- [ ] With Tailscale: one click turns on `tailscale serve`; the pairing QR switches to the `https://…ts.net` address
- [ ] Phone pairs via the https address; iOS clipboard (Paste from clipboard → shelf) now works
- [ ] Turn it off again from the same panel
- [ ] Phone in airplane mode: companion still opens (app shell cached); a PDF opened before is readable offline
- [ ] Plain Wi-Fi (http) pairing still works as before

### 10 · App icon (T.0, `feat/app-icon`)
- [ ] Window/taskbar shows the new X + 1000 icon (Dev build too)
- [ ] Top-bar logo shows the new mark (X-only at small sizes)
- [ ] Companion favicon / iOS home-screen icon (re-add to home screen to refresh)
- [ ] `npm run promote` → Start-menu and desktop shortcuts use the new icon

### 11 · Try-branches tool (`tools/try-branches`)
- [ ] `npm run try -- feat/code-vscode` (or any branch) opens "mille-X · trying <branch>" with sandbox data,
      alongside your normal mille-X, without clashing (port 4341)
- [ ] `--real` uses your folders with separate settings

### 12 · Where the merges touched each other (most likely to break)
- [ ] **Notes preview with images and maths together:** a note with `![photo](inbox/x.jpg)`, `$x$`, `$$y$$`
      and `$5 and $10` all render correctly in Preview (this was the one real conflict)
- [ ] **Startup:** project merge, search index and companion server all start
      (no errors in the developer panel, Ctrl+Shift+D)
- [ ] **Search after a project merge:** merged notes are found under the big project's scope
- [ ] **Search finds YouTube transcript text?** (probably not indexed yet; say if you want it)
- [ ] **Code pane** with the new editor still clips to the shelf and opens VS Code (the unmerged
      `feat/code-vscode` branch changes this pane too)
- [ ] **Screens at 1280×800:** the Browser with the transcript panel, and the Notes toolbar (it has many buttons now),
      fit without overflow
