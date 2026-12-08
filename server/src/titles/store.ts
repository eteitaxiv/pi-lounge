/**
 * pi-ete-titles settings — the extension's own files are the truth.
 *
 * Global config lives in `~/.pi/agent/titles.json` (or `PI_TITLES_CONFIG` /
 * `PI_CODING_AGENT_DIR`), resolved exactly as pi-ete-titles resolves it.
 * Per-chat overrides are `pi-ete-titles` custom entries inside the session
 * file. Lounge reads/writes the same shapes, so the extension picks changes
 * up on its next turn — no reload, no duplicate state.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { TitleOverride, TitlesConfig } from "../shared/protocol.ts";
import { parseSession } from "../sessions/parse.ts";

export const DEFAULT_TITLES_CONFIG: TitlesConfig = { auto: true, model: null };
export const SESSION_OVERRIDE_TYPE = "pi-ete-titles";

export function titlesConfigPath(): string {
  if (process.env.PI_TITLES_CONFIG) return process.env.PI_TITLES_CONFIG;
  const agentDir = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");
  return join(agentDir, "titles.json");
}

/** Same validation as the extension's `/title-settings model`. */
export function validateTitleModelRef(value: string): string | undefined {
  const parts = value.split("/");
  if (parts.length !== 2 || !parts[0].trim() || !parts[1].trim()) {
    return `Model must look like "provider/model-id" (e.g. "openai/gpt-5-nano"), got "${value}"`;
  }
  return undefined;
}

export async function readTitlesConfig(): Promise<TitlesConfig> {
  const file = titlesConfigPath();
  if (!existsSync(file)) return { ...DEFAULT_TITLES_CONFIG };
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(file, "utf8"));
  } catch {
    return { ...DEFAULT_TITLES_CONFIG };
  }
  if (typeof parsed !== "object" || parsed === null) return { ...DEFAULT_TITLES_CONFIG };
  const raw = parsed as Record<string, unknown>;
  return {
    auto: typeof raw.auto === "boolean" ? raw.auto : DEFAULT_TITLES_CONFIG.auto,
    model:
      typeof raw.model === "string" && raw.model.trim() && !validateTitleModelRef(raw.model.trim())
        ? raw.model.trim()
        : null,
  };
}

/** Atomic write, same temp+rename discipline as the extension. */
export async function writeTitlesConfig(config: TitlesConfig): Promise<string> {
  const file = titlesConfigPath();
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(tmp, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  await rename(tmp, file);
  return file;
}

/**
 * Walk the active branch (leaf to root) and return the newest
 * `pi-ete-titles` custom entry's data — same semantics as the extension,
 * so overrides follow forks and branches.
 */
export interface TitleOverrideEntry {
  id?: string;
  parentId?: string | null;
  type: string;
  customType?: string;
  data?: unknown;
}

export function readTitleOverride(
  entries: ReadonlyArray<TitleOverrideEntry>,
  leafId?: string | null,
): TitleOverride | undefined {
  if (!entries.length) return undefined;
  const byId = new Map<string, TitleOverrideEntry>();
  for (const entry of entries) if (entry.id) byId.set(entry.id, entry);
  let current: TitleOverrideEntry | undefined = leafId
    ? byId.get(leafId)
    : entries[entries.length - 1];
  if (!current) current = entries[entries.length - 1];
  while (current) {
    if (
      current.type === "custom" &&
      current.customType === SESSION_OVERRIDE_TYPE &&
      typeof current.data === "object" &&
      current.data !== null
    ) {
      const data = current.data as TitleOverride;
      return typeof data.auto === "boolean" ? { auto: data.auto } : {};
    }
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return undefined;
}

/** Read the override from a session file's active branch. */
export async function readTitleOverrideFromFile(file: string): Promise<TitleOverride | undefined> {
  const text = await readFile(file, "utf8").catch(() => null);
  if (text === null) return undefined;
  const parsed = parseSession(text);
  const leafId = parsed.entries[parsed.entries.length - 1]?.id ?? null;
  return readTitleOverride(parsed.entries, leafId);
}

export function effectiveTitleAuto(
  config: TitlesConfig,
  override: TitleOverride | undefined,
): boolean {
  return override?.auto ?? config.auto;
}