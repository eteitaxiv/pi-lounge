# Pi Lounge

**A chat-first web surface for [pi](https://pi.dev) as a personal assistant — not a coding IDE.**

Pi Lounge turns a pi harness into a quiet, warm room: conversations, a
curated knowledge base, long-term memory, scheduled agent runs, and the
system prompt itself — all in one installable web app. It is built for
people who use pi as a companion and life/work assistant, where the human
reads prose and the agent writes the code.

> ChatGPT's living room, powered by your pi.

**Status: feature-complete and daily-driven.** The core is finished; polish,
small UI refinements, and little abilities continue as they come up.

![Pi Lounge — home](docs/screenshots/home.png)

## Why Pi Lounge

Most pi web UIs are built for developers: terminals, diffs, worktrees, agent
tabs. Pi Lounge is built for the other use of pi — the personal assistant
harness. If a feature only makes sense to a programmer staring at a repo, it
does not ship. What ships instead:

- **Server-owned conversations.** Every live chat is a real
  `pi --mode rpc` child process. Close the browser and the agent keeps
  working; every fresh launch opens the hello page, with live chats —
  including turns still streaming — one tap away in the sidebar.
- **Answer-first rendering.** The final assistant text is always the
  expanded answer. Thinking and tool activity collapse into friendly pills
  (💾 memory, 📚 knowledge, 📜 mevzuat, 🔎 search…), with optional
  "always open" preferences. A narrow bookkeeping exception keeps a real
  answer visible when it is followed only by memory/knowledge writes and a
  brief acknowledgement.
- **Rich, safe rendering.** Mermaid diagrams, syntax-highlighted code,
  sanitized raw HTML, sandboxed HTML previews, OpenUI-style interactive
  cards, and numbered citations/sources — all from ordinary Markdown
  fences. See the [rendering guide](#rendering-guide).
- **A real conversation toolkit.** Full-text search across every session,
  pins, branching from any user message, a session tree with fork-here,
  markdown export, shareable HTML export, and pi-ete-titles naming.
- **Knowledge Studio.** Browse, search, read, and edit the curated Markdown
  knowledge base with word-budget bars, live preview, and the same hard
  1000-word guard the agent's own tools enforce.
- **Mnemosyne browser.** Stats, semantic recall, text filtering across
  working/episodic/legacy tiers, copy, forget, and consolidation.
- **Schedules.** pi-scheduler's headless runs as a first-class view:
  cadence, next/last run, run-now, pause/resume, live journal logs, and a
  jump to the run's session.
- **System editor.** Edit `SYSTEM.md` and the `pi-ete-variables` profile
  with validation, placeholder chips, and a substituted preview.
- **Skills, without the terminal.** See every skill pi can load, grouped by
  user/project/package, read its `SKILL.md`, and toggle model invocation —
  disabled skills stay available as `/skill:name`.
- **A mini file manager.** Upload, new text file, new folder, drag files
  into folders, rename, move, delete, download, drag-to-attach, and a
  Notepad-level in-sidebar editor for text/Markdown — a bookshelf, never a
  cockpit.
- **Composer that speaks pi.** `@` file search with quoted mentions for
  paths containing spaces, image paste/drop, any-file upload into the
  workspace, slash-command discovery, and steering while a turn runs.
  Any chat's ⋯ menu has **Add to message**: it attaches that chat to your
  next message as a quoted reference, so "redo what we did there" needs no
  explaining. Pending steering stays visible above the composer and can be
  recalled to the input; Stop returns queued text instead of discarding it.
  Sends clear only after pi accepts them, while offline or unconfirmed sends
  leave the message untouched. Per-chat text drafts survive reloads and PWA
  restarts, with restorable cards and individual delete controls below the
  hello screen. On mobile the return key inserts a newline — sending is the
  button's job.
- **A real settings page.** Appearance, chat-display preferences, default
  workspace, and per-chat model, thinking, steering, auto-compaction, and
  token/cost stats. The model picker mirrors pi's scoped set by default,
  switches to the full catalogue on demand, and groups models by provider.
- **Mobile-first PWA.** Installable on iOS and Android, safe-area aware,
  sidebars that never ambush you on a phone.
- **No telemetry. No accounts. No cloud.** Your pi, your files, your
  network.

## Screenshots

| Chat | Rich rendering |
| --- | --- |
| ![Chat](docs/screenshots/chat.png) | ![Rich rendering](docs/screenshots/rendering.png) |
| **Knowledge Studio** | **Memory** |
| ![Knowledge](docs/screenshots/knowledge.png) | ![Memory](docs/screenshots/memory.png) |
| **Schedules** | **System editor** |
| ![Schedules](docs/screenshots/schedules.png) | ![System](docs/screenshots/system.png) |
| **Settings** | **Mobile** |
| ![Settings](docs/screenshots/settings.png) | ![Mobile](docs/screenshots/mobile.png) |

## Rendering guide

Assistant messages render Markdown with a few deliberate extensions. They
are ordinary fenced blocks, so the model can use them without special
tooling — and the Lounge companion extension teaches it the menu.

| Syntax | What renders |
| --- | --- |
| ```` ```ts ````, ```` ```python ````, … | Syntax-highlighted code with a language bar and copy button |
| ```` ```mermaid ```` | A diagram (flowchart, sequence, …), rendered lazily with strict security |
| ```` ```html ```` | A sanitized preview in a sandboxed iframe, with a Code toggle |
| Raw HTML in Markdown | Sanitized inline HTML — no scripts, event handlers, or `javascript:` URLs |
| ```` ```openui ```` | An interactive card: buttons, forms, tabs, tables, stats, and more |
| ```` ```sources ```` + `[[1]]` | Numbered source cards and inline citation chips that scroll to them |
| `$…$`, `$$…$$` | Inline and display math via KaTeX |
| `![alt](path-or-url)` | Images from the web or from local files; relative paths resolve against the chat's workspace, and an abbreviated file name still resolves when exactly one image matches |

OpenUI cards are declarative JSON, not executable code. A card can send a
prompt, open an http(s) link, or copy text; forms compose a message from
their fields. Live chats are interactive, while history and non-chat views
render the same cards read-only.

```json
{
  "type": "card",
  "title": "Choose",
  "children": [{
    "type": "buttons",
    "items": [
      { "label": "Option A", "action": { "do": "prompt", "text": "I choose A" } },
      { "label": "Option B", "action": { "do": "prompt", "text": "I choose B" } }
    ]
  }]
}
```

Tabs use `tabs: [{label, children: […]}]` and accordions use
`sections: [{title, children: […]}]`. Forms have typed `fields`, a
`submitLabel`, and a prompt `action`; `${field}` placeholders in
`action.template` compose the submitted message. Progress uses `value`/`max`
(with `max: 100` as the default). For resilience, the parser also accepts
`items`/`content` aliases for tabs and accordions and a compact
`submit: {label, action}` form shape.

Sources are a JSON array of `{title, url, snippet}` objects; `[[n]]` markers
become superscript chips that jump to the matching card.

## Architecture

Pi Lounge is a standalone Node server plus a static React SPA. It does not
embed pi; it supervises real pi processes.

```
┌────────────┐   HTTP + WebSocket   ┌───────────────────┐   JSONL RPC   ┌──────────────┐
│  Browser   │ ◄──────────────────► │ Pi Lounge server  │ ◄───────────► │ pi --mode rpc│
│  (PWA)     │                      │ (Fastify + ws)    │  stdin/stdout │ child, chat 1│
└────────────┘                      │                   │ ◄───────────► ├──────────────┤
                                    │ session scanner   │               │ pi --mode rpc│
                                    │ knowledge store   │ ◄───────────► │ child, chat N│
                                    │ memory browser    │               └──────────────┘
                                    │ scheduler bridge  │
                                    └───────────────────┘
```

- **One `pi --mode rpc` child per live chat**, spawned in the chat's
  workspace. Because they are real pi processes, they load your full
  extension suite — knowledge, memory, scheduler, adaptive reasoning,
  variables, OCR, web, and everything else.
- **pi's files are the only truth.** Sessions live in
  `~/.pi/agent/sessions/` (JSONL v3, a `parentId` tree). Knowledge lives in
  `~/.agents/knowledge/`. Lounge keeps at most a small sidecar for UI-only
  state (default workspace, pins, display preferences).
- **Protocol invariants:** stdout is split on LF bytes only (never
  `readline`, which also splits on U+2028/U+2029); commands correlate by
  `id`; a successful `prompt` response means *accepted*, not *done* —
  completion is `agent_settled`; stderr is never parsed as protocol.
- **Reconnect is a first-class path.** Within an open page, the server
  replays full chat state after a connection drop, including an in-flight
  turn. Fresh launches and reloads deliberately start on the hello page;
  live chats stay server-side and are one tap away.
- **Two small extensions ship inside Lounge.** `lounge-bridge.ts` captures
  terminal-only extension UIs (headless TUI → ANSI → browser dialog) and
  records pi's scoped model list. `lounge-guide.ts` injects the rendering
  menu only when `PI_LOUNGE=1` and registers `/lounge`.

## The extensions that power it

Pi Lounge is deliberately thin. The intelligence lives in pi and its
extensions. These are the ones Lounge gives a dedicated surface to; the
`pi-ete-*` packages are published independently from
[eteitaxiv/pi-extensions](https://github.com/eteitaxiv/pi-extensions).

### pi-ete-knowledge — the Knowledge Studio

[Package](https://github.com/eteitaxiv/pi-extensions/tree/main/packages/pi-ete-knowledge)
· `pi install npm:pi-ete-knowledge`

A curated, tree-first Markdown knowledge base with selective reads and
atomic edits. Files start with a `#` title, live at most four levels deep,
and are hard-capped at 1000 words so the tree stays legible in a system
prompt.

Lounge's **Knowledge** view is a full Studio for that same directory:
tree with word-budget bars, full-text search, a rendered reading view, and
an editor with live preview, title-from-heading, path validation, and the
same hard cap. Edits are plain file writes — the next turn in any live chat
sees them.

### pi-ete-mnemosyne — the Memory browser

[Package](https://github.com/eteitaxiv/pi-extensions/tree/main/packages/pi-ete-mnemosyne)
· `pi install npm:pi-ete-mnemosyne`

Persistent, local-first memory through the
[Mnemosyne](https://github.com/mnemosyne-oss/mnemosyne) CLI: semantic
recall, working/episodic tiers, consolidation, and a SQLite store that never
leaves your machine.

Lounge's **Memory** view shows stats, runs semantic **Recall** through the
CLI's JSON output, filters the SQLite store directly (working,
episodic, and legacy tiers), copies memories, and forgets them through the
CLI so its indexes and authorization stay authoritative. A Sleep button
runs consolidation.

### pi-ete-scheduler — the Schedules surface

[Package](https://github.com/eteitaxiv/pi-extensions/tree/main/packages/pi-ete-scheduler)
· `pi install npm:pi-ete-scheduler`

Scheduled headless pi agents over systemd user timers: create, update,
pause, resume, trigger, and read logs conversationally. Schedules are plain
JSON plus ordinary systemd units.

Lounge's **Schedules** view reads that same store and those same units:
cadence, next/last run with result, run-now, pause/resume, a live journal
view, and "open the run's session" (the newest session in the schedule's
working directory).

### pi-ete-adaptive-reasoning — thinking that fits the prompt

[Package](https://github.com/eteitaxiv/pi-extensions/tree/main/packages/pi-ete-adaptive-reasoning)
· `pi install npm:pi-ete-adaptive-reasoning`

Chooses pi's thinking level per prompt with a configurable decision model,
so a casual question does not burn a high-reasoning budget and a hard one
does not get shortchanged.

Lounge surfaces its decisions as a quiet status line in the chat header
(not transcript noise), and its per-chat thinking controls let you override
the level whenever you want. **Settings → Adaptive reasoning** edits the
whole config — enablement, scope, decision source, API-key and base-URL
overrides, target and protected levels, chat-decision reasoning, timeout
and prompt cap — under the extension's own validation. The API key is
write-only: the browser sees a masked preview, never the secret. Changes
apply on the next prompt because the extension re-reads its file per
decision.

### pi-ete-sampler-enforcer — sampling, set once

[Package](https://github.com/eteitaxiv/pi-extensions/tree/main/packages/pi-ete-sampler-enforcer)
· `pi install npm:pi-ete-sampler-enforcer`

Forces `temperature` and `top_p` on outgoing provider requests, with
persistent runtime settings and 0–1 clamping.

Lounge's **Settings → Sampling** edits both values with the extension's
defaults and clamping. Saving writes the config and pushes the values into
every open chat through `/sampler`, so they apply immediately; new chats
read the file directly.

### pi-ete-specialists — the Specialists page

[Package](https://github.com/eteitaxiv/pi-extensions/tree/main/packages/pi-ete-specialists)
· `pi install npm:pi-ete-specialists`

File-driven targeted subagents: every Markdown definition in the agents
directory becomes one compact tool, run by a headless pi child with its own
system prompt and tool allowlist.

Lounge's **Settings → Specialists** page lists every definition (valid and
invalid, with the reason), reads prompts, creates and edits definitions
under the extension's validation rules, and deletes direct files with a
two-click confirm. New chats load changes immediately; in an existing chat,
run `/reload` to re-register the tools.

### pi-ete-variables — the System editor

[Package](https://github.com/eteitaxiv/pi-extensions/tree/main/packages/pi-ete-variables)
· `pi install npm:pi-ete-variables`

Static profile and optional clock variables for system-prompt templates:
`{{USER_NAME}}`-style placeholders in `SYSTEM.md`, `APPEND_SYSTEM.md`, and
extension prompt sections, with unknown placeholders left untouched.

Lounge's **System** view edits `SYSTEM.md` and `variables.json` with the
extension's exact validation rules, shows which placeholders are defined or
missing, and previews the substituted prompt — using saved or in-editor
variables.

### pi-ete-titles — session titles

[Package](https://github.com/eteitaxiv/pi-extensions/tree/main/packages/pi-ete-titles)
· `pi install npm:pi-ete-titles`

`/title` names or renames the current session with a model call;
`/title-settings` configures automatic titling and the model used for it.
Naming is a short classification task, so a cheap model is usually enough.
Auto-titling runs in the background after a session's first settled turn
and never touches a session that already has a name.

Lounge is set to it: the **Settings** page exposes the global auto-title
switch, the title model (session model or any available `provider/id`), and
the active chat's on/off/inherit override. Both chat menus have a
**Generate title** action that runs `/title` in the live child — for a
historical session it resumes the session first. Lounge no longer derives
its own titles.

### Native questions and tasks

[pi-ete-ask](https://github.com/eteitaxiv/pi-extensions/tree/main/packages/pi-ete-ask)
and [pi-ete-todo](https://github.com/eteitaxiv/pi-extensions/tree/main/packages/pi-ete-todo)
are first-party extensions designed together with Lounge. `ask_user_question`
arrives as one structured envelope, so the whole questionnaire renders in a
single non-blocking panel — numbered options, previews, real multi-select
checkboxes, a "Type something." field per question, and one Submit/Decline.
`todo` keeps its task list in the session file and shows open items in a live
widget above the composer. Both tools keep the names and parameter shapes of
the third-party tools they replace.

The same panel is the universal surface for **every** extension's dialogs.
Any command built on pi's `select` / `confirm` / `input` — the settings
wizards of `/imagerouter`, `/adaptive`, `/title-settings`, or any extension
you install — renders as a non-blocking card: options exactly as the
extension wrote them, a filter field for long catalogs, the raising command
in the header, and a composer that clears as soon as the wizard opens
instead of waiting for you to finish it.

### The Lounge companion extension — rendering guide + `/lounge`

Ships inside Lounge (`server/src/extensions/lounge-guide.ts`) and loads into
every chat child next to the custom-UI bridge. When `PI_LOUNGE=1` it adds a
short `lounge_rendering` system-prompt section — a menu of what renders
(Markdown/GFM, code, mermaid, sanitized HTML, OpenUI cards, sources), not a
cookbook — and registers `/lounge`. Inside Lounge the command reports the
app URL; outside, it can boot a local checkout (`PI_LOUNGE_HOME`) and report
the URL once healthy. In a normal terminal pi the extension stays inert.

### Also plays well with

| Extension | What it adds |
| --- | --- |
| `pi-ete-ocr` | Local Tika extraction + Mistral OCR with quality routing |
| `pi-ete-web` | Rendered browsing (Kitesurf) and cited research (Delphi) |
| `pi-ete-time-and-weather` | On-demand clock/weather without a volatile prompt prefix |
| `pi-ete-imagerouter` | Image generation/editing with capability preflight |

Install any of them with `pi install npm:<package>`; Lounge's children
inherit them automatically.

## Requirements

- **Node.js 22.13+ or 24+** (the Memory browser uses the built-in
  `node:sqlite`; everything else runs on Node 22.6+)
- **pi** installed and on `PATH` (or set `PI_BIN`)
- Optional but recommended: the extensions above
- Linux with systemd user services for the Schedules view (other platforms
  can still use chats, knowledge, memory, and the system editor)

## Install & run

```bash
git clone https://github.com/eteitaxiv/pi-lounge.git
cd pi-lounge
npm install
npm run build     # builds the web app
npm start         # serves app + API on 127.0.0.1:3000
```

Open `http://127.0.0.1:3000`. For a private-network deployment, bind a
tailnet address and put it behind your reverse proxy of choice.

### Install it as an app

Pi Lounge is a PWA. In Chromium-based browsers, use the install icon in the
address bar (or **Settings → Install** inside Lounge). On iPhone/iPad, use
**Share → Add to Home Screen**. Once installed it runs standalone with its
own window, icon, and safe-area-aware layout; the service worker keeps the
app shell installable while all data stays live from your server.

### Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `LOUNGE_HOST` | `127.0.0.1` | Bind address. Never bind a public interface. |
| `LOUNGE_PORT` | `3000` | HTTP/WebSocket port |
| `PI_BIN` | `pi` | Path to the pi executable |
| `LOUNGE_DEFAULT_WORKSPACE` | `~/Workspace` | Where New Chat starts |
| `LOUNGE_PUBLIC_URL` | `http://<bind>:<port>` | URL reported by `/lounge` |
| `PI_LOUNGE_HOME` | `~/Dev/pi-chat` | Checkout `/lounge` boots outside Lounge |
| `LOUNGE_SETTINGS` | `~/.pi/agent/lounge-settings.json` | UI-only sidecar (workspace, pins, prefs) |
| `PI_CODING_AGENT_DIR` | `~/.pi/agent` | pi agent dir (sessions, SYSTEM.md, variables) |
| `KNOWLEDGE_DIR` | `~/.agents/knowledge` | Knowledge base root |
| `PI_SCHEDULER_STORE` | `~/.pi/agent/schedules` | Scheduler JSON store |
| `MNEMOSYNE_DATA_DIR` | `~/.mnemosyne/data` | Mnemosyne SQLite directory |
| `MNEMOSYNE_CLI` | `mnemosyne` | Mnemosyne executable |
| `PI_VARIABLES_FILE` | `<agent-dir>/variables.json` | Variables profile |
| `PI_VARIABLES_TIME` | unset | `1` enables clock variables |

## Security model — read this

**There is no authentication, by design.** Pi Lounge is a private-network
product: loopback or tailnet, nothing else. Anyone who can reach the server
can drive an agent with your privileges, read your sessions, edit your
knowledge, and browse your memory. Bind `127.0.0.1` or a tailnet address;
never expose it to the public internet. If you need wider access, put
authentication in front (reverse-proxy basic auth, Tailscale Serve, etc.)
rather than adding it to Lounge.

File mutations are confined to your home directory and refuse
credential/state directories (`.ssh`, `.gnupg`, `.pi`, `.agents`,
`.config`, `.local`, …). Rendered HTML is sanitized, and HTML previews run
in a sandboxed iframe with no scripts, same-origin access, or forms.

## Development

```bash
npm test          # 121 unit tests (framing, parsing, search, knowledge,
                  # fs safety, settings, titles, adaptive reasoning, sampler,
                  # specialists, extension-dialog parsing, OpenUI, citations,
                  # currency-safe math, Lounge guide)
npm run build     # production web build
npm run dev       # server with --watch
npm run dev:web   # Vite dev server with API/WS proxy
```

Layout:

```
server/   Node + TypeScript: RPC child manager, WebSocket, session scanner,
          knowledge store, memory browser, scheduler bridge, system editor,
          extension settings stores (adaptive, sampler, specialists)
web/      Vite + React + Tailwind: chat surface, Knowledge Studio, Memory,
          Schedules, System, Settings, Specialists
docs/     Screenshots
```

Working conventions live in `AGENTS.md` (kept local); the product and
architecture plan lives in `PLAN.md` (also local).

## Status & roadmap

**The core is feature-complete.** Chat, PWA, reconnect, Knowledge Studio,
Mnemosyne browser, Schedules, System editor, Settings, search, pins, the
mini file manager, rich rendering, OpenUI-style cards, citations/sources,
and the `/lounge` companion extension are all shipped and in daily use.

Ongoing work is polish: small UI refinements, ergonomics, and little
abilities as they come up. Someday, maybe: voice (local STT/TTS), household
multi-user, npm publishing with a `pi install npm:` listing, and a shared
`pi-knowledge-core` package when the validation rules next change.

Non-goals, forever: terminal panes, git/diff UI, worktrees, agent-tab
strips, code sandboxes, cloud relays, telemetry of any kind.

## License

MIT © 2026 Muratcan Şimşek. See [LICENSE](LICENSE).