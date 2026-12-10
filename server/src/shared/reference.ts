/**
 * Chat references in prompts (pi-web's `#session:` grammar).
 *
 * The composer appends `[title](#session:<id>)` links to a message. The
 * server expands each link into a `<session-reference>` block quoting the
 * referenced chat, and the client renders that block as a card. Shared by
 * server and web — keep it dependency-free.
 */

export interface ChatRef {
  id: string;
  file: string;
  title: string;
  cwd: string;
}

/** `[title](#session:uuid)` */
export const SESSION_LINK = /\[([^\]\r\n]*)\]\(#session:([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\)/g;

export interface SessionLink {
  start: number;
  end: number;
  title: string;
  id: string;
  /** Inside a code fence or inline code — left alone. */
  protected: boolean;
}

/** Ranges of text that are code (fenced blocks, indented code, inline spans). */
function codeRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const lines = text.split("\n");
  let offset = 0;
  let fence: { char: string; length: number; start: number } | undefined;
  for (const line of lines) {
    if (!fence && /^(?: {4}|\t)/.test(line)) ranges.push([offset, offset + line.length]);
    const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (m) {
      if (!fence || (m[1][0] === "`" && m[2].includes("`"))) {
        if (fence && m[1][0] === fence.char && m[1].length >= fence.length && !m[2].trim()) {
          ranges.push([fence.start, offset + line.length]);
          fence = undefined;
        } else if (!fence) {
          fence = { char: m[1][0], length: m[1].length, start: offset };
        }
      } else if (fence && m[1][0] === fence.char && m[1].length >= fence.length && !m[2].trim()) {
        ranges.push([fence.start, offset + line.length]);
        fence = undefined;
      }
    }
    offset += line.length + 1;
  }
  if (fence) ranges.push([fence.start, text.length]);
  // Inline code spans.
  const ticks = /`+/g;
  for (let m = ticks.exec(text); m; m = ticks.exec(text)) {
    if (ranges.some(([a, b]) => m!.index >= a && m!.index < b)) continue;
    const closing = /`+/g;
    closing.lastIndex = ticks.lastIndex;
    for (let c = closing.exec(text); c && !ranges.some(([a, b]) => c!.index >= a && c!.index < b); c = closing.exec(text)) {
      if (c[0].length === m[0].length) {
        ranges.push([m.index, closing.lastIndex]);
        ticks.lastIndex = closing.lastIndex;
        break;
      }
    }
  }
  return ranges;
}

/** Session links in a prompt, in order of appearance. */
export function findSessionLinks(text: string): SessionLink[] {
  const ranges = codeRanges(text);
  const inCode = (i: number) => ranges.some(([a, b]) => i >= a && i < b);
  const escaped = (i: number) => {
    let n = 0;
    for (let j = i; j > 0 && text[j - 1] === "\\"; j--) n++;
    return n % 2 === 1;
  };
  const out: SessionLink[] = [];
  for (const m of text.matchAll(SESSION_LINK)) {
    out.push({ start: m.index, end: m.index + m[0].length, title: m[1], id: m[2], protected: inCode(m.index) || escaped(m.index) });
  }
  return out;
}

export function sessionLink(ref: { title: string | null; id: string }): string {
  const title = (ref.title ?? "").replace(/\s+/g, " ").trim() || ref.id.slice(0, 8);
  return `[${title.replace(/[[\]`]/g, " ")}](#session:${ref.id})`;
}

/** The message as it goes over the wire: the text plus one link line per referenced chat. */
export function withSessionLinks(text: string, refs: ChatRef[]): string {
  const links = refs.map((r) => sessionLink(r)).join("\n");
  if (!links) return text;
  const base = text.trimEnd();
  if (!base) return links;
  // A bare slash command keeps its links on the same line.
  return /^\/\S+$/.test(base) ? `${base} ${links}` : `${base}\n\n${links}`;
}

// ---- rendering side ----

export interface RenderedReference {
  title: string;
  id: string;
  path: string;
  cwd: string | null;
  modified: string | null;
  messages: number | null;
  omitted: number;
  body: string;
}

export type ReferencePart = { type: "text"; text: string } | { type: "reference"; ref: RenderedReference };

const BLOCK = /<session-reference\s+([^>]*)>([\s\S]*?)<\/session-reference>/g;

function unescapeAttr(v: string): string {
  return v.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
}

/** Split stored message text into markdown and reference cards. */
export function splitSessionReferences(text: string): ReferencePart[] {
  const parts: ReferencePart[] = [];
  let last = 0;
  for (const m of text.matchAll(BLOCK)) {
    if (m.index > last) parts.push({ type: "text", text: text.slice(last, m.index) });
    const attrs: Record<string, string> = {};
    for (const a of m[1].matchAll(/([a-zA-Z-]+)="([^"]*)"/g)) attrs[a[1]] = unescapeAttr(a[2]);
    const body = m[2].replace(/^\s*Quoted from an earlier conversation[^\n]*\n/, "").trim();
    const n = (k: string) => {
      const v = Number(attrs[k]);
      return Number.isFinite(v) ? v : null;
    };
    parts.push({
      type: "reference",
      ref: {
        title: attrs.title ?? attrs.id?.slice(0, 8) ?? "session",
        id: attrs.id ?? "",
        path: attrs.path ?? "",
        cwd: attrs.cwd ?? null,
        modified: attrs.modified ?? null,
        messages: n("messages"),
        omitted: n("omitted") ?? 0,
        body,
      },
    });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ type: "text", text: text.slice(last) });
  return parts;
}
