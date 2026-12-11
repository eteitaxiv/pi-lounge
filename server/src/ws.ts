import type { FastifyInstance } from "fastify";
import type { WebSocket } from "ws";
import type { ChatEvents, ChatManager } from "./chats/manager.ts";
import type { SessionScanner } from "./sessions/scan.ts";
import { expandSessionReferences } from "./sessions/reference.ts";
import type { ClientMessage } from "./shared/protocol.ts";

/**
 * WebSocket layer. One connection per browser tab; the server keeps
 * everything alive between connections (MUST 2). Reconnect sends the
 * snapshot + full chat state, so a turn still in flight is restored.
 */
export function registerWs(app: FastifyInstance, manager: ChatManager, scanner: SessionScanner) {
  app.get("/ws", { websocket: true }, (socket: WebSocket, _req) => {
    const send = (msg: any) => {
      if (socket.readyState === 1) socket.send(JSON.stringify(msg));
    };

    const listener: ChatEvents = {
      onUpdate: (chatId, update) => send({ t: "chat:update", chatId, ...update }),
      onExtensionUi: (chatId, request) => send({ t: "chat:ui", chatId, request }),
      onCustomUi: (chatId, screen) => send({ t: "custom_ui", chatId, screen }),
      onEnded: (chatId, reason) => send({ t: "chat:ended", chatId, reason }),
      onListChanged: () => send({ t: "snapshot", chats: manager.list() }),
      // Full-state pushes (resync after branch switches, etc.)
      onState: (view) => send({ t: "chat:state", view }),
    };
    manager.addListener(listener);

    socket.on("message", async (raw: Buffer) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(raw.toString("utf-8"));
      } catch {
        return;
      }
      try {
        switch (msg.t) {
          case "hello":
            send({ t: "snapshot", chats: manager.list() });
            break;
          case "open": {
            const view = manager.snapshot(msg.chatId);
            if (view) send({ t: "chat:state", view });
            else send({ t: "chat:missing", chatId: msg.chatId });
            break;
          }
          case "new": {
            const view = await manager.create({ cwd: msg.cwd, chatId: msg.chatId });
            send({ t: "chat:state", view });
            break;
          }
          case "resume": {
            const view = await manager.create({ resumeFile: msg.file });
            send({ t: "chat:state", view });
            break;
          }
          case "prompt": {
            // `[title](#session:id)` links become quoted <session-reference> blocks.
            const message = await expandSessionReferences(msg.message, async (id) => {
              const summary = await scanner.byId(id);
              return summary ? scanner.reference(summary.file) : null;
            });
            // Acceptance, not run completion: only an acknowledgement may clear
            // the composer's submitted text. Normally pi's disposition is that
            // acknowledgement — but pi reports "handled" only after an
            // extension command's handler returns, and a settings wizard
            // (/imagerouter, /adaptive…) waits on a dialog first. The child
            // opening a dialog during a slash prompt is proof that pi accepted
            // the command, so acknowledge then; otherwise the composer would
            // sit on "Waiting for Lounge to accept…" until its timeout while
            // the wizard politely waits for the user.
            let acknowledged = !msg.requestId;
            let echoed = false;
            const acknowledge = (disposition: string | undefined) => {
              if (acknowledged) return;
              acknowledged = true;
              send({ t: "prompt_accepted", chatId: msg.chatId, requestId: msg.requestId, disposition });
            };
            // Extension commands are consumed without a run; echo the invocation
            // once — when the wizard opens, or when the command finishes.
            const echo = () => {
              if (echoed) return;
              echoed = true;
              send({ t: "command_handled", chatId: msg.chatId, command: msg.message.trim() });
            };
            const slash = message.trim().startsWith("/");
            const disposition = await manager.prompt(
              msg.chatId,
              message,
              msg.images,
              slash
                ? () => {
                    acknowledge("handled");
                    echo();
                  }
                : undefined,
            );
            if (disposition === "handled") echo();
            acknowledge(disposition);
            break;
          }
          case "recall_queue": {
            const steering = await manager.recallQueue(msg.chatId);
            send({ t: "queue_recalled", chatId: msg.chatId, requestId: msg.requestId, steering });
            break;
          }
          case "abort": {
            const steering = await manager.abort(msg.chatId);
            if (msg.requestId) send({ t: "abort_done", chatId: msg.chatId, requestId: msg.requestId, steering });
            break;
          }
          case "close":
            await manager.close(msg.chatId);
            break;
          case "ui_response":
            manager.respondExtensionUi(msg.chatId, msg.id, msg.response);
            break;
          case "models": {
            const { models, scopedModels } = await manager.availableModels(msg.chatId);
            send({ t: "models", chatId: msg.chatId, models, scopedModels });
            break;
          }
          case "thinking_levels": {
            const levels = await manager.thinkingLevels(msg.chatId);
            send({ t: "thinking_levels", chatId: msg.chatId, levels });
            break;
          }
          case "set_model":
            await manager.setModel(msg.chatId, msg.provider, msg.modelId);
            break;
          case "set_thinking":
            await manager.setThinking(msg.chatId, msg.level);
            break;
          case "set_steering_mode":
            await manager.setSteeringMode(msg.chatId, msg.mode);
            break;
          case "set_auto_compaction":
            await manager.setAutoCompaction(msg.chatId, msg.enabled);
            break;
          case "stats":
            await manager.refreshStats(msg.chatId);
            break;
          case "tree": {
            const { tree, leafId } = await manager.tree(msg.chatId);
            send({ t: "tree", chatId: msg.chatId, tree, leafId });
            break;
          }
          case "export_html": {
            const path = await manager.exportHtml(msg.chatId);
            send({ t: "export_html", chatId: msg.chatId, path });
            break;
          }
          case "rename":
            await manager.rename(msg.chatId, msg.name);
            break;
          case "fork_messages": {
            const messages = await manager.forkMessages(msg.chatId);
            send({ t: "fork_messages", chatId: msg.chatId, messages });
            break;
          }
          case "fork": {
            const res = await manager.fork(msg.chatId, msg.entryId);
            send({ t: "fork_result", chatId: msg.chatId, text: res.text, cancelled: res.cancelled });
            break;
          }
          case "branch":
            await manager.branch(msg.chatId, msg.matchText, msg.message);
            break;
          case "commands": {
            const commands = await manager.commands(msg.chatId);
            send({ t: "commands", chatId: msg.chatId, commands });
            break;
          }
          case "compact":
            await manager.compact(msg.chatId, msg.instructions);
            break;
          case "title":
            await manager.runTitle(msg.chatId);
            break;
          case "title_session": {
            // Reuse an already-live chat for this session file; otherwise
            // resume it, then run pi-ete-titles' /title in it.
            const existing = manager.list().find((c) => c.sessionFile === msg.file);
            const view = existing
              ? manager.snapshot(existing.chatId)
              : await manager.create({ resumeFile: msg.file });
            if (!view) throw new Error("could not open session");
            send({ t: "chat:state", view });
            await manager.runTitle(view.chatId);
            break;
          }
          case "custom_ui_input":
            manager.customUiInput(msg.chatId, msg.id, msg.data, msg.close);
            break;
          default:
            break;
        }
      } catch (err: any) {
        const message = err.message ?? String(err);
        // Request-scoped failures return to the exact composer submission;
        // unrelated legacy/fire-and-forget commands keep the old toast path.
        if ("requestId" in msg && msg.requestId) send({ t: "request_error", requestId: msg.requestId, message });
        else send({ t: "error", message });
      }
    });

    socket.on("close", () => {
      manager.removeListener(listener);
    });
  });
}
