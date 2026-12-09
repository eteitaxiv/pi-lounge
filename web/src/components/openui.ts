/**
 * OpenUI-style declarative cards — parser and types.
 *
 * The assistant emits a fenced ```openui block containing a JSON node tree.
 * This module validates it into a small, safe vocabulary; the React renderer
 * lives in OpenUI.tsx. No HTML, no expressions, no arbitrary code: the only
 * things a card can do are send a prompt, open an http(s) link, or copy text.
 *
 * Dependency-free on purpose — the server test suite imports it directly.
 */

export type OpenAction =
  | { do: "prompt"; text: string; template?: string }
  | { do: "link"; url: string }
  | { do: "copy"; text: string };

export type OpenField =
  | { type: "input"; name: string; label?: string; placeholder?: string; value?: string }
  | { type: "textarea"; name: string; label?: string; placeholder?: string; value?: string }
  | {
      type: "select";
      name: string;
      label?: string;
      options: Array<{ label: string; value: string }>;
      value?: string;
    };

export type OpenNode =
  | { type: "card"; title?: string; subtitle?: string; children: OpenNode[]; actions: OpenAction[] }
  | { type: "row"; children: OpenNode[] }
  | { type: "column"; children: OpenNode[] }
  | { type: "text"; text: string; tone?: "muted" | "faint" | "accent" }
  | { type: "heading"; text: string; level: 2 | 3 | 4 }
  | { type: "stat"; label: string; value: string; hint?: string }
  | { type: "badge"; text: string; tone: "accent" | "muted" | "success" | "error" }
  | { type: "progress"; value: number; max: number; label?: string }
  | { type: "table"; columns: string[]; rows: string[][] }
  | { type: "list"; items: string[]; ordered: boolean }
  | { type: "divider" }
  | { type: "image"; src: string; alt?: string }
  | {
      type: "buttons";
      items: Array<{ label: string; action: OpenAction; tone?: "primary" | "quiet" }>;
    }
  | {
      type: "form";
      fields: OpenField[];
      submitLabel: string;
      action?: { do: "prompt"; text?: string; template?: string };
    }
  | { type: "tabs"; tabs: Array<{ label: string; children: OpenNode[] }> }
  | { type: "accordion"; sections: Array<{ title: string; children: OpenNode[] }> };

export type OpenParseResult = { ok: true; nodes: OpenNode[] } | { ok: false; error: string };

const MAX_DEPTH = 8;
const MAX_NODES = 300;
const MAX_STRING = 20_000;

const str = (v: unknown, max = MAX_STRING): string => {
  if (v === null || v === undefined) return "";
  const s = typeof v === "string" ? v : String(v);
  return s.length > max ? s.slice(0, max) : s;
};
const optStr = (v: unknown): string | undefined => {
  const s = str(v).trim();
  return s ? s : undefined;
};
const num = (v: unknown, fallback: number): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T => {
  const s = str(v).toLowerCase();
  return (allowed as readonly string[]).includes(s) ? (s as T) : fallback;
};

function parseAction(v: any): OpenAction | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const kind = str(v.do ?? v.kind).toLowerCase();
  if (kind === "prompt") {
    const text = str(v.text ?? v.prompt).trim();
    const template = optStr(v.template);
    if (!text && !template) return null;
    return { do: "prompt", text: text || template || "", ...(template ? { template } : {}) };
  }
  if (kind === "link") {
    const url = str(v.url ?? v.href).trim();
    // Only web links: no javascript:, file:, data: or custom schemes.
    if (!/^https?:\/\//i.test(url)) return null;
    return { do: "link", url };
  }
  if (kind === "copy") return { do: "copy", text: str(v.text) };
  return null;
}

function parseActions(v: any): OpenAction[] {
  if (!Array.isArray(v)) return [];
  return v.map(parseAction).filter((a): a is OpenAction => !!a);
}

function parseChildren(v: any, depth: number, budget: { n: number }): OpenNode[] {
  if (!Array.isArray(v)) return [];
  return v.map((child) => parseNode(child, depth + 1, budget));
}

/** Canonical children arrays, plus the convenient single-node content alias. */
function parseNestedChildren(v: any, depth: number, budget: { n: number }): OpenNode[] {
  if (Array.isArray(v)) return parseChildren(v, depth, budget);
  if (v && typeof v === "object") return parseChildren([v], depth, budget);
  return [];
}

function parseField(v: any): OpenField | null {
  if (!v || typeof v !== "object") return null;
  const type = str(v.type ?? "input").toLowerCase();
  const name = str(v.name).trim();
  if (!name) return null;
  const label = optStr(v.label);
  const placeholder = optStr(v.placeholder);
  const value = optStr(v.value);
  if (type === "input" || type === "textarea") {
    return { type, name, ...(label ? { label } : {}), ...(placeholder ? { placeholder } : {}), ...(value ? { value } : {}) };
  }
  if (type === "select") {
    const rawOptions = Array.isArray(v.options) ? v.options : [];
    const options = rawOptions
      .map((o: any) => {
        if (typeof o === "string" || typeof o === "number") {
          const s = str(o);
          return { label: s, value: s };
        }
        if (o && typeof o === "object") {
          const value = str(o.value ?? o.label);
          const label = str(o.label ?? o.value);
          return value ? { label: label || value, value } : null;
        }
        return null;
      })
      .filter((o: any): o is { label: string; value: string } => !!o);
    return {
      type: "select",
      name,
      ...(label ? { label } : {}),
      options,
      ...(value ? { value } : {}),
    };
  }
  return null;
}

function parseNode(v: any, depth: number, budget: { n: number }): OpenNode {
  if (depth > MAX_DEPTH) throw new Error("card nesting is too deep");
  if (++budget.n > MAX_NODES) throw new Error("card has too many nodes");
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("each node must be an object");
  const type = str(v.type).toLowerCase();

  switch (type) {
    case "card":
      return {
        type: "card",
        title: optStr(v.title),
        subtitle: optStr(v.subtitle),
        children: parseChildren(v.children, depth, budget),
        actions: parseActions(v.actions),
      };
    case "row":
    case "column":
      return { type, children: parseChildren(v.children, depth, budget) };
    case "text":
    case "markdown": {
      const rawTone = str(v.tone).toLowerCase();
      const tone = (["muted", "faint", "accent"] as const).includes(rawTone as any)
        ? (rawTone as "muted" | "faint" | "accent")
        : undefined;
      return { type: "text", text: str(v.text ?? v.markdown), ...(tone ? { tone } : {}) };
    }
    case "heading": {
      const level = Math.min(4, Math.max(2, Math.round(num(v.level, 3)))) as 2 | 3 | 4;
      return { type: "heading", text: str(v.text), level };
    }
    case "stat":
      return {
        type: "stat",
        label: str(v.label),
        value: str(v.value),
        hint: optStr(v.hint),
      };
    case "badge":
      return {
        type: "badge",
        text: str(v.text),
        tone: oneOf(v.tone, ["accent", "muted", "success", "error"] as const, "muted"),
      };
    case "progress": {
      const max = Math.max(1, num(v.max, 100));
      return {
        type: "progress",
        value: Math.min(max, Math.max(0, num(v.value, 0))),
        max,
        label: optStr(v.label),
      };
    }
    case "table": {
      const columns = (Array.isArray(v.columns) ? v.columns : []).map((c: any) => str(c));
      const rows = (Array.isArray(v.rows) ? v.rows : []).map((row: any) =>
        (Array.isArray(row) ? row : []).map((cell: any) => str(cell)),
      );
      return { type: "table", columns, rows };
    }
    case "list":
      return {
        type: "list",
        items: (Array.isArray(v.items) ? v.items : []).map((item: any) => str(item)),
        ordered: v.ordered === true,
      };
    case "divider":
      return { type: "divider" };
    case "image": {
      const src = str(v.src).trim();
      if (!src) throw new Error("image node needs a src");
      return { type: "image", src, alt: optStr(v.alt) };
    }
    case "buttons": {
      const items = (Array.isArray(v.items) ? v.items : [])
        .map((item: any) => {
          if (!item || typeof item !== "object") return null;
          const label = str(item.label).trim();
          const action = parseAction(item.action);
          if (!label || !action) return null;
          return {
            label,
            action,
            tone: oneOf(item.tone, ["primary", "quiet"] as const, "quiet"),
          };
        })
        .filter(Boolean) as Array<{ label: string; action: OpenAction; tone: "primary" | "quiet" }>;
      return { type: "buttons", items };
    }
    case "form": {
      const fields = (Array.isArray(v.fields) ? v.fields : [])
        .map(parseField)
        .filter((f: OpenField | null): f is OpenField => !!f);
      if (fields.length === 0) throw new Error("form needs at least one field");
      const submit = v.submit && typeof v.submit === "object" && !Array.isArray(v.submit) ? v.submit : {};
      const action = parseAction(v.action ?? submit.action);
      const template =
        action?.do === "prompt"
          ? (action.template ?? (/\$\{\w+\}/.test(action.text) ? action.text : undefined))
          : undefined;
      return {
        type: "form",
        fields,
        submitLabel: optStr(v.submitLabel ?? submit.label) ?? "Send",
        ...(action && action.do === "prompt"
          ? { action: { do: "prompt" as const, text: action.text, ...(template ? { template } : {}) } }
          : {}),
      };
    }
    case "tabs": {
      const rawTabs = Array.isArray(v.tabs) ? v.tabs : Array.isArray(v.items) ? v.items : [];
      const tabs = rawTabs
        .map((tab: any) => {
          if (!tab || typeof tab !== "object") return null;
          const label = str(tab.label).trim();
          if (!label) return null;
          return { label, children: parseNestedChildren(tab.children ?? tab.content, depth, budget) };
        })
        .filter(Boolean) as Array<{ label: string; children: OpenNode[] }>;
      if (tabs.length === 0) throw new Error("tabs need at least one tab");
      return { type: "tabs", tabs };
    }
    case "accordion": {
      const rawSections = Array.isArray(v.sections) ? v.sections : Array.isArray(v.items) ? v.items : [];
      const sections = rawSections
        .map((section: any) => {
          if (!section || typeof section !== "object") return null;
          const title = str(section.title).trim();
          if (!title) return null;
          return { title, children: parseNestedChildren(section.children ?? section.content, depth, budget) };
        })
        .filter(Boolean) as Array<{ title: string; children: OpenNode[] }>;
      return { type: "accordion", sections };
    }
    default:
      throw new Error(`unknown node type "${type || "(missing)"}"`);
  }
}

export function parseOpenUI(raw: string): OpenParseResult {
  let data: any;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, error: "invalid JSON" };
  }
  try {
    const budget = { n: 0 };
    let list: any[];
    if (Array.isArray(data)) list = data;
    else if (data && typeof data === "object" && Array.isArray(data.nodes)) list = data.nodes;
    else if (data && typeof data === "object" && typeof data.type === "string") list = [data];
    else return { ok: false, error: "expected a node object or an array of nodes" };
    return { ok: true, nodes: list.map((node) => parseNode(node, 0, budget)) };
  } catch (e: any) {
    return { ok: false, error: String(e?.message ?? e) };
  }
}

/** Fill ${field} placeholders in a form's prompt template. */
export function interpolateTemplate(template: string, values: Record<string, string>): string {
  return template.replace(/\$\{(\w+)\}/g, (_all, key) => values[key] ?? "");
}

/** Compose the user message a form sends when submitted. */
export function composeFormText(
  form: Extract<OpenNode, { type: "form" }>,
  values: Record<string, string>,
): string {
  const lines = form.fields.map((field) => `${field.label || field.name}: ${values[field.name] ?? ""}`);
  if (form.action?.template) {
    const filled = interpolateTemplate(form.action.template, values).trim();
    return filled || lines.join("\n");
  }
  const prefix = form.action?.text?.trim();
  return prefix ? `${prefix}\n${lines.join("\n")}` : lines.join("\n");
}