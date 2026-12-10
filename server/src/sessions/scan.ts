import { readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { homedir } from "node:os";
import type { SearchHit, SessionSummary } from "../shared/protocol.ts";
import { branchToMessages, parseSession, sessionTitle } from "./parse.ts";
import type { ReferenceSource } from "./reference.ts";

interface CacheEntry {
  mtime: number;
  summary: SessionSummary;
}

interface TextCacheEntry {
  mtime: number;
  title: string | null;
  cwd: string;
  messages: Array<{ role: "user" | "assistant"; text: string }>;
}

export class SessionScanner {
  private cache = new Map<string, CacheEntry>();
  private textCache = new Map<string, TextCacheEntry>();
  private root: string;

  constructor(root?: string) {
    const agentDir = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");
    this.root = root ?? join(agentDir, "sessions");
  }

  get rootDir(): string {
    return this.root;
  }

  invalidate(file: string): void {
    this.cache.delete(file);
    this.textCache.delete(file);
  }

  /** Append a session_info entry — pi's own rename mechanism. */
  async rename(file: string, name: string): Promise<boolean> {
    const st = await stat(file).catch(() => null);
    if (!st?.isFile()) return false;
    const text = await readFile(file, "utf-8");
    let lastId: string | null = null;
    const lines = text.split("\n").filter((l) => l.trim());
    for (let i = lines.length - 1; i >= 0; i--) {
      try {
        const e = JSON.parse(lines[i]);
        if (e.id) {
          lastId = e.id;
          break;
        }
      } catch {
        /* skip */
      }
    }
    const entry = {
      type: "session_info",
      id: randomUUID().slice(0, 8),
      parentId: lastId,
      timestamp: new Date().toISOString(),
      name,
    };
    const sep = text.endsWith("\n") || text.length === 0 ? "" : "\n";
    await writeFile(file, text + sep + JSON.stringify(entry) + "\n");
    this.invalidate(file);
    return true;
  }

  /** All sessions across all workspaces, newest first. */
  async list(): Promise<SessionSummary[]> {
    const out: SessionSummary[] = [];
    let dirs: string[] = [];
    try {
      dirs = await readdir(this.root, { withFileTypes: true });
    } catch {
      return [];
    }
    for (const d of dirs) {
      if (!d.isDirectory()) continue;
      let files: string[] = [];
      try {
        files = await readdir(join(this.root, d.name));
      } catch {
        continue;
      }
      for (const f of files) {
        if (!f.endsWith(".jsonl")) continue;
        const file = join(this.root, d.name, f);
        const s = await this.summarize(file);
        if (s) out.push(s);
      }
    }
    out.sort((a, b) => b.mtime - a.mtime);
    return out;
  }

  private async summarize(file: string): Promise<SessionSummary | null> {
    const st = await stat(file).catch(() => null);
    if (!st?.isFile()) return null;
    const cached = this.cache.get(file);
    if (cached && cached.mtime === st.mtimeMs) return cached.summary;
    // Read + parse (local disk, single user — fine; cache makes it once per change).
    const text = await readFile(file, "utf-8").catch(() => null);
    if (text === null) return null;
    const parsed = parseSession(text);
    const messages = branchToMessages(parsed.branch);
    const summary: SessionSummary = {
      id: parsed.header?.id ?? file,
      file,
      cwd: parsed.header?.cwd ?? "",
      timestamp: parsed.header?.timestamp ? Date.parse(parsed.header.timestamp) : st.mtimeMs,
      mtime: st.mtimeMs,
      size: st.size,
      title: sessionTitle(parsed),
      messageCount: messages.length,
    };
    this.cache.set(file, { mtime: st.mtimeMs, summary });
    return summary;
  }

  /**
   * Full-text search across every session (titles + user/assistant text).
   * Cached per file by mtime; thousands of local JSONL files are fine.
   */
  async search(query: string, limit = 50): Promise<SearchHit[]> {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const sessions = await this.list();
    const hits: SearchHit[] = [];
    for (const s of sessions) {
      if (hits.length >= limit) break;
      const entry = await this.textEntry(s);
      if (!entry) continue;
      const titleHit = entry.title?.toLowerCase().includes(q);
      if (titleHit) {
        hits.push({
          file: s.file,
          cwd: s.cwd,
          title: s.title,
          mtime: s.mtime,
          role: "title",
          snippet: entry.title ?? "",
        });
        if (hits.length >= limit) break;
      }
      for (const m of entry.messages) {
        const idx = m.text.toLowerCase().indexOf(q);
        if (idx === -1) continue;
        hits.push({
          file: s.file,
          cwd: s.cwd,
          title: s.title,
          mtime: s.mtime,
          role: m.role,
          snippet: makeSnippet(m.text, idx, q.length),
        });
        if (hits.length >= limit) break;
      }
    }
    return hits;
  }

  private async textEntry(s: SessionSummary): Promise<TextCacheEntry | null> {
    const cached = this.textCache.get(s.file);
    if (cached && cached.mtime === s.mtime) return cached;
    const text = await readFile(s.file, "utf-8").catch(() => null);
    if (text === null) return null;
    const parsed = parseSession(text);
    const messages: TextCacheEntry["messages"] = [];
    for (const m of branchToMessages(parsed.branch)) {
      if (m.kind === "user" && m.text.trim()) messages.push({ role: "user", text: m.text });
      else if (m.kind === "assistant") {
        const t = m.blocks
          .filter((b) => b.type === "text")
          .map((b) => (b as any).text)
          .join("\n")
          .trim();
        if (t) messages.push({ role: "assistant", text: t });
      }
    }
    const entry: TextCacheEntry = { mtime: s.mtime, title: s.title, cwd: s.cwd, messages };
    this.textCache.set(s.file, entry);
    return entry;
  }

  /** Full message list for one session file (used by the read-only view). */
  async read(file: string): Promise<{ summary: SessionSummary; messages: ReturnType<typeof branchToMessages> } | null> {
    const summary = await this.summarize(file);
    if (!summary) return null;
    const text = await readFile(file, "utf-8").catch(() => null);
    if (text === null) return null;
    const parsed = parseSession(text);
    return { summary, messages: branchToMessages(parsed.branch) };
  }

  /** Look a session up by its header id (chat references only ever name known files). */
  async byId(id: string): Promise<SessionSummary | null> {
    return (await this.list()).find((s) => s.id === id) ?? null;
  }

  /** Everything a prompt needs to quote a session: active branch, title, path, mtime. */
  async reference(file: string): Promise<ReferenceSource | null> {
    const summary = await this.summarize(file);
    if (!summary) return null;
    const text = await readFile(file, "utf-8").catch(() => null);
    if (text === null) return null;
    return {
      id: summary.id,
      path: file,
      title: summary.title,
      cwd: summary.cwd || null,
      modified: new Date(summary.mtime).toISOString(),
      entries: parseSession(text).branch,
    };
  }

  /** Delete a session file (guarded by routes to stay inside the store). */
  async delete(file: string): Promise<boolean> {
    const st = await stat(file).catch(() => null);
    if (!st?.isFile()) return false;
    await rm(file, { force: true });
    this.cache.delete(file);
    this.textCache.delete(file);
    return true;
  }
}

function makeSnippet(text: string, idx: number, len: number): string {
  const flat = text.replace(/\s+/g, " ");
  const start = Math.max(0, idx - 70);
  const end = Math.min(flat.length, idx + len + 90);
  return (start > 0 ? "…" : "") + flat.slice(start, end).trim() + (end < flat.length ? "…" : "");
}
