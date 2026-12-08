/**
 * Skills inventory + enable/disable.
 *
 * Listing goes through pi's own DefaultResourceLoader so package-provided
 * skills (mnemosyne, ocr, …) appear exactly as pi sees them. Toggling writes
 * `disable-model-invocation` into the skill's SKILL.md frontmatter — the same
 * switch pi-web uses. A disabled skill stays available via /skill:name.
 */
import { existsSync } from "node:fs";
import { readFile, readdir, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import type { SkillDocument, SkillFrontmatterEntry } from "../shared/protocol.ts";

export interface SkillInfo {
  name: string;
  description: string;
  filePath: string;
  baseDir: string;
  scope: string;
  source: string;
  disableModelInvocation: boolean;
}

const CACHE_MS = 10_000;
let cache: { cwd: string; at: number; skills: SkillInfo[] } | null = null;

async function loadPi(): Promise<any | null> {
  const candidates: string[] = [];
  if (process.env.PI_CODING_AGENT_MODULE) candidates.push(process.env.PI_CODING_AGENT_MODULE);
  try {
    const version = (await readFile(join(homedir(), ".pi/agent/install/current-version"), "utf8")).trim();
    if (version) {
      candidates.push(
        join(
          homedir(),
          `.pi/agent/install/releases/${version}/node_modules/@earendil-works/pi-coding-agent/dist/index.js`,
        ),
      );
    }
  } catch {
    /* not a managed install */
  }
  candidates.push("/usr/local/lib/node_modules/@earendil-works/pi-coding-agent/dist/index.js");
  for (const candidate of candidates) {
    if (!candidate || !existsSync(candidate)) continue;
    try {
      return await import(pathToFileURL(candidate).href);
    } catch {
      /* try the next one */
    }
  }
  return null;
}

interface SplitLines {
  bom: string;
  eol: string;
  lines: string[];
}

function splitLines(text: string): SplitLines {
  const bom = text.startsWith("\uFEFF") ? "\uFEFF" : "";
  const body = bom ? text.slice(1) : text;
  const eol = body.includes("\r\n") ? "\r\n" : "\n";
  return { bom, eol, lines: body.split(/\r\n|\n|\r/) };
}

function frontmatterEnd(lines: string[]): number {
  if (lines[0]?.trim() !== "---") return -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === "---") return i;
  }
  return -1;
}

function parseSkillText(text: string): { name: string; description: string; disableModelInvocation: boolean } | null {
  const { lines } = splitLines(text);
  const end = frontmatterEnd(lines);
  if (end < 0) return null;
  const fm: Record<string, string> = {};
  for (let i = 1; i < end; i++) {
    const m = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(lines[i]);
    if (m) fm[m[1]] = m[2].trim().replace(/^(["'])(.*)\1$/, "$2");
  }
  if (!fm.name || !fm.description) return null;
  return {
    name: fm.name,
    description: fm.description,
    disableModelInvocation: fm["disable-model-invocation"]?.toLowerCase() === "true",
  };
}

function unquote(value: string): string {
  const t = value.trim();
  if (t.length >= 2) {
    const first = t[0];
    const last = t[t.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) return t.slice(1, -1);
  }
  return t;
}

/** Split an inline YAML list on commas that are outside quotes. */
function splitInlineList(inner: string): string[] {
  const items: string[] = [];
  let current = "";
  let quote = "";
  for (const ch of inner) {
    if (quote) {
      current += ch;
      if (ch === quote) quote = "";
    } else if ((ch === '"' || ch === "'") && !current.trim()) {
      quote = ch;
      current += ch;
    } else if (ch === ",") {
      items.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim() || items.length) items.push(current);
  return items.map(unquote).filter(Boolean);
}

/**
 * Parse the YAML frontmatter block of a SKILL.md into ordered entries.
 * Handles the shapes skills actually use: scalars, inline lists, block
 * lists, one-level maps, and |/> block scalars. Returns null when the file
 * has no frontmatter; the body is everything after the closing `---`.
 */
export function parseSkillFrontmatter(
  text: string,
): { entries: SkillFrontmatterEntry[]; body: string } | null {
  const { lines } = splitLines(text);
  const end = frontmatterEnd(lines);
  if (end < 0) return null;

  const entries: SkillFrontmatterEntry[] = [];
  let i = 1;
  while (i < end) {
    const line = lines[i];
    if (!line.trim() || line.trimStart().startsWith("#")) {
      i++;
      continue;
    }
    const m = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) {
      i++;
      continue;
    }
    const key = m[1];
    const rest = m[2].trim();

    const blockScalar = /^[|>][+-]?$/.test(rest);
    if (rest === "" || blockScalar) {
      const block: string[] = [];
      let j = i + 1;
      while (j < end && (!lines[j].trim() || /^\s+/.test(lines[j]))) {
        if (lines[j].trim()) block.push(lines[j]);
        j++;
      }
      if (blockScalar) {
        const folded = rest[0] === ">";
        const joined = block.map((l) => l.replace(/^\s{1,2}/, "")).join(folded ? " " : "\n");
        entries.push({ key, value: joined.trim() });
      } else if (block.length && block.every((l) => /^\s*-\s+/.test(l))) {
        entries.push({ key, value: block.map((l) => unquote(l.replace(/^\s*-\s+/, ""))) });
      } else if (block.length && block.every((l) => /^\s+[A-Za-z0-9_-]+\s*:/.test(l))) {
        const map: Record<string, string> = {};
        for (const l of block) {
          const mm = /^\s+([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(l);
          if (mm) map[mm[1]] = unquote(mm[2]);
        }
        entries.push({ key, value: map });
      } else {
        entries.push({ key, value: block.map((l) => l.trim()).join("\n") });
      }
      i = j;
      continue;
    }

    if (rest.startsWith("[") && rest.endsWith("]")) {
      entries.push({ key, value: splitInlineList(rest.slice(1, -1)) });
    } else {
      entries.push({ key, value: unquote(rest) });
    }
    i++;
  }

  const body = lines
    .slice(end + 1)
    .join("\n")
    .replace(/^\n+/, "");
  return { entries, body };
}

async function readSkillFile(filePath: string, source: string, scope: string): Promise<SkillInfo | null> {
  try {
    const parsed = parseSkillText(await readFile(filePath, "utf8"));
    if (!parsed) return null;
    return { ...parsed, filePath, baseDir: dirname(filePath), source, scope };
  } catch {
    return null;
  }
}

async function scanDir(dir: string, source: string, scope: string, out: SkillInfo[]): Promise<void> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  const skillFile = join(dir, "SKILL.md");
  if (existsSync(skillFile)) {
    const info = await readSkillFile(skillFile, source, scope);
    if (info) out.push(info);
    return;
  }
  for (const e of entries) {
    if (e.isDirectory()) await scanDir(join(dir, e.name), source, scope, out);
  }
}

function dedupe(skills: SkillInfo[]): SkillInfo[] {
  const seen = new Set<string>();
  return skills.filter((s) => {
    if (seen.has(s.filePath)) return false;
    seen.add(s.filePath);
    return true;
  });
}

export async function listSkills(cwd: string): Promise<SkillInfo[]> {
  if (cache && cache.cwd === cwd && Date.now() - cache.at < CACHE_MS) return cache.skills;

  let skills: SkillInfo[] = [];
  const pi = await loadPi();
  if (pi?.DefaultResourceLoader) {
    try {
      const loader = new pi.DefaultResourceLoader({
        cwd,
        agentDir: pi.getAgentDir(),
        noExtensions: true,
      });
      await loader.reload();
      const result = loader.getSkills();
      skills = (result.skills ?? []).map((s: any) => ({
        name: String(s.name),
        description: String(s.description ?? ""),
        filePath: String(s.filePath),
        baseDir: String(s.baseDir ?? dirname(String(s.filePath))),
        scope: String(s.sourceInfo?.scope ?? "user"),
        source: String(s.sourceInfo?.source ?? "auto"),
        disableModelInvocation: !!s.disableModelInvocation,
      }));
    } catch {
      skills = [];
    }
  }

  if (skills.length === 0) {
    const fallback: SkillInfo[] = [];
    await scanDir(join(homedir(), ".agents/skills"), "auto", "user", fallback);
    await scanDir(join(homedir(), ".pi/agent/skills"), "auto", "user", fallback);
    await scanDir(join(cwd, ".agents/skills"), "auto", "project", fallback);
    skills = dedupe(fallback);
  }

  cache = { cwd, at: Date.now(), skills };
  return skills;
}

/** Set or clear `disable-model-invocation` in a SKILL.md frontmatter block. */
export function setFrontmatterDisabled(text: string, disabled: boolean): string {
  const { bom, eol, lines } = splitLines(text);
  const end = frontmatterEnd(lines);
  if (end < 0) throw new Error("This skill has no editable frontmatter.");
  const keyRe = /^\s*disable-model-invocation\s*:/i;
  let found = -1;
  for (let i = 1; i < end; i++) {
    if (keyRe.test(lines[i])) {
      found = i;
      break;
    }
  }
  if (disabled) {
    if (found >= 0) lines[found] = "disable-model-invocation: true";
    else lines.splice(1, 0, "disable-model-invocation: true");
  } else if (found >= 0) {
    lines.splice(found, 1);
  }
  return bom + lines.join(eol);
}

/** Read a skill file, but only one pi actually reported in the inventory. */
export async function readSkill(cwd: string, filePath: string): Promise<SkillDocument> {
  const skills = await listSkills(cwd);
  if (!skills.some((s) => s.filePath === filePath)) throw new Error("Unknown skill file.");
  const rel = relative(homedir(), filePath);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) throw new Error("Skill file is outside your home folder.");
  if (!filePath.toLowerCase().endsWith(".md")) throw new Error("Not a skill file.");
  const content = await readFile(filePath, "utf8");
  const parsed = parseSkillFrontmatter(content);
  return {
    filePath,
    content,
    body: parsed?.body ?? content,
    frontmatter: parsed?.entries ?? null,
  };
}

export async function setSkillDisabled(cwd: string, filePath: string, disabled: boolean): Promise<SkillInfo[]> {
  const skills = await listSkills(cwd);
  const skill = skills.find((s) => s.filePath === filePath);
  if (!skill) throw new Error("Unknown skill file.");
  const rel = relative(homedir(), filePath);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) throw new Error("Skill file is outside your home folder.");
  if (!filePath.toLowerCase().endsWith(".md")) throw new Error("Not a skill file.");

  const text = await readFile(filePath, "utf8");
  const next = setFrontmatterDisabled(text, disabled);
  if (next !== text) {
    const tmp = `${filePath}.lounge-${process.pid}.tmp`;
    await writeFile(tmp, next, "utf8");
    await rename(tmp, filePath);
  }
  cache = null;
  return listSkills(cwd);
}