import type { ClientMessage, ServerMessage, UiImage } from "../../server/src/shared/protocol.ts";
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

export type RequestErrorKind = "offline" | "rejected" | "unconfirmed";

export class WsRequestError extends Error {
  kind: RequestErrorKind;

  constructor(kind: RequestErrorKind, message: string) {
    super(message);
    this.name = "WsRequestError";
    this.kind = kind;
  }
}

type PendingRequest = {
  resolve: (message: any) => void;
  reject: (error: WsRequestError) => void;
  timer: ReturnType<typeof setTimeout>;
};
const pendingRequests = new Map<string, PendingRequest>();

function newRequestId(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `request-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/**
 * A request whose outcome is acknowledged by the server. There is deliberately
 * no automatic retry: a dropped acknowledgement is ambiguous, so the composer
 * keeps the text and asks the user to check before submitting it again.
 */
function wsRequest<T>(msg: ClientMessage, timeoutMs = 20_000): Promise<T> {
  if (!socket || socket.readyState !== 1) {
    return Promise.reject(new WsRequestError("offline", "No connection"));
  }
  const requestId = newRequestId();
  const wire = { ...msg, requestId } as ClientMessage;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingRequests.delete(requestId);
      reject(new WsRequestError("unconfirmed", "Lounge did not confirm the request in time"));
    }, timeoutMs);
    pendingRequests.set(requestId, { resolve, reject, timer });
    try {
      socket!.send(JSON.stringify(wire));
    } catch {
      clearTimeout(timer);
      pendingRequests.delete(requestId);
      reject(new WsRequestError("unconfirmed", "The connection failed before confirmation"));
    }
  });
}

function settleRequest(msg: ServerMessage): void {
  if (msg.t === "request_error") {
    const pending = pendingRequests.get(msg.requestId);
    if (!pending) return;
    clearTimeout(pending.timer);
    pendingRequests.delete(msg.requestId);
    pending.reject(new WsRequestError("rejected", msg.message));
    return;
  }
  if (msg.t !== "prompt_accepted" && msg.t !== "queue_recalled" && msg.t !== "abort_done") return;
  const pending = pendingRequests.get(msg.requestId);
  if (!pending) return;
  clearTimeout(pending.timer);
  pendingRequests.delete(msg.requestId);
  pending.resolve(msg);
}

function failPendingRequests(): void {
  const pending = [...pendingRequests.values()];
  pendingRequests.clear();
  for (const p of pending) {
    clearTimeout(p.timer);
    p.reject(new WsRequestError("unconfirmed", "Connection lost before Lounge confirmed the request"));
  }
}

export function wsPrompt(input: { chatId: string; message: string; images?: UiImage[] }) {
  return wsRequest<Extract<ServerMessage, { t: "prompt_accepted" }>>({ t: "prompt", ...input });
}

export function wsRecallQueue(chatId: string) {
  return wsRequest<Extract<ServerMessage, { t: "queue_recalled" }>>({ t: "recall_queue", chatId });
}

export function wsAbort(chatId: string) {
  return wsRequest<Extract<ServerMessage, { t: "abort_done" }>>({ t: "abort", chatId });
}

function connect() {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  const current = new WebSocket(`${proto}://${location.host}/ws`);
  socket = current;

  current.onopen = () => {
    if (socket !== current) return;
    retryMs = 500;
    useLounge.getState().setConnected(true);
    wsSend({ t: "hello" });
    // A fresh launch or reload starts on the hello page. Only restore the
    // in-memory chat across a transient reconnect; never auto-open the last
    // chat from a previous page load (MUST 2 still keeps it alive server-side).
    const active = useLounge.getState().activeChatId;
    if (active) wsSend({ t: "open", chatId: active });
  };

  current.onmessage = (ev) => {
    if (socket !== current) return;
    try {
      const msg = JSON.parse(ev.data) as ServerMessage;
      settleRequest(msg);
      useLounge.getState().applyServerMessage(msg);
    } catch {
      /* ignore malformed */
    }
  };

  current.onclose = () => {
    // A replaced socket must never disconnect or reject requests belonging to
    // the newer connection that superseded it.
    if (socket !== current) return;
    useLounge.getState().setConnected(false);
    socket = null;
    failPendingRequests();
    if (!wantConnected) return;
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = window.setTimeout(connect, retryMs);
    retryMs = Math.min(retryMs * 2, 8000);
  };

  current.onerror = () => {
    current.close();
  };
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
  return chatId;
}

export function stopWs() {
  wantConnected = false;
  socket?.close();
}
