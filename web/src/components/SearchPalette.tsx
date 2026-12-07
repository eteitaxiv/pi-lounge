import { useEffect, useMemo, useRef, useState } from "react";
import type { SearchHit } from "../../../server/src/shared/protocol.ts";
import { fetchSession, searchChats } from "../api.ts";
import { useLounge } from "../store.ts";
import { wsSend } from "../ws.ts";
import { IconBook, IconChat, IconClock, IconFolder, IconPlus, IconSearch } from "./icons.tsx";

/** ⌘K — full-text search across every chat, plus quick navigation. */
export function SearchPalette({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [sel, setSel] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const { setAppView, setNewChatOpen } = useLounge();

  const newChat = () => {
    const s = useLounge.getState();
    wsSend({ t: "new", ...(s.defaultWorkspace ? { cwd: s.defaultWorkspace } : {}) });
    s.setAppView("chats");
    onClose();
  };

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!q.trim()) {
      setHits([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(() => {
      searchChats(q)
        .then((h) => {
          if (!cancelled) {
            setHits(h);
            setSel(0);
          }
        })
        .catch(() => !cancelled && setHits([]))
        .finally(() => !cancelled && setLoading(false));
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q]);

  const actions = useMemo(
    () => [
      {
        id: "new",
        icon: <IconPlus size={15} />,
        label: "New chat",
        run: newChat,
      },
      {
        id: "new-folder",
        icon: <IconFolder size={15} />,
        label: "New chat in a folder…",
        run: () => {
          setNewChatOpen(true);
          onClose();
        },
      },
      {
        id: "knowledge",
        icon: <IconBook size={15} />,
        label: "Open Knowledge Studio",
        run: () => {
          setAppView("knowledge");
          onClose();
        },
      },
      {
        id: "schedules",
        icon: <IconClock size={15} />,
        label: "Open Schedules",
        run: () => {
          setAppView("schedules");
          onClose();
        },
      },
    ],
    [onClose, setAppView, setNewChatOpen],
  );

  const openHit = async (hit: SearchHit) => {
    const h = await fetchSession(hit.file);
    useLounge.getState().openHistory(h);
    onClose();
  };

  const rows: Array<{ key: string; node: React.ReactNode; run: () => void }> = [];
  if (!q.trim()) {
    for (const a of actions) rows.push({ key: a.id, node: <ActionRow icon={a.icon} label={a.label} />, run: a.run });
  } else {
    for (const [i, h] of hits.entries()) {
      rows.push({
        key: `${h.file}-${i}`,
        node: (
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="truncate text-[13px] text-ink">{h.title ?? "Untitled"}</span>
              <span className="shrink-0 rounded-md border border-edge px-1.5 py-0.5 text-[9.5px] uppercase tracking-wider text-faint">
                {h.role}
              </span>
            </div>
            <div className="mt-0.5 truncate text-[12px] text-faint">{h.snippet}</div>
          </div>
        ),
        run: () => void openHit(h),
      });
    }
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center px-4 pt-[12vh]" onMouseDown={onClose}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm fade-in" />
      <div
        className="pop-in relative w-full max-w-xl overflow-hidden rounded-2xl border border-edge bg-elevated shadow-lift"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-edge px-4">
          <IconSearch size={17} className="shrink-0 text-faint" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSel((s) => Math.min(rows.length - 1, s + 1));
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setSel((s) => Math.max(0, s - 1));
              }
              if (e.key === "Enter") {
                e.preventDefault();
                rows[sel]?.run();
              }
            }}
            placeholder="Search every conversation…"
            className="h-13 w-full bg-transparent py-3.5 text-[14.5px] text-ink outline-none placeholder:text-faint"
          />
          <span className="kbd shrink-0">esc</span>
        </div>
        <div className="max-h-[52vh] overflow-y-auto p-2">
          {loading && <div className="px-3 py-4 text-center text-[12.5px] text-faint">searching…</div>}
          {!loading && q.trim() && rows.length === 0 && (
            <div className="px-3 py-6 text-center text-[12.5px] text-faint">no matches</div>
          )}
          {rows.map((r, i) => (
            <button
              key={r.key}
              onMouseEnter={() => setSel(i)}
              onClick={r.run}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                sel === i ? "bg-surface3" : "hover:bg-surface2"
              }`}
            >
              {r.node}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3 border-t border-edge px-4 py-2 text-[10.5px] text-faint">
          <span className="flex items-center gap-1"><span className="kbd">↑</span><span className="kbd">↓</span> navigate</span>
          <span className="flex items-center gap-1"><span className="kbd">↵</span> open</span>
          <span className="ml-auto">full-text across all chats</span>
        </div>
      </div>
    </div>
  );
}

function ActionRow({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <>
      <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-edge bg-surface text-muted">{icon}</span>
      <span className="text-[13px] text-ink">{label}</span>
    </>
  );
}