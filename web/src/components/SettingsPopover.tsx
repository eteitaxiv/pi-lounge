import { useEffect, useRef, useState } from "react";
import { useLounge } from "../store.ts";
import { wsSend } from "../ws.ts";

/**
 * Chat settings popover: model picker + thinking level.
 * Data comes from pi itself (get_available_models / thinking levels).
 */
export function SettingsPopover({ chatId }: { chatId: string }) {
  const [open, setOpen] = useState(false);
  const modelsPayload = useLounge((s) => s.modelsPayload);
  const levelsPayload = useLounge((s) => s.thinkingLevelsPayload);
  const view = useLounge((s) => s.views[s.activeChatId ?? ""]);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    wsSend({ t: "models", chatId });
    wsSend({ t: "thinking_levels", chatId });
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open, chatId]);

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="rounded-lg px-2 py-1 text-sm text-faint transition-colors hover:bg-surface2 hover:text-ink" title="chat settings">
        ⚙
      </button>
    );
  }

  const models = modelsPayload?.chatId === chatId ? modelsPayload.models : null;
  const levels = levelsPayload?.chatId === chatId ? levelsPayload.levels : null;
  const currentId = view?.model?.id ?? null;
  const currentLevel = view?.thinkingLevel ?? null;

  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen(false)} className="rounded-lg bg-surface2 px-2 py-1 text-sm text-ink" title="chat settings">
        ⚙
      </button>
      <div className="absolute right-0 top-9 z-50 max-h-[70vh] w-72 overflow-y-auto rounded-xl border border-edge bg-surface p-2 shadow-2xl">
        <div className="px-2 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wider text-faint">Model</div>
        {!models && <div className="px-2 py-1.5 text-xs text-faint">loading…</div>}
        {models?.map((m: any) => (
          <button
            key={`${m.provider}/${m.id}`}
            onClick={() => wsSend({ t: "set_model", chatId, provider: m.provider, modelId: m.id })}
            className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] transition-colors ${
              currentId === m.id ? "bg-surface3 text-ink" : "text-muted hover:bg-surface2 hover:text-ink"
            }`}
          >
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${currentId === m.id ? "bg-accent" : "bg-transparent"}`} />
            <span className="truncate">{m.name ?? m.id}</span>
          </button>
        ))}
        <div className="mt-2 border-t border-edge px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-faint">Thinking</div>
        {!levels && <div className="px-2 py-1.5 text-xs text-faint">loading…</div>}
        {levels && (
          <div className="flex flex-wrap gap-1.5 px-1 pb-1">
            {levels.map((l) => (
              <button
                key={l}
                onClick={() => wsSend({ t: "set_thinking", chatId, level: l })}
                className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${
                  currentLevel === l ? "border-accent bg-accent-soft text-accent" : "border-edge text-muted hover:text-ink"
                }`}
              >
                {l}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
