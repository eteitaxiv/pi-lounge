import { useMemo, useState } from "react";
import type { LiveChatSummary, SessionSummary } from "../../../server/src/shared/protocol.ts";
import { useLounge } from "../store.ts";
import { fetchSession } from "../api.ts";
import { wsSend } from "../ws.ts";

function groupLabel(mtime: number): string {
  const d = new Date(mtime);
  const now = new Date();
  const day = 86400000;
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (mtime >= midnight) return "Today";
  if (mtime >= midnight - day) return "Yesterday";
  if (mtime >= midnight - 7 * day) return "This week";
  if (d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear()) return "This month";
  return d.toLocaleDateString(undefined, { month: "long", year: "numeric" });
}

function WorkspaceTag({ cwd }: { cwd: string }) {
  const home = "/home/gerge";
  const short = cwd.startsWith(home) ? "~" + cwd.slice(home.length) : cwd;
  return <span className="ml-auto shrink-0 truncate text-[10px] text-faint">{short}</span>;
}

export function Sidebar() {
  const { liveChats, sessions, search, setSearch, activeChatId, views, refreshSessions } = useLounge();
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

  // Recent groups show by default; the long tail hides behind "show more".
  const visibleGroups = showAll || search ? groups : groups.slice(0, 3);
  const hiddenCount = groups.slice(3).reduce((n, [, items]) => n + items.length, 0);

  const openSession = async (file: string) => {
    const h = await fetchSession(file);
    useLounge.getState().openHistory(h);
  };

  return (
    <div className="flex h-full flex-col">
      <div className="p-3">
        <button
          onClick={() => {
            const ws = useLounge.getState().defaultWorkspace ?? undefined;
            wsSend({ t: "new", ...(ws ? { cwd: ws } : {}) });
          }}
          className="w-full rounded-xl border border-edge bg-surface2 px-3 py-2.5 text-sm font-medium text-ink transition-colors hover:border-accent/50 hover:bg-surface3"
        >
          ＋ New chat
        </button>
      </div>
      <div className="px-3 pb-2">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="🔍 Search chats"
          className="w-full rounded-lg border border-edge bg-surface px-2.5 py-1.5 text-xs text-ink outline-none placeholder:text-faint focus:border-accent/40"
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {liveChats.length > 0 && (
          <>
            <div className="px-2 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-faint">Live now</div>
            {liveChats.map((c: LiveChatSummary) => (
              <button
                key={c.chatId}
                onClick={() => {
                  useLounge.getState().setActive(c.chatId);
                  if (!views[c.chatId]) wsSend({ t: "open", chatId: c.chatId });
                }}
                className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors ${
                  activeChatId === c.chatId ? "bg-surface3 text-ink" : "text-muted hover:bg-surface2"
                }`}
              >
                {c.running ? (
                  <span className="dot-pulse shrink-0 text-xs text-accent">●</span>
                ) : (
                  <span className="shrink-0 text-xs text-sage">●</span>
                )}
                <span className="truncate">{c.title ?? "New chat"}</span>
              </button>
            ))}
          </>
        )}

        {groups.length === 0 && liveChats.length === 0 && (
          <div className="px-3 pt-6 text-center text-xs text-faint">
            No chats yet.
            <br />
            Start one above.
          </div>
        )}

        {visibleGroups.map(([label, items]) => (
          <div key={label}>
            <div className="px-2 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wider text-faint">{label}</div>
            {items.map((s) => {
              const isActive = useLounge.getState().history?.summary.file === s.file;
              return (
                <button
                  key={s.file}
                  onClick={() => void openSession(s.file)}
                  className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors ${
                    isActive && !activeChatId ? "bg-surface3 text-ink" : "text-muted hover:bg-surface2"
                  }`}
                  title={s.title ?? s.file}
                >
                  <span className="shrink-0 text-xs text-faint">💬</span>
                  <span className="truncate">{s.title ?? "Untitled"}</span>
                  <WorkspaceTag cwd={s.cwd} />
                </button>
              );
            })}
          </div>
        ))}
        {!showAll && hiddenCount > 0 && (
          <button
            onClick={() => setShowAll(true)}
            className="mt-3 w-full rounded-lg px-2.5 py-2 text-left text-[12px] text-faint transition-colors hover:bg-surface2 hover:text-muted"
          >
            ▾ Show more ({hiddenCount} older chats)
          </button>
        )}
        {showAll && groups.length > 3 && (
          <button
            onClick={() => setShowAll(false)}
            className="mt-3 w-full rounded-lg px-2.5 py-2 text-left text-[12px] text-faint transition-colors hover:bg-surface2 hover:text-muted"
          >
            ▴ Show less
          </button>
        )}
        <button onClick={() => void refreshSessions()} className="mt-1 w-full px-2 text-left text-[11px] text-faint hover:text-muted">
          ⟳ refresh
        </button>
      </div>
    </div>
  );
}
