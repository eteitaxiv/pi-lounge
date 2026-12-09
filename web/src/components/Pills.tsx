import { useEffect, useState, type ReactNode } from "react";
import type { UiBlock, UiMessage } from "../../../server/src/shared/protocol.ts";
import { useLounge } from "../store.ts";
import { IconChevronDown, IconChevronRight } from "./icons.tsx";

/** Friendly labels — assistant-flavored tools deserve better than raw JSON. */
const TOOL_LABELS: Array<[RegExp, string, string]> = [
  [/^mnemosyne_remember/, "💾", "Memory saved"],
  [/^mnemosyne_recall/, "🔍", "Memory recall"],
  [/^mnemosyne_(sleep|stats|forget)/, "💾", "Memory"],
  [/^knowledge_(write|edit|move|delete)/, "📚", "Knowledge updated"],
  [/^knowledge_(read|search|list)/, "📚", "Knowledge"],
  [/^mevzuat_/, "📜", "Mevzuat"],
  [/^ocr($|_)/, "📄", "OCR"],
  [/^(web_search|mcp__exa__)/, "🔎", "Web search"],
  [/^delphi_ask/, "🔎", "Delphi"],
  [/^kitesurf_/, "🌐", "Browser"],
  [/^email_/, "✉️", "Email"],
  [/^schedule_/, "⏰", "Scheduler"],
  [/^todo/, "✅", "Todos updated"],
  [/^read$/, "📖", "Read file"],
  [/^write$/, "✍️", "Write file"],
  [/^edit$/, "✏️", "Edit file"],
  [/^bash/, "⚡", "Shell"],
  [/^ask_user_question/, "❓", "Asked you"],
  [/^codemode/, "🧰", "Tools"],
];

export function toolLabel(name: string): { icon: string; label: string } {
  for (const [re, icon, label] of TOOL_LABELS) if (re.test(name)) return { icon, label };
  return { icon: "🔧", label: name };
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
  useEffect(() => setOpen(defaultOpen), [defaultOpen]);
  const toneCls =
    tone === "run"
      ? "border-accent/30 bg-accent-soft text-accent"
      : tone === "error"
        ? "border-rose/30 bg-rose/5 text-rose"
        : "border-edge bg-surface text-muted hover:border-edge-strong hover:text-ink";
  return (
    <div className="my-1 min-w-0 max-w-full">
      <button
        onClick={() => children && setOpen(!open)}
        className={`inline-flex max-w-full items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[12px] transition-colors ${toneCls} ${children ? "cursor-pointer" : "cursor-default"}`}
      >
        <span className="shrink-0 text-[12px] leading-none">{icon}</span>
        <span className="min-w-0 truncate">{label}</span>
        {children && (
          <span className="shrink-0 text-faint">
            {open ? <IconChevronDown size={12} /> : <IconChevronRight size={12} />}
          </span>
        )}
      </button>
      {open && children && (
        <div className="fade-in mt-1.5 max-h-80 max-w-full min-w-0 overflow-auto rounded-xl border border-edge bg-codebg p-3 text-[12px] leading-relaxed text-muted shadow-soft [overflow-wrap:anywhere]">{children}
        </div>
      )}
    </div>
  );
}

function runningIcon() {
  return <span className="dot-pulse inline-block h-1.5 w-1.5 rounded-full bg-accent align-middle" />;
}

export function ToolCallPill({ block, result }: { block: Extract<UiBlock, { type: "toolCall" }>; result?: UiMessage }) {
  const toolsOpen = useLounge((s) => s.prefs.toolsOpen);
  const isError = block.status === "error" || (result && result.kind === "toolResult" && result.isError);
  const tone = block.status === "running" ? "run" : isError ? "error" : "quiet";
  const { icon, label } = toolLabel(block.name);
  const statusIcon = block.status === "running" ? runningIcon() : isError ? "✗" : "✓";
  const resText = result && result.kind === "toolResult" ? result.text : undefined;
  const resImages = result && result.kind === "toolResult" ? result.images : undefined;
  return (
    <div>
      {resImages && resImages.length > 0 && (
        <div className="my-1.5 flex flex-wrap gap-2">
          {resImages.map((img, i) => (
            <img key={i} src={`data:${img.mimeType};base64,${img.data}`} alt="" className="max-h-64 rounded-xl border border-edge shadow-soft" />
          ))}
        </div>
      )}
      <Pill icon={icon} label={label} tone={tone} defaultOpen={toolsOpen}>
        <div className="space-y-3">
        <div className="flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-faint">
          {statusIcon}
          <span>{block.name}</span>
        </div>
        <div>
          <div className="mb-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-faint">Arguments</div>
          <pre className="whitespace-pre-wrap font-mono text-[11.5px] [overflow-wrap:anywhere]">{JSON.stringify(block.args, null, 2)}</pre>
        </div>
        {resText !== undefined && resText !== "" && (
          <div>
            <div className="mb-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-faint">
              Result {isError ? "· error" : ""}
            </div>
            <pre className="whitespace-pre-wrap font-mono text-[11.5px] [overflow-wrap:anywhere]">{resText.slice(0, 6000)}</pre>
          </div>
        )}
        </div>
      </Pill>
    </div>
  );
}

export function ThinkingPill({ thinking, redacted }: { thinking: string; redacted?: boolean }) {
  const thinkingOpen = useLounge((s) => s.prefs.thinkingOpen);
  if (redacted || !thinking.trim()) {
    return <Pill icon="💭" label="Reasoned privately" />;
  }
  return (
    <Pill icon="💭" label={`Thought${thinking.length > 400 ? " at length" : ""}`} defaultOpen={thinkingOpen}>
      <pre className="whitespace-pre-wrap font-mono text-[11.5px] [overflow-wrap:anywhere]">{thinking}</pre>
    </Pill>
  );
}

export function NotesPill({ text }: { text: string }) {
  const notesOpen = useLounge((s) => s.prefs.notesOpen);
  return (
    <Pill icon="📝" label="Working notes" defaultOpen={notesOpen}>
      <div className="prose-lounge !text-[12.5px] text-muted">
        <Markdown text={text} />
      </div>
    </Pill>
  );
}

// Local import to avoid a cycle in the markdown stack.
import { Markdown } from "./Markdown.tsx";