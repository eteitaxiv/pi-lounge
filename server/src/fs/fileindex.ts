/**
 * Workspace file index for @-mentions in the composer.
 *
 * A shallow, cached walk of the chat's working folder (home-confined), with
 * the same ignore list a coding agent would use. Search is deliberately
 * simple: basename exact/prefix/substring, path substring, subsequence.
 */
import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";

const IGNORE = new Set([
  "node_modules",
  ".git",
  ".next",
  "dist",
  "build",
  "__pycache__",
  ".turbo",
  ".cache",
  ".ssh",
  ".gnupg",
  ".pi",
  ".agents",
  ".config",
  ".local",
  ".npm",
  ".mozilla",
  ".thunderbird",
  "coverage",
  ".pytest_cache",
  ".mypy_cache",
  "target",
  "vendor",
  ".DS_Store",
]);

const MAX_FILES = 50_000;
const MAX_DEPTH = 8;
const CACHE_MS = 10_000;

export interface FileEntry {
  path: string;
  isDir: boolean;
}

interface Listing {
  files: string[];
  truncated: boolean;
  at: number;
}

const cache = new Map<string, Listing>();

/** Resolve a workspace root, refusing anything outside the home folder. */
export function safeRoot(raw: string): string {
  const full = raw.startsWith("~") ? join(homedir(), raw.slice(1)) : resolve(raw);
  const rel = relative(homedir(), full);
  if (rel.startsWith("..") || isAbsolute(rel)) {
    throw new Error("File search is limited to your home folder.");
  }
  return full;
}

export async function listFiles(rootRaw: string): Promise<Listing> {
  const root = safeRoot(rootRaw);
  const cached = cache.get(root);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached;

  const files: string[] = [];
  let truncated = false;
  const queue: Array<{ abs: string; rel: string; depth: number }> = [{ abs: root, rel: "", depth: 0 }];

  while (queue.length > 0) {
    const { abs, rel, depth } = queue.shift()!;
    let entries;
    try {
      entries = await readdir(abs, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (IGNORE.has(e.name)) continue;
      const childRel = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (depth + 1 <= MAX_DEPTH) queue.push({ abs: join(abs, e.name), rel: childRel, depth: depth + 1 });
      } else if (e.isFile()) {
        files.push(childRel);
        if (files.length >= MAX_FILES) {
          truncated = true;
          break;
        }
      }
    }
    if (truncated) break;
  }

  const listing = { files, truncated, at: Date.now() };
  cache.set(root, listing);
  return listing;
}

function isSubsequence(needle: string, haystack: string): boolean {
  let i = 0;
  for (let j = 0; j < haystack.length && i < needle.length; j++) {
    if (haystack[j] === needle[i]) i++;
  }
  return i === needle.length;
}

function scoreEntry(entry: FileEntry, q: string): number {
  const path = entry.path.toLowerCase();
  const base = path.slice(path.lastIndexOf("/") + 1);
  let score = 0;
  if (base === q) score = 100;
  else if (base.startsWith(q)) score = 80;
  else if (base.includes(q)) score = 50;
  else if (path.includes(q)) score = 30;
  else if (isSubsequence(q, base)) score = 10;
  if (entry.isDir && score > 0) score += 10;
  return score;
}

const depth = (p: string) => p.split("/").length;

/** Rank files and their parent folders for the @-mention popup. */
export function searchEntries(files: string[], query: string, limit = 20): FileEntry[] {
  const dirs = new Set<string>();
  for (const f of files) {
    let idx = f.indexOf("/");
    while (idx !== -1) {
      dirs.add(f.slice(0, idx));
      idx = f.indexOf("/", idx + 1);
    }
  }
  const entries: FileEntry[] = [
    ...[...dirs].map((path) => ({ path, isDir: true })),
    ...files.map((path) => ({ path, isDir: false })),
  ];
  const q = query.toLowerCase();
  if (!q) {
    return entries.sort((a, b) => depth(a.path) - depth(b.path) || a.path.localeCompare(b.path)).slice(0, limit);
  }
  return entries
    .map((entry) => ({ entry, score: scoreEntry(entry, q) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || depth(a.entry.path) - depth(b.entry.path) || a.entry.path.localeCompare(b.entry.path))
    .slice(0, limit)
    .map((x) => x.entry);
}