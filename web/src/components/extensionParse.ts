/**
 * Parser for the ask_user_question RPC fallback's folded dialog titles.
 *
 * The extension can only use pi's select/input primitives in RPC mode, so it
 * packs options and previews into the title string. We unpack them into
 * structure so Lounge can render clean option rows, real multi-select
 * checkboxes, and monospace previews. Dependency-free for unit testing.
 */

export interface ParsedOption {
  index: number;
  label: string;
  description: string;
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

  const attach = (o: { index: number; label: string; description: string }): ParsedOption => ({
    ...o,
    preview: previews.get(o.index),
  });

  if (request.method === "select") {
    const options = (request.options ?? [])
      .map((line) => parseOptionLine(String(line)))
      .filter((o): o is NonNullable<typeof o> => !!o)
      .map(attach);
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
  const options = optionLines
    .map((i) => parseOptionLine(lines[i]))
    .filter((o): o is NonNullable<typeof o> => !!o)
    .map(attach);
  return { header, question, options, mode: isMulti ? "multi" : "input", instructions };
}