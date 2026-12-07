import type { ClientMessage } from "../../server/src/shared/protocol.ts";
import { useLounge } from "./store.ts";

let socket: WebSocket | null = null;
let retryMs = 500;
let retryTimer: number | null = null;
let wantConnected = true;

export function wsSend(msg: ClientMessage): boolean {
  if (!socket || socket.readyState !== 1) return false;
  socket.send(JSON.stringify(msg));
  return true;
}

function connect() {
  const store = useLounge.getState();
  const proto = location.protocol === "https:" ? "wss" : "ws";
  socket = new WebSocket(`${proto}://${location.host}/ws`);

  socket.onopen = () => {
    retryMs = 500;
    useLounge.getState().setConnected(true);
    wsSend({ t: "hello" });
    // Restore the live chat we had open, if any (state replay on reconnect).
    const active = useLounge.getState().activeChatId;
    if (active) {
      wsSend({ t: "open", chatId: active });
    } else {
      // After a reload, reopen the last live chat (MUST 2).
      try {
        const last = localStorage.getItem("lounge.lastChat");
        if (last) wsSend({ t: "open", chatId: last });
      } catch {}
    }
  };

  socket.onmessage = (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      useLounge.getState().applyServerMessage(msg);
    } catch {
      /* ignore malformed */
    }
  };

  socket.onclose = () => {
    useLounge.getState().setConnected(false);
    socket = null;
    if (!wantConnected) return;
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = window.setTimeout(connect, retryMs);
    retryMs = Math.min(retryMs * 2, 8000);
  };

  socket.onerror = () => {
    socket?.close();
  };
  void store;
}

export function startWs() {
  wantConnected = true;
  connect();
  // Reconnect eagerly when the tab becomes visible again (phone backgrounding).
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && (!socket || socket.readyState > 1)) {
      if (retryTimer) clearTimeout(retryTimer);
      retryMs = 500;
      connect();
    }
  });
}

/**
 * Start a chat optimistically: the pane appears instantly with a client-side
 * id, and the server adopts that id while pi warms up in the background.
 */
export function startNewChat(cwd?: string) {
  const state = useLounge.getState();
  const workspace = cwd ?? state.defaultWorkspace ?? undefined;
  const chatId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `chat-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  state.addOptimisticChat(chatId, workspace ?? "");
  wsSend({ t: "new", chatId, ...(workspace ? { cwd: workspace } : {}) });
}

export function stopWs() {
  wantConnected = false;
  socket?.close();
}
