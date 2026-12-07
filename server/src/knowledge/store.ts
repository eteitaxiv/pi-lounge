/**
 * Knowledge Studio storage — mirrors pi-knowledge's invariants so the
 * Studio and the agent tools can never disagree:
 *   - markdown under ~/.agents/knowledge, ≤4 levels deep
 *   - relative paths only, per-segment whitelist, .md enforced
 *   - hard 1000-word cap on every write path
 * Plain files are the truth; pi-knowledge re-injects the tree next turn.
 */
import { mkdir, readFile, writeFile, readdir, rename, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { homedir } from "node:os";
import type { KnowledgeFile, KnowledgeSearchHit, KnowledgeTree } from "../shared/protocol.ts";

export const WORD_LIMIT = 1000;
export const WORD_WARN = 900;
export const MAX_DEPTH = 4;

export class KnowledgeError extends Error {}

export function defaultRoot(): string {
  return process.env.KNOWLEDGE_DIR || path.join(homedir(), ".agents", "knowledge");
}

export function countWords(text: string): number {
  const m = text.trim().match(/\S+/g);
  return m ? m.length : 0;
}

function extractTitle(content: string): string | null {
  const m = content.match(/^#\s+(.+)$/m);
  return m ? m[1].trim() : null;
}

function validateSegment(seg: string): void {
  if (!seg || seg === "." || seg === "..") throw new KnowledgeError(`Invalid path segment: "${seg}".`);
  if (!/^[\p{L}\p{N}._-]+$/u.test(seg)) {
    throw new KnowledgeError(`Invalid path segment: "${seg}". Use letters, digits, ".", "_" and "-" only.`);
  }
  if (seg.endsWith(".")) throw new KnowledgeError(`Invalid path segment: "${seg}".`);
}

export function normalizeRel(raw: string): string {
  const trimmed = (raw || "").trim();
  if (trimmed.startsWith("/") || /^[a-zA-Z]:/.test(trimmed)) {
    throw new KnowledgeError("Absolute paths are not allowed. Use a knowledge-relative path like \"music/baroque.md\".");
  }
  const rel = trimmed.replace(/\\/g, "/").replace(/^\.\/+/, "");
  if (!rel) throw new KnowledgeError("Path is empty.");
  const segments = rel.split("/").filter((s) => s !== "");
  if (segments.length === 0) throw new KnowledgeError("Path is empty.");
  if (segments.length > MAX_DEPTH) throw new KnowledgeError(`Path too deep: at most ${MAX_DEPTH} levels allowed.`);
  for (const seg of segments) validateSegment(seg);
  const last = segments[segments.length - 1];
  if (!last.endsWith(".md")) segments[segments.length - 1] = `${last}.md`;
  return segments.join("/");
}

function normalizeDir(raw: string): string {
  const rel = (raw || "").trim().replace(/\\/g, "/").replace(/^\/+/, "").replace(/^\.\/+/, "").replace(/\/+$/, "");
  if (!rel) throw new KnowledgeError("Path is empty.");
  const segments = rel.split("/").filter((s) => s !== "");
  if (segments.length === 0) throw new KnowledgeError("Path is empty.");
  if (segments.length > MAX_DEPTH) throw new KnowledgeError(`Path too deep: at most ${MAX_DEPTH} levels allowed.`);
  for (const seg of segments) validateSegment(seg);
  return segments.join("/");
}

function absFor(root: string, rel: string): string {
  return path.join(root, ...rel.split("/"));
}

export async function listFiles(root: string): Promise<KnowledgeFile[]> {
  if (!existsSync(root)) return [];
  const files: KnowledgeFile[] = [];
  const walk = async (dir: string) => {
    const entries = await readdir(dir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.isFile() && entry.name.endsWith(".md")) {
        const rel = path.relative(root, full).split(path.sep).join("/");
        const content = await readFile(full, "utf8");
        files.push({ rel, words: countWords(content), title: extractTitle(content) });
      }
    }
  };
  await walk(root);
  files.sort((a, b) => a.rel.localeCompare(b.rel));
  return files;
}

export async function tree(root: string): Promise<KnowledgeTree> {
  const files = await listFiles(root);
  return {
    files,
    totalFiles: files.length,
    totalWords: files.reduce((n, f) => n + f.words, 0),
    limit: WORD_LIMIT,
  };
}

export async function searchFiles(
  root: string,
  query: string,
  limit = 50,
): Promise<{ hits: KnowledgeSearchHit[]; truncated: boolean }> {
  const needle = query.trim().toLowerCase();
  if (!needle) throw new KnowledgeError("Query is empty.");
  const files = await listFiles(root);
  const hits: KnowledgeSearchHit[] = [];
  for (const f of files) {
    const content = await readFile(absFor(root, f.rel), "utf8");
    const lines = content.split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].toLowerCase().includes(needle)) {
        if (hits.length >= limit) return { hits, truncated: true };
        hits.push({ rel: f.rel, line: i + 1, text: lines[i].trim() });
      }
    }
  }
  return { hits, truncated: false };
}

export async function readKnowledge(
  root: string,
  rawRel: string,
): Promise<KnowledgeFile & { content: string }> {
  const rel = normalizeRel(rawRel);
  const abs = absFor(root, rel);
  if (!existsSync(abs)) throw new KnowledgeError(`Knowledge file not found: ${rel}.`);
  const content = await readFile(abs, "utf8");
  return { rel, content, words: countWords(content), title: extractTitle(content) };
}

export async function writeKnowledge(
  root: string,
  rawRel: string,
  content: string,
): Promise<{ rel: string; words: number; pct: number; warn: boolean; created: boolean }> {
  const rel = normalizeRel(rawRel);
  const words = countWords(content);
  if (words === 0) throw new KnowledgeError("Refusing to write an empty file. Delete it instead.");
  if (words > WORD_LIMIT) {
    throw new KnowledgeError(
      `Refused: ${rel} would be ${words} words, over the ${WORD_LIMIT}-word hard limit (excess: ${words - WORD_LIMIT}). Condense it, or split the topic into multiple files.`,
    );
  }
  const abs = absFor(root, rel);
  const created = !existsSync(abs);
  await mkdir(path.dirname(abs), { recursive: true });
  const tmp = `${abs}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(tmp, content, "utf8");
  await rename(tmp, abs);
  return { rel, words, pct: Math.round((words / WORD_LIMIT) * 100), warn: words >= WORD_WARN, created };
}

export async function moveKnowledge(
  root: string,
  rawFrom: string,
  rawTo: string,
): Promise<{ from: string; to: string; words: number }> {
  const from = normalizeRel(rawFrom);
  const to = normalizeRel(rawTo);
  const fromAbs = absFor(root, from);
  const toAbs = absFor(root, to);
  if (!existsSync(fromAbs)) throw new KnowledgeError(`Knowledge file not found: ${from}.`);
  if (existsSync(toAbs)) throw new KnowledgeError(`Destination already exists: ${to}.`);
  const content = await readFile(fromAbs, "utf8");
  await mkdir(path.dirname(toAbs), { recursive: true });
  await rename(fromAbs, toAbs);
  await pruneEmptyDirs(root, path.dirname(fromAbs));
  return { from, to, words: countWords(content) };
}

export async function deleteKnowledge(
  root: string,
  rawPath: string,
  confirm: boolean,
): Promise<{ deleted: string; files: number; wasDir: boolean }> {
  const relFile = normalizeRel(rawPath);
  const fileAbs = absFor(root, relFile);
  if (existsSync(fileAbs)) {
    await rm(fileAbs);
    await pruneEmptyDirs(root, path.dirname(fileAbs));
    return { deleted: relFile, files: 1, wasDir: false };
  }
  const relDir = normalizeDir(rawPath);
  const dirAbs = absFor(root, relDir);
  if (existsSync(dirAbs)) {
    if (!confirm) {
      throw new KnowledgeError(`"${relDir}" is a directory. Confirm to delete it and everything inside.`);
    }
    const files = await listFiles(root);
    const inside = files.filter((f) => f.rel.startsWith(relDir + "/")).length;
    await rm(dirAbs, { recursive: true });
    await pruneEmptyDirs(root, path.dirname(dirAbs));
    return { deleted: relDir, files: inside, wasDir: true };
  }
  throw new KnowledgeError(`Not found: ${rawPath}`);
}

async function pruneEmptyDirs(root: string, dir: string): Promise<void> {
  let current = dir;
  while (current.startsWith(root + path.sep)) {
    const entries = await readdir(current).catch(() => null);
    if (!entries || entries.length > 0) break;
    await rm(current, { recursive: true });
    current = path.dirname(current);
  }
}