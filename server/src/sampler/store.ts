/**
 * pi-ete-sampler-enforcer settings — the extension's file is the truth.
 *
 * Config lives in `~/.pi/agent/sampler-enforcer.json` (or
 * `PI_SAMPLER_ENFORCER_CONFIG` / `PI_CODING_AGENT_DIR`), resolved exactly as
 * the extension resolves it. Values are clamped to the universal 0–1 range.
 *
 * The extension loads this file once per process, so a running chat keeps
 * its loaded values until `/sampler` or `/reload`. Lounge writes the file
 * and can also push the values into live chats through the extension's own
 * `/sampler` command (see routes).
 */
import { chmodSync, existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { SamplerConfig } from "../shared/protocol.ts";

export const DEFAULT_SAMPLER_CONFIG: SamplerConfig = { topP: 0.95, temperature: 0.8 };

export const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

export function samplerConfigPath(): string {
  if (process.env.PI_SAMPLER_ENFORCER_CONFIG) return process.env.PI_SAMPLER_ENFORCER_CONFIG;
  const agentDir = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");
  return join(agentDir, "sampler-enforcer.json");
}

export function normalizeSamplerConfig(value: unknown): SamplerConfig {
  const raw =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  return {
    topP:
      typeof raw.topP === "number" && Number.isFinite(raw.topP)
        ? clamp01(raw.topP)
        : DEFAULT_SAMPLER_CONFIG.topP,
    temperature:
      typeof raw.temperature === "number" && Number.isFinite(raw.temperature)
        ? clamp01(raw.temperature)
        : DEFAULT_SAMPLER_CONFIG.temperature,
  };
}

export async function readSamplerConfig(): Promise<SamplerConfig> {
  const file = samplerConfigPath();
  if (!existsSync(file)) return { ...DEFAULT_SAMPLER_CONFIG };
  try {
    return normalizeSamplerConfig(JSON.parse(await readFile(file, "utf8")));
  } catch {
    return { ...DEFAULT_SAMPLER_CONFIG };
  }
}

/** Atomic write, same 0600 discipline as the extension. */
export async function writeSamplerConfig(config: SamplerConfig): Promise<SamplerConfig> {
  const next = normalizeSamplerConfig(config);
  const file = samplerConfigPath();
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