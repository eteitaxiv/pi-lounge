/**
 * SYSTEM.md + pi-ete-variables support.
 *
 * pi reads <agent-dir>/SYSTEM.md (and APPEND_SYSTEM.md) as the system
 * prompt; pi-ete-variables substitutes {{KEY}} placeholders from
 * variables.json (PI_VARIABLES_FILE overrides) plus optional clock vars.
 * We edit those same files with the same validation rules, and preview
 * substitution without touching pi.
 */
import { readFile, writeFile, rename, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { ClockInfo, PlaceholderUse, SystemFile, VariablesFile } from "../shared/protocol.ts";

const AGENT_DIR = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");
const SYSTEM_PATH = join(AGENT_DIR, "SYSTEM.md");
const VARIABLES_PATH = process.env.PI_VARIABLES_FILE ?? join(AGENT_DIR, "variables.json");

async function atomicWrite(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(tmp, content, "utf8");
  await rename(tmp, path);
}

export async function readSystem(): Promise<SystemFile> {
  if (!existsSync(SYSTEM_PATH)) return { path: SYSTEM_PATH, content: "", exists: false };
  return { path: SYSTEM_PATH, content: await readFile(SYSTEM_PATH, "utf8"), exists: true };
}

export async function writeSystem(content: string): Promise<SystemFile> {
  await atomicWrite(SYSTEM_PATH, content);
  return { path: SYSTEM_PATH, content, exists: true };
}

function parseVariables(raw: string): Record<string, string> {
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Variables file must contain a JSON object of primitive values.");
  }
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (!/^\w+$/.test(key)) {
      throw new Error(`Invalid variable name ${JSON.stringify(key)}; use letters, digits, and underscores.`);
    }
    if (["string", "number", "boolean"].includes(typeof value)) result[key] = String(value);
    else if (value !== null && value !== undefined) {
      throw new Error(`Variable ${key} must be a string, number, boolean, or null.`);
    }
  }
  return result;
}

export async function readVariables(): Promise<VariablesFile> {
  if (!existsSync(VARIABLES_PATH)) {
    return { path: VARIABLES_PATH, content: "{\n}\n", values: {}, error: null };
  }
  const content = await readFile(VARIABLES_PATH, "utf8");
  try {
    return { path: VARIABLES_PATH, content, values: parseVariables(content), error: null };
  } catch (err) {
    return { path: VARIABLES_PATH, content, values: {}, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function writeVariables(content: string): Promise<VariablesFile> {
  const values = parseVariables(content); // throws on invalid — nothing is written
  const pretty = JSON.stringify(JSON.parse(content), null, 2) + "\n";
  await atomicWrite(VARIABLES_PATH, pretty);
  return { path: VARIABLES_PATH, content: pretty, values, error: null };
}

export function clockInfo(now = new Date()): ClockInfo {
  const enabled = /^(1|true|yes|on)$/i.test(process.env.PI_VARIABLES_TIME ?? "");
  if (!enabled) return { enabled, values: {} };
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "UTC";
  const format = (locale: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { timeZone: zone, ...options }).format(now);
  return {
    enabled,
    values: {
      CURRENT_DATE: format("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }),
      CURRENT_TIME: format("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false }),
      CURRENT_WEEKDAY: format("en-GB", { weekday: "long" }),
      CURRENT_TIMEZONE: zone,
    },
  };
}

function collectVariables(values: Record<string, string>): Record<string, string> {
  return { ...values, ...(clockInfo().enabled ? clockInfo().values : {}) };
}

export function substitute(text: string, variables: Record<string, string>): string {
  return text.replace(/\{\{(\w+)\}\}/g, (match, key: string) => (key in variables ? variables[key] : match));
}

export function placeholderUse(text: string, values: Record<string, string>): PlaceholderUse[] {
  const vars = collectVariables(values);
  const seen = new Set<string>();
  const out: PlaceholderUse[] = [];
  for (const m of text.matchAll(/\{\{(\w+)\}\}/g)) {
    if (seen.has(m[1])) continue;
    seen.add(m[1]);
    out.push({ key: m[1], defined: m[1] in vars });
  }
  return out;
}

export async function previewSystem(
  content: string,
  variablesRaw?: string,
): Promise<{ output: string; missing: string[]; placeholders: PlaceholderUse[] }> {
  let values: Record<string, string>;
  if (typeof variablesRaw === "string") {
    values = parseVariables(variablesRaw); // throws on invalid
  } else {
    values = (await readVariables()).values;
  }
  const vars = collectVariables(values);
  const placeholders = placeholderUse(content, values);
  return {
    output: substitute(content, vars),
    missing: placeholders.filter((p) => !p.defined).map((p) => p.key),
    placeholders,
  };
}