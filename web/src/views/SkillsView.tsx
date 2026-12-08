import { useEffect, useMemo, useState } from "react";
import type { SkillDocument, SkillFrontmatterEntry, SkillInfo } from "../../../server/src/shared/protocol.ts";
import { fetchSkillContent, fetchSkills, setSkillDisabled } from "../api.ts";
import { useLounge } from "../store.ts";
import { tildePath } from "../paths.ts";
import { Markdown } from "../components/Markdown.tsx";
import { IconChevronLeft, IconSearch, IconSparkles } from "../components/icons.tsx";

const GROUP_ORDER = ["User", "Project", "Packages"];

function groupOf(s: SkillInfo): string {
  if (s.scope === "project") return "Project";
  if (s.source.startsWith("npm:") || s.source.startsWith("git:") || s.source.startsWith("github:")) return "Packages";
  return "User";
}

function labelFor(key: string): string {
  return key.replace(/[-_]+/g, " ");
}

/** Render one frontmatter value: tag chips, trigger lists, maps, scalars. */
function MetaValue({ entry }: { entry: SkillFrontmatterEntry }) {
  const { key, value } = entry;
  if (Array.isArray(value)) {
    if (key === "tags") {
      return (
        <div className="flex flex-wrap gap-1.5">
          {value.map((tag) => (
            <span
              key={tag}
              className="rounded-full border border-edge bg-surface2 px-2 py-0.5 font-mono text-[10.5px] text-muted"
            >
              {tag}
            </span>
          ))}
        </div>
      );
    }
    return (
      <ul className="space-y-1">
        {value.map((item, i) => (
          <li key={i} className="flex gap-2 text-[12.5px] leading-relaxed text-muted">
            <span className="mt-[0.6em] h-1 w-1 shrink-0 rounded-full bg-accent/70" />
            <span className="min-w-0">{item}</span>
          </li>
        ))}
      </ul>
    );
  }
  if (typeof value === "object") {
    return (
      <div className="space-y-1">
        {Object.entries(value).map(([k, v]) => (
          <div key={k} className="flex flex-wrap gap-x-2 text-[12.5px] leading-relaxed">
            <span className="text-faint">{labelFor(k)}</span>
            <span className="min-w-0 text-muted">{v}</span>
          </div>
        ))}
      </div>
    );
  }
  if (key === "disable-model-invocation" && value.toLowerCase() === "true") {
    return (
      <span className="rounded-full border border-edge bg-surface2 px-2 py-0.5 text-[10.5px] text-faint">
        manual only
      </span>
    );
  }
  return <span className="text-[12.5px] leading-relaxed text-muted">{value}</span>;
}

/** Settings → Skills: see what pi can load and control automatic invocation. */
export function SkillsView() {
  const { setAppView, toast, defaultWorkspace, activeChatId, views } = useLounge();
  const cwd = (activeChatId ? views[activeChatId]?.cwd : null) || defaultWorkspace || undefined;
  const [skills, setSkills] = useState<SkillInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [selected, setSelected] = useState<SkillInfo | null>(null);
  const [doc, setDoc] = useState<SkillDocument | null>(null);
  const [contentError, setContentError] = useState<string | null>(null);

  const openSkill = (skill: SkillInfo) => {
    setSelected(skill);
    setDoc(null);
    setContentError(null);
    fetchSkillContent(skill.filePath, cwd)
      .then(setDoc)
      .catch((e) => setContentError(e?.message ?? "could not read this skill"));
  };

  const load = () => {
    setError(null);
    fetchSkills(cwd)
      .then(setSkills)
      .catch((e) => setError(e?.message ?? "could not load skills"));
  };

  useEffect(() => {
    setSelected(null);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cwd]);

  const setEnabled = async (skill: SkillInfo, enabled: boolean) => {
    const previous = skills;
    setBusy(skill.filePath);
    setSkills(
      (skills ?? []).map((s) =>
        s.filePath === skill.filePath ? { ...s, disableModelInvocation: !enabled } : s,
      ),
    );
    try {
      const next = await setSkillDisabled(skill.filePath, !enabled, cwd);
      setSkills(next);
    } catch (e: any) {
      setSkills(previous);
      toast(e?.message ?? "could not update skill");
    } finally {
      setBusy(null);
    }
  };

  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const filtered = (skills ?? []).filter(
      (s) =>
        !needle ||
        s.name.toLowerCase().includes(needle) ||
        s.description.toLowerCase().includes(needle) ||
        s.filePath.toLowerCase().includes(needle),
    );
    const map = new Map<string, SkillInfo[]>();
    for (const s of filtered) {
      const g = groupOf(s);
      if (!map.has(g)) map.set(g, []);
      map.get(g)!.push(s);
    }
    return [...map.entries()].sort((a, b) => GROUP_ORDER.indexOf(a[0]) - GROUP_ORDER.indexOf(b[0]));
  }, [skills, q]);

  const metaEntries = (doc?.frontmatter ?? []).filter((e) => {
    if (e.key === "name" || e.key === "description") return false;
    if (e.key === "disable-model-invocation" && String(e.value).toLowerCase() === "false") return false;
    if (typeof e.value === "string" && !e.value.trim()) return false;
    if (Array.isArray(e.value) && e.value.length === 0) return false;
    return true;
  });

  if (selected) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl px-5 py-8">
          <div className="mb-5 flex items-center gap-3">
            <button onClick={() => setSelected(null)} className="icon-btn" title="back to skills">
              <IconChevronLeft size={18} />
            </button>
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl border border-edge bg-surface text-accent">
              <IconSparkles size={19} />
            </span>
            <div className="min-w-0">
              <h2 className="font-display text-[26px] font-medium tracking-[-0.01em] text-ink">{selected.name}</h2>
              <p className="mt-0.5 truncate text-[12px] text-faint" title={selected.filePath}>
                {tildePath(selected.filePath)}
              </p>
            </div>
            <span className="ml-auto shrink-0 rounded-full border border-edge bg-surface2 px-2.5 py-1 text-[10.5px] text-faint">
              read-only
            </span>
          </div>

          {selected.description && <p className="mb-4 text-[13px] leading-relaxed text-muted">{selected.description}</p>}
          {contentError && <div className="card mb-4 px-4 py-3 text-[12.5px] text-rose">{contentError}</div>}
          {!doc && !contentError && <div className="px-1 py-6 text-[13px] text-faint">loading skill…</div>}
          {doc && metaEntries.length > 0 && (
            <div className="card mb-4 divide-y divide-edge">
              {metaEntries.map((entry) => (
                <div key={entry.key} className="flex flex-col gap-1.5 px-4 py-3 sm:flex-row sm:gap-4">
                  <div className="w-28 shrink-0 pt-0.5 text-[10px] font-semibold uppercase tracking-[0.09em] text-faint">
                    {labelFor(entry.key)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <MetaValue entry={entry} />
                  </div>
                </div>
              ))}
            </div>
          )}
          {doc && doc.body.trim() && (
            <div className="card p-5">
              <Markdown text={doc.body} />
            </div>
          )}
          <p className="mt-4 text-[11.5px] leading-relaxed text-faint">
            Read-only view of <span className="font-mono">SKILL.md</span>. Ask pi to change it.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-3xl px-5 py-8">
        <div className="mb-6 flex items-center gap-3">
          <button onClick={() => setAppView("settings")} className="icon-btn" title="back to settings">
            <IconChevronLeft size={18} />
          </button>
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl border border-edge bg-surface text-accent">
            <IconSparkles size={19} />
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-[26px] font-medium tracking-[-0.01em] text-ink">Skills</h2>
            <p className="mt-0.5 text-[13px] text-muted">
              What pi can load on its own. Turn one off to keep it manual-only via <span className="font-mono text-[12px]">/skill:name</span>.
            </p>
          </div>
        </div>

        <div className="mb-4 flex items-center gap-2 rounded-xl border border-edge bg-surface px-3 focus-within:border-accent/50">
          <IconSearch size={15} className="shrink-0 text-faint" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search skills…"
            className="h-10 w-full bg-transparent text-[13px] text-ink outline-none placeholder:text-faint"
          />
        </div>

        {error && <div className="card mb-4 px-4 py-3 text-[12.5px] text-rose">{error}</div>}
        {!skills && !error && <div className="px-1 py-6 text-[13px] text-faint">loading skills…</div>}

        <div className="space-y-5">
          {groups.map(([label, items]) => (
            <section key={label}>
              <div className="mb-2 flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-[0.09em] text-faint">
                {label}
                <span className="rounded-full border border-edge px-1.5 py-0.5 text-[9.5px] tabular-nums text-faint">
                  {items.filter((s) => !s.disableModelInvocation).length}/{items.length}
                </span>
              </div>
              <div className="card divide-y divide-edge">
                {items.map((s) => {
                  const enabled = !s.disableModelInvocation;
                  return (
                    <div key={s.filePath} className="flex items-start gap-3 px-4 py-3.5">
                      <button onClick={() => openSkill(s)} className="min-w-0 flex-1 rounded-lg text-left" title="Read SKILL.md">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13.5px] font-semibold text-ink">{s.name}</span>
                          {!enabled && (
                            <span className="rounded-full border border-edge bg-surface2 px-2 py-0.5 text-[10px] text-faint">
                              manual only
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-[12px] leading-relaxed text-muted">{s.description}</p>
                        <div className="mt-1.5 truncate font-mono text-[10.5px] text-faint" title={s.filePath}>
                          {tildePath(s.filePath)}
                        </div>
                      </button>
                      <button
                        onClick={() => void setEnabled(s, !enabled)}
                        disabled={busy === s.filePath}
                        className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
                          enabled ? "bg-accent" : "bg-surface3"
                        }`}
                        role="switch"
                        aria-checked={enabled}
                        title={enabled ? "Model can load this skill automatically" : "Manual /skill:name only"}
                      >
                        <span
                          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
                            enabled ? "left-[22px]" : "left-0.5"
                          }`}
                        />
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
          {skills && groups.length === 0 && (
            <div className="px-1 py-6 text-center text-[13px] text-faint">no skills match “{q}”</div>
          )}
        </div>

        <p className="mt-6 text-[11.5px] leading-relaxed text-faint">
          Changes are written to each skill's <span className="font-mono">SKILL.md</span>. New chats pick them up
          immediately; in an existing chat, run <span className="font-mono">/reload</span>.
        </p>
      </div>
    </div>
  );
}