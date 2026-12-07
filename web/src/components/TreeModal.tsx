import type { TreeNode } from "../../../server/src/shared/protocol.ts";
import { useLounge } from "../store.ts";
import { wsSend } from "../ws.ts";
import { IconBranch, IconX } from "./icons.tsx";

/** Session tree — every entry is a node; the active leaf is where you are. */
export function TreeModal({ chatId, onClose }: { chatId: string; onClose: () => void }) {
  const payload = useLounge((s) => s.treePayload);
  const data = payload?.chatId === chatId ? payload : null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" onMouseDown={onClose}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm fade-in" />
      <div
        className="pop-in relative flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-edge bg-elevated shadow-lift"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex h-12 shrink-0 items-center gap-2 border-b border-edge px-4">
          <IconBranch size={15} className="text-accent" />
          <span className="text-[13.5px] font-medium text-ink">Session tree</span>
          <span className="text-[11.5px] text-faint">every branch, including abandoned ones</span>
          <button onClick={onClose} className="icon-btn ml-auto h-8 w-8">
            <IconX size={15} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {!data && <div className="px-3 py-6 text-center text-[12.5px] text-faint">loading tree…</div>}
          {data && data.tree.length === 0 && (
            <div className="px-3 py-6 text-center text-[12.5px] text-faint">no entries yet</div>
          )}
          {data?.tree.map((node) => (
            <TreeRow key={node.id} node={node} leafId={data.leafId} chatId={chatId} depth={0} onDone={onClose} />
          ))}
        </div>
      </div>
    </div>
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
    <div>
      <div
        className={`group flex items-center gap-2 rounded-lg py-1 pr-2 text-[12px] ${
          isLeaf ? "bg-accent-soft text-ink" : "text-muted hover:bg-surface2"
        }`}
        style={{ paddingLeft: 8 + depth * 18 }}
      >
        <span className="w-4 shrink-0 text-center text-[11px]">{icon}</span>
        <span className="min-w-0 flex-1 truncate">{node.preview || node.type}</span>
        {isLeaf && <span className="shrink-0 text-[10px] font-medium uppercase tracking-wider text-accent">here</span>}
        {isUser && (
          <button
            onClick={() => {
              wsSend({ t: "fork", chatId, entryId: node.id });
              onDone();
            }}
            className="shrink-0 rounded-md border border-edge px-1.5 py-0.5 text-[10.5px] text-faint opacity-0 transition-opacity hover:border-accent/50 hover:text-accent group-hover:opacity-100"
            title="fork from this message"
          >
            fork here
          </button>
        )}
      </div>
      {node.children.map((c) => (
        <TreeRow key={c.id} node={c} leafId={leafId} chatId={chatId} depth={depth + 1} onDone={onDone} />
      ))}
    </div>
  );
}