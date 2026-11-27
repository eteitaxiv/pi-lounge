import { readdir, readFile, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";
import type { SessionSummary } from "../shared/protocol.ts";
import { branchToMessages, parseSession, sessionTitle } from "./parse.ts";

interface CacheEntry {
  mtime: number;
  summary: SessionSummary;
}

export class SessionScanner {
  private cache = new Map<string, CacheEntry>();
  private root: string;

  constructor(root?: string) {
    this.root = root ?? join(homedir(), ".pi/agent/sessions");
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

  /** Full message list for one session file (used by the read-only view). */
  async read(file: string): Promise<{ summary: SessionSummary; messages: ReturnType<typeof branchToMessages> } | null> {
    const summary = await this.summarize(file);
    if (!summary) return null;
    const text = await readFile(file, "utf-8").catch(() => null);
    if (text === null) return null;
    const parsed = parseSession(text);
    return { summary, messages: branchToMessages(parsed.branch) };
  }

  /** Delete a session file (guarded by routes to stay inside the store). */
  async delete(file: string): Promise<boolean> {
    const st = await stat(file).catch(() => null);
    if (!st?.isFile()) return false;
    await rm(file, { force: true });
    this.cache.delete(file);
    return true;
  }
}
