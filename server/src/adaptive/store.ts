/**
 * pi-ete-adaptive-reasoning settings — the extension's file is the truth.
 *
 * Config lives in `~/.pi/agent/pi-adaptive-reasoning.json` (or
 * `PI_ADAPTIVE_REASONING_CONFIG` / `PI_CODING_AGENT_DIR`), resolved exactly
 * as the extension resolves it. Lounge reads/writes the same shape and the
 * same validation rules, so the extension picks changes up on its next
 * decision — it re-reads the file per prompt, no reload needed.
 *
 * The API key is write-only over the wire: reads report whether one is set
 * and a masked preview, never the secret itself.
 */
import { chmodSync, existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type {
  AdaptiveReasoningConfig,
  AdaptiveScope,
  DecisionSource,
  ThinkingLevel,
} from "../shared/protocol.ts";

export const THINKING_LEVELS: readonly ThinkingLevel[] = [
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
];

export const DEFAULT_ADAPTIVE_CONFIG: AdaptiveReasoningConfig = {
  version: 1,
  enabled: false,
  scope: "first",
  targetLevels: ["low", "high"],
  protectedLevels: ["off", "xhigh", "max"],
  source: { type: "current" },
  chatReasoning: "low",
  timeoutMs: 15_000,
  maxPromptChars: 16_000,
};

export function adaptiveConfigPath(): string {
  if (process.env.PI_ADAPTIVE_REASONING_CONFIG) return process.env.PI_ADAPTIVE_REASONING_CONFIG;
  const agentDir = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");
  return join(agentDir, "pi-adaptive-reasoning.json");
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function normalizeLevel(value: string): ThinkingLevel | undefined {
  const normalized = value.trim().toLowerCase() === "none" ? "off" : value.trim().toLowerCase();
  return (THINKING_LEVELS as readonly string[]).includes(normalized)
    ? (normalized as ThinkingLevel)
    : undefined;
}

function normalizeLevelList(value: unknown, fallback: ThinkingLevel[]): ThinkingLevel[] {
  if (!Array.isArray(value)) return [...fallback];
  const result: ThinkingLevel[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const level = normalizeLevel(item);
    if (level && !result.includes(level)) result.push(level);
  }
  return result;
}

function normalizeSource(value: unknown, fallback: DecisionSource): DecisionSource {
  if (!value || typeof value !== "object") return { ...fallback };
  const raw = value as Record<string, unknown>;
  const type =
    raw.type === "classifier" || raw.type === "chat" || raw.type === "current"
      ? raw.type
      : fallback.type;
  return {
    type,
    provider: stringValue(raw.provider),
    model: stringValue(raw.model),
    apiKey: stringValue(raw.apiKey),
    baseUrl: stringValue(raw.baseUrl)?.replace(/\/+$/, ""),
  };
}

export function normalizeAdaptiveConfig(
  raw: Partial<AdaptiveReasoningConfig>,
): AdaptiveReasoningConfig {
  const defaults = DEFAULT_ADAPTIVE_CONFIG;
  return {
    version: 1,
    enabled: typeof raw.enabled === "boolean" ? raw.enabled : defaults.enabled,
    scope: raw.scope === "all" ? "all" : "first",
    targetLevels: normalizeLevelList(raw.targetLevels, defaults.targetLevels),
    protectedLevels: normalizeLevelList(raw.protectedLevels, defaults.protectedLevels),
    source: normalizeSource(raw.source, defaults.source),
    chatReasoning:
      typeof raw.chatReasoning === "string"
        ? normalizeLevel(raw.chatReasoning) ?? defaults.chatReasoning
        : defaults.chatReasoning,
    timeoutMs:
      typeof raw.timeoutMs === "number" && Number.isFinite(raw.timeoutMs)
        ? Math.round(raw.timeoutMs)
        : defaults.timeoutMs,
    maxPromptChars:
      typeof raw.maxPromptChars === "number" && Number.isFinite(raw.maxPromptChars)
        ? Math.round(raw.maxPromptChars)
        : defaults.maxPromptChars,
  };
}

/** Raw config including the API key — server-side only. */
export async function readAdaptiveConfig(): Promise<AdaptiveReasoningConfig> {
  const file = adaptiveConfigPath();
  if (!existsSync(file)) return normalizeAdaptiveConfig({});
  try {
    const parsed = JSON.parse(await readFile(file, "utf8")) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return normalizeAdaptiveConfig({});
    }
    return normalizeAdaptiveConfig(parsed as Partial<AdaptiveReasoningConfig>);
  } catch {
    return normalizeAdaptiveConfig({});
  }
}

/** Atomic write with the extension's 0600 discipline. */
export async function writeAdaptiveConfig(
  patch: Partial<AdaptiveReasoningConfig>,
): Promise<AdaptiveReasoningConfig> {
  const next = normalizeAdaptiveConfig({ ...(await readAdaptiveConfig()), ...patch });
  const file = adaptiveConfigPath();
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(tmp, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  await rename(tmp, file);
  try {
    chmodSync(file, 0o600);
  } catch {
    // Best effort on filesystems without POSIX modes.
  }
  return next;
}

export function validateBaseUrl(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return "Base URL must use http or https.";
    }
    return undefined;
  } catch {
    return "Base URL must be a valid absolute URL.";
  }
}

/** Same rules as the extension's validateConfig. */
export function validateAdaptiveConfig(config: AdaptiveReasoningConfig): string[] {
  const errors: string[] = [];
  if (config.targetLevels.length === 0) errors.push("Choose at least one target reasoning level.");
  const overlap = config.targetLevels.filter((level) => config.protectedLevels.includes(level));
  if (overlap.length) {
    errors.push(
      `Target and protected levels overlap: ${overlap.join(", ")}. A level must be in at most one list.`,
    );
  }
  if (config.source.type !== "current" && (!config.source.provider || !config.source.model)) {
    errors.push("The selected decision source needs both provider and model.");
  }
  if (config.source.baseUrl) {
    const error = validateBaseUrl(config.source.baseUrl);
    if (error) errors.push(error);
  }
  if (config.timeoutMs < 100 || config.timeoutMs > 120_000) {
    errors.push("Timeout must be between 100 and 120000 ms.");
  }
  if (config.maxPromptChars < 1_000 || config.maxPromptChars > 100_000) {
    errors.push("Prompt limit must be between 1000 and 100000 characters.");
  }
  return errors;
}

export function sourceLabel(source: DecisionSource): string {
  if (source.type === "current") return "current pi chat model";
  return `${source.type === "classifier" ? "decision" : "chat"} ${source.provider}/${source.model}`;
}

export function maskKey(key?: string): string {
  if (!key) return "not set (use pi credentials)";
  if (key.length <= 10) return `${key.slice(0, 2)}…${key.slice(-2)}`;
  return `${key.slice(0, 4)}…${key.slice(-4)}`;
}

/** Config safe to send to the browser: the API key never leaves the server. */
export function publicAdaptiveConfig(config: AdaptiveReasoningConfig): AdaptiveReasoningConfig {
  return {
    ...config,
    source: {
      type: config.source.type,
      provider: config.source.provider,
      model: config.source.model,
      baseUrl: config.source.baseUrl,
    },
  };
}

export interface AdaptiveSourcePatch {
  type?: DecisionSource["type"];
  provider?: string | null;
  model?: string | null;
  baseUrl?: string | null;
}

/**
 * Merge a browser source patch into the stored source. Switching identity
 * (type/provider/model) drops stale API/base-URL overrides, exactly like the
 * extension's `sourceWithIdentity`; an explicit apiKey field always wins.
 */
export function applySourcePatch(
  current: DecisionSource,
  patch: AdaptiveSourcePatch,
  apiKey?: string | null,
): DecisionSource {
  const type = patch.type ?? current.type;
  const typeChanged = patch.type !== undefined && patch.type !== current.type;
  const provider =
    patch.provider === null || patch.provider === ""
      ? undefined
      : patch.provider !== undefined
        ? patch.provider
        : typeChanged
          ? undefined
          : current.provider;
  const model =
    patch.model === null || patch.model === ""
      ? undefined
      : patch.model !== undefined
        ? patch.model
        : typeChanged
          ? undefined
          : current.model;
  const sameIdentity =
    type === current.type && provider === current.provider && model === current.model;

  let baseUrl: string | undefined;
  if (patch.baseUrl === null || patch.baseUrl === "") baseUrl = undefined;
  else if (typeof patch.baseUrl === "string") {
    baseUrl = patch.baseUrl.trim().replace(/\/+$/, "") || undefined;
  } else if (sameIdentity) baseUrl = current.baseUrl?.replace(/\/+$/, "");

  let key: string | undefined;
  if (apiKey === null || apiKey === "") key = undefined;
  else if (typeof apiKey === "string") key = apiKey;
  else if (sameIdentity) key = current.apiKey;

  return { type, provider, model, baseUrl, apiKey: key };
}

export function scopeLabel(scope: AdaptiveScope): string {
  return scope === "first" ? "first user message of each chat" : "every user message";
}