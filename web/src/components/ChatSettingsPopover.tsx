import { useEffect, useRef, useState } from "react";
import { useLounge } from "../store.ts";
import { wsSend } from "../ws.ts";
import { IconSettings } from "./icons.tsx";

/**
 * Quick chat settings — the gear next to the model name. Model, thinking,
 * steering and auto-compaction for the open chat, in an opaque popover.
 * The full Settings page lives behind "All settings".
 */
export function ChatSettingsPopover({ chatId }: { chatId: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const modelsPayload = useLounge((s) => s.modelsPayload);
  const levelsPayload = useLounge((s) => s.thinkingLevelsPayload);
  const view = useLounge((s) => s.views[chatId]);
  const setAppView = useLounge((s) => s.setAppView);

  useEffect(() => {
    if (!open) return;
    wsSend({ t: "models", chatId });
    wsSend({ t: "thinking_levels", chatId });
    wsSend({ t: "stats", chatId });
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, chatId]);

  const models = modelsPayload?.chatId === chatId ? modelsPayload.models : null;
  const levels = levelsPayload?.chatId === chatId ? levelsPayload.levels : null;

  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen(!open)} className={`icon-btn ${open ? "active" : ""}`} title="model & thinking">
        <IconSettings size={16} />
      </button>
      {open && (
        <div className="pop-in absolute right-0 top-10 z-[100] max-h-[75vh] w-80 overflow-y-auto rounded-2xl border border-edge bg-elevated p-2 shadow-lift">
          <Label>Model</Label>
          {!models && <div className="px-2.5 py-2 text-[12px] text-faint">loading…</div>}
          <div className="space-y-0.5">
            {models?.map((m: any) => (
              <button
                key={`${m.provider}/${m.id}`}
                onClick={() => wsSend({ t: "set_model", chatId, provider: m.provider, modelId: m.id })}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors ${
                  view?.model?.id === m.id ? "bg-surface3 text-ink" : "text-muted hover:bg-surface2 hover:text-ink"
                }`}
              >
                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${view?.model?.id === m.id ? "bg-accent" : "bg-transparent"}`} />
                <span className="truncate">{m.name ?? m.id}</span>
              </button>
            ))}
          </div>

          <Label className="mt-3 border-t border-edge pt-3">Thinking</Label>
          <div className="flex flex-wrap gap-1.5 px-1.5 pb-1">
            {levels?.map((l) => (
              <Chip key={l} active={view?.thinkingLevel === l} onClick={() => wsSend({ t: "set_thinking", chatId, level: l })}>
                {l}
              </Chip>
            ))}
          </div>

          <Label className="mt-3 border-t border-edge pt-3">Steering</Label>
          <div className="flex flex-wrap gap-1.5 px-1.5 pb-1">
            {(["one-at-a-time", "all"] as const).map((mode) => (
              <Chip
                key={mode}
                active={(view?.steeringMode ?? "one-at-a-time") === mode}
                onClick={() => wsSend({ t: "set_steering_mode", chatId, mode })}
              >
                {mode}
              </Chip>
            ))}
          </div>

          <div className="mt-2 flex items-center justify-between gap-3 border-t border-edge px-2.5 pb-1.5 pt-3">
            <span className="text-[12.5px] text-muted">Auto-compaction</span>
            <button
              onClick={() => wsSend({ t: "set_auto_compaction", chatId, enabled: !(view?.autoCompaction ?? true) })}
              className={`relative h-5 w-9 rounded-full transition-colors ${(view?.autoCompaction ?? true) ? "bg-accent" : "bg-surface3"}`}
              role="switch"
              aria-checked={view?.autoCompaction ?? true}
            >
              <span
                className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${
                  (view?.autoCompaction ?? true) ? "left-[18px]" : "left-0.5"
                }`}
              />
            </button>
          </div>

          <button
            onClick={() => {
              setAppView("settings");
              setOpen(false);
            }}
            className="mt-1 w-full rounded-lg px-2.5 py-2 text-left text-[12px] text-faint transition-colors hover:bg-surface2 hover:text-muted"
          >
            All settings →
          </button>
        </div>
      )}
    </div>
  );
}

function Label({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`px-2.5 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.09em] text-faint ${className}`}>
      {children}
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`rounded-full border px-2.5 py-1 text-[11.5px] transition-colors ${
        active ? "border-accent/50 bg-accent-soft text-accent" : "border-edge text-muted hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}
