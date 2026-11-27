import { useState, type ReactNode } from "react";
import type { UiBlock, UiMessage } from "../../../server/src/shared/protocol.ts";

/** Friendly labels — assistant-flavored tools deserve better than raw JSON. */
const TOOL_LABELS: Array<[RegExp, string]> = [
  [/^mnemosyne_remember/, "💾 Memory saved"],
  [/^mnemosyne_recall/, "🔍 Memory recall"],
  [/^mnemosyne_(sleep|stats|forget)/, "💾 Memory"],
  [/^knowledge_(write|edit|move|delete)/, "📚 Knowledge updated"],
  [/^knowledge_(read|search|list)/, "📚 Knowledge"],
  [/^mevzuat_/, "📜 Mevzuat"],
  [/^ocr($|_)/, "📄 OCR"],
  [/^web_search/, "🔎 Web search"],
  [/^mcp__exa__/, "🔎 Web search"],
  [/^delphi_ask/, "🔎 Delphi"],
  [/^kitesurf_/, "🌐 Browser"],
  [/^email_/, "✉️ Email"],
  [/^schedule_/, "⏰ Scheduler"],
  [/^todo/, "✅ Tasks"],
  [/^read$/, "📖 Read file"],
  [/^write$/, "✍️ Write file"],
  [/^edit$/, "✏️ Edit file"],
  [/^bash/, "⚡ Shell"],
  [/^ask_user_question/, "🙋 Asked you"],
];

export function toolLabel(name: string): string {
  for (const [re, label] of TOOL_LABELS) if (re.test(name)) return label;
  return `🔧 ${name}`;
}

export function Pill({
  icon,
  label,
  tone = "quiet",
  children,
  defaultOpen = false,
}: {
  icon: ReactNode;
  label: ReactNode;
  tone?: "quiet" | "run" | "error";
  children?: ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const toneCls =
    tone === "run" ? "border-accent-soft bg-accent-soft text-accent" : tone === "error" ? "border-rose/40 text-rose" : "border-edge bg-surface text-muted";
  return (
    <div className="my-1.5">
      <button
        onClick={() => children && setOpen(!open)}
        className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors ${toneCls} ${children ? "cursor-pointer hover:border-accent/50" : "cursor-default"}`}
      >
        <span className="shrink-0">{icon}</span>
        <span className="truncate">{label}</span>
        {children && <span className="shrink-0 text-faint">{open ? "▾" : "▸"}</span>}
      </button>
      {open && children && (
        <div className="mt-1.5 max-h-72 overflow-auto rounded-xl border border-edge bg-[var(--color-codebg)] p-3 text-xs leading-relaxed text-muted">
          {children}
        </div>
      )}
    </div>
  );
}

function runningIcon() {
  return <span className="dot-pulse inline-block h-1.5 w-1.5 rounded-full bg-accent align-middle" />;
}

export function ToolCallPill({ block, result }: { block: Extract<UiBlock, { type: "toolCall" }>; result?: UiMessage }) {
  const isError = block.status === "error" || (result && result.kind === "toolResult" && result.isError);
  const tone = block.status === "running" ? "run" : isError ? "error" : "quiet";
  const icon = block.status === "running" ? runningIcon() : isError ? "✗" : "✓";
  const resText = result && result.kind === "toolResult" ? result.text : undefined;
  return (
    <Pill icon={icon} label={toolLabel(block.name)} tone={tone}>
      <div className="space-y-2">
        <div>
          <div className="mb-1 text-faint">arguments</div>
          <pre className="whitespace-pre-wrap font-mono">{JSON.stringify(block.args, null, 2)}</pre>
        </div>
        {resText !== undefined && (
          <div>
            <div className="mb-1 text-faint">result {isError ? "(error)" : ""}</div>
            <pre className="whitespace-pre-wrap font-mono">{resText.slice(0, 4000)}</pre>
          </div>
        )}
      </div>
    </Pill>
  );
}

export function ThinkingPill({ thinking, redacted }: { thinking: string; redacted?: boolean }) {
  if (redacted || !thinking.trim()) {
    return <Pill icon="💭" label="reasoned (encrypted)" />;
  }
  return (
    <Pill icon="💭" label={`thought ${thinking.length > 400 ? "at length" : ""}`.trim()}>
      <pre className="whitespace-pre-wrap font-mono">{thinking}</pre>
    </Pill>
  );
}

export function NotesPill({ text }: { text: string }) {
  return (
    <Pill icon="📝" label="working notes">
      <div className="prose-lounge !text-[13px] text-muted">
        <Markdown text={text} />
      </div>
    </Pill>
  );
}

// Local import to avoid a cycle in the markdown stack.
import { Markdown } from "./Markdown.tsx";
