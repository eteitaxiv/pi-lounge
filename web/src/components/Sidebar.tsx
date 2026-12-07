import { useMemo, useState } from "react";
import type { LiveChatSummary, SessionSummary } from "../../../server/src/shared/protocol.ts";
import { useLounge } from "../store.ts";
import { fetchSession } from "../api.ts";
import { wsSend } from "../ws.ts";
import {
  IconBook,
  IconChat,
  IconChevronDown,
  IconChevronRight,
  IconClock,
  IconLogo,
  IconMoon,
  IconPanelLeft,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconSun,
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
  const short = cwd.replace("/home/gerge", "~");
  if (short === "~/Workspace") return null;
  return <span className="ml-auto shrink-0 truncate pl-2 text-[10.5px] text-faint">{short}</span>;
}

const VIEWS = [
  { id: "chats", label: "Chats", icon: IconChat },
  { id: "knowledge", label: "Knowledge", icon: IconBook },
  { id: "schedules", label: "Schedules", icon: IconClock },
] as const;

export function Sidebar() {
  const { liveChats, sessions, search, activeChatId, views, appView, setAppView, theme, toggleTheme, connected } =
    useLounge();
  const [showAll, setShowAll] = useState(false);

  const groups = useMemo(() => {
    const q = search.toLowerCase();
    const filtered = sessions.filter(
      (s) => !q || (s.title ?? "").toLowerCase().includes(q) || s.cwd.toLowerCase().includes(q),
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

  const closeOnMobile = () => {
    if (window.matchMedia("(max-width: 899px)").matches && useLounge.getState().leftOpen) {
      useLounge.getState().toggleLeft();
    }
  };

  const openSession = async (file: string) => {
    const h = await fetchSession(file);
    useLounge.getState().openHistory(h);
    closeOnMobile();
  };

  return (
    <div className="flex h-full flex-col bg-elevated">
      {/* wordmark */}
      <div className="flex h-14 shrink-0 items-center gap-2.5 px-4">
        <span className="flex h-7 w-7 items-center justify-center rounded-[9px] bg-accent text-accent-ink shadow-glow">
          <IconLogo size={17} strokeWidth={2} />
        </span>
        <span className="font-display text-[21px] font-medium tracking-[-0.01em] text-ink">Lounge</span>
        <button onClick={() => useLounge.getState().toggleLeft()} className="icon-btn ml-auto" title="collapse sidebar">
          <IconPanelLeft size={17} />
        </button>
      </div>

      <div className="space-y-2.5 px-3 pb-3">
        <button
          onClick={() => {
            useLounge.getState().setNewChatOpen(true);
            closeOnMobile();
          }}
          className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-accent text-[13.5px] font-semibold text-accent-ink shadow-soft transition-all hover:brightness-105 active:scale-[0.99]"
        >
          <IconPlus size={16} strokeWidth={2.2} />
          New chat
        </button>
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

      {/* view switcher */}
      <div className="px-3 pb-2">
        <div className="grid grid-cols-3 gap-1 rounded-xl border border-edge bg-surface p-1">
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
                className={`flex flex-col items-center gap-1 rounded-lg py-1.5 text-[10.5px] font-medium transition-colors ${
                  active ? "bg-surface3 text-ink shadow-soft" : "text-faint hover:text-muted"
                }`}
              >
                <Icon size={15} />
                {v.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* chat list (only in chats view) */}
      {appView === "chats" ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {liveChats.length > 0 && (
            <Section label="Live now">
              {liveChats.map((c: LiveChatSummary) => (
                <ChatRow
                  key={c.chatId}
                  active={activeChatId === c.chatId}
                  onClick={() => {
                    useLounge.getState().setActive(c.chatId);
                    if (!views[c.chatId]) wsSend({ t: "open", chatId: c.chatId });
                    closeOnMobile();
                  }}
                  leading={
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${c.running ? "bg-accent dot-pulse" : "bg-sage"}`}
                    />
                  }
                  title={c.title ?? "New chat"}
                  trailing={
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        wsSend({ t: "close", chatId: c.chatId });
                      }}
                      className="shrink-0 rounded-md px-1 text-[11px] text-faint opacity-0 transition-opacity hover:text-rose group-hover:opacity-100"
                      title="close live chat"
                    >
                      ✕
                    </button>
                  }
                />
              ))}
            </Section>
          )}

          {groups.length === 0 && liveChats.length === 0 && (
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

      {/* footer */}
      <div className="flex h-12 shrink-0 items-center gap-2 border-t border-edge px-3">
        <span className={`h-1.5 w-1.5 rounded-full ${connected ? "bg-sage" : "bg-rose dot-pulse"}`} />
        <span className="text-[11.5px] text-faint">{connected ? "Connected" : "Reconnecting…"}</span>
        <div className="ml-auto flex items-center gap-0.5">
          <button
            onClick={() => void useLounge.getState().refreshSessions()}
            className="icon-btn h-8 w-8"
            title="refresh chats"
          >
            <IconRefresh size={14} />
          </button>
          <button onClick={toggleTheme} className="icon-btn h-8 w-8" title="toggle theme">
            {theme === "dark" ? <IconSun size={15} /> : <IconMoon size={15} />}
          </button>
        </div>
      </div>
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
  leading,
  title,
  trailing,
}: {
  active: boolean;
  onClick: () => void;
  leading?: React.ReactNode;
  title: string;
  trailing?: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`group flex h-9 w-full items-center gap-2.5 rounded-lg px-3 text-left text-[13px] transition-colors ${
        active ? "bg-surface3 text-ink" : "text-muted hover:bg-surface2 hover:text-ink"
      }`}
    >
      {leading}
      <span className="min-w-0 flex-1 truncate">{title}</span>
      {trailing}
    </button>
  );
}