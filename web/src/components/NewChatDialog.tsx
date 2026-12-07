import { useMemo, useState } from "react";
import { useLounge } from "../store.ts";
import { wsSend } from "../ws.ts";
import { IconFolder, IconPlus, IconX } from "./icons.tsx";

/** New chat — workspace is a quiet choice, not permanent chrome. */
export function NewChatDialog({ onClose }: { onClose: () => void }) {
  const { defaultWorkspace, sessions } = useLounge();
  const [cwd, setCwd] = useState(defaultWorkspace ?? "~/Workspace");

  const recent = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const s of sessions) {
      if (!s.cwd || seen.has(s.cwd)) continue;
      seen.add(s.cwd);
      out.push(s.cwd);
      if (out.length >= 5) break;
    }
    return out;
  }, [sessions]);

  const start = () => {
    const ws = cwd.trim() || defaultWorkspace || undefined;
    wsSend({ t: "new", ...(ws ? { cwd: ws } : {}) });
    useLounge.getState().setAppView("chats");
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" onMouseDown={onClose}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm fade-in" />
      <div
        className="pop-in relative w-full max-w-md rounded-2xl border border-edge bg-elevated p-5 shadow-lift"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent text-accent-ink">
            <IconPlus size={16} strokeWidth={2.2} />
          </span>
          <div>
            <div className="text-[14.5px] font-semibold text-ink">New conversation</div>
            <div className="text-[11.5px] text-faint">Choose where the agent works</div>
          </div>
          <button onClick={onClose} className="icon-btn ml-auto h-8 w-8">
            <IconX size={15} />
          </button>
        </div>

        <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-faint">Workspace</label>
        <div className="flex items-center gap-2 rounded-xl border border-edge bg-surface px-3 focus-within:border-accent/50">
          <IconFolder size={15} className="shrink-0 text-faint" />
          <input
            autoFocus
            value={cwd}
            onChange={(e) => setCwd(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") start();
              if (e.key === "Escape") onClose();
            }}
            className="h-10 w-full bg-transparent text-[13px] text-ink outline-none placeholder:text-faint"
            placeholder="~/Workspace"
          />
        </div>

        {recent.length > 0 && (
          <div className="mt-3">
            <div className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-faint">Recent</div>
            <div className="flex flex-wrap gap-1.5">
              {recent.map((r) => (
                <button
                  key={r}
                  onClick={() => setCwd(r)}
                  className={`rounded-full border px-2.5 py-1 text-[11.5px] transition-colors ${
                    cwd === r ? "border-accent/50 bg-accent-soft text-accent" : "border-edge text-muted hover:text-ink"
                  }`}
                >
                  {r.replace("/home/gerge", "~")}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button onClick={onClose} className="rounded-xl px-4 py-2 text-[13px] text-muted hover:text-ink">
            Cancel
          </button>
          <button
            onClick={start}
            className="rounded-xl bg-accent px-4 py-2 text-[13px] font-semibold text-accent-ink shadow-soft transition-all hover:brightness-105"
          >
            Start chat
          </button>
        </div>
      </div>
    </div>
  );
}
