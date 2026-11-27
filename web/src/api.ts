import type { SessionSummary, UiMessage } from "../../server/src/shared/protocol.ts";
import type { HistoricalView } from "./store.ts";

export async function fetchSessions(): Promise<SessionSummary[]> {
  const res = await fetch("/api/sessions");
  const data = await res.json();
  return data.sessions ?? [];
}

export async function fetchSession(file: string): Promise<HistoricalView> {
  const res = await fetch(`/api/session?file=${encodeURIComponent(file)}`);
  const data = await res.json();
  return { summary: data.summary as SessionSummary, messages: data.messages as UiMessage[] };
}

export async function fetchHealth(): Promise<{ ok: boolean; workspace: string }> {
  const res = await fetch("/api/health");
  return res.json();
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

export function fileUrl(path: string): string {
  return `/api/fs?path=${encodeURIComponent(path)}`;
}
