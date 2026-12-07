import { useEffect, useRef, useState } from "react";
import { useLounge } from "../store.ts";
import { wsSend } from "../ws.ts";
import { IconSettings } from "./icons.tsx";

/**
 * Chat settings popover: model, thinking, steering mode, auto-compaction.
 * Data comes from pi itself (get_available_models / thinking levels / state).
 */
export function SettingsPopover({ chatId }: { chatId: string }) {
  const [open, setOpen] = useState(false);
  const modelsPayload = useLounge((s) => s.modelsPayload);
  const levelsPayload = useLounge((s) => s.thinkingLevelsPayload);
  const view = useLounge((s) => s.views[chatId]);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    wsSend({ t: "models", chatId });
    wsSend({ t: "thinking_levels", chatId });
    wsSend({ t: "stats", chatId });
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open, chatId]);

  const models = modelsPayload?.chatId === chatId ? modelsPayload.models : null;
  const levels = levelsPayload?.chatId === chatId ? levelsPayload.levels : null;
  const currentId = view?.model?.id ?? null;
  const currentLevel = view?.thinkingLevel ?? null;
  const stats = view?.stats;

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen(!open)}
        className={`icon-btn ${open ? "active" : ""}`}
        title="chat settings"
      >
        <IconSettings size={16} />
      </button>
      {open && (
        <div className="pop-in absolute right-0 top-10 z-50 max-h-[75vh] w-80 overflow-y-auto rounded-2xl border border-edge bg-elevated p-2 shadow-lift">
          <SectionLabel>Model</SectionLabel>
          {!models && <div className="px-2.5 py-2 text-[12px] text-faint">loading…</div>}
          <div className="space-y-0.5">
            {models?.map((m: any) => (
              <button
                key={`${m.provider}/${m.id}`}
                onClick={() => wsSend({ t: "set_model", chatId, provider: m.provider, modelId: m.id })}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors ${
                  currentId === m.id ? "bg-surface3 text-ink" : "text-muted hover:bg-surface2 hover:text-ink"
                }`}
              >
                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${currentId === m.id ? "bg-accent" : "bg-transparent"}`} />
                <span className="truncate">{m.name ?? m.id}</span>
              </button>
            ))}
          </div>

          <SectionLabel className="mt-3 border-t border-edge pt-3">Thinking</SectionLabel>
          {!levels && <div className="px-2.5 py-2 text-[12px] text-faint">loading…</div>}
          {levels && (
            <div className="flex flex-wrap gap-1.5 px-1.5 pb-1">
              {levels.map((l) => (
                <button
                  key={l}
                  onClick={() => wsSend({ t: "set_thinking", chatId, level: l })}
                  className={`rounded-full border px-2.5 py-1 text-[11.5px] transition-colors ${
                    currentLevel === l
                      ? "border-accent/50 bg-accent-soft text-accent"
                      : "border-edge text-muted hover:border-edge-strong hover:text-ink"
                  }`}
                >
                  {l}
                </button>
              ))}
            </div>
          )}

          <SectionLabel className="mt-3 border-t border-edge pt-3">Steering</SectionLabel>
          <div className="flex gap-1.5 px-1.5 pb-1">
            {["one-at-a-time", "all"].map((mode) => (
              <button
                key={mode}
                onClick={() => wsSend({ t: "set_steering_mode", chatId, mode })}
                className={`rounded-full border px-2.5 py-1 text-[11.5px] transition-colors ${
                  (view?.steeringMode ?? "one-at-a-time") === mode
                    ? "border-accent/50 bg-accent-soft text-accent"
                    : "border-edge text-muted hover:border-edge-strong hover:text-ink"
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          <SectionLabel className="mt-3 border-t border-edge pt-3">Context</SectionLabel>
          <div className="space-y-2 px-2.5 pb-2">
            <label className="flex cursor-pointer items-center justify-between gap-3 text-[12.5px] text-muted">
              <span>Auto-compaction</span>
              <button
                onClick={() => wsSend({ t: "set_auto_compaction", chatId, enabled: !(view?.autoCompaction ?? true) })}
                className={`relative h-5 w-9 rounded-full transition-colors ${
                  (view?.autoCompaction ?? true) ? "bg-accent" : "bg-surface3"
                }`}
              >
                <span
                  className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${
                    (view?.autoCompaction ?? true) ? "left-[18px]" : "left-0.5"
                  }`}
                />
              </button>
            </label>
            {stats && (
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-xl border border-edge bg-surface px-3 py-2.5 text-[11.5px]">
                <Stat label="Messages" value={String(stats.totalMessages)} />
                <Stat label="Tool calls" value={String(stats.toolCalls)} />
                <Stat label="Tokens" value={formatTokens(stats.tokens.total)} />
                <Stat label="Cost" value={stats.cost > 0 ? `$${stats.cost.toFixed(3)}` : "—"} />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function SectionLabel({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`px-2.5 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.09em] text-faint ${className}`}>
      {children}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-faint">{label}</span>
      <span className="font-medium tabular-nums text-ink">{value}</span>
    </div>
  );
}

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}