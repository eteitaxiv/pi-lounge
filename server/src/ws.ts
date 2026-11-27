import type { FastifyInstance } from "fastify";
import type { WebSocket } from "ws";
import type { ChatEvents, ChatManager } from "./chats/manager.ts";
import type { ClientMessage } from "./shared/protocol.ts";

/**
 * WebSocket layer. One connection per browser tab; the server keeps
 * everything alive between connections (MUST 2). Reconnect sends the
 * snapshot + full chat state, so a turn still in flight is restored.
 */
export function registerWs(app: FastifyInstance, manager: ChatManager) {
  app.get("/ws", { websocket: true }, (socket: WebSocket, _req) => {
    const send = (msg: any) => {
      if (socket.readyState === 1) socket.send(JSON.stringify(msg));
    };

    const listener: ChatEvents = {
      onUpdate: (chatId, update) => send({ t: "chat:update", chatId, ...update }),
      onExtensionUi: (chatId, request) => send({ t: "chat:ui", chatId, request }),
      onEnded: (chatId, reason) => send({ t: "chat:ended", chatId, reason }),
      onListChanged: () => send({ t: "snapshot", chats: manager.list() }),
      onState: () => {}, // unused; state is pushed directly in handlers below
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
            else send({ t: "error", message: "chat not found" });
            break;
          }
          case "new": {
            const view = await manager.create({ cwd: msg.cwd });
            send({ t: "chat:state", view });
            break;
          }
          case "resume": {
            const view = await manager.create({ resumeFile: msg.file });
            send({ t: "chat:state", view });
            break;
          }
          case "prompt":
            await manager.prompt(msg.chatId, msg.message, msg.images);
            break;
          case "abort":
            await manager.abort(msg.chatId);
            break;
          case "close":
            await manager.close(msg.chatId);
            break;
          case "ui_response":
            manager.respondExtensionUi(msg.chatId, msg.id, msg.response);
            break;
          default:
            break;
        }
      } catch (err: any) {
        send({ t: "error", message: err.message ?? String(err) });
      }
    });

    socket.on("close", () => {
      manager.removeListener(listener);
    });
  });
}
