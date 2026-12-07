/**
 * Mnemosyne browser backend.
 *
 * Reads the SQLite store directly (read-only) for stats and recent/browse —
 * the CLI has no list command and its export is 28MB. Semantic recall and
 * deletes go through the `mnemosyne` CLI so its indexes/authorization stay
 * authoritative.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { MemoryItem, MemoryStats, RecallHit } from "../shared/protocol.ts";

const execFileAsync = promisify(execFile);

let DatabaseSyncCtor: any = null;

function dbPath(): string {
  const primary = join(process.env.MNEMOSYNE_DATA_DIR || join(homedir(), ".mnemosyne", "data"), "mnemosyne.db");
  if (existsSync(primary)) return primary;
  const fallback = join(homedir(), ".hermes", "mnemosyne", "data", "mnemosyne.db");
  return existsSync(fallback) ? fallback : primary;
}

async function openDb(): Promise<any> {
  if (!DatabaseSyncCtor) {
    try {
      ({ DatabaseSync: DatabaseSyncCtor } = await import("node:sqlite"));
    } catch {
      throw new Error("The memory browser needs Node's built-in sqlite (Node 22.13+ / 24+). Upgrade Node or use the mnemosyne CLI.");
    }
  }
  return new DatabaseSyncCtor(dbPath(), { readOnly: true });
}

const UNION = `
  SELECT id, content, source, timestamp, importance, scope, 'working' AS tier,
         recall_count AS recallCount, last_recalled AS lastRecalled,
         memory_type AS memoryType, veracity, pinned
  FROM working_memory
  UNION ALL
  SELECT id, content, source, timestamp, importance, scope, 'episodic' AS tier,
         recall_count AS recallCount, last_recalled AS lastRecalled,
         memory_type AS memoryType, veracity, 0 AS pinned
  FROM episodic_memory
  UNION ALL
  SELECT id, content, source, timestamp, importance, NULL AS scope, 'legacy' AS tier,
         0 AS recallCount, NULL AS lastRecalled, NULL AS memoryType, NULL AS veracity, 0 AS pinned
  FROM memories
`;

export async function memoryStats(): Promise<MemoryStats> {
  const db = await openDb();
  try {
    const count = (table: string) => {
      try {
        return (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as any).n as number;
      } catch {
        return 0;
      }
    };
    return {
      working: count("working_memory"),
      episodic: count("episodic_memory"),
      legacy: count("memories"),
      triples: count("triples"),
      dbPath: dbPath(),
    };
  } finally {
    db.close();
  }
}

export async function recentMemories(opts: {
  limit?: number;
  offset?: number;
  tier?: string;
  q?: string;
}): Promise<{ items: MemoryItem[]; hasMore: boolean }> {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  const offset = Math.max(opts.offset ?? 0, 0);
  const where: string[] = [];
  const params: any[] = [];
  if (opts.tier && opts.tier !== "all") {
    where.push("tier = ?");
    params.push(opts.tier);
  }
  if (opts.q?.trim()) {
    where.push("(content LIKE ? OR source LIKE ?)");
    const like = `%${opts.q.trim()}%`;
    params.push(like, like);
  }
  const sql = `SELECT * FROM (${UNION}) ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY timestamp DESC LIMIT ? OFFSET ?`;
  const db = await openDb();
  try {
    const rows = db.prepare(sql).all(...params, limit, offset) as any[];
    const items: MemoryItem[] = rows.map((r) => ({
      id: String(r.id),
      content: String(r.content ?? ""),
      source: r.source ?? null,
      timestamp: r.timestamp ?? null,
      importance: typeof r.importance === "number" ? r.importance : null,
      scope: r.scope ?? null,
      tier: r.tier,
      recallCount: Number(r.recallCount ?? 0),
      lastRecalled: r.lastRecalled ?? null,
      memoryType: r.memoryType ?? null,
      veracity: r.veracity ?? null,
      pinned: !!r.pinned,
    }));
    return { items, hasMore: rows.length === limit };
  } finally {
    db.close();
  }
}

function cliPath(): string {
  return process.env.MNEMOSYNE_CLI?.trim() || "mnemosyne";
}

async function runCli(args: string[], timeout = 120_000): Promise<string> {
  const { stdout } = await execFileAsync(cliPath(), args, {
    encoding: "utf8",
    timeout,
    maxBuffer: 32 * 1024 * 1024,
    env: {
      ...process.env,
      MNEMOSYNE_RECALL_CONTENT_CAP: process.env.MNEMOSYNE_RECALL_CONTENT_CAP ?? "10000",
    },
  });
  return stdout.trim();
}

export async function recallMemories(query: string, topK = 10): Promise<{ query: string; results: RecallHit[] }> {
  const q = query.trim();
  if (!q) return { query: q, results: [] };
  const out = await runCli(["recall", q, String(Math.min(Math.max(topK, 1), 50)), "--json"]);
  try {
    const parsed = JSON.parse(out);
    return { query: parsed.query ?? q, results: Array.isArray(parsed.results) ? parsed.results : [] };
  } catch {
    throw new Error("Could not parse mnemosyne recall output.");
  }
}

export async function forgetMemory(id: string): Promise<void> {
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error("Invalid memory id.");
  await runCli(["delete", id]);
}

export async function sleepMemory(): Promise<string> {
  return runCli(["sleep"], 600_000);
}