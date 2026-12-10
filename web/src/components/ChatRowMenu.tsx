import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { LiveChatSummary, SessionSummary } from "../../../server/src/shared/protocol.ts";
import { fetchSession, renameSession } from "../api.ts";
import { downloadText, slugify, transcriptToMarkdown } from "../export.ts";
import { useLounge } from "../store.ts";
import { startNewChat, wsSend } from "../ws.ts";
import { ConfirmDialog, PromptDialog } from "./Dialog.tsx";
import { IconDownload, IconEdit, IconLink, IconPin, IconPlay, IconSparkles, IconTrash, IconX } from "./icons.tsx";

export type RowTarget =
  | { kind: "session"; session: SessionSummary }
  | { kind: "live"; chat: LiveChatSummary };

/**
 * Per-chat context menu. Rendered in a portal with fixed positioning so the
 * sidebar's scroll container can never clip it (the old header menu's sin).
 */
export function ChatRowMenu({ target, x, y, onClose }: { target: RowTarget; x: number; y: number; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });
  const [dialog, setDialog] = useState<null | "rename" | "delete">(null);
  const { sessions, views, toast, refreshSessions, pinSession, openHistory, liveChats } = useLounge();

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({
      x: Math.max(8, Math.min(x, window.innerWidth - r.width - 8)),
      y: Math.max(8, Math.min(y, window.innerHeight - r.height - 8)),
    });
  }, [x, y]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const isSession = target.kind === "session";
  // A pinned live chat renders as a session row; find the live chat behind it.
  const liveBehind = isSession ? liveChats.find((c) => c.sessionFile === target.session.file) : undefined;
  const file = isSession ? target.session.file : target.chat.sessionFile;
  const title = isSession ? target.session.title : target.chat.title;
  const pinned = isSession
    ? target.session.pinned
    : !!sessions.find((s) => s.file === target.chat.sessionFile)?.pinned;

  /**
   * Queue this chat for the next message (pi-web's session reference): the
   * composer shows a chip, and sending quotes the chat into the prompt.
   * With no chat open, a new one starts in the default workspace.
   */
  const doAddToMessage = () => {
    const s = useLounge.getState();
    const summary = isSession ? target.session : s.sessions.find((x) => x.file === target.chat.sessionFile);
    if (!summary) {
      toast("Nothing to add yet — this chat has no saved transcript");
      onClose();
      return;
    }
    const target2 = s.activeChatId && s.views[s.activeChatId] ? s.activeChatId : startNewChat();
    s.addChatRef(target2, { id: summary.id, file: summary.file, title: summary.title ?? summary.id.slice(0, 8), cwd: summary.cwd });
    if (window.matchMedia("(max-width: 899px)").matches) useLounge.setState({ leftOpen: false });
    toast(`Added “${summary.title ?? "untitled chat"}” to the message`);
    onClose();
  };

  const doExport = async () => {
    let messages = isSession ? null : (views[target.chat.chatId]?.messages ?? []);
    if (isSession) messages = (await fetchSession(target.session.file)).messages;
    downloadText(`${slugify(title ?? "chat")}.md`, transcriptToMarkdown(title ?? "chat", messages ?? []));
    onClose();
  };

  const doDelete = async () => {
    if (!isSession) return;
    const res = await fetch(`/api/session?file=${encodeURIComponent(target.session.file)}`, { method: "DELETE" });
    if (res.ok) {
      if (useLounge.getState().history?.summary.file === target.session.file) openHistory(null);
      await refreshSessions();
      toast("Session deleted");
    } else {
      toast("Delete failed");
    }
    onClose();
  };

  return createPortal(
    <>
      <div
        ref={ref}
        style={{ left: pos.x, top: pos.y }}
        className="pop-in fixed z-[110] w-52 rounded-2xl border border-edge bg-elevated p-1.5 shadow-lift"
      >
        {file && (
          <Item icon={<IconPin size={14} />} onClick={() => {
            void pinSession(file, !pinned);
            onClose();
          }}>
            {pinned ? "Unpin chat" : "Pin chat"}
          </Item>
        )}
        <Item icon={<IconLink size={14} />} onClick={doAddToMessage}>
          Add to message
        </Item>
        <Item icon={<IconEdit size={14} />} onClick={() => setDialog("rename")}>
          Rename
        </Item>
        <Item
          icon={<IconSparkles size={14} />}
          onClick={() => {
            if (isSession) wsSend({ t: "title_session", file: target.session.file });
            else wsSend({ t: "title", chatId: target.chat.chatId });
            toast("Generating title…");
            onClose();
          }}
        >
          Generate title
        </Item>
        <Item icon={<IconDownload size={14} />} onClick={() => void doExport()}>
          Export markdown
        </Item>
        {isSession && !liveBehind && (
          <Item icon={<IconPlay size={14} />} onClick={() => {
            wsSend({ t: "resume", file: target.session.file });
            onClose();
          }}>
            Continue in live chat
          </Item>
        )}
        <div className="my-1 border-t border-edge" />
        {liveBehind && (
          <Item icon={<IconX size={14} />} danger onClick={() => {
            wsSend({ t: "close", chatId: liveBehind.chatId });
            onClose();
          }}>
            Close live chat
          </Item>
        )}
        {isSession ? (
          <Item icon={<IconTrash size={14} />} danger onClick={() => setDialog("delete")}>
            Delete session
          </Item>
        ) : (
          <Item icon={<IconX size={14} />} danger onClick={() => {
            wsSend({ t: "close", chatId: target.chat.chatId });
            onClose();
          }}>
            Close live chat
          </Item>
        )}
      </div>

      {dialog === "rename" && (
        <PromptDialog
          title="Rename chat"
          label="Name"
          initial={title ?? ""}
          confirmLabel="Rename"
          onClose={() => {
            setDialog(null);
            onClose();
          }}
          onSubmit={async (name) => {
            if (isSession) {
              await renameSession(target.session.file, name);
              await refreshSessions();
            } else {
              wsSend({ t: "rename", chatId: target.chat.chatId, name });
            }
            setDialog(null);
            onClose();
          }}
        />
      )}
      {dialog === "delete" && isSession && (
        <ConfirmDialog
          title="Delete this session?"
          body="The session file is removed from pi's store. This cannot be undone."
          onClose={() => {
            setDialog(null);
            onClose();
          }}
          onConfirm={() => void doDelete()}
        />
      )}
    </>,
    document.body,
  );
}

function Item({ children, icon, onClick, danger }: { children: React.ReactNode; icon: React.ReactNode; onClick: () => void; danger?: boolean }) {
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

