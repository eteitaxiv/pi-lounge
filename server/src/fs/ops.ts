/**
 * Mini file-manager operations for the workspace shelf.
 * Reads stay open (the shelf browses anywhere); mutations are confined to
 * the user's home and refuse dot-directories that hold credentials/state.
 */
import { mkdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

const HOME = homedir();
const BLOCKED_TOP = new Set([
  ".ssh",
  ".gnupg",
  ".pi",
  ".agents",
  ".config",
  ".local",
  ".cache",
  ".npm",
  ".mozilla",
  ".thunderbird",
  ".vscode",
  ".gnupg",
]);

export function expandPath(p: string): string {
  if (p.startsWith("~")) return join(HOME, p.slice(1));
  if (!isAbsolute(p)) return resolve(p);
  return p;
}

/** Resolve a mutation target, refusing anything outside home or in dot-state. */
export function safeTarget(raw: string): string {
  const full = expandPath(raw);
  const rel = relative(HOME, full);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
    throw new Error("Refusing to modify a path outside your home folder.");
  }
  const top = rel.split(sep)[0];
  if (BLOCKED_TOP.has(top)) {
    throw new Error(`Refusing to modify ~/${top} — that folder holds credentials or app state.`);
  }
  return full;
}

export async function makeDir(rawPath: string): Promise<string> {
  const full = safeTarget(rawPath);
  await mkdir(full, { recursive: true });
  return full;
}

export async function movePath(rawFrom: string, rawTo: string): Promise<{ from: string; to: string }> {
  const from = safeTarget(rawFrom);
  const to = safeTarget(rawTo);
  if (!existsSync(from)) throw new Error("Source does not exist.");
  if (existsSync(to)) throw new Error("Destination already exists.");
  await mkdir(dirname(to), { recursive: true });
  await rename(from, to);
  return { from, to };
}

export async function deletePath(rawPath: string, confirm: boolean): Promise<{ deleted: string; wasDir: boolean }> {
  const full = safeTarget(rawPath);
  const st = await stat(full).catch(() => null);
  if (!st) throw new Error("Not found.");
  if (st.isDirectory() && !confirm) {
    throw new Error("That is a folder. Confirm to delete it and everything inside.");
  }
  await rm(full, { recursive: st.isDirectory(), force: true });
  return { deleted: full, wasDir: st.isDirectory() };
}

export async function uploadFile(
  rawDir: string,
  rawName: string,
  base64: string,
): Promise<{ path: string; bytes: number }> {
  const dir = safeTarget(rawDir);
  const name = rawName.replace(/[/\\]/g, "_").trim();
  if (!name || name === "." || name === "..") throw new Error("Invalid file name.");
  const st = await stat(dir).catch(() => null);
  if (!st?.isDirectory()) throw new Error("Upload target is not a folder.");
  const full = join(dir, name);
  const buf = Buffer.from(base64, "base64");
  if (buf.length === 0) throw new Error("Empty upload.");
  await writeFile(full, buf);
  return { path: full, bytes: buf.length };
}