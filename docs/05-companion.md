# 05 · Phone and iPad apps (D1, D2, DS)

The phone and iPad apps are web apps served by the laptop (Add to Home Screen). The laptop is the master copy; the
apps show the last synced state and queue what you do until the laptop is reachable. This file is the intent: what
someone actually does with each app, and so what each app shows first and what it tucks away.

## How they connect

- **At home (same Wi-Fi):** by name, `http://mille-x-<computer>.local:4321` (DS.3). The same app and pairing on any
  Wi-Fi the laptop and device share.
- **Away from the laptop's Wi-Fi:** only with the secure address (Tailscale, DS.3). It also makes the app open with
  no connection (service worker, DS.1). Without it, an app opened away from home can't load, because the laptop
  serves it. University Wi-Fi blocks devices from reaching each other, so this applies there too.
- **Writes queue:** notes, tickets, ticket moves, saved Claude chats and captures go into an outbox (DS.2). They
  reach the laptop on the next sync, exactly once.

## Phone (D2): what it's for

In order of how often:

1. **The board, on the move.** See what's in Doing and To do, and move a card when something gets done or started.
   Add a ticket the moment a task occurs to you (title only is fine). Star the one you're on. (Board tab, the first.)
2. **Bring a Claude conversation into the project.** You've talked something through with Claude on the phone and
   want it in the project: paste the reply (or the share link), name it, and save it as a note in the project. Or
   turn it into a ticket, or both. Optionally hand it to Claude Code on the laptop ("ask Claude Code": it runs
   there and you watch its last lines). One tap from the Claude app's share sheet with the *Send to mille-X*
   shortcut. (Claude tab.)
3. **A quick note.** An idea away from the laptop: type it and it's a note in the project, or add it to the end of
   an existing note. (Notes tab › New; the ＋ button.)
4. **Read and look things up.** Skim a note (rendered, with maths). Find a paper in the library: status, authors,
   open its PDF or link, copy `\cite{key}` or its BibTeX. Mark it read. (Library tab, with the bibliography.)
5. **Capture.** A link, a photo of a whiteboard, a voice note: into the inbox, a ticket or the current trail.
   (＋ button.)

Not on the phone: code, Overleaf, presentations, map, layout, settings beyond pairing. Rare things (rename, delete,
labels, ticket type, shelf) sit behind ⋯ menus.

Tabs: **Board · Notes · ＋ · Claude · Library**. ⋯ (top right) holds the shelf, pairing and sync.

## iPad (D1): what it's for

1. **Read and annotate with the Pencil.** Papers from the reading list or library. Pen, highlighter and eraser;
   undo; colours. A finger scrolls and the Pencil draws. Ink appears in the laptop's Reader live, and the laptop's
   highlights show on the iPad. Pages load as you reach them. Jump to a page. Keep your place. (Read, the first
   section.)
2. **GoodNotes.** Open the paper in GoodNotes (the PDF is named with its citation key, so the export finds its way
   back). Export from GoodNotes into the watched folder and the laptop attaches it as the annotated version. See
   whether it's attached, and read the GoodNotes version here too (Original | GoodNotes).
3. **Follow the laptop.** Whatever is open in the laptop's Reader opens here (Follow laptop).
4. Then the phone's set, with more room: board, notes, library and bibliography, Claude chats.

Sections (sidebar): **Read · Board · Notes · Library · Claude**. The reader takes the whole screen; the sidebar
folds away.

## Done in this round (3 Dec 2026, `feat/companion-apps`)

Built: everything above. The phone has Board, Notes, ＋, Claude and Library tabs, with ⋯ for the shelf and pairing.
The iPad has the reader (Pencil ink, laptop highlights, zoom, page jump, undo, GoodNotes) and the same views in a
sidebar. Underneath: an outbox for every change, and one snapshot with "unchanged" replies.

Left out, on purpose or for later:
- **Deleting** tickets or notes from a device (too easy to do by accident on glass; do it on the laptop).
- **Text highlights** made on the iPad (the highlighter is ink). The laptop's text highlights do show.
- **Ink notebooks** (blank pages) and **lasso → clip** (D1.3/D1.4 in the spec).
- **Fetching a claude.ai share link's text**: the link is kept with the note; open it in the laptop's claude.ai
  pane. Paste the text if you want it in the note itself.
- **claude.ai in the app**: it can't be embedded in a web app; the Claude app is where chats happen.
- **Loading with the laptop off or out of reach** needs the secure address (Tailscale). Without it, the app shows
  the last sync only while it's still open.

Check: `scripts/companion-api-check.cjs` (against the sandbox) exercises the snapshot, every operation, replays,
the note clash, the Shortcut share and PDF names.
