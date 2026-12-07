import { useEffect, useState } from "react";
import type { ClockInfo, PlaceholderUse, SystemFile, VariablesFile } from "../../../server/src/shared/protocol.ts";
import { fetchSystem, previewSystem, saveSystem, saveVariables } from "../api.ts";
import { IconCheck, IconEye, IconPlus, IconScroll, IconX } from "../components/icons.tsx";
import { useLounge } from "../store.ts";
import { tildePath } from "../paths.ts";

/** SYSTEM.md + pi-ete-variables editor with substitution preview. */
export function SystemView() {
  const [tab, setTab] = useState<"system" | "variables">("system");
  const [system, setSystem] = useState<SystemFile | null>(null);
  const [variables, setVariables] = useState<VariablesFile | null>(null);
  const [clock, setClock] = useState<ClockInfo | null>(null);
  const [placeholders, setPlaceholders] = useState<PlaceholderUse[]>([]);
  const [sysDraft, setSysDraft] = useState("");
  const [varDraft, setVarDraft] = useState("");
  const [preview, setPreview] = useState<{ output: string; missing: string[]; placeholders: PlaceholderUse[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [newKey, setNewKey] = useState("");
  const [newValue, setNewValue] = useState("");
  const toast = useLounge((s) => s.toast);

  useEffect(() => {
    let cancelled = false;
    fetchSystem()
      .then((data) => {
        if (cancelled) return;
        setSystem(data.system);
        setVariables(data.variables);
        setClock(data.clock);
        setPlaceholders(data.placeholders);
        setSysDraft(data.system.content);
        setVarDraft(data.variables.content);
      })
      .catch((e) => toast(e.message ?? "could not load system files"))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [toast]);

  const sysDirty = system !== null && sysDraft !== system.content;
  const varDirty = variables !== null && varDraft !== variables.content;

  const doSaveSystem = async () => {
    setSaving(true);
    try {
      const saved = await saveSystem(sysDraft);
      setSystem(saved);
      toast("SYSTEM.md saved — new turns will use it");
      const p = await previewSystem(saved.content, varDraft);
      setPlaceholders(p.placeholders);
    } catch (e: any) {
      toast(e.message ?? "save failed");
    } finally {
      setSaving(false);
    }
  };

  const doSaveVariables = async () => {
    setSaving(true);
    try {
      const saved = await saveVariables(varDraft);
      setVariables(saved);
      setVarDraft(saved.content);
      toast("variables.json saved");
      const p = await previewSystem(sysDraft, saved.content);
      setPlaceholders(p.placeholders);
    } catch (e: any) {
      toast(e.message ?? "invalid variables");
    } finally {
      setSaving(false);
    }
  };

  const doPreview = async () => {
    try {
      const p = await previewSystem(sysDraft, varDraft);
      setPreview(p);
      setPlaceholders(p.placeholders);
    } catch (e: any) {
      toast(e.message ?? "preview failed");
    }
  };

  const addVariable = () => {
    const key = newKey.trim();
    if (!key) return;
    try {
      const parsed = JSON.parse(varDraft || "{}");
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
      if (!/^\w+$/.test(key)) {
        toast("Variable names use letters, digits, and underscores");
        return;
      }
      parsed[key] = newValue;
      setVarDraft(JSON.stringify(parsed, null, 2) + "\n");
      setNewKey("");
      setNewValue("");
    } catch {
      toast("Fix the JSON before adding a variable");
    }
  };

  if (loading) {
    return <div className="flex flex-1 items-center justify-center text-[13px] text-faint">loading system files…</div>;
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-4xl px-5 py-8">
        <div className="mb-5 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl border border-edge bg-surface text-accent">
            <IconScroll size={19} />
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-[26px] font-medium tracking-[-0.01em] text-ink">System</h2>
            <p className="mt-0.5 text-[13px] text-muted">
              SYSTEM.md and the pi-ete-variables profile — the prompt your assistant wakes up with.
            </p>
          </div>
        </div>

        <div className="mb-4 flex gap-1 rounded-xl border border-edge bg-surface p-1">
          {(["system", "variables"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`flex-1 rounded-lg py-2 text-[12.5px] font-medium transition-colors ${
                tab === t ? "bg-surface3 text-ink" : "text-faint hover:text-muted"
              }`}
            >
              {t === "system" ? "SYSTEM.md" : "Variables"}
            </button>
          ))}
        </div>

        {tab === "system" ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-[11.5px] text-faint" title={system?.path}>
                {system ? tildePath(system.path) : ""}
                {!system?.exists && " (new file)"}
              </span>
              <button onClick={() => void doPreview()} className="chip">
                <IconEye size={12} /> Preview
              </button>
              <button
                onClick={() => void doSaveSystem()}
                disabled={!sysDirty || saving}
                className="flex h-[26px] items-center gap-1.5 rounded-full bg-accent px-3 text-[12px] font-semibold text-accent-ink disabled:opacity-30"
              >
                <IconCheck size={12} /> Save
              </button>
            </div>

            <textarea
              value={sysDraft}
              onChange={(e) => setSysDraft(e.target.value)}
              spellCheck={false}
              className="min-h-[52vh] w-full resize-y rounded-2xl border border-edge bg-codebg p-4 font-mono text-[12px] leading-relaxed text-ink outline-none focus:border-accent/40"
              placeholder="# Your system prompt…"
            />

            {placeholders.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-faint">Placeholders</span>
                {placeholders.map((p) => (
                  <span
                    key={p.key}
                    className={`rounded-full border px-2 py-0.5 font-mono text-[10.5px] ${
                      p.defined ? "border-sage/30 text-sage" : "border-accent/40 text-accent"
                    }`}
                    title={p.defined ? "defined" : "not defined — will stay literal"}
                  >
                    {`{{${p.key}}}`}
                  </span>
                ))}
              </div>
            )}

            {preview && (
              <div className="card overflow-hidden">
                <div className="flex items-center gap-2 border-b border-edge bg-surface2 px-4 py-2">
                  <IconEye size={13} className="text-accent" />
                  <span className="text-[11.5px] font-medium text-muted">Substituted preview</span>
                  {preview.missing.length > 0 && (
                    <span className="ml-auto text-[11px] text-accent">
                      {preview.missing.length} undefined: {preview.missing.join(", ")}
                    </span>
                  )}
                  <button onClick={() => setPreview(null)} className="icon-btn ml-auto h-6 w-6">
                    <IconX size={12} />
                  </button>
                </div>
                <pre className="max-h-[45vh] overflow-auto whitespace-pre-wrap p-4 font-mono text-[11.5px] leading-relaxed text-muted">
                  {preview.output}
                </pre>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-[11.5px] text-faint" title={variables?.path}>
                {variables ? tildePath(variables.path) : ""}
              </span>
              <button
                onClick={() => void doSaveVariables()}
                disabled={!varDirty || saving}
                className="flex h-[26px] items-center gap-1.5 rounded-full bg-accent px-3 text-[12px] font-semibold text-accent-ink disabled:opacity-30"
              >
                <IconCheck size={12} /> Save
              </button>
            </div>

            {variables?.error && (
              <div className="rounded-xl border border-rose/30 bg-rose/5 px-3 py-2 text-[12px] text-rose">
                {variables.error}
              </div>
            )}

            <textarea
              value={varDraft}
              onChange={(e) => setVarDraft(e.target.value)}
              spellCheck={false}
              className="min-h-[38vh] w-full resize-y rounded-2xl border border-edge bg-codebg p-4 font-mono text-[12px] leading-relaxed text-ink outline-none focus:border-accent/40"
              placeholder={'{\n  "USER_NAME": "Ada"\n}'}
            />

            <div className="card p-4">
              <div className="text-[12.5px] font-semibold text-ink">Add a variable</div>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                <input
                  value={newKey}
                  onChange={(e) => setNewKey(e.target.value)}
                  placeholder="KEY"
                  className="h-9 flex-1 rounded-xl border border-edge bg-surface px-3 font-mono text-[12px] text-ink outline-none placeholder:text-faint focus:border-accent/50"
                />
                <input
                  value={newValue}
                  onChange={(e) => setNewValue(e.target.value)}
                  placeholder="value"
                  className="h-9 flex-[2] rounded-xl border border-edge bg-surface px-3 text-[12px] text-ink outline-none placeholder:text-faint focus:border-accent/50"
                />
                <button
                  onClick={addVariable}
                  className="flex h-9 items-center justify-center gap-1.5 rounded-xl border border-edge bg-surface2 px-3 text-[12px] font-medium text-muted hover:text-ink"
                >
                  <IconPlus size={13} /> Add
                </button>
              </div>
              {variables && Object.keys(variables.values).length > 0 && (
                <div className="mt-3 grid gap-1.5 sm:grid-cols-2">
                  {Object.entries(variables.values).map(([k, v]) => (
                    <div key={k} className="flex items-baseline gap-2 rounded-lg border border-edge bg-surface px-2.5 py-1.5">
                      <span className="shrink-0 font-mono text-[11px] text-accent">{k}</span>
                      <span className="min-w-0 flex-1 truncate text-[11px] text-faint" title={v}>
                        {v}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="card p-4">
              <div className="flex items-center gap-2">
                <span className="text-[12.5px] font-semibold text-ink">Clock variables</span>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                    clock?.enabled ? "border-sage/30 text-sage" : "border-edge text-faint"
                  }`}
                >
                  {clock?.enabled ? "enabled" : "disabled"}
                </span>
              </div>
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-faint">
                {clock?.enabled
                  ? "PI_VARIABLES_TIME is on — these are substituted on every turn (which can bust prompt caches)."
                  : "Set PI_VARIABLES_TIME=1 to enable CURRENT_DATE, CURRENT_TIME, CURRENT_WEEKDAY and CURRENT_TIMEZONE. They are off by default to protect prompt caching."}
              </p>
              {clock?.enabled && (
                <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                  {Object.entries(clock.values).map(([k, v]) => (
                    <div key={k} className="flex items-baseline gap-2 rounded-lg border border-edge bg-surface px-2.5 py-1.5">
                      <span className="shrink-0 font-mono text-[11px] text-accent">{k}</span>
                      <span className="min-w-0 flex-1 truncate text-[11px] text-faint">{v}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <p className="text-[11px] leading-relaxed text-faint">
              Substitution is provided by{" "}
              <a
                href="https://github.com/eteitaxiv/pi-extensions/tree/main/packages/pi-ete-variables"
                target="_blank"
                rel="noreferrer noopener"
                className="text-accent underline underline-offset-2"
              >
                pi-ete-variables
              </a>
              . Unknown placeholders stay literal; values may be sent to the model, so keep secrets out of this file.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}