import { useCallback, useEffect, useState } from "react";
import type { MemoryItem, MemoryStats, RecallHit } from "../../../server/src/shared/protocol.ts";
import { fetchMemoryStats, fetchRecentMemories, forgetMemory, recallMemories, sleepMemory } from "../api.ts";
import { ConfirmDialog } from "../components/Dialog.tsx";
import { IconDatabase, IconRefresh, IconSearch, IconTrash, IconX } from "../components/icons.tsx";
import { useLounge } from "../store.ts";
import { tildePath } from "../paths.ts";

const TIERS = ["all", "working", "episodic", "legacy"] as const;
type Tier = (typeof TIERS)[number];
type Mode = "recall" | "filter";

/** Mnemosyne browser — semantic recall, text filter, and forget. */
export function MemoryView() {
  const [stats, setStats] = useState<MemoryStats | null>(null);
  const [mode, setMode] = useState<Mode>("recall");
  const [query, setQuery] = useState("");
  const [tier, setTier] = useState<Tier>("all");
  const [items, setItems] = useState<MemoryItem[]>([]);
  const [hits, setHits] = useState<RecallHit[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [forgetTarget, setForgetTarget] = useState<{ id: string; preview: string } | null>(null);
  const [sleepOpen, setSleepOpen] = useState(false);
  const toast = useLounge((s) => s.toast);

  const loadStats = useCallback(() => {
    fetchMemoryStats()
      .then(setStats)
      .catch((e) => toast(e.message ?? "memory stats unavailable"));
  }, [toast]);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  const loadRecent = useCallback(
    async (reset: boolean) => {
      setLoading(true);
      try {
        const nextOffset = reset ? 0 : offset;
        const res = await fetchRecentMemories({
          limit: 50,
          offset: nextOffset,
          tier: tier === "all" ? undefined : tier,
          q: mode === "filter" ? query.trim() || undefined : undefined,
        });
        setItems((prev) => (reset ? res.items : [...prev, ...res.items]));
        setOffset(nextOffset + res.items.length);
        setHasMore(res.hasMore);
        setHits(null);
      } catch (e: any) {
        toast(e.message ?? "could not read memories");
      } finally {
        setLoading(false);
      }
    },
    [mode, offset, query, tier, toast],
  );

  useEffect(() => {
    void loadRecent(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tier]);

  const runRecall = async () => {
    const q = query.trim();
    if (!q) {
      void loadRecent(true);
      return;
    }
    setLoading(true);
    try {
      const res = await recallMemories(q, 20);
      setHits(res.results);
    } catch (e: any) {
      toast(e.message ?? "recall failed");
    } finally {
      setLoading(false);
    }
  };

  const onSubmit = () => {
    if (mode === "recall") void runRecall();
    else void loadRecent(true);
  };

  const doForget = async (id: string) => {
    try {
      await forgetMemory(id);
      setItems((prev) => prev.filter((m) => m.id !== id));
      setHits((prev) => (prev ? prev.filter((h) => h.id !== id) : prev));
      toast("Memory forgotten");
      loadStats();
    } catch (e: any) {
      toast(e.message ?? "forget failed");
    }
  };

  const toggleExpanded = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-3xl px-5 py-8">
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl border border-edge bg-surface text-accent">
            <IconDatabase size={19} />
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-[26px] font-medium tracking-[-0.01em] text-ink">Memory</h2>
            <p className="mt-0.5 text-[13px] text-muted">What Mnemosyne keeps — recall it, search it, or let it go.</p>
          </div>
          <div className="ml-auto flex items-center gap-1.5">
            <button onClick={() => setSleepOpen(true)} className="chip" title="consolidate working memories">
              Sleep
            </button>
            <button
              onClick={() => {
                loadStats();
                void loadRecent(true);
              }}
              className="icon-btn"
              title="refresh"
            >
              <IconRefresh size={15} />
            </button>
          </div>
        </div>

        {stats && (
          <div className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <StatCard label="Working" value={stats.working} active={tier === "working"} onClick={() => setTier("working")} />
            <StatCard label="Episodic" value={stats.episodic} active={tier === "episodic"} onClick={() => setTier("episodic")} />
            <StatCard label="Legacy" value={stats.legacy} active={tier === "legacy"} onClick={() => setTier("legacy")} />
            <StatCard label="Triples" value={stats.triples} />
          </div>
        )}

        <div className="mb-4 space-y-2">
          <div className="flex items-center gap-2">
            <div className="flex rounded-xl border border-edge bg-surface p-0.5">
              {( ["recall", "filter"] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => {
                    setMode(m);
                    setHits(null);
                  }}
                  className={`rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors ${
                    mode === m ? "bg-surface3 text-ink" : "text-faint hover:text-muted"
                  }`}
                >
                  {m === "recall" ? "Recall" : "Filter"}
                </button>
              ))}
            </div>
            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-edge bg-surface px-3 focus-within:border-accent/50">
              <IconSearch size={14} className="shrink-0 text-faint" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") onSubmit();
                }}
                placeholder={mode === "recall" ? "Ask your memory…" : "Filter text…"}
                className="h-9 w-full bg-transparent text-[13px] text-ink outline-none placeholder:text-faint"
              />
              {query && (
                <button
                  onClick={() => {
                    setQuery("");
                    if (mode === "filter") void loadRecent(true);
                    else setHits(null);
                  }}
                  className="text-faint hover:text-ink"
                >
                  <IconX size={13} />
                </button>
              )}
            </div>
            <button
              onClick={onSubmit}
              className="h-9 shrink-0 rounded-xl bg-accent px-3.5 text-[12.5px] font-semibold text-accent-ink"
            >
              {mode === "recall" ? "Recall" : "Filter"}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {TIERS.map((t) => (
              <button
                key={t}
                onClick={() => setTier(t)}
                className={`rounded-full border px-2.5 py-1 text-[11px] capitalize transition-colors ${
                  tier === t ? "border-accent/50 bg-accent-soft text-accent" : "border-edge text-faint hover:text-muted"
                }`}
              >
                {t}
              </button>
            ))}
            {stats && <span className="ml-auto truncate text-[10.5px] text-faint" title={stats.dbPath}>{tildePath(stats.dbPath)}</span>}
          </div>
        </div>

        {loading && <div className="py-8 text-center text-[12.5px] text-faint">reading memory…</div>}

        {!loading && hits && (
          <div className="space-y-2">
            {hits.length === 0 && <div className="py-8 text-center text-[12.5px] text-faint">no memories match</div>}
            {hits.map((h, i) => (
              <MemoryCard
                key={h.id ?? i}
                id={h.id ?? String(i)}
                content={h.content ?? ""}
                source={h.source ?? null}
                timestamp={h.timestamp ?? null}
                importance={h.importance ?? null}
                scope={h.scope ?? null}
                tier={h.tier ?? "working"}
                score={h.score}
                expanded={expanded.has(h.id ?? String(i))}
                onToggle={() => toggleExpanded(h.id ?? String(i))}
                onForget={h.id ? () => setForgetTarget({ id: h.id!, preview: (h.content ?? "").slice(0, 120) }) : undefined}
              />
            ))}
          </div>
        )}

        {!loading && !hits && (
          <div className="space-y-2">
            {items.length === 0 && <div className="py-8 text-center text-[12.5px] text-faint">no memories here</div>}
            {items.map((m) => (
              <MemoryCard
                key={`${m.tier}-${m.id}`}
                id={m.id}
                content={m.content}
                source={m.source}
                timestamp={m.timestamp}
                importance={m.importance}
                scope={m.scope}
                tier={m.tier}
                recallCount={m.recallCount}
                expanded={expanded.has(m.id)}
                onToggle={() => toggleExpanded(m.id)}
                onForget={() => setForgetTarget({ id: m.id, preview: m.content.slice(0, 120) })}
              />
            ))}
            {hasMore && (
              <button
                onClick={() => void loadRecent(false)}
                className="mt-2 w-full rounded-xl border border-edge bg-surface py-2.5 text-[12.5px] text-muted transition-colors hover:text-ink"
              >
                Load more
              </button>
            )}
          </div>
        )}
      </div>

      {forgetTarget && (
        <ConfirmDialog
          title="Forget this memory?"
          body={`"${forgetTarget.preview}${forgetTarget.preview.length >= 120 ? "…" : ""}" will be permanently removed from Mnemosyne.`} confirmLabel="Forget"
          onClose={() => setForgetTarget(null)}
          onConfirm={() => {
            void doForget(forgetTarget.id);
            setForgetTarget(null);
          }}
        />
      )}
      {sleepOpen && (
        <ConfirmDialog
          title="Run memory consolidation?"
          body="Mnemosyne will compress working memories into long-term summaries. This can take a few minutes."
          confirmLabel="Run sleep"
          onClose={() => setSleepOpen(false)}
          onConfirm={() => {
            setSleepOpen(false);
            toast("Consolidating memories…");
            sleepMemory()
              .then(() => {
                toast("Memory consolidation complete");
                loadStats();
                void loadRecent(true);
              })
              .catch((e) => toast(e.message ?? "sleep failed"));
          }}
        />
      )}
    </div>
  );
}

function StatCard({ label, value, active, onClick }: { label: string; value: number; active?: boolean; onClick?: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`rounded-2xl border px-3 py-2.5 text-left transition-colors ${
        active ? "border-accent/50 bg-accent-soft" : "border-edge bg-surface hover:border-edge-strong"
      }`}
    >
      <div className="text-[18px] font-semibold tabular-nums text-ink">{value}</div>
      <div className="mt-0.5 text-[10px] uppercase tracking-[0.07em] text-faint">{label}</div>
    </button>
  );
}

function MemoryCard({
  id,
  content,
  source,
  timestamp,
  importance,
  scope,
  tier,
  score,
  recallCount,
  expanded,
  onToggle,
  onForget,
}: {
  id: string;
  content: string;
  source: string | null;
  timestamp: string | null;
  importance: number | null;
  scope: string | null;
  tier: string;
  score?: number;
  recallCount?: number;
  expanded: boolean;
  onToggle: () => void;
  onForget?: () => void;
}) {
  const long = content.length > 320;
  const shown = expanded || !long ? content : content.slice(0, 320) + "…";
  return (
    <div className="card p-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="whitespace-pre-wrap text-[13px] leading-relaxed text-ink">{shown}</div>
          {long && (
            <button onClick={onToggle} className="mt-1 text-[11px] text-accent hover:underline">
              {expanded ? "show less" : "show more"}
            </button>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10.5px] text-faint">
            <span
              className={`rounded-full border px-1.5 py-0.5 font-medium capitalize ${
                tier === "working"
                  ? "border-accent/30 text-accent"
                  : tier === "episodic"
                    ? "border-sage/30 text-sage"
                    : "border-edge text-faint"
              }`}
            >
              {tier}
            </span>
            {typeof score === "number" && <span className="tabular-nums">score {score.toFixed(3)}</span>}
            {source && <span>{source}</span>}
            {timestamp && <span>{formatDate(timestamp)}</span>}
            {typeof importance === "number" && <span>importance {importance.toFixed(2)}</span>}
            {scope && <span>{scope}</span>}
            {typeof recallCount === "number" && recallCount > 0 && <span>recalled {recallCount}×</span>}
          </div>
        </div>
        <div className="flex shrink-0 flex-col gap-1">
          <button
            onClick={() => {
              void navigator.clipboard.writeText(content);
              useLounge.getState().toast("Copied");
            }}
            className="icon-btn h-7 w-7"
            title="copy"
          >
            <IconCopySmall />
          </button>
          {onForget && (
            <button onClick={onForget} className="icon-btn h-7 w-7 hover:!text-rose" title="forget">
              <IconTrash size={13} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function IconCopySmall() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="9" y="9" width="12" height="12" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

function formatDate(ts: string): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts.slice(0, 10);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}