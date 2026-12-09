import type {
  AdaptiveReasoningSettings,
  ClockInfo,
  KnowledgeSearchHit,
  KnowledgeTree,
  MemoryItem,
  MemoryStats,
  PlaceholderUse,
  RecallHit,
  SamplerSettings,
  ScheduleSummary,
  SearchHit,
  SkillDocument,
  SkillInfo,
  SessionSummary,
  SpecialistDocument,
  SpecialistInfo,
  SpecialistInput,
  SystemFile,
  TitleOverride,
  TitlesConfig,
  TitlesSettings,
  TreeNode,
  UiMessage,
  VariablesFile,
} from "../../server/src/shared/protocol.ts";
import type { HistoricalView } from "./store.ts";

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.error ?? `request failed (${res.status})`);
  }
  return res.json();
}

export async function fetchSessions(): Promise<SessionSummary[]> {
  const data = await json<{ sessions: SessionSummary[] }>(await fetch("/api/sessions"));
  return data.sessions ?? [];
}

export async function fetchSession(file: string): Promise<HistoricalView> {
  const data = await json<{ summary: SessionSummary; messages: UiMessage[] }>(
    await fetch(`/api/session?file=${encodeURIComponent(file)}`),
  );
  return { summary: data.summary, messages: data.messages };
}

export async function searchChats(q: string): Promise<SearchHit[]> {
  const data = await json<{ hits: SearchHit[] }>(await fetch(`/api/search?q=${encodeURIComponent(q)}`));
  return data.hits ?? [];
}

export async function fetchHealth(): Promise<{ ok: boolean; workspace: string; home?: string; build?: string }> {
  return json(await fetch("/api/health"));
}

export interface FsEntry {
  name: string;
  path: string;
  dir: boolean;
}

export async function fetchDir(path: string): Promise<{ path: string; items: FsEntry[] }> {
  const res = await fetch(`/api/fs?path=${encodeURIComponent(path)}`);
  if (!res.ok) throw new Error("cannot list");
  const ct = res.headers.get("content-type") ?? "";
  if (!ct.includes("application/json")) throw new Error("is-file");
  return res.json();
}

export function fileUrl(path: string, download = false): string {
  return `/api/fs?path=${encodeURIComponent(path)}${download ? "&download=1" : ""}`;
}

export interface FileMatch {
  path: string;
  isDir: boolean;
}

/** Workspace file search for the composer's @-mention popup. */
export async function searchFiles(cwd: string, q: string): Promise<FileMatch[]> {
  const data = await json<{ matches: FileMatch[] }>(
    await fetch(`/api/files?cwd=${encodeURIComponent(cwd)}&q=${encodeURIComponent(q)}`),
  );
  return data.matches ?? [];
}

// ---- Skills ----
export async function fetchSkills(cwd?: string): Promise<SkillInfo[]> {
  const qs = cwd ? `?cwd=${encodeURIComponent(cwd)}` : "";
  const data = await json<{ skills: SkillInfo[] }>(await fetch(`/api/skills${qs}`));
  return data.skills ?? [];
}

export async function fetchSkillContent(filePath: string, cwd?: string): Promise<SkillDocument> {
  const params = new URLSearchParams({ filePath });
  if (cwd) params.set("cwd", cwd);
  return await json<SkillDocument>(await fetch(`/api/skills/content?${params}`));
}

export async function setSkillDisabled(
  filePath: string,
  disableModelInvocation: boolean,
  cwd?: string,
): Promise<SkillInfo[]> {
  const data = await json<{ skills: SkillInfo[] }>(
    await fetch("/api/skills", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ filePath, disableModelInvocation, ...(cwd ? { cwd } : {}) }),
    }),
  );
  return data.skills ?? [];
}

// ---- Knowledge Studio ----
export async function fetchKnowledgeTree(): Promise<KnowledgeTree> {
  return json(await fetch("/api/knowledge/tree"));
}

export async function fetchKnowledgeFile(
  path: string,
): Promise<{ rel: string; content: string; words: number; title: string | null }> {
  return json(await fetch(`/api/knowledge/file?path=${encodeURIComponent(path)}`));
}

export async function searchKnowledge(q: string): Promise<{ hits: KnowledgeSearchHit[]; truncated: boolean }> {
  return json(await fetch(`/api/knowledge/search?q=${encodeURIComponent(q)}`));
}

export async function saveKnowledgeFile(
  path: string,
  content: string,
): Promise<{ rel: string; words: number; pct: number; warn: boolean; created: boolean }> {
  return json(
    await fetch("/api/knowledge/file", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path, content }),
    }),
  );
}

export async function moveKnowledgeFile(from: string, to: string): Promise<{ from: string; to: string }> {
  return json(
    await fetch("/api/knowledge/move", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ from, to }),
    }),
  );
}

export async function deleteKnowledgeFile(
  path: string,
  confirm = false,
): Promise<{ deleted: string; files: number; wasDir: boolean }> {
  return json(await fetch(`/api/knowledge/file?path=${encodeURIComponent(path)}&confirm=${confirm ? 1 : 0}`, { method: "DELETE" }));
}

// ---- Schedules ----
export async function fetchSchedules(): Promise<ScheduleSummary[]> {
  const data = await json<{ schedules: ScheduleSummary[] }>(await fetch("/api/schedules"));
  return data.schedules ?? [];
}

export async function scheduleAction(id: string, action: "run" | "pause" | "resume"): Promise<void> {
  await json(await fetch(`/api/schedules/${encodeURIComponent(id)}/${action}`, { method: "POST" }));
}

export async function fetchScheduleLogs(id: string, lines = 100): Promise<string> {
  const data = await json<{ logs: string }>(
    await fetch(`/api/schedules/${encodeURIComponent(id)}/logs?lines=${lines}`),
  );
  return data.logs;
}

export async function fetchScheduleSession(id: string): Promise<string | null> {
  const data = await json<{ file: string | null }>(
    await fetch(`/api/schedules/${encodeURIComponent(id)}/session`),
  );
  return data.file;
}

// ---- SYSTEM.md + pi-ete-variables ----
export async function fetchSystem(): Promise<{
  system: SystemFile;
  variables: VariablesFile;
  clock: ClockInfo;
  placeholders: PlaceholderUse[];
}> {
  return json(await fetch("/api/system"));
}

export async function saveSystem(content: string): Promise<SystemFile> {
  const data = await json<{ system: SystemFile }>(
    await fetch("/api/system", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content }),
    }),
  );
  return data.system;
}

export async function saveVariables(content: string): Promise<VariablesFile> {
  const data = await json<{ variables: VariablesFile }>(
    await fetch("/api/system/variables", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content }),
    }),
  );
  return data.variables;
}

export async function previewSystem(
  content: string,
  variables?: string,
): Promise<{ output: string; missing: string[]; placeholders: PlaceholderUse[] }> {
  return json(
    await fetch("/api/system/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content, ...(variables !== undefined ? { variables } : {}) }),
    }),
  );
}

// ---- Mnemosyne browser ----
export async function fetchMemoryStats(): Promise<MemoryStats> {
  return json(await fetch("/api/memory/stats"));
}

export async function fetchRecentMemories(opts: {
  limit?: number;
  offset?: number;
  tier?: string;
  q?: string;
}): Promise<{ items: MemoryItem[]; hasMore: boolean }> {
  const params = new URLSearchParams();
  if (opts.limit) params.set("limit", String(opts.limit));
  if (opts.offset) params.set("offset", String(opts.offset));
  if (opts.tier) params.set("tier", opts.tier);
  if (opts.q) params.set("q", opts.q);
  return json(await fetch(`/api/memory/recent?${params.toString()}`));
}

export async function recallMemories(q: string, topK = 10): Promise<{ query: string; results: RecallHit[] }> {
  return json(await fetch(`/api/memory/recall?q=${encodeURIComponent(q)}&top_k=${topK}`));
}

export async function forgetMemory(id: string): Promise<void> {
  await json(await fetch(`/api/memory/${encodeURIComponent(id)}`, { method: "DELETE" }));
}

export async function sleepMemory(): Promise<string> {
  const data = await json<{ output: string }>(await fetch("/api/memory/sleep", { method: "POST" }));
  return data.output;
}

// ---- pi-ete-titles (session titles) ----
export async function fetchTitles(chatId?: string): Promise<TitlesSettings> {
  const qs = chatId ? `?chatId=${encodeURIComponent(chatId)}` : "";
  return json(await fetch(`/api/titles${qs}`));
}

export async function saveTitles(patch: {
  auto?: boolean;
  model?: string | null;
  chatId?: string;
  chatAuto?: "on" | "off" | "inherit";
}): Promise<TitlesSettings> {
  return json(
    await fetch("/api/titles", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    }),
  );
}

export type { TitleOverride, TitlesConfig, TitlesSettings };

// ---- Lounge settings + pins ----
export async function fetchSettings(): Promise<{ defaultWorkspace: string; pins: string[] }> {
  return json(await fetch("/api/settings"));
}

export async function saveDefaultWorkspace(defaultWorkspace: string): Promise<string> {
  const data = await json<{ defaultWorkspace: string }>(
    await fetch("/api/settings", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ defaultWorkspace }),
    }),
  );
  return data.defaultWorkspace;
}

export async function setPinned(file: string, pinned: boolean): Promise<string[]> {
  const data = await json<{ pins: string[] }>(
    await fetch("/api/pins", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ file, pinned }),
    }),
  );
  return data.pins;
}

export async function renameSession(file: string, name: string): Promise<void> {
  await json(
    await fetch("/api/session/rename", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ file, name }),
    }),
  );
}

// ---- Mini file manager ----
export async function fsMkdir(path: string): Promise<string> {
  const data = await json<{ path: string }>(
    await fetch("/api/fs/mkdir", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path }),
    }),
  );
  return data.path;
}

export async function fsMove(from: string, to: string): Promise<void> {
  await json(
    await fetch("/api/fs/move", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ from, to }),
    }),
  );
}

export async function fsDelete(path: string, confirm = false): Promise<void> {
  await json(await fetch(`/api/fs?path=${encodeURIComponent(path)}&confirm=${confirm ? 1 : 0}`, { method: "DELETE" }));
}

export async function fsUpload(dir: string, name: string, base64: string): Promise<{ path: string; bytes: number }> {
  return json(
    await fetch("/api/fs/upload", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ dir, name, data: base64 }),
    }),
  );
}

/** Create or overwrite a UTF-8 text file from the sidebar editor. */
export async function fsWriteText(
  path: string,
  content: string,
  createOnly = false,
): Promise<{ path: string; bytes: number }> {
  return json(
    await fetch("/api/fs/text", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path, content, createOnly }),
    }),
  );
}

// ---- pi-ete-adaptive-reasoning ----
export async function fetchAdaptiveReasoning(): Promise<AdaptiveReasoningSettings> {
  return json(await fetch("/api/adaptive-reasoning"));
}

export async function saveAdaptiveReasoning(patch: {
  enabled?: boolean;
  scope?: "first" | "all";
  targetLevels?: string[];
  protectedLevels?: string[];
  chatReasoning?: string;
  timeoutMs?: number;
  maxPromptChars?: number;
  source?: { type?: string; provider?: string; model?: string; baseUrl?: string };
  /** Omit to keep, null/"" to clear, a string to replace. */
  apiKey?: string | null;
}): Promise<AdaptiveReasoningSettings> {
  return json(
    await fetch("/api/adaptive-reasoning", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    }),
  );
}

// ---- pi-ete-sampler-enforcer ----
export async function fetchSampler(): Promise<SamplerSettings> {
  return json(await fetch("/api/sampler"));
}

export async function saveSampler(patch: {
  topP?: number;
  temperature?: number;
  reset?: boolean;
  apply?: boolean;
}): Promise<SamplerSettings> {
  return json(
    await fetch("/api/sampler", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    }),
  );
}

// ---- pi-ete-specialists ----
export async function fetchSpecialists(): Promise<{
  dir: string;
  specialists: SpecialistInfo[];
}> {
  return json(await fetch("/api/specialists"));
}

export async function fetchSpecialist(file: string): Promise<SpecialistDocument> {
  return json(await fetch(`/api/specialists/file?file=${encodeURIComponent(file)}`));
}

export async function saveSpecialist(input: SpecialistInput): Promise<SpecialistDocument> {
  return json(
    await fetch("/api/specialists/file", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export async function deleteSpecialist(file: string): Promise<void> {
  await json(await fetch(`/api/specialists/file?file=${encodeURIComponent(file)}`, { method: "DELETE" }));
}

export type { TreeNode };