import type { UiMessage } from "../shared/protocol.ts";

export interface SessionHeader {
  type: "session";
  version?: number;
  id: string;
  timestamp: string;
  cwd?: string;
  parentSession?: string;
}

export interface SessionEntry {
  type: string;
  id?: string;
  parentId?: string | null;
  timestamp?: string;
  [key: string]: any;
}

export interface ParsedSession {
  header: SessionHeader | null;
  entries: SessionEntry[];
  /** Active branch: root → leaf, honoring parentId links. */
  branch: SessionEntry[];
}

export function parseSession(text: string): ParsedSession {
  const entries: SessionEntry[] = [];
  let header: SessionHeader | null = null;
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let e: SessionEntry;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    if (e.type === "session" && header === null) {
      header = e as SessionHeader;
      continue;
    }
    entries.push(e);
  }
  return { header, entries, branch: activeBranch(entries) };
}

/**
 * The active branch is the ancestor chain of the last entry in the file
 * (sessions are append-only; the last line is the current leaf).
 * Unknown parentIds (e.g. partial writes) fall back to file order.
 */
export function activeBranch(entries: SessionEntry[]): SessionEntry[] {
  if (entries.length === 0) return [];
  const byId = new Map<string, SessionEntry>();
  for (const e of entries) if (e.id) byId.set(e.id, e);
  const leaf = entries[entries.length - 1];
  const chain: SessionEntry[] = [];
  const seen = new Set<string>();
  let cur: SessionEntry | undefined = leaf;
  while (cur && !seen.has(cur.id ?? "")) {
    chain.push(cur);
    seen.add(cur.id ?? "");
    const pid = cur.parentId;
    if (!pid) break;
    const parent = byId.get(pid);
    if (!parent) break; // broken chain → stop; we keep what we have
    cur = parent;
  }
  if (chain.length === entries.length) {
    return chain.reverse(); // linear session fast path
  }
  // If the walk missed entries (broken ids / legacy), fall back to file order
  // but only when the walk produced nearly everything (tolerate compaction ids).
  return chain.length >= entries.length - 2 ? chain.reverse() : entries.slice();
}

let seq = 0;
const uid = () => `h-${++seq}`;

function textFromContent(content: any): { text: string; images: any[] } {
  if (typeof content === "string") return { text: content, images: [] };
  if (!Array.isArray(content)) return { text: "", images: [] };
  let text = "";
  const images: any[] = [];
  for (const b of content) {
    if (b?.type === "text") text += b.text;
    else if (b?.type === "image") images.push({ data: b.data, mimeType: b.mimeType });
  }
  return { text, images };
}

/** Convert the active branch into renderable UiMessages (same shape as live chats). */
export function branchToMessages(branch: SessionEntry[]): UiMessage[] {
  const messages: UiMessage[] = [];
  const toolStatus = new Map<string, "ok" | "error">();
  // First pass: toolResult statuses.
  for (const e of branch) {
    if (e.type === "message" && e.message?.role === "toolResult") {
      toolStatus.set(e.message.toolCallId, e.message.isError ? "error" : "ok");
    }
  }
  for (const e of branch) {
    const ts = e.timestamp ? Date.parse(e.timestamp) : 0;
    if (e.type !== "message" || !e.message) {
      if (e.type === "compaction") {
        messages.push({ kind: "notice", id: uid(), notice: "compaction", text: e.summary ?? "Context compacted", timestamp: ts });
      } else if (e.type === "branch_summary") {
        messages.push({ kind: "notice", id: uid(), notice: "branchSummary", text: e.summary ?? "", timestamp: ts });
      }
      continue;
    }
    const msg = e.message;
    switch (msg.role) {
      case "user": {
        const { text, images } = textFromContent(msg.content);
        messages.push({ kind: "user", id: uid(), text, images, timestamp: msg.timestamp ?? ts });
        break;
      }
      case "assistant": {
        const blocks = [];
        for (const b of Array.isArray(msg.content) ? msg.content : []) {
          if (b.type === "text") blocks.push({ type: "text", text: b.text });
          else if (b.type === "thinking") blocks.push({ type: "thinking", thinking: b.thinking, redacted: b.redacted });
          else if (b.type === "toolCall")
            blocks.push({
              type: "toolCall",
              id: b.id,
              name: b.name,
              args: b.arguments,
              status: toolStatus.get(b.id) ?? "ok",
            });
        }
        messages.push({
          kind: "assistant",
          id: uid(),
          blocks,
          model: msg.model ?? null,
          stopReason: msg.stopReason ?? null,
          usage: msg.usage ?? null,
          timestamp: msg.timestamp ?? ts,
        });
        break;
      }
      case "toolResult": {
        const { text, images } = textFromContent(msg.content);
        messages.push({
          kind: "toolResult",
          id: uid(),
          toolCallId: msg.toolCallId,
          toolName: msg.toolName,
          text,
          images,
          isError: !!msg.isError,
          timestamp: msg.timestamp ?? ts,
        });
        break;
      }
      case "custom": {
        if (msg.display) {
          const { text } = textFromContent(msg.content);
          messages.push({ kind: "notice", id: uid(), notice: "info", text, timestamp: msg.timestamp ?? ts });
        }
        break;
      }
      default:
        break; // system, usage, bashExecution etc. stay invisible
    }
  }
  return messages;
}

/** Lazy title: session_info name, else first user message text. */
export function sessionTitle(parsed: ParsedSession): string | null {
  for (const e of parsed.branch) {
    if (e.type === "session_info" && e.name) return e.name;
  }
  for (const e of parsed.branch) {
    if (e.type === "message" && e.message?.role === "user") {
      const { text } = textFromContent(e.message.content);
      if (text.trim()) return text.split("\n")[0].slice(0, 80);
    }
  }
  return null;
}
