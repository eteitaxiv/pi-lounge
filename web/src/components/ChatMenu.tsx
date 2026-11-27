import { useEffect, useRef, useState } from "react";
import { useLounge } from "../store.ts";
import { wsSend } from "../ws.ts";
import { downloadText, slugify, transcriptToMarkdown } from "../export.ts";

/** ⋮ menu — rename, export, delete/close. Works for live chats and history. */
export function ChatMenu({ variant }: { variant: "live" | "history" }) {
  const [open, setOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const { activeChatId, views, history, toast, refreshSessions, openHistory } = useLounge();

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const view = activeChatId ? views[activeChatId] : null;

  const doExport = () => {
    const title = view?.title ?? history?.summary.title ?? "chat";
    const messages = view?.messages ?? history?.messages ?? [];
    downloadText(`${slugify(title)}.md`, transcriptToMarkdown(title, messages));
    setOpen(false);
  };

  const doDelete = async () => {
    if (!history) return;
    if (!confirm("Delete this session permanently?")) return;
    const res = await fetch(`/api/session?file=${encodeURIComponent(history.summary.file)}`, { method: "DELETE" });
    if (res.ok) {
      openHistory(null);
      await refreshSessions();
      toast("session deleted");
    } else {
      toast("delete failed");
    }
    setOpen(false);
  };

  const doClose = () => {
    if (activeChatId) wsSend({ t: "close", chatId: activeChatId });
    setOpen(false);
  };

  const submitRename = () => {
    if (activeChatId && name.trim()) wsSend({ t: "rename", chatId: activeChatId, name: name.trim() });
    setRenaming(false);
    setOpen(false);
  };

  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen(!open)} className="rounded-lg px-2 py-1 text-sm text-faint transition-colors hover:bg-surface2 hover:text-ink" title="chat menu">
        ⋮
      </button>
      {open && (
        <div className="absolute right-0 top-9 z-50 w-56 rounded-xl border border-edge bg-surface p-1.5 shadow-2xl">
          {renaming ? (
            <div className="p-1">
              <input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") submitRename();
                  if (e.key === "Escape") setRenaming(false);
                }}
                placeholder="chat name"
                className="mb-1.5 w-full rounded-lg border border-edge bg-surface2 px-2.5 py-1.5 text-[13px] text-ink outline-none focus:border-accent/50"
              />
              <button onClick={submitRename} className="w-full rounded-lg bg-accent px-2 py-1.5 text-[13px] font-medium text-base">
                Rename
              </button>
            </div>
          ) : (
            <>
              {variant === "live" && (
                <MenuItem
                  onClick={() => {
                    setName(view?.title ?? "");
                    setRenaming(true);
                  }}
                >
                  ✏️ Rename chat
                </MenuItem>
              )}
              <MenuItem onClick={doExport}>📄 Export markdown</MenuItem>
              {variant === "live" ? (
                <MenuItem onClick={doClose} danger>
                  🚪 Close live chat
                </MenuItem>
              ) : (
                <MenuItem onClick={doDelete} danger>
                  🗑️ Delete session
                </MenuItem>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function MenuItem({ children, onClick, danger }: { children: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button
      onClick={onClick}
      className={`w-full rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors ${
        danger ? "text-rose hover:bg-surface2" : "text-muted hover:bg-surface2 hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}
