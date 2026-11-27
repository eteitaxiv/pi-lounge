import { create } from "zustand";
import type {
  ChatUpdate,
  ChatView,
  ExtensionUiRequest,
  LiveChatSummary,
  ServerMessage,
  SessionSummary,
  UiMessage,
} from "../../server/src/shared/protocol.ts";

export interface HistoricalView {
  summary: SessionSummary;
  messages: UiMessage[];
}

interface LoungeState {
  // connection
  connected: boolean;
  // live chats
  liveChats: LiveChatSummary[];
  views: Record<string, ChatView>;
  activeChatId: string | null;
  // historical (read-only) view
  history: HistoricalView | null;
  // session index
  sessions: SessionSummary[];
  sessionsLoading: boolean;
  // ui prefs
  leftOpen: boolean;
  rightOpen: boolean;
  search: string;
  toasts: { id: number; text: string }[];
  defaultWorkspace: string | null;

  setConnected: (v: boolean) => void;
  applyServerMessage: (msg: ServerMessage) => void;
  setActive: (chatId: string | null) => void;
  openHistory: (h: HistoricalView | null) => void;
  refreshSessions: () => Promise<void>;
  toggleLeft: () => void;
  toggleRight: () => void;
  setSearch: (s: string) => void;
  toast: (text: string) => void;
  setDefaultWorkspace: (ws: string) => void;
}

let toastSeq = 0;

const ls = (key: string, fallback: boolean) => {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v === "1";
  } catch {
    return fallback;
  }
};

export const useLounge = create<LoungeState>((set, get) => ({
  connected: false,
  liveChats: [],
  views: {},
  activeChatId: null,
  history: null,
  sessions: [],
  sessionsLoading: false,
  leftOpen: ls("lounge.leftOpen", true),
  rightOpen: ls("lounge.rightOpen", true),
  search: "",
  toasts: [],
  defaultWorkspace: null,

  setConnected: (v) => set({ connected: v }),

  setActive: (chatId) => {
    set({ activeChatId: chatId, history: null });
    try {
      if (chatId) localStorage.setItem("lounge.lastChat", chatId);
      else localStorage.removeItem("lounge.lastChat");
    } catch {}
  },

  openHistory: (h) => set({ history: h, activeChatId: null }),

  setDefaultWorkspace: (ws) => set({ defaultWorkspace: ws }),

  applyServerMessage: (msg) => {
    const state = get();
    switch (msg.t) {
      case "snapshot":
        set({ liveChats: msg.chats });
        break;
      case "chat:state":
        set({
          views: { ...state.views, [msg.view.chatId]: msg.view },
          activeChatId: msg.view.chatId,
          history: null,
        });
        try {
          localStorage.setItem("lounge.lastChat", msg.view.chatId);
        } catch {}
        break;
      case "chat:update": {
        const view = state.views[msg.chatId];
        if (!view) break;
        const u = msg as ChatUpdate & { t: string; chatId: string };
        let messages = view.messages;
        let streaming = view.streaming;
        if (u.append) messages = [...messages, u.append];
        if (u.streaming !== undefined) streaming = u.streaming;
        if (u.toolStatus) {
          messages = messages.map((m) => {
            if (m.kind !== "assistant" || m.id !== u.toolStatus!.messageId) return m;
            return {
              ...m,
              blocks: m.blocks.map((b) =>
                b.type === "toolCall" && b.id === u.toolStatus!.toolCallId ? { ...b, status: u.toolStatus!.status } : b,
              ),
            };
          });
        }
        set({
          views: {
            ...state.views,
            [msg.chatId]: {
              ...view,
              messages,
              streaming,
              ...(u.patch ?? {}),
            },
          },
        });
        break;
      }
      case "chat:ui": {
        const view = state.views[msg.chatId];
        if (!view) break;
        // Extension dialog arrives as a bubble; store in view.extensionUi.
        const req: ExtensionUiRequest = msg.request;
        set({
          views: {
            ...state.views,
            [msg.chatId]: { ...view, extensionUi: [...view.extensionUi, req] },
          },
        });
        break;
      }
      case "chat:ended": {
        const views = { ...state.views };
        delete views[msg.chatId];
        set({ views });
        if (state.activeChatId === msg.chatId) {
          set({ activeChatId: null });
          get().toast(msg.reason);
        }
        void get().refreshSessions();
        break;
      }
      case "error":
        get().toast(msg.message);
        break;
    }
  },

  refreshSessions: async () => {
    set({ sessionsLoading: true });
    try {
      const res = await fetch("/api/sessions");
      const data = await res.json();
      set({ sessions: data.sessions ?? [] });
    } catch {
      /* offline — keep old list */
    } finally {
      set({ sessionsLoading: false });
    }
  },

  toggleLeft: () => {
    const v = !get().leftOpen;
    set({ leftOpen: v });
    try {
      localStorage.setItem("lounge.leftOpen", v ? "1" : "0");
    } catch {}
  },

  toggleRight: () => {
    const v = !get().rightOpen;
    set({ rightOpen: v });
    try {
      localStorage.setItem("lounge.rightOpen", v ? "1" : "0");
    } catch {}
  },

  setSearch: (s) => set({ search: s }),

  toast: (text) => {
    const id = ++toastSeq;
    set({ toasts: [...get().toasts, { id, text }] });
    setTimeout(() => {
      set({ toasts: get().toasts.filter((t) => t.id !== id) });
    }, 4500);
  },
}));
