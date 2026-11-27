# Pi Lounge

A chat-first web UI for [pi](https://github.com/earendil-works/pi) — built for
using pi as a **personal assistant and companion harness**, not a coding IDE.

- ChatGPT-style chat list, warm dark theme, mobile-first PWA.
- Sessions are server-owned `pi --mode rpc` children: close the browser, the
  agent keeps working; reconnect and the live chat (including a turn still
  streaming) is restored.
- pi's own files are the only source of truth: sessions live in
  `~/.pi/agent/sessions/`, knowledge in `~/.agents/knowledge/`.
- Answer-first rendering: the final assistant text is the answer; tool
  activity collapses into friendly pills.
- **No auth, by design.** Private-network product (loopback or tailnet).
  Never expose it to the public internet.

## Run

```bash
npm install
npm run build        # builds the web frontend
npm start            # serves app + API (binds tailnet IP by default)
```

Environment: `LOUNGE_HOST` (default `127.0.0.1`), `LOUNGE_PORT`
(default `3000`), `PI_BIN` (default `pi`), `LOUNGE_DEFAULT_WORKSPACE`
(default `~/Workspace`).

## Layout

- `PLAN.md` — product & architecture plan
- `AGENTS.md` — working conventions
- `server/` — Node + TypeScript backend: RPC child manager, WebSocket,
  session scanner, static assets
- `web/` — Vite + React + Tailwind frontend
