import { useEffect, useMemo, useState } from "react";
import type {
  SpecialistDocument,
  SpecialistInfo,
  SpecialistInput,
} from "../../../server/src/shared/protocol.ts";
import {
  deleteSpecialist,
  fetchSpecialist,
  fetchSpecialists,
  saveSpecialist,
} from "../api.ts";
import { useLounge } from "../store.ts";
import { tildePath } from "../paths.ts";
import { Markdown } from "../components/Markdown.tsx";
import {
  IconChevronLeft,
  IconEdit,
  IconPlus,
  IconSearch,
  IconTrash,
  IconUsers,
} from "../components/icons.tsx";

const LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

interface Draft {
  file?: string;
  name: string;
  description: string;
  tools: string;
  model: string;
  thinking: string;
  outputMaxBytes: string;
  body: string;
}

const EMPTY_DRAFT: Draft = {
  name: "",
  description: "",
  tools: "",
  model: "",
  thinking: "",
  outputMaxBytes: "16000",
  body: "",
};

/** Settings → Specialists: list, read, create, edit and delete definitions. */
export function SpecialistsView() {
  const { setAppView, toast } = useLounge();
  const [data, setData] = useState<{ dir: string; specialists: SpecialistInfo[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<SpecialistInfo | null>(null);
  const [doc, setDoc] = useState<SpecialistDocument | null>(null);
  const [docError, setDocError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [deleteArmed, setDeleteArmed] = useState(false);

  const load = () => {
    setError(null);
    fetchSpecialists()
      .then(setData)
      .catch((e) => setError(e?.message ?? "could not load specialists"));
  };

  useEffect(() => {
    load();
  }, []);

  const openSpecialist = (specialist: SpecialistInfo) => {
    setSelected(specialist);
    setDoc(null);
    setDocError(null);
    setEditing(false);
    setCreating(false);
    setDeleteArmed(false);
    fetchSpecialist(specialist.file)
      .then(setDoc)
      .catch((e) => setDocError(e?.message ?? "could not read this specialist"));
  };

  const startNew = () => {
    setSelected(null);
    setDoc(null);
    setDocError(null);
    setDraft(EMPTY_DRAFT);
    setCreating(true);
    setEditing(true);
    setSaveError(null);
  };

  const startEdit = () => {
    if (!doc) return;
    setDraft({
      file: doc.file,
      name: doc.data.name ?? selected?.name ?? "",
      description: doc.data.description ?? "",
      tools: doc.data.tools ?? "",
      model: doc.data.model ?? "",
      thinking: doc.data.thinking ?? "",
      outputMaxBytes: doc.data.outputMaxBytes ?? "16000",
      body: doc.body,
    });
    setEditing(true);
    setSaveError(null);
  };

  const cancelEdit = () => {
    setEditing(false);
    setSaveError(null);
    if (creating) {
      setCreating(false);
      setSelected(null);
    }
  };

  const save = async () => {
    setBusy(true);
    setSaveError(null);
    try {
      const input: SpecialistInput = {
        file: creating ? undefined : draft.file,
        name: draft.name,
        description: draft.description,
        tools: draft.tools,
        model: draft.model,
        thinking: draft.thinking,
        outputMaxBytes: draft.outputMaxBytes.trim() ? Number(draft.outputMaxBytes) : undefined,
        body: draft.body,
      };
      const saved = await saveSpecialist(input);
      toast(creating ? `Created ${saved.file}` : `Saved ${saved.file}`);
      const next = await fetchSpecialists();
      setData(next);
      setSelected(next.specialists.find((s) => s.file === saved.file) ?? null);
      setDoc(saved);
      setEditing(false);
      setCreating(false);
    } catch (e: any) {
      setSaveError(e?.message ?? "could not save specialist");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!selected) return;
    if (!deleteArmed) {
      setDeleteArmed(true);
      setTimeout(() => setDeleteArmed(false), 3500);
      return;
    }
    setBusy(true);
    try {
      await deleteSpecialist(selected.file);
      toast(`Deleted ${selected.file}`);
      setSelected(null);
      setDoc(null);
      setEditing(false);
      setDeleteArmed(false);
      load();
    } catch (e: any) {
      toast(e?.message ?? "could not delete specialist");
    } finally {
      setBusy(false);
    }
  };

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = data?.specialists ?? [];
    if (!needle) return list;
    return list.filter(
      (s) =>
        s.name.toLowerCase().includes(needle) ||
        s.description.toLowerCase().includes(needle) ||
        s.file.toLowerCase().includes(needle),
    );
  }, [data, q]);

  // ---- Editor (create / edit) ----
  if (editing) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl px-5 py-8">
          <div className="mb-6 flex items-center gap-3">
            <button onClick={cancelEdit} className="icon-btn" title="cancel">
              <IconChevronLeft size={18} />
            </button>
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl border border-edge bg-surface text-accent">
              <IconUsers size={19} />
            </span>
            <div className="min-w-0">
              <h2 className="font-display text-[26px] font-medium tracking-[-0.01em] text-ink">
                {creating ? "New specialist" : `Edit ${selected?.name ?? draft.name}`}
              </h2>
              <p className="mt-0.5 text-[13px] text-muted">
                {creating
                  ? "A Markdown definition in the agents directory."
                  : "The file stays where it is; the definition is rewritten."}
              </p>
            </div>
          </div>

          <div className="card space-y-4 p-5">
            <Field label="Name" hint="Tool name: letters, digits, _ and -. Starts with a letter.">
              <input
                value={draft.name}
                onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                placeholder="quill"
                className="h-10 w-full rounded-xl border border-edge bg-surface px-3 text-[13px] text-ink outline-none focus:border-accent/50"
              />
            </Field>
            <Field label="Description" hint="One line shown to the model as the tool description.">
              <input
                value={draft.description}
                onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
                placeholder="Long-form instructor-essayist…"
                className="h-10 w-full rounded-xl border border-edge bg-surface px-3 text-[13px] text-ink outline-none focus:border-accent/50"
              />
            </Field>
            <Field label="Tools" hint="Comma-separated allowlist. Empty inherits the parent's tools.">
              <input
                value={draft.tools}
                onChange={(e) => setDraft((d) => ({ ...d, tools: e.target.value }))}
                placeholder="read, write, edit, bash"
                className="h-10 w-full rounded-xl border border-edge bg-surface px-3 font-mono text-[12.5px] text-ink outline-none focus:border-accent/50"
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Model" hint="Optional provider/model.">
                <input
                  value={draft.model}
                  onChange={(e) => setDraft((d) => ({ ...d, model: e.target.value }))}
                  placeholder="inherits session"
                  className="h-10 w-full rounded-xl border border-edge bg-surface px-3 text-[13px] text-ink outline-none focus:border-accent/50"
                />
              </Field>
              <Field label="Thinking" hint="Optional level.">
                <select
                  value={draft.thinking}
                  onChange={(e) => setDraft((d) => ({ ...d, thinking: e.target.value }))}
                  className="h-10 w-full rounded-xl border border-edge bg-surface px-3 text-[13px] text-ink outline-none focus:border-accent/50"
                >
                  <option value="">inherit</option>
                  {LEVELS.map((level) => (
                    <option key={level} value={level}>
                      {level}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Output cap (bytes)" hint="Minimum 512.">
                <input
                  type="number"
                  min={512}
                  step={512}
                  value={draft.outputMaxBytes}
                  onChange={(e) => setDraft((d) => ({ ...d, outputMaxBytes: e.target.value }))}
                  className="h-10 w-full rounded-xl border border-edge bg-surface px-3 text-[13px] text-ink outline-none focus:border-accent/50"
                />
              </Field>
            </div>
            <Field label="System prompt" hint="Replaces pi's default system prompt inside the child.">
              <textarea
                value={draft.body}
                onChange={(e) => setDraft((d) => ({ ...d, body: e.target.value }))}
                rows={16}
                spellCheck={false}
                placeholder="You are…"
                className="w-full resize-y rounded-xl border border-edge bg-surface px-3 py-2.5 font-mono text-[12.5px] leading-relaxed text-ink outline-none focus:border-accent/50"
              />
            </Field>

            {saveError && <div className="text-[12.5px] text-rose">{saveError}</div>}
            <div className="flex items-center gap-2">
              <button
                onClick={() => void save()}
                disabled={busy}
                className="flex h-10 items-center justify-center rounded-xl bg-accent px-4 text-[13px] font-semibold text-accent-ink disabled:opacity-60"
              >
                {busy ? "Saving…" : creating ? "Create specialist" : "Save changes"}
              </button>
              <button
                onClick={cancelEdit}
                disabled={busy}
                className="flex h-10 items-center justify-center rounded-xl border border-edge bg-surface px-4 text-[13px] font-medium text-muted transition-colors hover:text-ink disabled:opacity-60"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ---- Reader ----
  if (selected) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl px-5 py-8">
          <div className="mb-5 flex items-center gap-3">
            <button
              onClick={() => {
                setSelected(null);
                setDoc(null);
              }}
              className="icon-btn"
              title="back to specialists"
            >
              <IconChevronLeft size={18} />
            </button>
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl border border-edge bg-surface text-accent">
              <IconUsers size={19} />
            </span>
            <div className="min-w-0">
              <h2 className="font-display text-[26px] font-medium tracking-[-0.01em] text-ink">
                {selected.name}
              </h2>
              <p className="mt-0.5 truncate text-[12px] text-faint" title={selected.path}>
                {tildePath(selected.path)}
              </p>
            </div>
            {!selected.valid && (
              <span className="ml-auto shrink-0 rounded-full border border-rose/40 bg-rose/10 px-2.5 py-1 text-[10.5px] text-rose">
                invalid
              </span>
            )}
          </div>

          {selected.description && (
            <p className="mb-4 text-[13px] leading-relaxed text-muted">{selected.description}</p>
          )}
          {selected.error && (
            <div className="card mb-4 border-rose/30 px-4 py-3 text-[12.5px] text-rose">
              {selected.error}. The extension skips this file; fix it or delete it.
            </div>
          )}
          {docError && <div className="card mb-4 px-4 py-3 text-[12.5px] text-rose">{docError}</div>}
          {!doc && !docError && <div className="px-1 py-6 text-[13px] text-faint">loading…</div>}

          {doc && (
            <>
              {selected.valid && (
                <div className="card mb-4 divide-y divide-edge">
                  <MetaRow label="tools" value={selected.tools?.join(", ") ?? "inherits parent"} />
                  <MetaRow label="model" value={selected.model ?? "inherits session"} />
                  <MetaRow label="thinking" value={selected.thinking ?? "inherits session"} />
                  <MetaRow
                    label="output cap"
                    value={`${selected.outputMaxBytes.toLocaleString()} bytes`}
                  />
                  <MetaRow
                    label="prompt size"
                    value={`${selected.promptBytes.toLocaleString()} bytes`}
                  />
                </div>
              )}

              {doc.parsed ? (
                doc.body.trim() && (
                  <div className="card p-5">
                    <Markdown text={doc.body} />
                  </div>
                )
              ) : (
                <div className="card p-5">
                  <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-faint">
                    Raw file
                  </div>
                  <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap break-words font-mono text-[12px] leading-relaxed text-muted">
                    {doc.content}
                  </pre>
                </div>
              )}

              <div className="mt-4 flex flex-wrap items-center gap-2">
                {doc.parsed && (
                  <button
                    onClick={startEdit}
                    className="flex items-center gap-2 rounded-xl border border-edge bg-surface px-4 py-2 text-[13px] font-medium text-muted transition-colors hover:border-edge-strong hover:text-ink"
                  >
                    <IconEdit size={14} />
                    Edit
                  </button>
                )}
                <button
                  onClick={() => void remove()}
                  disabled={busy}
                  className={`flex items-center gap-2 rounded-xl border px-4 py-2 text-[13px] font-medium transition-colors disabled:opacity-60 ${
                    deleteArmed
                      ? "border-rose/50 bg-rose/10 text-rose"
                      : "border-edge bg-surface text-muted hover:border-rose/40 hover:text-rose"
                  }`}
                >
                  <IconTrash size={14} />
                  {deleteArmed ? "Click again to delete" : "Delete"}
                </button>
              </div>
              <p className="mt-4 text-[11.5px] leading-relaxed text-faint">
                New chats pick this up immediately. In an existing chat, run{" "}
                <span className="font-mono">/reload</span> to re-register specialist tools.
              </p>
            </>
          )}
        </div>
      </div>
    );
  }

  // ---- List ----
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-3xl px-5 py-8">
        <div className="mb-6 flex items-center gap-3">
          <button onClick={() => setAppView("settings")} className="icon-btn" title="back to settings">
            <IconChevronLeft size={18} />
          </button>
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl border border-edge bg-surface text-accent">
            <IconUsers size={19} />
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-[26px] font-medium tracking-[-0.01em] text-ink">
              Specialists
            </h2>
            <p className="mt-0.5 text-[13px] text-muted">
              File-driven subagents. Each valid definition becomes one tool.
            </p>
          </div>
          <button
            onClick={startNew}
            className="ml-auto flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-accent px-3 text-[12.5px] font-semibold text-accent-ink"
          >
            <IconPlus size={14} />
            New
          </button>
        </div>

        <div className="mb-4 flex items-center gap-2 rounded-xl border border-edge bg-surface px-3 focus-within:border-accent/50">
          <IconSearch size={15} className="shrink-0 text-faint" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search specialists…"
            className="h-10 w-full bg-transparent text-[13px] text-ink outline-none placeholder:text-faint"
          />
        </div>

        {error && <div className="card mb-4 px-4 py-3 text-[12.5px] text-rose">{error}</div>}
        {!data && !error && <div className="px-1 py-6 text-[13px] text-faint">loading specialists…</div>}

        {data && (
          <div className="card divide-y divide-edge">
            {filtered.map((s) => (
              <button
                key={s.file}
                onClick={() => openSpecialist(s)}
                className="flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-surface2/50"
              >
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-[13.5px] font-semibold text-ink">{s.name}</span>
                    {!s.valid && (
                      <span className="rounded-full border border-rose/40 bg-rose/10 px-2 py-0.5 text-[10px] text-rose">
                        invalid
                      </span>
                    )}
                    {s.valid && s.model && (
                      <span className="rounded-full border border-edge bg-surface2 px-2 py-0.5 font-mono text-[10px] text-faint">
                        {s.model}
                      </span>
                    )}
                    {s.valid && s.thinking && (
                      <span className="rounded-full border border-edge bg-surface2 px-2 py-0.5 text-[10px] text-faint">
                        {s.thinking}
                      </span>
                    )}
                  </span>
                  <span className="mt-1 block text-[12px] leading-relaxed text-muted">
                    {s.description || s.error || "No description."}
                  </span>
                  <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-faint">
                    <span className="font-mono">{s.file}</span>
                    {s.valid && <span>{s.tools ? `${s.tools.length} tools` : "inherits tools"}</span>}
                    {s.valid && <span>{Math.round(s.outputMaxBytes / 1000)} KB cap</span>}
                  </span>
                </span>
                <IconChevronLeft size={15} className="mt-1 shrink-0 rotate-180 text-faint" />
              </button>
            ))}
            {filtered.length === 0 && (
              <div className="px-4 py-8 text-center text-[13px] text-faint">
                {q ? `no specialists match “${q}”` : "no specialist definitions yet"}
              </div>
            )}
          </div>
        )}

        {data && (
          <p className="mt-4 text-[11.5px] leading-relaxed text-faint">
            Definitions live in <span className="font-mono">{tildePath(data.dir)}</span>. New chats load
            them immediately; in an existing chat, run <span className="font-mono">/reload</span>.
          </p>
        )}
      </div>
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[10.5px] font-semibold uppercase tracking-[0.08em] text-faint">
        {label}
      </span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-faint">{hint}</span>}
    </label>
  );
}

function MetaRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:gap-4">
      <div className="w-28 shrink-0 pt-0.5 text-[10px] font-semibold uppercase tracking-[0.09em] text-faint">
        {label}
      </div>
      <div className="min-w-0 flex-1 text-[12.5px] leading-relaxed text-muted">{value}</div>
    </div>
  );
}