/**
 * Parser for extension dialogs arriving as plain RPC `select`/`input`/
 * `confirm`/`editor` requests.
 *
 * Two option grammars exist. pi-ete-ask's RPC fallback packs options and
 * previews into the title and sends numbered option lines ("1. Label —
 * description"); we unpack those into structure so Lounge renders clean option
 * rows, real multi-select checkboxes and monospace previews. Every other
 * extension (the /imagerouter, /adaptive and /title-settings wizards) sends
 * plain option strings and matches the reply by `startsWith`/`===` — so the
 * exact string must survive the round trip. Dependency-free for unit testing.
 */

export interface ParsedOption {
  index: number;
  label: string;
  description: string;
  /** The option exactly as the extension sent it: this is what goes back. */
  raw: string;
  preview?: string;
}

export interface ParsedRequest {
  header: string | null;
  question: string;
  options: ParsedOption[];
  mode: "select" | "multi" | "input" | "confirm" | "editor";
  instructions: string | null;
}

export interface DialogRequest {
  method: string;
  title?: string;
  message?: string;
  options?: string[];
  placeholder?: string;
  prefill?: string;
  [key: string]: any;
}

export function parseOptionLine(line: string): { index: number; label: string; description: string } | null {
  const m = /^(\d+)\.\s+(.+)$/.exec(line.trim());
  if (!m) return null;
  const rest = m[2];
  const dash = rest.indexOf(" — ");
  return {
    index: Number(m[1]),
    label: (dash === -1 ? rest : rest.slice(0, dash)).trim(),
    description: dash === -1 ? "" : rest.slice(dash + 3).trim(),
  };
}

/**
 * Any option line becomes an option. Numbered lines follow pi-ete-ask's
 * grammar; anything else is a plain option and is kept verbatim, with a
 * "label — detail" pair shown apart when present. The raw string is never
 * altered: the extension compares the reply against its own option text.
 */
export function parseOption(line: string, position: number): ParsedOption {
  const raw = String(line);
  const numbered = parseOptionLine(raw);
  if (numbered) return { ...numbered, raw };
  const dash = raw.indexOf(" — ");
  return {
    index: position + 1,
    label: (dash === -1 ? raw : raw.slice(0, dash)).trim(),
    description: dash === -1 ? "" : raw.slice(dash + 3).trim(),
    raw,
  };
}

export function parseRequest(request: DialogRequest): ParsedRequest {
  let text = String(request.title ?? "");
  let header: string | null = null;
  const hm = /^\[([^\]]+)\]\s*/.exec(text);
  if (hm) {
    header = hm[1];
    text = text.slice(hm[0].length);
  }

  // Pull preview blocks out of the title (RPC fallback folds them in).
  const previews = new Map<number, string>();
  text = text.replace(
    /\n\n--- (\d+)\.\s+(.+?)\s+preview ---\n([\s\S]*?)(?=\n\n--- \d+\.|$)/g,
    (_all, num, _label, body) => {
      previews.set(Number(num), String(body).trim());
      return "";
    },
  );

  const attach = (o: ParsedOption): ParsedOption => ({
    ...o,
    preview: previews.get(o.index),
  });

  if (request.method === "select") {
    // Plain options are the norm for settings wizards; dropping them (the
    // 2026-12-11 /imagerouter bug) leaves a card with a title and nothing to
    // click, which reads as "terminal-only" when it is not.
    const options = (request.options ?? []).map((line, position) => attach(parseOption(String(line), position)));
    return { header, question: text.trim(), options, mode: "select", instructions: null };
  }

  if (request.method === "confirm") {
    return { header, question: text.trim(), options: [], mode: "confirm", instructions: null };
  }

  if (request.method === "editor") {
    return { header, question: text.trim(), options: [], mode: "editor", instructions: null };
  }

  // input: either the multi-select fallback (options listed in the title) or
  // the "Type something." follow-up (options listed for reference).
  const isMulti = text.includes("Enter the numbers of all that apply");
  const lines = text.split("\n");
  const optionLines: number[] = [];
  lines.forEach((line, i) => {
    if (/^\d+\.\s+/.test(line.trim())) optionLines.push(i);
  });
  if (optionLines.length === 0) {
    return { header, question: text.trim(), options: [], mode: "input", instructions: null };
  }
  const first = optionLines[0];
  const last = optionLines[optionLines.length - 1];
  const question = lines.slice(0, first).join("\n").trim();
  const instructions = lines.slice(last + 1).join("\n").trim() || null;
  // optionLines are numbered by construction, so parseOption always takes the
  // pi-ete-ask branch here; position only matters for plain options.
  const options = optionLines
    .map((i) => parseOption(lines[i], i))
    .map(attach);
  return { header, question, options, mode: isMulti ? "multi" : "input", instructions };
}