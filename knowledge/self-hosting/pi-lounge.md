# Pi Lounge — Our Own Web UI for pi (Phase 1 Live)

**Repo**: `~/Dev/pi-chat` · **Live**: `https://lounge.muratcansimsek.tr` (hel Caddy → `100.124.124.101:30303`) · **Service**: systemd user unit `pi-lounge.service` on pi (enabled). PLAN.md = product truth, AGENTS.md = conventions; **both must be kept current** (Muratcan's standing rule).

## Architecture (built 2026-11-27, Phase 0+1)
- Standalone Node server (Fastify + ws, TS strip-mode — **no enums/parameter properties**, they break `node file.ts`), one server-owned `pi --mode rpc` child per live chat, cwd = chat workspace. Children run **with session persistence** (deviation from the original `--no-session` sketch) so Lounge chats land in pi's own session store.
- Protocol invariants (from pi docs): LF-byte-only framing (never readline — U+2028/U+2029 trap), correlate by id, `prompt` ok ≠ done (wait `agent_settled`), stderr never protocol. All in `server/src/rpc/`.
- `ChatViewAssembler` turns session events into renderable transcripts server-side; reconnect = replay full view (MUST 2 verified: mid-turn reload restores the in-flight turn). Web client stays thin.
- pi's files are the only truth: sessions `~/.pi/agent/sessions/<munged-cwd>/*.jsonl` (sidebar scans all cwds, mtime cache); UI state only in localStorage (sidebars, last chat).

## Stack & UI
- Web: Vite + React 19 + Tailwind 4 + zustand; react-markdown/gfm/katex/highlight/lazy-mermaid. Answer-first rendering: last text after final toolCall = expanded answer; earlier blocks = pills (💭/⚡/📝) with friendly tool labels (`Pills.tsx`).
- PWA installable; icons generated dependency-free (`web/scripts/make-icons.mjs`, rounded-SDF π mark, amber #d4a253 on #131110).
- Extension UI dialogs render as chat bubbles (`ExtensionBubbles.tsx`); `notify` → transcript notice.

## Ops
- Rebuild+restart: `npm run build` in repo, then `systemctl --user restart pi-lounge`. Env: LOUNGE_HOST/PORT, PI_BIN (absolute `/home/gerge/.pi/agent/bin/pi` in the unit).
- Tests: `npm test` (17: framing, assembler, session parse). E2E: `node server/src/e2e.ts <port>` against a running server. Smoke: `server/src/smoke.ts`.
- No auth ever (private-network product); trust boundary in PLAN §8.

## Open threads (Phase 2)
Drag-and-drop images onto composer; full-text search; fork/branch UI; chat settings popover (model/thinking pickers exist server-side: `set_model`, `set_thinking_level`, `get_available_models`); auto-titles; context %; Knowledge Studio; Schedules surface. Watch: pi-web's issue #447-style answer misclassification must never return.
