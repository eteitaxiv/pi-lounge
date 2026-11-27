import { useEffect, useRef, useState } from "react";
import { initialTheme, useLounge } from "./store.ts";
import { startWs, wsSend } from "./ws.ts";
import { fetchHealth } from "./api.ts";
import { Sidebar } from "./components/Sidebar.tsx";
import { FileSidebar } from "./components/FileSidebar.tsx";
import { MessageList } from "./components/MessageList.tsx";
import { Composer } from "./components/Composer.tsx";
import { ExtensionBubbles } from "./components/ExtensionBubbles.tsx";
import { SettingsPopover } from "./components/SettingsPopover.tsx";
import { ChatMenu } from "./components/ChatMenu.tsx";

function useIsMobile() {
  const [mobile, setMobile] = useState(() => window.matchMedia("(max-width: 899px)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 899px)");
    const on = () => setMobile(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return mobile;
}

function Header() {
  const { leftOpen, rightOpen, toggleLeft, toggleRight, connected, activeChatId, views, history, theme, toggleTheme } = useLounge();
  const view = activeChatId ? views[activeChatId] : null;

  const title = view?.title ?? view?.sessionName ?? history?.summary.title ?? "Pi Lounge";
  const running = view?.running ?? false;

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-edge bg-base/80 px-3 backdrop-blur-md">
      <button
        onClick={toggleLeft}
        className={`rounded-lg px-2 py-1 text-sm transition-colors hover:bg-surface2 ${leftOpen ? "text-ink" : "text-faint"}`}
        title="chats"
      >
        ☰
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-medium text-ink">{title || "New chat"}</span>
          {running && <span className="dot-pulse shrink-0 text-xs text-accent">● working</span>}
        </div>
      </div>
      {view?.model && (
        <span className="hidden shrink-0 rounded-full border border-edge bg-surface px-2.5 py-0.5 text-[11px] text-muted sm:inline">
          {view.model.name ?? view.model.id}
          {view.thinkingLevel && view.thinkingLevel !== "off" ? ` · ${view.thinkingLevel}` : ""}
        </span>
      )}
      {activeChatId && <SettingsPopover chatId={activeChatId} />}
      {(view || history) && <ChatMenu variant={view ? "live" : "history"} />}
      <button onClick={toggleTheme} className="rounded-lg px-2 py-1 text-sm text-faint transition-colors hover:bg-surface2 hover:text-ink" title={theme === "dark" ? "switch to light" : "switch to dark"}>
        {theme === "dark" ? "☀️" : "🌙"}
      </button>
      <span className={`h-2 w-2 shrink-0 rounded-full ${connected ? "bg-sage" : "bg-rose dot-pulse"}`} title={connected ? "connected" : "reconnecting…"} />
      <button
        onClick={toggleRight}
        className={`rounded-lg px-2 py-1 text-sm transition-colors hover:bg-surface2 ${rightOpen ? "text-ink" : "text-faint"}`}
        title="workspace files"
      >
        🗂️
      </button>
    </header>
  );
}

function EmptyState() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
      <div className="text-5xl">🛋️</div>
      <div className="text-lg font-medium text-ink">Pi Lounge</div>
      <div className="max-w-xs text-sm leading-relaxed text-muted">
        Your pi, on the couch. Start a new chat — sessions live on the server, so closing this tab never interrupts a running turn.
      </div>
    </div>
  );
}

function ScrollArea({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const lastChildCount = useRef(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onScroll = () => {
      stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  const count = Array.isArray(children) ? children.length : 1;
  useEffect(() => {
    const el = ref.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
    lastChildCount.current = count;
  });

  return (
    <div ref={ref} className="min-h-0 flex-1 overflow-y-auto">
      {children}
    </div>
  );
}

export default function App() {
  const isMobile = useIsMobile();
  const { leftOpen, rightOpen, activeChatId, views, history, defaultWorkspace, liveChats } = useLounge();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const view = activeChatId ? views[activeChatId] : null;

  useEffect(() => {
    // theme before anything renders visibly
    useLounge.getState().setTheme(initialTheme());
    startWs();
    void useLounge.getState().refreshSessions();
    fetchHealth()
      .then((h) => useLounge.getState().setDefaultWorkspace(h.workspace))
      .catch(() => {});
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  // When a live chat ends (child exit), its session lands in history; refresh.
  useEffect(() => {
    if (liveChats.length === 0) void useLounge.getState().refreshSessions();
  }, [liveChats.length]);

  const setDraft = (chatId: string) => (s: string) => setDrafts((d) => ({ ...d, [chatId]: s }));
  const onInsert = (path: string) => {
    if (activeChatId) setDrafts((d) => ({ ...d, [activeChatId]: (d[activeChatId] ?? "") + (d[activeChatId] ? "\n" : "") + path }));
  };

  const workspaceRoot = view?.cwd ?? history?.summary.cwd ?? defaultWorkspace ?? "~";

  const leftPane = <Sidebar />;
  const rightPane = <FileSidebar root={workspaceRoot} onInsert={onInsert} />;

  return (
    <div className="flex h-full overflow-hidden bg-base text-ink">
      {/* left sidebar */}
      {leftOpen && (
        <>
          <aside
            className={`w-72 shrink-0 border-r border-edge bg-surface ${isMobile ? "fixed inset-y-0 left-0 z-40 shadow-2xl" : ""}`}
          >
            <div className="safe-top" />
            {leftPane}
          </aside>
          {isMobile && <div className="fixed inset-0 z-30 bg-black/50" onClick={() => useLounge.getState().toggleLeft()} />}
        </>
      )}

      {/* main */}
      <main className="flex min-w-0 flex-1 flex-col">
        <div className="safe-top" />
        <Header />
        {view ? (
          <>
            <ScrollArea>
              <MessageList view={view} chatId={view.chatId} />
              <div className="px-4 pb-4">
                <ExtensionBubbles chatId={view.chatId} requests={view.extensionUi} />
              </div>
            </ScrollArea>
            {view.error && <div className="px-4 pb-1 text-center text-xs text-rose">{view.error}</div>}
            <Composer chatId={view.chatId} running={view.running} draft={drafts[view.chatId] ?? ""} setDraft={setDraft(view.chatId)} />
          </>
        ) : history ? (
          <>
            <ScrollArea>
              <MessageList view={{ messages: history.messages, streaming: null }} chatId={null} />
            </ScrollArea>
            <div className="safe-bottom flex justify-center px-4 pb-3">
              <button
                onClick={() => wsSend({ t: "resume", file: history.summary.file })}
                className="rounded-xl bg-accent px-4 py-2 text-sm font-medium text-base"
              >
                ↩ Continue in a live chat
              </button>
            </div>
          </>
        ) : (
          <EmptyState />
        )}
      </main>

      {/* right sidebar */}
      {rightOpen && !isMobile && (
        <aside className="w-64 shrink-0 border-l border-edge bg-surface">{rightPane}</aside>
      )}
      {rightOpen && isMobile && (
        <>
          <div className="fixed inset-0 z-30 bg-black/50" onClick={() => useLounge.getState().toggleRight()} />
          <aside className="fixed inset-y-0 right-0 z-40 w-72 border-l border-edge bg-surface shadow-2xl">{rightPane}</aside>
        </>
      )}

      {/* toasts */}
      <div className="pointer-events-none fixed bottom-4 right-4 z-50 space-y-2">
        {useLounge((s) => s.toasts).map((t) => (
          <div key={t.id} className="rounded-xl border border-edge bg-surface2 px-4 py-2 text-sm text-muted shadow-lg">
            {t.text}
          </div>
        ))}
      </div>
    </div>
  );
}
