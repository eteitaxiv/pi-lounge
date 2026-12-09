/**
 * pi-ete-specialists definitions — the agents directory is the truth.
 *
 * Definitions are Markdown files with frontmatter in
 * `PI_SPECIALISTS_AGENTS_DIR` (else `~/.agents`), parsed with the same rules
 * as the extension: `name`, `description`, optional `tools`, `model`,
 * `thinking`, `outputMaxBytes`, then the system-prompt body.
 *
 * Lounge lists every `*.md` (including invalid ones, so they can be fixed or
 * removed), reads and writes definitions, and creates new ones. The
 * extension loads the roster when pi starts, so changes reach new chats
 * immediately and existing chats after `/reload`.
 */
import { existsSync } from "node:fs";
import { lstat, mkdir, readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import type {
  SpecialistDocument,
  SpecialistInfo,
  SpecialistInput,
  ThinkingLevel,
} from "../shared/protocol.ts";
import { THINKING_LEVELS, normalizeLevel } from "../adaptive/store.ts";

export const AGENTS_DIR_ENV = "PI_SPECIALISTS_AGENTS_DIR";
export const DEFAULT_OUTPUT_MAX_BYTES = 16_000;
export const NAME_PATTERN = /^[a-z][a-z0-9_-]*$/i;

export function resolveAgentsDir(env: Record<string, string | undefined> = process.env): string {
  const override = env[AGENTS_DIR_ENV]?.trim();
  return override ? resolve(override) : join(homedir(), ".agents");
}

export function parseAgentFile(raw: string): { data: Record<string, string>; body: string } | undefined {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) return undefined;
  const data: Record<string, string> = {};
  for (const line of match[1].split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    let value = line.slice(idx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key) data[key] = value;
  }
  const body = raw.slice(match[0].length).trim();
  return body ? { data, body } : undefined;
}

export function parseToolList(value: string | undefined): string[] | undefined {
  if (!value) return undefined;
  const tools = value
    .split(",")
    .map((tool) => tool.trim())
    .filter(Boolean);
  return tools.length ? tools : undefined;
}

export function parseOutputLimit(value: string | undefined): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 512) return DEFAULT_OUTPUT_MAX_BYTES;
  return Math.floor(parsed);
}

/** A direct, non-hidden `*.md` child of the agents directory. */
function safeExistingFile(dir: string, file: string): string {
  if (
    !file ||
    file !== basename(file) ||
    file.includes("\\") ||
    file.includes("/") ||
    file.startsWith(".") ||
    !file.endsWith(".md")
  ) {
    throw new Error("Not a specialist file.");
  }
  return join(dir, file);
}

function oneLine(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/\s*[\r\n]+\s*/g, " ")
    .trim()
    .replace(/^(["'])(.*)\1$/, "$2");
}

function invalid(
  file: string,
  path: string,
  name: string,
  description: string,
  error: string,
  raw: string,
): SpecialistInfo {
  return {
    file,
    path,
    name,
    description,
    tools: null,
    model: null,
    thinking: null,
    outputMaxBytes: DEFAULT_OUTPUT_MAX_BYTES,
    promptBytes: Buffer.byteLength(raw, "utf8"),
    valid: false,
    error,
  };
}

/** Every `*.md` in the agents directory, in file-name order, valid or not. */
export async function listSpecialists(): Promise<{
  dir: string;
  specialists: SpecialistInfo[];
}> {
  const dir = resolveAgentsDir();
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch {
    return { dir, specialists: [] };
  }

  const specialists: SpecialistInfo[] = [];
  const seen = new Map<string, string>();
  for (const entry of entries.sort()) {
    if (!entry.endsWith(".md") || entry.startsWith(".")) continue;
    const path = join(dir, entry);
    let raw: string;
    try {
      raw = await readFile(path, "utf8");
    } catch {
      continue;
    }
    const fallbackName = entry.replace(/\.md$/, "");
    const parsed = parseAgentFile(raw);
    if (!parsed) {
      specialists.push(
        invalid(entry, path, fallbackName, "", "missing frontmatter or empty prompt body", raw),
      );
      continue;
    }
    const name = (parsed.data.name ?? fallbackName).trim();
    const description = parsed.data.description?.trim() ?? "";
    if (!NAME_PATTERN.test(name)) {
      specialists.push(invalid(entry, path, name || fallbackName, description, `invalid name '${name}'`, raw));
      continue;
    }
    if (!description) {
      specialists.push(invalid(entry, path, name, "", "missing frontmatter description", raw));
      continue;
    }
    const firstFile = seen.get(name);
    if (firstFile) {
      specialists.push(
        invalid(entry, path, name, description, `duplicate name (first defined in ${firstFile})`, raw),
      );
      continue;
    }
    seen.set(name, entry);
    specialists.push({
      file: entry,
      path,
      name,
      description,
      tools: parseToolList(parsed.data.tools) ?? null,
      model: parsed.data.model?.trim() || null,
      thinking: parsed.data.thinking?.trim() || null,
      outputMaxBytes: parseOutputLimit(parsed.data.outputMaxBytes),
      promptBytes: Buffer.byteLength(parsed.body, "utf8"),
      valid: true,
      error: null,
    });
  }
  return { dir, specialists };
}

/** Read one definition raw, plus its parsed frontmatter/body when valid. */
export async function readSpecialist(file: string): Promise<SpecialistDocument> {
  const dir = resolveAgentsDir();
  const path = safeExistingFile(dir, file);
  if (!existsSync(path)) throw new Error("Specialist file not found.");
  const content = await readFile(path, "utf8");
  const parsed = parseAgentFile(content);
  return {
    file,
    path,
    content,
    data: parsed?.data ?? {},
    body: parsed?.body ?? "",
    parsed: !!parsed,
  };
}

function buildFile(input: {
  name: string;
  description: string;
  tools?: string[];
  model?: string;
  thinking?: ThinkingLevel;
  outputMaxBytes: number;
  body: string;
}): string {
  const lines = ["---", `name: ${input.name}`, `description: ${input.description}`];
  if (input.tools?.length) lines.push(`tools: ${input.tools.join(", ")}`);
  if (input.model) lines.push(`model: ${input.model}`);
  if (input.thinking) lines.push(`thinking: ${input.thinking}`);
  lines.push(`outputMaxBytes: ${input.outputMaxBytes}`, "---", "", input.body.trim(), "");
  return lines.join("\n");
}

/** Create or update a definition. Returns the written document. */
export async function saveSpecialist(input: SpecialistInput): Promise<SpecialistDocument> {
  const dir = resolveAgentsDir();
  const name = oneLine(input.name);
  if (!NAME_PATTERN.test(name)) {
    throw new Error(
      "Name must start with a letter and use only letters, digits, underscores or hyphens.",
    );
  }
  const description = oneLine(input.description);
  if (!description) throw new Error("Description is required.");
  const body = typeof input.body === "string" ? input.body.trim() : "";
  if (!body) throw new Error("The system prompt body cannot be empty.");

  const tools = parseToolList(typeof input.tools === "string" ? input.tools : undefined);
  const model = oneLine(input.model) || undefined;
  if (model && /\s/.test(model)) throw new Error("Model must be a provider/model reference.");

  let thinking: ThinkingLevel | undefined;
  const thinkingRaw = oneLine(input.thinking);
  if (thinkingRaw) {
    thinking = normalizeLevel(thinkingRaw);
    if (!thinking) {
      throw new Error(`Unknown thinking level "${thinkingRaw}". Use ${THINKING_LEVELS.join(", ")}.`);
    }
  }

  let outputMaxBytes = DEFAULT_OUTPUT_MAX_BYTES;
  if (input.outputMaxBytes !== undefined && input.outputMaxBytes !== null) {
    const value = Number(input.outputMaxBytes);
    if (!Number.isFinite(value) || value < 512) {
      throw new Error("Output cap must be a number of at least 512 bytes.");
    }
    outputMaxBytes = Math.floor(value);
  }

  let file: string;
  if (input.file) {
    file = input.file;
    const target = safeExistingFile(dir, file);
    if (!existsSync(target)) throw new Error("Specialist file not found.");
  } else {
    file = `${name}.md`;
    const target = join(dir, file);
    if (existsSync(target) && !input.overwrite) {
      throw new Error(`${file} already exists. Choose another name or overwrite it deliberately.`);
    }
  }

  const content = buildFile({ name, description, tools, model, thinking, outputMaxBytes, body });
  await mkdir(dir, { recursive: true });
  const target = join(dir, file);
  const tmp = `${target}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(tmp, content, "utf8");
  await rename(tmp, target);
  return readSpecialist(file);
}

/** Delete a direct `*.md` child. Symlinks are unlinked, never followed. */
export async function deleteSpecialist(file: string): Promise<{ file: string; path: string }> {
  const dir = resolveAgentsDir();
  const path = safeExistingFile(dir, file);
  let stats;
  try {
    stats = await lstat(path);
  } catch {
    throw new Error("Specialist file not found.");
  }
  if (!stats.isFile() && !stats.isSymbolicLink()) {
    throw new Error("Refusing to delete something that is not a regular file.");
  }
  await unlink(path);
  return { file, path };
}