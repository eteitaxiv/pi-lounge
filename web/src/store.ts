import { create } from "zustand";
import type {
  ChatUpdate,
  ChatView,
  ExtensionUiRequest,
  LiveChatSummary,
  ServerMessage,
  SessionSummary,
  TreeNode,
  UiMessage,
  UiPrefs,
} from "../../server/src/shared/protocol.ts";
import { saveDefaultWorkspace, setPinned } from "./api.ts";

export interface HistoricalView {
  summary: SessionSummary;
  messages: UiMessage[];
}

export type Theme = "dark" | "light";
export type AppView = "chats" | "knowledge" | "memory" | "schedules" | "settings" | "system";

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", theme === "light" ? "#f6f4ef" : "#0b0c0f");
}

export function initialTheme(): Theme {
  try {
    const saved = localStorage.getItem("lounge.theme");
    if (saved === "light" || saved === "dark") return saved;
  } catch {}
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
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
  appView: AppView;
  leftOpen: boolean;
  rightOpen: boolean;
  search: string;
  searchOpen: boolean;
  newChatOpen: boolean;
  toasts: { id: number; text: string }[];
  defaultWorkspace: string | null;
  theme: Theme;
  prefs: UiPrefs;
  // request/response payloads (settings popover, branching, tree, export)
  modelsPayload: { chatId: string; models: any[] } | null;
  thinkingLevelsPayload: { chatId: string; levels: string[] } | null;
  forkListPayload: { chatId: string; messages: Array<{ entryId: string; text: string }> } | null;
  forkResultPayload: { chatId: string; text: string | null; cancelled: boolean } | null;
  treePayload: { chatId: string; tree: TreeNode[]; leafId: string | null } | null;
  exportPayload: { chatId: string; path: string } | null;

  setConnected: (v: boolean) => void;
  applyServerMessage: (msg: ServerMessage) => void;
  setActive: (chatId: string | null) => void;
  addOptimisticChat: (chatId: string, cwd: string) => void;
  openHistory: (h: HistoricalView | null) => void;
  refreshSessions: () => Promise<void>;
  setAppView: (v: AppView) => void;
  toggleLeft: () => void;
  toggleRight: () => void;
  setSearch: (s: string) => void;
  setSearchOpen: (v: boolean) => void;
  setNewChatOpen: (v: boolean) => void;
  toast: (text: string) => void;
  setDefaultWorkspace: (ws: string) => void;
  saveWorkspace: (ws: string) => Promise<void>;
  pinSession: (file: string, pinned: boolean) => Promise<void>;
  loadPrefs: () => Promise<void>;
  setPref: (key: keyof UiPrefs, value: boolean) => Promise<void>;
  resolveExtensionUi: (chatId: string, id: string) => void;
  setTheme: (t: Theme) => void;
  toggleTheme: () => void;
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

/** Track running turns so a reconnect can say "finished while you were away". */
function trackRunning(chatId: string, running: boolean, toast: (t: string) => void) {
  const key = `lounge.running.${chatId}`;
  try {
    if (running) {
      localStorage.setItem(key, "1");
      return;
    }
    if (localStorage.getItem(key)) {
      localStorage.removeItem(key);
      const active = useLounge.getState().activeChatId;
      if (document.visibilityState === "hidden" || active !== chatId) {
        toast("A turn finished while you were away");
      }
    }
  } catch {}
}

export const useLounge = create<LoungeState>((set, get) => ({
  connected: false,
  liveChats: [],
  views: {},
  activeChatId: null,
  history: null,
  sessions: [],
  sessionsLoading: false,
  appView: "chats",
  // Phones always start with both sidebars closed — an open mobile sidebar is
  // a full-screen overlay, and it must never be the first thing a user sees
  // (even if the desktop layout was left open in localStorage).
  leftOpen: typeof window !== "undefined" && window.matchMedia("(min-width: 900px)").matches && ls("lounge.leftOpen", true),
  rightOpen: typeof window !== "undefined" && window.matchMedia("(min-width: 900px)").matches && ls("lounge.rightOpen", true),
  search: "",
  searchOpen: false,
  newChatOpen: false,
  toasts: [],
  defaultWorkspace: null,
  theme: "dark",
  prefs: { notesOpen: false, thinkingOpen: false, toolsOpen: false },
  modelsPayload: null,
  thinkingLevelsPayload: null,
  forkListPayload: null,
  forkResultPayload: null,
  treePayload: null,
  exportPayload: null,

  setConnected: (v) => set({ connected: v }),

  setActive: (chatId) => {
    set({ activeChatId: chatId, history: null, appView: "chats" });
    try {
      if (chatId) localStorage.setItem("lounge.lastChat", chatId);
      else localStorage.removeItem("lounge.lastChat");
    } catch {}
  },

  addOptimisticChat: (chatId, cwd) => {
    const view: ChatView = {
      chatId,
      cwd,
      messages: [],
      streaming: null,
      extensionUi: [],
      running: false,
      queue: { steering: 0, followUp: 0 },
      toolRunning: null,
      status: null,
      model: null,
      thinkingLevel: null,
      steeringMode: null,
      autoCompaction: null,
      stats: null,
      title: null,
      sessionFile: null,
      sessionName: null,
      error: null,
    };
    set({ views: { ...get().views, [chatId]: view }, activeChatId: chatId, history: null, appView: "chats" });
    try {
      localStorage.setItem("lounge.lastChat", chatId);
    } catch {}
  },

  openHistory: (h) => set({ history: h, activeChatId: null, appView: "chats" }),

  setDefaultWorkspace: (ws) => set({ defaultWorkspace: ws }),

  saveWorkspace: async (ws) => {
    const saved = await saveDefaultWorkspace(ws);
    set({ defaultWorkspace: saved });
  },

  pinSession: async (file, pinned) => {
    await setPinned(file, pinned);
    await get().refreshSessions();
  },

  loadPrefs: async () => {
    try {
      const res = await fetch("/api/settings");
      const data = await res.json();
      const ui = data?.ui ?? {};
      set({
        prefs: {
          notesOpen: !!ui.notesOpen,
          thinkingOpen: !!ui.thinkingOpen,
          toolsOpen: !!ui.toolsOpen,
        },
        ...(typeof data?.defaultWorkspace === "string" ? { defaultWorkspace: data.defaultWorkspace } : {}),
      });
    } catch {
      /* keep defaults */
    }
  },

  setPref: async (key, value) => {
    const prev = get().prefs;
    set({ prefs: { ...prev, [key]: value } });
    try {
      await fetch("/api/settings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ui: { [key]: value } }),
      });
    } catch {
      set({ prefs: prev });
      get().toast("Could not save setting");
    }
  },

  resolveExtensionUi: (chatId, id) => {
    const view = get().views[chatId];
    if (!view) return;
    set({
      views: {
        ...get().views,
        [chatId]: { ...view, extensionUi: view.extensionUi.filter((r) => r.id !== id) },
      },
    });
  },

  setAppView: (v) => set({ appView: v }),

  applyServerMessage: (msg) => {
    const state = get();
    switch (msg.t) {
      case "snapshot":
        set({ liveChats: msg.chats });
        break;
      case "chat:state":
        trackRunning(msg.view.chatId, msg.view.running, get().toast);
        set({
          views: { ...state.views, [msg.view.chatId]: msg.view },
          activeChatId: msg.view.chatId,
          history: null,
          appView: "chats",
        });
        try {
          localStorage.setItem("lounge.lastChat", msg.view.chatId);
        } catch {}
        break;
      case "chat:update": {
        const view = state.views[msg.chatId];
        if (!view) break;
        const u = msg as ChatUpdate & { t: string; chatId: string };
        if (u.patch?.running !== undefined) trackRunning(msg.chatId, u.patch.running, get().toast);
        let messages = view.messages;
        let streaming = view.streaming;
        let extensionUi = view.extensionUi;
        if (u.uiDone) extensionUi = extensionUi.filter((r) => r.id !== u.uiDone);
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
              extensionUi,
              ...(u.patch ?? {}),
            },
          },
        });
        break;
      }
      case "chat:ui": {
        const view = state.views[msg.chatId];
        if (!view) break;
        const req: ExtensionUiRequest = msg.request;
        set({
          views: {
            ...state.views,
            [msg.chatId]: { ...view, extensionUi: [...view.extensionUi, req] },
          },
        });
        break;
      }
      case "chat:missing": {
        // Stale id (server restarted, chat closed elsewhere) — drop it
        // silently instead of toasting "chat not found".
        const views = { ...state.views };
        delete views[msg.chatId];
        set({ views, ...(state.activeChatId === msg.chatId ? { activeChatId: null } : {}) });
        try {
          if (localStorage.getItem("lounge.lastChat") === msg.chatId) localStorage.removeItem("lounge.lastChat");
        } catch {}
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
      case "models":
        set({ modelsPayload: { chatId: msg.chatId, models: msg.models } });
        break;
      case "thinking_levels":
        set({ thinkingLevelsPayload: { chatId: msg.chatId, levels: msg.levels } });
        break;
      case "fork_messages":
        set({ forkListPayload: { chatId: msg.chatId, messages: msg.messages } });
        break;
      case "fork_result":
        set({ forkResultPayload: { chatId: msg.chatId, text: msg.text, cancelled: msg.cancelled } });
        break;
      case "tree":
        set({ treePayload: { chatId: msg.chatId, tree: msg.tree, leafId: msg.leafId } });
        break;
      case "export_html":
        set({ exportPayload: { chatId: msg.chatId, path: msg.path } });
        break;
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
  setSearchOpen: (v) => set({ searchOpen: v }),
  setNewChatOpen: (v) => set({ newChatOpen: v }),

  toast: (text) => {
    const id = ++toastSeq;
    set({ toasts: [...get().toasts, { id, text }] });
    setTimeout(() => {
      set({ toasts: get().toasts.filter((t) => t.id !== id) });
    }, 4500);
  },

  setTheme: (t) => {
    set({ theme: t });
    applyTheme(t);
    try {
      localStorage.setItem("lounge.theme", t);
    } catch {}
  },

  toggleTheme: () => {
    get().setTheme(get().theme === "dark" ? "light" : "dark");
  },
}));