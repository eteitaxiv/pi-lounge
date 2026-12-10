import { useEffect } from "react";
import { createPortal } from "react-dom";
import type { TreeNode } from "../../../server/src/shared/protocol.ts";
import { useLounge } from "../store.ts";
import { wsSend } from "../ws.ts";
import { IconBranch, IconX } from "./icons.tsx";
import { flattenSessionTree } from "./treeLayout.ts";

/** Session tree — every entry is a node; the active leaf is where you are. */
export function TreeModal({ chatId, onClose }: { chatId: string; onClose: () => void }) {
  const payload = useLounge((s) => s.treePayload);
  const data = payload?.chatId === chatId ? payload : null;
  const rows = data ? flattenSessionTree(data.tree) : [];

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);

  // ChatMenu lives inside the blurred header, which otherwise becomes the
  // containing block for this fixed dialog and puts its header off-screen.
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" onMouseDown={onClose}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm fade-in" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Session tree"
        className="pop-in relative flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-edge bg-elevated shadow-lift"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex h-12 shrink-0 items-center gap-2 border-b border-edge px-4">
          <IconBranch size={15} className="shrink-0 text-accent" />
          <span className="shrink-0 text-[13.5px] font-medium text-ink">Session tree</span>
          <span className="hidden text-[11.5px] text-faint sm:inline">every branch, including abandoned ones</span>
          <button type="button" onClick={onClose} className="icon-btn ml-auto h-8 w-8 shrink-0" aria-label="Close session tree" title="Close session tree">
            <IconX size={15} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {!data && <div className="px-3 py-6 text-center text-[12.5px] text-faint">loading tree…</div>}
          {data && data.tree.length === 0 && (
            <div className="px-3 py-6 text-center text-[12.5px] text-faint">no entries yet</div>
          )}
          {rows.map(({ node, depth }) => (
            <TreeRow key={node.id} node={node} leafId={data?.leafId ?? null} chatId={chatId} depth={depth} onDone={onClose} />
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function TreeRow({
  node,
  leafId,
  chatId,
  depth,
  onDone,
}: {
  node: TreeNode;
  leafId: string | null;
  chatId: string;
  depth: number;
  onDone: () => void;
}) {
  const isLeaf = node.id === leafId;
  const isUser = node.type === "message" && node.role === "user";
  const icon =
    node.type === "compaction" ? "🧹" : node.type === "branch_summary" ? "🌿" : node.role === "user" ? "🧑" : node.role === "assistant" ? "π" : node.role === "toolResult" ? "🔧" : "·";
  return (
    <div
      className={`group flex w-full items-center gap-2 rounded-lg py-1 pr-2 text-[12px] ${
        isLeaf ? "bg-accent-soft text-ink" : "text-muted hover:bg-surface2"
      }`}
      style={{ paddingLeft: 8 + depth * 18 }}
    >
      <span className="w-4 shrink-0 text-center text-[11px]">{icon}</span>
      <span className="min-w-0 flex-1 truncate" title={node.preview || node.type}>{node.preview || node.type}</span>
      {isLeaf && <span className="shrink-0 text-[10px] font-medium uppercase tracking-wider text-accent">here</span>}
      {isUser && (
        <button
          type="button"
          onClick={() => {
            wsSend({ t: "fork", chatId, entryId: node.id });
            onDone();
          }}
          className="touch-visible shrink-0 rounded-md border border-edge px-1.5 py-0.5 text-[10.5px] text-faint opacity-0 transition-opacity hover:border-accent/50 hover:text-accent focus-visible:opacity-100 group-hover:opacity-100"
          title="fork from this message"
        >
          fork here
        </button>
      )}
    </div>
  );
}
