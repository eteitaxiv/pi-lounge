import { create } from "zustand";
import type {
  ChatUpdate,
  ChatView,
  CustomUiScreen,
  ExtensionUiRequest,
  LiveChatSummary,
  PiCommand,
  ServerMessage,
  SessionSummary,
  TreeNode,
  UiMessage,
  ChatRef,
  UiPrefs,
} from "../../server/src/shared/protocol.ts";
import { saveDefaultWorkspace, setPinned } from "./api.ts";
import { clearChatReadingLocks } from "./reading.ts";

export interface HistoricalView {
  summary: SessionSummary;
  messages: UiMessage[];
}

export type Theme = "dark" | "light";
export type AppView =
  | "chats"
  | "knowledge"
  | "memory"
  | "schedules"
  | "settings"
  | "skills"
  | "specialists"
  | "system";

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
  home: string | null;
  theme: Theme;
  prefs: UiPrefs;
  // slash commands discovered per live chat
  commands: Record<string, PiCommand[]>;
  /** Header ? → composer insertion request. */
  commandInsert: { chatId: string; text: string; nonce: number } | null;
  /** A handled extension command we are watching for visible output. */
  commandWatch: { chatId: string; name: string; sawOutput: boolean } | null;
  /** When the composer last sent a slash command, and when a chat last showed output. */
  commandSentAt: Record<string, number>;
  commandActivity: Record<string, number>;
  /** Terminal-only extension UIs captured by the bridge, per chat. */
  customUi: Record<string, CustomUiScreen[]>;
  /** Chats queued for the next message, per composer (chat references). */
  chatRefs: Record<string, ChatRef[]>;
  // request/response payloads (settings popover, branching, tree, export)
  modelsPayload: { chatId: string; models: any[]; scopedModels: any[] } | null;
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
  setHome: (home: string) => void;
  saveWorkspace: (ws: string) => Promise<void>;
  pinSession: (file: string, pinned: boolean) => Promise<void>;
  loadPrefs: () => Promise<void>;
  setPref: (key: keyof UiPrefs, value: boolean) => Promise<void>;
  resolveExtensionUi: (chatId: string, id: string) => void;
  insertCommand: (chatId: string, text: string) => void;
  clearCommandInsert: () => void;
  noteCommandSent: (chatId: string) => void;
  dismissCustomUi: (chatId: string, id: string) => void;
  addChatRef: (chatId: string, ref: ChatRef) => void;
  removeChatRef: (chatId: string, id: string) => void;
  clearChatRefs: (chatId: string) => void;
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
  home: null,
  theme: "dark",
  prefs: { notesOpen: false, thinkingOpen: false, toolsOpen: false },
  commands: {},
  commandInsert: null,
  commandWatch: null,
  commandSentAt: {},
  commandActivity: {},
  customUi: {},
  chatRefs: {},
  modelsPayload: null,
  thinkingLevelsPayload: null,
  forkListPayload: null,
  forkResultPayload: null,
  treePayload: null,
  exportPayload: null,

  setConnected: (v) => set({ connected: v }),

  setActive: (chatId) => set({ activeChatId: chatId, history: null, appView: "chats" }),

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
      widgets: {},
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
  },

  openHistory: (h) => set({ history: h, activeChatId: null, appView: "chats" }),

  setDefaultWorkspace: (ws) => set({ defaultWorkspace: ws }),

  setHome: (home) => set({ home }),

  insertCommand: (chatId, text) => set({ commandInsert: { chatId, text, nonce: Date.now() } }),

  clearCommandInsert: () => set({ commandInsert: null }),

  noteCommandSent: (chatId) =>
    set({
      commandSentAt: { ...get().commandSentAt, [chatId]: Date.now() },
      commandWatch: null,
    }),

  dismissCustomUi: (chatId, id) => {
    const list = get().customUi[chatId] ?? [];
    set({ customUi: { ...get().customUi, [chatId]: list.filter((s) => s.id !== id) } });
  },

  addChatRef: (chatId, ref) => {
    const list = get().chatRefs[chatId] ?? [];
    if (list.some((r) => r.id === ref.id)) return;
    set({ chatRefs: { ...get().chatRefs, [chatId]: [...list, ref] } });
  },

  removeChatRef: (chatId, id) =>
    set({ chatRefs: { ...get().chatRefs, [chatId]: (get().chatRefs[chatId] ?? []).filter((r) => r.id !== id) } }),

  clearChatRefs: (chatId) => set({ chatRefs: { ...get().chatRefs, [chatId]: [] } }),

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
    // A watched extension command produced something visible — stop the
    // "terminal-only?" timer from firing.
    const watch = state.commandWatch;
    if (watch) {
      if ((msg.t === "chat:ui" || msg.t === "custom_ui") && msg.chatId === watch.chatId) {
        set({ commandWatch: { ...watch, sawOutput: true } });
      } else if (msg.t === "chat:update" && msg.chatId === watch.chatId && (msg.append || msg.streaming)) {
        set({ commandWatch: { ...watch, sawOutput: true } });
      }
    }
    if (msg.t === "chat:ui" || msg.t === "custom_ui" || (msg.t === "chat:update" && (msg.append || msg.streaming))) {
      set({ commandActivity: { ...get().commandActivity, [msg.chatId]: Date.now() } });
    }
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
        break;
      case "chat:update": {
        const view = state.views[msg.chatId];
        if (!view) break;
        const u = msg as ChatUpdate & { t: string; chatId: string };
        if (u.patch?.running !== undefined) trackRunning(msg.chatId, u.patch.running, get().toast);
        // A new session name (pi-ete-titles, /title, rename) also changes the
        // historical session list's title — refresh it in the background.
        if (u.patch?.sessionName !== undefined) void get().refreshSessions();
        let messages = view.messages;
        let streaming = view.streaming;
        let extensionUi = view.extensionUi;
        if (u.uiDone) extensionUi = extensionUi.filter((r) => r.id !== u.uiDone);
        if (u.append) messages = [...messages, u.append];
        if (u.streaming !== undefined) streaming = u.streaming;
        // An aborted turn clears the streaming partial without appending a
        // settled message. No preserved panel will take over the reading
        // lock, so release it here or the transcript would stop following.
        if (u.streaming === null && !u.append) clearChatReadingLocks(msg.chatId);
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
        const customUi = { ...state.customUi };
        delete customUi[msg.chatId];
        set({ views, customUi, ...(state.activeChatId === msg.chatId ? { activeChatId: null } : {}) });
        break;
      }
      case "chat:ended": {
        const views = { ...state.views };
        delete views[msg.chatId];
        const customUi = { ...state.customUi };
        delete customUi[msg.chatId];
        set({ views, customUi });
        if (state.activeChatId === msg.chatId) {
          set({ activeChatId: null });
          get().toast(msg.reason);
        }
        void get().refreshSessions();
        break;
      }
      case "models":
        set({ modelsPayload: { chatId: msg.chatId, models: msg.models, scopedModels: msg.scopedModels ?? [] } });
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
      case "commands":
        set({ commands: { ...state.commands, [msg.chatId]: msg.commands } });
        break;
      case "custom_ui": {
        const list = state.customUi[msg.chatId] ?? [];
        if (msg.screen.closed) {
          set({ customUi: { ...state.customUi, [msg.chatId]: list.filter((s) => s.id !== msg.screen.id) } });
        } else {
          const idx = list.findIndex((s) => s.id === msg.screen.id);
          const next = idx >= 0 ? list.map((s) => (s.id === msg.screen.id ? msg.screen : s)) : [...list, msg.screen];
          set({ customUi: { ...state.customUi, [msg.chatId]: next } });
        }
        break;
      }
      case "command_handled": {
        // Extension commands are consumed without a normal user-message event,
        // so echo the invocation locally. If nothing renders shortly after,
        // tell the user it is probably a terminal-only UI (e.g. /token-burden).
        const view = state.views[msg.chatId];
        if (!view) break;
        const echo: UiMessage = {
          kind: "notice",
          id: `cmd-${Date.now()}`,
          notice: "info",
          text: `Command: ${msg.command}`,
          timestamp: Date.now(),
        };
        const name = msg.command.trim().split(/\s+/)[0] || msg.command;
        const sentAt = get().commandSentAt[msg.chatId] ?? 0;
        const sawOutput = sentAt > 0 && (get().commandActivity[msg.chatId] ?? 0) >= sentAt;
        set({
          views: { ...state.views, [msg.chatId]: { ...view, messages: [...view.messages, echo] } },
          commandWatch: { chatId: msg.chatId, name, sawOutput },
        });
        const chatId = msg.chatId;
        setTimeout(() => {
          const w = get().commandWatch;
          if (w && w.chatId === chatId && w.name === name && !w.sawOutput) {
            get().toast(`${name} produced no visible output — it may use a terminal-only UI.`);
          }
          if (w && w.chatId === chatId && w.name === name) set({ commandWatch: null });
        }, 3500);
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