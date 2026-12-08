import { useEffect, useRef, useState } from "react";
import { useLounge } from "../store.ts";
import { wsSend } from "../ws.ts";
import { downloadText, slugify, transcriptToMarkdown } from "../export.ts";
import { fileUrl } from "../api.ts";
import { IconBranch, IconDownload, IconEdit, IconMore, IconSparkles, IconTrash, IconX } from "./icons.tsx";
import { TreeModal } from "./TreeModal.tsx";

/** ⋮ menu — rename, export, tree, delete/close. Works for live chats and history. */
export function ChatMenu({ variant }: { variant: "live" | "history" }) {
  const [open, setOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [treeOpen, setTreeOpen] = useState(false);
  const [name, setName] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const { activeChatId, views, history, toast, refreshSessions, openHistory, exportPayload } = useLounge();

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  // HTML export lands as a server path — turn it into a download.
  useEffect(() => {
    if (!exportPayload) return;
    const a = document.createElement("a");
    a.href = fileUrl(exportPayload.path, true);
    a.download = "";
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast("Exported standalone HTML");
  }, [exportPayload, toast]);

  const view = activeChatId ? views[activeChatId] : null;

  const doExport = () => {
    const title = view?.title ?? history?.summary.title ?? "chat";
    const messages = view?.messages ?? history?.messages ?? [];
    downloadText(`${slugify(title)}.md`, transcriptToMarkdown(title, messages));
    setOpen(false);
  };

  const doExportHtml = () => {
    if (activeChatId) wsSend({ t: "export_html", chatId: activeChatId });
    setOpen(false);
  };

  const doTree = () => {
    if (activeChatId) {
      wsSend({ t: "tree", chatId: activeChatId });
      setTreeOpen(true);
    }
    setOpen(false);
  };

  const doTitle = () => {
    if (activeChatId) {
      wsSend({ t: "title", chatId: activeChatId });
      toast("Generating title…");
    }
    setOpen(false);
  };

  const doTitleHistory = () => {
    if (history?.summary.file) {
      wsSend({ t: "title_session", file: history.summary.file });
      toast("Generating title…");
    }
    setOpen(false);
  };

  const doDelete = async () => {
    if (!history) return;
    if (!confirm("Delete this session permanently?")) return;
    const res = await fetch(`/api/session?file=${encodeURIComponent(history.summary.file)}`, { method: "DELETE" });
    if (res.ok) {
      openHistory(null);
      await refreshSessions();
      toast("Session deleted");
    } else {
      toast("Delete failed");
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
      <button onClick={() => setOpen(!open)} className={`icon-btn ${open ? "active" : ""}`} title="chat menu">
        <IconMore size={17} />
      </button>
      {open && (
        <div className="pop-in absolute right-0 top-10 z-[100] w-60 rounded-2xl border border-edge bg-elevated p-1.5 shadow-lift">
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
                className="mb-1.5 w-full rounded-lg border border-edge bg-surface px-2.5 py-1.5 text-[13px] text-ink outline-none focus:border-accent/50"
              />
              <button
                onClick={submitRename}
                className="w-full rounded-lg bg-accent px-2 py-1.5 text-[13px] font-semibold text-accent-ink"
              >
                Rename
              </button>
            </div>
          ) : (
            <>
              {variant === "live" && (
                <MenuItem
                  icon={<IconEdit size={14} />}
                  onClick={() => {
                    setName(view?.title ?? "");
                    setRenaming(true);
                  }}
                >
                  Rename chat
                </MenuItem>
              )}
              {variant === "live" ? (
                <MenuItem icon={<IconSparkles size={14} />} onClick={doTitle}>
                  Generate title
                </MenuItem>
              ) : (
                <MenuItem icon={<IconSparkles size={14} />} onClick={doTitleHistory}>
                  Generate title
                </MenuItem>
              )}
              {variant === "live" && <MenuItem icon={<IconBranch size={14} />} onClick={doTree}>Session tree</MenuItem>}
              <MenuItem icon={<IconDownload size={14} />} onClick={doExport}>
                Export markdown
              </MenuItem>
              {variant === "live" && (
                <MenuItem icon={<IconDownload size={14} />} onClick={doExportHtml}>
                  Export standalone HTML
                </MenuItem>
              )}
              <div className="my-1 border-t border-edge" />
              {variant === "live" ? (
                <MenuItem icon={<IconX size={14} />} onClick={doClose} danger>
                  Close live chat
                </MenuItem>
              ) : (
                <MenuItem icon={<IconTrash size={14} />} onClick={doDelete} danger>
                  Delete session
                </MenuItem>
              )}
            </>
          )}
        </div>
      )}
      {treeOpen && activeChatId && <TreeModal chatId={activeChatId} onClose={() => setTreeOpen(false)} />}
    </div>
  );
}

function MenuItem({
  children,
  onClick,
  danger,
  icon,
}: {
  children: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
  icon?: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors ${
        danger ? "text-rose hover:bg-rose/10" : "text-muted hover:bg-surface2 hover:text-ink"
      }`}
    >
      <span className="shrink-0">{icon}</span>
      {children}
    </button>
  );
}