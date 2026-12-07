/**
 * Lounge UI-only settings — one sidecar JSON next to pi's own data.
 * pi's files stay the truth for sessions/knowledge; this holds only what
 * has no home there: the default workspace and pinned session files.
 */
import { readFile, writeFile, mkdir, rename } from "node:fs/promises";
import { join, dirname } from "node:path";
import { homedir } from "node:os";

export interface UiPrefs {
  /** Keep working-notes pills expanded. */
  notesOpen?: boolean;
  /** Keep thinking pills expanded. */
  thinkingOpen?: boolean;
  /** Keep tool-call pills expanded. */
  toolsOpen?: boolean;
}

export interface LoungeSettings {
  defaultWorkspace?: string;
  /** Session file paths, in pin order. */
  pins?: string[];
  /** Cross-device UI preferences. */
  ui?: UiPrefs;
}

const FILE = process.env.LOUNGE_SETTINGS ?? join(homedir(), ".pi", "agent", "lounge-settings.json");
let cache: LoungeSettings | null = null;

export async function loadSettings(): Promise<LoungeSettings> {
  if (cache) return cache;
  try {
    cache = JSON.parse(await readFile(FILE, "utf8")) as LoungeSettings;
  } catch {
    cache = {};
  }
  return cache;
}

export function getSettings(): LoungeSettings {
  return cache ?? {};
}

export async function updateSettings(patch: Partial<LoungeSettings>): Promise<LoungeSettings> {
  const next: LoungeSettings = { ...(await loadSettings()), ...patch };
  cache = next;
  await mkdir(dirname(FILE), { recursive: true });
  const tmp = `${FILE}.tmp-${process.pid}`;
  await writeFile(tmp, JSON.stringify(next, null, 2) + "\n", "utf8");
  await rename(tmp, FILE);
  return next;
}

export function isPinned(file: string): boolean {
  return (cache?.pins ?? []).includes(file);
}