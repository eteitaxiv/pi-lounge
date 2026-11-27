import { useState } from "react";
import type { ChatView, StreamingPartial, UiBlock, UiMessage } from "../../../server/src/shared/protocol.ts";
import { Markdown } from "./Markdown.tsx";
import { NotesPill, Pill, ThinkingPill, ToolCallPill } from "./Pills.tsx";
import { useLounge } from "../store.ts";
import { wsSend } from "../ws.ts";

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    useLounge.getState().toast("copied");
  } catch {
    useLounge.getState().toast("copy failed");
  }
}

/** Inline editor for branching from a user message (pi fork → edit → resubmit). */
function BranchEditor({ chatId, original, onDone }: { chatId: string; original: string; onDone: () => void }) {
  const [text, setText] = useState(original);
  const [sending, setSending] = useState(false);

  const submit = () => {
    if (!text.trim() || sending) return;
    setSending(true);
    // One atomic server-side flow: find entry → fork → resync → prompt.
    wsSend({ t: "branch", chatId, matchText: original, message: text });
    onDone();
  };

  return (
    <div className="mt-2 rounded-2xl border border-accent/40 bg-accent-soft p-2.5">
      <textarea
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        className="w-full resize-none bg-transparent text-[14px] leading-relaxed text-ink outline-none"
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            submit();
          }
          if (e.key === "Escape") onDone();
        }}
      />
      <div className="mt-1.5 flex justify-end gap-2">
        <button onClick={onDone} className="rounded-lg px-3 py-1 text-xs text-muted hover:text-ink">
          Cancel
        </button>
        <button onClick={submit} disabled={sending} className="rounded-lg bg-accent px-3 py-1 text-xs font-medium text-base disabled:opacity-50">
          ⑂ Branch from here
        </button>
      </div>
    </div>
  );
}

function UserMessage({ msg, chatId, editing, onEdit }: { msg: Extract<UiMessage, { kind: "user" }>; chatId: string | null; editing: boolean; onEdit: () => void }) {
  return (
    <div className="group flex flex-col items-end">
      <div className="flex max-w-[85%] items-start gap-1.5">
        <div className="flex shrink-0 flex-col gap-1 pt-1 opacity-0 transition-opacity group-hover:opacity-100">
          <button onClick={() => void copyText(msg.text)} className="text-xs text-faint hover:text-ink" title="copy">
            📋
          </button>
          {chatId && (
            <button onClick={onEdit} className="text-xs text-faint hover:text-ink" title="edit — branches from here">
              ✏️
            </button>
          )}
        </div>
        <div className="min-w-0 rounded-2xl rounded-br-md border border-edge bg-surface2 px-4 py-2.5 text-[15px] leading-relaxed">
          {msg.images.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-2">
              {msg.images.map((img, i) => (
                <img key={i} src={`data:${img.mimeType};base64,${img.data}`} alt="" className="max-h-40 rounded-lg" />
              ))}
            </div>
          )}
          {msg.text && <div className="whitespace-pre-wrap">{msg.text}</div>}
        </div>
      </div>
      {editing && chatId && <div className="w-full max-w-[85%]"><BranchEditor chatId={chatId} original={msg.text} onDone={onEdit} /></div>}
    </div>
  );
}

/**
 * Answer-first rendering (the pi-web #447 vaccine):
 * the last text block(s) after the final tool call are THE answer and render
 * expanded; everything before collapses into quiet pills.
 */
export function AssistantMessage({
  msg,
  results,
  streaming = false,
}: {
  msg: Extract<UiMessage, { kind: "assistant" }>;
  results: Map<string, UiMessage>;
  streaming?: boolean;
}) {
  const blocks = msg.blocks;
  let lastToolIdx = -1;
  blocks.forEach((b, i) => {
    if (b.type === "toolCall") lastToolIdx = i;
  });
  const answerText = blocks
    .filter((b, i) => b.type === "text" && i > lastToolIdx)
    .map((b) => (b as any).text)
    .join("\n\n");
  const earlier = blocks.slice(0, lastToolIdx + 1);

  return (
    <div className="group min-w-0">
      {earlier.map((b, i) => (
        <BlockPill key={i} block={b} results={results} />
      ))}
      {answerText ? (
        <div className="flex items-start gap-1.5">
          <div className={`min-w-0 flex-1 ${streaming ? "caret" : ""}`}>
            <Markdown text={answerText} />
          </div>
          {!streaming && (
            <button
              onClick={() => void copyText(answerText)}
              className="shrink-0 pt-1 text-xs text-faint opacity-0 transition-opacity hover:text-ink group-hover:opacity-100"
              title="copy answer"
            >
              📋
            </button>
          )}
        </div>
      ) : streaming ? (
        <span className="dot-pulse text-accent">working…</span>
      ) : null}
    </div>
  );
}

function BlockPill({ block, results }: { block: UiBlock; results: Map<string, UiMessage> }) {
  if (block.type === "thinking") return <ThinkingPill thinking={block.thinking} redacted={block.redacted} />;
  if (block.type === "toolCall") return <ToolCallPill block={block} result={results.get(block.id)} />;
  if (block.type === "text") return <NotesPill text={block.text} />;
  return null;
}

export function NoticeMessage({ msg }: { msg: Extract<UiMessage, { kind: "notice" }> }) {
  const icon = msg.notice === "compaction" ? "🧹" : msg.notice === "branchSummary" ? "🌿" : msg.notice === "error" ? "⚠️" : "ℹ️";
  const label =
    msg.notice === "compaction"
      ? "context compacted"
      : msg.notice === "branchSummary"
        ? "branch summary"
        : msg.text.slice(0, 80);
  return (
    <Pill icon={icon} label={label}>
      {msg.text && <pre className="whitespace-pre-wrap">{msg.text.slice(0, 2000)}</pre>}
    </Pill>
  );
}

/** Streaming partial — same pill grammar, live. */
export function StreamingMessage({ partial, results }: { partial: StreamingPartial; results: Map<string, UiMessage> }) {
  const fake = {
    kind: "assistant" as const,
    id: "streaming",
    blocks: partial.blocks,
    model: null,
    stopReason: partial.stopReason,
    usage: partial.usage,
    timestamp: partial.startedAt,
  };
  return <AssistantMessage msg={fake} results={results} streaming />;
}

/** Build toolCallId → toolResult lookup for one transcript. */
export function resultIndex(messages: UiMessage[]): Map<string, UiMessage> {
  const map = new Map<string, UiMessage>();
  for (const m of messages) if (m.kind === "toolResult") map.set(m.toolCallId, m);
  return map;
}

export function MessageList({ view, chatId }: { view: Pick<ChatView, "messages" | "streaming">; chatId?: string | null }) {
  const results = resultIndex(view.messages);
  const [editingId, setEditingId] = useState<string | null>(null);
  const matchedResults = new Set(
    view.messages.flatMap((m) => (m.kind === "assistant" ? m.blocks.filter((b) => b.type === "toolCall").map((b) => (b as any).id) : [])),
  );
  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 px-4 py-6">
      {view.messages.map((m) => {
        switch (m.kind) {
          case "user":
            return <UserMessage key={m.id} msg={m} chatId={chatId ?? null} editing={editingId === m.id} onEdit={() => setEditingId(editingId === m.id ? null : m.id)} />;
          case "assistant":
            return (
              <div key={m.id} className="min-w-0">
                <AssistantMessage msg={m} results={results} />
              </div>
            );
          case "toolResult":
            // Rendered inside its toolCall pill when matched; standalone otherwise.
            return matchedResults.has(m.toolCallId) ? null : (
              <Pill key={m.id} icon={m.isError ? "✗" : "✓"} label={`${m.toolName} result`} tone={m.isError ? "error" : "quiet"}>
                <pre className="whitespace-pre-wrap font-mono">{m.text.slice(0, 4000)}</pre>
              </Pill>
            );
          case "notice":
            return <NoticeMessage key={m.id} msg={m} />;
          default:
            return null;
        }
      })}
      {view.streaming && <StreamingMessage partial={view.streaming} results={results} />}
    </div>
  );
}
