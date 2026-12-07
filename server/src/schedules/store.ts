/**
 * Schedules surface — reads pi-ete-scheduler's plain JSON store and its
 * systemd user units. Same mechanics as the extension (store + units are
 * the truth); the UI is just a friendlier face over them.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { homedir } from "node:os";
import type { ScheduleSummary } from "../shared/protocol.ts";
import type { SessionScanner } from "../sessions/scan.ts";

const execFileAsync = promisify(execFile);

const AGENT_DIR = process.env.PI_CODING_AGENT_DIR ?? path.join(homedir(), ".pi", "agent");
const STORE = process.env.PI_SCHEDULER_STORE ?? path.join(AGENT_DIR, "schedules");
const UNIT_PREFIX = "pi-ete-sched";

interface Sched {
  id: string;
  name: string;
  description?: string;
  promptFile: string;
  calendar: string;
  cron?: string;
  cwd: string;
  model?: string;
  thinking?: string;
  sessionName?: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

function timerUnit(id: string): string {
  return `${UNIT_PREFIX}-${id}.timer`;
}
function serviceUnit(id: string): string {
  return `${UNIT_PREFIX}@${id}.service`;
}

function env(): NodeJS.ProcessEnv {
  const uid = typeof process.getuid === "function" ? process.getuid() : 1001;
  return { ...process.env, XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR || `/run/user/${uid}` };
}

async function sh(cmd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync(cmd, args, { encoding: "utf8", timeout: 30_000, env: env() });
  return stdout;
}

async function trySh(cmd: string, args: string[]): Promise<{ ok: boolean; out: string }> {
  try {
    return { ok: true, out: await sh(cmd, args) };
  } catch (e: any) {
    return { ok: false, out: String(e?.stderr?.toString().trim() || e?.message || e) };
  }
}

function assertValidId(id: string): void {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,60}$/.test(id) || id.includes("@")) {
    throw new Error(`invalid schedule id '${id}'`);
  }
}

async function loadSched(id: string): Promise<Sched> {
  assertValidId(id);
  const p = path.join(STORE, `${id}.json`);
  if (!existsSync(p)) throw new Error(`schedule '${id}' not found`);
  return JSON.parse(await readFile(p, "utf8")) as Sched;
}

async function saveSched(s: Sched): Promise<void> {
  await writeFile(path.join(STORE, `${s.id}.json`), JSON.stringify(s, null, 2) + "\n");
}

async function listIds(): Promise<string[]> {
  if (!existsSync(STORE)) return [];
  const files = await readdir(STORE);
  return files.filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort();
}

async function showProps(unit: string, props: string[]): Promise<Record<string, string>> {
  const r = await trySh("systemctl", ["--user", "show", unit, `--property=${props.join(",")}`]);
  const out: Record<string, string> = {};
  if (!r.ok) return out;
  for (const line of r.out.split("\n")) {
    const i = line.indexOf("=");
    if (i > 0) out[line.slice(0, i)] = line.slice(i + 1).trim();
  }
  return out;
}

function cleanTime(v: string | undefined): string | null {
  if (!v) return null;
  const t = v.trim();
  if (!t || t === "0" || t === "infinity" || t === "n/a" || t === "Thu 1970-01-01 00:00:00 UTC") return null;
  return t;
}

async function summarize(s: Sched): Promise<ScheduleSummary> {
  const [timer, service] = await Promise.all([
    showProps(timerUnit(s.id), ["NextElapseUSecRealtime", "LastTriggerUSec", "ActiveState", "UnitFileState"]),
    showProps(serviceUnit(s.id), ["ActiveState", "SubState", "Result", "ExecMainStatus", "ExecMainStartTimestamp", "ExecMainExitTimestamp"]),
  ]);
  const activeState = service.ActiveState ?? "";
  const running = activeState === "active" || activeState === "activating";
  const result = service.Result ?? "";
  const exit = service.ExecMainStatus ?? "";
  let lastResult: ScheduleSummary["lastResult"] = "unknown";
  if (running) lastResult = "running";
  else if (result === "success" && exit === "0") lastResult = "success";
  else if (result && result !== "success") lastResult = "failed";
  else if (exit && exit !== "0") lastResult = "failed";
  else if (cleanTime(service.ExecMainExitTimestamp)) lastResult = "success";

  return {
    id: s.id,
    name: s.name,
    description: s.description,
    cron: s.cron,
    calendar: s.calendar,
    cwd: s.cwd,
    model: s.model,
    thinking: s.thinking,
    enabled: s.enabled,
    nextRun: cleanTime(timer.NextElapseUSecRealtime),
    lastRun: cleanTime(service.ExecMainExitTimestamp) ?? cleanTime(service.ExecMainStartTimestamp) ?? cleanTime(timer.LastTriggerUSec),
    lastResult,
    active: running,
  };
}

export async function listSchedules(): Promise<ScheduleSummary[]> {
  const ids = await listIds();
  const out: ScheduleSummary[] = [];
  for (const id of ids) {
    try {
      out.push(await summarize(await loadSched(id)));
    } catch {
      /* skip unreadable records */
    }
  }
  return out;
}

export async function runSchedule(id: string): Promise<void> {
  const s = await loadSched(id);
  const state = await trySh("systemctl", ["--user", "is-active", serviceUnit(id)]);
  const active = state.ok ? state.out.trim() : "inactive";
  if (active === "active" || active === "activating") {
    throw new Error(`A run of '${id}' is already in progress.`);
  }
  await sh("systemctl", ["--user", "start", "--no-block", serviceUnit(id)]);
  void s;
}

export async function pauseSchedule(id: string): Promise<void> {
  const s = await loadSched(id);
  await trySh("systemctl", ["--user", "disable", "--now", timerUnit(id)]);
  await trySh("systemctl", ["--user", "stop", timerUnit(id)]);
  s.enabled = false;
  s.updatedAt = new Date().toISOString();
  await saveSched(s);
  await trySh("systemctl", ["--user", "daemon-reload"]);
}

export async function resumeSchedule(id: string): Promise<void> {
  const s = await loadSched(id);
  await sh("systemctl", ["--user", "daemon-reload"]);
  await sh("systemctl", ["--user", "enable", "--now", timerUnit(id)]);
  s.enabled = true;
  s.updatedAt = new Date().toISOString();
  await saveSched(s);
}

export async function scheduleLogs(id: string, lines = 80): Promise<string> {
  await loadSched(id);
  const n = Math.min(Math.max(lines, 5), 500);
  const r = await trySh("journalctl", ["--user", "-u", serviceUnit(id), "-n", String(n), "--no-pager"]);
  return r.ok ? r.out || "(no journal output yet — never ran?)" : `(logs unavailable: ${r.out})`;
}

/** Newest pi session that ran in the schedule's cwd, if any. */
export async function latestSessionFor(scanner: SessionScanner, id: string): Promise<string | null> {
  const s = await loadSched(id);
  const sessions = await scanner.list();
  const hit = sessions.find((x) => x.cwd === s.cwd);
  return hit?.file ?? null;
}