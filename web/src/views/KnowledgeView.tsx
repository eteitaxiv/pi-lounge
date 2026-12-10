import { useCallback, useEffect, useMemo, useState } from "react";
import type { KnowledgeFile, KnowledgeSearchHit, KnowledgeTree } from "../../../server/src/shared/protocol.ts";
import {
  deleteKnowledgeFile,
  fetchKnowledgeFile,
  fetchKnowledgeTree,
  moveKnowledgeFile,
  saveKnowledgeFile,
  searchKnowledge,
} from "../api.ts";
import { Markdown } from "../components/Markdown.tsx";
import {
  IconBook,
  IconChevronDown,
  IconChevronRight,
  IconEdit,
  IconEye,
  IconFile,
  IconPlus,
  IconSave,
  IconSearch,
  IconTrash,
  IconX,
} from "../components/icons.tsx";
import { useLounge } from "../store.ts";

const LIMIT = 1000;
const countWords = (t: string) => (t.trim().match(/\S+/g) ?? []).length;

type Mode = { kind: "empty" } | { kind: "read"; rel: string } | { kind: "edit"; rel: string; isNew: boolean };

export function KnowledgeView() {
  const [tree, setTree] = useState<KnowledgeTree | null>(null);
  const [mode, setMode] = useState<Mode>({ kind: "empty" });
  const [content, setContent] = useState("");
  const [original, setOriginal] = useState("");
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<KnowledgeSearchHit[] | null>(null);
  const [openCats, setOpenCats] = useState<Record<string, boolean>>({});
  const [mobileTree, setMobileTree] = useState(false);
  const [dialog, setDialog] = useState<null | { kind: "new" } | { kind: "move"; from: string } | { kind: "delete"; rel: string; isDir: boolean }>(null);
  const toast = useLounge((s) => s.toast);

  const refresh = useCallback(async () => {
    try {
      setTree(await fetchKnowledgeTree());
    } catch (e: any) {
      toast(e.message ?? "knowledge unavailable");
    }
  }, [toast]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const openFile = useCallback(
    async (rel: string) => {
      setMobileTree(false);
      setLoading(true);
      try {
        const f = await fetchKnowledgeFile(rel);
        setContent(f.content);
        setOriginal(f.content);
        setMode({ kind: "read", rel });
      } catch (e: any) {
        toast(e.message);
      } finally {
        setLoading(false);
      }
    },
    [toast],
  );

  useEffect(() => {
    if (!query.trim()) {
      setHits(null);
      return;
    }
    let cancelled = false;
    const t = setTimeout(() => {
      searchKnowledge(query)
        .then((r) => !cancelled && setHits(r.hits))
        .catch(() => !cancelled && setHits([]));
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query]);

  const grouped = useMemo(() => {
    const map = new Map<string, KnowledgeFile[]>();
    for (const f of tree?.files ?? []) {
      const cat = f.rel.includes("/") ? f.rel.split("/")[0] : "·";
      if (!map.has(cat)) map.set(cat, []);
      map.get(cat)!.push(f);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [tree]);

  const words = countWords(content);
  const over = words > LIMIT;
  const dirty = content !== original;

  const save = async () => {
    if (mode.kind !== "edit" || over || words === 0) return;
    try {
      const res = await saveKnowledgeFile(mode.rel, content);
      toast(`${res.created ? "Created" : "Saved"} ${res.rel} · ${res.words}/${LIMIT} words`);
      setOriginal(content);
      setMode({ kind: "read", rel: res.rel });
      await refresh();
    } catch (e: any) {
      toast(e.message);
    }
  };

  return (
    <div className="flex min-h-0 flex-1">
      {mobileTree && (
        <div className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm md:hidden" onClick={() => setMobileTree(false)} />
      )}
      {/* tree pane — static on desktop, slide-over on phones */}
      <div
        className={`flex w-[300px] max-w-[88vw] shrink-0 flex-col border-r border-edge bg-elevated max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-50 max-md:shadow-lift keyboard-sheet ${
          mobileTree ? "" : "max-md:hidden"
        }`}
      >
        <div className="safe-top md:hidden" />
        <div className="flex h-12 shrink-0 items-center gap-2 border-b border-edge px-3">
          <IconBook size={15} className="text-accent" />
          <span className="text-[13px] font-medium text-ink">Knowledge</span>
          {tree && (
            <span className="text-[11px] text-faint">
              {tree.totalFiles} files · {(tree.totalWords / 1000).toFixed(1)}k words
            </span>
          )}
          <button
            onClick={() => setDialog({ kind: "new" })}
            className="icon-btn ml-auto h-7 w-7"
            title="new file"
          >
            <IconPlus size={15} />
          </button>
          <button
            onClick={() => {
              setMobileTree(false);
              useLounge.getState().setAppView("chats");
            }}
            className="icon-btn h-7 w-7 md:hidden"
            title="close"
          >
            <IconX size={14} />
          </button>
        </div>
        <div className="px-3 py-2.5">
          <div className="flex items-center gap-2 rounded-xl border border-edge bg-surface px-2.5 focus-within:border-accent/50">
            <IconSearch size={13} className="shrink-0 text-faint" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search knowledge…"
              className="h-8 w-full bg-transparent text-[12.5px] text-ink outline-none placeholder:text-faint"
            />
            {query && (
              <button onClick={() => setQuery("")} className="text-faint hover:text-ink">
                <IconX size={12} />
              </button>
            )}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
          {hits ? (
            <div className="space-y-0.5">
              {hits.length === 0 && <div className="px-3 py-4 text-center text-[12px] text-faint">no matches</div>}
              {hits.map((h, i) => (
                <button
                  key={`${h.rel}-${h.line}-${i}`}
                  onClick={() => void openFile(h.rel)}
                  className="block w-full rounded-lg px-2.5 py-1.5 text-left hover:bg-surface2"
                >
                  <div className="truncate text-[12px] text-ink">{h.rel}</div>
                  <div className="truncate text-[11px] text-faint">
                    <span className="text-accent">L{h.line}</span> {h.text}
                  </div>
                </button>
              ))}
            </div>
          ) : (
            grouped.map(([cat, files]) => {
              const open = openCats[cat] ?? true;
              return (
                <div key={cat} className="mb-1">
                  <button
                    onClick={() => setOpenCats((o) => ({ ...o, [cat]: !open }))}
                    className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-semibold uppercase tracking-[0.07em] text-faint hover:text-muted"
                  >
                    {open ? <IconChevronDown size={12} /> : <IconChevronRight size={12} />}
                    {cat === "·" ? "root" : cat}
                    <span className="ml-auto font-normal normal-case tracking-normal">{files.length}</span>
                  </button>
                  {open &&
                    files.map((f) => {
                      const pct = Math.min(100, Math.round((f.words / LIMIT) * 100));
                      const active = (mode.kind === "read" || mode.kind === "edit") && mode.rel === f.rel;
                      return (
                        <button
                          key={f.rel}
                          onClick={() => void openFile(f.rel)}
                          className={`group block w-full rounded-lg px-2.5 py-1.5 text-left transition-colors ${
                            active ? "bg-surface3" : "hover:bg-surface2"
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <IconFile size={12} className="shrink-0 text-faint" />
                            <span className={`min-w-0 flex-1 truncate text-[12.5px] ${active ? "text-ink" : "text-muted"}`}>
                              {f.title ?? f.rel.split("/").pop()}
                            </span>
                            <span className={`shrink-0 text-[10px] tabular-nums ${f.words >= 900 ? "text-accent" : "text-faint"}`}>
                              {f.words}
                            </span>
                          </div>
                          <div className="ml-[20px] mt-1 h-[3px] overflow-hidden rounded-full bg-surface3">
                            <div
                              className={`h-full rounded-full ${f.words >= 950 ? "bg-rose" : f.words >= 800 ? "bg-accent" : "bg-sage/70"}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </button>
                      );
                    })}
                </div>
              );
            })
          )}
        </div>
        <div className="safe-bottom shrink-0 md:hidden" />
      </div>

      {/* content pane */}
      <div className="flex min-w-0 flex-1 flex-col">
        {mode.kind === "empty" && (
          <KnowledgeHome tree={tree} onNew={() => setDialog({ kind: "new" })} onBrowse={() => setMobileTree(true)} />
        )}

        {mode.kind !== "empty" && (
          <>
            <div className="flex h-12 shrink-0 items-center gap-2 border-b border-edge px-4">
              <button onClick={() => setMobileTree(true)} className="icon-btn h-8 w-8 md:hidden" title="browse files">
                <IconBook size={15} />
              </button>
              <span className="min-w-0 flex-1 truncate text-[12px] text-faint" title={mode.rel}>
                {mode.rel}
              </span>
              {mode.kind === "read" && (
                <>
                  <WordMeter words={countWords(content)} />
                  <button onClick={() => setMode({ kind: "edit", rel: mode.rel, isNew: false })} className="chip">
                    <IconEdit size={12} /> Edit
                  </button>
                  <button onClick={() => setDialog({ kind: "move", from: mode.rel })} className="chip">
                    Move
                  </button>
                  <button
                    onClick={() => setDialog({ kind: "delete", rel: mode.rel, isDir: false })}
                    className="icon-btn h-7 w-7 hover:!text-rose"
                    title="delete"
                  >
                    <IconTrash size={14} />
                  </button>
                </>
              )}
              {mode.kind === "edit" && (
                <>
                  <WordMeter words={words} />
                  <button onClick={() => setMode({ kind: "read", rel: mode.rel })} className="chip">
                    <IconEye size={12} /> Preview
                  </button>
                  <button
                    onClick={() => void save()}
                    disabled={over || words === 0 || !dirty}
                    className="flex h-[26px] items-center gap-1.5 rounded-full bg-accent px-3 text-[12px] font-semibold text-accent-ink disabled:opacity-30"
                  >
                    <IconSave size={12} /> Save
                  </button>
                </>
              )}
            </div>

            {loading ? (
              <div className="flex flex-1 items-center justify-center text-[13px] text-faint">loading…</div>
            ) : mode.kind === "read" ? (
              <div className="min-h-0 flex-1 overflow-y-auto">
                <div className="mx-auto max-w-3xl px-6 py-8">
                  <Markdown text={content} />
                </div>
              </div>
            ) : (
              <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-2">
                <textarea
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  spellCheck={false}
                  className="min-h-0 w-full resize-none border-r border-edge bg-codebg p-5 font-mono text-[12.5px] leading-relaxed text-ink outline-none"
                  placeholder={"# Title\n\nStart with a # heading — it becomes the title in the tree."}
                />
                <div className="min-h-0 overflow-y-auto max-lg:hidden">
                  <div className="px-6 py-6">
                    <div className="mb-3 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-faint">Live preview</div>
                    <Markdown text={content || "*Nothing yet.*"} />
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {dialog?.kind === "new" && (
        <PathDialog
          title="New knowledge file"
          label="Path"
          placeholder="category/topic.md"
          hint="Start with a # heading. Max 4 levels, 1000 words."
          onClose={() => setDialog(null)}
          onSubmit={(p) => {
            const rel = p.endsWith(".md") ? p : `${p}.md`;
            setContent("# ");
            setOriginal("");
            setMode({ kind: "edit", rel, isNew: true });
            setDialog(null);
          }}
        />
      )}
      {dialog?.kind === "move" && (
        <PathDialog
          title="Move / rename"
          label="New path"
          initial={dialog.from}
          onClose={() => setDialog(null)}
          onSubmit={async (to) => {
            try {
              const res = await moveKnowledgeFile(dialog.from, to);
              toast(`Moved to ${res.to}`);
              setDialog(null);
              setMode({ kind: "read", rel: res.to });
              await refresh();
            } catch (e: any) {
              toast(e.message);
            }
          }}
        />
      )}
      {dialog?.kind === "delete" && (
        <ConfirmDialog
          title="Delete knowledge file?"
          body={`${dialog.rel} will be removed from the knowledge base. This cannot be undone.`} confirmLabel="Delete"
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            try {
              await deleteKnowledgeFile(dialog.rel);
              toast(`Deleted ${dialog.rel}`);
              setDialog(null);
              setMode({ kind: "empty" });
              await refresh();
            } catch (e: any) {
              toast(e.message);
            }
          }}
        />
      )}
    </div>
  );
}

function WordMeter({ words }: { words: number }) {
  const pct = Math.min(100, Math.round((words / LIMIT) * 100));
  const tone = words > LIMIT ? "text-rose" : words >= 900 ? "text-accent" : "text-faint";
  return (
    <span className={`flex items-center gap-2 text-[11px] tabular-nums ${tone}`} title={`${words} / ${LIMIT} words`}>
      <span className="h-1 w-14 overflow-hidden rounded-full bg-surface3">
        <span
          className={`block h-full rounded-full ${words > LIMIT ? "bg-rose" : words >= 900 ? "bg-accent" : "bg-sage/70"}`}
          style={{ width: `${pct}%` }}
        />
      </span>
      {words}/{LIMIT}
    </span>
  );
}

function KnowledgeHome({ tree, onNew, onBrowse }: { tree: KnowledgeTree | null; onNew: () => void; onBrowse: () => void }) {
  return (
    <div className="flex-1 overflow-y-auto">
      <div className="flex min-h-full items-center justify-center p-5 sm:p-8">
        <div className="w-full max-w-lg text-center">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-edge bg-surface text-accent shadow-soft">
          <IconBook size={24} />
        </div>
        <h2 className="font-display text-[28px] font-medium tracking-[-0.01em] text-ink">The knowledge base</h2>
        <p className="mx-auto mt-2 max-w-md text-[13.5px] leading-relaxed text-muted">
          Your assistant's long-term memory — curated markdown, injected into every conversation. Edit here and the next
          turn in any chat sees it.
        </p>
        {tree && (
          <div className="mx-auto mt-6 grid max-w-sm grid-cols-3 gap-3">
            <Stat label="Files" value={String(tree.totalFiles)} />
            <Stat label="Words" value={`${(tree.totalWords / 1000).toFixed(1)}k`} />
            <Stat label="Per-file cap" value={String(tree.limit)} />
          </div>
        )}
        <div className="mt-7 flex flex-wrap items-center justify-center gap-2">
          <button
            onClick={onBrowse}
            className="inline-flex items-center gap-2 rounded-xl border border-edge bg-surface px-4 py-2.5 text-[13px] font-medium text-muted transition-colors hover:text-ink md:hidden"
          >
            <IconBook size={15} /> Browse files
          </button>
          <button
            onClick={onNew}
            className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-[13px] font-semibold text-accent-ink shadow-soft transition-all hover:brightness-105"
          >
            <IconPlus size={15} strokeWidth={2.2} /> New knowledge file
          </button>
        </div>
        <div className="mx-auto mt-8 max-w-md space-y-2 text-left text-[12px] leading-relaxed text-faint">
          <p>· One file per topic; start with a <span className="text-muted"># Title</span> heading.</p>
          <p>· Keep entries evergreen — update them when facts change.</p>
          <p>· Near the 1000-word cap? Split into a few dense sub-files.</p>
        </div>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-edge bg-surface px-3 py-3">
      <div className="text-[18px] font-semibold tabular-nums text-ink">{value}</div>
      <div className="mt-0.5 text-[10.5px] uppercase tracking-[0.07em] text-faint">{label}</div>
    </div>
  );
}

function PathDialog({
  title,
  label,
  placeholder,
  hint,
  initial = "",
  onClose,
  onSubmit,
}: {
  title: string;
  label: string;
  placeholder?: string;
  hint?: string;
  initial?: string;
  onClose: () => void;
  onSubmit: (path: string) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <div className="keyboard-dialog fixed inset-0 z-[70] flex items-center justify-center p-4" onMouseDown={onClose}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm fade-in" />
      <div
        className="pop-in relative w-full max-w-md rounded-2xl border border-edge bg-elevated p-5 shadow-lift"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="mb-4 text-[14.5px] font-semibold text-ink">{title}</div>
        <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-faint">{label}</label>
        <input
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && value.trim()) onSubmit(value.trim());
            if (e.key === "Escape") onClose();
          }}
          placeholder={placeholder}
          className="h-10 w-full rounded-xl border border-edge bg-surface px-3 text-[13px] text-ink outline-none focus:border-accent/50"
        />
        {hint && <div className="mt-2 text-[11.5px] text-faint">{hint}</div>}
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={onClose} className="rounded-xl px-4 py-2 text-[13px] text-muted hover:text-ink">
            Cancel
          </button>
          <button
            onClick={() => value.trim() && onSubmit(value.trim())}
            className="rounded-xl bg-accent px-4 py-2 text-[13px] font-semibold text-accent-ink"
          >
            OK
          </button>
        </div>
      </div>
    </div>
  );
}

function ConfirmDialog({
  title,
  body,
  confirmLabel,
  onClose,
  onConfirm,
}: {
  title: string;
  body: string;
  confirmLabel: string;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" onMouseDown={onClose}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm fade-in" />
      <div
        className="pop-in relative w-full max-w-md rounded-2xl border border-edge bg-elevated p-5 shadow-lift"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="text-[14.5px] font-semibold text-ink">{title}</div>
        <div className="mt-2 text-[13px] leading-relaxed text-muted">{body}</div>
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={onClose} className="rounded-xl px-4 py-2 text-[13px] text-muted hover:text-ink">
            Cancel
          </button>
          <button
            onClick={onConfirm}
            className="rounded-xl bg-rose px-4 py-2 text-[13px] font-semibold text-white"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}