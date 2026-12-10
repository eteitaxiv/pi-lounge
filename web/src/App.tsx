import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { initialTheme, useLounge } from "./store.ts";
import { startNewChat, startWs, wsSend } from "./ws.ts";
import { initPwa } from "./pwa.ts";
import { initMobileViewport } from "./viewport.ts";
import { fetchHealth } from "./api.ts";
import { fileMention } from "./paths.ts";
import { Sidebar } from "./components/Sidebar.tsx";
import { FileSidebar } from "./components/FileSidebar.tsx";
import { Header } from "./components/Header.tsx";
import { MessageList } from "./components/MessageList.tsx";
import { Composer } from "./components/Composer.tsx";
import { ExtensionBubbles } from "./components/ExtensionBubbles.tsx";
import { SearchPalette } from "./components/SearchPalette.tsx";
import { CustomUiDialog } from "./components/CustomUiDialog.tsx";
import { NewChatDialog } from "./components/NewChatDialog.tsx";
import { KnowledgeView } from "./views/KnowledgeView.tsx";
import { SchedulesView } from "./views/SchedulesView.tsx";
import { SettingsView } from "./views/SettingsView.tsx";
import { MemoryView } from "./views/MemoryView.tsx";
import { SystemView } from "./views/SystemView.tsx";
import { SkillsView } from "./views/SkillsView.tsx";
import { SpecialistsView } from "./views/SpecialistsView.tsx";
import { IconBook, IconChat, IconClock, IconLogo, IconPlus, IconX } from "./components/icons.tsx";
import { drafts, installDraftFlushListeners, withoutSubmittedText, type DraftEntry } from "./drafts.ts";
import {
  clearChatReadingLocks,
  isProgrammaticScroll,
  useReadingLock,
} from "./reading.ts";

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

/** New Chat is instant: straight into the default workspace. */
function startDefaultChat() {
  startNewChat();
  useLounge.getState().setAppView("chats");
}

function greeting(): string {
  const h = new Date().getHours();
  if (h < 5) return "Up late";
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

function EmptyState({
  draftEntries,
  onOpenDraft,
  onDeleteDraft,
}: {
  draftEntries: DraftEntry[];
  onOpenDraft: (entry: DraftEntry) => void;
  onDeleteDraft: (chatId: string) => void;
}) {
  const { sessions, openHistory } = useLounge();
  const recent = sessions.slice(0, 3);
  return (
    <div className="h-full overflow-y-auto" data-hello-page>
      {/* The opening screen is deliberately just the room and its three
          actions. Everything with list density lives below the fold. */}
      <section className="flex min-h-full items-center justify-center p-4 sm:p-6" data-hello-hero>
        <div className="w-full max-w-2xl text-center">
          <div className="mx-auto mb-6 flex h-14 w-14 items-center justify-center rounded-[18px] bg-gradient-to-br from-accent to-accent-strong text-accent-ink shadow-glow">
            <IconLogo size={26} strokeWidth={1.8} />
          </div>
          <h2 className="font-display text-[34px] font-medium leading-tight tracking-[-0.015em] text-ink sm:text-[40px]">
            {greeting()}.
          </h2>
          <p className="mx-auto mt-2 max-w-md text-[14px] leading-relaxed text-muted">
            Your assistant is here — chats, memory, knowledge and schedules, all in one quiet room.
          </p>
          <div className="mt-8 grid gap-3 sm:grid-cols-3">
            <ActionCard icon={<IconPlus size={18} />} title="New chat" sub="Start a conversation" onClick={startDefaultChat} />
            <ActionCard
              icon={<IconBook size={18} />}
              title="Knowledge"
              sub="Browse long-term memory"
              onClick={() => useLounge.getState().setAppView("knowledge")}
            />
            <ActionCard
              icon={<IconClock size={18} />}
              title="Schedules"
              sub="Digests & recurring runs"
              onClick={() => useLounge.getState().setAppView("schedules")}
            />
          </div>
        </div>
      </section>

      <div className="mx-auto w-full max-w-2xl px-4 pb-10 sm:px-6">
        <section className="text-left" data-hello-drafts>
          <div className="mb-2 flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-[0.09em] text-faint">
            <span>Drafts</span>
            {draftEntries.length > 0 && <span>· {draftEntries.length}</span>}
          </div>
          {draftEntries.length === 0 ? (
            <p className="px-1 text-[12px] text-faint">No unsent drafts.</p>
          ) : (
            <div className="space-y-1.5">
              {draftEntries.map((entry) => {
                const title = entry.title ?? sessions.find((s) => s.file === entry.sessionFile)?.title ?? "New chat";
                return (
                  <div key={entry.chatId} className="card flex items-center pr-1.5" data-draft-id={entry.chatId}>
                    <button onClick={() => onOpenDraft(entry)} className="min-w-0 flex-1 px-4 py-3 text-left" title="Restore draft">
                      <span className="flex items-center gap-3">
                        <IconChat size={15} className="shrink-0 text-faint" />
                        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-muted">{title}</span>
                        <span className="shrink-0 text-[11px] text-faint">
                          {new Date(entry.updatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                        </span>
                      </span>
                      <span className="mt-1 line-clamp-2 block text-[12px] leading-relaxed text-faint">
                        {entry.text.replace(/\s+/g, " ").trim()}
                      </span>
                    </button>
                    <button
                      onClick={() => onDeleteDraft(entry.chatId)}
                      className="icon-btn h-10 w-10 shrink-0"
                      aria-label={`Delete draft for ${title}`}
                      title="Delete draft"
                    >
                      <IconX size={13} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {recent.length > 0 && (
          <section className="mt-8 text-left" data-hello-pickup>
            <div className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.09em] text-faint">Pick up where you left off</div>
            <div className="space-y-1.5">
              {recent.map((s) => (
                <button
                  key={s.file}
                  onClick={async () => {
                    const { fetchSession } = await import("./api.ts");
                    openHistory(await fetchSession(s.file));
                  }}
                  className="card card-hover flex w-full items-center gap-3 px-4 py-3 text-left"
                >
                  <IconChat size={15} className="shrink-0 text-faint" />
                  <span className="min-w-0 flex-1 truncate text-[13px] text-muted">{s.title ?? "Untitled"}</span>
                  <span className="shrink-0 text-[11px] text-faint">
                    {new Date(s.mtime).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        <div className="mt-8 text-center">
          <button
            onClick={() => useLounge.getState().setNewChatOpen(true)}
            className="text-[12px] text-faint underline decoration-edge underline-offset-4 transition-colors hover:text-muted"
          >
            Start in a different folder
          </button>
        </div>
      </div>
    </div>
  );
}

function ActionCard({ icon, title, sub, onClick }: { icon: React.ReactNode; title: string; sub: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="card card-hover group p-4 text-left">
      <span className="mb-3 flex h-9 w-9 items-center justify-center rounded-xl border border-edge bg-surface2 text-accent transition-colors group-hover:border-accent/40">
        {icon}
      </span>
      <div className="text-[13.5px] font-semibold text-ink">{title}</div>
      <div className="mt-0.5 text-[12px] text-faint">{sub}</div>
    </button>
  );
}

/** Drag the right shelf wider — long filenames need room. */
function ResizeHandle({ onResize }: { onResize: (width: number) => void }) {
  const dragging = useRef(false);
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragging.current) return;
      onResize(Math.min(720, Math.max(240, window.innerWidth - e.clientX)));
    };
    const onUp = () => {
      if (!dragging.current) return;
      dragging.current = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [onResize]);
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      title="drag to resize"
      onMouseDown={(e) => {
        e.preventDefault();
        dragging.current = true;
        document.body.style.cursor = "col-resize";
        document.body.style.userSelect = "none";
      }}
      className="absolute inset-y-0 left-0 z-20 w-2 -translate-x-1/2 cursor-col-resize transition-colors hover:bg-accent/30"
    />
  );
}

function ScrollArea({
  children,
  scrollKey,
  readingChatId = null,
}: {
  children: React.ReactNode;
  scrollKey: string;
  readingChatId?: string | null;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const reading = useReadingLock(readingChatId);

  // Scrolling up inside a reasoning panel takes control of the outer
  // transcript too: the answer may keep streaming below, but the reader's
  // place must not move. Returning to the panel's live edge hands control
  // back only if the outer transcript is still at its own bottom — the
  // reader may have scrolled it elsewhere in the meantime.
  const wasReading = useRef(false);
  useEffect(() => {
    const el = ref.current;
    if (reading) {
      stick.current = false;
      wasReading.current = true;
    } else if (wasReading.current) {
      wasReading.current = false;
      if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 140) {
        stick.current = true;
      }
    }
  }, [reading]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onScroll = () => {
      // Anchor restoration moved us programmatically; it is not the reader
      // taking over and must not release the lock or change stickiness.
      if (isProgrammaticScroll()) return;
      const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
      stick.current = atBottom;
      // A deliberate outer scroll means the reader moved on. Releasing the
      // lock lets normal stick-to-bottom behaviour resume; scrolling back to
      // the bottom re-arms it.
      if (readingChatId) clearChatReadingLocks(readingChatId);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [readingChatId]);

  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
    stick.current = true;
    if (readingChatId) clearChatReadingLocks(readingChatId);
  }, [scrollKey, readingChatId]);

  useEffect(() => {
    const el = ref.current;
    if (el && stick.current && !reading) el.scrollTop = el.scrollHeight;
  });

  return (
    <div
      ref={ref}
      data-scroll-area
      style={{ overflowAnchor: "none" }}
      className="min-h-0 flex-1 overflow-y-auto"
    >
      {children}
    </div>
  );
}

export default function App() {
  const isMobile = useIsMobile();
  const { leftOpen, rightOpen, activeChatId, views, history, defaultWorkspace, liveChats, appView, searchOpen, newChatOpen, customUi } =
    useLounge();
  const [draftRevision, bumpDrafts] = useState(0);
  const draftEntries = useMemo(() => drafts.list(), [draftRevision]);
  const [updateReady, setUpdateReady] = useState(false);
  const [rightWidth, setRightWidth] = useState<number>(() => {
    try {
      const v = Number(localStorage.getItem("lounge.rightWidth"));
      if (Number.isFinite(v) && v >= 240 && v <= 720) return v;
    } catch {}
    return 290;
  });
  const resizeRight = useCallback((w: number) => {
    setRightWidth(w);
    try {
      localStorage.setItem("lounge.rightWidth", String(Math.round(w)));
    } catch {}
  }, []);
  const view = activeChatId ? views[activeChatId] : null;

  // Titles and session files arrive after the first keystroke in an optimistic
  // chat. Backfill them so its hello-page card can reopen the right place.
  useEffect(() => {
    if (!view) return;
    if (drafts.updateMeta(view.chatId, { cwd: view.cwd, title: view.title, sessionFile: view.sessionFile })) {
      bumpDrafts((v) => v + 1);
    }
  }, [view?.chatId, view?.cwd, view?.title, view?.sessionFile]);

  useEffect(() => {
    installDraftFlushListeners();
    useLounge.getState().setTheme(initialTheme());
    initPwa();
    startWs();
    void useLounge.getState().refreshSessions();
    void useLounge.getState().loadPrefs();
    fetchHealth()
      .then((h) => {
        useLounge.getState().setDefaultWorkspace(h.workspace);
        if (h.home) useLounge.getState().setHome(h.home);
      })
      .catch(() => {});
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  useEffect(() => initMobileViewport(), []);

  // A long-lived PWA tab must not silently keep running an old bundle after
  // a deploy. Poll the shell fingerprint and offer a one-click reload.
  useEffect(() => {
    let current: string | null = null;
    let stopped = false;
    const check = async () => {
      try {
        const h = await fetchHealth();
        if (stopped || !h.build) return;
        if (current === null) current = h.build;
        else if (h.build !== current) setUpdateReady(true);
      } catch {
        /* offline — try again next tick */
      }
    };
    void check();
    const timer = window.setInterval(() => void check(), 60_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  // ⌘K / Ctrl+K — search everything.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        useLounge.getState().setSearchOpen(!useLounge.getState().searchOpen);
      }
      if (e.key === "Escape" && useLounge.getState().searchOpen) {
        useLounge.getState().setSearchOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (liveChats.length === 0) void useLounge.getState().refreshSessions();
  }, [liveChats.length]);

  // Crossing into phone width closes any desktop-open sidebars; an open
  // mobile sidebar is a full-screen overlay and must be a deliberate choice.
  useEffect(() => {
    if (isMobile) useLounge.setState({ leftOpen: false, rightOpen: false });
  }, [isMobile]);

  const draftMeta = (chatId: string) => {
    const chat = useLounge.getState().views[chatId];
    return { cwd: chat?.cwd ?? null, title: chat?.title ?? null, sessionFile: chat?.sessionFile ?? null };
  };
  const setDraft = (chatId: string) => (text: string) => {
    drafts.save(chatId, text, draftMeta(chatId));
    bumpDrafts((v) => v + 1);
  };
  const onAccepted = (chatId: string, submitted: string) => {
    const current = drafts.get(chatId)?.text ?? "";
    const next = withoutSubmittedText(current, submitted);
    if (next === current) return;
    drafts.save(chatId, next, draftMeta(chatId));
    bumpDrafts((v) => v + 1);
  };
  const onDeleteDraft = (chatId: string) => {
    drafts.remove(chatId);
    bumpDrafts((v) => v + 1);
  };
  const onOpenDraft = (entry: DraftEntry) => {
    const state = useLounge.getState();
    if (!state.connected) {
      state.toast("No connection — your draft is still saved");
      return;
    }
    const live = liveChats.find((chat) => chat.chatId === entry.chatId);
    if (live) {
      state.setActive(live.chatId);
      if (!views[live.chatId]) wsSend({ t: "open", chatId: live.chatId });
      return;
    }
    if (entry.sessionFile) {
      wsSend({ t: "resume", file: entry.sessionFile });
      return;
    }
    // An unsent new chat has no session file to resume. Recreate it and move
    // the saved draft to its new client id rather than losing the text.
    const nextChatId = startNewChat(entry.cwd ?? undefined);
    drafts.move(entry.chatId, nextChatId);
    bumpDrafts((v) => v + 1);
  };
  const onInsert = (path: string) => {
    if (!activeChatId) return;
    const mention = `${fileMention(path)} `;
    const current = drafts.get(activeChatId)?.text ?? "";
    const sep = current && !current.endsWith("\n") && !current.endsWith(" ") ? " " : "";
    drafts.save(activeChatId, `${current}${sep}${mention}`, draftMeta(activeChatId));
    bumpDrafts((v) => v + 1);
  };

  const workspaceRoot = view?.cwd ?? history?.summary.cwd ?? defaultWorkspace ?? "~";
  const scrollKey = view?.chatId ?? history?.summary.file ?? "empty";
  const customScreens = activeChatId ? (customUi[activeChatId] ?? []) : [];
  const activeScreen =
    [...customScreens].reverse().find((s) => s.readOnly) ?? customScreens[customScreens.length - 1];

  return (
    <div className="app-backdrop flex h-full overflow-hidden text-ink">
      {/* left sidebar */}
      {leftOpen && !isMobile && (
        <aside className="w-[280px] shrink-0 border-r border-edge">
          <Sidebar />
        </aside>
      )}
      {leftOpen && isMobile && (
        <>
          <div className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm fade-in" onClick={() => useLounge.getState().toggleLeft()} />
          <aside className="keyboard-sheet fixed inset-y-0 left-0 z-50 flex w-[280px] max-w-[88vw] flex-col border-r border-edge bg-elevated shadow-lift">
            <div className="safe-top shrink-0" />
            <div className="min-h-0 flex-1">
              <Sidebar />
            </div>
            <div className="safe-bottom shrink-0" />
          </aside>
        </>
      )}

      {/* main */}
      <main className="flex min-w-0 flex-1 flex-col">
        <div className="safe-top shrink-0" />
        <Header />
        {appView === "knowledge" ? (
          <KnowledgeView />
        ) : appView === "schedules" ? (
          <SchedulesView />
        ) : appView === "settings" ? (
          <SettingsView />
        ) : appView === "skills" ? (
          <SkillsView />
        ) : appView === "specialists" ? (
          <SpecialistsView />
        ) : appView === "memory" ? (
          <MemoryView />
        ) : appView === "system" ? (
          <SystemView />
        ) : view ? (
          <>
            <ScrollArea scrollKey={scrollKey} readingChatId={view.chatId}>
              <MessageList view={view} chatId={view.chatId} />
            </ScrollArea>
            {Object.keys(view.widgets ?? {}).length > 0 && (
              <div className="px-3 pb-1 sm:px-4">
                <div className="mx-auto max-w-3xl space-y-1.5 rounded-xl border border-edge bg-surface/80 px-3 py-2 shadow-soft">
                  {Object.entries(view.widgets).map(([key, lines]) => (
                    <div key={key} className="space-y-0.5">
                      {lines.map((line, i) => (
                        <div
                          key={i}
                          className={
                            i === 0
                              ? "text-[11px] font-semibold uppercase tracking-[0.07em] text-accent"
                              : "font-mono text-[11.5px] leading-relaxed text-muted"
                          }
                        >
                          {line}
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            )}
            {view.extensionUi.length > 0 && (
              <div className="extension-dock pointer-events-none fixed inset-x-3 z-[90] sm:inset-x-auto sm:right-4 sm:w-[440px]">
                <div className="pointer-events-auto">
                  <ExtensionBubbles chatId={view.chatId} requests={view.extensionUi} />
                </div>
              </div>
            )}
            {view.error && <div className="px-4 pb-1 text-center text-[12px] text-rose">{view.error}</div>}
            <Composer
              chatId={view.chatId}
              running={view.running}
              draft={drafts.get(view.chatId)?.text ?? ""}
              setDraft={setDraft(view.chatId)}
              onAccepted={(submitted) => onAccepted(view.chatId, submitted)}
            />
          </>
        ) : history ? (
          <>
            <ScrollArea scrollKey={scrollKey}>
              <MessageList view={{ messages: history.messages, streaming: null }} chatId={null} />
            </ScrollArea>
            <div className="safe-bottom flex justify-center px-4 pb-4 pt-1">
              <button
                onClick={() => wsSend({ t: "resume", file: history.summary.file })}
                className="flex items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-[13px] font-semibold text-accent-ink shadow-soft transition-all hover:brightness-105"
              >
                ↩ Continue in a live chat
              </button>
            </div>
          </>
        ) : (
          <EmptyState draftEntries={draftEntries} onOpenDraft={onOpenDraft} onDeleteDraft={onDeleteDraft} />
        )}
      </main>

      {/* right sidebar */}
      {rightOpen && !isMobile && appView === "chats" && (
        <aside
          className="relative w-[290px] shrink-0 border-l border-edge"
          style={{ width: rightWidth }}
        >
          <ResizeHandle onResize={resizeRight} />
          <FileSidebar root={workspaceRoot} onInsert={onInsert} />
        </aside>
      )}
      {rightOpen && isMobile && appView === "chats" && (
        <>
          <div className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm fade-in" onClick={() => useLounge.getState().toggleRight()} />
          <aside className="keyboard-sheet fixed inset-y-0 right-0 z-50 flex w-[290px] max-w-[88vw] flex-col border-l border-edge bg-elevated shadow-lift">
            <div className="safe-top shrink-0" />
            <div className="min-h-0 flex-1">
              <FileSidebar root={workspaceRoot} onInsert={onInsert} />
            </div>
            <div className="safe-bottom shrink-0" />
          </aside>
        </>
      )}

      {searchOpen && <SearchPalette onClose={() => useLounge.getState().setSearchOpen(false)} />}
      {newChatOpen && <NewChatDialog onClose={() => useLounge.getState().setNewChatOpen(false)} />}

      {activeChatId && activeScreen && <CustomUiDialog chatId={activeChatId} screen={activeScreen} />}

      {updateReady && (
        <div className="update-banner fixed left-1/2 z-[120] flex w-max max-w-[calc(100vw-1.5rem)] -translate-x-1/2 items-center gap-2.5 rounded-2xl border border-accent/40 bg-elevated py-2 pl-4 pr-2 text-[12.5px] text-ink shadow-lift sm:rounded-full">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent dot-pulse" />
          <span>A new version of Lounge is ready.</span>
          <button
            onClick={() => window.location.reload()}
            className="rounded-full bg-accent px-3 py-1 text-[12px] font-semibold text-accent-ink"
          >
            Reload
          </button>
        </div>
      )}

      {/* toasts */}
      <div className="toast-stack pointer-events-none fixed left-1/2 z-[80] flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 flex-col items-center gap-2">
        {useLounge((s) => s.toasts).map((t) => (
          <div
            key={t.id}
            className="msg-enter pointer-events-auto flex items-center gap-2.5 rounded-full border border-edge bg-elevated py-2 pl-3.5 pr-4 text-[12.5px] text-muted shadow-lift"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-accent" />
            {t.text}
          </div>
        ))}
      </div>
    </div>
  );
}