import { useMemo, useState } from "react";
import { useLounge } from "../store.ts";
import { tildePath } from "../paths.ts";
import { startNewChat } from "../ws.ts";
import { IconCheck, IconFolder, IconX } from "./icons.tsx";

/**
 * The small button next to New Chat: start a chat somewhere other than the
 * default workspace. The default itself is settable right here.
 */
export function NewChatDialog({ onClose }: { onClose: () => void }) {
  const { defaultWorkspace, sessions, saveWorkspace, toast } = useLounge();
  const [cwd, setCwd] = useState(defaultWorkspace ?? "~/Workspace");
  const [savedDefault, setSavedDefault] = useState(false);

  const recent = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const s of sessions) {
      if (!s.cwd || seen.has(s.cwd)) continue;
      seen.add(s.cwd);
      out.push(s.cwd);
      if (out.length >= 6) break;
    }
    return out;
  }, [sessions]);

  const start = () => {
    const ws = cwd.trim() || defaultWorkspace || undefined;
    startNewChat(ws);
    useLounge.getState().setAppView("chats");
    onClose();
  };

  const makeDefault = async () => {
    if (!cwd.trim()) return;
    try {
      await saveWorkspace(cwd.trim());
      setSavedDefault(true);
      toast("Default workspace updated");
      setTimeout(() => setSavedDefault(false), 1800);
    } catch (e: any) {
      toast(e.message ?? "could not save default");
    }
  };

  return (
    <div className="keyboard-dialog fixed inset-0 z-[70] flex items-center justify-center p-4" onMouseDown={onClose}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm fade-in" />
      <div
        className="pop-in relative w-full max-w-md rounded-2xl border border-edge bg-elevated p-5 shadow-lift"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-edge bg-surface2 text-accent">
            <IconFolder size={16} />
          </span>
          <div>
            <div className="text-[14.5px] font-semibold text-ink">New chat in a folder</div>
            <div className="text-[11.5px] text-faint">Somewhere other than your default workspace</div>
          </div>
          <button onClick={onClose} className="icon-btn ml-auto h-8 w-8">
            <IconX size={15} />
          </button>
        </div>

        <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-faint">Folder</label>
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
            <div className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-faint">Recent folders</div>
            <div className="flex flex-wrap gap-1.5">
              {recent.map((r) => (
                <button
                  key={r}
                  onClick={() => setCwd(r)}
                  className={`rounded-full border px-2.5 py-1 text-[11.5px] transition-colors ${
                    cwd === r ? "border-accent/50 bg-accent-soft text-accent" : "border-edge text-muted hover:text-ink"
                  }`}
                >
                  {tildePath(r)}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <button
            onClick={() => void makeDefault()}
            className="flex items-center gap-1.5 rounded-xl border border-edge bg-surface px-3 py-2 text-[12px] text-muted transition-colors hover:text-ink"
            title="Use this folder for the main New Chat button"
          >
            {savedDefault ? <IconCheck size={13} className="text-sage" /> : null}
            {savedDefault ? "Saved" : "Set as default"}
          </button>
          <div className="ml-auto flex gap-2">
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
    </div>
  );
}