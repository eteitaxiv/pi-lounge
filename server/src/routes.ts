import type { FastifyInstance } from "fastify";
import { readFile, readdir, stat } from "node:fs/promises";
import { join, resolve, extname, isAbsolute } from "node:path";
import { homedir } from "node:os";
import type { SessionScanner } from "./sessions/scan.ts";
import type { ChatManager } from "./chats/manager.ts";
import { getSettings, isPinned, updateSettings } from "./settings.ts";
import { deletePath, makeDir, movePath, uploadFile, writeTextFile } from "./fs/ops.ts";
import { resolveImageSibling } from "./fs/resolve.ts";
import { listFiles, searchEntries } from "./fs/fileindex.ts";
import { listSkills, readSkill, setSkillDisabled } from "./skills/store.ts";
import { forgetMemory, memoryStats, recallMemories, recentMemories, sleepMemory } from "./memory/store.ts";
import {
  clockInfo,
  placeholderUse,
  previewSystem,
  readSystem,
  readVariables,
  writeSystem,
  writeVariables,
} from "./system/store.ts";
import {
  defaultRoot as knowledgeRoot,
  tree as knowledgeTree,
  searchFiles as knowledgeSearch,
  readKnowledge,
  writeKnowledge,
  moveKnowledge,
  deleteKnowledge,
  KnowledgeError,
} from "./knowledge/store.ts";
import {
  listSchedules,
  runSchedule,
  pauseSchedule,
  resumeSchedule,
  scheduleLogs,
  latestSessionFor,
} from "./schedules/store.ts";
import {
  effectiveTitleAuto,
  readTitleOverrideFromFile,
  readTitlesConfig,
  titlesConfigPath,
  validateTitleModelRef,
  writeTitlesConfig,
} from "./titles/store.ts";
import {
  adaptiveConfigPath,
  applySourcePatch,
  DEFAULT_ADAPTIVE_CONFIG,
  maskKey,
  normalizeAdaptiveConfig,
  publicAdaptiveConfig,
  readAdaptiveConfig,
  THINKING_LEVELS,
  validateAdaptiveConfig,
  writeAdaptiveConfig,
} from "./adaptive/store.ts";
import {
  DEFAULT_SAMPLER_CONFIG,
  readSamplerConfig,
  samplerConfigPath,
  writeSamplerConfig,
} from "./sampler/store.ts";
import {
  deleteSpecialist,
  listSpecialists,
  readSpecialist,
  saveSpecialist,
} from "./specialists/store.ts";
import type {
  AdaptiveReasoningConfig,
  AdaptiveScope,
  DecisionSourceType,
  SamplerConfig,
  ThinkingLevel,
} from "./shared/protocol.ts";

const MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".bmp": "image/bmp",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".json": "application/json",
  ".html": "text/html; charset=utf-8",
};

function expand(p: string): string {
  if (p.startsWith("~")) return join(homedir(), p.slice(1));
  if (!isAbsolute(p)) return resolve(p);
  return p;
}

/** Model refs from any live chat's registry (empty when none is open). */
async function modelRefs(manager: ChatManager): Promise<Array<{ ref: string; label: string }>> {
  let models = manager.cachedModels();
  const anyChat = manager.list()[0];
  if (anyChat) {
    try {
      await manager.availableModels(anyChat.chatId);
      models = manager.cachedModels();
    } catch {
      /* no model list — manual entry still works */
    }
  }
  return models;
}

/**
 * pi-ete-titles settings payload. The extension's files are the truth; the
 * model list comes from any live chat's registry (empty when none is open).
 */
async function titlesPayload(manager: ChatManager, chatId?: string) {
  const config = await readTitlesConfig();
  let sessionFile: string | null = null;
  let override = undefined;
  if (chatId) {
    const chat = manager.get(chatId);
    sessionFile = chat?.view.meta.sessionFile ?? null;
    if (sessionFile) override = await readTitleOverrideFromFile(sessionFile);
  }
  return {
    config,
    path: titlesConfigPath(),
    sessionFile,
    override: override ?? null,
    effectiveAuto: effectiveTitleAuto(config, override),
    models: await modelRefs(manager),
  };
}

/** pi-ete-adaptive-reasoning settings; the API key stays server-side. */
async function adaptivePayload(manager: ChatManager) {
  const config = await readAdaptiveConfig();
  return {
    config: publicAdaptiveConfig(config),
    path: adaptiveConfigPath(),
    defaults: publicAdaptiveConfig(DEFAULT_ADAPTIVE_CONFIG),
    levels: [...THINKING_LEVELS],
    models: await modelRefs(manager),
    apiKeySet: !!config.source.apiKey,
    apiKeyMasked: maskKey(config.source.apiKey),
  };
}

async function samplerPayload(appliedToLive?: number) {
  return {
    config: await readSamplerConfig(),
    path: samplerConfigPath(),
    defaults: { ...DEFAULT_SAMPLER_CONFIG },
    ...(appliedToLive !== undefined ? { appliedToLive } : {}),
  };
}

export function registerRoutes(app: FastifyInstance, scanner: SessionScanner, manager: ChatManager) {
  // --- Sessions (pi's store is the only truth) ---
  app.get("/api/sessions", async () => {
    const sessions = await scanner.list();
    return { sessions: sessions.map((s) => ({ ...s, pinned: isPinned(s.file) })) };
  });

  // --- Lounge UI settings (default workspace + pins) ---
  app.get("/api/settings", async () => ({
    defaultWorkspace: manager.workspace,
    pins: getSettings().pins ?? [],
    ui: getSettings().ui ?? {},
  }));

  app.post("/api/settings", async (req, reply) => {
    const body = req.body as any;
    const patch: { defaultWorkspace?: string; ui?: Record<string, unknown> } = {};
    if (typeof body?.defaultWorkspace === "string" && body.defaultWorkspace.trim()) {
      const full = expand(body.defaultWorkspace.trim());
      const st = await stat(full).catch(() => null);
      if (!st?.isDirectory()) return reply.code(400).send({ error: "that folder does not exist" });
      manager.setDefaultWorkspace(full);
      patch.defaultWorkspace = full;
    }
    if (body?.ui && typeof body.ui === "object") {
      patch.ui = { ...(getSettings().ui ?? {}), ...body.ui };
    }
    if (!patch.defaultWorkspace && !patch.ui) {
      return reply.code(400).send({ error: "nothing to update" });
    }
    await updateSettings(patch);
    return { defaultWorkspace: manager.workspace, ui: getSettings().ui ?? {} };
  });

  // --- pi-ete-titles (session titles) ---
  app.get("/api/titles", async (req) => {
    const chatId = (req.query as any)?.chatId;
    return titlesPayload(manager, typeof chatId === "string" && chatId ? chatId : undefined);
  });

  app.post("/api/titles", async (req, reply) => {
    const body = req.body as any;
    const current = await readTitlesConfig();
    const next = { ...current };

    if (body?.auto !== undefined) {
      if (typeof body.auto !== "boolean") {
        return reply.code(400).send({ error: "auto must be a boolean" });
      }
      next.auto = body.auto;
    }
    if (body && Object.prototype.hasOwnProperty.call(body, "model")) {
      if (body.model === null || body.model === "") {
        next.model = null;
      } else if (typeof body.model === "string") {
        const value = body.model.trim();
        const problem = validateTitleModelRef(value);
        if (problem) return reply.code(400).send({ error: problem });
        next.model = value;
      } else {
        return reply.code(400).send({ error: "model must be a string or null" });
      }
    }

    const chatId = typeof body?.chatId === "string" && body.chatId ? body.chatId : undefined;
    if (chatId && body?.chatAuto !== undefined) {
      const value = body.chatAuto;
      if (value !== "on" && value !== "off" && value !== "inherit") {
        return reply.code(400).send({ error: "chatAuto must be on, off or inherit" });
      }
      try {
        await manager.setTitleAuto(chatId, value);
      } catch (err) {
        return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
      }
    }

    if (next.auto !== current.auto || next.model !== current.model) {
      await writeTitlesConfig(next);
    }
    return titlesPayload(manager, chatId);
  });

  // --- pi-ete-adaptive-reasoning (per-prompt thinking levels) ---
  app.get("/api/adaptive-reasoning", async () => adaptivePayload(manager));

  app.post("/api/adaptive-reasoning", async (req, reply) => {
    const body = (req.body ?? {}) as any;
    const current = await readAdaptiveConfig();
    const candidate: Partial<AdaptiveReasoningConfig> = { ...current };

    if (body.enabled !== undefined) {
      if (typeof body.enabled !== "boolean") {
        return reply.code(400).send({ error: "enabled must be a boolean" });
      }
      candidate.enabled = body.enabled;
    }
    if (body.scope !== undefined) {
      if (body.scope !== "first" && body.scope !== "all") {
        return reply.code(400).send({ error: "scope must be first or all" });
      }
      candidate.scope = body.scope as AdaptiveScope;
    }
    if (body.targetLevels !== undefined) {
      if (!Array.isArray(body.targetLevels)) {
        return reply.code(400).send({ error: "targetLevels must be an array" });
      }
      candidate.targetLevels = body.targetLevels as ThinkingLevel[];
    }
    if (body.protectedLevels !== undefined) {
      if (!Array.isArray(body.protectedLevels)) {
        return reply.code(400).send({ error: "protectedLevels must be an array" });
      }
      candidate.protectedLevels = body.protectedLevels as ThinkingLevel[];
    }
    if (body.chatReasoning !== undefined) {
      if (typeof body.chatReasoning !== "string") {
        return reply.code(400).send({ error: "chatReasoning must be a string" });
      }
      candidate.chatReasoning = body.chatReasoning as ThinkingLevel;
    }
    if (body.timeoutMs !== undefined) {
      if (typeof body.timeoutMs !== "number" || !Number.isFinite(body.timeoutMs)) {
        return reply.code(400).send({ error: "timeoutMs must be a number" });
      }
      candidate.timeoutMs = body.timeoutMs;
    }
    if (body.maxPromptChars !== undefined) {
      if (typeof body.maxPromptChars !== "number" || !Number.isFinite(body.maxPromptChars)) {
        return reply.code(400).send({ error: "maxPromptChars must be a number" });
      }
      candidate.maxPromptChars = body.maxPromptChars;
    }
    if (body.source !== undefined || body.apiKey !== undefined) {
      const rawSource = (body.source ?? {}) as Record<string, unknown>;
      if (
        rawSource.type !== undefined &&
        rawSource.type !== "current" &&
        rawSource.type !== "classifier" &&
        rawSource.type !== "chat"
      ) {
        return reply.code(400).send({ error: "source.type must be current, classifier or chat" });
      }
      if (body.apiKey !== undefined && body.apiKey !== null && typeof body.apiKey !== "string") {
        return reply.code(400).send({ error: "apiKey must be a string or null" });
      }
      candidate.source = applySourcePatch(
        current.source,
        {
          type: rawSource.type as DecisionSourceType | undefined,
          provider: typeof rawSource.provider === "string" ? rawSource.provider : undefined,
          model: typeof rawSource.model === "string" ? rawSource.model : undefined,
          baseUrl: typeof rawSource.baseUrl === "string" ? rawSource.baseUrl : undefined,
        },
        body.apiKey as string | null | undefined,
      );
    }

    const normalized = normalizeAdaptiveConfig(candidate);
    const errors = validateAdaptiveConfig(normalized);
    if (errors.length) return reply.code(400).send({ error: errors.join(" ") });
    await writeAdaptiveConfig(normalized);
    return adaptivePayload(manager);
  });

  // --- pi-ete-sampler-enforcer (temperature / top_p) ---
  app.get("/api/sampler", async () => samplerPayload());

  app.post("/api/sampler", async (req, reply) => {
    const body = (req.body ?? {}) as any;
    const current = await readSamplerConfig();
    let next: SamplerConfig;
    if (body.reset === true) {
      next = { ...DEFAULT_SAMPLER_CONFIG };
    } else {
      const topP = body.topP ?? body.top_p;
      const temperature = body.temperature ?? body.temp;
      if (topP !== undefined && (typeof topP !== "number" || !Number.isFinite(topP))) {
        return reply.code(400).send({ error: "topP must be a number" });
      }
      if (
        temperature !== undefined &&
        (typeof temperature !== "number" || !Number.isFinite(temperature))
      ) {
        return reply.code(400).send({ error: "temperature must be a number" });
      }
      if (topP === undefined && temperature === undefined) {
        return reply.code(400).send({ error: "nothing to update" });
      }
      next = {
        topP: topP ?? current.topP,
        temperature: temperature ?? current.temperature,
      };
    }
    const saved = await writeSamplerConfig(next);

    // The extension loads its file once per process; push the values into
    // live chats through its own /sampler command so they apply now.
    let applied = 0;
    if (body.apply !== false) {
      for (const chat of manager.list()) {
        try {
          await manager.applySampler(chat.chatId, saved);
          applied++;
        } catch {
          /* chat without the extension — the file still covers new chats */
        }
      }
    }
    return samplerPayload(applied);
  });

  // --- pi-ete-specialists (file-driven subagents) ---
  app.get("/api/specialists", async () => {
    const { dir, specialists } = await listSpecialists();
    return { dir, specialists };
  });

  app.get("/api/specialists/file", async (req, reply) => {
    const file = (req.query as any)?.file;
    if (typeof file !== "string" || !file) {
      return reply.code(400).send({ error: "file required" });
    }
    try {
      return await readSpecialist(file);
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.put("/api/specialists/file", async (req, reply) => {
    const body = (req.body ?? {}) as any;
    if (
      typeof body.name !== "string" ||
      typeof body.description !== "string" ||
      typeof body.body !== "string"
    ) {
      return reply.code(400).send({ error: "name, description and body are required" });
    }
    try {
      return await saveSpecialist({
        file: typeof body.file === "string" && body.file ? body.file : undefined,
        name: body.name,
        description: body.description,
        tools: typeof body.tools === "string" ? body.tools : undefined,
        model: typeof body.model === "string" ? body.model : undefined,
        thinking: typeof body.thinking === "string" ? body.thinking : undefined,
        outputMaxBytes:
          typeof body.outputMaxBytes === "number" ? body.outputMaxBytes : undefined,
        body: body.body,
        overwrite: body.overwrite === true,
      });
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.delete("/api/specialists/file", async (req, reply) => {
    const file = (req.query as any)?.file;
    if (typeof file !== "string" || !file) {
      return reply.code(400).send({ error: "file required" });
    }
    try {
      return await deleteSpecialist(file);
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/api/pins", async (req, reply) => {
    const body = req.body as any;
    if (typeof body?.file !== "string") return reply.code(400).send({ error: "file required" });
    const full = expand(body.file);
    if (!full.startsWith(scanner.rootDir)) return reply.code(403).send({ error: "outside session store" });
    const current = getSettings().pins ?? [];
    const pins = body.pinned ? [...new Set([...current, full])] : current.filter((f) => f !== full);
    await updateSettings({ pins });
    return { pins };
  });

  app.post("/api/session/rename", async (req, reply) => {
    const body = req.body as any;
    if (typeof body?.file !== "string" || typeof body?.name !== "string" || !body.name.trim()) {
      return reply.code(400).send({ error: "file and name required" });
    }
    const full = expand(body.file);
    if (!full.startsWith(scanner.rootDir)) return reply.code(403).send({ error: "outside session store" });
    const ok = await scanner.rename(full, body.name.trim());
    if (!ok) return reply.code(404).send({ error: "session not found" });
    return { ok: true };
  });

  app.get("/api/session", async (req, reply) => {
    const file = (req.query as any)?.file;
    if (typeof file !== "string" || !file.endsWith(".jsonl")) {
      return reply.code(400).send({ error: "file query param required" });
    }
    const data = await scanner.read(expand(file));
    if (!data) return reply.code(404).send({ error: "session not found" });
    return data;
  });

  // Full-text search across all sessions (titles + message text).
  app.get("/api/search", async (req) => {
    const q = (req.query as any)?.q;
    if (typeof q !== "string" || !q.trim()) return { hits: [] };
    return { hits: await scanner.search(q) };
  });

  app.delete("/api/session", async (req, reply) => {
    const file = (req.query as any)?.file;
    if (typeof file !== "string" || !file.endsWith(".jsonl")) {
      return reply.code(400).send({ error: "file query param required" });
    }
    const full = expand(file);
    // Guard: only delete inside pi's session store.
    if (!full.startsWith(scanner.root)) {
      return reply.code(403).send({ error: "outside session store" });
    }
    const ok = await scanner.delete(full);
    if (!ok) return reply.code(404).send({ error: "session not found" });
    return { ok: true };
  });

  // --- Workspace files (bookshelf, not cockpit) ---
  app.get("/api/fs", async (req, reply) => {
    const raw = (req.query as any)?.path;
    const dir = expand(typeof raw === "string" && raw ? raw : homedir());
    let st = await stat(dir).catch(() => null);
    let file = dir;
    if (!st) {
      // Models abbreviate long generated file names when they write Markdown.
      // One unambiguous image with that prefix in the same folder is the file
      // they meant; anything else stays missing. Not cached: the file can
      // appear later in the same turn.
      const sibling = await resolveImageSibling(dir);
      if (!sibling) return reply.header("Cache-Control", "no-store").code(404).send({ error: "not found" });
      file = sibling;
      st = await stat(sibling).catch(() => null);
      if (!st?.isFile()) return reply.code(404).send({ error: "not found" });
      reply.header("X-Lounge-Resolved-Path", sibling);
    }
    if (!st) return reply.code(404).send({ error: "not found" });
    if (st.isFile()) {
      const ext = extname(file).toLowerCase();
      const mime = MIME[ext] ?? "application/octet-stream";
      const buf = await readFile(file);
      if ((req.query as any)?.download !== undefined) {
        const name = file.split("/").pop() ?? "download";
        reply.header("Content-Disposition", `attachment; filename="${name.replace(/"/g, "")}"`);
      }
      if (mime.startsWith("text/") || mime === "image/svg+xml" || ext === ".md" || ext === ".json") {
        return reply.type(mime).send(buf.toString("utf-8"));
      }
      return reply.type(mime).send(buf);
    }
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    const items = entries
      .filter((e) => !e.name.startsWith("."))
      .map((e) => ({
        name: e.name,
        path: join(dir, e.name),
        dir: e.isDirectory(),
      }))
      .sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1));
    return { path: dir, items };
  });

  // Workspace file index for @-mentions (home-confined, cached, read-only).
  app.get("/api/files", async (req, reply) => {
    const cwd = (req.query as any)?.cwd;
    const q = String((req.query as any)?.q ?? "").slice(0, 500);
    if (typeof cwd !== "string" || !cwd) return reply.code(400).send({ error: "cwd required" });
    try {
      const listing = await listFiles(cwd);
      return { matches: searchEntries(listing.files, q), truncated: listing.truncated };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // --- Mini file manager (mutations confined to home, dot-state refused) ---
  const fsErr = (reply: any, err: unknown) =>
    reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });

  app.post("/api/fs/mkdir", async (req, reply) => {
    const p = (req.body as any)?.path;
    if (typeof p !== "string" || !p) return reply.code(400).send({ error: "path required" });
    try {
      return { path: await makeDir(p) };
    } catch (err) {
      return fsErr(reply, err);
    }
  });

  app.post("/api/fs/move", async (req, reply) => {
    const body = req.body as any;
    if (typeof body?.from !== "string" || typeof body?.to !== "string") {
      return reply.code(400).send({ error: "from and to required" });
    }
    try {
      return await movePath(body.from, body.to);
    } catch (err) {
      return fsErr(reply, err);
    }
  });

  app.delete("/api/fs", async (req, reply) => {
    const p = (req.query as any)?.path;
    const confirm = (req.query as any)?.confirm === "1" || (req.query as any)?.confirm === "true";
    if (typeof p !== "string" || !p) return reply.code(400).send({ error: "path required" });
    try {
      return await deletePath(p, confirm);
    } catch (err) {
      return fsErr(reply, err);
    }
  });

  app.post("/api/fs/upload", async (req, reply) => {
    const body = req.body as any;
    if (typeof body?.dir !== "string" || typeof body?.name !== "string" || typeof body?.data !== "string") {
      return reply.code(400).send({ error: "dir, name and data required" });
    }
    try {
      return await uploadFile(body.dir, body.name, body.data);
    } catch (err) {
      return fsErr(reply, err);
    }
  });

  app.put("/api/fs/text", async (req, reply) => {
    const body = req.body as any;
    if (typeof body?.path !== "string" || typeof body?.content !== "string") {
      return reply.code(400).send({ error: "path and content required" });
    }
    try {
      return await writeTextFile(body.path, body.content, { createOnly: body?.createOnly === true });
    } catch (err) {
      return fsErr(reply, err);
    }
  });

  // --- Skills (pi's resource loader; toggle writes SKILL.md frontmatter) ---
  app.get("/api/skills", async (req, reply) => {
    const raw = (req.query as any)?.cwd;
    const cwd = typeof raw === "string" && raw ? raw : manager.workspace;
    try {
      return { skills: await listSkills(cwd) };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get("/api/skills/content", async (req, reply) => {
    const rawCwd = (req.query as any)?.cwd;
    const cwd = typeof rawCwd === "string" && rawCwd ? rawCwd : manager.workspace;
    const filePath = (req.query as any)?.filePath;
    if (typeof filePath !== "string" || !filePath) {
      return reply.code(400).send({ error: "filePath required" });
    }
    try {
      return await readSkill(cwd, filePath);
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.patch("/api/skills", async (req, reply) => {
    const body = req.body as any;
    const cwd = typeof body?.cwd === "string" && body.cwd ? body.cwd : manager.workspace;
    const disabled = body?.disableModelInvocation;
    if (typeof disabled !== "boolean") {
      return reply.code(400).send({ error: "disableModelInvocation boolean required" });
    }
    try {
      if (Array.isArray(body?.filePaths)) {
        const results: Array<{ filePath: string; error?: string }> = [];
        for (const filePath of body.filePaths) {
          if (typeof filePath !== "string") continue;
          try {
            await setSkillDisabled(cwd, filePath, disabled);
            results.push({ filePath });
          } catch (err) {
            results.push({ filePath, error: err instanceof Error ? err.message : String(err) });
          }
        }
        return { results, skills: await listSkills(cwd) };
      }
      if (typeof body?.filePath !== "string") {
        return reply.code(400).send({ error: "filePath required" });
      }
      return { success: true, skills: await setSkillDisabled(cwd, body.filePath, disabled) };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // --- SYSTEM.md + pi-ete-variables ---
  app.get("/api/system", async () => {
    const [system, variables] = await Promise.all([readSystem(), readVariables()]);
    return {
      system,
      variables,
      clock: clockInfo(),
      placeholders: placeholderUse(system.content, variables.values),
    };
  });

  app.put("/api/system", async (req, reply) => {
    const content = (req.body as any)?.content;
    if (typeof content !== "string") return reply.code(400).send({ error: "content required" });
    return { system: await writeSystem(content) };
  });

  app.put("/api/system/variables", async (req, reply) => {
    const content = (req.body as any)?.content;
    if (typeof content !== "string") return reply.code(400).send({ error: "content required" });
    try {
      return { variables: await writeVariables(content) };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/api/system/preview", async (req, reply) => {
    const body = req.body as any;
    if (typeof body?.content !== "string") return reply.code(400).send({ error: "content required" });
    try {
      return await previewSystem(body.content, typeof body.variables === "string" ? body.variables : undefined);
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // --- Mnemosyne browser (read-only SQLite + CLI for recall/forget) ---
  app.get("/api/memory/stats", async (_req, reply) => {
    try {
      return await memoryStats();
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get("/api/memory/recent", async (req, reply) => {
    const q = req.query as any;
    try {
      return await recentMemories({
        limit: q?.limit ? Number(q.limit) : undefined,
        offset: q?.offset ? Number(q.offset) : undefined,
        tier: typeof q?.tier === "string" ? q.tier : undefined,
        q: typeof q?.q === "string" ? q.q : undefined,
      });
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get("/api/memory/recall", async (req, reply) => {
    const q = (req.query as any)?.q;
    const topK = Number((req.query as any)?.top_k ?? 10);
    if (typeof q !== "string" || !q.trim()) return { query: "", results: [] };
    try {
      return await recallMemories(q, Number.isFinite(topK) ? topK : 10);
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.delete("/api/memory/:id", async (req, reply) => {
    try {
      await forgetMemory((req.params as any).id);
      return { ok: true };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/api/memory/sleep", async (_req, reply) => {
    try {
      return { output: await sleepMemory() };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // --- Knowledge Studio (plain markdown files are the truth) ---
  const kroot = knowledgeRoot();
  const kerr = (reply: any, err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    return reply.code(err instanceof KnowledgeError ? 400 : 500).send({ error: msg });
  };

  app.get("/api/knowledge/tree", async () => knowledgeTree(kroot));

  app.get("/api/knowledge/file", async (req, reply) => {
    const p = (req.query as any)?.path;
    if (typeof p !== "string" || !p) return reply.code(400).send({ error: "path required" });
    try {
      return await readKnowledge(kroot, p);
    } catch (err) {
      return kerr(reply, err);
    }
  });

  app.get("/api/knowledge/search", async (req, reply) => {
    const q = (req.query as any)?.q;
    if (typeof q !== "string" || !q.trim()) return { hits: [], truncated: false };
    try {
      return await knowledgeSearch(kroot, q);
    } catch (err) {
      return kerr(reply, err);
    }
  });

  app.put("/api/knowledge/file", async (req, reply) => {
    const body = req.body as any;
    if (typeof body?.path !== "string" || typeof body?.content !== "string") {
      return reply.code(400).send({ error: "path and content required" });
    }
    try {
      return await writeKnowledge(kroot, body.path, body.content);
    } catch (err) {
      return kerr(reply, err);
    }
  });

  app.post("/api/knowledge/move", async (req, reply) => {
    const body = req.body as any;
    if (typeof body?.from !== "string" || typeof body?.to !== "string") {
      return reply.code(400).send({ error: "from and to required" });
    }
    try {
      return await moveKnowledge(kroot, body.from, body.to);
    } catch (err) {
      return kerr(reply, err);
    }
  });

  app.delete("/api/knowledge/file", async (req, reply) => {
    const p = (req.query as any)?.path;
    const confirm = (req.query as any)?.confirm === "1" || (req.query as any)?.confirm === "true";
    if (typeof p !== "string" || !p) return reply.code(400).send({ error: "path required" });
    try {
      return await deleteKnowledge(kroot, p, confirm);
    } catch (err) {
      return kerr(reply, err);
    }
  });

  // --- Schedules (pi-ete-scheduler store + systemd units) ---
  app.get("/api/schedules", async () => ({ schedules: await listSchedules() }));

  app.post("/api/schedules/:id/run", async (req, reply) => {
    try {
      await runSchedule((req.params as any).id);
      return { ok: true };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/api/schedules/:id/pause", async (req, reply) => {
    try {
      await pauseSchedule((req.params as any).id);
      return { ok: true };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/api/schedules/:id/resume", async (req, reply) => {
    try {
      await resumeSchedule((req.params as any).id);
      return { ok: true };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get("/api/schedules/:id/logs", async (req, reply) => {
    const lines = Number((req.query as any)?.lines ?? 80);
    try {
      return { logs: await scheduleLogs((req.params as any).id, Number.isFinite(lines) ? lines : 80) };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get("/api/schedules/:id/session", async (req, reply) => {
    try {
      return { file: await latestSessionFor(scanner, (req.params as any).id) };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });
}
