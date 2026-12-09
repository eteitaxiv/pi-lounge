import { useEffect, useMemo, useState } from "react";
import {
  groupModelsByProvider,
  isSameModel,
  modelKey,
  type ModelLike,
} from "../../../server/src/shared/models.ts";
import { IconChevronRight } from "./icons.tsx";

export interface CurrentModel {
  id: string;
  name: string;
  provider?: string;
}

/**
 * Model picker with pi's scoped/all switch and provider headings.
 *
 * Scoped is the default whenever the session has a scope (pi's enabledModels
 * or --models). "ALL" reveals the full configured catalogue; provider titles
 * keep identical model names from different providers unambiguous.
 */
export function ModelPicker({
  models,
  scopedModels,
  current,
  onPick,
  layout = "list",
}: {
  models: ModelLike[] | null;
  scopedModels: ModelLike[] | null;
  current: CurrentModel | null;
  onPick: (model: ModelLike) => void;
  layout?: "list" | "grid";
}) {
  const hasScope = (scopedModels?.length ?? 0) > 0;
  const [scope, setScope] = useState<"scoped" | "all">(hasScope ? "scoped" : "all");

  useEffect(() => {
    setScope((scopedModels?.length ?? 0) > 0 ? "scoped" : "all");
  }, [models, scopedModels]);

  const visible = scope === "scoped" && hasScope ? (scopedModels ?? []) : (models ?? []);
  const groups = useMemo(() => groupModelsByProvider(visible), [visible]);

  return (
    <div>
      <div className="flex items-center justify-between gap-2 px-2.5 pb-1.5">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.09em] text-faint">Model</span>
        {hasScope && (
          <button
            onClick={() => setScope(scope === "scoped" ? "all" : "scoped")}
            className="flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-faint transition-colors hover:bg-surface2 hover:text-ink"
            title={scope === "scoped" ? "Show every configured model" : "Show only this session's scoped models"}
          >
            {scope === "scoped" ? "All" : "Scoped"}
            <IconChevronRight size={11} />
          </button>
        )}
      </div>

      {!models && <div className="px-2.5 py-2 text-[12px] text-faint">loading…</div>}
      {models && groups.length === 0 && <div className="px-2.5 py-2 text-[12px] text-faint">No models available.</div>}

      {groups.map((group) => (
        <div key={group.provider} className="mb-1 last:mb-0">
          <div className="px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.09em] text-faint">
            {group.provider}
          </div>
          <div className={layout === "grid" ? "grid gap-1 sm:grid-cols-2" : "space-y-0.5"}>
            {group.models.map((model) => {
              const selected = current?.provider
                ? isSameModel(current as ModelLike, model)
                : current?.id === model.id;
              return (
                <button
                  key={modelKey(model)}
                  data-model-ref={modelKey(model)}
                  onClick={() => onPick(model)}
                  title={modelKey(model)}
                  className={
                    layout === "grid"
                      ? `flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-[12.5px] transition-colors ${
                          selected
                            ? "border-accent/50 bg-accent-soft text-ink"
                            : "border-edge bg-surface text-muted hover:border-edge-strong hover:text-ink"
                        }`
                      : `flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors ${
                          selected ? "bg-surface3 text-ink" : "text-muted hover:bg-surface2 hover:text-ink"
                        }`
                  }
                >
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${selected ? "bg-accent" : "bg-transparent"}`}
                  />
                  <span className="truncate">{model.name ?? model.id}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}