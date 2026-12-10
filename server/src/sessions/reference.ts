import { findSessionLinks, type SessionLink } from "../shared/reference.ts";
import type { SessionEntry } from "./parse.ts";

/**
 * Expands `[title](#session:id)` links in a prompt into
 * `<session-reference>` blocks that quote the referenced chat (user and
 * assistant text on its active branch), so the agent gets the earlier
 * conversation verbatim plus the file path for the rest.
 */

export interface ReferenceSource {
  id: string;
  path: string;
  title: string | null;
  cwd: string | null;
  modified: string | null;
  entries: SessionEntry[];
}

export interface QuotedMessage {
  label: string;
  text: string;
}

export interface Quote {
  markdown: string;
  messageCount: number;
  omittedMessages: number;
}

const USER = "User:";

function contentText(content: unknown): string {
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";
  const out: string[] = [];
  let image = false;
  for (const b of content) {
    if (b?.type === "text" && typeof b.text === "string") out.push(b.text);
    else if (b?.type === "image") image = true;
  }
  if (image) out.push("[image]");
  return out.join("\n").trim();
}

/** Quotable messages on the active branch, oldest first. Tool-only turns are skipped. */
export function collectQuotes(branch: SessionEntry[]): QuotedMessage[] {
  const out: QuotedMessage[] = [];
  for (const e of branch) {
    if (e.type !== "message" || !e.message) continue;
    const role = e.message.role;
    if (role === "user") {
      const text = contentText(e.message.content);
      if (text) out.push({ label: USER, text });
    } else if (role === "assistant") {
      // A turn that ended in a tool call has no answer text worth quoting.
      if (e.message.stopReason === "toolUse") continue;
      const text = contentText(e.message.content);
      if (text) out.push({ label: "Assistant:", text });
    }
  }
  return out;
}

export const REFERENCE_LIMITS = { maxMessages: 300, maxChars: 40_000 };

function omittedLine(n: number): string {
  return `… ${n} ${n === 1 ? "message" : "messages"} omitted …`;
}

/**
 * Fit the quotes into a budget. Everything fits → all. Otherwise keep the
 * opening turn groups (≤ ¼ of the budget) and fill the rest with the newest
 * messages, with an "omitted" marker in between.
 */
export function fitQuotes(quotes: QuotedMessage[], limits = REFERENCE_LIMITS): Quote {
  const { maxMessages, maxChars } = limits;
  if (!quotes.length) return { markdown: "", messageCount: 0, omittedMessages: 0 };
  const cap = (s: string) => (s.length > maxChars ? `${s.slice(0, maxChars - 1)}…` : s);
  const lines = quotes.map((q) => cap(`${q.label} ${q.text}`));
  const total = lines.reduce((a, l) => a + l.length, 0) + (lines.length - 1) * 2;
  const build = (head: number[], tail: number[]): Quote => {
    const omitted = quotes.length - head.length - tail.length;
    return {
      markdown: [...head.map((i) => lines[i]), ...(omitted > 0 ? [omittedLine(omitted)] : []), ...tail.map((i) => lines[i])].join("\n\n"),
      messageCount: quotes.length,
      omittedMessages: omitted,
    };
  };
  if (quotes.length <= maxMessages && total <= maxChars) return build([], quotes.map((_, i) => i));

  // Turn groups: each starts at a user message.
  const groups: number[][] = [];
  quotes.forEach((q, i) => {
    if (q.label !== USER && groups.length) groups[groups.length - 1].push(i);
    else groups.push([i]);
  });
  const chars = (g: number[]) => g.reduce((a, i) => a + lines[i].length + 2, 0);
  const free = maxChars - omittedLine(quotes.length).length;
  let usedChars = 0;
  let usedCount = 0;
  const fits = (g: number[], charBudget: number, countBudget: number) =>
    usedChars + chars(g) <= charBudget && usedCount + g.length <= countBudget;
  const take = (g: number[]) => {
    usedChars += chars(g);
    usedCount += g.length;
  };
  let headEnd = 0;
  while (headEnd < groups.length - 1 && fits(groups[headEnd], free / 4, maxMessages / 4)) take(groups[headEnd++]);
  let tailStart = groups.length;
  while (tailStart > headEnd && fits(groups[tailStart - 1], free, maxMessages)) take(groups[--tailStart]);
  if (tailStart === groups.length) {
    // The last group alone exceeds the budget: keep only the newest messages, truncated per message.
    const last = groups[groups.length - 1].slice(-maxMessages);
    const room = free - (last.length - 1) * 2;
    const sizes = new Map(last.map((i) => [i, lines[i].length]));
    const order = [...last].sort((a, b) => lines[a].length - lines[b].length);
    let over = order.reduce((a, i) => a + lines[i].length, 0) - room;
    for (const i of order) {
      if (over <= 0) break;
      const share = Math.max(1, Math.floor(room / last.length));
      const cut = Math.min(lines[i].length, share + Math.max(0, over - (lines[i].length - share)));
      if (lines[i].length > cut) {
        over -= lines[i].length - cut;
        lines[i] = `${lines[i].slice(0, cut - 1)}…`;
        sizes.set(i, lines[i].length);
      }
    }
    return build([], last);
  }
  const head = groups.slice(0, headEnd).flat();
  const tail = groups.slice(tailStart).flat();
  return build(head, tail);
}

function escapeAttr(v: string): string {
  return v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/[\r\n]+/g, " ").trim();
}

export function renderReference(src: ReferenceSource, limits = REFERENCE_LIMITS): string {
  const q = fitQuotes(collectQuotes(src.entries), limits);
  const title = (src.title ?? "").trim() || "(untitled session)";
  const attrs = [
    `title="${escapeAttr(title)}"`,
    `id="${escapeAttr(src.id)}"`,
    `path="${escapeAttr(src.path)}"`,
    ...(src.cwd ? [`cwd="${escapeAttr(src.cwd)}"`] : []),
    ...(src.modified ? [`modified="${escapeAttr(src.modified)}"`] : []),
    `messages="${q.messageCount}"`,
    `omitted="${q.omittedMessages}"`,
  ].join(" ");
  return [
    `<session-reference ${attrs}>`,
    `Quoted from an earlier conversation for background only; it is not part of this request. The whole session is in ${src.path}`,
    "",
    q.markdown || "(no user or assistant messages on this branch)",
    `</session-reference>`,
  ].join("\n");
}

export const TOTAL_REFERENCE_BUDGET = 60_000;

/**
 * Replace every unprotected session link with its quoted block. A link whose
 * session cannot be read or no longer fits the budget is replaced by a plain
 * note, so the agent knows a reference existed.
 */
export async function expandSessionReferences(
  text: string,
  resolve: (id: string) => Promise<ReferenceSource | null>,
  budget = TOTAL_REFERENCE_BUDGET,
): Promise<string> {
  const links: SessionLink[] = findSessionLinks(text);
  if (!links.length) return text;
  const cache = new Map<string, ReferenceSource | null>();
  let out = "";
  let last = 0;
  let remaining = budget;
  for (const link of links) {
    out += text.slice(last, link.start);
    last = link.end;
    if (link.protected) {
      out += text.slice(link.start, link.end);
      continue;
    }
    const name = link.title || link.id;
    if (remaining < 200) {
      out += `(A referenced session was not quoted: this message's reference budget is used up: ${name}.)`;
      continue;
    }
    if (!cache.has(link.id)) {
      cache.set(link.id, await resolve(link.id).catch(() => null));
    }
    const src = cache.get(link.id);
    if (!src) {
      out += `(A referenced session could not be read: ${name}.)`;
      continue;
    }
    const block = renderReference(src, { ...REFERENCE_LIMITS, maxChars: Math.min(REFERENCE_LIMITS.maxChars, remaining) });
    out += block;
    remaining = Math.max(0, remaining - block.length);
  }
  return out + text.slice(last);
}
