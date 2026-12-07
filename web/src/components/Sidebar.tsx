import { useMemo, useState } from "react";
import type { LiveChatSummary, SessionSummary } from "../../../server/src/shared/protocol.ts";
import { useLounge } from "../store.ts";
import { fetchSession } from "../api.ts";
import { tildePath } from "../paths.ts";
import { startNewChat, wsSend } from "../ws.ts";
import { ChatRowMenu, type RowTarget } from "./ChatRowMenu.tsx";
import {
  IconBook,
  IconChat,
  IconChevronDown,
  IconChevronRight,
  IconClock,
  IconDatabase,
  IconFolder,
  IconLogo,
  IconMoon,
  IconMore,
  IconPanelLeft,
  IconPin,
  IconPlus,
  IconScroll,
  IconSearch,
  IconSettings,
  IconSun,
  IconX,
} from "./icons.tsx";

function groupLabel(mtime: number): string {
  const d = new Date(mtime);
  const now = new Date();
  const day = 86400000;
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (mtime >= midnight) return "Today";
  if (mtime >= midnight - day) return "Yesterday";
  if (mtime >= midnight - 7 * day) return "Previous 7 days";
  if (d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear()) return "This month";
  return d.toLocaleDateString(undefined, { month: "long", year: "numeric" });
}

function WorkspaceTag({ cwd }: { cwd: string }) {
  const short = tildePath(cwd);
  if (short === "~/Workspace") return null;
  return <span className="ml-auto shrink-0 truncate pl-2 text-[10.5px] text-faint">{short}</span>;
}

const VIEWS = [
  { id: "chats", label: "Chats", icon: IconChat },
  { id: "knowledge", label: "Knowledge", icon: IconBook },
  { id: "memory", label: "Memory", icon: IconDatabase },
  { id: "schedules", label: "Schedules", icon: IconClock },
  { id: "system", label: "System", icon: IconScroll },
] as const;

export function Sidebar() {
  const {
    liveChats,
    sessions,
    search,
    activeChatId,
    views,
    appView,
    setAppView,
    theme,
    toggleTheme,
    connected,
    } = useLounge();
  const [showAll, setShowAll] = useState(false);
  const [menu, setMenu] = useState<{ target: RowTarget; x: number; y: number } | null>(null);

  const closeOnMobile = () => {
    if (window.matchMedia("(max-width: 899px)").matches && useLounge.getState().leftOpen) {
      useLounge.getState().toggleLeft();
    }
  };

  const newChat = () => {
    startNewChat();
    setAppView("chats");
    closeOnMobile();
  };

  const pinnedSessions = useMemo(() => sessions.filter((s) => s.pinned), [sessions]);
  const pinnedFiles = useMemo(() => new Set(pinnedSessions.map((s) => s.file)), [pinnedSessions]);
  // A pinned live chat lives in the Pinned section, not duplicated in Live now.
  const liveVisible = useMemo(
    () => liveChats.filter((c) => !c.sessionFile || !pinnedFiles.has(c.sessionFile)),
    [liveChats, pinnedFiles],
  );

  const openPinned = (s: SessionSummary) => {
    const live = liveChats.find((c) => c.sessionFile === s.file);
    if (live) {
      useLounge.getState().setActive(live.chatId);
      if (!views[live.chatId]) wsSend({ t: "open", chatId: live.chatId });
      closeOnMobile();
      return;
    }
    void openSession(s.file);
  };

  const groups = useMemo(() => {
    const q = search.toLowerCase();
    const filtered = sessions.filter(
      (s) => !s.pinned && (!q || (s.title ?? "").toLowerCase().includes(q) || s.cwd.toLowerCase().includes(q)),
    );
    const out: Array<[string, SessionSummary[]]> = [];
    for (const s of filtered) {
      const label = groupLabel(s.mtime);
      const last = out[out.length - 1];
      if (last && last[0] === label) last[1].push(s);
      else out.push([label, [s]]);
    }
    return out;
  }, [sessions, search]);

  const visibleGroups = showAll || search ? groups : groups.slice(0, 3);
  const hiddenCount = groups.slice(3).reduce((n, [, items]) => n + items.length, 0);

  const openSession = async (file: string) => {
    const h = await fetchSession(file);
    useLounge.getState().openHistory(h);
    closeOnMobile();
  };

  const openMenu = (e: React.MouseEvent, target: RowTarget) => {
    e.stopPropagation();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setMenu({ target, x: r.right - 208, y: r.bottom + 4 });
  };

  return (
    <div className="flex h-full flex-col bg-elevated">
      {/* wordmark */}
      <div className="flex h-14 shrink-0 items-center gap-2.5 px-4">
        <span className="flex h-7 w-7 items-center justify-center rounded-[9px] bg-accent text-accent-ink shadow-glow">
          <IconLogo size={17} strokeWidth={2} />
        </span>
        <span className="font-display text-[21px] font-medium tracking-[-0.01em] text-ink">Lounge</span>
        <span
          className={`h-1.5 w-1.5 rounded-full ${connected ? "bg-sage" : "bg-rose dot-pulse"}`}
          title={connected ? "Connected" : "Reconnecting…"}
        />
        <div className="ml-auto flex items-center gap-0.5">
          <button
            onClick={() => {
              setAppView("settings");
              closeOnMobile();
            }}
            className={`icon-btn h-8 w-8 ${appView === "settings" ? "active" : ""}`}
            title="settings"
          >
            <IconSettings size={15} />
          </button>
          <button onClick={toggleTheme} className="icon-btn h-8 w-8" title="toggle theme">
            {theme === "dark" ? <IconSun size={15} /> : <IconMoon size={15} />}
          </button>
          <button onClick={() => useLounge.getState().toggleLeft()} className="icon-btn h-8 w-8" title="collapse sidebar">
            <IconPanelLeft size={16} />
          </button>
        </div>
      </div>

      {/* new chat: instant default + small folder picker */}
      <div className="flex gap-2 px-3 pb-2.5">
        <button
          onClick={newChat}
          className="flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-accent text-[13.5px] font-semibold text-accent-ink shadow-soft transition-all hover:brightness-105 active:scale-[0.99]"
        >
          <IconPlus size={16} strokeWidth={2.2} />
          New chat
        </button>
        <button
          onClick={() => {
            useLounge.getState().setNewChatOpen(true);
            closeOnMobile();
          }}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-edge bg-surface text-muted transition-colors hover:border-edge-strong hover:text-ink"
          title="new chat in another folder"
        >
          <IconFolder size={16} />
        </button>
      </div>

      <div className="px-3 pb-2">
        <button
          onClick={() => {
            useLounge.getState().setSearchOpen(true);
            closeOnMobile();
          }}
          className="flex h-9 w-full items-center gap-2.5 rounded-xl border border-edge bg-surface px-3 text-[12.5px] text-faint transition-colors hover:border-edge-strong hover:text-muted"
        >
          <IconSearch size={14} />
          <span>Search chats</span>
          <span className="ml-auto flex gap-1">
            <span className="kbd">⌘</span>
            <span className="kbd">K</span>
          </span>
        </button>
      </div>

      {/* chat list */}
      {appView === "chats" ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {pinnedSessions.length > 0 && (
            <Section label="Pinned">
              {pinnedSessions.map((s) => (
                <ChatRow
                  key={s.file}
                  active={useLounge.getState().history?.summary.file === s.file && !activeChatId}
                  onClick={() => openPinned(s)}
                  onMenu={(e) => openMenu(e, { kind: "session", session: s })}
                  leading={<IconPin size={11} className="shrink-0 text-accent" />}
                  title={s.title ?? "Untitled"}
                  trailing={<WorkspaceTag cwd={s.cwd} />}
                />
              ))}
            </Section>
          )}

          {liveVisible.length > 0 && (
            <Section label="Live now">
              {liveVisible.map((c: LiveChatSummary) => (
                <ChatRow
                  key={c.chatId}
                  active={activeChatId === c.chatId}
                  onClick={() => {
                    useLounge.getState().setActive(c.chatId);
                    if (!views[c.chatId]) wsSend({ t: "open", chatId: c.chatId });
                    closeOnMobile();
                  }}
                  onMenu={(e) => openMenu(e, { kind: "live", chat: c })}
                  leading={
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        wsSend({ t: "close", chatId: c.chatId });
                      }}
                      className="relative flex h-4 w-4 shrink-0 items-center justify-center"
                      title="close live chat"
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full transition-opacity group-hover:opacity-0 ${
                          c.running ? "bg-accent dot-pulse" : "bg-sage"
                        }`}
                      />
                      <IconX
                        size={11}
                        className="absolute text-faint opacity-0 transition-opacity group-hover:opacity-100 hover:text-rose"
                      />
                    </button>
                  }
                  title={c.title ?? "New chat"}
                />
              ))}
            </Section>
          )}

          {groups.length === 0 && liveVisible.length === 0 && pinnedSessions.length === 0 && (
            <div className="px-4 pt-10 text-center">
              <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-2xl border border-edge bg-surface text-faint">
                <IconChat size={18} />
              </div>
              <div className="text-[13px] text-muted">No conversations yet</div>
              <div className="mt-1 text-[12px] text-faint">Start one above.</div>
            </div>
          )}

          {visibleGroups.map(([label, items]) => (
            <Section key={label} label={label}>
              {items.map((s) => (
                <ChatRow
                  key={s.file}
                  active={useLounge.getState().history?.summary.file === s.file && !activeChatId}
                  onClick={() => void openSession(s.file)}
                  onMenu={(e) => openMenu(e, { kind: "session", session: s })}
                  title={s.title ?? "Untitled"}
                  trailing={<WorkspaceTag cwd={s.cwd} />}
                />
              ))}
            </Section>
          ))}

          {!showAll && hiddenCount > 0 && (
            <button
              onClick={() => setShowAll(true)}
              className="mt-2 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-[12px] text-faint transition-colors hover:bg-surface2 hover:text-muted"
            >
              <IconChevronDown size={13} /> Show {hiddenCount} older chats
            </button>
          )}
          {showAll && groups.length > 3 && (
            <button
              onClick={() => setShowAll(false)}
              className="mt-2 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-[12px] text-faint transition-colors hover:bg-surface2 hover:text-muted"
            >
              <IconChevronRight size={13} className="rotate-[-90deg]" /> Show less
            </button>
          )}
        </div>
      ) : (
        <div className="min-h-0 flex-1" />
      )}

      {/* bottom navigation — out of the way, out of mind */}
      <div className="grid shrink-0 grid-cols-5 gap-1 border-t border-edge p-2">
        {VIEWS.map((v) => {
          const active = appView === v.id;
          const Icon = v.icon;
          return (
            <button
              key={v.id}
              onClick={() => {
                setAppView(v.id);
                closeOnMobile();
              }}
              className={`flex flex-col items-center gap-1 rounded-xl py-2 text-[10.5px] font-medium transition-colors ${
                active ? "bg-surface3 text-ink" : "text-faint hover:bg-surface2 hover:text-muted"
              }`}
            >
              <Icon size={16} />
              {v.label}
            </button>
          );
        })}
      </div>

      {menu && <ChatRowMenu target={menu.target} x={menu.x} y={menu.y} onClose={() => setMenu(null)} />}
    </div>
  );
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mt-3 first:mt-1">
      <div className="px-3 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.09em] text-faint">{label}</div>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

function ChatRow({
  active,
  onClick,
  onMenu,
  leading,
  title,
  trailing,
}: {
  active: boolean;
  onClick: () => void;
  onMenu: (e: React.MouseEvent) => void;
  leading?: React.ReactNode;
  title: string;
  trailing?: React.ReactNode;
}) {
  return (
    <div
      onClick={onClick}
      className={`group flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 text-left text-[13px] transition-colors ${
        active ? "bg-surface3 text-ink" : "text-muted hover:bg-surface2 hover:text-ink"
      }`}
    >
      {leading}
      <span className="min-w-0 flex-1 truncate">{title}</span>
      {trailing}
      <button
        onClick={onMenu}
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-faint opacity-0 transition-opacity hover:bg-surface3 hover:text-ink group-hover:opacity-100"
        title="chat actions"
      >
        <IconMore size={14} />
      </button>
    </div>
  );
}
