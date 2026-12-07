# Pi Lounge

A chat-first web UI for [pi](https://github.com/earendil-works/pi) — built for
using pi as a **personal assistant and companion harness**, not a coding IDE.
"ChatGPT's living room, powered by your pi."

- **Server-owned sessions.** Each live chat is a `pi --mode rpc` child. Close
  the browser and the agent keeps working; reconnect (desktop or phone) and
  the live chat — including a turn still streaming — is restored.
- **Answer-first rendering.** The final assistant text is always the expanded
  answer; thinking and tool activity collapse into friendly pills
  (💾 memory, 📚 knowledge, 📜 mevzuat, 🔎 search…).
- **Knowledge Studio.** Browse, search, read and edit `~/.agents/knowledge`
  with word-budget bars, live preview, and the same hard 1000-word guard the
  agent's own tools enforce.
- **Schedules.** pi-scheduler's headless runs (digests, watches) as a
  first-class view: cadence, next/last run, run-now, pause/resume, live
  journal logs, jump to the run's session.
- **Full-text search** across every conversation (⌘K), session tree with
  fork-from-here, context/cost meter, auto-titles, markdown + standalone
  HTML export. Chats are pinnable; New Chat is instant into your default
  workspace (small folder button for elsewhere); navigation sits at the
  bottom of the sidebar.
- **Mini file manager** in the right shelf: upload (button or drop), new
  folder, drag files into folders, rename, move, delete, download,
  drag-to-attach. Mutations stay inside your home folder and refuse
  credential/state directories.
- **Mnemosyne browser.** Stats, semantic recall, text filter across
  working/episodic/legacy tiers, copy, forget, and consolidation — reads
  the SQLite store directly, delegates recall/delete to the CLI so its
  indexes stay authoritative.
- **Settings page** for appearance, chat display (keep working notes /
  thinking / tool calls open), default workspace, and the active chat's
  model, thinking, steering, auto-compaction and stats. Question dialogs
  are a non-blocking side panel with clean option rows, real multi-select
  checkboxes and monospace previews; they retire on answer, and tool-result
  images render inline.
- **PWA from day one.** Installable, safe-area aware, mobile-first; a phone
  never opens into a full-screen sidebar overlay.
- **No auth, by design.** Private-network product (loopback or tailnet).
  Never expose it to the public internet.

## Run

```bash
npm install
npm run build        # builds the web frontend
npm start            # serves app + API
npm test             # 35 unit tests
```

Environment: `LOUNGE_HOST` (default `127.0.0.1`), `LOUNGE_PORT`
(default `3000`), `PI_BIN` (default `pi`), `LOUNGE_DEFAULT_WORKSPACE`
(default `~/Workspace`), `KNOWLEDGE_DIR` (default `~/.agents/knowledge`),
`PI_SCHEDULER_STORE` (default `~/.pi/agent/schedules`).

## Layout

- `PLAN.md` — product & architecture plan (kept current)
- `AGENTS.md` — working conventions (kept current)
- `server/` — Node + TypeScript: RPC child manager, WebSocket, session
  scanner/search, knowledge store, schedules store, static assets
- `web/` — Vite + React + Tailwind: the Lounge design system, chat surface,
  Knowledge Studio, Schedules view

## Design

Neutral charcoal canvas, one warm amber accent, self-hosted variable fonts
(Inter / Newsreader / JetBrains Mono), a single hand-rolled stroke icon
family, and a soft paper light theme. Quiet luxury, not IDE chrome.